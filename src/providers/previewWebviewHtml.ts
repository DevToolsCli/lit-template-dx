import crypto from 'node:crypto';

export interface PreviewWebviewInitialOptions {
  showTerminal: boolean;
  showParams: boolean;
  defaultViewport: 'full' | 'desktop' | 'tablet' | 'mobile';
}

export function buildPreviewWebviewHtml(options: PreviewWebviewInitialOptions): string {
  const nonce = crypto.randomBytes(16).toString('hex');
  const initialOptsJson = JSON.stringify(options);

  return `<!DOCTYPE html>
<html lang="es">
<head>
  <meta charset="UTF-8" />
  <meta
    http-equiv="Content-Security-Policy"
    content="default-src 'none'; frame-src http://127.0.0.1:* http://localhost:* https:; style-src 'unsafe-inline'; script-src 'nonce-${nonce}';"
  />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <title>Lit Component Preview</title>
  <style>
    :root {
      --bg: var(--vscode-editor-background, #1e1e1e);
      --fg: var(--vscode-editor-foreground, #cccccc);
      --muted: var(--vscode-descriptionForeground, #8c8c8c);
      --sidebar-bg: var(--vscode-sideBar-background, #252526);
      --panel-bg: var(--vscode-panel-background, #1e1e1e);
      --border: var(--vscode-panel-border, rgba(128, 128, 128, 0.28));
      --input-bg: var(--vscode-input-background, #3c3c3c);
      --input-fg: var(--vscode-input-foreground, #cccccc);
      --input-border: var(--vscode-input-border, rgba(128, 128, 128, 0.35));
      --btn-bg: var(--vscode-button-secondaryBackground, #3a3d41);
      --btn-fg: var(--vscode-button-secondaryForeground, #ffffff);
      --btn-hover: var(--vscode-button-secondaryHoverBackground, #45494e);
      --accent: var(--vscode-button-background, #0078d4);
      --accent-fg: var(--vscode-button-foreground, #ffffff);
      --focus: var(--vscode-focusBorder, #007fd4);
      --ok: #2ea043;
      --warn: #d29922;
      --err: #f85149;
      --info: #58a6ff;
      --mono: var(--vscode-editor-font-family, ui-monospace, SFMono-Regular, Menlo, Consolas, monospace);
      --sans: var(--vscode-font-family, system-ui, -apple-system, sans-serif);
    }

    * { box-sizing: border-box; }

    html, body {
      margin: 0;
      padding: 0;
      width: 100%;
      height: 100%;
      overflow: hidden;
      background: var(--bg);
      color: var(--fg);
      font-family: var(--sans);
      font-size: 12px;
    }

    .app {
      display: flex;
      flex-direction: column;
      width: 100%;
      height: 100vh;
    }

    /* Toolbar */
    .toolbar {
      display: flex;
      flex-wrap: nowrap;
      align-items: center;
      gap: 6px;
      padding: 4px 8px;
      min-height: 34px;
      background: var(--sidebar-bg);
      border-bottom: 1px solid var(--border);
      flex-shrink: 0;
      position: relative;
      z-index: 30;
    }

    .toolbar-group {
      display: inline-flex;
      align-items: center;
      gap: 3px;
      flex-shrink: 0;
    }

    .toolbar-spacer {
      flex: 1;
      min-width: 4px;
    }

    .segmented {
      display: inline-flex;
      align-items: center;
      border: 1px solid var(--border);
      border-radius: 4px;
      overflow: hidden;
      background: transparent;
    }

    .segmented .btn {
      border: none;
      border-radius: 0;
      border-right: 1px solid var(--border);
      padding: 3px 7px;
      background: transparent;
      color: var(--fg);
    }

    .segmented .btn:last-child {
      border-right: none;
    }

    .segmented .btn:hover {
      background: var(--btn-bg);
    }

    .segmented .btn.active {
      background: var(--accent);
      color: var(--accent-fg);
    }

    /* Dropdown menus */
    .dropdown {
      position: relative;
      display: inline-flex;
    }

    .dropdown-menu {
      position: absolute;
      top: calc(100% + 4px);
      left: 0;
      min-width: 210px;
      background: var(--sidebar-bg);
      border: 1px solid var(--border);
      border-radius: 6px;
      box-shadow: 0 8px 24px rgba(0, 0, 0, 0.38);
      padding: 8px;
      display: none;
      flex-direction: column;
      gap: 7px;
      z-index: 50;
    }

    .dropdown-menu.align-right {
      left: auto;
      right: 0;
      min-width: 175px;
    }

    .dropdown.open .dropdown-menu {
      display: flex;
    }

    .menu-section-label {
      font-size: 10px;
      font-weight: 600;
      text-transform: uppercase;
      letter-spacing: 0.04em;
      color: var(--muted);
    }

    .preset-grid {
      display: grid;
      grid-template-columns: 1fr 1fr;
      gap: 4px;
    }

    .preset-grid .btn {
      justify-content: center;
    }

    .dim-row {
      display: flex;
      align-items: center;
      gap: 4px;
    }

    .dim-row .dim-input {
      flex: 1;
      width: auto;
      min-width: 0;
    }

    .menu-action {
      appearance: none;
      border: none;
      background: transparent;
      color: var(--fg);
      font-family: var(--sans);
      font-size: 11.5px;
      text-align: left;
      padding: 5px 7px;
      border-radius: 4px;
      cursor: pointer;
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 8px;
      width: 100%;
    }

    .menu-action:hover {
      background: var(--btn-bg);
    }

    .menu-action.active {
      background: rgba(0, 120, 212, 0.22);
      color: var(--fg);
      font-weight: 600;
    }

    .menu-divider {
      height: 1px;
      background: var(--border);
      margin: 1px 0;
    }

    .css-layers-list {
      display: flex;
      flex-direction: column;
      gap: 4px;
      max-height: 220px;
      overflow-y: auto;
    }

    .css-layer-row {
      display: flex;
      align-items: center;
      gap: 6px;
      padding: 4px 6px;
      border-radius: 4px;
      background: var(--bg);
      border: 1px solid var(--border);
      font-size: 11px;
    }

    .css-layer-row label {
      display: flex;
      align-items: center;
      gap: 6px;
      flex: 1;
      min-width: 0;
      cursor: pointer;
    }

    .css-layer-row input[type='checkbox'] {
      accent-color: var(--accent);
      margin: 0;
      flex-shrink: 0;
    }

    .css-layer-meta {
      display: flex;
      flex-direction: column;
      min-width: 0;
      flex: 1;
    }

    .css-layer-name {
      font-family: var(--mono);
      font-weight: 600;
      font-size: 11px;
      overflow: hidden;
      text-overflow: ellipsis;
      white-space: nowrap;
    }

    .css-layer-path {
      color: var(--muted);
      font-size: 9.5px;
      overflow: hidden;
      text-overflow: ellipsis;
      white-space: nowrap;
    }

    .css-badge {
      font-size: 9px;
      padding: 1px 4px;
      border-radius: 3px;
      background: rgba(0, 120, 212, 0.18);
      color: var(--info);
      flex-shrink: 0;
    }

    .css-badge.ext {
      background: rgba(168, 85, 247, 0.2);
      color: #c084fc;
    }

    .css-remove-btn {
      border: none;
      background: transparent;
      color: var(--muted);
      cursor: pointer;
      padding: 0 3px;
      font-size: 11px;
    }

    .css-remove-btn:hover {
      color: var(--err);
    }

    .host-attrs-wrap {
      display: flex;
      flex-wrap: wrap;
      gap: 4px;
    }

    .host-attr-pill {
      border: 1px solid var(--border);
      background: var(--bg);
      color: var(--fg);
      border-radius: 4px;
      padding: 2px 6px;
      font-family: var(--mono);
      font-size: 10px;
      cursor: pointer;
    }

    .host-attr-pill.active {
      background: var(--accent);
      color: var(--accent-fg);
      border-color: var(--accent);
    }

    .tag-pill {
      display: inline-flex;
      align-items: center;
      gap: 5px;
      padding: 2px 7px;
      border-radius: 4px;
      background: rgba(0, 120, 212, 0.16);
      border: 1px solid rgba(0, 120, 212, 0.38);
      font-family: var(--mono);
      font-size: 11px;
      font-weight: 600;
      color: var(--fg);
      max-width: 170px;
      overflow: hidden;
      text-overflow: ellipsis;
      white-space: nowrap;
    }

    .status-dot {
      width: 7px;
      height: 7px;
      border-radius: 50%;
      background: var(--warn);
      flex-shrink: 0;
    }
    .status-dot.ready { background: var(--ok); }
    .status-dot.error { background: var(--err); }

    .btn {
      appearance: none;
      border: 1px solid transparent;
      background: var(--btn-bg);
      color: var(--btn-fg);
      border-radius: 4px;
      padding: 3px 8px;
      font-size: 11px;
      font-family: var(--sans);
      cursor: pointer;
      display: inline-flex;
      align-items: center;
      gap: 4px;
      line-height: 1.4;
      white-space: nowrap;
    }

    .btn:hover { background: var(--btn-hover); }
    .btn.active {
      background: var(--accent);
      color: var(--accent-fg);
    }
    .btn.ghost {
      background: transparent;
      color: var(--fg);
      border-color: var(--border);
    }
    .btn.ghost:hover {
      background: var(--btn-bg);
    }

    .dim-input {
      width: 58px;
      background: var(--input-bg);
      color: var(--input-fg);
      border: 1px solid var(--input-border);
      border-radius: 4px;
      padding: 2px 5px;
      font-family: var(--mono);
      font-size: 11px;
      text-align: center;
    }
    .dim-input:focus {
      outline: 1px solid var(--focus);
    }

    .dim-sep {
      color: var(--muted);
      font-size: 11px;
    }

    select.select {
      background: var(--input-bg);
      color: var(--input-fg);
      border: 1px solid var(--input-border);
      border-radius: 4px;
      padding: 2px 6px;
      font-size: 11px;
    }

    /* Main workspace (Canvas + Params Sidebar) */
    .workspace {
      flex: 1;
      min-height: 0;
      display: flex;
      overflow: hidden;
    }

    .stage-col {
      flex: 1;
      min-width: 0;
      display: flex;
      flex-direction: column;
      position: relative;
      background: var(--bg);
    }

    .stage-scroll {
      flex: 1;
      min-height: 0;
      overflow: auto;
      display: flex;
      align-items: center;
      justify-content: center;
      padding: 14px;
      background-image: radial-gradient(rgba(128, 128, 128, 0.16) 1px, transparent 1px);
      background-size: 14px 14px;
    }

    .stage-scroll.full-mode {
      padding: 0;
      align-items: stretch;
      justify-content: stretch;
      background-image: none;
    }

    .viewport-frame {
      position: relative;
      background: #ffffff;
      border: 1px solid var(--border);
      border-radius: 6px;
      box-shadow: 0 8px 28px rgba(0, 0, 0, 0.28);
      overflow: hidden;
      flex-shrink: 0;
      transition: width 120ms ease, height 120ms ease;
    }

    .stage-scroll.full-mode .viewport-frame {
      width: 100% !important;
      height: 100% !important;
      border: none;
      border-radius: 0;
      box-shadow: none;
    }

    .viewport-badge {
      position: absolute;
      bottom: 8px;
      right: 12px;
      padding: 2px 7px;
      border-radius: 999px;
      background: rgba(0, 0, 0, 0.65);
      color: #ffffff;
      font-family: var(--mono);
      font-size: 10px;
      pointer-events: none;
      z-index: 4;
    }

    iframe#preview-iframe {
      width: 100%;
      height: 100%;
      border: none;
      display: block;
      background: transparent;
    }

    .overlay {
      position: absolute;
      inset: 0;
      display: flex;
      flex-direction: column;
      align-items: center;
      justify-content: center;
      gap: 10px;
      background: var(--bg);
      z-index: 10;
      padding: 24px;
      text-align: center;
    }

    .overlay.hidden { display: none; }

    .spinner {
      width: 24px;
      height: 24px;
      border-radius: 50%;
      border: 2px solid var(--border);
      border-top-color: var(--accent);
      animation: spin 0.8s linear infinite;
    }

    @keyframes spin {
      to { transform: rotate(360deg); }
    }

    .overlay-title {
      font-weight: 600;
      font-size: 13px;
    }

    .overlay-sub {
      color: var(--muted);
      font-size: 11px;
      max-width: 460px;
      line-height: 1.5;
    }

    /* Params Sidebar */
    .params-sidebar {
      width: 320px;
      min-width: 240px;
      max-width: 480px;
      background: var(--sidebar-bg);
      border-left: 1px solid var(--border);
      display: flex;
      flex-direction: column;
      flex-shrink: 0;
    }

    .params-sidebar.hidden { display: none; }

    .sidebar-header {
      display: flex;
      align-items: center;
      justify-content: space-between;
      padding: 8px 10px;
      border-bottom: 1px solid var(--border);
      font-weight: 600;
      font-size: 11px;
      text-transform: uppercase;
      letter-spacing: 0.04em;
      color: var(--muted);
    }

    .sidebar-actions {
      display: flex;
      gap: 4px;
    }

    .params-list {
      flex: 1;
      overflow-y: auto;
      padding: 10px;
      display: flex;
      flex-direction: column;
      gap: 10px;
    }

    .param-card {
      background: var(--bg);
      border: 1px solid var(--border);
      border-radius: 6px;
      padding: 8px 9px;
      display: flex;
      flex-direction: column;
      gap: 6px;
    }

    .param-head {
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 6px;
    }

    .param-name {
      font-family: var(--mono);
      font-weight: 600;
      font-size: 12px;
      color: var(--fg);
      overflow: hidden;
      text-overflow: ellipsis;
    }

    .param-type {
      font-family: var(--mono);
      font-size: 10px;
      color: var(--muted);
      background: rgba(128, 128, 128, 0.14);
      padding: 1px 5px;
      border-radius: 3px;
      max-width: 140px;
      overflow: hidden;
      text-overflow: ellipsis;
      white-space: nowrap;
    }

    .param-sub {
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 6px;
    }

    .mode-switch {
      display: inline-flex;
      border: 1px solid var(--border);
      border-radius: 4px;
      overflow: hidden;
    }

    .mode-switch button {
      border: none;
      background: transparent;
      color: var(--muted);
      font-size: 10px;
      padding: 1px 6px;
      cursor: pointer;
    }

    .mode-switch button.active {
      background: var(--accent);
      color: var(--accent-fg);
    }

    .plain-input {
      width: 100%;
      background: var(--input-bg);
      color: var(--input-fg);
      border: 1px solid var(--input-border);
      border-radius: 4px;
      padding: 5px 7px;
      font-family: var(--sans);
      font-size: 12px;
    }

    .plain-input.mono {
      font-family: var(--mono);
    }

    .plain-input:focus {
      outline: 1px solid var(--focus);
    }

    .bool-row {
      display: flex;
      align-items: center;
      gap: 8px;
      padding: 3px 2px;
      cursor: pointer;
      user-select: none;
    }

    .bool-row input[type='checkbox'] {
      width: 15px;
      height: 15px;
      accent-color: var(--accent);
      cursor: pointer;
    }

    /* Rich JSON Editor */
    .json-editor-wrap {
      display: flex;
      flex-direction: column;
      gap: 5px;
    }

    .json-editor-stack {
      position: relative;
      border: 1px solid var(--input-border);
      border-radius: 4px;
      background: var(--input-bg);
      min-height: 92px;
      max-height: 220px;
      overflow: hidden;
    }

    .json-editor-stack.valid {
      border-color: rgba(46, 160, 67, 0.65);
    }

    .json-editor-stack.invalid {
      border-color: var(--err);
    }

    .json-highlight,
    .json-textarea {
      margin: 0;
      padding: 7px 8px;
      width: 100%;
      min-height: 92px;
      max-height: 220px;
      font-family: var(--mono);
      font-size: 11.5px;
      line-height: 1.45;
      tab-size: 2;
      white-space: pre-wrap;
      word-wrap: break-word;
      overflow: auto;
    }

    .json-highlight {
      position: absolute;
      inset: 0;
      pointer-events: none;
      color: var(--input-fg);
    }

    .json-textarea {
      position: relative;
      z-index: 2;
      resize: vertical;
      border: none;
      outline: none;
      background: transparent;
      color: transparent;
      caret-color: var(--input-fg);
    }

    .json-key { color: #79c0ff; }
    .json-str { color: #a5d6ff; }
    .json-num { color: #d2a8ff; }
    .json-bool { color: #ffa657; }
    .json-null { color: #ff7b72; }
    .json-punct { color: var(--muted); }

    .json-footer {
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 6px;
      font-size: 10px;
    }

    .json-status {
      font-family: var(--mono);
      overflow: hidden;
      text-overflow: ellipsis;
      white-space: nowrap;
    }
    .json-status.ok { color: var(--ok); }
    .json-status.err { color: var(--err); }

    .json-btns {
      display: flex;
      gap: 4px;
      flex-shrink: 0;
    }

    .json-btns button {
      border: 1px solid var(--border);
      background: var(--btn-bg);
      color: var(--btn-fg);
      border-radius: 3px;
      padding: 1px 6px;
      font-size: 10px;
      cursor: pointer;
    }
    .json-btns button:hover { background: var(--btn-hover); }

    .empty-params {
      padding: 14px 10px;
      text-align: center;
      color: var(--muted);
      line-height: 1.5;
      border: 1px dashed var(--border);
      border-radius: 6px;
    }

    .add-custom-prop {
      padding: 8px 10px;
      border-top: 1px solid var(--border);
      display: flex;
      gap: 4px;
      background: var(--sidebar-bg);
    }

    .add-custom-prop input {
      flex: 1;
      min-width: 0;
    }

    /* Integrated Terminal */
    .terminal-panel {
      height: 190px;
      min-height: 90px;
      max-height: 55vh;
      background: var(--panel-bg);
      border-top: 1px solid var(--border);
      display: flex;
      flex-direction: column;
      flex-shrink: 0;
    }

    .terminal-panel.hidden { display: none; }

    .terminal-resizer {
      height: 4px;
      cursor: ns-resize;
      background: transparent;
      flex-shrink: 0;
    }
    .terminal-resizer:hover {
      background: var(--accent);
    }

    .terminal-header {
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 8px;
      padding: 4px 10px;
      background: var(--sidebar-bg);
      border-bottom: 1px solid var(--border);
      flex-shrink: 0;
    }

    .terminal-tabs {
      display: flex;
      align-items: center;
      gap: 4px;
    }

    .term-filter {
      border: none;
      background: transparent;
      color: var(--muted);
      font-size: 11px;
      padding: 2px 7px;
      border-radius: 3px;
      cursor: pointer;
    }
    .term-filter.active {
      background: var(--btn-bg);
      color: var(--fg);
      font-weight: 600;
    }

    .terminal-output {
      flex: 1;
      overflow-y: auto;
      padding: 6px 10px;
      font-family: var(--mono);
      font-size: 11.5px;
      line-height: 1.45;
      user-select: text;
    }

    .term-line {
      display: flex;
      gap: 8px;
      padding: 1px 0;
      word-break: break-word;
      white-space: pre-wrap;
    }

    .term-time {
      color: var(--muted);
      flex-shrink: 0;
      font-size: 10.5px;
    }

    .term-src {
      flex-shrink: 0;
      font-weight: 600;
      font-size: 10.5px;
      min-width: 56px;
    }

    .term-src.vite { color: #a78bfa; }
    .term-src.npm { color: #f59e0b; }
    .term-src.preview { color: #38bdf8; }
    .term-src.console { color: #94a3b8; }
    .term-src.event { color: #34d399; }
    .term-src.repl { color: #60a5fa; }
    .term-src.runtime, .term-src.props { color: var(--err); }

    .term-msg.warn { color: var(--warn); }
    .term-msg.error { color: var(--err); }
    .term-msg.info { color: var(--fg); }

    .terminal-input-row {
      display: flex;
      align-items: center;
      gap: 6px;
      padding: 4px 10px;
      border-top: 1px solid var(--border);
      background: var(--bg);
      flex-shrink: 0;
    }

    .term-prompt {
      color: var(--accent);
      font-family: var(--mono);
      font-weight: 700;
    }

    .term-cmd-input {
      flex: 1;
      border: none;
      outline: none;
      background: transparent;
      color: var(--fg);
      font-family: var(--mono);
      font-size: 11.5px;
    }
  </style>
</head>
<body>
  <div class="app">
    <header class="toolbar">
      <div class="toolbar-group">
        <span class="tag-pill" id="tag-pill" title="Componente actual">
          <span class="status-dot" id="status-dot"></span>
          <span id="tag-label">Preparando…</span>
        </span>
      </div>

      <div class="toolbar-group">
        <div class="dropdown" id="dd-viewport">
          <button class="btn ghost" data-dropdown-toggle="dd-viewport" title="Dimensiones de visualización">
            <span id="viewport-trigger-label">⊞ Full</span>
            <span style="opacity:0.7;">▾</span>
          </button>
          <div class="dropdown-menu">
            <span class="menu-section-label">Tamaño de pantalla</span>
            <div class="preset-grid">
              <button class="btn" data-preset="full">Full</button>
              <button class="btn" data-preset="desktop">Desktop</button>
              <button class="btn" data-preset="tablet">Tablet</button>
              <button class="btn" data-preset="mobile">Mobile</button>
            </div>
            <div class="menu-divider"></div>
            <span class="menu-section-label">Personalizado (px)</span>
            <div class="dim-row">
              <input class="dim-input" id="dim-width" type="number" min="160" max="3840" value="1280" title="Ancho (px)" />
              <span class="dim-sep">×</span>
              <input class="dim-input" id="dim-height" type="number" min="160" max="2400" value="800" title="Alto (px)" />
              <button class="btn ghost" id="btn-rotate" title="Rotar ancho y alto">⇄</button>
            </div>
          </div>
        </div>

        <div class="dropdown" id="dd-canvas">
          <button class="btn ghost" data-dropdown-toggle="dd-canvas" title="Fondo y alineación del lienzo">
            <span>◐ Lienzo</span>
            <span style="opacity:0.7;">▾</span>
          </button>
          <div class="dropdown-menu" style="min-width:170px;">
            <span class="menu-section-label">Fondo</span>
            <button class="menu-action active" data-canvas-theme="light"><span>Fondo Claro</span></button>
            <button class="menu-action" data-canvas-theme="dark"><span>Fondo Oscuro</span></button>
            <button class="menu-action" data-canvas-theme="grid"><span>Cuadrícula</span></button>
            <button class="menu-action" data-canvas-theme="grid-dark"><span>Cuadrícula Oscura</span></button>
            <div class="menu-divider"></div>
            <button class="menu-action" id="btn-center">
              <span>Centrar componente</span>
              <span id="center-check" style="opacity:0.65;">OFF</span>
            </button>
          </div>
        </div>

        <div class="dropdown" id="dd-css">
          <button class="btn ghost" id="btn-css-trigger" data-dropdown-toggle="dd-css" title="Capas CSS aplicadas directamente al Shadow DOM del componente">
            <span id="css-trigger-label">✦ CSS</span>
            <span style="opacity:0.7;">▾</span>
          </button>
          <div class="dropdown-menu" style="min-width:270px;max-width:340px;">
            <span class="menu-section-label">Capas CSS sobre el componente</span>
            <div class="css-layers-list" id="css-layers-list"></div>
            <div id="host-attrs-section" style="display:none;flex-direction:column;gap:4px;">
              <div class="menu-divider"></div>
              <span class="menu-section-label">Variantes :host([...]) detectadas</span>
              <div class="host-attrs-wrap" id="host-attrs-wrap"></div>
            </div>
            <div class="menu-divider"></div>
            <div style="display:flex;gap:4px;">
              <button class="btn" id="btn-pick-css" style="justify-content:center;flex:1;">
                + Seleccionar .css…
              </button>
              <button class="btn ghost" id="btn-clear-css" title="Restablecer selección persistente de capas CSS">
                Reset
              </button>
            </div>
          </div>
        </div>
      </div>

      <div class="toolbar-spacer"></div>

      <div class="toolbar-group">
        <div class="segmented" title="Mostrar u ocultar paneles">
          <button class="btn active" id="btn-toggle-params" title="Mostrar u ocultar panel de parámetros">Props</button>
          <button class="btn active" id="btn-toggle-term" title="Mostrar u ocultar consola/terminal">&gt;_</button>
          <button class="btn" id="btn-toggle-both" title="Solo vista: ocultar o mostrar ambos paneles">⛶</button>
        </div>

        <button class="btn ghost" id="btn-reload" title="Recargar vista previa">↻</button>

        <div class="dropdown" id="dd-more">
          <button class="btn ghost" data-dropdown-toggle="dd-more" title="Más opciones">⋯</button>
          <div class="dropdown-menu align-right">
            <button class="menu-action" id="btn-restart"><span>⟳ Reiniciar Vite</span></button>
            <button class="menu-action" id="btn-external"><span>↗ Abrir en navegador</span></button>
            <div class="menu-divider"></div>
            <button class="menu-action" id="btn-reinstall-menu"><span>↓ Reinstalar npm</span></button>
          </div>
        </div>
      </div>
    </header>

    <div class="workspace">
      <div class="stage-col">
        <div class="overlay" id="loading-overlay">
          <div class="spinner"></div>
          <div class="overlay-title" id="overlay-title">Iniciando entorno temporal Vite + Lit…</div>
          <div class="overlay-sub" id="overlay-sub">Preparando enlace simbólico y dependencias.</div>
        </div>

        <div class="stage-scroll full-mode" id="stage-scroll">
          <div class="viewport-frame" id="viewport-frame">
            <iframe
              id="preview-iframe"
              sandbox="allow-scripts allow-same-origin allow-forms allow-modals allow-popups"
              title="Lit Component Live Preview"
            ></iframe>
          </div>
        </div>
        <div class="viewport-badge" id="viewport-badge">Full (100%)</div>
      </div>

      <aside class="params-sidebar" id="params-sidebar">
        <div class="sidebar-header">
          <span id="params-title">Parámetros (0)</span>
          <div class="sidebar-actions">
            <button class="btn ghost" id="btn-reset-props" title="Restaurar valores iniciales">Reset</button>
            <button class="btn ghost" id="btn-close-params" title="Ocultar panel de parámetros">✕</button>
          </div>
        </div>
        <div class="params-list" id="params-list"></div>
        <div class="add-custom-prop">
          <input class="plain-input mono" id="custom-prop-name" type="text" placeholder="Añadir prop manual…" />
          <select class="select" id="custom-prop-kind">
            <option value="text">Texto</option>
            <option value="json">JSON</option>
            <option value="boolean">Bool</option>
            <option value="number">Num</option>
          </select>
          <button class="btn" id="btn-add-prop">+</button>
        </div>
      </aside>
    </div>

    <section class="terminal-panel" id="terminal-panel">
      <div class="terminal-resizer" id="terminal-resizer" title="Arrastra para redimensionar la terminal"></div>
      <div class="terminal-header">
        <div class="terminal-tabs">
          <strong style="font-size:11px;margin-right:6px;">TERMINAL</strong>
          <button class="term-filter active" data-filter="all">Todo</button>
          <button class="term-filter" data-filter="server">Vite/npm</button>
          <button class="term-filter" data-filter="console">Consola</button>
          <button class="term-filter" data-filter="event">Eventos</button>
          <button class="term-filter" data-filter="error">Errores</button>
        </div>
        <div style="display:flex;gap:4px;">
          <button class="btn ghost" id="btn-reinstall" title="Ejecutar npm install en la carpeta temporal">npm install</button>
          <button class="btn ghost" id="btn-clear-term">Limpiar</button>
          <button class="btn ghost" id="btn-close-term" title="Ocultar terminal">✕</button>
        </div>
      </div>
      <div class="terminal-output" id="terminal-output"></div>
      <div class="terminal-input-row">
        <span class="term-prompt">&gt;</span>
        <input
          class="term-cmd-input"
          id="term-cmd-input"
          type="text"
          placeholder="Comando (help, clear, reload, restart, props) o JS con $el (ej: $el.tagName)"
        />
      </div>
    </section>
  </div>

  <script nonce="${nonce}">
    (function () {
      const vscode = acquireVsCodeApi();
      const INITIAL_OPTS = ${initialOptsJson};

      const PRESETS = {
        full: null,
        desktop: { width: 1280, height: 800 },
        tablet: { width: 768, height: 1024 },
        mobile: { width: 390, height: 844 },
      };

      const state = {
        url: '',
        tagName: '',
        filePath: '',
        mountSummary: '',
        preset: INITIAL_OPTS.defaultViewport || 'full',
        width: 1280,
        height: 800,
        canvasTheme: 'light',
        centered: false,
        params: [],
        values: {},
        events: [],
        styleLayers: [],
        activeHostAttrs: {},
        termFilter: 'all',
        logs: [],
        showParams: INITIAL_OPTS.showParams === true,
        showTerminal: INITIAL_OPTS.showTerminal === true,
        lastPanelsState: { params: true, terminal: true },
      };

      const elTagPill = document.getElementById('tag-pill');
      const elTagLabel = document.getElementById('tag-label');
      const elStatusDot = document.getElementById('status-dot');
      const elOverlay = document.getElementById('loading-overlay');
      const elOverlayTitle = document.getElementById('overlay-title');
      const elOverlaySub = document.getElementById('overlay-sub');
      const elIframe = document.getElementById('preview-iframe');
      const elStageScroll = document.getElementById('stage-scroll');
      const elViewportFrame = document.getElementById('viewport-frame');
      const elViewportBadge = document.getElementById('viewport-badge');
      const elViewportTriggerLabel = document.getElementById('viewport-trigger-label');
      const elDimWidth = document.getElementById('dim-width');
      const elDimHeight = document.getElementById('dim-height');
      const elBtnCenter = document.getElementById('btn-center');
      const elCenterCheck = document.getElementById('center-check');
      const elBtnCssTrigger = document.getElementById('btn-css-trigger');
      const elCssTriggerLabel = document.getElementById('css-trigger-label');
      const elCssLayersList = document.getElementById('css-layers-list');
      const elHostAttrsSection = document.getElementById('host-attrs-section');
      const elHostAttrsWrap = document.getElementById('host-attrs-wrap');
      const elParamsSidebar = document.getElementById('params-sidebar');
      const elParamsTitle = document.getElementById('params-title');
      const elParamsList = document.getElementById('params-list');
      const elTermPanel = document.getElementById('terminal-panel');
      const elTermOutput = document.getElementById('terminal-output');
      const elTermInput = document.getElementById('term-cmd-input');
      const elBtnToggleParams = document.getElementById('btn-toggle-params');
      const elBtnToggleTerm = document.getElementById('btn-toggle-term');
      const elBtnToggleBoth = document.getElementById('btn-toggle-both');
      const elBtnCloseParams = document.getElementById('btn-close-params');
      const elBtnCloseTerm = document.getElementById('btn-close-term');

      function escapeHtml(str) {
        return String(str)
          .replace(/&/g, '&amp;')
          .replace(/</g, '&lt;')
          .replace(/>/g, '&gt;');
      }

      function highlightJson(raw) {
        const escaped = escapeHtml(raw);
        return escaped.replace(
          /("(\\u[a-zA-Z0-9]{4}|\\[^u]|[^\\"])*"(\s*:)?|\b(true|false|null)\b|-?\d+(?:\.\d*)?(?:[eE][+\-]?\d+)?|[{}\[\],:])/g,
          (match) => {
            if (/^"/.test(match)) {
              if (/:$/.test(match)) {
                return '<span class="json-key">' + match.slice(0, -1) + '</span><span class="json-punct">:</span>';
              }
              return '<span class="json-str">' + match + '</span>';
            }
            if (/true|false/.test(match)) return '<span class="json-bool">' + match + '</span>';
            if (/null/.test(match)) return '<span class="json-null">' + match + '</span>';
            if (/^[{}\[\],:]$/.test(match)) return '<span class="json-punct">' + match + '</span>';
            return '<span class="json-num">' + match + '</span>';
          }
        ) + (raw.endsWith('\\n') ? ' ' : '');
      }

      function postToIframe(payload) {
        try {
          if (elIframe.contentWindow) {
            elIframe.contentWindow.postMessage(payload, '*');
          }
        } catch {
          // Ignore while iframe is loading
        }
      }

      function applyViewport() {
        document.querySelectorAll('[data-preset]').forEach((btn) => {
          btn.classList.toggle('active', btn.getAttribute('data-preset') === state.preset);
        });

        if (state.preset === 'full') {
          elStageScroll.classList.add('full-mode');
          elViewportBadge.textContent = 'Full (100%)';
          elViewportTriggerLabel.textContent = '⊞ Full';
        } else {
          elStageScroll.classList.remove('full-mode');
          elViewportFrame.style.width = state.width + 'px';
          elViewportFrame.style.height = state.height + 'px';
          elDimWidth.value = String(state.width);
          elDimHeight.value = String(state.height);
          elViewportBadge.textContent = state.width + ' × ' + state.height + ' px';
          elViewportTriggerLabel.textContent = '⊞ ' + state.width + '×' + state.height;
        }
      }

      function applyCanvasSettings() {
        elBtnCenter.classList.toggle('active', state.centered);
        elCenterCheck.textContent = state.centered ? 'ON' : 'OFF';
        document.querySelectorAll('[data-canvas-theme]').forEach((btn) => {
          btn.classList.toggle('active', btn.getAttribute('data-canvas-theme') === state.canvasTheme);
        });
        postToIframe({
          type: 'lit-preview:set-canvas',
          theme: state.canvasTheme,
          centered: state.centered,
        });
      }

      function sendSingleProp(param) {
        const val = state.values[param.name];
        if (param.inputKind === 'json') {
          try {
            JSON.parse(String(val));
          } catch {
            return; // Wait until JSON is valid
          }
        }
        postToIframe({
          type: 'lit-preview:set-prop',
          name: param.name,
          attributeName: param.attributeName,
          value: val,
          inputKind: param.inputKind,
        });
      }

      function syncAllPropsToIframe() {
        const list = [];
        for (const param of state.params) {
          const val = state.values[param.name];
          if (param.inputKind === 'json') {
            try {
              JSON.parse(String(val));
            } catch {
              continue;
            }
          }
          list.push({
            name: param.name,
            attributeName: param.attributeName,
            value: val,
            inputKind: param.inputKind,
          });
        }
        postToIframe({ type: 'lit-preview:apply-all-props', props: list });
        postToIframe({ type: 'lit-preview:watch-events', events: state.events });
        syncStyleLayersToIframe();
        applyCanvasSettings();
      }

      function syncStyleLayersToIframe() {
        postToIframe({
          type: 'lit-preview:set-style-layers',
          layers: state.styleLayers,
        });
        for (const [key, enabled] of Object.entries(state.activeHostAttrs)) {
          const sep = key.indexOf('=');
          if (sep > 0) {
            postToIframe({
              type: 'lit-preview:set-host-attr',
              attr: key.slice(0, sep),
              value: key.slice(sep + 1),
              enabled: Boolean(enabled),
            });
          }
        }
      }

      function renderStyleLayersMenu() {
        const activeCount = state.styleLayers.filter((l) => l.enabled).length;
        elCssTriggerLabel.textContent = activeCount > 0 ? '✦ CSS (' + activeCount + ')' : '✦ CSS';
        elBtnCssTrigger.classList.toggle('active', activeCount > 0);
        elBtnCssTrigger.classList.toggle('ghost', activeCount === 0);

        elCssLayersList.innerHTML = '';
        if (state.styleLayers.length === 0) {
          const empty = document.createElement('div');
          empty.style.color = 'var(--muted)';
          empty.style.fontSize = '11px';
          empty.style.padding = '4px 2px';
          empty.textContent = 'No se detectaron hojas CSS externas en esta carpeta. Selecciona cualquier .css abajo.';
          elCssLayersList.appendChild(empty);
        } else {
          for (const layer of state.styleLayers) {
            const row = document.createElement('div');
            row.className = 'css-layer-row';

            const label = document.createElement('label');
            const cb = document.createElement('input');
            cb.type = 'checkbox';
            cb.checked = Boolean(layer.enabled);
            cb.addEventListener('change', () => {
              layer.enabled = cb.checked;
              vscode.postMessage({
                type: 'preview:toggle-css-layer',
                id: layer.id,
                enabled: cb.checked,
              });
            });

            const meta = document.createElement('div');
            meta.className = 'css-layer-meta';
            meta.innerHTML =
              '<span class="css-layer-name" title="' + escapeHtml(layer.relPath) + '">' + escapeHtml(layer.label) + '</span>' +
              '<span class="css-layer-path" title="' + escapeHtml(layer.relPath) + '">' + escapeHtml(layer.relPath) + '</span>';

            label.appendChild(cb);
            label.appendChild(meta);
            row.appendChild(label);

            if (layer.kind === 'tokens') {
              const badge = document.createElement('span');
              badge.className = 'css-badge';
              badge.textContent = layer.autoDetected ? 'tokens·auto' : 'tokens';
              row.appendChild(badge);
            } else if (layer.kind === 'external') {
              const badge = document.createElement('span');
              badge.className = 'css-badge ext';
              badge.textContent = 'externo';
              row.appendChild(badge);

              const rm = document.createElement('button');
              rm.className = 'css-remove-btn';
              rm.title = 'Quitar capa externa';
              rm.textContent = '✕';
              rm.addEventListener('click', () => {
                vscode.postMessage({ type: 'preview:remove-css-layer', id: layer.id });
              });
              row.appendChild(rm);
            }

            elCssLayersList.appendChild(row);
          }
        }

        // Collect unique :host([attr="val"]) presets from enabled layers
        const hostAttrMap = new Map();
        for (const layer of state.styleLayers) {
          if (!layer.enabled || !Array.isArray(layer.hostAttrs)) continue;
          for (const ha of layer.hostAttrs) {
            const k = ha.attr + '=' + ha.value;
            if (!hostAttrMap.has(k)) hostAttrMap.set(k, ha);
          }
        }

        elHostAttrsWrap.innerHTML = '';
        if (hostAttrMap.size > 0) {
          elHostAttrsSection.style.display = 'flex';
          for (const [key, ha] of hostAttrMap.entries()) {
            const btn = document.createElement('button');
            btn.className = 'host-attr-pill' + (state.activeHostAttrs[key] ? ' active' : '');
            btn.textContent = ha.attr + '="' + ha.value + '"';
            btn.addEventListener('click', () => {
              const next = !state.activeHostAttrs[key];
              // Turn off other values of the same attribute
              for (const existingKey of Object.keys(state.activeHostAttrs)) {
                if (existingKey.startsWith(ha.attr + '=')) {
                  state.activeHostAttrs[existingKey] = false;
                }
              }
              state.activeHostAttrs[key] = next;
              postToIframe({
                type: 'lit-preview:set-host-attr',
                attr: ha.attr,
                value: ha.value,
                enabled: next,
              });
              vscode.postMessage({
                type: 'preview:set-host-attrs',
                activeHostAttrs: state.activeHostAttrs,
              });
              renderStyleLayersMenu();
            });
            elHostAttrsWrap.appendChild(btn);
          }
        } else {
          elHostAttrsSection.style.display = 'none';
        }
      }

      function renderParamsList() {
        elParamsTitle.textContent = 'Parámetros (' + state.params.length + ')';
        elParamsList.innerHTML = '';

        if (state.params.length === 0) {
          const empty = document.createElement('div');
          empty.className = 'empty-params';
          empty.innerHTML =
            'No se detectaron <code>@property()</code> ni <code>static properties</code> en este componente.<br/>Puedes añadir una propiedad manual abajo para probarla en vivo.';
          elParamsList.appendChild(empty);
          return;
        }

        for (const param of state.params) {
          const card = document.createElement('div');
          card.className = 'param-card';

          const head = document.createElement('div');
          head.className = 'param-head';
          const labelName = param.name === '__slot__' ? '<slot> (contenido)' : param.name;
          head.innerHTML =
            '<span class="param-name" title="' + escapeHtml(labelName) + '">' + escapeHtml(labelName) + '</span>' +
            '<span class="param-type" title="' + escapeHtml(param.type) + '">' + escapeHtml(param.type) + '</span>';
          card.appendChild(head);

          // Mode switch (Plain text vs Rich JSON) for non-slot params
          if (param.name !== '__slot__') {
            const sub = document.createElement('div');
            sub.className = 'param-sub';
            const attrHint = document.createElement('span');
            attrHint.style.color = 'var(--muted)';
            attrHint.style.fontSize = '10px';
            attrHint.style.fontFamily = 'var(--mono)';
            attrHint.textContent =
              param.inputKind === 'boolean'
                ? '?' + (param.attributeName || param.name)
                : param.inputKind === 'json'
                  ? '.' + param.name
                  : param.attributeName || '.' + param.name;

            const switcher = document.createElement('div');
            switcher.className = 'mode-switch';
            const modes = [
              { id: 'text', label: 'Texto' },
              { id: 'number', label: 'Num' },
              { id: 'boolean', label: 'Bool' },
              { id: 'json', label: 'JSON' },
            ];
            for (const m of modes) {
              const b = document.createElement('button');
              b.textContent = m.label;
              if (param.inputKind === m.id) b.classList.add('active');
              b.addEventListener('click', () => {
                if (param.inputKind === m.id) return;
                param.inputKind = m.id;
                if (m.id === 'boolean') {
                  state.values[param.name] = Boolean(state.values[param.name] && state.values[param.name] !== 'false');
                } else if (m.id === 'json') {
                  const cur = state.values[param.name];
                  if (typeof cur !== 'string' || (!cur.trim().startsWith('{') && !cur.trim().startsWith('['))) {
                    state.values[param.name] = JSON.stringify(cur === '' ? {} : cur, null, 2);
                  }
                } else {
                  state.values[param.name] = state.values[param.name] === undefined ? '' : String(state.values[param.name]);
                }
                renderParamsList();
                sendSingleProp(param);
              });
              switcher.appendChild(b);
            }
            sub.appendChild(attrHint);
            sub.appendChild(switcher);
            card.appendChild(sub);
          }

          // Input control according to inputKind
          if (param.inputKind === 'boolean') {
            const row = document.createElement('label');
            row.className = 'bool-row';
            const cb = document.createElement('input');
            cb.type = 'checkbox';
            cb.checked = Boolean(state.values[param.name]);
            const span = document.createElement('span');
            span.style.fontFamily = 'var(--mono)';
            span.textContent = cb.checked ? 'true' : 'false';
            cb.addEventListener('change', () => {
              state.values[param.name] = cb.checked;
              span.textContent = cb.checked ? 'true' : 'false';
              sendSingleProp(param);
            });
            row.appendChild(cb);
            row.appendChild(span);
            card.appendChild(row);
          } else if (param.inputKind === 'json') {
            const wrap = document.createElement('div');
            wrap.className = 'json-editor-wrap';

            const stack = document.createElement('div');
            stack.className = 'json-editor-stack';

            const pre = document.createElement('pre');
            pre.className = 'json-highlight';

            const ta = document.createElement('textarea');
            ta.className = 'json-textarea';
            ta.spellcheck = false;
            ta.value = String(state.values[param.name] ?? '{}');

            const footer = document.createElement('div');
            footer.className = 'json-footer';
            const status = document.createElement('span');
            status.className = 'json-status';

            const btns = document.createElement('div');
            btns.className = 'json-btns';
            const btnFmt = document.createElement('button');
            btnFmt.textContent = 'Formatear';
            const btnApply = document.createElement('button');
            btnApply.textContent = 'Aplicar';
            btns.appendChild(btnFmt);
            btns.appendChild(btnApply);
            footer.appendChild(status);
            footer.appendChild(btns);

            function updateJsonView(autoApply) {
              const raw = ta.value;
              state.values[param.name] = raw;
              pre.innerHTML = highlightJson(raw);
              try {
                JSON.parse(raw);
                stack.classList.remove('invalid');
                stack.classList.add('valid');
                status.className = 'json-status ok';
                status.textContent = '✓ JSON válido';
                if (autoApply) sendSingleProp(param);
              } catch (err) {
                stack.classList.remove('valid');
                stack.classList.add('invalid');
                status.className = 'json-status err';
                status.textContent = '✕ ' + (err && err.message ? err.message : 'JSON inválido');
              }
            }

            ta.addEventListener('scroll', () => {
              pre.scrollTop = ta.scrollTop;
              pre.scrollLeft = ta.scrollLeft;
            });

            ta.addEventListener('keydown', (e) => {
              if (e.key === 'Tab') {
                e.preventDefault();
                const start = ta.selectionStart;
                const end = ta.selectionEnd;
                ta.value = ta.value.substring(0, start) + '  ' + ta.value.substring(end);
                ta.selectionStart = ta.selectionEnd = start + 2;
                updateJsonView(true);
              }
            });

            ta.addEventListener('input', () => updateJsonView(true));

            btnFmt.addEventListener('click', () => {
              try {
                const parsed = JSON.parse(ta.value);
                ta.value = JSON.stringify(parsed, null, 2);
                updateJsonView(true);
              } catch {
                // Keep current invalid text so user can fix it
              }
            });

            btnApply.addEventListener('click', () => {
              updateJsonView(true);
            });

            stack.appendChild(pre);
            stack.appendChild(ta);
            wrap.appendChild(stack);
            wrap.appendChild(footer);
            card.appendChild(wrap);
            updateJsonView(false);
          } else {
            // Plain text or number input
            const input = document.createElement('input');
            input.className = 'plain-input' + (param.inputKind === 'number' ? ' mono' : '');
            input.type = param.inputKind === 'number' ? 'number' : 'text';
            if (param.inputKind === 'number') input.step = 'any';
            input.value = String(state.values[param.name] ?? '');
            input.placeholder =
              param.name === '__slot__' ? 'HTML o texto para <slot>…' : 'Valor de ' + param.name + '…';
            input.addEventListener('input', () => {
              state.values[param.name] = input.value;
              sendSingleProp(param);
            });
            card.appendChild(input);
          }

          elParamsList.appendChild(card);
        }
      }

      function matchesTermFilter(entry) {
        if (state.termFilter === 'all') return true;
        if (state.termFilter === 'server') {
          return entry.source === 'vite' || entry.source === 'npm' || entry.source === 'preview';
        }
        if (state.termFilter === 'console') {
          return entry.source === 'console' || entry.source === 'repl';
        }
        if (state.termFilter === 'event') {
          return entry.source === 'event';
        }
        if (state.termFilter === 'error') {
          return entry.level === 'error' || entry.level === 'warn';
        }
        return true;
      }

      function renderTerminalLogs() {
        elTermOutput.innerHTML = '';
        for (const entry of state.logs) {
          if (!matchesTermFilter(entry)) continue;
          appendLogElement(entry);
        }
        elTermOutput.scrollTop = elTermOutput.scrollHeight;
      }

      function appendLogElement(entry) {
        const line = document.createElement('div');
        line.className = 'term-line';
        line.innerHTML =
          '<span class="term-time">' + escapeHtml(entry.timestamp) + '</span>' +
          '<span class="term-src ' + escapeHtml(entry.source) + '">[' + escapeHtml(entry.source) + ']</span>' +
          '<span class="term-msg ' + escapeHtml(entry.level) + '">' + escapeHtml(entry.message) + '</span>';
        elTermOutput.appendChild(line);
      }

      function pushLog(entry) {
        state.logs.push(entry);
        if (state.logs.length > 600) state.logs.shift();
        if (matchesTermFilter(entry)) {
          appendLogElement(entry);
          elTermOutput.scrollTop = elTermOutput.scrollHeight;
        }
      }

      // Preset & dimension events
      document.querySelectorAll('[data-preset]').forEach((btn) => {
        btn.addEventListener('click', () => {
          const preset = btn.getAttribute('data-preset');
          state.preset = preset;
          if (PRESETS[preset]) {
            state.width = PRESETS[preset].width;
            state.height = PRESETS[preset].height;
          }
          applyViewport();
          closeAllDropdowns();
        });
      });

      function onManualDimensionChange() {
        const w = Math.max(160, Math.min(3840, Number(elDimWidth.value) || 390));
        const h = Math.max(160, Math.min(2400, Number(elDimHeight.value) || 640));
        state.preset = 'custom';
        state.width = w;
        state.height = h;
        applyViewport();
      }

      elDimWidth.addEventListener('change', onManualDimensionChange);
      elDimHeight.addEventListener('change', onManualDimensionChange);

      document.getElementById('btn-rotate').addEventListener('click', () => {
        if (state.preset === 'full') {
          state.preset = 'custom';
        }
        const prevW = state.width;
        state.width = state.height;
        state.height = prevW;
        applyViewport();
      });

      // Dropdown menus management
      function closeAllDropdowns(exceptId) {
        document.querySelectorAll('.dropdown').forEach((dd) => {
          if (!exceptId || dd.id !== exceptId) dd.classList.remove('open');
        });
      }

      document.querySelectorAll('[data-dropdown-toggle]').forEach((btn) => {
        btn.addEventListener('click', (e) => {
          e.stopPropagation();
          const targetId = btn.getAttribute('data-dropdown-toggle');
          const dd = document.getElementById(targetId);
          if (!dd) return;
          const willOpen = !dd.classList.contains('open');
          closeAllDropdowns(targetId);
          dd.classList.toggle('open', willOpen);
        });
      });

      document.querySelectorAll('.dropdown-menu').forEach((menu) => {
        menu.addEventListener('click', (e) => e.stopPropagation());
      });

      document.addEventListener('click', () => closeAllDropdowns());
      document.addEventListener('keydown', (e) => {
        if (e.key === 'Escape') closeAllDropdowns();
      });

      document.querySelectorAll('[data-canvas-theme]').forEach((btn) => {
        btn.addEventListener('click', () => {
          state.canvasTheme = btn.getAttribute('data-canvas-theme') || 'light';
          applyCanvasSettings();
          closeAllDropdowns();
        });
      });

      elBtnCenter.addEventListener('click', () => {
        state.centered = !state.centered;
        applyCanvasSettings();
      });

      document.getElementById('btn-reload').addEventListener('click', () => {
        if (state.url) {
          elIframe.src = state.url + '?t=' + Date.now();
        }
      });

      document.getElementById('btn-restart').addEventListener('click', () => {
        closeAllDropdowns();
        vscode.postMessage({ type: 'preview:restart' });
      });

      document.getElementById('btn-reinstall').addEventListener('click', () => {
        vscode.postMessage({ type: 'preview:reinstall' });
      });

      document.getElementById('btn-reinstall-menu').addEventListener('click', () => {
        closeAllDropdowns();
        vscode.postMessage({ type: 'preview:reinstall' });
      });

      document.getElementById('btn-external').addEventListener('click', () => {
        closeAllDropdowns();
        vscode.postMessage({ type: 'preview:open-external' });
      });

      document.getElementById('btn-pick-css').addEventListener('click', () => {
        vscode.postMessage({ type: 'preview:pick-css-layer' });
      });

      document.getElementById('btn-clear-css').addEventListener('click', () => {
        state.activeHostAttrs = {};
        vscode.postMessage({ type: 'preview:clear-persisted-css' });
      });

      function syncPanelsVisibility() {
        elParamsSidebar.classList.toggle('hidden', !state.showParams);
        elBtnToggleParams.classList.toggle('active', state.showParams);
        elBtnToggleParams.setAttribute('aria-pressed', String(state.showParams));

        elTermPanel.classList.toggle('hidden', !state.showTerminal);
        elBtnToggleTerm.classList.toggle('active', state.showTerminal);
        elBtnToggleTerm.setAttribute('aria-pressed', String(state.showTerminal));

        const bothHidden = !state.showParams && !state.showTerminal;
        elBtnToggleBoth.classList.toggle('active', bothHidden);
        elBtnToggleBoth.title = bothHidden
          ? 'Mostrar paneles (Parámetros / Terminal)'
          : 'Solo vista: ocultar ambos paneles';
      }

      elBtnToggleParams.addEventListener('click', () => {
        state.showParams = !state.showParams;
        syncPanelsVisibility();
      });

      elBtnCloseParams.addEventListener('click', () => {
        state.showParams = false;
        syncPanelsVisibility();
      });

      elBtnToggleTerm.addEventListener('click', () => {
        state.showTerminal = !state.showTerminal;
        syncPanelsVisibility();
      });

      elBtnCloseTerm.addEventListener('click', () => {
        state.showTerminal = false;
        syncPanelsVisibility();
      });

      elBtnToggleBoth.addEventListener('click', () => {
        if (state.showParams || state.showTerminal) {
          state.lastPanelsState = {
            params: state.showParams,
            terminal: state.showTerminal,
          };
          state.showParams = false;
          state.showTerminal = false;
        } else {
          const hadAny = state.lastPanelsState.params || state.lastPanelsState.terminal;
          state.showParams = hadAny ? state.lastPanelsState.params : true;
          state.showTerminal = hadAny ? state.lastPanelsState.terminal : true;
        }
        syncPanelsVisibility();
      });

      document.getElementById('btn-reset-props').addEventListener('click', () => {
        for (const p of state.params) {
          state.values[p.name] = p.initialValue;
        }
        renderParamsList();
        syncAllPropsToIframe();
      });

      document.getElementById('btn-add-prop').addEventListener('click', () => {
        const nameInput = document.getElementById('custom-prop-name');
        const kindSelect = document.getElementById('custom-prop-kind');
        const name = nameInput.value.trim();
        if (!name) return;
        const kind = kindSelect.value;
        const existing = state.params.find((p) => p.name === name);
        if (!existing) {
          const initialValue = kind === 'boolean' ? false : kind === 'json' ? '{}' : kind === 'number' ? '0' : '';
          state.params.push({
            name,
            attributeName: kind === 'json' ? undefined : name.toLowerCase(),
            type: kind === 'json' ? 'json (manual)' : kind + ' (manual)',
            inputKind: kind,
            initialValue,
            source: 'decorator',
          });
          state.values[name] = initialValue;
          renderParamsList();
        }
        nameInput.value = '';
      });

      // Terminal filters & actions
      document.querySelectorAll('.term-filter').forEach((btn) => {
        btn.addEventListener('click', () => {
          state.termFilter = btn.getAttribute('data-filter');
          document.querySelectorAll('.term-filter').forEach((b) =>
            b.classList.toggle('active', b === btn)
          );
          renderTerminalLogs();
        });
      });

      document.getElementById('btn-clear-term').addEventListener('click', () => {
        state.logs = [];
        elTermOutput.innerHTML = '';
      });

      elTermInput.addEventListener('keydown', (e) => {
        if (e.key !== 'Enter') return;
        const cmd = elTermInput.value.trim();
        if (!cmd) return;
        elTermInput.value = '';

        const now = new Date().toLocaleTimeString();
        pushLog({ level: 'info', source: 'repl', message: '> ' + cmd, timestamp: now });

        if (cmd === 'clear') {
          state.logs = [];
          elTermOutput.innerHTML = '';
          return;
        }
        if (cmd === 'help') {
          pushLog({
            level: 'info',
            source: 'preview',
            message: 'Comandos: clear, reload, restart, reinstall, props | O escribe JS usando $el (ej: $el.tagName)',
            timestamp: now,
          });
          return;
        }
        if (cmd === 'reload') {
          if (state.url) elIframe.src = state.url + '?t=' + Date.now();
          return;
        }
        if (cmd === 'restart') {
          vscode.postMessage({ type: 'preview:restart' });
          return;
        }
        if (cmd === 'reinstall') {
          vscode.postMessage({ type: 'preview:reinstall' });
          return;
        }
        if (cmd === 'props') {
          pushLog({
            level: 'info',
            source: 'preview',
            message: JSON.stringify(state.values, null, 2),
            timestamp: now,
          });
          return;
        }

        postToIframe({ type: 'lit-preview:eval', code: cmd });
      });

      // Vertical drag resizer for terminal panel
      const resizer = document.getElementById('terminal-resizer');
      let dragging = false;
      resizer.addEventListener('mousedown', (e) => {
        dragging = true;
        e.preventDefault();
      });
      window.addEventListener('mousemove', (e) => {
        if (!dragging) return;
        const newHeight = Math.max(90, Math.min(window.innerHeight * 0.6, window.innerHeight - e.clientY));
        elTermPanel.style.height = newHeight + 'px';
      });
      window.addEventListener('mouseup', () => {
        dragging = false;
      });

      // Messages coming from the VS Code extension host OR the Vite iframe
      window.addEventListener('message', (event) => {
        const msg = event.data;
        if (!msg || typeof msg !== 'object') return;

        // From iframe bridge
        if (msg.type === 'lit-preview:log') {
          pushLog({
            level: msg.level || 'info',
            source: msg.source || 'console',
            message: msg.message || '',
            timestamp: msg.timestamp || new Date().toLocaleTimeString(),
          });
          return;
        }

        if (msg.type === 'lit-preview:runtime-ready') {
          if (Array.isArray(msg.runtimeProps)) {
            let added = false;
            for (const rp of msg.runtimeProps) {
              const existing = state.params.find((p) => p.name === rp.name);
              if (!existing) {
                const initVal =
                  rp.runtimeValue !== undefined
                    ? rp.runtimeValue
                    : rp.inputKind === 'boolean'
                      ? false
                      : rp.inputKind === 'json'
                        ? '{}'
                        : '';
                state.params.push({
                  name: rp.name,
                  attributeName: rp.attributeName,
                  type: rp.inputKind + ' (runtime)',
                  inputKind: rp.inputKind,
                  initialValue: initVal,
                  source: 'static-properties',
                });
                state.values[rp.name] = initVal;
                added = true;
              }
            }
            if (added) renderParamsList();
          }
          syncAllPropsToIframe();
          return;
        }

        // From extension host
        switch (msg.type) {
          case 'host:status': {
            elStatusDot.className = 'status-dot ' + (msg.status || '');
            if (msg.tagName) {
              state.tagName = msg.tagName;
              elTagLabel.textContent = '<' + msg.tagName + '>';
            }
            if (msg.tooltip) {
              elTagPill.title = msg.tooltip;
            }
            if (msg.status === 'loading') {
              elOverlay.classList.remove('hidden');
              elOverlayTitle.textContent = msg.title || 'Iniciando preview…';
              elOverlaySub.textContent = msg.subtitle || '';
            } else if (msg.status === 'error') {
              elOverlay.classList.remove('hidden');
              elOverlayTitle.textContent = msg.title || 'Error en el preview';
              elOverlaySub.textContent = msg.subtitle || 'Revisa la terminal inferior para ver los detalles.';
            } else if (msg.status === 'ready') {
              elOverlay.classList.add('hidden');
            }
            break;
          }

          case 'host:load-component': {
            state.url = msg.url || '';
            state.tagName = msg.tagName || '';
            state.filePath = msg.filePath || '';
            state.events = Array.isArray(msg.events) ? msg.events : [];
            state.params = Array.isArray(msg.params) ? msg.params : [];
            state.styleLayers = Array.isArray(msg.styleLayers) ? msg.styleLayers : [];
            state.activeHostAttrs =
              msg.activeHostAttrs && typeof msg.activeHostAttrs === 'object'
                ? { ...msg.activeHostAttrs }
                : {};
            state.values = {};
            for (const p of state.params) {
              state.values[p.name] = p.initialValue;
            }
            elTagLabel.textContent = '<' + state.tagName + '>';
            elTagPill.title = msg.tooltip || state.filePath;
            renderParamsList();
            renderStyleLayersMenu();
            if (state.url) {
              elIframe.src = state.url + '?t=' + Date.now();
            }
            elStatusDot.className = 'status-dot ready';
            elOverlay.classList.add('hidden');
            break;
          }

          case 'host:style-layers': {
            state.styleLayers = Array.isArray(msg.layers) ? msg.layers : [];
            if (msg.activeHostAttrs && typeof msg.activeHostAttrs === 'object') {
              state.activeHostAttrs = { ...msg.activeHostAttrs };
            }
            renderStyleLayersMenu();
            syncStyleLayersToIframe();
            break;
          }

          case 'host:update-params': {
            const incoming = Array.isArray(msg.params) ? msg.params : [];
            state.events = Array.isArray(msg.events) ? msg.events : state.events;
            const prevValues = { ...state.values };
            state.params = incoming;
            state.values = {};
            for (const p of state.params) {
              state.values[p.name] =
                Object.prototype.hasOwnProperty.call(prevValues, p.name)
                  ? prevValues[p.name]
                  : p.initialValue;
            }
            renderParamsList();
            syncAllPropsToIframe();
            break;
          }

          case 'host:log': {
            pushLog({
              level: msg.level || 'info',
              source: msg.source || 'preview',
              message: msg.message || '',
              timestamp: msg.timestamp || new Date().toLocaleTimeString(),
            });
            break;
          }
        }
      });

      // Initialize UI state
      syncPanelsVisibility();
      if (PRESETS[state.preset]) {
        state.width = PRESETS[state.preset].width;
        state.height = PRESETS[state.preset].height;
      }
      applyViewport();
      vscode.postMessage({ type: 'preview:webview-ready' });
    })();
  </script>
</body>
</html>`;
}
