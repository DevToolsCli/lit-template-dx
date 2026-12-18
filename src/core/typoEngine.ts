/**
 * Dyslexia-friendly typo & transposition matching engine using Optimal String Alignment
 * (Damerau-Levenshtein distance), where swapping two adjacent characters (e.g. `dvi` -> `div`,
 * `btuton` -> `button`, `clikc` -> `click`, `proeprty` -> `property`) has cost 1.
 */
export function damerauLevenshtein(aRaw: string, bRaw: string): number {
  const a = aRaw.toLowerCase();
  const b = bRaw.toLowerCase();
  const m = a.length;
  const n = b.length;
  if (m === 0) return n;
  if (n === 0) return m;
  if (a === b) return 0;

  const d: number[][] = Array.from({ length: m + 1 }, () => new Array<number>(n + 1).fill(0));
  for (let i = 0; i <= m; i++) d[i][0] = i;
  for (let j = 0; j <= n; j++) d[0][j] = j;

  for (let i = 1; i <= m; i++) {
    for (let j = 1; j <= n; j++) {
      const cost = a[i - 1] === b[j - 1] ? 0 : 1;
      let val = Math.min(
        d[i - 1][j] + 1, // deletion
        d[i][j - 1] + 1, // insertion
        d[i - 1][j - 1] + cost // substitution
      );
      if (i > 1 && j > 1 && a[i - 1] === b[j - 2] && a[i - 2] === b[j - 1]) {
        val = Math.min(val, d[i - 2][j - 2] + 1); // adjacent transposition
      }
      d[i][j] = val;
    }
  }

  return d[m][n];
}

export interface TypoCandidateMatch {
  candidate: string;
  distance: number;
  isTransposition: boolean;
}

function isPureAnagram(a: string, b: string): boolean {
  if (a.length !== b.length) return false;
  return a.toLowerCase().split('').sort().join('') === b.toLowerCase().split('').sort().join('');
}

/**
 * Computes conservative max allowed edit distance by word length to catch real typos &
 * dyslexia transpositions without noisy false positives on short tokens.
 */
export function maxDistanceForLength(len: number): number {
  if (len <= 2) return 0;
  if (len <= 5) return 1;
  if (len <= 10) return 2;
  return 3;
}

/**
 * Finds the best candidate matches for a potentially misspelled token.
 * Exact matches return `[]` (not a typo).
 */
export function findTypoSuggestions(
  input: string,
  candidates: readonly string[],
  opts?: { maxResults?: number; maxDistance?: number; includeExact?: boolean }
): TypoCandidateMatch[] {
  const lower = input.trim().toLowerCase();
  if (!lower || lower.length < 3) return [];

  if (!opts?.includeExact && candidates.some((c) => c.toLowerCase() === lower)) {
    return [];
  }

  const maxDist = opts?.maxDistance ?? maxDistanceForLength(lower.length);
  if (maxDist <= 0) return [];

  const matches: TypoCandidateMatch[] = [];
  for (const cand of candidates) {
    if (Math.abs(cand.length - lower.length) > maxDist) continue;
    const dist = damerauLevenshtein(lower, cand);
    if (dist === 0 && !opts?.includeExact) continue;
    if (dist <= maxDist) {
      const transposition = dist <= 2 && isPureAnagram(lower, cand);
      // For very short 3-letter words (like `dvi` -> `div`), require pure transposition or same first letter
      if (lower.length === 3 && !transposition && lower[0] !== cand[0].toLowerCase()) {
        continue;
      }
      matches.push({ candidate: cand, distance: dist, isTransposition: transposition });
    }
  }

  matches.sort((x, y) => {
    // Prefer exact same-letter transpositions first, then smallest distance, then same first letter
    if (x.distance !== y.distance) return x.distance - y.distance;
    if (x.isTransposition !== y.isTransposition) return x.isTransposition ? -1 : 1;
    const xFirst = x.candidate[0].toLowerCase() === lower[0] ? 0 : 1;
    const yFirst = y.candidate[0].toLowerCase() === lower[0] ? 0 : 1;
    if (xFirst !== yFirst) return xFirst - yFirst;
    return x.candidate.localeCompare(y.candidate);
  });

  return matches.slice(0, opts?.maxResults ?? 3);
}

/**
 * Checks if `typed` is a close prefix/transposition match for `candidate` (used in fuzzy completion).
 */
export function isFuzzyMatchForCompletion(typed: string, candidate: string): boolean {
  const t = typed.toLowerCase();
  const c = candidate.toLowerCase();
  if (!t || t.length < 3) return false;
  if (c.startsWith(t)) return false; // Standard VS Code filtering already handles normal prefixes
  const compareSlice = c.length > t.length + 1 ? c.slice(0, t.length) : c;
  const maxD = t.length <= 5 ? 1 : 2;
  return damerauLevenshtein(t, compareSlice) <= maxD || damerauLevenshtein(t, c) <= maxD;
}

