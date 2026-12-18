import {
  LIT_DECORATOR_NAMES,
  LIT_LIFECYCLE_NAMES,
} from './litCatalog.ts';
import {
  analyzeTemplateTags,
  scanInlineTemplates,
} from './templateScanner.ts';
import {
  COMMON_DOM_EVENT_NAMES,
  COMMON_DOM_EVENT_SET,
  COMMON_HTML_ATTRIBUTES,
  COMMON_HTML_ATTRIBUTE_SET,
  HTML5_TAGS,
  HTML5_TAG_SET,
  findTypoSuggestions,
} from './typoEngine.ts';

export interface AnalyzedDiagnosticItem {
  code: string;
  severity: 'warning' | 'info';
  message: string;
  start: number;
  end: number;
  suggestion?: string;
  /** Optional second range to replace simultaneously (e.g. matching closing tag `<dvi>...</dvi>` -> `<div>...</div>`) */
  pairedStart?: number;
  pairedEnd?: number;
}

const DECORATOR_SET = new Set(LIT_DECORATOR_NAMES);
const LIFECYCLE_SET = new Set(LIT_LIFECYCLE_NAMES);

/**
 * Pure analyzer for template tag mismatches + dyslexia-friendly typo diagnostics
 * (HTML tags, HTML attributes, DOM `@events`, Lit decorators, and Lit lifecycle methods).
 */
