export interface LitDecoratorEntry {
  name: string;
  importModule: string;
  category: 'component' | 'state' | 'query' | 'event';
  snippet: string;
  preview: string;
  summary: string;
  docs: string;
}

export interface LitLifecycleEntry {
  name: string;
  phaseOrder: string;
  phaseLabel: string;
  snippet: string;
  preview: string;
  summary: string;
  docs: string;
  needsPropertyValuesImport?: boolean;
}

export interface LitDirectiveEntry {
  name: string;
  importName: string;
  importModule: string;
  isUnsafe?: boolean;
  snippet: string;
  preview: string;
  summary: string;
  docs: string;
}

export interface PlannedNamedImportEdit {
  insertLine: number;
  replaceLine?: number;
  replaceEndCol?: number;
  text: string;
}

export const LIT_DECORATORS: readonly LitDecoratorEntry[] = [
  {
    name: 'customElement',
    importModule: 'lit/decorators.js',
    category: 'component',
    snippet: '@customElement("${1:mi-componente}")\n',
    preview: '@customElement("mi-componente")',
    summary: 'Registra la clase como Custom Element',
    docs: 'Registra automáticamente la clase en `customElements.define("mi-componente", Clase)`. El nombre debe llevar al menos un guion.',
  },
  {
    name: 'property',
    importModule: 'lit/decorators.js',
    category: 'state',
    snippet: '@property({ type: ${1|String,Boolean,Number,Array,Object|} })\n${2:label} = ${3:""};',
    preview: '@property({ type: String })\nlabel = "";',
    summary: 'Parámetro reactivo público (atributo/propiedad)',
    docs: 'Define un **parámetro público** que recibe el componente y dispara re-render cuando cambia.\n\n- `type: String` → atributo `label="..."`\n- `type: Boolean` → `?disabled=${true}`\n- `type: Number | Array | Object` → `.items=${...}`\n- `attribute: false` → solo propiedad JS (`.prop=${...}`).',
  },
  {
    name: 'state',
    importModule: 'lit/decorators.js',
    category: 'state',
    snippet: '@state()\nprivate ${1:loading} = ${2:false};',
    preview: '@state()\nprivate loading = false;',
    summary: 'Estado interno reactivo (no expuesto como atributo)',
    docs: 'Define un **estado privado interno** del componente. Cuando cambia dispara un nuevo `render()`, pero no se expone como atributo HTML público.',
  },
  {
    name: 'query',
    importModule: 'lit/decorators.js',
    category: 'query',
    snippet: '@query("${1:.selector}")\nprivate ${2:el}!: ${3:HTMLElement};',
    preview: '@query(".selector")\nprivate el!: HTMLElement;',
    summary: 'Consulta un nodo del Shadow DOM (`querySelector`)',
    docs: 'Convierte la propiedad en un getter que ejecuta `this.renderRoot.querySelector(selector)` dentro del Shadow DOM del componente.',
  },
  {
    name: 'queryAll',
    importModule: 'lit/decorators.js',
    category: 'query',
    snippet: '@queryAll("${1:.item}")\nprivate ${2:items}!: NodeListOf<${3:HTMLElement}>;',
    preview: '@queryAll(".item")\nprivate items!: NodeListOf<HTMLElement>;',
    summary: 'Consulta todos los nodos coincidentes (`querySelectorAll`)',
    docs: 'Convierte la propiedad en un getter que ejecuta `this.renderRoot.querySelectorAll(selector)`.',
  },
  {
    name: 'queryAsync',
    importModule: 'lit/decorators.js',
    category: 'query',
    snippet: '@queryAsync("${1:.selector}")\nprivate ${2:elAsync}!: Promise<${3:HTMLElement} | null>;',
    preview: '@queryAsync(".selector")\nprivate elAsync!: Promise<HTMLElement | null>;',
    summary: 'Consulta un nodo esperando `updateComplete`',
    docs: 'Devuelve una `Promise` que espera a `this.updateComplete` antes de buscar el elemento en el Shadow DOM (útil para contenido condicional).',
  },
  {
    name: 'queryAssignedElements',
    importModule: 'lit/decorators.js',
    category: 'query',
    snippet: '@queryAssignedElements({ slot: "${1:}" })\nprivate ${2:slottedElements}!: Array<${3:HTMLElement}>;',
    preview: '@queryAssignedElements({ slot: "" })\nprivate slottedElements!: Array<HTMLElement>;',
    summary: 'Obtiene elementos asignados a un `<slot>`',
    docs: 'Devuelve los elementos hijos proyectados en el `<slot>` indicado (deja `slot` vacío para el slot por defecto).',
  },
  {
    name: 'queryAssignedNodes',
    importModule: 'lit/decorators.js',
    category: 'query',
    snippet: '@queryAssignedNodes({ slot: "${1:}", flatten: ${2:true} })\nprivate ${3:slottedNodes}!: Array<Node>;',
    preview: '@queryAssignedNodes({ slot: "", flatten: true })\nprivate slottedNodes!: Array<Node>;',
    summary: 'Obtiene todos los nodos (incl. texto) de un `<slot>`',
    docs: 'Devuelve todos los `Node` (elementos y nodos de texto) proyectados en el `<slot>`.',
  },
  {
    name: 'eventOptions',
    importModule: 'lit/decorators.js',
    category: 'event',
    snippet: '@eventOptions({ ${1|passive: true,capture: true,once: true|} })\nprivate ${2:onScroll}(e: Event): void {\n\t$0\n}',
    preview: '@eventOptions({ passive: true })\nprivate onScroll(e: Event): void {}',
    summary: 'Configura opciones (`passive`, `capture`, `once`) de un handler',
    docs: 'Aplica opciones nativas de `addEventListener` (`passive`, `capture`, `once`) al método usado en `@evento=${this.handler}`.',
  },
];

