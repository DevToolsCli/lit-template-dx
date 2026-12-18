import * as vscode from 'vscode';
import {
  LIT_DECORATORS,
  LIT_DECORATOR_NAMES,
  LIT_DIRECTIVES,
  LIT_DIRECTIVE_NAMES,
  LIT_LIFECYCLE_METHODS,
  LIT_LIFECYCLE_NAMES,
  computeNamedImportEdit,
  isCursorInLitClassBody,
  type PlannedNamedImportEdit,
} from '../core/litCatalog.ts';
import {
  findTemplateAtOffset,
  scanInlineTemplates,
} from '../core/templateScanner.ts';
import { findTypoSuggestions } from '../core/typoEngine.ts';

function toTextEdit(edit: PlannedNamedImportEdit): vscode.TextEdit {
  if (edit.replaceLine !== undefined && edit.replaceEndCol !== undefined) {
    return vscode.TextEdit.replace(
      new vscode.Range(edit.replaceLine, 0, edit.replaceLine, edit.replaceEndCol),
      edit.text
    );
  }
  return vscode.TextEdit.insert(new vscode.Position(edit.insertLine, 0), edit.text);
}

/**
 * Autocompletes:
 * 1. All Lit decorators (`@customElement`, `@property`, `@state`, `@query`, `@queryAll`, `@queryAsync`,
 *    `@queryAssignedElements`, `@queryAssignedNodes`, `@eventOptions`) with automatic `lit/decorators.js` import merge.
 * 2. All Lit lifecycle methods (`connectedCallback`, `shouldUpdate`, `willUpdate`, `render`, `firstUpdated`,
 *    `updated`, `disconnectedCallback`, etc.) ordered by lifecycle phase with clear explanations.
 * 3. All `unsafe*` & Lit directives (`unsafeHTML`, `unsafeSVG`, `unsafeMathML`, `unsafeStatic`, `staticHtml`,
 *    `unsafeCSS`, `when`, `map`, `repeat`, `classMap`, `styleMap`, `live`, `ref`, `guard`, `cache`, `nothing`)
 *    with automatic import insertion.
 * Includes dyslexia-friendly transposition matching on all three categories.
 */