export function analyzeDocumentDiagnostics(
  fullText: string,
  opts?: { enableTypoAssist?: boolean }
): AnalyzedDiagnosticItem[] {
  const items: AnalyzedDiagnosticItem[] = [];
  const enableTypo = opts?.enableTypoAssist ?? true;
  const regions = scanInlineTemplates(fullText);

  for (const region of regions) {
    if (region.kind !== 'html' && region.kind !== 'svg') continue;
    const analysis = analyzeTemplateTags(region);

    for (const mm of analysis.mismatched) {
      items.push({
        code: 'lit-tag-mismatch',
        severity: 'warning',
        message: `Etiqueta mal cerrada: se esperaba </${mm.expected.name}> pero se encontró </${mm.found.name}>.`,
        start: mm.found.start,
        end: mm.found.end,
      });
    }

    for (const unclosed of analysis.unclosed) {
      items.push({
        code: 'lit-tag-unclosed',
        severity: 'warning',
        message: `La etiqueta <${unclosed.name}> no tiene etiqueta de cierre </${unclosed.name}>.`,
        start: unclosed.nameStart,
        end: unclosed.nameEnd,
      });
    }

    if (!enableTypo) continue;

    const pairedCloseByOpenStart = new Map<number, { start: number; end: number }>();
    const checkedCloseStarts = new Set<number>();
    for (const pair of analysis.pairs) {
      pairedCloseByOpenStart.set(pair.open.start, {
        start: pair.close.nameStart,
        end: pair.close.nameEnd,
      });
      checkedCloseStarts.add(pair.close.start);
    }

    for (const tag of analysis.tags) {
      if (tag.isClosing && checkedCloseStarts.has(tag.start)) continue;
      if (tag.lowerName.includes('-') || tag.lowerName.includes(':')) continue;
      if (HTML5_TAG_SET.has(tag.lowerName)) continue;

      const suggestions = findTypoSuggestions(tag.lowerName, HTML5_TAGS, { maxResults: 1 });
      if (suggestions.length > 0) {
        const best = suggestions[0].candidate;
        const paired = pairedCloseByOpenStart.get(tag.start);
        items.push({
          code: 'lit-typo-tag',
          severity: 'info',
          message: `Posible error de escritura en <${tag.name}>. ¿Quisiste decir <${best}>?`,
          start: tag.nameStart,
          end: tag.nameEnd,
          suggestion: best,
          pairedStart: paired?.start,
          pairedEnd: paired?.end,
        });
      }
    }

    for (const tag of analysis.tags) {
      if (tag.isClosing || !tag.rawAttrs.trim()) continue;
      const isCustomElement = tag.lowerName.includes('-');

      const attrRegex = /(?:^|\s)([@.?]?[a-zA-Z][a-zA-Z0-9_-]*)(?=\s*=)/g;
      let am: RegExpExecArray | null;
      while ((am = attrRegex.exec(tag.rawAttrs)) !== null) {
        const fullAttr = am[1];
        const tokenOffsetInAttrs = am.index + am[0].length - fullAttr.length;
        const absStart = tag.attrsStart + tokenOffsetInAttrs;
        const absEnd = absStart + fullAttr.length;

        if (fullAttr.startsWith('@') && !isCustomElement) {
          const evName = fullAttr.slice(1).toLowerCase();
          if (evName.includes('-') || COMMON_DOM_EVENT_SET.has(evName)) continue;
          const sug = findTypoSuggestions(evName, COMMON_DOM_EVENT_NAMES, { maxResults: 1 });
          if (sug.length > 0) {
            items.push({
              code: 'lit-typo-event',
              severity: 'info',
              message: `Posible error de escritura en ${fullAttr}. ¿Quisiste decir @${sug[0].candidate}?`,
              start: absStart,
              end: absEnd,
              suggestion: `@${sug[0].candidate}`,
            });
          }
          continue;
        }

        if (
          !fullAttr.startsWith('.') &&
          !fullAttr.startsWith('?') &&
          !fullAttr.startsWith('@') &&
          !isCustomElement
        ) {
          const lower = fullAttr.toLowerCase();
          if (lower.startsWith('data-') || COMMON_HTML_ATTRIBUTE_SET.has(lower)) continue;
          const sug = findTypoSuggestions(lower, COMMON_HTML_ATTRIBUTES, { maxResults: 1 });
          if (sug.length > 0) {
            items.push({
              code: 'lit-typo-attr',
              severity: 'info',
              message: `Posible error de escritura en "${fullAttr}". ¿Quisiste decir "${sug[0].candidate}"?`,
              start: absStart,
              end: absEnd,
              suggestion: sug[0].candidate,
            });
          }
        }
      }
    }
  }

  const isLitFile =
    /\bextends\s+(?:[A-Za-z_$][\w$]*\.)?(?:LitElement|ReactiveElement)\b/.test(fullText) ||
    /from\s+["']lit(?:\/|["'])/.test(fullText);

  if (enableTypo && isLitFile) {
    const decRegex = /^[ \t]*@([a-zA-Z][a-zA-Z0-9_]*)\s*\(/gm;
    let dm: RegExpExecArray | null;
    while ((dm = decRegex.exec(fullText)) !== null) {
      const name = dm[1];
      if (DECORATOR_SET.has(name)) continue;
      const sug = findTypoSuggestions(name, LIT_DECORATOR_NAMES, { maxResults: 1 });
      if (sug.length > 0) {
        const nameStart = dm.index + dm[0].indexOf('@') + 1;
        items.push({
          code: 'lit-typo-decorator',
          severity: 'info',
          message: `Posible error de escritura en @${name}. ¿Quisiste decir @${sug[0].candidate}?`,
          start: nameStart,
          end: nameStart + name.length,
          suggestion: sug[0].candidate,
        });
      }
    }

    const lcRegex =
      /^[ \t]*(?:(?:public|protected|private)\s+)?override\s+(?:async\s+)?([a-zA-Z][a-zA-Z0-9_]*)\s*\(/gm;
    let lm: RegExpExecArray | null;
    while ((lm = lcRegex.exec(fullText)) !== null) {
      const name = lm[1];
      if (LIFECYCLE_SET.has(name)) continue;
      const sug = findTypoSuggestions(name, LIT_LIFECYCLE_NAMES, { maxResults: 1 });
      if (sug.length > 0) {
        const nameStart = lm.index + lm[0].lastIndexOf(name);
        items.push({
          code: 'lit-typo-lifecycle',
          severity: 'info',
          message: `Posible error en método de ciclo de vida "${name}". ¿Quisiste decir "${sug[0].candidate}"?`,
          start: nameStart,
          end: nameStart + name.length,
          suggestion: sug[0].candidate,
        });
      }
    }
  }

  return items;
}