export const LIT_LIFECYCLE_METHODS: readonly LitLifecycleEntry[] = [
  {
    name: 'connectedCallback',
    phaseOrder: '01',
    phaseLabel: 'Inicio · al montarse en el DOM',
    snippet: 'override connectedCallback(): void {\n\tsuper.connectedCallback();\n\t$0\n}',
    preview: 'override connectedCallback(): void {\n\tsuper.connectedCallback();\n}',
    summary: '1. Al conectar el componente al DOM',
    docs: '**Cuándo corre:** justo cuando el elemento entra al DOM (antes del primer render).\n\n**Usos típicos:** suscribirse a eventos globales (`window`/`document`), timers, WebSockets o cargas iniciales.\n\n**Recuerda:** llamar siempre a `super.connectedCallback()` y limpiar en `disconnectedCallback()`.',
  },
  {
    name: 'shouldUpdate',
    phaseOrder: '02',
    phaseLabel: 'Antes de actualizar · filtro',
    snippet: 'protected override shouldUpdate(changedProperties: Map<PropertyKey, unknown>): boolean {\n\treturn ${1:true};\n}',
    preview: 'protected override shouldUpdate(changedProperties: Map<PropertyKey, unknown>): boolean',
    summary: '2. Decide si debe re-renderizar o no',
    docs: '**Cuándo corre:** antes de `willUpdate` y `render` en cada ciclo de actualización.\n\nSi devuelve `false`, se omite el render actual.',
  },
  {
    name: 'willUpdate',
    phaseOrder: '03',
    phaseLabel: 'Antes de renderizar · estado derivado',
    snippet: 'protected override willUpdate(changedProperties: Map<PropertyKey, unknown>): void {\n\tsuper.willUpdate(changedProperties);\n\tif (changedProperties.has("${1:label}")) {\n\t\t$0\n\t}\n}',
    preview: 'protected override willUpdate(changedProperties: Map<PropertyKey, unknown>): void',
    summary: '3. Justo antes de render() (cálculo de estado derivado)',
    docs: '**Cuándo corre:** antes de `render()` tanto en el primer render como en cada actualización.\n\n**Ideal para:** calcular valores derivados a partir de `@property` sin provocar un segundo render innecesario.',
  },
  {
    name: 'render',
    phaseOrder: '04',
    phaseLabel: 'Render · plantilla HTML',
    snippet: 'override render(): lit.TemplateResult {\n\treturn lit.html`$0`;\n}',
    preview: 'override render(): lit.TemplateResult',
    summary: '4. Devuelve la plantilla Lit del componente',
    docs: '**Cuándo corre:** en cada actualización reactiva.\n\nDebe mantenerse puro (sin mutar estado ni disparar side-effects dentro de `render()`).',
  },
  {
    name: 'firstUpdated',
    phaseOrder: '05',
    phaseLabel: 'Inicio · tras el primer render',
    snippet: 'protected override firstUpdated(changedProperties: Map<PropertyKey, unknown>): void {\n\tsuper.firstUpdated(changedProperties);\n\t$0\n}',
    preview: 'protected override firstUpdated(changedProperties: Map<PropertyKey, unknown>): void',
    summary: '5. Una sola vez, justo después del primer render',
    docs: '**Cuándo corre:** una única vez cuando el Shadow DOM ya existe por primera vez.\n\n**Ideal para:** enfocar un input, medir tamaños del DOM, inicializar gráficos/librerías que requieren un nodo ya renderizado.',
  },
  {
    name: 'updated',
    phaseOrder: '06',
    phaseLabel: 'Después de cada actualización',
    snippet: 'protected override updated(changedProperties: Map<PropertyKey, unknown>): void {\n\tsuper.updated(changedProperties);\n\tif (changedProperties.has("${1:label}")) {\n\t\t$0\n\t}\n}',
    preview: 'protected override updated(changedProperties: Map<PropertyKey, unknown>): void',
    summary: '6. Después de cada render completado',
    docs: '**Cuándo corre:** tras cada actualización del DOM (incluido el primer render, justo después de `firstUpdated`).\n\n`changedProperties` contiene las propiedades modificadas con su **valor anterior**.',
  },
  {
    name: 'disconnectedCallback',
    phaseOrder: '07',
    phaseLabel: 'Final · al desmontarse del DOM',
    snippet: 'override disconnectedCallback(): void {\n\tsuper.disconnectedCallback();\n\t$0\n}',
    preview: 'override disconnectedCallback(): void {\n\tsuper.disconnectedCallback();\n}',
    summary: '7. Al quitar el componente del DOM (limpieza)',
    docs: '**Cuándo corre:** cuando el elemento se elimina del DOM.\n\n**Ideal para:** cancelar `setInterval`/`setTimeout`, `AbortController`, `ResizeObserver`, listeners de `window` o suscripciones.',
  },
  {
    name: 'createRenderRoot',
    phaseOrder: '08',
    phaseLabel: 'Avanzado · Shadow DOM / Light DOM',
    snippet: 'protected override createRenderRoot(): HTMLElement | DocumentFragment {\n\treturn ${1:super.createRenderRoot()};\n}',
    preview: 'protected override createRenderRoot(): HTMLElement | DocumentFragment',
    summary: 'Personaliza el root de renderizado (Shadow vs Light DOM)',
    docs: 'Por defecto crea un Shadow Root abierto. Devuelve `this` solo si necesitas renderizar en Light DOM (sin encapsulación de estilos).',
  },
  {
    name: 'scheduleUpdate',
    phaseOrder: '09',
    phaseLabel: 'Avanzado · planificación del ciclo',
    snippet: 'protected override async scheduleUpdate(): Promise<void> {\n\tawait new Promise((resolve) => setTimeout(resolve));\n\tsuper.scheduleUpdate();\n}',
    preview: 'protected override async scheduleUpdate(): Promise<void>',
    summary: 'Retrasa o controla cuándo se ejecuta la actualización',
    docs: 'Permite aplazar la actualización (por ejemplo, esperando al siguiente frame o microtask) antes de llamar `super.scheduleUpdate()`.',
  },
  {
    name: 'performUpdate',
    phaseOrder: '10',
    phaseLabel: 'Avanzado · ejecución de actualización',
    snippet: 'protected override performUpdate(): void {\n\t$0\n\tsuper.performUpdate();\n}',
    preview: 'protected override performUpdate(): void',
    summary: 'Envuelve el ciclo completo de actualización',
    docs: 'Control de bajo nivel que ejecuta `shouldUpdate` → `willUpdate` → `update` → `render` → `firstUpdated` → `updated`.',
  },
];

