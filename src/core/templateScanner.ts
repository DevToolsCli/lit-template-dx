export type InlineTemplateKind = 'html' | 'svg' | 'css';

export interface OffsetRange {
  start: number;
  end: number;
}

export interface InlineTemplateRegion {
  kind: InlineTemplateKind;
  tagLabel: string;
  /** Offset of opening backtick */
  backtickStart: number;
  /** Offset right after opening backtick (start of template content) */
  contentStart: number;
  /** Offset of closing backtick (end of template content) */
  contentEnd: number;
  /** Raw content between backticks */
  content: string;
  /** `${...}` expression ranges (document absolute offsets) */
  expressions: OffsetRange[];
}

export interface ParsedHtmlTag {
  name: string;
  lowerName: string;
  isClosing: boolean;
  isSelfClosing: boolean;
  isVoid: boolean;
  /** Document absolute offset of `<` */
  start: number;
  /** Document absolute offset right after `>` */
  end: number;
  /** Document absolute offset of tag name start */
  nameStart: number;
  /** Document absolute offset of tag name end */
  nameEnd: number;
  /** Raw attribute slice between tag name and `>` or `/>` */
  rawAttrs: string;
  /** Document absolute start offset of `rawAttrs` */
  attrsStart: number;
}

export interface PairedHtmlTag {
  open: ParsedHtmlTag;
  close: ParsedHtmlTag;
}

export interface TemplateTagAnalysis {
  tags: ParsedHtmlTag[];
  pairs: PairedHtmlTag[];
  unclosed: ParsedHtmlTag[];
  mismatched: Array<{ expected: ParsedHtmlTag; found: ParsedHtmlTag }>;
  orphanClosings: ParsedHtmlTag[];
}

export const VOID_HTML_TAGS = new Set([
  'area',
  'base',
  'br',
  'col',
  'embed',
  'hr',
  'img',
  'input',
  'link',
  'meta',
  'param',
  'source',
  'track',
  'wbr',
]);