export class LitClassHelpersCompletionProvider implements vscode.CompletionItemProvider {
  provideCompletionItems(
    document: vscode.TextDocument,
    position: vscode.Position
  ): vscode.CompletionItem[] | undefined {
    const cfg = vscode.workspace.getConfiguration('litTemplateDx');
    if (!cfg.get<boolean>('litClassHelpers', true)) return undefined;
    const enableTypo = cfg.get<boolean>('typoAssist', true);

    const fullText = document.getText();
    const offset = document.offsetAt(position);
    const regions = scanInlineTemplates(fullText);
    // Do NOT trigger inside raw HTML content of `lit.html\`...\`` (only in TS/JS code or inside `${...}`)
    if (findTemplateAtOffset(regions, offset, ['html', 'svg', 'css'])) {
      return undefined;
    }

    const classCtx = isCursorInLitClassBody(fullText, offset);
    if (!classCtx.isLitFile) return undefined;

    const linePrefix = document.lineAt(position.line).text.slice(0, position.character);
    const items: vscode.CompletionItem[] = [];

    // 1. Decorators: `@...` on class body or top-level (for `@customElement`)
    const decMatch = /^\s*(@([a-zA-Z]*))$/.exec(linePrefix);
    if (decMatch && !classCtx.inMethodBody) {
      const fullToken = decMatch[1];
      const typedName = decMatch[2] ?? '';
      const replaceRange = new vscode.Range(
        position.line,
        position.character - fullToken.length,
        position.line,
        position.character
      );

      for (const dec of LIT_DECORATORS) {
        if (!classCtx.inLitClass && dec.name !== 'customElement') continue;
        const importEdit = computeNamedImportEdit(fullText, dec.importModule, dec.name);
        const item = new vscode.CompletionItem(
          { label: `@${dec.name}`, description: dec.summary },
          vscode.CompletionItemKind.Function
        );
        item.range = replaceRange;
        item.insertText = new vscode.SnippetString(dec.snippet);
        item.filterText = `@${dec.name} ${dec.name}`;
        item.sortText = `0_dec_${dec.name}`;
        item.detail = `${dec.preview}  (${dec.importModule})`;
        const md = new vscode.MarkdownString();
        md.appendMarkdown(`**\`@${dec.name}\`** — \`${dec.importModule}\`\n\n`);
        md.appendCodeblock(dec.preview, 'typescript');
        md.appendMarkdown(`${dec.docs}\n`);
        if (importEdit) {
          md.appendMarkdown(`\n_Auto-import:_ \`${importEdit.text.trim()}\``);
        }
        item.documentation = md;
        if (importEdit) item.additionalTextEdits = [toTextEdit(importEdit)];
        items.push(item);
      }

      // Dyslexia-friendly fuzzy decorator suggestion (`@proeprty` -> `@property`, `@qeury` -> `@query`)
      if (enableTypo && typedName.length >= 3) {
        const typoMatches = findTypoSuggestions(typedName, LIT_DECORATOR_NAMES, { maxResults: 3 });
        for (const tm of typoMatches) {
          const dec = LIT_DECORATORS.find((d) => d.name === tm.candidate);
          if (!dec) continue;
          const importEdit = computeNamedImportEdit(fullText, dec.importModule, dec.name);
          const item = new vscode.CompletionItem(
            { label: `@${dec.name}`, description: `¿Quisiste decir @${dec.name}?` },
            vscode.CompletionItemKind.Function
          );
          item.range = replaceRange;
          item.insertText = new vscode.SnippetString(dec.snippet);
          item.filterText = `@${typedName} @${dec.name}`;
          item.sortText = `00_typo_dec_${dec.name}`;
          item.detail = `Corrección sugerida: @${dec.name} (${dec.importModule})`;
          if (importEdit) item.additionalTextEdits = [toTextEdit(importEdit)];
          items.push(item);
        }
      }

      return items.length > 0 ? items : undefined;
    }

    // 2. Lit Lifecycle methods (inside Lit class body, outside method bodies)
    if (classCtx.inLitClass) {
      const wordMatch = /^\s*(?:(?:protected|public|private|override|async)\s+)*([a-zA-Z]{2,})$/.exec(
        linePrefix
      );
      if (wordMatch) {
        const typed = wordMatch[1];
        const replaceStartCol = linePrefix.indexOf(linePrefix.trimStart());
        const replaceRange = new vscode.Range(
          position.line,
          replaceStartCol,
          position.line,
          position.character
        );

        for (const lc of LIT_LIFECYCLE_METHODS) {
          const item = new vscode.CompletionItem(
            { label: lc.name, description: lc.phaseLabel },
            vscode.CompletionItemKind.Method
          );
          item.range = replaceRange;
          item.insertText = new vscode.SnippetString(lc.snippet);
          item.filterText = `${lc.name} override ${lc.name} protected override ${lc.name}`;
          item.sortText = `0_lc_${lc.phaseOrder}_${lc.name}`;
          item.detail = lc.summary;
          const md = new vscode.MarkdownString();
          md.appendMarkdown(`**\`${lc.name}()\`** — _${lc.phaseLabel}_\n\n`);
          md.appendCodeblock(lc.preview, 'typescript');
          md.appendMarkdown(lc.docs);
          item.documentation = md;
          items.push(item);
        }

        // Dyslexia-friendly fuzzy lifecycle suggestions (`firtsUpdated`, `willUpdtae`, `conectedCallback`)
        if (enableTypo && typed.length >= 3) {
          const typoMatches = findTypoSuggestions(typed, LIT_LIFECYCLE_NAMES, { maxResults: 3 });
          for (const tm of typoMatches) {
            const lc = LIT_LIFECYCLE_METHODS.find((m) => m.name === tm.candidate);
            if (!lc) continue;
            const item = new vscode.CompletionItem(
              { label: lc.name, description: `¿Quisiste decir ${lc.name}?` },
              vscode.CompletionItemKind.Method
            );
            item.range = replaceRange;
            item.insertText = new vscode.SnippetString(lc.snippet);
            item.filterText = `${typed} ${lc.name}`;
            item.sortText = `00_typo_lc_${lc.name}`;
            item.detail = `Corrección ciclo de vida: ${lc.summary}`;
            items.push(item);
          }
        }
      }
    }

    // 3. `unsafe*` & Lit directives inside methods / `${...}` expressions / top-level expressions
    const dirMatch = /(?:^|[\s(=,?:!+&|;${])([a-zA-Z]{2,})$/.exec(linePrefix);
    if (dirMatch) {
      const typed = dirMatch[1];
      const lowerTyped = typed.toLowerCase();
      const replaceRange = new vscode.Range(
        position.line,
        position.character - typed.length,
        position.line,
        position.character
      );

      for (const dir of LIT_DIRECTIVES) {
        if (
          !dir.name.toLowerCase().startsWith(lowerTyped) &&
          !(lowerTyped.startsWith('unsafe') && dir.isUnsafe)
        ) {
          continue;
        }
        const importEdit = computeNamedImportEdit(fullText, dir.importModule, dir.importName);
        const item = new vscode.CompletionItem(
          {
            label: dir.name,
            description: dir.isUnsafe ? `unsafe* · ${dir.importModule}` : dir.importModule,
          },
          vscode.CompletionItemKind.Function
        );
        item.range = replaceRange;
        item.insertText = new vscode.SnippetString(dir.snippet);
        item.sortText = `0_dir_${dir.name}`;
        item.detail = `${dir.preview} — ${dir.summary}`;
        const md = new vscode.MarkdownString();
        md.appendMarkdown(`**\`${dir.name}\`** (\`${dir.importModule}\`)\n\n`);
        md.appendCodeblock(dir.preview, 'typescript');
        md.appendMarkdown(dir.docs);
        if (importEdit) {
          md.appendMarkdown(`\n\n_Auto-import:_ \`${importEdit.text.trim()}\``);
        }
        item.documentation = md;
        if (importEdit) item.additionalTextEdits = [toTextEdit(importEdit)];
        items.push(item);
      }

      // Dyslexia-friendly fuzzy directive suggestions (`unsfaeHTML` -> `unsafeHTML`, `rpeeat` -> `repeat`)
      if (enableTypo && typed.length >= 3) {
        const typoMatches = findTypoSuggestions(typed, LIT_DIRECTIVE_NAMES, { maxResults: 3 });
        for (const tm of typoMatches) {
          const dir = LIT_DIRECTIVES.find((d) => d.name === tm.candidate);
          if (!dir) continue;
          const importEdit = computeNamedImportEdit(fullText, dir.importModule, dir.importName);
          const item = new vscode.CompletionItem(
            { label: dir.name, description: `¿Quisiste decir ${dir.name}?` },
            vscode.CompletionItemKind.Function
          );
          item.range = replaceRange;
          item.insertText = new vscode.SnippetString(dir.snippet);
          item.filterText = `${typed} ${dir.name}`;
          item.sortText = `00_typo_dir_${dir.name}`;
          item.detail = `Corrección directiva Lit: ${dir.preview}`;
          if (importEdit) item.additionalTextEdits = [toTextEdit(importEdit)];
          items.push(item);
        }
      }
    }

    return items.length > 0 ? items : undefined;
  }
}
