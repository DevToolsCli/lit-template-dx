import fs from 'node:fs';
import path from 'node:path';
import * as vscode from 'vscode';
import {
  buildMaskedHtmlContent,
  findTemplateAtOffset,
  scanInlineTemplates,
} from '../core/templateScanner.ts';

export const LIT_NX_EXTENSION_ID = 'devtoolscli.lit-nx-devlayer';

export type LocalPropBindingKind = 'attribute' | 'boolean' | 'property';

export interface LocalLitPropInfo {
  name: string;
  attributeName?: string;
  type: string;
  defaultValue?: string;
  bindingKind: LocalPropBindingKind;
  description?: string;
}

export interface LocalLitEventInfo {
  name: string;
  detailType?: string;
}

export interface LocalLitComponentInfo {
  tag: string;
  className: string;
  filePath: string;
  relPath: string;
  properties: LocalLitPropInfo[];
  events: LocalLitEventInfo[];
}

/**
 * Checks whether the standalone local Lit component provider should be active.
 * In `auto` mode (default), yields automatically whenever `devtoolscli.lit-nx-devlayer` is installed
 * to guarantee zero duplicate suggestions or conflicts.
 */
export function shouldActivateLocalComponentProvider(): boolean {
  const mode = vscode.workspace
    .getConfiguration('litTemplateDx')
    .get<'auto' | 'always' | 'off'>('localComponentAutocomplete', 'auto');

  if (mode === 'off') return false;
  if (mode === 'always') return true;
  return !vscode.extensions.getExtension(LIT_NX_EXTENSION_ID);
}

function findNearestPackageRoot(filePath: string): string {
  let cur = path.dirname(filePath);
  for (let i = 0; i < 8; i++) {
    if (fs.existsSync(path.join(cur, 'package.json'))) return cur;
    const parent = path.dirname(cur);
    if (parent === cur) break;
    cur = parent;
  }
  return path.dirname(filePath);
}

function collectSourceFiles(dir: string, out: string[] = [], depth = 0): string[] {
  if (depth > 6 || !fs.existsSync(dir)) return out;
  let entries: fs.Dirent[];
  try {
    entries = fs.readdirSync(dir, { withFileTypes: true });
  } catch {
    return out;
  }
  for (const e of entries) {
    if (e.name.startsWith('.') || e.name === 'node_modules' || e.name === 'dist') continue;
    const abs = path.join(dir, e.name);
    if (e.isDirectory()) {
      collectSourceFiles(abs, out, depth + 1);
    } else if (
      e.isFile() &&
      /\.(?:ts|tsx|js|jsx)$/.test(e.name) &&
      !e.name.endsWith('.d.ts') &&
      !e.name.endsWith('.test.ts') &&
      !e.name.endsWith('.spec.ts')
    ) {
      out.push(abs);
    }
  }
  return out;
}

function inferPropBinding(typeStr: string, decType: string | null, attrFalse: boolean): LocalPropBindingKind {
  if (attrFalse) return 'property';
  const l = typeStr.toLowerCase();
  const d = (decType ?? '').toLowerCase();
  if (l === 'boolean' || d === 'boolean' || /\bboolean\b/.test(l)) return 'boolean';
  if (l === 'string' || d === 'string') return 'attribute';
  if (
    l === 'number' ||
    d === 'number' ||
    d === 'array' ||
    d === 'object' ||
    l.includes('[]') ||
    /^(?:Array|Record|Map|Set)</.test(typeStr) ||
    /^[A-Z]/.test(typeStr)
  ) {
    return 'property';
  }
  return 'attribute';
}