export const LIT_DIRECTIVES: readonly LitDirectiveEntry[] = [
  {
    name: 'unsafeHTML',
    importName: 'unsafeHTML',
    importModule: 'lit/directives/unsafe-html.js',
    isUnsafe: true,
    snippet: 'unsafeHTML(${1:rawHtml})',
    preview: 'unsafeHTML(rawHtml)',
    summary: 'Renderiza string como HTML real (unsafe*)',
    docs: 'Interpreta un string como HTML en lugar de texto escapado.\n\n> **Seguridad:** sanitiza el contenido (ej. DOMPurify) si proviene de usuarios o APIs no confiables.',
  },
  {
    name: 'unsafeSVG',
    importName: 'unsafeSVG',
    importModule: 'lit/directives/unsafe-svg.js',
    isUnsafe: true,
    snippet: 'unsafeSVG(${1:rawSvg})',
    preview: 'unsafeSVG(rawSvg)',
    summary: 'Renderiza string como SVG real (unsafe*)',
    docs: 'Interpreta un string como contenido SVG dentro de `<svg>`.\n\n> **Seguridad:** sanitiza si el SVG proviene de fuentes externas no confiables.',
  },
  {
    name: 'unsafeMathML',
    importName: 'unsafeMathML',
    importModule: 'lit/directives/unsafe-mathml.js',
    isUnsafe: true,
    snippet: 'unsafeMathML(${1:rawMathml})',
    preview: 'unsafeMathML(rawMathml)',
    summary: 'Renderiza string como MathML (unsafe*)',
    docs: 'Interpreta un string como contenido MathML dentro de `<math>`.\n\n> **Seguridad:** úsalo solo con contenido confiable o sanitizado.',
  },
  {
    name: 'unsafeStatic',
    importName: 'unsafeStatic',
    importModule: 'lit/static-html.js',
    isUnsafe: true,
    snippet: 'unsafeStatic(${1:tagName})',
    preview: 'unsafeStatic(tagName)',
    summary: 'Inserta nombres de tag/atributo dinámicos con `lit/static-html.js`',
    docs: 'Permite interpolar nombres de etiquetas o atributos estáticos junto con `html` de `lit/static-html.js` (`staticHtml`).\n\n> **Seguridad:** nunca pases entrada libre de usuario sin lista blanca.',
  },
  {
    name: 'staticHtml',
    importName: 'html as staticHtml',
    importModule: 'lit/static-html.js',
    isUnsafe: true,
    snippet: 'staticHtml`<${unsafeStatic(${1:tagName})}>$0</${unsafeStatic(${1:tagName})}>`',
    preview: 'staticHtml`<${unsafeStatic(tagName)}></${unsafeStatic(tagName)}>`',
    summary: 'Template `html` de `lit/static-html.js` para tags dinámicos',
    docs: 'Versión estática de `html` que soporta `unsafeStatic(...)` y `literal` para construir nombres de etiqueta dinámicos.',
  },
  {
    name: 'unsafeCSS',
    importName: 'unsafeCSS',
    importModule: 'lit',
    isUnsafe: true,
    snippet: 'unsafeCSS(${1:style})',
    preview: 'unsafeCSS(style)',
    summary: 'Convierte un string CSS (ej. `.css?inline`) a `CSSResult`',
    docs: 'Envuelve CSS importado como string (`import style from "./comp.css?inline"`) para asignarlo a `static override styles = unsafeCSS(style);`.',
  },
  {
    name: 'when',
    importName: 'when',
    importModule: 'lit/directives/when.js',
    snippet: 'when(${1:condition}, () => lit.html`${2}`, () => lit.html`${3}`)',
    preview: 'when(condition, () => lit.html`...`, () => lit.html`...`)',
    summary: 'Renderizado condicional limpio',
    docs: 'Alternativa legible a ternarios anidados dentro de `lit.html\`...\``.',
  },
  {
    name: 'map',
    importName: 'map',
    importModule: 'lit/directives/map.js',
    snippet: 'map(${1:items}, (${2:item}) => lit.html`${3}`)',
    preview: 'map(items, (item) => lit.html`...`)',
    summary: 'Itera cualquier iterable (Array, Set, Map) en template',
    docs: 'Renderiza cada elemento de un iterable de forma segura incluso si es `undefined`.',
  },
  {
    name: 'repeat',
    importName: 'repeat',
    importModule: 'lit/directives/repeat.js',
    snippet: 'repeat(${1:items}, (${2:item}) => ${2:item}.${3:id}, (${2:item}) => lit.html`${4}`)',
    preview: 'repeat(items, (item) => item.id, (item) => lit.html`...`)',
    summary: 'Itera listas con clave única reutilizando nodos DOM',
    docs: 'Reutiliza nodos DOM existentes al reordenar, filtrar o insertar elementos en listas dinámicas.',
  },
  {
    name: 'classMap',
    importName: 'classMap',
    importModule: 'lit/directives/class-map.js',
    snippet: 'classMap({ ${1:active}: ${2:this.active} })',
    preview: 'classMap({ active: this.active })',
    summary: 'Aplica clases CSS dinámicas desde un objeto booleano',
    docs: 'Úsalo en el atributo `class=${classMap({ active: this.isActive })}`.',
  },
  {
    name: 'styleMap',
    importName: 'styleMap',
    importModule: 'lit/directives/style-map.js',
    snippet: 'styleMap({ ${1:color}: ${2:this.color} })',
    preview: 'styleMap({ color: this.color })',
    summary: 'Aplica estilos inline dinámicos desde un objeto',
    docs: 'Úsalo en el atributo `style=${styleMap({ color: this.color })}`.',
  },
  {
    name: 'live',
    importName: 'live',
    importModule: 'lit/directives/live.js',
    snippet: 'live(${1:this.value})',
    preview: 'live(this.value)',
    summary: 'Sincroniza el valor real del DOM (ideal para `.value=${live(...)}`)',
    docs: 'Compara contra el valor actual del DOM en vez del último valor renderizado (evita desincronización en `<input>` controlados).',
  },
  {
    name: 'ref',
    importName: 'ref',
    importModule: 'lit/directives/ref.js',
    snippet: 'ref(${1:this.elRef})',
    preview: 'ref(this.elRef)',
    summary: 'Obtiene referencia directa al elemento DOM renderizado',
    docs: 'Se combina con `createRef<HTMLInputElement>()` para acceder directamente al nodo DOM.',
  },
  {
    name: 'guard',
    importName: 'guard',
    importModule: 'lit/directives/guard.js',
    snippet: 'guard([${1:this.dep}], () => lit.html`${2}`)',
    preview: 'guard([this.dep], () => lit.html`...`)',
    summary: 'Evita re-evaluar una sub-plantilla si sus dependencias no cambian',
    docs: 'Optimización de rendimiento para secciones costosas que solo dependen de valores puntuales.',
  },
  {
    name: 'cache',
    importName: 'cache',
    importModule: 'lit/directives/cache.js',
    snippet: 'cache(${1:this.showA} ? lit.html`${2}` : lit.html`${3}`)',
    preview: 'cache(cond ? lit.html`...` : lit.html`...`)',
    summary: 'Cachea nodos DOM al alternar entre vistas/tabs',
    docs: 'Conserva el DOM en memoria al cambiar entre dos sub-plantillas en lugar de recrearlo desde cero.',
  },
  {
    name: 'nothing',
    importName: 'nothing',
    importModule: 'lit',
    snippet: 'nothing',
    preview: 'nothing',
    summary: 'Sentinel oficial de Lit para no renderizar nada',
    docs: 'Más eficiente y limpio que devolver `""` o `null` en expresiones condicionales de `lit.html`.',
  },
];

