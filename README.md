<p align="center">
  <img src="./media/icon.png" alt="Lit Template DX" width="96" height="96" />
</p>

<h1 align="center">Lit Template DX</h1>

<p align="center">
  Experiencia de edición de primera clase en VS Code para templates inline de <strong>Lit</strong> (<code>lit.html</code>, <code>html</code>, <code>lit.svg</code>, <code>css</code> y <code>unsafe*</code>), con soporte bidireccional <code>.ts</code> ↔ <code>.css?inline</code>, Auto Close/Rename Tag, Emmet, decoradores, ciclo de vida, resaltador <code>TODO</code> y asistente tolerante a dislexia.
</p>

<p align="center">
  <a href="https://devtoolscli.github.io/lit-template-dx/"><strong>Sitio Web &amp; Documentación</strong></a> ·
  <a href="https://devtoolscli.github.io/lit-template-dx/lit-template-dx.vsix"><strong>Descargar .vsix</strong></a> ·
  <a href="https://github.com/DevToolsCli/lit-template-dx/releases"><strong>Releases</strong></a> ·
  <a href="https://devtoolscli.github.io/.github/"><strong>Catálogo DevToolsCli</strong></a>
</p>

---

## Instalación rápida

### Linux / macOS (detecta editor y pregunta en qué perfil instalar)
```bash
curl -fsSL https://devtoolscli.github.io/lit-template-dx/install.sh | bash
```

### Windows (PowerShell, sin `| iex`)
```powershell
curl.exe -fsSL https://devtoolscli.github.io/lit-template-dx/install.ps1 -o "$env:TEMP\install.ps1"; powershell -NoProfile -ExecutionPolicy Bypass -File "$env:TEMP\install.ps1"
```

### Windows (CMD)
```cmd
curl.exe -fsSL https://devtoolscli.github.io/lit-template-dx/install.ps1 -o "%TEMP%\install.ps1" && powershell -NoProfile -ExecutionPolicy Bypass -File "%TEMP%\install.ps1"
```

*(Detectan automáticamente `code`, `code-insiders`, `cursor`, `windsurf`, `agy` o `codium` y tus perfiles de VS Code para elegir **Default**, un perfil concreto, **Todos** o escribir uno manualmente. También soportan `--profile` / `-Profile`, `--all-profiles` / `-AllProfiles`, `--default-profile` / `-DefaultProfile`, `--editor` / `-Editor` y `--uninstall` / `-Uninstall`.)*

