import fs from 'node:fs';
import path from 'node:path';
import * as vscode from 'vscode';
import {
  collectDocumentCssSymbols,
  collectLinkedComponentSelectors,
  parseCssSymbols,
} from '../core/cssSibling.ts';
import {
  findTemplateAtOffset,
  scanInlineTemplates,
} from '../core/templateScanner.ts';

/**
 * Autocompletes CSS classes from sibling `*.css?inline` files inside `class="..."`
 * and CSS variables inside `var(--...)` / `style="..."` within `lit.html\`...\`` and `css\`...\``.
 */
export class SiblingCssCompletionProvider implements vscode.CompletionItemProvider {
  provideCompletionItems(
    document: vscode.TextDocument,
    position: vscode.Position
  ): vscode.CompletionItem[] | undefined {
    const cfg = vscode.workspace.getConfiguration('litTemplateDx');
    if (!cfg.get<boolean>('siblingCssCompletion', true)) return undefined;

    const fullText = document.getText();
    const offset = document.offsetAt(position);
    const regions = scanInlineTemplates(fullText);
    const region = findTemplateAtOffset(regions, offset, ['html', 'svg', 'css']);
    if (!region) return undefined;

    const linePrefix = document.lineAt(position.line).text.slice(0, position.character);

    // 1. Inside `class="... |"` in HTML/SVG template
    if (region.kind === 'html' || region.kind === 'svg') {
      const classAttrMatch = /\bclass\s*=\s*["']([^"']*)$/.exec(linePrefix);
      if (classAttrMatch) {
        const symbols = collectDocumentCssSymbols(fullText, document.uri.fsPath);
        if (symbols.classes.length === 0) return undefined;

        const existingInAttr = new Set(classAttrMatch[1].trim().split(/\s+/).filter(Boolean));
        const partialMatch = /([a-zA-Z0-9_-]*)$/.exec(classAttrMatch[1]);
        const partial = partialMatch ? partialMatch[1] : '';
        const replaceRange = new vscode.Range(
          position.line,
          position.character - partial.length,
          position.line,
          position.character
        );

        const items: vscode.CompletionItem[] = [];
        for (const cls of symbols.classes) {
          if (existingInAttr.has(cls.name) && cls.name !== partial) continue;
          const relCss = path.basename(cls.filePath);
          const item = new vscode.CompletionItem(
            { label: cls.name, description: relCss },
            vscode.CompletionItemKind.Value
          );
          item.range = replaceRange;
          item.insertText = cls.name;
          item.sortText = `0_css_${cls.name}`;
          item.detail = `.${cls.name} (${relCss}:${cls.line + 1})`;
          item.documentation = new vscode.MarkdownString(`\`\`\`css\n${cls.preview}\n\`\`\``);
          items.push(item);
        }
        return items.length > 0 ? items : undefined;
      }
    }

    // 2. CSS variable completion inside `var(--...)` or `style="...--"` or `css\`...\``
    const varTrigger = /(?:var\(\s*|style\s*=\s*["'][^"']*[:\s(])(--[a-zA-Z0-9_-]*)$/.exec(linePrefix)
      ?? (region.kind === 'css' ? /(--[a-zA-Z0-9_-]*)$/.exec(linePrefix) : null);
    if (varTrigger) {
      const symbols = collectDocumentCssSymbols(fullText, document.uri.fsPath);
      if (symbols.variables.length === 0) return undefined;

      const typed = varTrigger[1];
      const replaceRange = new vscode.Range(
        position.line,
        position.character - typed.length,
        position.line,
        position.character
      );
      return symbols.variables.map((v) => {
        const item = new vscode.CompletionItem(
          { label: v.name, description: v.value },
          vscode.CompletionItemKind.Variable
        );
        item.range = replaceRange;
        item.insertText = v.name;
        item.detail = `${v.name}: ${v.value} (${path.basename(v.filePath)})`;
        return item;
      });
    }

    return undefined;
  }
}

function parseCssColor(raw: string): vscode.Color | null {
  const s = raw.trim().toLowerCase();

  // Hex: #rgb, #rgba, #rrggbb, #rrggbbaa
  if (s.startsWith('#')) {
    const hex = s.slice(1);
    if (hex.length === 3 || hex.length === 4) {
      const r = parseInt(hex[0] + hex[0], 16) / 255;
      const g = parseInt(hex[1] + hex[1], 16) / 255;
      const b = parseInt(hex[2] + hex[2], 16) / 255;
      const a = hex.length === 4 ? parseInt(hex[3] + hex[3], 16) / 255 : 1;
      return new vscode.Color(r, g, b, a);
    }
    if (hex.length === 6 || hex.length === 8) {
      const r = parseInt(hex.slice(0, 2), 16) / 255;
      const g = parseInt(hex.slice(2, 4), 16) / 255;
      const b = parseInt(hex.slice(4, 6), 16) / 255;
      const a = hex.length === 8 ? parseInt(hex.slice(6, 8), 16) / 255 : 1;
      return new vscode.Color(r, g, b, a);
    }
    return null;
  }

  // rgb(r, g, b) / rgba(r, g, b, a)
  const rgbMatch = /^rgba?\(\s*(\d{1,3})\s*[, ]\s*(\d{1,3})\s*[, ]\s*(\d{1,3})(?:\s*[,/]\s*([\d.]+%?))?\s*\)$/.exec(
    s
  );
  if (rgbMatch) {
    const r = Math.min(255, Number(rgbMatch[1])) / 255;
    const g = Math.min(255, Number(rgbMatch[2])) / 255;
    const b = Math.min(255, Number(rgbMatch[3])) / 255;
    let a = 1;
    if (rgbMatch[4]) {
      a = rgbMatch[4].endsWith('%') ? parseFloat(rgbMatch[4]) / 100 : parseFloat(rgbMatch[4]);
    }
    return new vscode.Color(r, g, b, Math.min(1, Math.max(0, a)));
  }

  // hsl(h, s%, l%) / hsla(h, s%, l%, a)
  const hslMatch = /^hsla?\(\s*(\d{1,3})\s*[, ]\s*(\d{1,3})%\s*[, ]\s*(\d{1,3})%(?:\s*[,/]\s*([\d.]+%?))?\s*\)$/.exec(
    s
  );
  if (hslMatch) {
    const h = (Number(hslMatch[1]) % 360) / 360;
    const sat = Math.min(100, Number(hslMatch[2])) / 100;
    const l = Math.min(100, Number(hslMatch[3])) / 100;
    let a = 1;
    if (hslMatch[4]) {
      a = hslMatch[4].endsWith('%') ? parseFloat(hslMatch[4]) / 100 : parseFloat(hslMatch[4]);
    }
    const hue2rgb = (p: number, q: number, t: number): number => {
      let tt = t;
      if (tt < 0) tt += 1;
      if (tt > 1) tt -= 1;
      if (tt < 1 / 6) return p + (q - p) * 6 * tt;
      if (tt < 1 / 2) return q;
      if (tt < 2 / 3) return p + (q - p) * (2 / 3 - tt) * 6;
      return p;
    };
    let r = l;
    let g = l;
    let b = l;
    if (sat !== 0) {
      const q = l < 0.5 ? l * (1 + sat) : l + sat - l * sat;
      const p = 2 * l - q;
      r = hue2rgb(p, q, h + 1 / 3);
      g = hue2rgb(p, q, h);
      b = hue2rgb(p, q, h - 1 / 3);
    }
    return new vscode.Color(r, g, b, Math.min(1, Math.max(0, a)));
  }

  return null;
}

function toHexByte(n: number): string {
  return Math.round(Math.min(1, Math.max(0, n)) * 255)
    .toString(16)
    .padStart(2, '0');
}

/**
 * Provides native VS Code color swatches & color picker inside `style="..."` in `lit.html\`...\``
 * and inside `css\`...\`` / `unsafeCSS(\`...\`)` blocks.
 */
export class LitColorProvider implements vscode.DocumentColorProvider {
  provideDocumentColors(document: vscode.TextDocument): vscode.ColorInformation[] {
    const cfg = vscode.workspace.getConfiguration('litTemplateDx');
    if (!cfg.get<boolean>('colorDecorators', true)) return [];

    const fullText = document.getText();
    const regions = scanInlineTemplates(fullText);
    const colors: vscode.ColorInformation[] = [];
    const colorRegex =
      /#(?:[0-9a-fA-F]{8}|[0-9a-fA-F]{6}|[0-9a-fA-F]{4}|[0-9a-fA-F]{3})\b|rgba?\([^)]+\)|hsla?\([^)]+\)/g;

    const scanSlice = (slice: string, baseOffset: number) => {
      colorRegex.lastIndex = 0;
      let m: RegExpExecArray | null;
      while ((m = colorRegex.exec(slice)) !== null) {
        const parsed = parseCssColor(m[0]);
        if (!parsed) continue;
        const start = document.positionAt(baseOffset + m.index);
        const end = document.positionAt(baseOffset + m.index + m[0].length);
        colors.push(new vscode.ColorInformation(new vscode.Range(start, end), parsed));
      }
    };

    for (const region of regions) {
      if (region.kind === 'css') {
        scanSlice(region.content, region.contentStart);
      } else {
        // Scan inline `style="..."` and `style='...'` attributes inside HTML/SVG templates
        const styleAttrRegex = /\bstyle\s*=\s*(["'])([\s\S]*?)\1/g;
        let sm: RegExpExecArray | null;
        while ((sm = styleAttrRegex.exec(region.content)) !== null) {
          const valStart = sm.index + sm[0].indexOf(sm[1]) + 1;
          scanSlice(sm[2], region.contentStart + valStart);
        }
      }
    }

    // Also scan color literals inside `styleMap({ ... })` objects in Lit files
    const styleMapRegex = /\bstyleMap\s*\(\s*\{([\s\S]*?)\}\s*\)/g;
    let mapMatch: RegExpExecArray | null;
    while ((mapMatch = styleMapRegex.exec(fullText)) !== null) {
      const innerStart = mapMatch.index + mapMatch[0].indexOf('{') + 1;
      scanSlice(mapMatch[1], innerStart);
    }

    return colors;
  }

  provideColorPresentations(color: vscode.Color): vscode.ColorPresentation[] {
    const r = Math.round(color.red * 255);
    const g = Math.round(color.green * 255);
    const b = Math.round(color.blue * 255);
    const a = Number(color.alpha.toFixed(2));

    const hex =
      a < 1
        ? `#${toHexByte(color.red)}${toHexByte(color.green)}${toHexByte(color.blue)}${toHexByte(color.alpha)}`
        : `#${toHexByte(color.red)}${toHexByte(color.green)}${toHexByte(color.blue)}`;
    const rgb = a < 1 ? `rgba(${r}, ${g}, ${b}, ${a})` : `rgb(${r}, ${g}, ${b})`;

    return [new vscode.ColorPresentation(hex), new vscode.ColorPresentation(rgb)];
  }
}

/**
 * Smart relative path completion inside `src="./..."`, `href="./..."` (in `lit.html`),
 * and relative TS/JS imports (`import ... from "./..."`), offering `?inline` automatically for `.css`.
 */
export class SmartPathCompletionProvider implements vscode.CompletionItemProvider {
  provideCompletionItems(
    document: vscode.TextDocument,
    position: vscode.Position
  ): vscode.CompletionItem[] | undefined {
    const cfg = vscode.workspace.getConfiguration('litTemplateDx');
    if (!cfg.get<boolean>('smartPaths', true)) return undefined;

    const linePrefix = document.lineAt(position.line).text.slice(0, position.character);

    // Match either HTML `src`/`href` attribute or ES `import`/`export ... from` relative path
    const htmlPathMatch = /\b(?:src|href|poster)\s*=\s*["'](\.\.?\/[^"']*)$/.exec(linePrefix);
    const importPathMatch = /(?:from\s+|import\s*\(\s*|import\s+)["'](\.\.?\/[^"']*)$/.exec(linePrefix);

    const typedPath = htmlPathMatch?.[1] ?? importPathMatch?.[1];
    if (!typedPath) return undefined;

    const isImportContext = Boolean(importPathMatch);
    const docDir = path.dirname(document.uri.fsPath);
    const lastSlash = typedPath.lastIndexOf('/');
    const dirPart = typedPath.slice(0, lastSlash + 1);
    const partialName = typedPath.slice(lastSlash + 1);
    const searchDir = path.resolve(docDir, dirPart);

    if (!fs.existsSync(searchDir) || !fs.statSync(searchDir).isDirectory()) {
      return undefined;
    }

    let entries: fs.Dirent[];
    try {
      entries = fs.readdirSync(searchDir, { withFileTypes: true });
    } catch {
      return undefined;
    }

    const replaceRange = new vscode.Range(
      position.line,
      position.character - partialName.length,
      position.line,
      position.character
    );

    const items: vscode.CompletionItem[] = [];
    for (const entry of entries) {
      if (entry.name.startsWith('.') || entry.name === 'node_modules' || entry.name === 'dist') {
        continue;
      }

      if (entry.isDirectory()) {
        const item = new vscode.CompletionItem(`${entry.name}/`, vscode.CompletionItemKind.Folder);
        item.range = replaceRange;
        item.insertText = `${entry.name}/`;
        item.command = { command: 'editor.action.triggerSuggest', title: 'Seguir ruta' };
        items.push(item);
        continue;
      }

      if (!entry.isFile()) continue;
      if (path.join(searchDir, entry.name) === document.uri.fsPath) continue;

      if (isImportContext && entry.name.endsWith('.css')) {
        // Offer `?inline` first for Lit styles!
        const inlineItem = new vscode.CompletionItem(
          { label: `${entry.name}?inline`, description: 'estilo Lit (?inline)' },
          vscode.CompletionItemKind.File
        );
        inlineItem.range = replaceRange;
        inlineItem.insertText = `${entry.name}?inline`;
        inlineItem.sortText = `0_css_inline_${entry.name}`;
        items.push(inlineItem);
      }

      const displayName =
        isImportContext && /\.(?:ts|tsx)$/.test(entry.name) && !entry.name.endsWith('.d.ts')
          ? entry.name.replace(/\.(?:ts|tsx)$/, '')
          : entry.name;

      const item = new vscode.CompletionItem(displayName, vscode.CompletionItemKind.File);
      item.range = replaceRange;
      item.insertText = displayName;
      item.detail = entry.name;
      items.push(item);
    }

    return items.length > 0 ? items : undefined;
  }
}

/**
 * Go to Definition (`Ctrl+Click` / `F12`) inside `lit.html\`...\``:
 * 1. On a CSS class inside `class="..."` -> jumps directly to `.class-name` in the imported `.css` file.
 * 2. On a custom element `<my-component>` -> jumps to the relatively imported `.ts`/`.js` file that defines it.
 */
export class LitTemplateDefinitionProvider implements vscode.DefinitionProvider {
  provideDefinition(
    document: vscode.TextDocument,
    position: vscode.Position
  ): vscode.Location | undefined {
    const fullText = document.getText();
    const offset = document.offsetAt(position);
    const regions = scanInlineTemplates(fullText);
    const region = findTemplateAtOffset(regions, offset, ['html', 'svg']);
    if (!region) return undefined;

    const lineText = document.lineAt(position.line).text;

    // 1. Check if cursor is on a class name inside `class="..."`
    const wordRange = document.getWordRangeAtPosition(position, /[a-zA-Z0-9_-]+/);
    if (!wordRange) return undefined;
    const word = document.getText(wordRange);
    const beforeWord = lineText.slice(0, wordRange.start.character);

    if (/\bclass\s*=\s*["'][^"']*$/.test(beforeWord)) {
      const symbols = collectDocumentCssSymbols(fullText, document.uri.fsPath);
      const match = symbols.classes.find((c) => c.name === word);
      if (match) {
        return new vscode.Location(
          vscode.Uri.file(match.filePath),
          new vscode.Position(match.line, match.column)
        );
      }
      return undefined;
    }

    // 2. Check if cursor is on a custom element tag `<my-tag` or `</my-tag`
    if (word.includes('-') && /<\/?$/.test(beforeWord)) {
      const docDir = path.dirname(document.uri.fsPath);
      const relImports = /import\s+(?:[\s\S]*?from\s+)?["'](\.[^"']+)["']/g;
      let m: RegExpExecArray | null;
      while ((m = relImports.exec(fullText)) !== null) {
        const rawSpec = m[1].split('?')[0];
        const baseAbs = path.resolve(docDir, rawSpec);
        const candidates = [baseAbs, `${baseAbs}.ts`, `${baseAbs}.js`, path.join(baseAbs, 'index.ts')];
        for (const cand of candidates) {
          if (!fs.existsSync(cand) || !fs.statSync(cand).isFile()) continue;
          try {
            const content = fs.readFileSync(cand, 'utf8');
            const tagIdx = content.indexOf(`"${word}"`) >= 0
              ? content.indexOf(`"${word}"`)
              : content.indexOf(`'${word}'`);
            if (tagIdx >= 0) {
              const beforeIdx = content.slice(0, tagIdx);
              const targetLine = beforeIdx.split(/\r?\n/).length - 1;
              return new vscode.Location(vscode.Uri.file(cand), new vscode.Position(targetLine, 0));
            }
          } catch {
            // Skip unreadable file
          }
        }
      }
    }

    return undefined;
  }
}

/**
 * Reverse sibling CSS completion (`.ts` -> `.css`):
 * When editing a `.css` stylesheet linked to a Lit component (via `import style from "./comp.css?inline"`),
 * autocompletes `.classes`, `#ids`, and `::part(...)` used in the component's `lit.html` template,
 * highlighting ones that haven't been styled yet first!
 */
export class CssFromComponentCompletionProvider implements vscode.CompletionItemProvider {
  provideCompletionItems(
    document: vscode.TextDocument,
    position: vscode.Position
  ): vscode.CompletionItem[] | undefined {
    const cfg = vscode.workspace.getConfiguration('litTemplateDx');
    if (!cfg.get<boolean>('siblingCssCompletion', true)) return undefined;

    const linePrefix = document.lineAt(position.line).text.slice(0, position.character);
    // Avoid triggering inside CSS property values like `color: #fff` or `margin: 0.5rem`
    const hasPropertyColonBefore = /:[ \t]*[^:{]*$/.test(linePrefix) && !/::?[a-zA-Z-]*$/.test(linePrefix);

    const linked = collectLinkedComponentSelectors(document.uri.fsPath);
    if (linked.files.length === 0) return undefined;

    const existingCss = parseCssSymbols(document.getText(), document.uri.fsPath);
    const definedClasses = new Set(existingCss.classes.map((c) => c.name));
    const definedIds = new Set(
      Array.from(document.getText().matchAll(/(?:^|[\s,+~>(])#([a-zA-Z_-][a-zA-Z0-9_-]*)\s*(?=[{.,:[\s>+~])/gm)).map(
        (m) => m[1]
      )
    );

    // 1. `::part(...)` completion
    const partMatch = /::part\(\s*([a-zA-Z0-9_-]*)$/.exec(linePrefix);
    if (partMatch && linked.parts.length > 0) {
      const partial = partMatch[1] ?? '';
      const replaceRange = new vscode.Range(
        position.line,
        position.character - partial.length,
        position.line,
        position.character
      );
      return linked.parts.map((p) => {
        const compName = path.basename(p.filePath);
        const item = new vscode.CompletionItem(
          { label: p.name, description: `part · ${compName}:${p.line + 1}` },
          vscode.CompletionItemKind.Property
        );
        item.range = replaceRange;
        item.insertText = p.name;
        item.detail = `part="${p.name}" en <${p.tagName ?? 'element'}> (${compName}:${p.line + 1})`;
        return item;
      });
    }

    if (hasPropertyColonBefore) return undefined;

    // 2. `.class` completion (not preceded by a digit like `0.5rem`)
    const classMatch = /(?:^|[\s,+~>(:])(\.([a-zA-Z0-9_-]*))$/.exec(linePrefix);
    if (classMatch && linked.classes.length > 0) {
      const fullToken = classMatch[1];
      const replaceRange = new vscode.Range(
        position.line,
        position.character - fullToken.length,
        position.line,
        position.character
      );
      return linked.classes.map((c) => {
        const compName = path.basename(c.filePath);
        const alreadyStyled = definedClasses.has(c.name);
        const tagNote = c.tagName ? `<${c.tagName}>` : 'classMap';
        const item = new vscode.CompletionItem(
          {
            label: `.${c.name}`,
            description: alreadyStyled
              ? `ya definida · ${compName}:${c.line + 1}`
              : `sin estilizar · ${compName}:${c.line + 1}`,
          },
          vscode.CompletionItemKind.Class
        );
        item.range = replaceRange;
        item.insertText = `.${c.name}`;
        item.filterText = `.${c.name} ${c.name}`;
        item.sortText = `${alreadyStyled ? '1' : '0'}_cls_${c.name}`;
        item.detail = `Usada en ${tagNote} (${compName}:${c.line + 1})`;
        item.documentation = new vscode.MarkdownString(
          `Clase **\`.${c.name}\`** usada en \`${tagNote}\` dentro de \`${compName}\` (línea ${c.line + 1}).`
        );
        return item;
      });
    }

    // 3. `#id` completion
    const idMatch = /(?:^|[\s,+~>(])(#([a-zA-Z0-9_-]*))$/.exec(linePrefix);
    if (idMatch && linked.ids.length > 0) {
      const fullToken = idMatch[1];
      const replaceRange = new vscode.Range(
        position.line,
        position.character - fullToken.length,
        position.line,
        position.character
      );
      return linked.ids.map((id) => {
        const compName = path.basename(id.filePath);
        const alreadyStyled = definedIds.has(id.name);
        const tagNote = id.tagName ? `<${id.tagName}>` : 'template';
        const item = new vscode.CompletionItem(
          {
            label: `#${id.name}`,
            description: alreadyStyled
              ? `ya definido · ${compName}:${id.line + 1}`
              : `sin estilizar · ${compName}:${id.line + 1}`,
          },
          vscode.CompletionItemKind.Reference
        );
        item.range = replaceRange;
        item.insertText = `#${id.name}`;
        item.filterText = `#${id.name} ${id.name}`;
        item.sortText = `${alreadyStyled ? '1' : '0'}_id_${id.name}`;
        item.detail = `ID usado en ${tagNote} (${compName}:${id.line + 1})`;
        item.documentation = new vscode.MarkdownString(
          `ID **\`#${id.name}\`** usado en \`${tagNote}\` dentro de \`${compName}\` (línea ${id.line + 1}).`
        );
        return item;
      });
    }

    return undefined;
  }
}

/**
 * Reverse Go to Definition (`Ctrl+Click` / `F12`) from `.class` or `#id` in a linked `.css` file
 * directly to the line in the Lit component `.ts` where that class or ID is used!
 */
export class CssToComponentDefinitionProvider implements vscode.DefinitionProvider {
  provideDefinition(
    document: vscode.TextDocument,
    position: vscode.Position
  ): vscode.Location | undefined {
    const wordRange = document.getWordRangeAtPosition(position, /[.#][a-zA-Z_-][a-zA-Z0-9_-]*/);
    if (!wordRange) return undefined;
    const token = document.getText(wordRange);
    const prefix = token[0];
    const name = token.slice(1);
    if (prefix !== '.' && prefix !== '#') return undefined;

    const linked = collectLinkedComponentSelectors(document.uri.fsPath);
    const match =
      prefix === '.'
        ? linked.classes.find((c) => c.name === name)
        : linked.ids.find((i) => i.name === name);

    if (!match) return undefined;
    return new vscode.Location(vscode.Uri.file(match.filePath), new vscode.Position(match.line, 0));
  }
}
