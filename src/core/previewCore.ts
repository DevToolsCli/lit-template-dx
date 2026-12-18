import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

export type PreviewParamInputKind = 'text' | 'number' | 'boolean' | 'json';

export interface PreviewComponentParam {
  name: string;
  attributeName?: string;
  type: string;
  inputKind: PreviewParamInputKind;
  defaultValue?: string;
  initialValue: string | boolean;
  source: 'decorator' | 'static-properties' | 'slot';
}

export interface PreviewComponentAnalysis {
  tagName: string;
  className?: string;
  hasCustomElementRegistration: boolean;
  isLitComponent: boolean;
  params: PreviewComponentParam[];
  events: string[];
  hasSlot: boolean;
  filePath: string;
}

export interface PreviewMountTarget {
  mode: 'src-dir' | 'bundle-root' | 'smart-root';
  targetDir: string;
  relativeImport: string;
  projectRoot?: string;
}

export interface PreviewStyleLayer {
  id: string;
  label: string;
  relPath: string;
  filePath: string;
  kind: 'tokens' | 'local' | 'external';
  enabled: boolean;
  autoDetected: boolean;
  hostAttrs: Array<{ attr: string; value: string }>;
}

export interface PreparedPreviewSession {
  tempRoot: string;
  baseCopyDir: string;
  srcSymlinkPath: string;
  indexHtmlPath: string;
  analysis: PreviewComponentAnalysis;
  mountTarget: PreviewMountTarget;
  styleLayers: PreviewStyleLayer[];
  needsNpmInstall: boolean;
}

const BASE_TEMPLATE_FILES = [
  'package.json',
  'tsconfig.json',
  'vite.config.mjs',
  'index.html',
  'preview-bridge.js',
] as const;

export const DEFAULT_PREVIEW_TEMP_DIR_NAME = 'lit-template-dx-preview';

export function getDefaultPreviewTempRoot(): string {
  return path.join(os.tmpdir(), DEFAULT_PREVIEW_TEMP_DIR_NAME);
}

function toKebabCase(name: string): string {
  return name
    .replace(/([a-z0-9])([A-Z])/g, '$1-$2')
    .replace(/[_\s]+/g, '-')
    .toLowerCase();
}

function normalizeDefaultString(raw: string): string {
  const trimmed = raw.trim();
  if (
    (trimmed.startsWith('"') && trimmed.endsWith('"')) ||
    (trimmed.startsWith("'") && trimmed.endsWith("'")) ||
    (trimmed.startsWith('`') && trimmed.endsWith('`'))
  ) {
    return trimmed.slice(1, -1);
  }
  return trimmed;
}

function tryFormatJsonDefault(raw: string | undefined, typeStr: string): string {
  if (raw) {
    const trimmed = raw.trim();
    try {
      const parsed = JSON.parse(trimmed);
      return JSON.stringify(parsed, null, 2);
    } catch {
      // Convert simple JS object/array literal keys or single quotes best-effort
      try {
        const jsonLike = trimmed
          .replace(/,\s*([}\]])/g, '$1')
          .replace(/'([^'\\]*(\\.[^'\\]*)*)'/g, '"$1"')
          .replace(/([{,]\s*)([a-zA-Z_$][a-zA-Z0-9_$]*)\s*:/g, '$1"$2":');
        const parsed = JSON.parse(jsonLike);
        return JSON.stringify(parsed, null, 2);
      } catch {
        // Fall through to type-based empty literal
      }
    }
  }
  if (typeStr.includes('[]') || /^Array\b/i.test(typeStr)) {
    return '[]';
  }
  return '{}';
}

