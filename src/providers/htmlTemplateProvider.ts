import * as vscode from 'vscode';
import {
  getLanguageService,
  TextDocument as HtmlTextDocument,
  type Position as HtmlPosition,
} from 'vscode-html-languageservice';
import { computeAutoRenameTagEdit } from '../core/autoRenameTag.ts';
import { expandEmmetLite } from '../core/emmetLite.ts';
import { formatInlineHtmlTemplate } from '../core/htmlFormatter.ts';
import {
  VOID_HTML_TAGS,
  analyzeTemplateTags,
  buildMaskedHtmlContent,
  findNearestUnclosedTagBefore,
  findTemplateAtOffset,
  scanInlineTemplates,
  type InlineTemplateRegion,
} from '../core/templateScanner.ts';
import {
  COMMON_DOM_EVENTS,
  COMMON_HTML_ATTRIBUTES,
  HTML5_TAGS,
  findTypoSuggestions,
} from '../core/typoEngine.ts';

const htmlLanguageService = getLanguageService();

function getIndentUnitForDocument(document: vscode.TextDocument): string {
  const editor = vscode.window.visibleTextEditors.find((e) => e.document === document);
  if (editor) {
    const insertSpaces = editor.options.insertSpaces;
    const tabSize = typeof editor.options.tabSize === 'number' ? editor.options.tabSize : 2;
    if (insertSpaces === false) return '\t';
    if (insertSpaces === true) return ' '.repeat(tabSize);
  }
  const text = document.getText();
  return /^\t/m.test(text) ? '\t' : '  ';
}

function buildVirtualHtmlDoc(region: InlineTemplateRegion): HtmlTextDocument {
  const masked = buildMaskedHtmlContent(region);
  return HtmlTextDocument.create('inmemory://lit-template.html', 'html', 1, masked);
}

function isInOpenTagAttributePosition(region: InlineTemplateRegion, offset: number): {
  inAttrs: boolean;
  inQuote: boolean;
  tagName?: string;
} {
  const masked = buildMaskedHtmlContent(region);
  const relOffset = offset - region.contentStart;
  if (relOffset < 0 || relOffset > masked.length) return { inAttrs: false, inQuote: false };

  let inTag = false;
  let inTagName = false;
  let isClosing = false;
  let tagName = '';
  let quote: '"' | "'" | null = null;

  for (let i = 0; i < relOffset; i++) {
    const c = masked[i];
    const next = masked[i + 1];
    if (quote) {
      if (c === quote) quote = null;
      continue;
    }
    if (inTag) {
      if (c === '>') {
        inTag = false;
        inTagName = false;
        isClosing = false;
        tagName = '';
      } else if (inTagName) {
        if (/[a-zA-Z0-9_:-]/.test(c)) tagName += c;
        else if (/\s/.test(c)) inTagName = false;
      } else if (c === '"' || c === "'") {
        quote = c;
      }
    } else if (c === '<' && next && /[a-zA-Z/]/.test(next)) {
      inTag = true;
      inTagName = true;
      isClosing = next === '/';
      tagName = '';
      if (isClosing) i++;
    }
  }

  return {
    inAttrs: inTag && !inTagName && !isClosing,
    inQuote: Boolean(quote),
    tagName: inTag && !isClosing && tagName ? tagName.toLowerCase() : undefined,
  };
}

function buildHtmlTagSnippet(tag: string): { snippet: string; preview: string } {
  if (tag === 'input') {
    return { snippet: '<input type="${1:text}" />$0', preview: '<input type="text" />' };
  }
  if (tag === 'img') {
    return { snippet: '<img src="$1" alt="$2" />$0', preview: '<img src="" alt="" />' };
  }
  if (tag === 'a') {
    return { snippet: '<a href="$1">$0</a>', preview: '<a href=""></a>' };
  }
  if (VOID_HTML_TAGS.has(tag)) {
    return { snippet: `<${tag} />$0`, preview: `<${tag} />` };
  }
  return { snippet: `<${tag}>$0</${tag}>`, preview: `<${tag}></${tag}>` };
}

/**
 * Full HTML5 + Lit DOM `@event=${}` + Emmet + Dyslexia-friendly fuzzy autocomplete inside `lit.html\`...\``.
 */