function extractLocalProps(source: string): LocalLitPropInfo[] {
  const props: LocalLitPropInfo[] = [];
  const rx =
    /@property\s*\(([^)]*)\)\s*(?:(?:public|private|protected|readonly|declare)\s+)*([a-zA-Z_$][a-zA-Z0-9_$]*)\s*[?!]?\s*(?::\s*([^=;\n]+))?(?:\s*=\s*([^;\n]+))?/g;
  let m: RegExpExecArray | null;
  while ((m = rx.exec(source)) !== null) {
    const rawOpts = m[1] ?? '';
    const name = m[2];
    if (!name || props.some((p) => p.name === name)) continue;
    const tsType = m[3]?.trim().replace(/\s+/g, ' ');
    const defaultValue = m[4]?.trim().replace(/\s+/g, ' ');
    const decType = /\btype\s*:\s*([A-Za-z_$][A-Za-z0-9_$]*)/.exec(rawOpts)?.[1] ?? null;
    const attrFalse = /\battribute\s*:\s*false\b/.test(rawOpts);
    const attrStr = /\battribute\s*:\s*["']([^"']+)["']/.exec(rawOpts)?.[1];
    const type =
      tsType ||
      (decType ? decType.toLowerCase() : null) ||
      (defaultValue?.startsWith('"') || defaultValue?.startsWith("'")
        ? 'string'
        : defaultValue === 'true' || defaultValue === 'false'
          ? 'boolean'
          : defaultValue && /^-?\d/.test(defaultValue)
            ? 'number'
            : 'unknown');

    props.push({
      name,
      attributeName: attrFalse ? undefined : (attrStr ?? name.toLowerCase()),
      type,
      defaultValue,
      bindingKind: inferPropBinding(type, decType, attrFalse),
    });
  }
  return props;
}