export const HTML5_TAGS: readonly string[] = [
  'a', 'abbr', 'address', 'area', 'article', 'aside', 'audio',
  'b', 'base', 'bdi', 'bdo', 'blockquote', 'body', 'br', 'button',
  'canvas', 'caption', 'cite', 'code', 'col', 'colgroup',
  'data', 'datalist', 'dd', 'del', 'details', 'dfn', 'dialog', 'div', 'dl', 'dt',
  'em', 'embed',
  'fieldset', 'figcaption', 'figure', 'footer', 'form',
  'h1', 'h2', 'h3', 'h4', 'h5', 'h6', 'head', 'header', 'hgroup', 'hr', 'html',
  'i', 'iframe', 'img', 'input', 'ins',
  'kbd',
  'label', 'legend', 'li', 'link',
  'main', 'map', 'mark', 'menu', 'meta', 'meter',
  'nav', 'noscript',
  'object', 'ol', 'optgroup', 'option', 'output',
  'p', 'param', 'picture', 'pre', 'progress',
  'q',
  'rp', 'rt', 'ruby',
  's', 'samp', 'script', 'search', 'section', 'select', 'slot', 'small', 'source', 'span', 'strong', 'style', 'sub', 'summary', 'sup', 'svg',
  'table', 'tbody', 'td', 'template', 'textarea', 'tfoot', 'th', 'thead', 'time', 'title', 'tr', 'track',
  'u', 'ul',
  'var', 'video',
  'wbr',
  // Common SVG elements
  'path', 'circle', 'rect', 'line', 'polyline', 'polygon', 'ellipse', 'g', 'defs', 'use', 'symbol', 'text', 'tspan',
];

export const HTML5_TAG_SET = new Set(HTML5_TAGS);

export const COMMON_HTML_ATTRIBUTES: readonly string[] = [
  'accept', 'action', 'alt', 'aria-controls', 'aria-current', 'aria-describedby',
  'aria-disabled', 'aria-expanded', 'aria-haspopup', 'aria-hidden', 'aria-invalid',
  'aria-label', 'aria-labelledby', 'aria-live', 'aria-modal', 'aria-pressed', 'aria-selected',
  'async', 'autocomplete', 'autofocus', 'autoplay',
  'checked', 'class', 'cols', 'colspan', 'content', 'contenteditable', 'controls', 'crossorigin',
  'data', 'defer', 'dir', 'disabled', 'download', 'draggable',
  'enctype', 'enterkeyhint',
  'for', 'form', 'formaction',
  'height', 'hidden', 'href',
  'id', 'inputmode', 'integrity',
  'lang', 'list', 'loading', 'loop',
  'max', 'maxlength', 'method', 'min', 'minlength', 'multiple', 'muted',
  'name', 'novalidate',
  'open',
  'part', 'pattern', 'placeholder', 'popover', 'popovertarget', 'poster', 'preload',
  'readonly', 'rel', 'required', 'role', 'rows', 'rowspan',
  'scope', 'selected', 'slot', 'spellcheck', 'src', 'srcset', 'step', 'style',
  'tabindex', 'target', 'title', 'translate', 'type',
  'value', 'viewBox',
  'width', 'wrap',
];

export const COMMON_HTML_ATTRIBUTE_SET = new Set(COMMON_HTML_ATTRIBUTES.map((a) => a.toLowerCase()));

export interface DomEventInfo {
  name: string;
  description: string;
}

export const COMMON_DOM_EVENTS: readonly DomEventInfo[] = [
  { name: 'click', description: 'Al hacer clic sobre el elemento' },
  { name: 'dblclick', description: 'Al hacer doble clic sobre el elemento' },
  { name: 'input', description: 'Al cambiar el valor de un input/textarea en tiempo real' },
  { name: 'change', description: 'Al confirmar el cambio de valor de un control de formulario' },
  { name: 'submit', description: 'Al enviar un formulario (`e.preventDefault()`)' },
  { name: 'reset', description: 'Al reiniciar un formulario' },
  { name: 'keydown', description: 'Al presionar una tecla' },
  { name: 'keyup', description: 'Al soltar una tecla' },
  { name: 'focus', description: 'Cuando el elemento recibe el foco' },
  { name: 'blur', description: 'Cuando el elemento pierde el foco' },
  { name: 'focusin', description: 'Cuando el elemento o un hijo recibe el foco (burbujea)' },
  { name: 'focusout', description: 'Cuando el elemento o un hijo pierde el foco (burbujea)' },
  { name: 'mouseenter', description: 'Cuando el puntero entra en el elemento' },
  { name: 'mouseleave', description: 'Cuando el puntero sale del elemento' },
  { name: 'pointerdown', description: 'Al iniciar contacto de puntero (mouse/táctil/lápiz)' },
  { name: 'pointerup', description: 'Al finalizar contacto de puntero' },
  { name: 'scroll', description: 'Al desplazarse el scroll del elemento' },
  { name: 'wheel', description: 'Al girar la rueda del mouse' },
  { name: 'dragstart', description: 'Al comenzar a arrastrar el elemento' },
  { name: 'dragover', description: 'Mientras se arrastra sobre el elemento' },
  { name: 'drop', description: 'Al soltar un elemento arrastrado' },
  { name: 'slotchange', description: 'Cuando cambian los nodos asignados a un `<slot>`' },
  { name: 'load', description: 'Cuando el recurso (imagen/iframe) terminó de cargar' },
  { name: 'error', description: 'Cuando ocurrió un error al cargar un recurso' },
  { name: 'toggle', description: 'Al abrir/cerrar `<details>` o popover' },
  { name: 'close', description: 'Al cerrar un `<dialog>`' },
];

export const COMMON_DOM_EVENT_NAMES = COMMON_DOM_EVENTS.map((e) => e.name);
export const COMMON_DOM_EVENT_SET = new Set(COMMON_DOM_EVENT_NAMES);
