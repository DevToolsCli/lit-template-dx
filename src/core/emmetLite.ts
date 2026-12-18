import { VOID_HTML_TAGS } from './templateScanner.ts';
import { HTML5_TAG_SET as VALID_HTML_TAGS } from './typoEngine.ts';

interface EmmetNode {
  tag: string;
  id?: string;
  classes: string[];
  attrs: Array<{ name: string; value?: string }>;
  text?: string;
  repeat: number;
  children: EmmetNode[];
}

export interface EmmetExpansionResult {
  abbreviation: string;
  snippet: string;
  preview: string;
}

function isValidEmmetTag(tag: string): boolean {
  return VALID_HTML_TAGS.has(tag.toLowerCase()) || tag.includes('-');
}

function parseAtom(raw: string): EmmetNode | null {
  let str = raw.trim();
  if (!str) return null;

  let repeat = 1;
  const multMatch = /\*(\d+)$/.exec(str);
  if (multMatch) {
    repeat = Math.min(20, Math.max(1, Number.parseInt(multMatch[1], 10)));
    str = str.slice(0, multMatch.index);
  }

  let text: string | undefined;
  const textMatch = /\{([^{}]*)\}$/.exec(str);
  if (textMatch) {
    text = textMatch[1];
    str = str.slice(0, textMatch.index);
  }

  const attrs: Array<{ name: string; value?: string }> = [];
  str = str.replace(/\[([^\]]+)\]/g, (_m, inner: string) => {
    for (const part of inner.trim().split(/\s+/)) {
      const eqIdx = part.indexOf('=');
      if (eqIdx >= 0) {
        const k = part.slice(0, eqIdx).trim();
        const v = part.slice(eqIdx + 1).trim().replace(/^["']|["']$/g, '');
        if (k) attrs.push({ name: k, value: v });
      } else if (part) {
        attrs.push({ name: part });
      }
    }
    return '';
  });

  // Extract tag name at start (optional when starting with `.` or `#` -> defaults to `div`)
  let tag = 'div';
  const tagMatch = /^([a-zA-Z][a-zA-Z0-9-]*)/.exec(str);
  if (tagMatch) {
    tag = tagMatch[1].toLowerCase();
    str = str.slice(tagMatch[0].length);
  } else if (!str.startsWith('.') && !str.startsWith('#')) {
    return null;
  }

  if (!isValidEmmetTag(tag)) return null;

  let id: string | undefined;
  const classes: string[] = [];

  const tokenRegex = /([.#])([a-zA-Z0-9_$-]+)/g;
  let consumed = '';
  let m: RegExpExecArray | null;
  while ((m = tokenRegex.exec(str)) !== null) {
    consumed += m[0];
    if (m[1] === '#') id = m[2];
    else classes.push(m[2]);
  }
  // Reject if unparsed junk remained
  if (consumed.length !== str.length) return null;

  return { tag, id, classes, attrs, text, repeat, children: [] };
}

function splitTopLevel(expr: string, sep: '+' | '>'): string[] {
  const parts: string[] = [];
  let bracket = 0;
  let brace = 0;
  let last = 0;
  for (let i = 0; i < expr.length; i++) {
    const c = expr[i];
    if (c === '[') bracket++;
    else if (c === ']') bracket = Math.max(0, bracket - 1);
    else if (c === '{') brace++;
    else if (c === '}') brace = Math.max(0, brace - 1);
    else if (c === sep && bracket === 0 && brace === 0) {
      parts.push(expr.slice(last, i));
      last = i + 1;
    }
  }
  parts.push(expr.slice(last));
  return parts;
}

function parseEmmetExpression(abbr: string): EmmetNode[] | null {
  const childSegments = splitTopLevel(abbr, '>');
  if (childSegments.length === 0) return null;

  let roots: EmmetNode[] | null = null;
  let currentParents: EmmetNode[] = [];

  for (const seg of childSegments) {
    const siblingTokens = splitTopLevel(seg, '+');
    const nodes: EmmetNode[] = [];
    for (const tok of siblingTokens) {
      const node = parseAtom(tok);
      if (!node) return null;
      nodes.push(node);
    }

    if (!roots) {
      roots = nodes;
    } else {
      const attachTarget = currentParents[currentParents.length - 1];
      if (!attachTarget) return null;
      attachTarget.children.push(...nodes);
    }
    currentParents = nodes;
  }

  return roots;
}

function renderNode(
  node: EmmetNode,
  indentUnit: string,
  depth: number,
  counter: { tabStop: number },
  forPreview: boolean,
  indexNum?: number
): string {
  const sub = (s: string): string => (indexNum !== undefined ? s.replace(/\$/g, String(indexNum)) : s);
  const pad = indentUnit.repeat(depth);

  const attrParts: string[] = [];
  if (node.id) attrParts.push(`id="${sub(node.id)}"`);
  if (node.classes.length > 0) attrParts.push(`class="${node.classes.map(sub).join(' ')}"`);
  for (const a of node.attrs) {
    if (a.value !== undefined) attrParts.push(`${a.name}="${sub(a.value)}"`);
    else attrParts.push(a.name);
  }
  const attrStr = attrParts.length > 0 ? ` ${attrParts.join(' ')}` : '';

  if (VOID_HTML_TAGS.has(node.tag)) {
    const extra = node.tag === 'input' && !node.attrs.some((a) => a.name === 'type') ? ' type="text"' : '';
    return `${pad}<${node.tag}${extra}${attrStr} />`;
  }

  if (node.children.length > 0) {
    const childLines = node.children.flatMap((c) => renderRepeated(c, indentUnit, depth + 1, counter, forPreview));
    return `${pad}<${node.tag}${attrStr}>\n${childLines.join('\n')}\n${pad}</${node.tag}>`;
  }

  const content = node.text !== undefined
    ? sub(node.text)
    : forPreview
      ? ''
      : `$${counter.tabStop++}`;

  return `${pad}<${node.tag}${attrStr}>${content}</${node.tag}>`;
}

function renderRepeated(
  node: EmmetNode,
  indentUnit: string,
  depth: number,
  counter: { tabStop: number },
  forPreview: boolean
): string[] {
  const out: string[] = [];
  for (let i = 1; i <= node.repeat; i++) {
    out.push(renderNode(node, indentUnit, depth, counter, forPreview, node.repeat > 1 ? i : undefined));
  }
  return out;
}

/**
 * Expands lightweight Emmet abbreviations inside `lit.html\`...\``, such as:
 * `div.card>h2.title+p`, `button.primary{Guardar}`, `ul>li*3`, `.container`, `input[type=email]`.
 * Only triggers when the abbreviation contains at least one Emmet operator (`.`, `#`, `>`, `+`, `*`, `[`, `{`)
 * so simple tags are handled cleanly by the HTML5 provider.
 */
export function expandEmmetLite(
  abbreviation: string,
  indentUnit = '\t'
): EmmetExpansionResult | null {
  const trimmed = abbreviation.trim();
  if (!trimmed || trimmed.length > 140) return null;
  if (!/[.#>+*\[{]/.test(trimmed)) return null;
  if (/^\d/.test(trimmed) || /\s/.test(trimmed.replace(/\{[^}]*\}|\[[^\]]*\]/g, ''))) return null;

  const nodes = parseEmmetExpression(trimmed);
  if (!nodes || nodes.length === 0) return null;

  const counter = { tabStop: 1 };
  const snippetLines = nodes.flatMap((n) => renderRepeated(n, indentUnit, 0, counter, false));
  const previewLines = nodes.flatMap((n) => renderRepeated(n, indentUnit, 0, { tabStop: 1 }, true));

  return {
    abbreviation: trimmed,
    snippet: snippetLines.join('\n') + '$0',
    preview: previewLines.join('\n'),
  };
}