function classifyTemplatePrefix(code: string, backtickIdx: number): {
  kind: InlineTemplateKind;
  tagLabel: string;
} | null {
  const windowStart = Math.max(0, backtickIdx - 80);
  const before = code.slice(windowStart, backtickIdx).trimEnd();

  // Tagged templates: `lit.html`, `html`, `staticHtml`, `lit.svg`, `svg`, `lit.css`, `css`
  const tagged = /(?:^|[\s(=,?:!+&|;>{])((?:[A-Za-z_$][\w$]*\.)*(html|staticHtml|svg|css))$/.exec(before);
  if (tagged) {
    const full = tagged[1];
    const tail = tagged[2];
    if (tail === 'css') return { kind: 'css', tagLabel: full };
    if (tail === 'svg') return { kind: 'svg', tagLabel: full };
    return { kind: 'html', tagLabel: full };
  }

  // Function-wrapped templates: `unsafeHTML(\`...\`)`, `unsafeSVG(\`...\`)`, `unsafeMathML(\`...\`)`, `unsafeStatic(\`...\`)`, `unsafeCSS(\`...\`)`
  const callMatch = /(?:^|[\s(=,?:!+&|;>{])((?:[A-Za-z_$][\w$]*\.)*(unsafeHTML|unsafeSVG|unsafeMathML|unsafeStatic|unsafeCSS))\s*\($/.exec(
    before
  );
  if (callMatch) {
    const full = callMatch[1];
    const fn = callMatch[2];
    if (fn === 'unsafeCSS') return { kind: 'css', tagLabel: full };
    if (fn === 'unsafeSVG') return { kind: 'svg', tagLabel: full };
    return { kind: 'html', tagLabel: full };
  }

  return null;
}

interface ScanTemplateFrame {
  region: InlineTemplateRegion | null;
  inExpr: boolean;
  exprStart: number;
  exprBraceDepth: number;
}

/**
 * Single-pass TypeScript/JavaScript lexer that locates every inline Lit template region
 * (`lit.html`, `html`, `staticHtml`, `unsafeHTML`, `lit.svg`, `svg`, `unsafeSVG`, `css`, `unsafeCSS`)
 * including nested templates inside `${...}` expressions.
 */
export function scanInlineTemplates(source: string): InlineTemplateRegion[] {
  const regions: InlineTemplateRegion[] = [];
  const stack: ScanTemplateFrame[] = [];

  let i = 0;
  const len = source.length;
  let inLineComment = false;
  let inBlockComment = false;
  let inString: '"' | "'" | null = null;
  let escaped = false;

  const activeTemplate = (): ScanTemplateFrame | null =>
    stack.length > 0 ? stack[stack.length - 1] : null;

  while (i < len) {
    const ch = source[i];
    const next = source[i + 1];

    if (inLineComment) {
      if (ch === '\n') inLineComment = false;
      i++;
      continue;
    }
    if (inBlockComment) {
      if (ch === '*' && next === '/') {
        inBlockComment = false;
        i += 2;
        continue;
      }
      i++;
      continue;
    }
    if (inString) {
      if (escaped) escaped = false;
      else if (ch === '\\') escaped = true;
      else if (ch === inString) inString = null;
      i++;
      continue;
    }

    const top = activeTemplate();
    if (top && !top.inExpr) {
      if (escaped) {
        escaped = false;
        i++;
        continue;
      }
      if (ch === '\\') {
        escaped = true;
        i++;
        continue;
      }
      if (ch === '`') {
        const finished = stack.pop()!;
        if (finished.region) {
          finished.region.contentEnd = i;
          finished.region.content = source.slice(finished.region.contentStart, i);
          regions.push(finished.region);
        }
        i++;
        continue;
      }
      if (ch === '$' && next === '{') {
        top.inExpr = true;
        top.exprStart = i;
        top.exprBraceDepth = 0;
        i += 2;
        continue;
      }
      i++;
      continue;
    }

    // Normal JS/TS code (top-level or inside `${...}`)
    if (ch === '/' && next === '/') {
      inLineComment = true;
      i += 2;
      continue;
    }
    if (ch === '/' && next === '*') {
      inBlockComment = true;
      i += 2;
      continue;
    }
    if (ch === '"' || ch === "'") {
      inString = ch;
      escaped = false;
      i++;
      continue;
    }
    if (ch === '`') {
      const classified = classifyTemplatePrefix(source, i);
      const region: InlineTemplateRegion | null = classified
        ? {
            kind: classified.kind,
            tagLabel: classified.tagLabel,
            backtickStart: i,
            contentStart: i + 1,
            contentEnd: len,
            content: '',
            expressions: [],
          }
        : null;
      stack.push({
        region,
        inExpr: false,
        exprStart: -1,
        exprBraceDepth: 0,
      });
      i++;
      continue;
    }

    if (top && top.inExpr) {
      if (ch === '{') {
        top.exprBraceDepth++;
      } else if (ch === '}') {
        if (top.exprBraceDepth === 0) {
          top.inExpr = false;
          if (top.region) {
            top.region.expressions.push({ start: top.exprStart, end: i + 1 });
          }
        } else {
          top.exprBraceDepth--;
        }
      }
    }

    i++;
  }

  // Handle unclosed template while user is actively typing
  while (stack.length > 0) {
    const unclosed = stack.pop()!;
    if (unclosed.region) {
      unclosed.region.contentEnd = len;
      unclosed.region.content = source.slice(unclosed.region.contentStart, len);
      regions.push(unclosed.region);
    }
  }

  // Sort innermost-last by start offset
  return regions.sort((a, b) => a.contentStart - b.contentStart);
}

/**
 * Returns the innermost inline template region containing `offset` (excluding `${...}` expression interiors).
 */
export function findTemplateAtOffset(
  regions: InlineTemplateRegion[],
  offset: number,
  allowedKinds?: InlineTemplateKind[]
): InlineTemplateRegion | null {
  let best: InlineTemplateRegion | null = null;
  for (const r of regions) {
    if (allowedKinds && !allowedKinds.includes(r.kind)) continue;
    if (offset < r.contentStart || offset > r.contentEnd) continue;
    const insideExpr = r.expressions.some((e) => offset > e.start && offset < e.end);
    if (insideExpr) continue;
    if (!best || r.contentStart >= best.contentStart) {
      best = r;
    }
  }
  return best;
}

/**
 * Builds an exact-length virtual HTML string for `vscode-html-languageservice` by replacing
 * every `${...}` expression with same-length safe characters (preserving newlines so line/col stay 1:1).
 */
export function buildMaskedHtmlContent(region: InlineTemplateRegion): string {
  const chars = region.content.split('');
  for (const expr of region.expressions) {
    const relStart = Math.max(0, expr.start - region.contentStart);
    const relEnd = Math.min(chars.length, expr.end - region.contentStart);
    // Check if preceded by `=` (attribute value) -> use valid unquoted token `_` so HTML parser stays clean
    let prevNonWs = relStart - 1;
    while (prevNonWs >= 0 && /[ \t]/.test(chars[prevNonWs])) prevNonWs--;
    const isAttrValue = prevNonWs >= 0 && chars[prevNonWs] === '=';

    for (let k = relStart; k < relEnd; k++) {
      if (chars[k] === '\n' || chars[k] === '\r') continue;
      chars[k] = isAttrValue ? '_' : ' ';
    }
  }
  return chars.join('');
}

/**
 * Parses HTML/custom-element tags inside an inline template region (skipping comments and `${...}`)
 * and matches opening/closing pairs cleanly.
 */
export function analyzeTemplateTags(region: InlineTemplateRegion): TemplateTagAnalysis {
  const masked = buildMaskedHtmlContent(region);
  const tags: ParsedHtmlTag[] = [];
  const base = region.contentStart;

  let i = 0;
  const len = masked.length;

  while (i < len) {
    if (masked.startsWith('<!--', i)) {
      const endComment = masked.indexOf('-->', i + 4);
      i = endComment >= 0 ? endComment + 3 : len;
      continue;
    }

    if (masked[i] === '<') {
      const next = masked[i + 1];
      if (!next || (!/[a-zA-Z/]/.test(next))) {
        i++;
        continue;
      }

      const isClosing = next === '/';
      let cursor = isClosing ? i + 2 : i + 1;
      while (cursor < len && /\s/.test(masked[cursor])) cursor++;

      const nameStartRel = cursor;
      while (cursor < len && /[a-zA-Z0-9_:-]/.test(masked[cursor])) cursor++;
      const nameEndRel = cursor;
      const name = masked.slice(nameStartRel, nameEndRel);
      if (!name) {
        i++;
        continue;
      }

      const attrsStartRel = cursor;
      let quote: '"' | "'" | null = null;
      let tagEndRel = -1;
      while (cursor < len) {
        const c = masked[cursor];
        if (quote) {
          if (c === quote) quote = null;
        } else if (c === '"' || c === "'") {
          quote = c;
        } else if (c === '>') {
          tagEndRel = cursor;
          break;
        } else if (c === '<') {
          // Malformed unclosed tag before next tag
          break;
        }
        cursor++;
      }

      if (tagEndRel < 0) {
        i = nameEndRel;
        continue;
      }

      let rawAttrsEnd = tagEndRel;
      let isSelfClosing = false;
      if (!isClosing && tagEndRel > attrsStartRel && masked[tagEndRel - 1] === '/') {
        isSelfClosing = true;
        rawAttrsEnd = tagEndRel - 1;
      }

      const lowerName = name.toLowerCase();
      const isVoid = !isClosing && VOID_HTML_TAGS.has(lowerName);

      tags.push({
        name,
        lowerName,
        isClosing,
        isSelfClosing: isSelfClosing || isVoid,
        isVoid,
        start: base + i,
        end: base + tagEndRel + 1,
        nameStart: base + nameStartRel,
        nameEnd: base + nameEndRel,
        rawAttrs: region.content.slice(attrsStartRel, rawAttrsEnd),
        attrsStart: base + attrsStartRel,
      });

      i = tagEndRel + 1;
      continue;
    }

    i++;
  }

  const stack: ParsedHtmlTag[] = [];
  const pairs: PairedHtmlTag[] = [];
  const mismatched: Array<{ expected: ParsedHtmlTag; found: ParsedHtmlTag }> = [];
  const orphanClosings: ParsedHtmlTag[] = [];

  for (const tag of tags) {
    if (!tag.isClosing) {
      if (!tag.isSelfClosing) {
        stack.push(tag);
      }
      continue;
    }

    if (stack.length === 0) {
      orphanClosings.push(tag);
      continue;
    }

    const top = stack[stack.length - 1];
    if (top.lowerName === tag.lowerName) {
      stack.pop();
      pairs.push({ open: top, close: tag });
    } else {
      // Check if an ancestor matches (indicates unclosed inner tag(s))
      const ancestorIdx = stack.findLastIndex((t) => t.lowerName === tag.lowerName);
      if (ancestorIdx >= 0) {
        const matchedOpen = stack[ancestorIdx];
        // Report inner unclosed tags via mismatched / stack cleanup
        const popped = stack.splice(ancestorIdx);
        for (let k = 1; k < popped.length; k++) {
          mismatched.push({ expected: popped[k], found: tag });
        }
        pairs.push({ open: matchedOpen, close: tag });
      } else {
        mismatched.push({ expected: top, found: tag });
      }
    }
  }

  return {
    tags,
    pairs,
    unclosed: stack,
    mismatched,
    orphanClosings,
  };
}

/**
 * Finds the nearest unclosed opening tag before `offset` inside a template (for auto-closing `</`).
 */
export function findNearestUnclosedTagBefore(
  region: InlineTemplateRegion,
  offset: number
): ParsedHtmlTag | null {
  const analysis = analyzeTemplateTags(region);
  const stack: ParsedHtmlTag[] = [];
  for (const tag of analysis.tags) {
    if (tag.end > offset) break;
    if (!tag.isClosing) {
      if (!tag.isSelfClosing) stack.push(tag);
    } else {
      const idx = stack.findLastIndex((t) => t.lowerName === tag.lowerName);
      if (idx >= 0) {
        stack.splice(idx);
      }
    }
  }
  return stack.length > 0 ? stack[stack.length - 1] : null;
}
