// Bridge between the Vite-served Lit component iframe and the VS Code Webview host.
(function initLitPreviewBridge() {
  const TARGET_ID = 'lit-preview-target';

  function safeSerialize(value, depth = 0) {
    if (depth > 3) return '[...]';
    if (value === null) return 'null';
    if (value === undefined) return 'undefined';
    if (typeof value === 'string') return value;
    if (typeof value === 'number' || typeof value === 'boolean') return String(value);
    if (value instanceof Error) return value.stack || value.message || String(value);
    if (value instanceof Event) {
      return `${value.type}${
        'detail' in value && value.detail !== undefined
          ? ' ' + safeSerialize(value.detail, depth + 1)
          : ''
      }`;
    }
    try {
      return JSON.stringify(value, null, 2);
    } catch {
      return String(value);
    }
  }

  function postToHost(payload) {
    try {
      if (window.parent && window.parent !== window) {
        window.parent.postMessage(payload, '*');
      }
    } catch {
      // Ignore cross-origin restrictions
    }
  }

  function sendConsole(level, source, message) {
    postToHost({
      type: 'lit-preview:log',
      level,
      source,
      message,
      timestamp: new Date().toLocaleTimeString(),
    });
  }

  function showInlineError(msg) {
    const box = document.getElementById('lit-preview-error');
    if (box) {
      box.style.display = 'block';
      box.textContent = msg;
    }
  }

  // Forward console methods to VS Code integrated preview terminal
  for (const level of ['log', 'info', 'warn', 'error']) {
    const original = console[level].bind(console);
    console[level] = (...args) => {
      original(...args);
      sendConsole(level, 'console', args.map((a) => safeSerialize(a)).join(' '));
    };
  }

  window.addEventListener('error', (event) => {
    const msg = event.error ? safeSerialize(event.error) : `${event.message} (${event.filename}:${event.lineno})`;
    sendConsole('error', 'runtime', msg);
    showInlineError(msg);
  });

  window.addEventListener('unhandledrejection', (event) => {
    const msg = `Unhandled Promise Rejection: ${safeSerialize(event.reason)}`;
    sendConsole('error', 'runtime', msg);
    showInlineError(msg);
  });

  function getTargetElement() {
    return document.getElementById(TARGET_ID);
  }

  function applyProp(el, msg) {
    if (!el) return;
    const { name, attributeName, value, inputKind } = msg;

    if (name === '__slot__') {
      el.innerHTML = typeof value === 'string' ? value : '';
      return;
    }

    try {
      if (inputKind === 'boolean') {
        const boolVal = Boolean(value);
        el[name] = boolVal;
        if (attributeName) {
          if (boolVal) el.setAttribute(attributeName, '');
          else el.removeAttribute(attributeName);
        }
      } else if (inputKind === 'number') {
        const num = value === '' || value === null || value === undefined ? undefined : Number(value);
        el[name] = Number.isNaN(num) ? value : num;
        if (attributeName && num !== undefined && !Number.isNaN(num)) {
          el.setAttribute(attributeName, String(num));
        }
      } else if (inputKind === 'json') {
        const parsed = typeof value === 'string' ? JSON.parse(value) : value;
        el[name] = parsed;
      } else {
        // Plain text
        el[name] = value;
        if (attributeName) {
          if (value === undefined || value === null) {
            el.removeAttribute(attributeName);
          } else {
            el.setAttribute(attributeName, String(value));
          }
        }
      }

      if (typeof el.requestUpdate === 'function') {
        el.requestUpdate();
      }
    } catch (err) {
      sendConsole('error', 'props', `Error aplicando "${name}": ${safeSerialize(err)}`);
    }
  }

  const attachedEvents = new Set();

  function attachEventListeners(el, eventNames) {
    if (!el || !Array.isArray(eventNames)) return;
    for (const evName of eventNames) {
      if (!evName || attachedEvents.has(evName)) continue;
      attachedEvents.add(evName);
      el.addEventListener(evName, (ev) => {
        const detail = 'detail' in ev && ev.detail !== undefined ? safeSerialize(ev.detail) : '(sin detail)';
        sendConsole('info', 'event', `@${evName} → ${detail}`);
      });
    }
  }

  function inspectRuntimeProperties(el) {
    if (!el) return [];
    const results = [];
    const ctor = el.constructor;
    const propMap = ctor && ctor.elementProperties;
    if (propMap && typeof propMap.forEach === 'function') {
      propMap.forEach((options, key) => {
        if (typeof key !== 'string' || options?.state) return;
        const currentVal = el[key];
        const optType = options?.type;
        let inferredKind = 'text';
        if (optType === Boolean || typeof currentVal === 'boolean') {
          inferredKind = 'boolean';
        } else if (optType === Number || typeof currentVal === 'number') {
          inferredKind = 'number';
        } else if (
          optType === Object ||
          optType === Array ||
          (currentVal !== null && typeof currentVal === 'object')
        ) {
          inferredKind = 'json';
        }
        let serializedCurrent;
        if (currentVal !== undefined) {
          if (inferredKind === 'json') {
            try {
              serializedCurrent = JSON.stringify(currentVal, null, 2);
            } catch {
              serializedCurrent = '{}';
            }
          } else {
            serializedCurrent = currentVal;
          }
        }
        results.push({
          name: key,
          attributeName:
            options?.attribute === false
              ? undefined
              : typeof options?.attribute === 'string'
                ? options.attribute
                : key.toLowerCase(),
          inputKind: inferredKind,
          runtimeValue: serializedCurrent,
        });
      });
    }
    return results;
  }

  // Style layer injection directly into the component's Shadow DOM (adoptedStyleSheets)
  // so `:host`, `:host([...])`, `--custom-props`, and inner selectors behave as native component styles.
  const baseShadowSheetsMap = new WeakMap();
  const shadowLayerSheetCache = new Map();
  let lastStyleLayers = [];

  function rewriteHostForLightDom(cssText) {
    return cssText
      .replace(/:host\s*\(([^)]+)\)/g, '#lit-preview-target$1')
      .replace(/:host\b/g, '#lit-preview-target');
  }

  function applyStyleLayers(el, layers) {
    lastStyleLayers = Array.isArray(layers) ? layers : [];
    const activeLayers = lastStyleLayers.filter((l) => l && l.enabled && typeof l.css === 'string');

    // Clean previous Light DOM / :root mirrored style tags
    document.querySelectorAll('style[data-lit-preview-layer]').forEach((node) => node.remove());

    if (!el) return;

    const sr = el.shadowRoot;
    if (sr && 'adoptedStyleSheets' in sr && typeof CSSStyleSheet !== 'undefined') {
      if (!baseShadowSheetsMap.has(sr)) {
        baseShadowSheetsMap.set(sr, Array.from(sr.adoptedStyleSheets || []));
      }
      const baseSheets = baseShadowSheetsMap.get(sr) || [];
      const injectedSheets = [];

      for (const layer of activeLayers) {
        try {
          let sheet = shadowLayerSheetCache.get(layer.id);
          if (!sheet) {
            sheet = new CSSStyleSheet();
            shadowLayerSheetCache.set(layer.id, sheet);
          }
          sheet.replaceSync(layer.css);
          injectedSheets.push(sheet);
        } catch (err) {
          sendConsole('warn', 'props', `No se pudo aplicar capa CSS "${layer.label}": ${safeSerialize(err)}`);
        }

        // If the stylesheet also declares `:root` variables, mirror those into document.head
        if (/:root\b/.test(layer.css)) {
          const styleEl = document.createElement('style');
          styleEl.setAttribute('data-lit-preview-layer', layer.id);
          styleEl.textContent = layer.css;
          document.head.appendChild(styleEl);
        }
      }

      // Apply token layers BEFORE base component styles so component rules can override defaults,
      // and local/external override layers AFTER base styles so manual overrides win!
      const tokenSheets = [];
      const overrideSheets = [];
      for (let i = 0; i < activeLayers.length; i++) {
        const sheet = injectedSheets[i];
        if (!sheet) continue;
        if (activeLayers[i].kind === 'tokens') {
          tokenSheets.push(sheet);
        } else {
          overrideSheets.push(sheet);
        }
      }

      sr.adoptedStyleSheets = [...tokenSheets, ...baseSheets, ...overrideSheets];
    } else {
      // Fallback for Light DOM Lit components (`createRenderRoot() { return this; }`)
      for (const layer of activeLayers) {
        const styleEl = document.createElement('style');
        styleEl.setAttribute('data-lit-preview-layer', layer.id);
        styleEl.textContent = rewriteHostForLightDom(layer.css);
        document.head.appendChild(styleEl);
      }
    }
  }

  window.addEventListener('message', (event) => {
    const msg = event.data;
    if (!msg || typeof msg !== 'object') return;
    const el = getTargetElement();

    switch (msg.type) {
      case 'lit-preview:set-prop':
        applyProp(el, msg);
        break;
      case 'lit-preview:apply-all-props':
        if (Array.isArray(msg.props)) {
          for (const prop of msg.props) applyProp(el, prop);
        }
        break;
      case 'lit-preview:set-style-layers':
        applyStyleLayers(el, msg.layers);
        break;
      case 'lit-preview:set-host-attr':
        if (el && msg.attr) {
          if (msg.enabled) {
            el.setAttribute(msg.attr, msg.value ?? '');
          } else {
            el.removeAttribute(msg.attr);
          }
          if (typeof el.requestUpdate === 'function') el.requestUpdate();
        }
        break;
      case 'lit-preview:watch-events':
        attachEventListeners(el, msg.events);
        break;
      case 'lit-preview:set-canvas':
        if (msg.theme) document.body.setAttribute('data-canvas-theme', msg.theme);
        if (typeof msg.centered === 'boolean') {
          const stage = document.getElementById('lit-preview-stage');
          if (stage) stage.setAttribute('data-centered', String(msg.centered));
        }
        break;
      case 'lit-preview:eval':
        try {
          // Expose `$el` to the preview terminal REPL
          const fn = new Function('$el', `return (${msg.code});`);
          const res = fn(el);
          sendConsole('info', 'repl', safeSerialize(res));
        } catch (err) {
          sendConsole('error', 'repl', safeSerialize(err));
        }
        break;
      case 'lit-preview:ping-runtime':
        postToHost({
          type: 'lit-preview:runtime-ready',
          runtimeProps: inspectRuntimeProperties(el),
        });
        break;
    }
  });

  // Notify parent once custom element is upgraded
  async function notifyReady() {
    const el = getTargetElement();
    if (!el) return;
    const tag = el.tagName.toLowerCase();
    try {
      if (tag.includes('-')) {
        await Promise.race([
          customElements.whenDefined(tag),
          new Promise((resolve) => setTimeout(resolve, 2500)),
        ]);
      }
      if (typeof el.updateComplete?.then === 'function') {
        await Promise.race([
          el.updateComplete,
          new Promise((resolve) => setTimeout(resolve, 1000)),
        ]);
      }
    } catch {
      // Proceed even if element fails initial render
    }

    const declaredEvents = window.__LIT_PREVIEW_EVENTS__ || [];
    attachEventListeners(el, declaredEvents);

    if (lastStyleLayers.length > 0) {
      applyStyleLayers(el, lastStyleLayers);
    }

    postToHost({
      type: 'lit-preview:runtime-ready',
      tag,
      runtimeProps: inspectRuntimeProperties(el),
    });
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', () => {
      setTimeout(notifyReady, 60);
    });
  } else {
    setTimeout(notifyReady, 60);
  }
})();