function classifyParamInputKind(
  typeStr: string,
  decType: string | null,
  defaultValue: string | undefined
): PreviewParamInputKind {
  const t = typeStr.trim();
  const tl = t.toLowerCase();
  const dl = (decType ?? '').toLowerCase();

  if (dl === 'boolean' || tl === 'boolean') return 'boolean';
  if (dl === 'number' || tl === 'number') return 'number';
  if (dl === 'string' || tl === 'string') return 'text';

  if (
    dl === 'object' ||
    dl === 'array' ||
    t.includes('[]') ||
    t.startsWith('{') ||
    t.startsWith('[') ||
    /^(?:Array|ReadonlyArray|Record|Map|Set|Partial|Required|Pick|Omit)\s*</.test(t) ||
    tl === 'object' ||
    tl === 'array'
  ) {
    return 'json';
  }

  // Union of string literals (e.g. 'primary' | 'secondary' | 'ghost') -> plain text
  if (/^(['"`][^'"`]*['"`]\s*(\|\s*['"`][^'"`]*['"`]\s*)*)$/.test(t)) {
    return 'text';
  }
  // Union containing string/number/null/undefined without objects
  if (/^(?:string|number|null|undefined|\s|\|)+$/.test(tl)) {
    return tl.includes('number') && !tl.includes('string') ? 'number' : 'text';
  }
  if (/^(?:boolean|null|undefined|\s|\|)+$/.test(tl)) {
    return 'boolean';
  }

  // Custom interface / type name (PascalCase like UserProfile, CardItem | null)
  const strippedNullish = t.replace(/\b(?:null|undefined)\b|\|/g, '').trim();
  if (/^[A-Z][A-Za-z0-9_$]*(?:<.*>)?$/.test(strippedNullish)) {
    if (strippedNullish === 'String') return 'text';
    if (strippedNullish === 'Number') return 'number';
    if (strippedNullish === 'Boolean') return 'boolean';
    return 'json';
  }

  if (defaultValue) {
    const dv = defaultValue.trim();
    if (dv.startsWith('{') || dv.startsWith('[')) return 'json';
    if (dv === 'true' || dv === 'false') return 'boolean';
    if (/^-?\d+(?:\.\d+)?$/.test(dv)) return 'number';
  }

  return 'text';
}

function computeInitialValue(
  inputKind: PreviewParamInputKind,
  typeStr: string,
  defaultValue: string | undefined
): string | boolean {
  if (inputKind === 'boolean') {
    return defaultValue?.trim() === 'true';
  }
  if (inputKind === 'number') {
    return defaultValue && /^-?\d+(?:\.\d+)?$/.test(defaultValue.trim()) ? defaultValue.trim() : '0';
  }
  if (inputKind === 'json') {
    return tryFormatJsonDefault(defaultValue, typeStr);
  }
  if (!defaultValue) return '';
  if (defaultValue.trim() === 'undefined' || defaultValue.trim() === 'null') return '';
  return normalizeDefaultString(defaultValue);
}

function readBalanced(source: string, startIndex: number, stopChars: Set<string>): { value: string; nextIndex: number } {
  let i = startIndex;
  let paren = 0;
  let brace = 0;
  let bracket = 0;
  let angle = 0;
  let quote: string | null = null;

  while (i < source.length) {
    const ch = source[i];
    if (quote) {
      if (ch === '\\') {
        i += 2;
        continue;
      }
      if (ch === quote) quote = null;
      i++;
      continue;
    }

    if (ch === '"' || ch === "'" || ch === '`') {
      quote = ch;
      i++;
      continue;
    }

    if (ch === '(') paren++;
    else if (ch === ')') paren = Math.max(0, paren - 1);
    else if (ch === '{') brace++;
    else if (ch === '}') brace = Math.max(0, brace - 1);
    else if (ch === '[') bracket++;
    else if (ch === ']') bracket = Math.max(0, bracket - 1);
    else if (ch === '<') angle++;
    else if (ch === '>' && source[i - 1] !== '=') angle = Math.max(0, angle - 1);

    if (paren === 0 && brace === 0 && bracket === 0 && angle === 0 && stopChars.has(ch)) {
      break;
    }
    i++;
  }

  return { value: source.slice(startIndex, i).trim(), nextIndex: i };
}

/**
 * Extracts `@property(...)` decorators and `static properties = { ... }` declarations
 * from a Lit component file, classifying each into plain text/number/boolean or rich JSON input.
 */
function extractPreviewParams(source: string): PreviewComponentParam[] {
  const params: PreviewComponentParam[] = [];
  const seen = new Set<string>();

  // 1. `@property(...)` decorator fields (supports inline object types and multiline object/array defaults)
  const decHeadRx =
    /@property\s*\(([^)]*)\)\s*(?:(?:public|private|protected|readonly|declare|override)\s+)*([a-zA-Z_$][a-zA-Z0-9_$]*)\s*[?!]?/g;
  let m: RegExpExecArray | null;
  while ((m = decHeadRx.exec(source)) !== null) {
    const rawOpts = m[1] ?? '';
    const name = m[2];
    if (!name || seen.has(name)) continue;
    seen.add(name);

    let cursor = decHeadRx.lastIndex;
    while (cursor < source.length && (source[cursor] === ' ' || source[cursor] === '\t')) cursor++;

    let tsType: string | undefined;
    if (source[cursor] === ':') {
      cursor++;
      while (cursor < source.length && (source[cursor] === ' ' || source[cursor] === '\t')) cursor++;
      const parsedType = readBalanced(source, cursor, new Set(['=', ';', '\n', '\r']));
      tsType = parsedType.value.replace(/\s+/g, ' ') || undefined;
      cursor = parsedType.nextIndex;
      while (cursor < source.length && (source[cursor] === ' ' || source[cursor] === '\t')) cursor++;
    }

    let defaultValue: string | undefined;
    if (source[cursor] === '=') {
      cursor++;
      while (cursor < source.length && (source[cursor] === ' ' || source[cursor] === '\t')) cursor++;
      const parsedDef = readBalanced(source, cursor, new Set([';', '\n', '\r']));
      defaultValue = parsedDef.value || undefined;
      cursor = parsedDef.nextIndex;
    }

    const decType = /\btype\s*:\s*([A-Za-z_$][A-Za-z0-9_$]*)/.exec(rawOpts)?.[1] ?? null;
    const attrFalse = /\battribute\s*:\s*false\b/.test(rawOpts);
    const attrStr = /\battribute\s*:\s*["']([^"']+)["']/.exec(rawOpts)?.[1];

    const type =
      tsType ||
      (decType ? decType.toLowerCase() : null) ||
      (defaultValue?.startsWith('{')
        ? 'object'
        : defaultValue?.startsWith('[')
          ? 'array'
          : defaultValue === 'true' || defaultValue === 'false'
            ? 'boolean'
            : defaultValue && /^-?\d/.test(defaultValue)
              ? 'number'
              : 'string');

    const inputKind = classifyParamInputKind(type, decType, defaultValue);
    params.push({
      name,
      attributeName: attrFalse ? undefined : (attrStr ?? name.toLowerCase()),
      type,
      inputKind,
      defaultValue,
      initialValue: computeInitialValue(inputKind, type, defaultValue),
      source: 'decorator',
    });
  }

  // 2. `static properties = { foo: { type: String }, items: { type: Array } }`
  const staticBlockRx = /static\s+(?:get\s+)?properties\s*(?:=\s*\{|\(\s*\)\s*\{\s*return\s*\{)([\s\S]*?)\}\s*;?/g;
  let sb: RegExpExecArray | null;
  while ((sb = staticBlockRx.exec(source)) !== null) {
    const body = sb[1];
    const propEntryRx = /([a-zA-Z_$][a-zA-Z0-9_$]*)\s*:\s*\{([^}]*)\}/g;
    let pe: RegExpExecArray | null;
    while ((pe = propEntryRx.exec(body)) !== null) {
      const name = pe[1];
      const opts = pe[2];
      if (!name || seen.has(name) || /\bstate\s*:\s*true\b/.test(opts)) continue;
      seen.add(name);

      const decType = /\btype\s*:\s*([A-Za-z_$][A-Za-z0-9_$]*)/.exec(opts)?.[1] ?? null;
      const attrFalse = /\battribute\s*:\s*false\b/.test(opts);
      const attrStr = /\battribute\s*:\s*["']([^"']+)["']/.exec(opts)?.[1];
      const type = decType ? decType.toLowerCase() : 'string';
      const inputKind = classifyParamInputKind(type, decType, undefined);

      params.push({
        name,
        attributeName: attrFalse ? undefined : (attrStr ?? name.toLowerCase()),
        type,
        inputKind,
        initialValue: computeInitialValue(inputKind, type, undefined),
        source: 'static-properties',
      });
    }
  }

  return params;
}

function extractCustomEvents(source: string): string[] {
  const events: string[] = [];
  const seen = new Set<string>();
  const rx = /new\s+CustomEvent(?:\s*<[^>]+>)?\s*\(\s*["']([a-zA-Z][a-zA-Z0-9:._-]*)["']/g;
  let m: RegExpExecArray | null;
  while ((m = rx.exec(source)) !== null) {
    const name = m[1];
    if (name && !seen.has(name)) {
      seen.add(name);
      events.push(name);
    }
  }
  return events;
}

export interface DetectedLitComponentFile {
  tagName: string;
  className?: string;
  hasCustomElementRegistration: boolean;
  filePath: string;
}

/**
 * Fast detector used by Explorer decorations and the Lit Components view.
 * Returns metadata ONLY when the file actually defines a Lit / Web Component
 * (`@customElement`, `customElements.define`, or a class extending `LitElement`).
 */
export function detectLitComponentFile(
  source: string,
  filePath: string
): DetectedLitComponentFile | null {
  if (
    !source.includes('customElement') &&
    !source.includes('customElements.define') &&
    !source.includes('LitElement')
  ) {
    return null;
  }

  const decRx =
    /@customElement\s*\(\s*["']([a-z][a-z0-9-]*)["']\s*\)[\s\S]{0,260}?\bclass\s+([A-Za-z_$][A-Za-z0-9_$]*)/;
  const defRx =
    /customElements\.define\s*\(\s*["']([a-z][a-z0-9-]*)["']\s*,\s*([A-Za-z_$][A-Za-z0-9_$]*)\s*\)/;
  const litClassRx =
    /\bclass\s+([A-Za-z_$][A-Za-z0-9_$]*)\s+extends\s+(?:[A-Za-z_$][A-Za-z0-9_$]*\.)?LitElement\b/;

  const decMatch = decRx.exec(source);
  if (decMatch && decMatch[1].includes('-')) {
    return {
      tagName: decMatch[1],
      className: decMatch[2],
      hasCustomElementRegistration: true,
      filePath,
    };
  }

  const defMatch = defRx.exec(source);
  if (defMatch && defMatch[1].includes('-')) {
    return {
      tagName: defMatch[1],
      className: defMatch[2],
      hasCustomElementRegistration: true,
      filePath,
    };
  }

  const litClassMatch = litClassRx.exec(source);
  if (litClassMatch) {
    const className = litClassMatch[1];
    const kebab = toKebabCase(className);
    return {
      tagName: kebab.includes('-') ? kebab : `lit-${kebab}`,
      className,
      hasCustomElementRegistration: false,
      filePath,
    };
  }

  return null;
}

/**
 * Inspects a TS/JS Lit component file to detect its custom element tag, class name,
 * reactive parameters (plain text vs JSON), slots, and CustomEvents.
 */
export function analyzeComponentForPreview(
  source: string,
  filePath: string
): PreviewComponentAnalysis {
  const decRx =
    /@customElement\s*\(\s*["']([a-z][a-z0-9-]*)["']\s*\)[\s\S]{0,260}?\bclass\s+([A-Za-z_$][A-Za-z0-9_$]*)/;
  const defRx =
    /customElements\.define\s*\(\s*["']([a-z][a-z0-9-]*)["']\s*,\s*([A-Za-z_$][A-Za-z0-9_$]*)\s*\)/;
  const litClassRx =
    /\bclass\s+([A-Za-z_$][A-Za-z0-9_$]*)\s+extends\s+(?:[A-Za-z_$][A-Za-z0-9_$]*\.)?(?:LitElement|ReactiveElement|HTMLElement)\b/;

  const decMatch = decRx.exec(source);
  const defMatch = !decMatch ? defRx.exec(source) : null;
  const litClassMatch = litClassRx.exec(source);

  let tagName = '';
  let className: string | undefined;
  let hasCustomElementRegistration = false;

  if (decMatch && decMatch[1].includes('-')) {
    tagName = decMatch[1];
    className = decMatch[2];
    hasCustomElementRegistration = true;
  } else if (defMatch && defMatch[1].includes('-')) {
    tagName = defMatch[1];
    className = defMatch[2];
    hasCustomElementRegistration = true;
  } else if (litClassMatch) {
    className = litClassMatch[1];
    const kebab = toKebabCase(className);
    tagName = kebab.includes('-') ? kebab : `lit-${kebab}`;
    hasCustomElementRegistration = false;
  } else {
    const baseName = toKebabCase(path.basename(filePath, path.extname(filePath)));
    tagName = baseName.includes('-') ? baseName : `lit-${baseName || 'preview'}`;
  }

  const isLitComponent =
    hasCustomElementRegistration ||
    Boolean(litClassMatch) ||
    /\bfrom\s+["']lit(?:\/[^"']*)?["']/.test(source);

  const params = extractPreviewParams(source);
  const hasSlot = /<slot\b/i.test(source);
  if (hasSlot) {
    params.push({
      name: '__slot__',
      type: 'HTML / text (slot)',
      inputKind: 'text',
      initialValue: '',
      source: 'slot',
    });
  }

  return {
    tagName,
    className,
    hasCustomElementRegistration,
    isLitComponent,
    params,
    events: extractCustomEvents(source),
    hasSlot,
    filePath,
  };
}

function findNearestPackageJsonDir(startDir: string): string | undefined {
  let cur = path.resolve(startDir);
  for (let i = 0; i < 10; i++) {
    if (fs.existsSync(path.join(cur, 'package.json'))) return cur;
    const parent = path.dirname(cur);
    if (parent === cur) break;
    cur = parent;
  }
  return undefined;
}

function findHighestRelativeImportDir(componentFilePath: string, source: string, boundaryDir?: string): string {
  const fileDir = path.dirname(path.resolve(componentFilePath));
  let highestDir = fileDir;

  const importRx = /(?:from|import)\s*\(?\s*["'](\.\.?\/[^"']+)["']/g;
  let m: RegExpExecArray | null;
  while ((m = importRx.exec(source)) !== null) {
    const rawSpec = m[1].split('?')[0];
    if (!rawSpec.startsWith('..')) continue;
    const resolvedDir = path.dirname(path.resolve(fileDir, rawSpec));
    if (boundaryDir) {
      const relToBoundary = path.relative(boundaryDir, resolvedDir);
      if (relToBoundary.startsWith('..') || path.isAbsolute(relToBoundary)) {
        continue;
      }
    }
    // Check if resolvedDir is an ancestor of highestDir or compute common ancestor
    const common = findCommonAncestorDir(highestDir, resolvedDir);
    if (common) {
      highestDir = common;
    }
  }

  return highestDir;
}

function findCommonAncestorDir(dirA: string, dirB: string): string | null {
  const aParts = path.resolve(dirA).split(path.sep);
  const bParts = path.resolve(dirB).split(path.sep);
  const shared: string[] = [];
  const len = Math.min(aParts.length, bParts.length);
  for (let i = 0; i < len; i++) {
    if (aParts[i] === bParts[i]) {
      shared.push(aParts[i]);
    } else {
      break;
    }
  }
  if (shared.length === 0) return null;
  const joined = shared.join(path.sep) || path.sep;
  // Never climb all the way to filesystem root or user home
  if (joined === path.parse(joined).root || joined === os.homedir()) {
    return null;
  }
  return joined;
}

/**
 * Follows simple barrel re-export files like `component-entry.ts`
 * (`export * from "./main-component/layout-operaciones";`) to locate the real component file.
 */
export function resolveReExportedComponentFile(
  filePath: string,
  source: string
): { filePath: string; source: string } {
  if (
    source.includes('@customElement') ||
    source.includes('customElements.define') ||
    source.includes('LitElement')
  ) {
    return { filePath, source };
  }

  const reExportRx = /export\s+(?:\*|\{[^}]*\})\s+from\s+["'](\.[^"']+)["']/;
  const match = reExportRx.exec(source);
  if (!match) return { filePath, source };

  const base = path.resolve(path.dirname(filePath), match[1]);
  const candidates = [
    base,
    `${base}.ts`,
    `${base}.tsx`,
    `${base}.js`,
    `${base}.jsx`,
    path.join(base, 'index.ts'),
    path.join(base, 'index.js'),
  ];
  for (const candidate of candidates) {
    if (fs.existsSync(candidate) && fs.statSync(candidate).isFile()) {
      try {
        return {
          filePath: candidate,
          source: fs.readFileSync(candidate, 'utf8'),
        };
      } catch {
        break;
      }
    }
  }
  return { filePath, source };
}

function isComponentBundleRoot(dir: string): boolean {
  if (!fs.existsSync(dir)) return false;
  if (
    fs.existsSync(path.join(dir, 'component-entry.ts')) ||
    fs.existsSync(path.join(dir, 'component-entry.js')) ||
    fs.existsSync(path.join(dir, 'mockup-tokens.css'))
  ) {
    return true;
  }
  if (
    fs.existsSync(path.join(dir, 'main-component')) &&
    fs.existsSync(path.join(dir, 'components'))
  ) {
    return true;
  }
  return false;
}

/**
 * Extracts `:host([attr="value"])` attribute variants from a CSS stylesheet
 * so the preview panel can offer quick 1-click toggles (e.g. `data-theme="day"`).
 */
export function extractHostAttributePresets(cssText: string): Array<{ attr: string; value: string }> {
  const results: Array<{ attr: string; value: string }> = [];
  const seen = new Set<string>();
  const rx = /:host\s*\(\s*\[([a-zA-Z0-9_-]+)\s*=\s*["']?([^"'\]\s]+)["']?\s*\]\s*\)/g;
  let m: RegExpExecArray | null;
  while ((m = rx.exec(cssText)) !== null) {
    const attr = m[1];
    const value = m[2];
    const key = `${attr}=${value}`;
    if (!seen.has(key)) {
      seen.add(key);
      results.push({ attr, value });
    }
  }
  return results;
}

function collectCssFilesInDir(dir: string, out: string[] = [], depth = 0): string[] {
  if (depth > 4 || !fs.existsSync(dir)) return out;
  let entries: fs.Dirent[];
  try {
    entries = fs.readdirSync(dir, { withFileTypes: true });
  } catch {
    return out;
  }
  for (const entry of entries) {
    if (
      entry.name.startsWith('.') ||
      entry.name === 'node_modules' ||
      entry.name === 'dist' ||
      entry.name === 'build'
    ) {
      continue;
    }
    const abs = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      collectCssFilesInDir(abs, out, depth + 1);
    } else if (entry.isFile() && entry.name.endsWith('.css')) {
      out.push(abs);
    }
  }
  return out;
}

function findDirectlyImportedCssPaths(componentFilePath: string, source: string): Set<string> {
  const dir = path.dirname(path.resolve(componentFilePath));
  const imported = new Set<string>();
  const rx = /(?:from|import)\s+["'](\.[^"']+?\.css(?:\?[^"']*)?)["']/g;
  let m: RegExpExecArray | null;
  while ((m = rx.exec(source)) !== null) {
    const raw = m[1].split('?')[0];
    imported.add(path.resolve(dir, raw));
  }
  return imported;
}

const TOKEN_CSS_NAME_RX = /(?:^|[-_.])(?:tokens?|theme|variables?|vars|globals?|palette|design-system)(?:[-_.]|\.css$)/i;

/**
 * Discovers candidate CSS files in the mounted root that can be applied as style layers
 * on top of the previewed component (auto-enabling root token stylesheets like `mockup-tokens.css`
 * when the component does not already import them directly).
 */
export function discoverPreviewStyleLayers(
  mountRoot: string,
  componentFilePath: string,
  componentSource: string
): PreviewStyleLayer[] {
  const directlyImported = findDirectlyImportedCssPaths(componentFilePath, componentSource);
  const allCss = collectCssFilesInDir(mountRoot);
  const layers: PreviewStyleLayer[] = [];

  for (const cssPath of allCss) {
    const absCss = path.resolve(cssPath);
    if (directlyImported.has(absCss)) continue;

    const relPath = path.relative(mountRoot, absCss).replace(/\\/g, '/');
    const baseName = path.basename(absCss);
    let cssText = '';
    try {
      cssText = fs.readFileSync(absCss, 'utf8');
    } catch {
      continue;
    }

    const isAtRoot = !relPath.includes('/');
    const hasTokenVars = /(?::host|:root)\s*(?:\([^)]*\))?\s*\{[\s\S]*?--[a-zA-Z0-9_-]+\s*:/.test(
      cssText
    );
    const isTokenFile = TOKEN_CSS_NAME_RX.test(baseName) || (isAtRoot && hasTokenVars);

    layers.push({
      id: `layer:${absCss}`,
      label: baseName,
      relPath,
      filePath: absCss,
      kind: isTokenFile ? 'tokens' : 'local',
      // Auto-enable root token stylesheets (e.g. `mockup-tokens.css`) when previewing child components
      enabled: isTokenFile && isAtRoot,
      autoDetected: isTokenFile && isAtRoot,
      hostAttrs: extractHostAttributePresets(cssText),
    });
  }

  // Sort: enabled tokens first, then other tokens, then root CSS, then alphabetical by relPath
  return layers.sort((a, b) => {
    if (a.enabled !== b.enabled) return a.enabled ? -1 : 1;
    if (a.kind !== b.kind) return a.kind === 'tokens' ? -1 : 1;
    return a.relPath.localeCompare(b.relPath);
  });
}

/**
 * Intelligently determines which directory should be symlinked into `<tempRoot>/src`:
 * 1. If an ancestor directory named `src` exists (within the component's project boundary),
 *    symlinks that `src` folder directly.
 * 2. If an ancestor component-bundle root exists (`component-entry.ts`, `mockup-tokens.css`,
 *    or `main-component/` + `components/`), symlinks that entire bundle folder so tokens,
 *    `component-sources/`, and sibling subcomponents are all available inside `/src/`.
 * 3. Otherwise, symlinks the root folder where the file lives (widened minimally if needed
 *    for relative `../` imports within the project boundary).
 */
export function resolvePreviewMountTarget(
  componentFilePath: string,
  sourceCode = ''
): PreviewMountTarget {
  const absFile = path.resolve(componentFilePath);
  const fileDir = path.dirname(absFile);
  const projectRoot = findNearestPackageJsonDir(fileDir);

  // 1. Walk up looking for an ancestor directory named `src`
  let cur = fileDir;
  for (let i = 0; i < 10; i++) {
    if (path.basename(cur) === 'src') {
      const rel = path.relative(cur, absFile).replace(/\\/g, '/');
      return {
        mode: 'src-dir',
        targetDir: cur,
        relativeImport: `/src/${rel}`,
        projectRoot: projectRoot ?? path.dirname(cur),
      };
    }
    if (projectRoot && cur === projectRoot) break;
    const parent = path.dirname(cur);
    if (parent === cur) break;
    cur = parent;
  }

  // 2. Walk up looking for a converted component bundle root (`component-entry.ts`, `mockup-tokens.css`, etc.)
  cur = fileDir;
  for (let i = 0; i < 6; i++) {
    if (isComponentBundleRoot(cur)) {
      const rel = path.relative(cur, absFile).replace(/\\/g, '/');
      return {
        mode: 'bundle-root',
        targetDir: cur,
        relativeImport: `/src/${rel}`,
        projectRoot: projectRoot ?? cur,
      };
    }
    if (projectRoot && cur === projectRoot) break;
    const parent = path.dirname(cur);
    if (parent === cur || parent === os.homedir()) break;
    cur = parent;
  }

  // 3. No `src` or bundle root -> intelligently mount the root folder containing the file
  const smartDir = findHighestRelativeImportDir(absFile, sourceCode, projectRoot);
  const rel = path.relative(smartDir, absFile).replace(/\\/g, '/');
  return {
    mode: 'smart-root',
    targetDir: smartDir,
    relativeImport: `/src/${rel}`,
    projectRoot,
  };
}

/**
 * Builds the `index.html` content for a specific component from the base template HTML.
 */
export function renderPreviewIndexHtml(
  baseHtml: string,
  analysis: PreviewComponentAnalysis,
  mountTarget: PreviewMountTarget
): string {
  const safeTitle = `Preview <${analysis.tagName}> — Lit Template DX`;
  const tagMarkup = `<${analysis.tagName} id="lit-preview-target"></${analysis.tagName}>`;
  const importPathJson = JSON.stringify(mountTarget.relativeImport);
  const eventsJson = JSON.stringify(analysis.events);

  let importScript: string;
  if (analysis.hasCustomElementRegistration) {
    importScript = [
      '<script type="module">',
      `  window.__LIT_PREVIEW_EVENTS__ = ${eventsJson};`,
      `  import ${importPathJson};`,
      '</script>',
    ].join('\n    ');
  } else {
    const classNameJson = JSON.stringify(analysis.className ?? '');
    const tagNameJson = JSON.stringify(analysis.tagName);
    importScript = [
      '<script type="module">',
      `  window.__LIT_PREVIEW_EVENTS__ = ${eventsJson};`,
      `  import * as __litMod from ${importPathJson};`,
      `  const __Ctor = (${classNameJson} && __litMod[${classNameJson}]) || __litMod.default || Object.values(__litMod).find((v) => typeof v === 'function' && v.prototype instanceof HTMLElement);`,
      `  if (__Ctor && !customElements.get(${tagNameJson})) {`,
      `    customElements.define(${tagNameJson}, __Ctor);`,
      '  }',
      '</script>',
    ].join('\n    ');
  }

  return baseHtml
    .replace('<!-- LIT_PREVIEW_TITLE -->', safeTitle)
    .replace('<!-- LIT_PREVIEW_TAG -->', tagMarkup)
    .replace('<!-- LIT_PREVIEW_IMPORT -->', importScript);
}

/**
 * Safely removes a symlink (or directory inside tempRoot) WITHOUT ever following
 * a symlink into the user's real source tree.
 */
function safeRemoveSymlink(linkPath: string): void {
  let stat: fs.Stats;
  try {
    stat = fs.lstatSync(linkPath);
  } catch {
    return; // Does not exist
  }

  if (stat.isSymbolicLink()) {
    fs.unlinkSync(linkPath);
  } else if (stat.isDirectory()) {
    fs.rmSync(linkPath, { recursive: true, force: true });
  } else {
    fs.unlinkSync(linkPath);
  }
}

/**
 * Manages the singleton temporary Vite + Lit preview workspace in `os.tmpdir()`.
 * Keeps a `.base-template/` clean copy so switching components restores the workspace cleanly
 * while reusing `node_modules` and replacing the `src` symlink.
 */
export class PreviewTempWorkspace {
  public readonly tempRoot: string;
  public readonly baseCopyDir: string;
  public readonly srcSymlinkPath: string;
  public readonly indexHtmlPath: string;
  public readonly metaJsonPath: string;

  constructor(customTempRoot?: string) {
    this.tempRoot = customTempRoot ? path.resolve(customTempRoot) : getDefaultPreviewTempRoot();
    this.baseCopyDir = path.join(this.tempRoot, '.base-template');
    this.srcSymlinkPath = path.join(this.tempRoot, 'src');
    this.indexHtmlPath = path.join(this.tempRoot, 'index.html');
    this.metaJsonPath = path.join(this.tempRoot, '.preview-meta.json');
  }

  /**
   * Ensures the temp workspace and its clean `.base-template/` snapshot exist and match
   * the internal template shipped inside the extension.
   */
  public ensureBaseTemplate(extensionTemplatesDir: string): void {
    fs.mkdirSync(this.tempRoot, { recursive: true });
    fs.mkdirSync(this.baseCopyDir, { recursive: true });

    for (const fileName of BASE_TEMPLATE_FILES) {
      const srcFile = path.join(extensionTemplatesDir, fileName);
      if (!fs.existsSync(srcFile)) {
        throw new Error(`Falta archivo interno del template Vite-Lit: ${srcFile}`);
      }
      const baseDest = path.join(this.baseCopyDir, fileName);
      const srcContent = fs.readFileSync(srcFile, 'utf8');
      const existingBase = fs.existsSync(baseDest) ? fs.readFileSync(baseDest, 'utf8') : null;
      if (existingBase !== srcContent) {
        fs.writeFileSync(baseDest, srcContent, 'utf8');
      }

      const rootDest = path.join(this.tempRoot, fileName);
      if (!fs.existsSync(rootDest)) {
        fs.writeFileSync(rootDest, srcContent, 'utf8');
      }
    }
  }

  /**
   * Restores the temp workspace to its clean base state from `.base-template/`,
   * safely removing the previous `src` symlink while preserving `node_modules`.
   */
  public resetToBaseCopy(): void {
    safeRemoveSymlink(this.srcSymlinkPath);

    if (fs.existsSync(this.metaJsonPath)) {
      fs.unlinkSync(this.metaJsonPath);
    }

    for (const fileName of BASE_TEMPLATE_FILES) {
      const baseFile = path.join(this.baseCopyDir, fileName);
      const rootDest = path.join(this.tempRoot, fileName);
      if (fs.existsSync(baseFile)) {
        fs.copyFileSync(baseFile, rootDest);
      }
    }
  }

  public needsNpmInstall(): boolean {
    const vitePkg = path.join(this.tempRoot, 'node_modules', 'vite', 'package.json');
    const litPkg = path.join(this.tempRoot, 'node_modules', 'lit', 'package.json');
    return !fs.existsSync(vitePkg) || !fs.existsSync(litPkg);
  }

  /**
   * Cleans the workspace back to base copy, creates the intelligent `src` symlink for
   * `componentFilePath`, writes `.preview-meta.json`, and updates `index.html`.
   */
  public prepareForComponent(
    extensionTemplatesDir: string,
    componentFilePath: string,
    sourceCodeOverride?: string
  ): PreparedPreviewSession {
    this.ensureBaseTemplate(extensionTemplatesDir);
    this.resetToBaseCopy();

    const rawComponentFile = path.resolve(componentFilePath);
    const rawSourceCode = sourceCodeOverride ?? fs.readFileSync(rawComponentFile, 'utf8');
    const resolvedEntry = resolveReExportedComponentFile(rawComponentFile, rawSourceCode);
    const absComponentFile = resolvedEntry.filePath;
    const sourceCode = resolvedEntry.source;
    const analysis = analyzeComponentForPreview(sourceCode, absComponentFile);
    const mountTarget = resolvePreviewMountTarget(absComponentFile, sourceCode);
    const styleLayers = discoverPreviewStyleLayers(
      mountTarget.targetDir,
      absComponentFile,
      sourceCode
    );

    // Create symlink `<tempRoot>/src` -> `mountTarget.targetDir`
    // Use 'junction' on Windows so no Administrator/Developer Mode privileges are required.
    const symlinkType: fs.symlink.Type = process.platform === 'win32' ? 'junction' : 'dir';
    fs.symlinkSync(mountTarget.targetDir, this.srcSymlinkPath, symlinkType);

    // Edit `index.html` from the clean base copy
    const baseHtml = fs.readFileSync(path.join(this.baseCopyDir, 'index.html'), 'utf8');
    const renderedHtml = renderPreviewIndexHtml(baseHtml, analysis, mountTarget);
    fs.writeFileSync(this.indexHtmlPath, renderedHtml, 'utf8');

    // Write metadata for vite.config.mjs (fallback project deps & tsconfig paths)
    fs.writeFileSync(
      this.metaJsonPath,
      JSON.stringify(
        {
          componentFile: absComponentFile,
          tagName: analysis.tagName,
          sourceRoot: mountTarget.targetDir,
          mountMode: mountTarget.mode,
          relativeImport: mountTarget.relativeImport,
          projectRoot: mountTarget.projectRoot ?? null,
          updatedAt: new Date().toISOString(),
        },
        null,
        2
      ),
      'utf8'
    );

    return {
      tempRoot: this.tempRoot,
      baseCopyDir: this.baseCopyDir,
      srcSymlinkPath: this.srcSymlinkPath,
      indexHtmlPath: this.indexHtmlPath,
      analysis,
      mountTarget,
      styleLayers,
      needsNpmInstall: this.needsNpmInstall(),
    };
  }
}