También puedes descargar [lit-template-dx.vsix](https://devtoolscli.github.io/lit-template-dx/lit-template-dx.vsix) e instalarlo en VS Code desde **Extensiones → `...` → Instalar desde VSIX...**.

> **Convivencia limpia con `lit-nx-devlayer`:** en modo `auto` (por defecto), `lit-template-dx` detecta automáticamente si `devtoolscli.lit-nx-devlayer` está instalada y le cede el autocompletado de componentes del workspace para evitar duplicados o conflictos. En cualquier proyecto Lit sin Nx funciona de forma 100% autónoma.

---

## Funcionalidades principales

### 1. Sintaxis y colores nativos para Lit
- Resaltado TextMate nativo para `lit.html\`...\``, `html\`...\``, `staticHtml\`...\``, `unsafeHTML(\`...\`)`, `lit.svg\`...\``, `unsafeSVG(\`...\`)`, `css\`...\`` y `unsafeCSS(\`...\`)`.
- Colores diferenciados para **tags HTML5**, **Custom Elements** (`<mi-componente>`), **atributos HTML**, **eventos (`@click`)**, **booleanos (`?disabled`)**, **propiedades JS (`.items`)** y expresiones `${...}`.
- Resaltado automático de etiqueta pareja (`<div>` ↔ `</div>`) y plegado (folding) de bloques multilínea.

### 2. Escritura HTML5 + Emmet + Auto Close & Auto Rename Tag
- **Tags HTML5 sin `<` y con `<`:** escribe `h1`, `div`, `button`, `section`, `input`, `img`, `a` (o `<h1`) dentro de `lit.html\`...\`` y deja el cursor directo dentro del bloque (`<h1>|</h1>`).
- **Atributos HTML5 + Hover MDN** impulsados por `vscode-html-languageservice`.
- **Eventos DOM en sintaxis Lit:** escribir `@` dentro de cualquier etiqueta HTML sugiere `@click=${this.onClick}`, `@input=${this.onInput}`, `@submit=${this.onSubmit}`, etc.
- **Emmet ligero en `lit.html\`...\``:** expande `div.card>h2.title{Hola}+p`, `ul>li.item-$*3`, `button.primary`, `.container`, etc.
- **Auto Close Tag:** cierra automáticamente al escribir `>` (respetando void elements como `<input>`, `<img>`, `<br>`) y completa el último tag abierto al escribir `</`.
- **Auto Rename Tag activo:** renombrar apertura o cierre sincroniza su par en tiempo real **sin necesidad de activar `editor.linkedEditing`** (soporta etiquetas anidadas del mismo nombre y borrado completo `<>...</>`).

### 3. Auto-indentado y formateo amigo de Biome
- **Auto-indentado con `Enter`:** pulsar `Enter` entre `<div>|</div>` abre 3 líneas respetando tabs o espacios del archivo.
- **Formateador de bloques `lit.html`:** comando **`Lit Template DX: Formatear bloques lit.html / html`** (y formateo de selección) que indenta el HTML interno preservando `${...}` sin entrar en conflicto con Biome.

### 4. CSS bidireccional `.ts` ↔ `.css?inline`, Color Picker y Paths
- **En `.ts` (`lit.html`):** lee `import style from "./mi-comp.css?inline"` y sugiere clases en `class="..."` y variables en `var(--...)`.
- **En `.css` ligado al componente:** detecta automáticamente el `.ts` que importa esa hoja de estilos y sugiere al escribir `.` o `#` todas las **clases** (`class="..."` y `classMap({...})`), **IDs** (`id="..."`) y **`::part(...)`** del componente, priorizando arriba las que todavía están **sin estilizar**.
- **`Ctrl+Click` / Go to Definition bidireccional:** salta de `class="card"` en `.ts` a `.card` en `.css`, y de `.card` / `#main` en `.css` a la línea exacta en `.ts` (además de saltar desde `<mi-comp>` al archivo `.ts` importado).
- **Color Picker visual** dentro de `style="..."`, `css\`...\``, `unsafeCSS(\`...\`)` y `styleMap({ ... })`.
- **Paths inteligentes** en `src="./..."`, `href="./..."` e `import ... from "./..."` (ofreciendo `?inline` para `.css`).

### 5. Decoradores, Ciclo de Vida y Directivas `unsafe*`
- **Todos los decoradores de `lit/decorators.js`:** `@customElement`, `@property`, `@state`, `@query`, `@queryAll`, `@queryAsync`, `@queryAssignedElements`, `@queryAssignedNodes` y `@eventOptions`, fusionando automáticamente el `import { ... } from "lit/decorators.js";`.
- **Ciclo de vida de Lit ordenado y explicado:** `connectedCallback`, `shouldUpdate`, `willUpdate`, `render`, `firstUpdated`, `updated`, `disconnectedCallback`, `createRenderRoot`, `scheduleUpdate` y `performUpdate` con firma `override` y `super.*()`.
- **Soporte completo `unsafe*` y directivas Lit:** `unsafeHTML`, `unsafeSVG`, `unsafeMathML`, `unsafeStatic`, `staticHtml`, `unsafeCSS`, `when`, `map`, `repeat`, `classMap`, `styleMap`, `live`, `ref`, `guard`, `cache` y `nothing` con auto-import y snippets (`lwhen`, `lmap`, `lrepeat`, `lunsafehtml`, `lunsafesvg`, etc.).

### 6. Asistente tolerante a dislexia, Resaltador `TODO` y Componentes locales
- **Autocorrector suave (Damerau-Levenshtein):** tolera transposiciones de letras en autocompletado y ofrece QuickFix en 1 clic (`¿Quisiste decir ...?`) para tags HTML (`<dvi>...</dvi>` → `<div>...</div>`, corrigiendo apertura y cierre juntos), atributos (`calss` → `class`), eventos (`@clikc` → `@click`), decoradores (`@proeprty` → `@property`, `@qeury` → `@query`) y ciclo de vida (`firtsUpdated` → `firstUpdated`), sin falsos positivos en custom elements con guion.
- **Resaltador `TODO`:** decoraciones con color y marcas en el scrollbar para `TODO`, `FIXME`, `BUG`, `NOTE`, `HACK` y `PERF` en comentarios TS y HTML (`<!-- TODO: ... -->`).
- **Componentes locales autónomos (`auto`):** en proyectos sin `lit-nx-devlayer`, autocompleta los componentes Lit del proyecto con auto-import relativo y guía de parámetros (`attr`, `?bool`, `.prop`, `@event`).

### 7. Vista previa aislada de componentes Lit (Vite + Lit temporal)
- **Detección automática en el Explorador:** marca los archivos que son componentes Lit con una insignia `◫` en el árbol de archivos y añade la sección **Lit Components** dentro del Explorador con un **ícono de ventanita (`$(open-preview)`)** por componente para abrir la vista previa en 1 clic (también disponible vía clic derecho o barra del editor).
- **Entorno temporal reutilizable con copia base:** crea una sola vez un proyecto Vite + Lit en la carpeta temporal del sistema operativo (instalado con `npm` desde la plantilla interna de la extensión) y guarda una copia base limpia (`.base-template/`). Al cambiar de componente, restaura la copia base manteniendo `node_modules`, reemplaza el enlace simbólico `src` de forma inteligente (enlaza la carpeta `src` si existe, o la carpeta raíz del archivo) y edita `index.html` con la importación y etiqueta del componente.
- **Panel interactivo dentro de VS Code:**
  - **Dimensiones de visualización:** presets `Full`, `Desktop`, `Tablet`, `Mobile`, ancho/alto personalizable en `px`, rotación y selector de fondo (Claro, Oscuro, Cuadrícula).
  - **Auto-detección de parámetros:** panel lateral en vivo con inputs de **texto plano** (strings, números, booleanos y `<slot>`) e **inputs de texto enriquecido con formato JSON** (resaltado de sintaxis, validación en tiempo real y formateador para objetos/arrays).
  - **Terminal integrada:** muestra la salida en vivo de `npm` / `vite`, `console.*`, errores de runtime, `CustomEvent`s emitidos por el componente y un prompt interactivo con `$el`.

---

## Configuración (`settings.json`)

| Opción | Por defecto | Descripción |
| --- | --- | --- |
| `litTemplateDx.autoCloseTag` | `true` | Cierra tags al escribir `>` y `</` dentro de `lit.html`. |
| `litTemplateDx.autoRenameTag` | `true` | Sincroniza apertura y cierre al renombrar un tag. |
| `litTemplateDx.autoIndentOnEnter` | `true` | Indenta en 3 líneas al pulsar `Enter` entre `<div>\|</div>`. |
| `litTemplateDx.html5Autocomplete` | `true` | Tags HTML5, atributos, valores, Hover MDN y eventos `@click=${}`. |
| `litTemplateDx.emmet` | `true` | Expansión rápida Emmet dentro de `lit.html`. |
| `litTemplateDx.siblingCssCompletion` | `true` | Autocompletado bidireccional `.ts` ↔ `.css?inline`. |
| `litTemplateDx.smartPaths` | `true` | Rutas relativas en `src`, `href` e imports (`?inline` en `.css`). |
| `litTemplateDx.colorDecorators` | `true` | Color Picker en `style="..."`, `css\`...\`` y `styleMap`. |
| `litTemplateDx.litClassHelpers` | `true` | Decoradores, ciclo de vida y directivas `unsafe*` con auto-import. |
| `litTemplateDx.typoAssist` | `true` | Asistente tolerante a transposiciones de letras (dislexia leve). |
| `litTemplateDx.todoHighlight` | `true` | Resaltador visual de `TODO`, `FIXME`, `BUG`, `NOTE`, `HACK`, `PERF`. |
| `litTemplateDx.localComponentAutocomplete` | `"auto"` | `"auto"` (cede ante `lit-nx-devlayer`), `"always"` o `"off"`. |
| `litTemplateDx.preview.defaultViewport` | `"full"` | Dimensión inicial del panel de vista previa (`"full"`, `"desktop"`, `"tablet"`, `"mobile"`). |
| `litTemplateDx.preview.showTerminalOnStart` | `false` | Muestra la terminal integrada al abrir el panel de vista previa. |
| `litTemplateDx.preview.showParamsOnStart` | `false` | Muestra el panel lateral de parámetros al abrir el panel de vista previa. |
| `litTemplateDx.preview.tempDir` | `""` | Ruta opcional para la carpeta temporal Vite-Lit (vacío = carpeta temporal del SO). |
| `litTemplateDx.explorerComponentDecorations` | `true` | Muestra la insignia visual `◫` en el Explorador sobre archivos de componentes Lit. |
| `litTemplateDx.autoUpdate` | `"auto"` | Auto-actualización desde GitHub Releases (`"auto"`, `"notify"` u `"off"`). |

---

## Desarrollo local

```bash
bun install
bun run typecheck
bun test
bun run build        # Genera dist/lit-template-dx.vsix y docs/lit-template-dx.vsix
bun run install:ext  # Compila e instala localmente en VS Code
```

## Licencia

MIT © [DevToolsCli](https://github.com/DevToolsCli)
