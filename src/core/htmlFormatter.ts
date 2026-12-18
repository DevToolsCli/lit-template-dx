import { VOID_HTML_TAGS, type InlineTemplateRegion } from './templateScanner.ts';

interface HtmlToken {
  type: 'open' | 'close' | 'self' | 'comment' | 'text';
  raw: string;
  tagName?: string;
}

function tokenizePreservingExpressions(rawContent: string): HtmlToken[] {
  // Temporarily protect `${...}` expressions with unique opaque tokens so formatting never mutates JS/TS code
  const exprMap = new Map<string, string>();
  let protectedText = '';
  let i = 0;
  let exprId = 0;

  while (i < rawContent.length) {
    if (rawContent[i] === '$' && rawContent[i + 1] === '{') {
      const start = i;
      i += 2;
      let depth = 1;
      let quote: '"' | "'" | '`' | null = null;
      let esc = false;
      while (i < rawContent.length && depth > 0) {
        const c = rawContent[i];
        if (quote) {
          if (esc) esc = false;
          else if (c === '\\') esc = true;
          else if (c === quote) quote = null;
        } else if (c === '"' || c === "'" || c === '`') {
          quote = c;
        } else if (c === '{') {
          depth++;
        } else if (c === '}') {
          depth--;
        }
        i++;
      }
      const key = `__LIT_EXPR_${exprId++}__`;
      exprMap.set(key, rawContent.slice(start, i));
      protectedText += key;
      continue;
    }
    protectedText += rawContent[i];
    i++;
  }

  const restore = (s: string): string =>
    s.replace(/__LIT_EXPR_(\d+)__/g, (m) => exprMap.get(m) ?? m);

  const tokens: HtmlToken[] = [];
  let pos = 0;
  const len = protectedText.length;

  while (pos < len) {
    if (protectedText.startsWith('<!--', pos)) {
      const end = protectedText.indexOf('-->', pos + 4);
      const slice = end >= 0 ? protectedText.slice(pos, end + 3) : protectedText.slice(pos);
      tokens.push({ type: 'comment', raw: restore(slice.trim()) });
      pos = end >= 0 ? end + 3 : len;
      continue;
    }

    if (protectedText[pos] === '<') {
      let cur = pos + 1;
      let q: '"' | "'" | null = null;
      while (cur < len) {
        const c = protectedText[cur];
        if (q) {
          if (c === q) q = null;
        } else if (c === '"' || c === "'") {
          q = c;
        } else if (c === '>') {
          break;
        }
        cur++;
      }
      if (cur < len && protectedText[cur] === '>') {
        const rawTag = protectedText.slice(pos, cur + 1);
        const restored = restore(rawTag.replace(/\s+/g, ' ').replace(/\s+>/g, '>').trim());
        const closeMatch = /^<\/\s*([a-zA-Z][a-zA-Z0-9_:-]*)\s*>$/.exec(restored);
        if (closeMatch) {
          tokens.push({ type: 'close', raw: restored, tagName: closeMatch[1].toLowerCase() });
        } else {
          const openMatch = /^<\s*([a-zA-Z][a-zA-Z0-9_:-]*)/.exec(restored);
          const tagName = openMatch?.[1]?.toLowerCase();
          const isSelf = restored.endsWith('/>') || (tagName ? VOID_HTML_TAGS.has(tagName) : false);
          tokens.push({
            type: isSelf ? 'self' : 'open',
            raw: restored,
            tagName,
          });
        }
        pos = cur + 1;
        continue;
      }
    }

    const nextLt = protectedText.indexOf('<', pos);
    const textChunk = nextLt >= 0 ? protectedText.slice(pos, nextLt) : protectedText.slice(pos);
    const trimmed = textChunk.trim();
    if (trimmed) {
      tokens.push({ type: 'text', raw: restore(trimmed) });
    }
    pos = nextLt >= 0 ? nextLt : len;
  }

  return tokens;
}

/**
 * Formats a `lit.html\`...\`` / `html\`...\`` template region preserving `${...}` expressions verbatim
 * and respecting the document's indentation (tabs for Biome, or spaces) and enclosing line indentation.
 */
export function formatInlineHtmlTemplate(
  region: InlineTemplateRegion,
  baseIndent: string,
  indentUnit = '\t'
): string {
  const tokens = tokenizePreservingExpressions(region.content);
  if (tokens.length === 0) return region.content;

  // Keep short single-element templates inline (e.g. `<p>${msg}</p>` or `<h1>Hello</h1>`)
  if (
    tokens.length <= 3 &&
    !region.content.includes('\n') &&
    region.content.trim().length <= 80
  ) {
    return tokens.map((t) => t.raw).join('');
  }

  const lines: string[] = [];
  let depth = 1; // Indent 1 level inside the enclosing `return lit.html\`` line
  let i = 0;

  while (i < tokens.length) {
    const tok = tokens[i];

    // Compact `<tag>short text</tag>` or `<tag></tag>` onto a single line when concise
    if (
      tok.type === 'open' &&
      i + 1 < tokens.length &&
      tokens[i + 1].type === 'close' &&
      tokens[i + 1].tagName === tok.tagName &&
      tok.raw.length + tokens[i + 1].raw.length <= 90
    ) {
      lines.push(`${baseIndent}${indentUnit.repeat(depth)}${tok.raw}${tokens[i + 1].raw}`);
      i += 2;
      continue;
    }

    if (
      tok.type === 'open' &&
      i + 2 < tokens.length &&
      tokens[i + 1].type === 'text' &&
      tokens[i + 2].type === 'close' &&
      tokens[i + 2].tagName === tok.tagName &&
      !tokens[i + 1].raw.includes('\n') &&
      tok.raw.length + tokens[i + 1].raw.length + tokens[i + 2].raw.length <= 90
    ) {
      lines.push(
        `${baseIndent}${indentUnit.repeat(depth)}${tok.raw}${tokens[i + 1].raw}${tokens[i + 2].raw}`
      );
      i += 3;
      continue;
    }

    if (tok.type === 'close') {
      depth = Math.max(1, depth - 1);
      lines.push(`${baseIndent}${indentUnit.repeat(depth)}${tok.raw}`);
      i++;
      continue;
    }

    lines.push(`${baseIndent}${indentUnit.repeat(depth)}${tok.raw}`);
    if (tok.type === 'open') {
      depth++;
    }
    i++;
  }

  return `\n${lines.join('\n')}\n${baseIndent}`;
}