export const LIT_DECORATOR_NAMES = LIT_DECORATORS.map((d) => d.name);
export const LIT_LIFECYCLE_NAMES = LIT_LIFECYCLE_METHODS.map((m) => m.name);
export const LIT_DIRECTIVE_NAMES = LIT_DIRECTIVES.map((d) => d.name);

function escapeRegExp(s: string): string {
  return s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function detectPreferredQuote(documentText: string): '"' | "'" {
  const doubles = (documentText.match(/from\s+"[^"]+"/g) ?? []).length;
  const singles = (documentText.match(/from\s+'[^']+'/g) ?? []).length;
  return singles > doubles ? "'" : '"';
}

/**
 * Computes a clean edit that merges `symbolName` into an existing named import from `moduleName`,
 * or inserts a new `import { symbolName } from "moduleName";` line after the last import.
 * Returns `null` if already imported.
 */
export function computeNamedImportEdit(
  documentText: string,
  moduleName: string,
  symbolName: string
): PlannedNamedImportEdit | null {
  const lines = documentText.split(/\r?\n/);
  const quote = detectPreferredQuote(documentText);
  const escapedMod = escapeRegExp(moduleName);
  const namedRegex = new RegExp(
    `^(\\s*import\\s+(?!type\\b)\\{)([^}]+)(\\}\\s+from\\s+["']${escapedMod}["'];?)`
  );
  // Check namespace import like `import * as lit from "lit";` for `lit` module
  const starLitRegex = new RegExp(`^\\s*import\\s+\\*\\s+as\\s+(\\w+)\\s+from\\s+["']${escapedMod}["']`);

  const baseSymbol = symbolName.split(/\s+as\s+/)[0].trim();
  const aliasSymbol = symbolName.includes(' as ')
    ? symbolName.split(/\s+as\s+/)[1].trim()
    : baseSymbol;

  let lastImportLine = -1;
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    if (/^\s*import\b/.test(line)) {
      lastImportLine = i;
    }

    const namedMatch = namedRegex.exec(line);
    if (namedMatch) {
      const existing = namedMatch[2]
        .split(',')
        .map((s) => s.trim())
        .filter(Boolean);
      if (
        existing.some(
          (s) =>
            s === symbolName ||
            s === baseSymbol ||
            s.endsWith(` as ${aliasSymbol}`)
        )
      ) {
        return null;
      }
      const merged = [...existing, symbolName].join(', ');
      return {
        insertLine: i,
        replaceLine: i,
        replaceEndCol: line.length,
        text: `${namedMatch[1]} ${merged} ${namedMatch[3]}`,
      };
    }

    // If symbol is already accessible via `import { ... }` on another line? Keep scanning.
    if (starLitRegex.test(line) && moduleName === 'lit' && symbolName === 'unsafeCSS') {
      // Even with `import * as lit from "lit"`, user may still want named `unsafeCSS`, so only skip if already imported named.
    }
  }

  return {
    insertLine: lastImportLine >= 0 ? lastImportLine + 1 : 0,
    text: `import { ${symbolName} } from ${quote}${moduleName}${quote};\n`,
  };
}

/**
 * Checks whether the current cursor offset is inside a class body that extends `LitElement` or `ReactiveElement`.
 */
export function isCursorInLitClassBody(documentText: string, cursorOffset: number): {
  inLitClass: boolean;
  inMethodBody: boolean;
  isLitFile: boolean;
} {
  const isLitFile =
    /\bextends\s+(?:[A-Za-z_$][\w$]*\.)?(?:LitElement|ReactiveElement)\b/.test(documentText) ||
    /from\s+["']lit(?:\/|["'])/.test(documentText);

  if (!isLitFile) {
    return { inLitClass: false, inMethodBody: false, isLitFile: false };
  }

  const limit = Math.min(cursorOffset, documentText.length);
  const stack: Array<'class' | 'method' | 'block'> = [];
  let inStr: '"' | "'" | '`' | null = null;
  let inLineComment = false;
  let inBlockComment = false;
  let esc = false;

  for (let i = 0; i < limit; i++) {
    const ch = documentText[i];
    const next = documentText[i + 1];

    if (inLineComment) {
      if (ch === '\n') inLineComment = false;
      continue;
    }
    if (inBlockComment) {
      if (ch === '*' && next === '/') {
        inBlockComment = false;
        i++;
      }
      continue;
    }
    if (inStr) {
      if (esc) esc = false;
      else if (ch === '\\') esc = true;
      else if (ch === inStr) inStr = null;
      continue;
    }

    if (ch === '/' && next === '/') {
      inLineComment = true;
      i++;
      continue;
    }
    if (ch === '/' && next === '*') {
      inBlockComment = true;
      i++;
      continue;
    }
    if (ch === '"' || ch === "'" || ch === '`') {
      inStr = ch;
      continue;
    }

    if (ch === '{') {
      const before = documentText.slice(Math.max(0, i - 180), i);
      const lastDelim = Math.max(before.lastIndexOf(';'), before.lastIndexOf('{'), before.lastIndexOf('}'));
      const header = (lastDelim >= 0 ? before.slice(lastDelim + 1) : before).trim();
      if (/\bclass\b/.test(header) && !/=>\s*$/.test(header)) {
        stack.push('class');
      } else if (
        /=>\s*$/.test(header) ||
        /\bfunction\b/.test(header) ||
        (/\)\s*(?::\s*[^=]+)?$/.test(header) &&
          !/\b(?:if|for|while|switch|catch)\b/.test(header))
      ) {
        stack.push('method');
      } else {
        stack.push('block');
      }
    } else if (ch === '}') {
      stack.pop();
    }
  }

  const enclosingClass = stack.includes('class');
  const inMethodBody = stack.includes('method');
  return {
    inLitClass: enclosingClass && !inMethodBody,
    inMethodBody,
    isLitFile,
  };
}