export class LitHtml5CompletionProvider implements vscode.CompletionItemProvider {
  provideCompletionItems(
    document: vscode.TextDocument,
    position: vscode.Position
  ): vscode.CompletionItem[] | undefined {
    const cfg = vscode.workspace.getConfiguration('litTemplateDx');
    const enableHtml5 = cfg.get<boolean>('html5Autocomplete', true);
    const enableEmmet = cfg.get<boolean>('emmet', true);
    const enableTypo = cfg.get<boolean>('typoAssist', true);
    if (!enableHtml5 && !enableEmmet) return undefined;

    const fullText = document.getText();
    const offset = document.offsetAt(position);
    const regions = scanInlineTemplates(fullText);
    const region = findTemplateAtOffset(regions, offset, ['html', 'svg']);
    if (!region) return undefined;

    const linePrefix = document.lineAt(position.line).text.slice(0, position.character);
    const tagPos = isInOpenTagAttributePosition(region, offset);
    const items: vscode.CompletionItem[] = [];

    // 1. Inside tag attributes (outside quotes): Lit DOM `@event=${...}` completion
    if (enableHtml5 && tagPos.inAttrs && !tagPos.inQuote) {
      const eventMatch = /(?:^|\s)(@([a-zA-Z0-9_-]*))$/.exec(linePrefix);
      if (eventMatch) {
        const token = eventMatch[1];
        const query = eventMatch[2] ?? '';
        const replaceRange = new vscode.Range(
          position.line,
          position.character - token.length,
          position.line,
          position.character
        );

        for (const ev of COMMON_DOM_EVENTS) {
          const handler = `on${ev.name.charAt(0).toUpperCase()}${ev.name.slice(1)}`;
          const item = new vscode.CompletionItem(
            { label: `@${ev.name}`, description: 'evento DOM (Lit)' },
            vscode.CompletionItemKind.Event
          );
          item.range = replaceRange;
          item.insertText = new vscode.SnippetString(`@${ev.name}=\${\${1:this.${handler}}}`);
          item.filterText = `@${ev.name} ${ev.name}`;
          item.sortText = `0_ev_${ev.name}`;
          item.detail = `@${ev.name}=\${this.${handler}}`;
          item.documentation = new vscode.MarkdownString(`${ev.description}\n\n\`\`\`html\n@${ev.name}=\${this.${handler}}\n\`\`\``);
          items.push(item);
        }

        // Dyslexia-friendly fuzzy event suggestions (e.g. `@clikc` -> `@click`)
        if (enableTypo && query.length >= 3) {
          const suggestions = findTypoSuggestions(
            query,
            COMMON_DOM_EVENTS.map((e) => e.name),
            { maxResults: 3 }
          );
          for (const sug of suggestions) {
            const ev = COMMON_DOM_EVENTS.find((e) => e.name === sug.candidate);
            if (!ev) continue;
            const handler = `on${ev.name.charAt(0).toUpperCase()}${ev.name.slice(1)}`;
            const item = new vscode.CompletionItem(
              { label: `@${ev.name}`, description: `¿Quisiste decir @${ev.name}?` },
              vscode.CompletionItemKind.Event
            );
            item.range = replaceRange;
            item.insertText = new vscode.SnippetString(`@${ev.name}=\${\${1:this.${handler}}}`);
            item.filterText = `@${query} @${ev.name}`;
            item.sortText = `00_typo_${ev.name}`;
            item.detail = `Corrección sugerida: @${ev.name}=\${this.${handler}}`;
            items.push(item);
          }
        }
        return items;
      }
    }

    // 2. Emmet expansion AND bare HTML5 tag completion (e.g. `h1`, `div`, `button`, `input` without `<`)
    if (!tagPos.inAttrs && !tagPos.inQuote) {
      if (enableEmmet) {
        const emmetMatch = /(?:^|[\s>`])([a-zA-Z.#][a-zA-Z0-9.#>+*[\]=_$-]*(?:\{[^{}]*\})?)$/.exec(
          linePrefix
        );
        if (emmetMatch) {
          const abbr = emmetMatch[1];
          const expanded = expandEmmetLite(abbr, getIndentUnitForDocument(document));
          if (expanded) {
            const replaceRange = new vscode.Range(
              position.line,
              position.character - abbr.length,
              position.line,
              position.character
            );
            const item = new vscode.CompletionItem(
              { label: expanded.abbreviation, description: 'Emmet Lit' },
              vscode.CompletionItemKind.Snippet
            );
            item.range = replaceRange;
            item.insertText = new vscode.SnippetString(expanded.snippet);
            item.sortText = '00_emmet';
            item.detail = 'Expansión Emmet para lit.html';
            item.documentation = new vscode.MarkdownString(
              `\`\`\`html\n${expanded.preview}\n\`\`\``
            );
            items.push(item);
          }
        }
      }

      // Bare HTML5 tag completion without `<` (e.g. `h1` -> `<h1></h1>`, `div` -> `<div></div>`)
      if (enableHtml5) {
        const bareTagMatch = /(?:^|[\s>`])([a-zA-Z][a-zA-Z0-9]*)$/.exec(linePrefix);
        if (bareTagMatch && !/<\/?[a-zA-Z0-9]*$/.test(linePrefix)) {
          const typed = bareTagMatch[1].toLowerCase();
          const replaceRange = new vscode.Range(
            position.line,
            position.character - bareTagMatch[1].length,
            position.line,
            position.character
          );
          for (const tag of HTML5_TAGS) {
            if (!tag.startsWith(typed)) continue;
            const built = buildHtmlTagSnippet(tag);
            const item = new vscode.CompletionItem(
              { label: tag, description: built.preview },
              vscode.CompletionItemKind.Snippet
            );
            item.range = replaceRange;
            item.insertText = new vscode.SnippetString(built.snippet);
            item.filterText = `${tag} <${tag}>`;
            item.sortText = tag === typed ? `0_bare_0_${tag}` : `0_bare_1_${tag}`;
            item.detail = `HTML5: ${built.preview}`;
            items.push(item);
          }
        }
      }
    }

    // 3. Standard HTML5 completions via vscode-html-languageservice
    if (enableHtml5) {
      const vDoc = buildVirtualHtmlDoc(region);
      const htmlDoc = htmlLanguageService.parseHTMLDocument(vDoc);
      const relOffset = offset - region.contentStart;
      const vPos: HtmlPosition = vDoc.positionAt(relOffset);
      const completionList = htmlLanguageService.doComplete(vDoc, vPos, htmlDoc);

      for (const raw of completionList.items) {
        // Skip HTML `on*` inline handlers inside Lit (Lit prefers `@click=${...}`)
        if (tagPos.inAttrs && /^on[a-z]+$/i.test(raw.label)) continue;

        const kind =
          raw.kind === 10
            ? vscode.CompletionItemKind.Property
            : raw.kind === 12
              ? vscode.CompletionItemKind.Value
              : vscode.CompletionItemKind.Keyword;

        const item = new vscode.CompletionItem(raw.label, kind);
        if (raw.detail) item.detail = raw.detail;
        if (raw.documentation) {
          const docStr =
            typeof raw.documentation === 'string' ? raw.documentation : raw.documentation.value;
          item.documentation = new vscode.MarkdownString(docStr);
        }

        if (raw.textEdit && 'range' in raw.textEdit) {
          const startAbs = region.contentStart + vDoc.offsetAt(raw.textEdit.range.start);
          const endAbs = region.contentStart + vDoc.offsetAt(raw.textEdit.range.end);
          item.range = new vscode.Range(
            document.positionAt(startAbs),
            document.positionAt(endAbs)
          );
          const text = raw.textEdit.newText;
          item.insertText =
            raw.insertTextFormat === 2 ? new vscode.SnippetString(text) : text;
        } else if (raw.insertText) {
          item.insertText =
            raw.insertTextFormat === 2
              ? new vscode.SnippetString(raw.insertText)
              : raw.insertText;
        }

        item.sortText = `1_html_${raw.sortText ?? raw.label}`;
        items.push(item);
      }

      // 4. Dyslexia-friendly fuzzy HTML tag / attribute suggestions
      if (enableTypo && !tagPos.inQuote) {
        if (!tagPos.inAttrs) {
          // Typing `<btuton` or bare `btuton`
          const tagMatch = /(<)?([a-zA-Z]{3,16})$/.exec(linePrefix);
          if (tagMatch && !/<\/[a-zA-Z]*$/.test(linePrefix)) {
            const hasLt = Boolean(tagMatch[1]);
            const typed = tagMatch[2];
            const suggestions = findTypoSuggestions(typed, HTML5_TAGS, { maxResults: 3 });
            const replaceRange = new vscode.Range(
              position.line,
              position.character - tagMatch[0].length,
              position.line,
              position.character
            );
            for (const sug of suggestions) {
              const tag = sug.candidate;
              const isVoid = VOID_HTML_TAGS.has(tag);
              const item = new vscode.CompletionItem(
                { label: `<${tag}>`, description: `¿Quisiste decir <${tag}>?` },
                vscode.CompletionItemKind.Snippet
              );
              item.range = replaceRange;
              const built = buildHtmlTagSnippet(tag);
              item.insertText = new vscode.SnippetString(built.snippet);
              item.filterText = `${hasLt ? '<' : ''}${typed} ${tag}`;
              item.sortText = `00_typo_tag_${tag}`;
              item.detail = `Corrección sugerida para "${typed}" -> <${tag}>`;
              items.push(item);
            }
          }
        } else {
          // Typing misspelled HTML attribute like `calss` or `tpye`
          const attrMatch = /(?:^|\s)([a-zA-Z-]{3,20})$/.exec(linePrefix);
          if (attrMatch) {
            const typed = attrMatch[1];
            const suggestions = findTypoSuggestions(typed, COMMON_HTML_ATTRIBUTES, {
              maxResults: 3,
            });
            const replaceRange = new vscode.Range(
              position.line,
              position.character - typed.length,
              position.line,
              position.character
            );
            for (const sug of suggestions) {
              const attr = sug.candidate;
              const item = new vscode.CompletionItem(
                { label: attr, description: `¿Quisiste decir ${attr}?` },
                vscode.CompletionItemKind.Property
              );
              item.range = replaceRange;
              item.insertText = new vscode.SnippetString(`${attr}="$1"$0`);
              item.filterText = `${typed} ${attr}`;
              item.sortText = `00_typo_attr_${attr}`;
              item.detail = `Corrección sugerida para "${typed}" -> ${attr}`;
              items.push(item);
            }
          }
        }
      }
    }

    return items.length > 0 ? items : undefined;
  }
}

/**
 * MDN Hover documentation for HTML5 tags & attributes inside `lit.html\`...\``.
 */
export class LitHtml5HoverProvider implements vscode.HoverProvider {
  provideHover(
    document: vscode.TextDocument,
    position: vscode.Position
  ): vscode.Hover | undefined {
    const cfg = vscode.workspace.getConfiguration('litTemplateDx');
    if (!cfg.get<boolean>('html5Autocomplete', true)) return undefined;

    const fullText = document.getText();
    const offset = document.offsetAt(position);
    const regions = scanInlineTemplates(fullText);
    const region = findTemplateAtOffset(regions, offset, ['html', 'svg']);
    if (!region) return undefined;

    const vDoc = buildVirtualHtmlDoc(region);
    const htmlDoc = htmlLanguageService.parseHTMLDocument(vDoc);
    const vPos = vDoc.positionAt(offset - region.contentStart);
    const hover = htmlLanguageService.doHover(vDoc, vPos, htmlDoc);
    if (!hover || !hover.contents) return undefined;

    const md = new vscode.MarkdownString();
    if (typeof hover.contents === 'string') {
      md.appendMarkdown(hover.contents);
    } else if ('value' in hover.contents) {
      md.appendMarkdown(hover.contents.value);
    } else if (Array.isArray(hover.contents)) {
      for (const c of hover.contents) {
        md.appendMarkdown(typeof c === 'string' ? c : c.value);
        md.appendMarkdown('\n\n');
      }
    }

    let range: vscode.Range | undefined;
    if (hover.range) {
      const startAbs = region.contentStart + vDoc.offsetAt(hover.range.start);
      const endAbs = region.contentStart + vDoc.offsetAt(hover.range.end);
      range = new vscode.Range(document.positionAt(startAbs), document.positionAt(endAbs));
    }

    return new vscode.Hover(md, range);
  }
}

/**
 * Native Auto Rename Tag (`LinkedEditingRangeProvider`) for opening & closing tags inside `lit.html\`...\``.
 */
export class LitLinkedEditingProvider implements vscode.LinkedEditingRangeProvider {
  provideLinkedEditingRanges(
    document: vscode.TextDocument,
    position: vscode.Position
  ): vscode.LinkedEditingRanges | undefined {
    const cfg = vscode.workspace.getConfiguration('litTemplateDx');
    if (!cfg.get<boolean>('autoRenameTag', true)) return undefined;

    const fullText = document.getText();
    const offset = document.offsetAt(position);
    const regions = scanInlineTemplates(fullText);
    const region = findTemplateAtOffset(regions, offset, ['html', 'svg']);
    if (!region) return undefined;

    const analysis = analyzeTemplateTags(region);
    for (const pair of analysis.pairs) {
      const inOpen = offset >= pair.open.nameStart && offset <= pair.open.nameEnd;
      const inClose = offset >= pair.close.nameStart && offset <= pair.close.nameEnd;
      if (inOpen || inClose) {
        return new vscode.LinkedEditingRanges(
          [
            new vscode.Range(
              document.positionAt(pair.open.nameStart),
              document.positionAt(pair.open.nameEnd)
            ),
            new vscode.Range(
              document.positionAt(pair.close.nameStart),
              document.positionAt(pair.close.nameEnd)
            ),
          ],
          /[a-zA-Z0-9_:-]+/
        );
      }
    }
    return undefined;
  }
}

/**
 * Matching tag highlight (`DocumentHighlightProvider`) + multiline tag folding (`FoldingRangeProvider`).
 */
export class LitTagHighlightAndFoldingProvider
  implements vscode.DocumentHighlightProvider, vscode.FoldingRangeProvider
{
  provideDocumentHighlights(
    document: vscode.TextDocument,
    position: vscode.Position
  ): vscode.DocumentHighlight[] | undefined {
    const fullText = document.getText();
    const offset = document.offsetAt(position);
    const regions = scanInlineTemplates(fullText);
    const region = findTemplateAtOffset(regions, offset, ['html', 'svg']);
    if (!region) return undefined;

    const analysis = analyzeTemplateTags(region);
    for (const pair of analysis.pairs) {
      const inOpen = offset >= pair.open.nameStart && offset <= pair.open.nameEnd;
      const inClose = offset >= pair.close.nameStart && offset <= pair.close.nameEnd;
      if (inOpen || inClose) {
        return [
          new vscode.DocumentHighlight(
            new vscode.Range(
              document.positionAt(pair.open.nameStart),
              document.positionAt(pair.open.nameEnd)
            ),
            vscode.DocumentHighlightKind.Read
          ),
          new vscode.DocumentHighlight(
            new vscode.Range(
              document.positionAt(pair.close.nameStart),
              document.positionAt(pair.close.nameEnd)
            ),
            vscode.DocumentHighlightKind.Read
          ),
        ];
      }
    }
    return undefined;
  }

  provideFoldingRanges(document: vscode.TextDocument): vscode.FoldingRange[] {
    const fullText = document.getText();
    const regions = scanInlineTemplates(fullText);
    const folds: vscode.FoldingRange[] = [];

    for (const region of regions) {
      if (region.kind !== 'html' && region.kind !== 'svg') continue;
      const analysis = analyzeTemplateTags(region);
      for (const pair of analysis.pairs) {
        const startLine = document.positionAt(pair.open.start).line;
        const endLine = document.positionAt(pair.close.end).line;
        if (endLine > startLine + 1) {
          folds.push(new vscode.FoldingRange(startLine, endLine - 1));
        }
      }
    }

    return folds;
  }
}

/**
 * Formats all `lit.html\`...\`` / `html\`...\`` blocks inside a document (or selected range)
 * cleanly without touching outer TS/JS formatting managed by Biome.
 */
export function buildFormatLitTemplatesEdits(
  document: vscode.TextDocument,
  range?: vscode.Range
): vscode.TextEdit[] {
  const fullText = document.getText();
  const regions = scanInlineTemplates(fullText);
  const indentUnit = getIndentUnitForDocument(document);
  const edits: vscode.TextEdit[] = [];

  for (const region of regions) {
    if (region.kind !== 'html' && region.kind !== 'svg') continue;
    const tplRange = new vscode.Range(
      document.positionAt(region.contentStart),
      document.positionAt(region.contentEnd)
    );
    if (range && !range.intersection(tplRange)) continue;

    // Skip regions that contain nested inline templates inside `${...}` to avoid overlapping edits
    const hasNested = regions.some(
      (other) =>
        other !== region &&
        other.contentStart > region.contentStart &&
        other.contentEnd < region.contentEnd
    );
    if (hasNested) continue;

    const openLine = document.lineAt(document.positionAt(region.backtickStart).line).text;
    const baseIndentMatch = /^([ \t]*)/.exec(openLine);
    const baseIndent = baseIndentMatch ? baseIndentMatch[1] : '';

    const formatted = formatInlineHtmlTemplate(region, baseIndent, indentUnit);
    if (formatted !== region.content) {
      edits.push(vscode.TextEdit.replace(tplRange, formatted));
    }
  }

  return edits;
}

/**
 * Registers:
 * - Active Auto Rename Tag (works out of the box even when VS Code's `editor.linkedEditing` is false)
 * - Auto Close Tag (`>` and `</`)
 * - Auto Indent on Enter between `<div>|</div>`
 * inside `lit.html\`...\`` / `html\`...\``.
 */
export function registerAutoCloseAndIndent(
  context: vscode.ExtensionContext,
  supportedLanguages: Set<string>
): void {
  let internalEdit = false;
  const docSnapshots = new Map<string, string>();

  // Seed snapshots for already-open documents
  for (const doc of vscode.workspace.textDocuments) {
    if (supportedLanguages.has(doc.languageId)) {
      docSnapshots.set(doc.uri.toString(), doc.getText());
    }
  }

  context.subscriptions.push(
    vscode.workspace.onDidOpenTextDocument((doc) => {
      if (supportedLanguages.has(doc.languageId)) {
        docSnapshots.set(doc.uri.toString(), doc.getText());
      }
    }),
    vscode.workspace.onDidCloseTextDocument((doc) => {
      docSnapshots.delete(doc.uri.toString());
    }),
    vscode.workspace.onDidChangeTextDocument(async (event) => {
      const doc = event.document;
      if (!supportedLanguages.has(doc.languageId)) return;

      const uriKey = doc.uri.toString();
      const beforeText = docSnapshots.get(uriKey);
      const fullText = doc.getText();
      // Always refresh snapshot immediately for next event
      docSnapshots.set(uriKey, fullText);

      if (internalEdit) return;
      if (event.contentChanges.length !== 1) return;

      const editor = vscode.window.activeTextEditor;
      if (!editor || editor.document !== doc) return;

      const change = event.contentChanges[0];
      const text = change.text;
      const cfg = vscode.workspace.getConfiguration('litTemplateDx');

      // Case 0: Active Auto Rename Tag (skip if VS Code's native `editor.linkedEditing` is already enabled)
      const linkedEditingEnabled = vscode.workspace
        .getConfiguration('editor', doc.uri)
        .get<boolean>('linkedEditing', false);
      if (
        beforeText !== undefined &&
        !linkedEditingEnabled &&
        cfg.get<boolean>('autoRenameTag', true) &&
        (change.rangeLength > 0 || text.length > 0)
      ) {
        const renameEdit = computeAutoRenameTagEdit(beforeText, fullText, {
          rangeOffset: change.rangeOffset,
          rangeLength: change.rangeLength,
          text,
        });
        if (renameEdit) {
          internalEdit = true;
          try {
            const targetRange = new vscode.Range(
              doc.positionAt(renameEdit.targetStart),
              doc.positionAt(renameEdit.targetEnd)
            );
            await editor.edit(
              (eb) => eb.replace(targetRange, renameEdit.newName),
              { undoStopBefore: false, undoStopAfter: false }
            );
            docSnapshots.set(uriKey, doc.getText());
          } finally {
            internalEdit = false;
          }
          return;
        }
      }

      if (!text) return;

      const regions = scanInlineTemplates(fullText);

      // Case 1: Auto Close Tag when typing `>`
      if (text === '>' && cfg.get<boolean>('autoCloseTag', true)) {
        const afterOffset = doc.offsetAt(change.range.start) + 1;
        const region = findTemplateAtOffset(regions, afterOffset, ['html', 'svg']);
        if (!region) return;

        // Ignore `/>`, `=>`, or closing tag `</div|`
        const line = doc.lineAt(change.range.start.line).text;
        const beforeGt = line.slice(0, change.range.start.character);
        if (beforeGt.endsWith('/') || beforeGt.endsWith('=')) return;

        // Find the opening tag that just closed at `afterOffset`
        const analysis = analyzeTemplateTags(region);
        const justClosed = analysis.tags.find((t) => !t.isClosing && t.end === afterOffset);
        if (!justClosed || justClosed.isSelfClosing || justClosed.isVoid) return;

        // Do not double-close if an immediate matching closing tag already exists right after cursor
        const afterText = fullText.slice(afterOffset, afterOffset + justClosed.name.length + 10);
        if (new RegExp(`^\\s*</${justClosed.name}\\s*>`, 'i').test(afterText)) return;

        // Only auto-close if there is at least one unclosed opening tag of this same name in the template
        // (handles nested same-name tags like `<div><div>|</div>` where outer `</div>` temporarily pairs with inner `<div>`)
        if (!analysis.unclosed.some((u) => u.lowerName === justClosed.lowerName)) return;

        internalEdit = true;
        try {
          const insertPos = doc.positionAt(afterOffset);
          await editor.edit(
            (eb) => eb.insert(insertPos, `</${justClosed.name}>`),
            { undoStopBefore: false, undoStopAfter: true }
          );
          editor.selection = new vscode.Selection(insertPos, insertPos);
        } finally {
          internalEdit = false;
        }
        return;
      }

      // Case 2: Auto Close nearest open tag when typing `/` right after `<` (`</`)
      if (text === '/' && cfg.get<boolean>('autoCloseTag', true)) {
        const afterOffset = doc.offsetAt(change.range.start) + 1;
        const region = findTemplateAtOffset(regions, afterOffset, ['html', 'svg']);
        if (!region) return;

        const beforeCursor = fullText.slice(Math.max(0, afterOffset - 2), afterOffset);
        if (beforeCursor !== '</') return;

        const afterChar = fullText[afterOffset] ?? '';
        if (/[a-zA-Z0-9-]/.test(afterChar)) return;

        const openTag = findNearestUnclosedTagBefore(region, afterOffset - 2);
        if (!openTag) return;

        internalEdit = true;
        try {
          const insertPos = doc.positionAt(afterOffset);
          const suffix = afterChar === '>' ? openTag.name : `${openTag.name}>`;
          await editor.edit(
            (eb) => eb.insert(insertPos, suffix),
            { undoStopBefore: false, undoStopAfter: true }
          );
          const endPos = doc.positionAt(afterOffset + suffix.length);
          editor.selection = new vscode.Selection(endPos, endPos);
        } finally {
          internalEdit = false;
        }
        return;
      }

      // Case 3: Auto-indent on Enter between `<div>|</div>`
      if (
        (text === '\n' || text === '\r\n' || /^\r?\n[ \t]*$/.test(text)) &&
        cfg.get<boolean>('autoIndentOnEnter', true)
      ) {
        const insertStart = doc.offsetAt(change.range.start);
        const afterOffset = insertStart + text.length;
        const region = findTemplateAtOffset(regions, afterOffset, ['html', 'svg']);
        if (!region) return;

        const prevLineIdx = change.range.start.line;
        const prevLine = doc.lineAt(prevLineIdx).text;
        const nextText = fullText.slice(afterOffset, afterOffset + 80);

        const openEndMatch = /<([a-zA-Z][a-zA-Z0-9-]*)(?:\s[^>]*)?>\s*$/.exec(prevLine);
        const closeStartMatch = /^<\/([a-zA-Z][a-zA-Z0-9-]*)\s*>/.exec(nextText);
        if (
          !openEndMatch ||
          !closeStartMatch ||
          openEndMatch[1].toLowerCase() !== closeStartMatch[1].toLowerCase()
        ) {
          return;
        }

        const baseIndent = /^([ \t]*)/.exec(prevLine)?.[1] ?? '';
        const indentUnit = getIndentUnitForDocument(doc);
        const eol = doc.eol === vscode.EndOfLine.CRLF ? '\r\n' : '\n';
        const desired = `${eol}${baseIndent}${indentUnit}${eol}${baseIndent}`;

        internalEdit = true;
        try {
          const replaceRange = new vscode.Range(
            doc.positionAt(insertStart),
            doc.positionAt(afterOffset)
          );
          await editor.edit(
            (eb) => eb.replace(replaceRange, desired),
            { undoStopBefore: false, undoStopAfter: true }
          );
          const cursorPos = new vscode.Position(
            prevLineIdx + 1,
            baseIndent.length + indentUnit.length
          );
          editor.selection = new vscode.Selection(cursorPos, cursorPos);
        } finally {
          internalEdit = false;
        }
      }
    })
  );
}
