import fs from 'node:fs';
import path from 'node:path';
import * as vscode from 'vscode';
import {
  type DetectedLitComponentFile,
  detectLitComponentFile,
} from '../core/previewCore.ts';

const CANDIDATE_EXT_RX = /\.(?:ts|tsx|js|jsx)$/;
const IGNORED_PATH_SEGMENTS = /(?:^|[\\/])(?:node_modules|dist|build|out|\.git|\.nx|\.cache|coverage)(?:[\\/]|$)/;

function isCandidateComponentFilePath(filePath: string): boolean {
  if (!CANDIDATE_EXT_RX.test(filePath)) return false;
  if (
    filePath.endsWith('.d.ts') ||
    filePath.endsWith('.test.ts') ||
    filePath.endsWith('.spec.ts') ||
    filePath.endsWith('.test.js') ||
    filePath.endsWith('.spec.js')
  ) {
    return false;
  }
  if (IGNORED_PATH_SEGMENTS.test(filePath)) return false;
  return true;
}

class ComponentDetectionCache {
  private readonly cache = new Map<
    string,
    { mtimeMs: number; info: DetectedLitComponentFile | null }
  >();

  public inspect(filePath: string): DetectedLitComponentFile | null {
    if (!isCandidateComponentFilePath(filePath)) return null;

    let stat: fs.Stats;
    try {
      stat = fs.statSync(filePath);
    } catch {
      this.cache.delete(filePath);
      return null;
    }

    if (!stat.isFile() || stat.size > 512 * 1024) return null;

    const cached = this.cache.get(filePath);
    if (cached && cached.mtimeMs === stat.mtimeMs) {
      return cached.info;
    }

    try {
      const content = fs.readFileSync(filePath, 'utf8');
      const info = detectLitComponentFile(content, filePath);
      this.cache.set(filePath, { mtimeMs: stat.mtimeMs, info });
      return info;
    } catch {
      this.cache.delete(filePath);
      return null;
    }
  }

  public invalidate(filePath?: string): void {
    if (filePath) {
      this.cache.delete(filePath);
    } else {
      this.cache.clear();
    }
  }
}

export class LitComponentTreeItem extends vscode.TreeItem {
  public readonly info: DetectedLitComponentFile;

  constructor(info: DetectedLitComponentFile, relativeDir: string) {
    const uri = vscode.Uri.file(info.filePath);
    super(path.basename(info.filePath), vscode.TreeItemCollapsibleState.None);
    this.info = info;
    this.resourceUri = uri;
    this.contextValue = 'litComponentFile';
    this.description = relativeDir && relativeDir !== '.'
      ? `<${info.tagName}> · ${relativeDir}`
      : `<${info.tagName}>`;
    this.tooltip = new vscode.MarkdownString(
      `**\`<${info.tagName}>\`**${info.className ? ` (\`${info.className}\`)` : ''}\n\n` +
        `\`${vscode.workspace.asRelativePath(uri, false)}\`\n\n` +
        `Haz clic en el icono de ventanita para abrir la vista previa aislada.`
    );
    this.command = {
      command: 'vscode.open',
      title: 'Abrir archivo',
      arguments: [uri],
    };
  }
}

/**
 * Adds a subtle window badge (`◫`) and tooltip to detected Lit component files
 * directly inside VS Code's native File Explorer.
 */
export class LitComponentDecorationProvider
  implements vscode.FileDecorationProvider, vscode.Disposable
{
  private readonly _onDidChangeFileDecorations = new vscode.EventEmitter<
    vscode.Uri | vscode.Uri[] | undefined
  >();
  public readonly onDidChangeFileDecorations = this._onDidChangeFileDecorations.event;

  constructor(private readonly detectionCache: ComponentDetectionCache) {}

  public provideFileDecoration(uri: vscode.Uri): vscode.FileDecoration | undefined {
    if (uri.scheme !== 'file') return undefined;
    const enabled = vscode.workspace
      .getConfiguration('litTemplateDx')
      .get<boolean>('explorerComponentDecorations', true);
    if (!enabled) return undefined;

    const info = this.detectionCache.inspect(uri.fsPath);
    if (!info) return undefined;

    return new vscode.FileDecoration(
      '◫',
      `Componente Lit <${info.tagName}> — Clic derecho para abrir Vista previa`,
      new vscode.ThemeColor('charts.blue')
    );
  }

  public refresh(uri?: vscode.Uri): void {
    if (uri) {
      this.detectionCache.invalidate(uri.fsPath);
      this._onDidChangeFileDecorations.fire(uri);
    } else {
      this.detectionCache.invalidate();
      this._onDidChangeFileDecorations.fire(undefined);
    }
  }

  public dispose(): void {
    this._onDidChangeFileDecorations.dispose();
  }
}

