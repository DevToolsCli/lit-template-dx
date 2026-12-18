import fs from 'node:fs';
import path from 'node:path';
import { scanInlineTemplates } from './templateScanner.ts';

export interface TemplateSelectorRef {
  name: string;
  kind: 'class' | 'id' | 'part';
  tagName?: string;
  filePath: string;
  line: number;
}

export interface LinkedComponentSelectors {
  files: string[];
  classes: TemplateSelectorRef[];
  ids: TemplateSelectorRef[];
  parts: TemplateSelectorRef[];
}

export interface CssClassSymbol {
  name: string;
  filePath: string;
  line: number;
  column: number;
  preview: string;
}

export interface CssVarSymbol {
  name: string;
  value: string;
  filePath: string;
  line: number;
}

export interface SiblingCssSymbols {
  files: string[];
  classes: CssClassSymbol[];
  variables: CssVarSymbol[];
}

/**
 * Extracts imported relative `.css` / `.css?inline` files referenced from a TS/JS Lit component.
 */
export function findImportedCssFiles(documentText: string, documentFilePath: string): string[] {
  const dir = path.dirname(documentFilePath);
  const found: string[] = [];
  const seen = new Set<string>();

  const importRegex = /from\s+["'](\.[^"']+?\.css(?:\?[^"']*)?)["']|import\s+["'](\.[^"']+?\.css(?:\?[^"']*)?)["']/g;
  let match: RegExpExecArray | null;
  while ((match = importRegex.exec(documentText)) !== null) {
    const raw = (match[1] ?? match[2] ?? '').split('?')[0];
    if (!raw) continue;
    const abs = path.resolve(dir, raw);
    if (!seen.has(abs) && fs.existsSync(abs) && fs.statSync(abs).isFile()) {
      seen.add(abs);
      found.push(abs);
    }
  }

  return found;
}

/**
 * Parses `.class-name` selectors and `--custom-prop: value` declarations from CSS source text.
 */
export function parseCssSymbols(cssText: string, filePath: string): {
  classes: CssClassSymbol[];
  variables: CssVarSymbol[];
} {
  const classes: CssClassSymbol[] = [];
  const seenClasses = new Set<string>();
  const variables: CssVarSymbol[] = [];
  const seenVars = new Set<string>();

  // Strip /* ... */ comments preserving newlines so line numbers stay accurate
  const clean = cssText.replace(/\/\*[\s\S]*?\*\//g, (m) => m.replace(/[^\n]/g, ' '));
  const lines = clean.split(/\r?\n/);

  let braceDepth = 0;
  for (let lineIdx = 0; lineIdx < lines.length; lineIdx++) {
    const line = lines[lineIdx];

    // CSS custom property declarations (`--brand-color: #2563eb;`)
    const varRegex = /(--[a-zA-Z0-9_-]+)\s*:\s*([^;{}]+)/g;
    let varMatch: RegExpExecArray | null;
    while ((varMatch = varRegex.exec(line)) !== null) {
      const name = varMatch[1];
      const value = varMatch[2].trim();
      if (!seenVars.has(name)) {
        seenVars.add(name);
        variables.push({ name, value, filePath, line: lineIdx });
      }
    }

    // Class selectors outside property values (braceDepth === 0 or nested selector ending with `{`)
    if (braceDepth === 0 || line.includes('{')) {
      const selectorPart = line.includes('{') ? line.slice(0, line.indexOf('{')) : line;
      const clsRegex = /(^|[\s,+~>(:])\.([a-zA-Z_-][a-zA-Z0-9_-]*)/g;
      let clsMatch: RegExpExecArray | null;
      while ((clsMatch = clsRegex.exec(selectorPart)) !== null) {
        const name = clsMatch[2];
        if (!seenClasses.has(name)) {
          seenClasses.add(name);
          classes.push({
            name,
            filePath,
            line: lineIdx,
            column: clsMatch.index + clsMatch[1].length,
            preview: line.trim(),
          });
        }
      }
    }

    for (const ch of line) {
      if (ch === '{') braceDepth++;
      else if (ch === '}') braceDepth = Math.max(0, braceDepth - 1);
    }
  }

  return { classes, variables };
}

/**
 * Loads all classes and CSS custom properties from `.css` / `.css?inline` files imported by the document
 * plus any inline `css\`...\`` blocks in the same file.
 */
export function collectDocumentCssSymbols(
  documentText: string,
  documentFilePath: string
): SiblingCssSymbols {
  const files = findImportedCssFiles(documentText, documentFilePath);
  const classes: CssClassSymbol[] = [];
  const variables: CssVarSymbol[] = [];
  const seenClasses = new Set<string>();
  const seenVars = new Set<string>();

  for (const cssFile of files) {
    try {
      const raw = fs.readFileSync(cssFile, 'utf8');
      const parsed = parseCssSymbols(raw, cssFile);
      for (const c of parsed.classes) {
        if (!seenClasses.has(c.name)) {
          seenClasses.add(c.name);
          classes.push(c);
        }
      }
      for (const v of parsed.variables) {
        if (!seenVars.has(v.name)) {
          seenVars.add(v.name);
          variables.push(v);
        }
      }
    } catch {
      // Ignore unreadable CSS file
    }
  }

  return { files, classes, variables };
}

function escapeRegExp(s: string): string {
  return s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

/**
 * Finds sibling TS/JS Lit component files in the same directory that import `cssFilePath`
 * (e.g. `import style from "./page-test.css?inline";` or `import "./page-test.css";`).
 */
export function findLinkedComponentsForCssFile(cssFilePath: string): string[] {
  const dir = path.dirname(cssFilePath);
  const cssBase = path.basename(cssFilePath);
  if (!fs.existsSync(dir)) return [];

  let entries: fs.Dirent[];
  try {
    entries = fs.readdirSync(dir, { withFileTypes: true });
  } catch {
    return [];
  }

  const importRx = new RegExp(
    `(?:from\\s+|import\\s+)["']\\.\\/${escapeRegExp(cssBase)}(?:\\?[^"']*)?["']`
  );
  const linked: string[] = [];

  for (const entry of entries) {
    if (!entry.isFile()) continue;
    if (!/\.(?:ts|tsx|js|jsx)$/.test(entry.name)) continue;
    if (entry.name.endsWith('.d.ts') || entry.name.endsWith('.test.ts') || entry.name.endsWith('.spec.ts')) {
      continue;
    }
    const abs = path.join(dir, entry.name);
    try {
      const content = fs.readFileSync(abs, 'utf8');
      if (importRx.test(content)) {
        linked.push(abs);
      }
    } catch {
      // Ignore unreadable file
    }
  }

  return linked;
}

function offsetToLine(text: string, offset: number): number {
  let line = 0;
  const end = Math.min(offset, text.length);
  for (let i = 0; i < end; i++) {
    if (text[i] === '\n') line++;
  }
  return line;
}

/**
 * Extracts all CSS classes (`class="..."` and `classMap({...})`), IDs (`id="..."`), and parts (`part="..."`)
 * used inside inline Lit templates of a component file.
 */
export function extractTemplateSelectorsFromComponent(
  tsSource: string,
  tsFilePath: string
): {
  classes: TemplateSelectorRef[];
  ids: TemplateSelectorRef[];
  parts: TemplateSelectorRef[];
} {
  const classes: TemplateSelectorRef[] = [];
  const ids: TemplateSelectorRef[] = [];
  const parts: TemplateSelectorRef[] = [];
  const seenClasses = new Set<string>();
  const seenIds = new Set<string>();
  const seenParts = new Set<string>();

  const regions = scanInlineTemplates(tsSource);

  for (const region of regions) {
    if (region.kind !== 'html' && region.kind !== 'svg') continue;

    // Scan opening tags `<tagName ...>`
    const tagRx = /<([a-zA-Z][a-zA-Z0-9_:-]*)(\s[^>]*?)?\/?>/g;
    let tm: RegExpExecArray | null;
    while ((tm = tagRx.exec(region.content)) !== null) {
      const tagName = tm[1].toLowerCase();
      const attrs = tm[2] ?? '';
      if (!attrs) continue;
      const attrsAbsStart = region.contentStart + tm.index + 1 + tm[1].length;

      // 1. Static `class="foo bar"` (strip any `${...}` dynamic interpolation inside)
      const classRx = /\bclass\s*=\s*(["'])([\s\S]*?)\1/g;
      let cm: RegExpExecArray | null;
      while ((cm = classRx.exec(attrs)) !== null) {
        const cleaned = cm[2].replace(/\$\{[\s\S]*?\}/g, ' ');
        const line = offsetToLine(tsSource, attrsAbsStart + cm.index);
        for (const cls of cleaned.split(/\s+/)) {
          if (/^[a-zA-Z_-][a-zA-Z0-9_-]*$/.test(cls) && !seenClasses.has(cls)) {
            seenClasses.add(cls);
            classes.push({ name: cls, kind: 'class', tagName, filePath: tsFilePath, line });
          }
        }
      }

      // 2. Static `id="my-id"`
      const idRx = /\bid\s*=\s*(["'])([a-zA-Z_-][a-zA-Z0-9_-]*)\1/g;
      let im: RegExpExecArray | null;
      while ((im = idRx.exec(attrs)) !== null) {
        const idName = im[2];
        if (!seenIds.has(idName)) {
          seenIds.add(idName);
          ids.push({
            name: idName,
            kind: 'id',
            tagName,
            filePath: tsFilePath,
            line: offsetToLine(tsSource, attrsAbsStart + im.index),
          });
        }
      }

      // 3. Static `part="button label"`
      const partRx = /\bpart\s*=\s*(["'])([\s\S]*?)\1/g;
      let pm: RegExpExecArray | null;
      while ((pm = partRx.exec(attrs)) !== null) {
        const line = offsetToLine(tsSource, attrsAbsStart + pm.index);
        for (const part of pm[2].split(/\s+/)) {
          if (/^[a-zA-Z_-][a-zA-Z0-9_-]*$/.test(part) && !seenParts.has(part)) {
            seenParts.add(part);
            parts.push({ name: part, kind: 'part', tagName, filePath: tsFilePath, line });
          }
        }
      }
    }
  }

  // 4. Dynamic `classMap({ active: ..., "is-open": ... })` keys anywhere in the component
  const classMapRx = /\bclassMap\s*\(\s*\{([\s\S]*?)\}\s*\)/g;
  let mapMatch: RegExpExecArray | null;
  while ((mapMatch = classMapRx.exec(tsSource)) !== null) {
    const inner = mapMatch[1];
    const innerStart = mapMatch.index + mapMatch[0].indexOf('{') + 1;
    const keyRx = /(?:["']([a-zA-Z_-][a-zA-Z0-9_-]*)["']|([a-zA-Z_$][a-zA-Z0-9_$-]*))\s*:/g;
    let km: RegExpExecArray | null;
    while ((km = keyRx.exec(inner)) !== null) {
      const cls = km[1] ?? km[2];
      if (cls && !seenClasses.has(cls)) {
        seenClasses.add(cls);
        classes.push({
          name: cls,
          kind: 'class',
          filePath: tsFilePath,
          line: offsetToLine(tsSource, innerStart + km.index),
        });
      }
    }
  }

  return { classes, ids, parts };
}

/**
 * Collects all classes, IDs, and `part`s declared in Lit components linked to `cssFilePath`.
 */
export function collectLinkedComponentSelectors(cssFilePath: string): LinkedComponentSelectors {
  const files = findLinkedComponentsForCssFile(cssFilePath);
  const classes: TemplateSelectorRef[] = [];
  const ids: TemplateSelectorRef[] = [];
  const parts: TemplateSelectorRef[] = [];
  const seenClasses = new Set<string>();
  const seenIds = new Set<string>();
  const seenParts = new Set<string>();

  for (const tsFile of files) {
    try {
      const raw = fs.readFileSync(tsFile, 'utf8');
      const extracted = extractTemplateSelectorsFromComponent(raw, tsFile);
      for (const c of extracted.classes) {
        if (!seenClasses.has(c.name)) {
          seenClasses.add(c.name);
          classes.push(c);
        }
      }
      for (const id of extracted.ids) {
        if (!seenIds.has(id.name)) {
          seenIds.add(id.name);
          ids.push(id);
        }
      }
      for (const p of extracted.parts) {
        if (!seenParts.has(p.name)) {
          seenParts.add(p.name);
          parts.push(p);
        }
      }
    } catch {
      // Ignore unreadable file
    }
  }

  return { files, classes, ids, parts };
}