function extractLocalEvents(source: string): LocalLitEventInfo[] {
  const events: LocalLitEventInfo[] = [];
  const rx = /new\s+CustomEvent(?:\s*<([^>]+)>)?\s*\(\s*["']([a-zA-Z][a-zA-Z0-9:._-]*)["']/g;
  let m: RegExpExecArray | null;
  while ((m = rx.exec(source)) !== null) {
    const name = m[2];
    if (name && !events.some((e) => e.name === name)) {
      events.push({ name, detailType: m[1]?.trim() });
    }
  }
  return events;
}

export function scanLocalProjectComponents(forFilePath: string): LocalLitComponentInfo[] {
  const pkgRoot = findNearestPackageRoot(forFilePath);
  const srcDir = fs.existsSync(path.join(pkgRoot, 'src')) ? path.join(pkgRoot, 'src') : pkgRoot;
  const files = collectSourceFiles(srcDir);
  const components: LocalLitComponentInfo[] = [];
  const seen = new Set<string>();

  const decRx =
    /@customElement\s*\(\s*["']([a-z][a-z0-9-]*)["']\s*\)[\s\S]{0,220}?\bclass\s+([A-Za-z_$][A-Za-z0-9_$]*)/g;
  const defRx =
    /customElements\.define\s*\(\s*["']([a-z][a-z0-9-]*)["']\s*,\s*([A-Za-z_$][A-Za-z0-9_$]*)\s*\)/g;

  for (const filePath of files) {
    let content: string;
    try {
      content = fs.readFileSync(filePath, 'utf8');
    } catch {
      continue;
    }
    if (!content.includes('customElement') && !content.includes('customElements.define')) continue;

    const properties = extractLocalProps(content);
    const events = extractLocalEvents(content);
    const relPath = path.relative(pkgRoot, filePath).replace(/\\/g, '/');

    for (const rx of [decRx, defRx]) {
      rx.lastIndex = 0;
      let m: RegExpExecArray | null;
      while ((m = rx.exec(content)) !== null) {
        const tag = m[1];
        const className = m[2];
        if (!tag.includes('-') || seen.has(tag)) continue;
        seen.add(tag);
        components.push({ tag, className, filePath, relPath, properties, events });
      }
    }
  }

  return components.sort((a, b) => a.tag.localeCompare(b.tag));
}

function computeRelImport(fromFile: string, toFile: string): string {
  let rel = path.relative(path.dirname(fromFile), toFile).replace(/\\/g, '/');
  rel = rel.replace(/\.(?:ts|tsx|js|jsx)$/, '');
  if (!rel.startsWith('.')) rel = `./${rel}`;
  return rel;
}

function buildSideEffectImportEdit(documentText: string, relSpec: string): vscode.TextEdit | null {
  const escaped = relSpec.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const existsRx = new RegExp(`^\\s*import\\b.*["']${escaped}(?:\\.(?:ts|tsx|js|jsx))?["']`, 'm');
  if (existsRx.test(documentText)) return null;

  const lines = documentText.split(/\r?\n/);
  let lastImport = -1;
  for (let i = 0; i < lines.length; i++) {
    if (/^\s*import\b/.test(lines[i])) lastImport = i;
  }
  const quote = (documentText.match(/from\s+'[^']+'/g) ?? []).length >
    (documentText.match(/from\s+"[^"]+"/g) ?? []).length
    ? "'"
    : '"';
  return vscode.TextEdit.insert(
    new vscode.Position(lastImport >= 0 ? lastImport + 1 : 0, 0),
    `import ${quote}${relSpec}${quote};\n`
  );
}

function formatPropExample(prop: LocalLitPropInfo): { label: string; snippet: string; example: string } {
  const attr = prop.attributeName ?? prop.name.toLowerCase();
  if (prop.bindingKind === 'boolean') {
    const def = prop.defaultValue ?? 'true';
    return { label: `?${attr}`, snippet: `?${attr}=\${\${1:${def}}}`, example: `?${attr}=\${true}` };
  }
  if (prop.bindingKind === 'property') {
    const def = prop.defaultValue ?? (prop.type.includes('[]') ? '[]' : prop.type === 'number' ? '0' : prop.name);
    return { label: `.${prop.name}`, snippet: `.${prop.name}=\${\${1:${def}}}`, example: `.${prop.name}=\${${def}}` };
  }
  const unquoted = (prop.defaultValue ?? '').replace(/^["'](.*)["']$/, '$1');
  return {
    label: attr,
    snippet: unquoted ? `${attr}="\${1:${unquoted}}"` : `${attr}="$1"`,
    example: `${attr}="${unquoted || 'texto'}"`,
  };
}

function buildDocsMarkdown(comp: LocalLitComponentInfo, importLine?: string): vscode.MarkdownString {
  const md = new vscode.MarkdownString();
  md.appendMarkdown(`**\`<${comp.tag}>\`** (\`${comp.className}\`) — \`${comp.relPath}\`\n\n`);
  const sampleAttrs = comp.properties
    .slice(0, 3)
    .map((p) => formatPropExample(p).example)
    .join(' ');
  md.appendCodeblock(
    sampleAttrs ? `<${comp.tag} ${sampleAttrs}></${comp.tag}>` : `<${comp.tag}></${comp.tag}>`,
    'html'
  );
  if (comp.properties.length > 0) {
    md.appendMarkdown('\n**Parámetros que recibe:**\n\n');
    md.appendMarkdown('| Parámetro | Tipo | Cómo pasarlo en Lit | Por defecto |\n| --- | --- | --- | --- |\n');
    for (const p of comp.properties.slice(0, 10)) {
      const ex = formatPropExample(p);
      md.appendMarkdown(
        `| \`${p.name}\` | \`${p.type.replace(/\|/g, '\\|')}\` | \`${ex.example}\` | ${p.defaultValue ? `\`${p.defaultValue}\`` : '—'} |\n`
      );
    }
  }
  if (comp.events.length > 0) {
    md.appendMarkdown('\n**Eventos que emite:**\n');
    for (const ev of comp.events.slice(0, 6)) {
      md.appendMarkdown(`- \`@${ev.name}=\${this.on${ev.name.charAt(0).toUpperCase()}${ev.name.slice(1)}}\`\n`);
    }
  }
  if (importLine) {
    md.appendMarkdown(`\n_Auto-import:_ \`${importLine.trim()}\``);
  }
  return md;
}

/**
 * Standalone local Lit component & parameter autocomplete (auto-disabled when `devtoolscli.lit-nx-devlayer`
 * is installed to avoid any overlap or duplication).
 */
export class StandaloneLocalComponentsProvider
  implements vscode.CompletionItemProvider, vscode.HoverProvider
{
  provideCompletionItems(
    document: vscode.TextDocument,
    position: vscode.Position
  ): vscode.CompletionItem[] | undefined {
    if (!shouldActivateLocalComponentProvider()) return undefined;

    const fullText = document.getText();
    const offset = document.offsetAt(position);
    const regions = scanInlineTemplates(fullText);
    const region = findTemplateAtOffset(regions, offset, ['html', 'svg']);
    if (!region) return undefined;

    const allComps = scanLocalProjectComponents(document.uri.fsPath);
    if (allComps.length === 0) return undefined;

    const linePrefix = document.lineAt(position.line).text.slice(0, position.character);
    const maskedBefore = buildMaskedHtmlContent(region).slice(0, offset - region.contentStart);

    // Check if cursor is inside `<known-tag |` attributes
    const openTagMatch = /<([a-z][a-z0-9-]*)\s+[^>]*$/i.exec(maskedBefore);
    if (openTagMatch && !/=\s*["'][^"']*$/.test(linePrefix)) {
      const openTagName = openTagMatch[1].toLowerCase();
      const comp = allComps.find((c) => c.tag.toLowerCase() === openTagName);
      if (!comp) return undefined;

      const typedMatch = /(?:^|\s)([.?@]?[a-zA-Z0-9_$-]*)$/.exec(linePrefix);
      const typed = typedMatch?.[1] ?? '';
      const replaceRange = new vscode.Range(
        position.line,
        position.character - typed.length,
        position.line,
        position.character
      );

      const items: vscode.CompletionItem[] = [];
      for (const prop of comp.properties) {
        const fmt = formatPropExample(prop);
        const item = new vscode.CompletionItem(
          { label: fmt.label, description: `${prop.type} · parámetro Lit` },
          vscode.CompletionItemKind.Property
        );
        item.range = replaceRange;
        item.insertText = new vscode.SnippetString(fmt.snippet);
        item.filterText = `${prop.name} ${fmt.label}`;
        item.sortText = `0_lprop_${prop.name}`;
        items.push(item);
      }
      for (const ev of comp.events) {
        const handler = `on${ev.name.charAt(0).toUpperCase()}${ev.name.slice(1)}`;
        const item = new vscode.CompletionItem(
          { label: `@${ev.name}`, description: 'CustomEvent · evento' },
          vscode.CompletionItemKind.Event
        );
        item.range = replaceRange;
        item.insertText = new vscode.SnippetString(`@${ev.name}=\${\${1:this.${handler}}}`);
        item.filterText = `${ev.name} @${ev.name}`;
        item.sortText = `1_lev_${ev.name}`;
        items.push(item);
      }
      return items.length > 0 ? items : undefined;
    }

    // Otherwise suggest local components (excluding current file's own component)
    const localComps = allComps.filter((c) => c.filePath !== document.uri.fsPath);
    if (localComps.length === 0 || /<\/[a-zA-Z0-9-]*$/.test(linePrefix)) return undefined;

    const ltMatch = /(<([a-zA-Z][a-zA-Z0-9-]*)?)$/.exec(linePrefix);
    const bareMatch = !ltMatch ? /(?:^|[\s>])([a-zA-Z][a-zA-Z0-9-]*)$/.exec(linePrefix) : null;

    if (!ltMatch && !bareMatch) return undefined;

    const hasLt = Boolean(ltMatch);
    const token = ltMatch ? ltMatch[1] : bareMatch![1];
    const query = (ltMatch ? ltMatch[2] ?? '' : bareMatch![1]).toLowerCase();

    if (!hasLt && !localComps.some((c) => c.tag.includes(query) || c.className.toLowerCase().startsWith(query))) {
      return undefined;
    }

    const replaceRange = new vscode.Range(
      position.line,
      position.character - token.length,
      position.line,
      position.character
    );

    return localComps.map((comp) => {
      const relSpec = computeRelImport(document.uri.fsPath, comp.filePath);
      const importEdit = buildSideEffectImportEdit(fullText, relSpec);
      const item = new vscode.CompletionItem(
        { label: `<${comp.tag}>`, description: 'componente local' },
        vscode.CompletionItemKind.Snippet
      );
      item.range = replaceRange;
      item.insertText = new vscode.SnippetString(`<${comp.tag}$1>$0</${comp.tag}>`);
      item.filterText = hasLt ? `<${comp.tag} ${comp.tag} ${comp.className}` : `${comp.tag} ${comp.className}`;
      item.sortText = `0_local_${comp.tag}`;
      item.detail = importEdit ? `import "${relSpec}"` : `ya importado (${comp.relPath})`;
      item.documentation = buildDocsMarkdown(comp, importEdit?.newText);
      if (importEdit) item.additionalTextEdits = [importEdit];
      return item;
    });
  }

  provideHover(
    document: vscode.TextDocument,
    position: vscode.Position
  ): vscode.Hover | undefined {
    if (!shouldActivateLocalComponentProvider()) return undefined;

    const wordRange = document.getWordRangeAtPosition(position, /[a-z][a-z0-9-]*/);
    if (!wordRange) return undefined;
    const tag = document.getText(wordRange);
    if (!tag.includes('-')) return undefined;

    const before = document.lineAt(position.line).text.slice(0, wordRange.start.character);
    if (!/<\/?$/.test(before)) return undefined;

    const regions = scanInlineTemplates(document.getText());
    if (!findTemplateAtOffset(regions, document.offsetAt(wordRange.start), ['html', 'svg'])) {
      return undefined;
    }

    const comp = scanLocalProjectComponents(document.uri.fsPath).find((c) => c.tag === tag);
    if (!comp) return undefined;
    return new vscode.Hover(buildDocsMarkdown(comp), wordRange);
  }
}