/**
 * Contributes the "Lit Components" section inside the VS Code Explorer sidebar,
 * showing every detected Lit component file with a 1-click inline preview window icon.
 */
export class LitComponentsExplorerProvider
  implements vscode.TreeDataProvider<LitComponentTreeItem>, vscode.Disposable
{
  private readonly _onDidChangeTreeData = new vscode.EventEmitter<
    LitComponentTreeItem | undefined | void
  >();
  public readonly onDidChangeTreeData = this._onDidChangeTreeData.event;

  public readonly decorationProvider: LitComponentDecorationProvider;
  private readonly detectionCache = new ComponentDetectionCache();
  private readonly disposables: vscode.Disposable[] = [];
  private debounceTimer: ReturnType<typeof setTimeout> | null = null;

  constructor() {
    this.decorationProvider = new LitComponentDecorationProvider(this.detectionCache);

    const watcher = vscode.workspace.createFileSystemWatcher('**/*.{ts,tsx,js,jsx}');
    const onFsEvent = (uri: vscode.Uri) => {
      if (!isCandidateComponentFilePath(uri.fsPath)) return;
      this.decorationProvider.refresh(uri);
      this.scheduleTreeRefresh();
    };

    this.disposables.push(
      this.decorationProvider,
      watcher,
      watcher.onDidCreate(onFsEvent),
      watcher.onDidChange(onFsEvent),
      watcher.onDidDelete(onFsEvent),
      vscode.workspace.onDidSaveTextDocument((doc) => {
        if (doc.uri.scheme === 'file' && isCandidateComponentFilePath(doc.uri.fsPath)) {
          onFsEvent(doc.uri);
        }
      }),
      vscode.workspace.onDidChangeConfiguration((e) => {
        if (e.affectsConfiguration('litTemplateDx.explorerComponentDecorations')) {
          this.decorationProvider.refresh();
        }
      })
    );
  }

  private scheduleTreeRefresh(): void {
    if (this.debounceTimer) clearTimeout(this.debounceTimer);
    this.debounceTimer = setTimeout(() => {
      this._onDidChangeTreeData.fire();
    }, 220);
  }

  public refreshAll(): void {
    this.decorationProvider.refresh();
    this._onDidChangeTreeData.fire();
  }

  public getTreeItem(element: LitComponentTreeItem): vscode.TreeItem {
    return element;
  }

  public async getChildren(element?: LitComponentTreeItem): Promise<LitComponentTreeItem[]> {
    if (element) return [];

    const uris = await vscode.workspace.findFiles(
      '**/*.{ts,tsx,js,jsx}',
      '**/{node_modules,dist,build,out,.git,.nx,.cache,coverage}/**',
      1500
    );

    const items: LitComponentTreeItem[] = [];
    for (const uri of uris) {
      if (uri.scheme !== 'file') continue;
      const info = this.detectionCache.inspect(uri.fsPath);
      if (!info) continue;
      const relFile = vscode.workspace.asRelativePath(uri, false);
      const relDir = path.dirname(relFile).replace(/\\/g, '/');
      items.push(new LitComponentTreeItem(info, relDir));
    }

    items.sort((a, b) => a.info.tagName.localeCompare(b.info.tagName));
    return items;
  }

  public dispose(): void {
    if (this.debounceTimer) clearTimeout(this.debounceTimer);
    this._onDidChangeTreeData.dispose();
    while (this.disposables.length > 0) {
      this.disposables.pop()?.dispose();
    }
  }
}
