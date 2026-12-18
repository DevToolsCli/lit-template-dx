# Plan de Funcionalidades — `lit-template-dx`

Catálogo resumido de funcionalidades planificadas para revisión y priorización antes de implementar.

## Bloque A — Sintaxis y Colores
1. **Gramática TextMate nativa para Lit (`lit.html`, `html`, `lit.svg`, `svg`, `css`):** resaltado completo incluso con namespace (`lit.html\`...\``).
2. **Colores diferenciados de bindings Lit:** colores propios para `?booleano`, `.propiedad`, `@evento`, custom elements (`<mi-tag>`) y expresiones `${...}`.
3. **Resaltado de tag pareja (`DocumentHighlightProvider`):** al colocar el cursor en `<div>` o `</div>`, resalta automáticamente su pareja.

## Bloque B — Escritura HTML5 + Lit en Templates Inline
4. **Autocompletado HTML5 completo (`vscode-html-languageservice`):** todos los tags HTML5, atributos, valores válidos (`type="submit"`, `aria-*`, `role`, etc.) y hover con docs MDN.
5. **Eventos DOM en formato Lit:** escribir `@` dentro de cualquier tag HTML sugiere `@click=${}`, `@input=${}`, `@change=${}`, `@submit=${}`, etc.
6. **Expansión Emmet ligera dentro de `lit.html\`...\``:** `div.card>h2+p`, `button.primary`, `ul>li*3`.
7. **Auto Close Tag:** al escribir `>` en `<div|>` o `<mi-comp|>`, inserta `</...>` (respetando void elements como `<img>`, `<input>`, `<br>` y self-closing `/>`); al escribir `</` cierra el último tag abierto.
8. **Auto Rename Tag nativo (`LinkedEditingRangeProvider`):** editar el nombre del tag de apertura o cierre actualiza su par en tiempo real sin romper `Ctrl+Z`.

## Bloque C — Auto-indentado y Formateo (Compatible con Biome)
9. **Auto-indentado al pulsar `Enter` entre tags:** `<div>|</div>` + `Enter` abre 3 líneas respetando tabs o espacios del archivo.
10. **Formateador de bloques `lit.html\`...\``:** comando y formateo de selección/documento para alinear e indentar el HTML interno preservando `${...}` sin entrar en conflicto con Biome.
11. **Plegado de bloques (`FoldingRangeProvider`):** colapsar etiquetas multilínea dentro de `lit.html\`...\``.

## Bloque D — CSS, Rutas y Navegación Inteligente
12. **Autocompletado bidireccional `.ts` ↔ `.css?inline`:**
    - En `.ts` (`lit.html`): sugiere clases (`class="..."`) y variables (`var(--...)`) definidas en el `.css?inline` importado.
    - En `.css`: detecta el componente `.ts` ligado (`import style from "./comp.css?inline"`) y sugiere sus `.clases` (incluyendo `classMap`), `#ids` y `::part(...)` — destacando primero los que aún no están estilizados — más `Ctrl+Click` bidireccional entre `.css` y `.ts`.
13. **Color Picker visual (`DocumentColorProvider`):** cuadraditos de color y selector visual dentro de `style="..."` y bloques `css\`...\``.
14. **Path inteligente (`src`, `href` e imports relativos):** autocompletado de archivos y carpetas reales del proyecto (incluyendo sugerencia `?inline` para `.css`).
15. **`Ctrl+Click` / Go to Definition en tags y clases CSS:** saltar desde `<mi-comp>` (importado relativamente) al `.ts` y desde `class="host-container"` a la regla en el `.css` hermano.

## Bloque E — Diagnósticos, Directivas (`unsafe*`), Decoradores y Ciclo de Vida Lit
16. **Diagnósticos ligeros en templates:** aviso de tags mal cerrados / sin cerrar dentro de `lit.html\`...\`` y QuickFix de import faltante cuando un custom element se usa sin importar.
17. **Snippets y autocompletado de directivas Lit + paquete `unsafe*`:** `when`, `map`, `repeat`, `classMap`, `styleMap`, `nothing`, `live`, `ref`, `guard`, `cache`, **`unsafeHTML`**, **`unsafeSVG`**, **`unsafeMathML`**, **`unsafeStatic` / `staticHtml`** y **`unsafeCSS`** — con auto-import automático (`lit/directives/unsafe-*.js`, `lit/static-html.js`) y resaltado HTML/SVG dentro de `unsafeHTML(\`...\`)` / `unsafeSVG(\`...\`)`.
18. **Métodos del ciclo de vida de Lit (ordenados y explicados):** autocompletado dentro de clases `LitElement` / `ReactiveElement` con firma `override`, tipos y `super.*()` incluidos:
    - *Inicio / montaje:* `connectedCallback`, `firstUpdated`
    - *Antes de renderizar / actualizar:* `shouldUpdate`, `willUpdate`, `scheduleUpdate`, `performUpdate`
    - *Render:* `render`, `createRenderRoot`
    - *Después de actualizar:* `updated`
    - *Final / desmontaje:* `disconnectedCallback`
19. **Autocompletado de todos los decoradores de Lit (`lit/decorators.js`):** `@customElement`, `@property` (con opciones `type`, `attribute`, `reflect`, `state`), `@state`, `@query`, `@queryAll`, `@queryAsync`, `@queryAssignedElements`, `@queryAssignedNodes`, `@eventOptions` — fusionando el import nombrado en `import { ... } from "lit/decorators.js";` sin duplicar.

## Bloque F — Asistente Tolerante a Dislexia, Resaltador TODO y Componentes Locales
20. **Autocorrector suave y búsqueda tolerante (Damerau-Levenshtein):**
    - **Autocompletado tolerante a letras invertidas:** escribir `btuton`, `seciton`, `clikc`, `@proeprty`, `@qeury`, `firtsUpdated`, `unsfaeHTML` sigue sugiriendo la opción correcta arriba.
    - **Diagnóstico suave + QuickFix en 1 clic (`¿Quisiste decir ...?`):** detecta transposiciones en tags HTML sin guion (`<dvi>` → `<div>`, renombrando apertura y cierre juntos), atributos HTML (`calss` → `class`, `tpye` → `type`), eventos (`@clikc` → `@click`), decoradores Lit (`@proeprty` → `@property`, `@qeury` → `@query`) y métodos de ciclo de vida (`willUpdtae` → `willUpdate`), sin falsos positivos en custom elements con guion.
21. **Resaltador de `TODO` (estilo TODO Highlight):** decoraciones visuales en comentarios `//`, `/* */` y `<!-- -->` (también dentro de `lit.html\`...\``) con colores diferenciados y marcas en el scrollbar para `TODO:`, `FIXME:`, `BUG:`, `NOTE:`, `HACK:` y `PERF:`.
22. **Autocompletado de componentes Lit locales + guía de parámetros (modo `auto` sin conflictos):** escanea componentes del mismo proyecto/paquete con disparo natural o `<`, auto-import relativo (`import "./..."`), autocompletado de `@property`/`CustomEvent` (`attr`, `?bool`, `.prop`, `@event`) y Hover. En modo `auto` (default) detecta `vscode.extensions.getExtension("devtoolscli.lit-nx-devlayer")` y se desactiva automáticamente cuando `lit-nx-devlayer` está presente para cero duplicados ni conflictos.
