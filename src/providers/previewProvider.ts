import { type ChildProcess, spawn } from 'node:child_process';
import fs from 'node:fs';
import http from 'node:http';
import net from 'node:net';
import path from 'node:path';
import * as vscode from 'vscode';
import {
  type PreparedPreviewSession,
  type PreviewStyleLayer,
  PreviewTempWorkspace,
  analyzeComponentForPreview,
  extractHostAttributePresets,
} from '../core/previewCore.ts';
import { buildPreviewWebviewHtml } from './previewWebviewHtml.ts';

function stripAnsi(input: string): string {
  // eslint-disable-next-line no-control-regex
  return input.replace(/\x1B\[[0-9;?]*[ -/]*[@-~]/g, '');
}

function getFreePort(): Promise<number> {
  return new Promise((resolve, reject) => {
    const server = net.createServer();
    server.unref();
    server.on('error', reject);
    server.listen(0, '127.0.0.1', () => {
      const addr = server.address();
      if (!addr || typeof addr === 'string') {
        server.close(() => reject(new Error('No se pudo asignar un puerto libre.')));
        return;
      }
      const { port } = addr;
      server.close((err) => (err ? reject(err) : resolve(port)));
    });
  });
}

function waitForHttpReady(port: number, timeoutMs: number, isAborted: () => boolean): Promise<void> {
  const started = Date.now();
  return new Promise((resolve, reject) => {
    const attempt = () => {
      if (isAborted()) {
        reject(new Error('Preview cancelado.'));
        return;
      }
      if (Date.now() - started > timeoutMs) {
        reject(new Error(`Tiempo de espera agotado esperando a Vite en 127.0.0.1:${port}.`));
        return;
      }

      const req = http.get(`http://127.0.0.1:${port}/`, (res) => {
        res.resume();
        resolve();
      });
      req.on('error', () => {
        setTimeout(attempt, 180);
      });
      req.setTimeout(1000, () => {
        req.destroy();
        setTimeout(attempt, 180);
      });
    };
    attempt();
  });
}

function getNpmExecutable(): string {
  return process.platform === 'win32' ? 'npm.cmd' : 'npm';
}

interface PersistedCssLayerState {
  toggles: Record<string, boolean>;
  pinnedFiles: string[];
  hostAttrs: Record<string, boolean>;
}

const PERSISTED_CSS_STATE_KEY = 'litTemplateDx.preview.persistedCssState';

export class LitPreviewManager implements vscode.Disposable {
  private panel: vscode.WebviewPanel | null = null;
  private viteProcess: ChildProcess | null = null;
  private installProcess: ChildProcess | null = null;
  private currentPort: number | null = null;
  private currentUrl: string | null = null;
  private currentFilePath: string | null = null;
  private currentSession: PreparedPreviewSession | null = null;
  private styleLayers: PreviewStyleLayer[] = [];
  private persistedCss: PersistedCssLayerState;
  private operationSeq = 0;
  private webviewReady = false;
  private pendingMessages: unknown[] = [];
  private readonly disposables: vscode.Disposable[] = [];

  constructor(private readonly context: vscode.ExtensionContext) {
    const saved = context.workspaceState.get<Partial<PersistedCssLayerState>>(
      PERSISTED_CSS_STATE_KEY
    );
    this.persistedCss = {
      toggles: { ...(saved?.toggles ?? {}) },
      pinnedFiles: Array.isArray(saved?.pinnedFiles) ? [...saved.pinnedFiles] : [],
      hostAttrs: { ...(saved?.hostAttrs ?? {}) },
    };

    this.disposables.push(
      vscode.workspace.onDidSaveTextDocument((doc) => {
        if (!this.panel) return;
        const savedPath = path.resolve(doc.uri.fsPath);
        if (this.currentFilePath && savedPath === path.resolve(this.currentFilePath)) {
          this.refreshParamsFromSavedDocument(doc);
          return;
        }
        const matchedLayer = this.styleLayers.find((l) => path.resolve(l.filePath) === savedPath);
        if (matchedLayer) {
          matchedLayer.hostAttrs = extractHostAttributePresets(doc.getText());
          this.pushStyleLayersToWebview();
          this.logToTerminal('preview', `Capa CSS actualizada en vivo: ${matchedLayer.label}`, 'info');
        }
      })
    );
  }

  private savePersistedCssState(): void {
    void this.context.workspaceState.update(PERSISTED_CSS_STATE_KEY, this.persistedCss);
  }

  private mergePersistedCssLayers(
    discovered: PreviewStyleLayer[],
    mountRoot: string
  ): PreviewStyleLayer[] {
    const merged: PreviewStyleLayer[] = [];
    const seen = new Set<string>();

    // 1. Discovered layers in the current component's mount root, honoring persisted toggles
    for (const layer of discovered) {
      const absPath = path.resolve(layer.filePath);
      seen.add(absPath);
      const hasExplicitToggle = Object.prototype.hasOwnProperty.call(
        this.persistedCss.toggles,
        absPath
      );
      merged.push({
        ...layer,
        enabled: hasExplicitToggle ? Boolean(this.persistedCss.toggles[absPath]) : layer.enabled,
      });
    }

    // 2. Persisted pinned/external CSS files selected by the user on previous components
    const validPinned: string[] = [];
    for (const pinnedPath of this.persistedCss.pinnedFiles) {
      const absPath = path.resolve(pinnedPath);
      if (!fs.existsSync(absPath)) continue;
      validPinned.push(absPath);
      if (seen.has(absPath)) continue;
      seen.add(absPath);

      let cssText = '';
      try {
        cssText = fs.readFileSync(absPath, 'utf8');
      } catch {
        continue;
      }

      const relPath = path.relative(mountRoot, absPath).replace(/\\/g, '/');
      const enabled = Object.prototype.hasOwnProperty.call(this.persistedCss.toggles, absPath)
        ? Boolean(this.persistedCss.toggles[absPath])
        : true;

      merged.push({
        id: `layer:${absPath}`,
        label: path.basename(absPath),
        relPath: relPath.startsWith('..') ? absPath : relPath,
        filePath: absPath,
        kind: 'external',
        enabled,
        autoDetected: false,
        hostAttrs: extractHostAttributePresets(cssText),
      });
    }

    if (validPinned.length !== this.persistedCss.pinnedFiles.length) {
      this.persistedCss.pinnedFiles = validPinned;
      this.savePersistedCssState();
    }

    return merged;
  }

  private buildStyleLayersPayload(): Array<PreviewStyleLayer & { css: string }> {
    return this.styleLayers.map((layer) => {
      let css = '';
      if (layer.enabled) {
        try {
          const openDoc = vscode.workspace.textDocuments.find(
            (d) => path.resolve(d.uri.fsPath) === path.resolve(layer.filePath)
          );
          css = openDoc ? openDoc.getText() : fs.readFileSync(layer.filePath, 'utf8');
          layer.hostAttrs = extractHostAttributePresets(css);
        } catch {
          css = '';
        }
      }
      return { ...layer, css };
    });
  }

  private pushStyleLayersToWebview(): void {
    this.postMessage({
      type: 'host:style-layers',
      layers: this.buildStyleLayersPayload(),
      activeHostAttrs: { ...this.persistedCss.hostAttrs },
    });
  }

  private async pickExternalCssLayers(): Promise<void> {
    const defaultDir = this.currentSession?.mountTarget.targetDir
      ?? (this.currentFilePath ? path.dirname(this.currentFilePath) : undefined);
    const picked = await vscode.window.showOpenDialog({
      canSelectFiles: true,
      canSelectFolders: false,
      canSelectMany: true,
      defaultUri: defaultDir ? vscode.Uri.file(defaultDir) : undefined,
      openLabel: 'Aplicar como capa CSS',
      title: 'Seleccionar hoja(s) de estilos CSS como capa del componente',
      filters: {
        'Hojas de estilo CSS': ['css'],
      },
    });
    if (!picked || picked.length === 0) return;

    for (const uri of picked) {
      const absPath = path.resolve(uri.fsPath);
      this.persistedCss.toggles[absPath] = true;
      if (!this.persistedCss.pinnedFiles.includes(absPath)) {
        this.persistedCss.pinnedFiles.push(absPath);
      }

      const existing = this.styleLayers.find((l) => path.resolve(l.filePath) === absPath);
      if (existing) {
        existing.enabled = true;
        continue;
      }

      let cssText = '';
      try {
        cssText = fs.readFileSync(absPath, 'utf8');
      } catch {
        continue;
      }

      const relPath = this.currentSession
        ? path.relative(this.currentSession.mountTarget.targetDir, absPath).replace(/\\/g, '/')
        : path.basename(absPath);

      this.styleLayers.push({
        id: `layer:${absPath}`,
        label: path.basename(absPath),
        relPath: relPath.startsWith('..') ? absPath : relPath,
        filePath: absPath,
        kind: 'external',
        enabled: true,
        autoDetected: false,
        hostAttrs: extractHostAttributePresets(cssText),
      });
      this.logToTerminal('preview', `Capa CSS externa aplicada y guardada: ${path.basename(absPath)}`, 'info');
    }

    this.savePersistedCssState();
    this.pushStyleLayersToWebview();
  }

  private getTemplatesDir(): string {
    return path.join(this.context.extensionPath, 'templates', 'vite-lit');
  }

  private createWorkspace(): PreviewTempWorkspace {
    const customDir = vscode.workspace
      .getConfiguration('litTemplateDx')
      .get<string>('preview.tempDir', '')
      .trim();
    return new PreviewTempWorkspace(customDir || undefined);
  }

  private postMessage(msg: unknown): void {
    if (!this.panel) return;
    if (!this.webviewReady) {
      this.pendingMessages.push(msg);
      return;
    }
    void this.panel.webview.postMessage(msg);
  }

  private flushPendingMessages(): void {
    if (!this.panel || !this.webviewReady) return;
    while (this.pendingMessages.length > 0) {
      const next = this.pendingMessages.shift();
      void this.panel.webview.postMessage(next);
    }
  }

  private logToTerminal(
    source: 'preview' | 'npm' | 'vite' | 'runtime',
    message: string,
    level: 'info' | 'warn' | 'error' = 'info'
  ): void {
    const cleaned = stripAnsi(message).replace(/\r/g, '');
    const lines = cleaned.split('\n').filter((line) => line.trim().length > 0);
    const timestamp = new Date().toLocaleTimeString();
    for (const line of lines) {
      this.postMessage({
        type: 'host:log',
        source,
        level,
        message: line,
        timestamp,
      });
    }
  }

  private ensurePanel(): vscode.WebviewPanel {
    if (this.panel) {
      this.panel.reveal(vscode.ViewColumn.Beside, true);
      return this.panel;
    }

    const cfg = vscode.workspace.getConfiguration('litTemplateDx');
    const showTerminal = cfg.get<boolean>('preview.showTerminalOnStart', false);
    const showParams = cfg.get<boolean>('preview.showParamsOnStart', false);
    const defaultViewport = cfg.get<'full' | 'desktop' | 'tablet' | 'mobile'>(
      'preview.defaultViewport',
      'full'
    );

    const panel = vscode.window.createWebviewPanel(
      'litTemplateDx.componentPreview',
      'Lit Preview',
      { viewColumn: vscode.ViewColumn.Beside, preserveFocus: false },
      {
        enableScripts: true,
        retainContextWhenHidden: true,
      }
    );

    this.webviewReady = false;
    this.pendingMessages = [];
    panel.webview.html = buildPreviewWebviewHtml({ showTerminal, showParams, defaultViewport });

    panel.webview.onDidReceiveMessage((msg) => {
      if (!msg || typeof msg !== 'object') return;
      switch (msg.type) {
        case 'preview:webview-ready':
          this.webviewReady = true;
          this.flushPendingMessages();
          break;
        case 'preview:restart':
          if (this.currentFilePath) {
            void this.openPreview(vscode.Uri.file(this.currentFilePath));
          }
          break;
        case 'preview:reinstall':
          if (this.currentFilePath) {
            void this.openPreview(vscode.Uri.file(this.currentFilePath), true);
          }
          break;
        case 'preview:open-external':
          if (this.currentUrl) {
            void vscode.env.openExternal(vscode.Uri.parse(this.currentUrl));
          }
          break;
        case 'preview:toggle-css-layer': {
          const targetLayer = this.styleLayers.find((l) => l.id === msg.id);
          if (targetLayer) {
            const absPath = path.resolve(targetLayer.filePath);
            targetLayer.enabled = Boolean(msg.enabled);
            this.persistedCss.toggles[absPath] = targetLayer.enabled;
            if (targetLayer.enabled) {
              if (!this.persistedCss.pinnedFiles.includes(absPath)) {
                this.persistedCss.pinnedFiles.push(absPath);
              }
            } else {
              this.persistedCss.pinnedFiles = this.persistedCss.pinnedFiles.filter(
                (p) => path.resolve(p) !== absPath
              );
            }
            this.savePersistedCssState();
            this.pushStyleLayersToWebview();
            this.logToTerminal(
              'preview',
              `Capa CSS ${targetLayer.enabled ? 'activada' : 'desactivada'}: ${targetLayer.label}`,
              'info'
            );
          }
          break;
        }
        case 'preview:remove-css-layer': {
          const idx = this.styleLayers.findIndex((l) => l.id === msg.id && l.kind === 'external');
          if (idx >= 0) {
            const [removed] = this.styleLayers.splice(idx, 1);
            const absPath = path.resolve(removed.filePath);
            delete this.persistedCss.toggles[absPath];
            this.persistedCss.pinnedFiles = this.persistedCss.pinnedFiles.filter(
              (p) => path.resolve(p) !== absPath
            );
            this.savePersistedCssState();
            this.pushStyleLayersToWebview();
            this.logToTerminal('preview', `Capa CSS eliminada: ${removed.label}`, 'info');
          }
          break;
        }
        case 'preview:clear-persisted-css': {
          this.persistedCss = { toggles: {}, pinnedFiles: [], hostAttrs: {} };
          this.savePersistedCssState();
          if (this.currentSession) {
            this.styleLayers = this.currentSession.styleLayers.map((l) => ({ ...l }));
          } else {
            this.styleLayers = [];
          }
          this.pushStyleLayersToWebview();
          this.logToTerminal('preview', 'Selección persistente de capas CSS restablecida.', 'info');
          break;
        }
        case 'preview:set-host-attrs': {
          if (msg.activeHostAttrs && typeof msg.activeHostAttrs === 'object') {
            this.persistedCss.hostAttrs = { ...msg.activeHostAttrs };
            this.savePersistedCssState();
          }
          break;
        }
        case 'preview:pick-css-layer':
          void this.pickExternalCssLayers();
          break;
      }
    });

    panel.onDidDispose(() => {
      this.panel = null;
      this.webviewReady = false;
      this.pendingMessages = [];
      this.currentFilePath = null;
      this.currentSession = null;
      this.currentUrl = null;
      this.stopChildProcesses();
      try {
        this.createWorkspace().resetToBaseCopy();
      } catch {
        // Ignore cleanup errors on dispose
      }
    });

    this.panel = panel;
    return panel;
  }

  private stopChildProcesses(): void {
    if (this.installProcess && !this.installProcess.killed) {
      try {
        this.installProcess.kill();
      } catch {
        // Ignore
      }
    }
    this.installProcess = null;

    if (this.viteProcess && !this.viteProcess.killed) {
      try {
        this.viteProcess.kill();
      } catch {
        // Ignore
      }
    }
    this.viteProcess = null;
    this.currentPort = null;
  }

  private runNpmInstall(tempRoot: string, opId: number): Promise<void> {
    return new Promise((resolve, reject) => {
      const npmBin = getNpmExecutable();
      this.logToTerminal('npm', `Ejecutando "${npmBin} install" en ${tempRoot}…`, 'info');

      const child = spawn(npmBin, ['install', '--no-audit', '--no-fund'], {
        cwd: tempRoot,
        env: { ...process.env },
        shell: process.platform === 'win32',
      });
      this.installProcess = child;

      child.stdout?.on('data', (chunk: Buffer) => {
        if (opId !== this.operationSeq) return;
        this.logToTerminal('npm', chunk.toString('utf8'), 'info');
      });

      child.stderr?.on('data', (chunk: Buffer) => {
        if (opId !== this.operationSeq) return;
        const text = chunk.toString('utf8');
        const level = /\bERR!/i.test(text) ? 'error' : 'warn';
        this.logToTerminal('npm', text, level);
      });

      child.on('error', (err) => {
        if (this.installProcess === child) this.installProcess = null;
        reject(new Error(`No se pudo ejecutar npm (${err.message}). Verifica que Node.js/npm estén instalados en PATH.`));
      });

      child.on('close', (code) => {
        if (this.installProcess === child) this.installProcess = null;
        if (opId !== this.operationSeq) {
          reject(new Error('Preview cancelado.'));
          return;
        }
        if (code === 0) {
          this.logToTerminal('npm', 'Dependencias vite + lit instaladas correctamente.', 'info');
          resolve();
        } else {
          reject(new Error(`npm install finalizó con código ${code ?? 'desconocido'}.`));
        }
      });
    });
  }

  private startViteServer(tempRoot: string, port: number, opId: number): Promise<void> {
    return new Promise((resolve, reject) => {
      const viteBinJs = path.join(tempRoot, 'node_modules', 'vite', 'bin', 'vite.js');
      const useDirectNode = fs.existsSync(viteBinJs);
      const bin = useDirectNode ? (process.platform === 'win32' ? 'node.exe' : 'node') : getNpmExecutable();
      const args = useDirectNode
        ? [viteBinJs, '--host', '127.0.0.1', '--port', String(port), '--strictPort']
        : ['run', 'dev', '--', '--host', '127.0.0.1', '--port', String(port), '--strictPort'];

      this.logToTerminal('vite', `Iniciando Vite en http://127.0.0.1:${port}/ …`, 'info');

      const child = spawn(bin, args, {
        cwd: tempRoot,
        env: { ...process.env },
        shell: !useDirectNode && process.platform === 'win32',
      });
      this.viteProcess = child;
      this.currentPort = port;

      let settled = false;
      const fail = (err: Error) => {
        if (settled) return;
        settled = true;
        reject(err);
      };
      const succeed = () => {
        if (settled) return;
        settled = true;
        resolve();
      };

      child.stdout?.on('data', (chunk: Buffer) => {
        if (opId !== this.operationSeq) return;
        const text = chunk.toString('utf8');
        this.logToTerminal('vite', text, 'info');
        if (/Local:\s*https?:\/\//i.test(stripAnsi(text))) {
          succeed();
        }
      });

      child.stderr?.on('data', (chunk: Buffer) => {
        if (opId !== this.operationSeq) return;
        const text = chunk.toString('utf8');
        const level = /\berror\b/i.test(text) ? 'error' : 'warn';
        this.logToTerminal('vite', text, level);
      });

      child.on('error', (err) => {
        if (this.viteProcess === child) this.viteProcess = null;
        fail(new Error(`Error iniciando Vite: ${err.message}`));
      });

      child.on('exit', (code) => {
        if (this.viteProcess === child) this.viteProcess = null;
        if (!settled && opId === this.operationSeq) {
          fail(new Error(`El servidor Vite terminó inesperadamente (código ${code ?? 'desconocido'}).`));
        }
      });

      // Fallback HTTP readiness probe in case Vite output format varies
      void waitForHttpReady(port, 25000, () => settled || opId !== this.operationSeq)
        .then(() => succeed())
        .catch((err) => fail(err instanceof Error ? err : new Error(String(err))));
    });
  }

  private refreshParamsFromSavedDocument(doc: vscode.TextDocument): void {
    const analysis = analyzeComponentForPreview(doc.getText(), doc.uri.fsPath);
    if (this.currentSession && analysis.tagName !== this.currentSession.analysis.tagName) {
      // Tag name changed -> reload full preview so index.html updates the tag
      void this.openPreview(doc.uri);
      return;
    }
    this.postMessage({
      type: 'host:update-params',
      params: analysis.params,
      events: analysis.events,
    });
  }

  /**
   * Opens (or reuses) the singleton Lit Component Preview panel for the given file URI
   * or Explorer tree item containing a `resourceUri`.
   */
  public async openPreview(
    target?: vscode.Uri | { resourceUri?: vscode.Uri },
    forceReinstall = false
  ): Promise<void> {
    const resolvedUri =
      target instanceof vscode.Uri
        ? target
        : target && typeof target === 'object' && target.resourceUri instanceof vscode.Uri
          ? target.resourceUri
          : undefined;
    const uri = resolvedUri ?? vscode.window.activeTextEditor?.document.uri;
    if (!uri || uri.scheme !== 'file') {
      vscode.window.showWarningMessage(
        'Lit Template DX: Selecciona un archivo de componente Lit (.ts, .tsx, .js o .jsx) para previsualizar.'
      );
      return;
    }

    const filePath = path.resolve(uri.fsPath);
    if (!/\.(?:ts|tsx|js|jsx)$/.test(filePath) || filePath.endsWith('.d.ts')) {
      vscode.window.showWarningMessage(
        'Lit Template DX: La vista previa solo está disponible para archivos .ts, .tsx, .js o .jsx.'
      );
      return;
    }

    if (!fs.existsSync(filePath)) {
      vscode.window.showErrorMessage(`Lit Template DX: No se encontró el archivo ${filePath}.`);
      return;
    }

    const templatesDir = this.getTemplatesDir();
    if (!fs.existsSync(path.join(templatesDir, 'package.json'))) {
      vscode.window.showErrorMessage(
        `Lit Template DX: No se encontró la plantilla interna Vite-Lit en ${templatesDir}.`
      );
      return;
    }

    const opId = ++this.operationSeq;
    const panel = this.ensurePanel();
    const baseName = path.basename(filePath);
    panel.title = `Preview: ${baseName}`;
    this.currentFilePath = filePath;

    // Stop previous Vite server before replacing the `src` symlink so chokidar/Vite stays clean
    this.stopChildProcesses();

    try {
      // Prefer in-memory unsaved buffer if open in VS Code, otherwise read disk
      const openDoc = vscode.workspace.textDocuments.find(
        (d) => path.resolve(d.uri.fsPath) === filePath
      );
      const sourceCode = openDoc ? openDoc.getText() : fs.readFileSync(filePath, 'utf8');

      const workspace = this.createWorkspace();
      this.postMessage({
        type: 'host:status',
        status: 'loading',
        title: `Preparando vista previa de ${baseName}…`,
        subtitle: 'Restaurando copia base y creando enlace simbólico de src en la carpeta temporal.',
      });

      const session = workspace.prepareForComponent(templatesDir, filePath, sourceCode);
      this.currentSession = session;
      this.styleLayers = this.mergePersistedCssLayers(
        session.styleLayers,
        session.mountTarget.targetDir
      );

      const mountLabel =
        session.mountTarget.mode === 'src-dir'
          ? `src → ${session.mountTarget.targetDir}`
          : session.mountTarget.mode === 'bundle-root'
            ? `src → ${session.mountTarget.targetDir} (paquete de componentes)`
            : `src → ${session.mountTarget.targetDir} (raíz inteligente)`;

      panel.title = `Preview: <${session.analysis.tagName}>`;
      this.logToTerminal(
        'preview',
        `Componente: <${session.analysis.tagName}> (${baseName}) | Enlace simbólico: ${mountLabel}`,
        'info'
      );
      this.logToTerminal(
        'preview',
        `Temp Vite-Lit: ${session.tempRoot} | Import: ${session.mountTarget.relativeImport}`,
        'info'
      );
      const autoEnabledLayers = this.styleLayers.filter((l) => l.enabled);
      if (autoEnabledLayers.length > 0) {
        this.logToTerminal(
          'preview',
          `Capa(s) CSS auto-aplicadas al componente: ${autoEnabledLayers.map((l) => l.relPath).join(', ')}`,
          'info'
        );
      }
      if (!session.analysis.isLitComponent) {
        this.logToTerminal(
          'preview',
          'Aviso: No se detectó @customElement ni extends LitElement; intentando montar de todas formas.',
          'warn'
        );
      }

      if (forceReinstall || session.needsNpmInstall) {
        this.postMessage({
          type: 'host:status',
          status: 'loading',
          tagName: session.analysis.tagName,
          tooltip: `${filePath}\n${mountLabel}`,
          title: 'Instalando dependencias Vite + Lit (npm install)…',
          subtitle: 'Solo ocurre la primera vez en la carpeta temporal. Mira la terminal integrada abajo.',
        });
        await this.runNpmInstall(session.tempRoot, opId);
        if (opId !== this.operationSeq) return;
      }

      const port = await getFreePort();
      if (opId !== this.operationSeq) return;

      this.postMessage({
        type: 'host:status',
        status: 'loading',
        tagName: session.analysis.tagName,
        tooltip: `${filePath}\n${mountLabel}`,
        title: `Levantando servidor Vite para <${session.analysis.tagName}>…`,
        subtitle: `Puerto local 127.0.0.1:${port}`,
      });

      await this.startViteServer(session.tempRoot, port, opId);
      if (opId !== this.operationSeq) return;

      const externalUri = await vscode.env.asExternalUri(
        vscode.Uri.parse(`http://127.0.0.1:${port}/`)
      );
      const finalUrl = externalUri.toString();
      this.currentUrl = finalUrl;

      this.logToTerminal(
        'preview',
        `Vista previa lista en ${finalUrl} (${session.analysis.params.length} parámetro(s) detectado(s)).`,
        'info'
      );

      this.postMessage({
        type: 'host:load-component',
        url: finalUrl,
        tagName: session.analysis.tagName,
        filePath,
        tooltip: `${filePath}\n${mountLabel}\nTemp: ${session.tempRoot}`,
        params: session.analysis.params,
        events: session.analysis.events,
        styleLayers: this.buildStyleLayersPayload(),
        activeHostAttrs: { ...this.persistedCss.hostAttrs },
      });
    } catch (err) {
      if (opId !== this.operationSeq) return;
      const message = err instanceof Error ? err.message : String(err);
      this.logToTerminal('runtime', message, 'error');
      this.postMessage({
        type: 'host:status',
        status: 'error',
        title: 'No se pudo iniciar la vista previa',
        subtitle: message,
      });
    }
  }

  public dispose(): void {
    this.operationSeq++;
    this.stopChildProcesses();
    if (this.panel) {
      this.panel.dispose();
      this.panel = null;
    }
    try {
      this.createWorkspace().resetToBaseCopy();
    } catch {
      // Ignore cleanup errors on extension deactivation
    }
    while (this.disposables.length > 0) {
      this.disposables.pop()?.dispose();
    }
  }
}
