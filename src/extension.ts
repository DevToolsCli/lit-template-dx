import * as vscode from 'vscode';
import { LitAutoUpdater } from './providers/autoUpdaterProvider.ts';
import { LitComponentsExplorerProvider } from './providers/componentExplorerProvider.ts';
import {
  CssFromComponentCompletionProvider,
  CssToComponentDefinitionProvider,
  LitColorProvider,
  LitTemplateDefinitionProvider,
  SiblingCssCompletionProvider,
  SmartPathCompletionProvider,
} from './providers/cssAndPathsProvider.ts';
import {
  LitTypoCodeActionProvider,
  refreshTemplateDiagnostics,
} from './providers/diagnosticsAndTypoProvider.ts';
import {
  LitHtml5CompletionProvider,
  LitHtml5HoverProvider,
  LitLinkedEditingProvider,
  LitTagHighlightAndFoldingProvider,
  buildFormatLitTemplatesEdits,
  registerAutoCloseAndIndent,
} from './providers/htmlTemplateProvider.ts';
import { LitClassHelpersCompletionProvider } from './providers/litClassProvider.ts';
import { StandaloneLocalComponentsProvider } from './providers/localComponentsProvider.ts';
import { LitPreviewManager } from './providers/previewProvider.ts';
import { TodoHighlighter } from './providers/todoHighlightProvider.ts';

const SUPPORTED_LANGUAGE_IDS = new Set([
  'typescript',
  'typescriptreact',
  'javascript',
  'javascriptreact',
]);

const SUPPORTED_SELECTOR: vscode.DocumentSelector = [
  { language: 'typescript', scheme: 'file' },
  { language: 'typescriptreact', scheme: 'file' },
  { language: 'javascript', scheme: 'file' },
  { language: 'javascriptreact', scheme: 'file' },
];

export function activate(context: vscode.ExtensionContext): void {
  // 1. HTML5 + Lit @event + Emmet + Dyslexia-friendly fuzzy autocomplete & MDN hover
  const tagHighlightAndFold = new LitTagHighlightAndFoldingProvider();
  context.subscriptions.push(
    vscode.languages.registerCompletionItemProvider(
      SUPPORTED_SELECTOR,
      new LitHtml5CompletionProvider(),
      '<',
      ' ',
      '@',
      '=',
      '"',
      "'",
      '.',
      '#',
      '>',
      '+',
      '*',
      '['
    ),
    vscode.languages.registerHoverProvider(SUPPORTED_SELECTOR, new LitHtml5HoverProvider()),
    vscode.languages.registerLinkedEditingRangeProvider(
      SUPPORTED_SELECTOR,
      new LitLinkedEditingProvider()
    ),
    vscode.languages.registerDocumentHighlightProvider(SUPPORTED_SELECTOR, tagHighlightAndFold),
    vscode.languages.registerFoldingRangeProvider(SUPPORTED_SELECTOR, tagHighlightAndFold)
  );

  // 2. Auto Close Tag (`>` and `</`) + Auto Indent on Enter (`<div>|</div>`)
  registerAutoCloseAndIndent(context, SUPPORTED_LANGUAGE_IDS);

  // 3. Biome-friendly `lit.html` block formatting (range formatter + explicit command)
  context.subscriptions.push(
    vscode.languages.registerDocumentRangeFormattingEditProvider(SUPPORTED_SELECTOR, {
      provideDocumentRangeFormattingEdits(document, range) {
        return buildFormatLitTemplatesEdits(document, range);
      },
    }),
    vscode.commands.registerCommand('litTemplateDx.formatTemplates', async () => {
      const editor = vscode.window.activeTextEditor;
      if (!editor || !SUPPORTED_LANGUAGE_IDS.has(editor.document.languageId)) return;
      const edits = buildFormatLitTemplatesEdits(editor.document);
      if (edits.length === 0) {
        vscode.window.setStatusBarMessage('Lit Template DX: bloques lit.html ya formateados.', 2000);
        return;
      }
      const wsEdit = new vscode.WorkspaceEdit();
      wsEdit.set(editor.document.uri, edits);
      await vscode.workspace.applyEdit(wsEdit);
      vscode.window.setStatusBarMessage(
        `Lit Template DX: ${edits.length} bloque(s) lit.html formateado(s).`,
        2500
      );
    })
  );

  // 4. Sibling `.css?inline` classes/variables, Color Picker, Smart Paths, and Go to Definition
  context.subscriptions.push(
    vscode.languages.registerCompletionItemProvider(
      SUPPORTED_SELECTOR,
      new SiblingCssCompletionProvider(),
      '"',
      "'",
      ' ',
      '-'
    ),
    vscode.languages.registerColorProvider(SUPPORTED_SELECTOR, new LitColorProvider()),
    vscode.languages.registerCompletionItemProvider(
      SUPPORTED_SELECTOR,
      new SmartPathCompletionProvider(),
      '/',
      '.',
      '"',
      "'"
    ),
    vscode.languages.registerDefinitionProvider(
      SUPPORTED_SELECTOR,
      new LitTemplateDefinitionProvider()
    ),
    vscode.languages.registerCompletionItemProvider(
      { language: 'css', scheme: 'file' },
      new CssFromComponentCompletionProvider(),
      '.',
      '#',
      '('
    ),
    vscode.languages.registerDefinitionProvider(
      { language: 'css', scheme: 'file' },
      new CssToComponentDefinitionProvider()
    )
  );

  // 5. Lit Class Helpers: ALL decorators (`@property`, `@state`, `@query`, etc.), lifecycle methods & `unsafe*` directives
  context.subscriptions.push(
    vscode.languages.registerCompletionItemProvider(
      SUPPORTED_SELECTOR,
      new LitClassHelpersCompletionProvider(),
      '@'
    )
  );

  // 6. Standalone Local Lit Components (auto-yields if `devtoolscli.lit-nx-devlayer` is installed)
  const standaloneLocal = new StandaloneLocalComponentsProvider();
  context.subscriptions.push(
    vscode.languages.registerCompletionItemProvider(
      SUPPORTED_SELECTOR,
      standaloneLocal,
      '<',
      '-',
      ' ',
      '.',
      '?',
      '@'
    ),
    vscode.languages.registerHoverProvider(SUPPORTED_SELECTOR, standaloneLocal)
  );

  // 7. Diagnostics (mismatched/unclosed tags + dyslexia-friendly typo QuickFix)
  const diagnostics = vscode.languages.createDiagnosticCollection('lit-template-dx');
  context.subscriptions.push(
    diagnostics,
    vscode.languages.registerCodeActionsProvider(
      SUPPORTED_SELECTOR,
      new LitTypoCodeActionProvider(),
      { providedCodeActionKinds: LitTypoCodeActionProvider.providedCodeActionKinds }
    )
  );

  // 8. TODO / FIXME / BUG / NOTE / HACK / PERF highlighter
  const todoHighlighter = new TodoHighlighter();
  context.subscriptions.push(todoHighlighter);

  // 9. Isolated Lit Component Preview (temp Vite + Lit project + smart src symlink + interactive panel)
  const previewManager = new LitPreviewManager(context);
  const componentExplorer = new LitComponentsExplorerProvider();
  context.subscriptions.push(
    previewManager,
    componentExplorer,
    vscode.window.registerFileDecorationProvider(componentExplorer.decorationProvider),
    vscode.window.registerTreeDataProvider('litTemplateDx.componentsView', componentExplorer),
    vscode.commands.registerCommand(
      'litTemplateDx.previewComponent',
      (target?: vscode.Uri | { resourceUri?: vscode.Uri }) => {
        void previewManager.openPreview(target);
      }
    ),
    vscode.commands.registerCommand('litTemplateDx.refreshComponentsView', () => {
      componentExplorer.refreshAll();
    })
  );

  // 10. Auto-updater from GitHub Releases (`latest`) + manual check command
  const autoUpdater = new LitAutoUpdater(context);
  context.subscriptions.push(
    autoUpdater,
    vscode.commands.registerCommand('litTemplateDx.checkForUpdates', () => {
      void autoUpdater.checkForUpdates(true);
    })
  );
  autoUpdater.scheduleStartupCheck();

  let debounceTimer: ReturnType<typeof setTimeout> | null = null;
  const scheduleRefresh = (doc: vscode.TextDocument) => {
    if (debounceTimer) clearTimeout(debounceTimer);
    debounceTimer = setTimeout(() => {
      if (SUPPORTED_LANGUAGE_IDS.has(doc.languageId)) {
        refreshTemplateDiagnostics(doc, diagnostics);
      }
      for (const editor of vscode.window.visibleTextEditors) {
        if (editor.document === doc) {
          todoHighlighter.updateEditor(editor);
        }
      }
    }, 180);
  };

  // Initial pass for already-open editors
  for (const editor of vscode.window.visibleTextEditors) {
    if (SUPPORTED_LANGUAGE_IDS.has(editor.document.languageId)) {
      refreshTemplateDiagnostics(editor.document, diagnostics);
    }
    todoHighlighter.updateEditor(editor);
  }

  context.subscriptions.push(
    vscode.window.onDidChangeActiveTextEditor((editor) => {
      if (!editor) return;
      if (SUPPORTED_LANGUAGE_IDS.has(editor.document.languageId)) {
        refreshTemplateDiagnostics(editor.document, diagnostics);
      }
      todoHighlighter.updateEditor(editor);
    }),
    vscode.workspace.onDidChangeTextDocument((e) => {
      scheduleRefresh(e.document);
    }),
    vscode.workspace.onDidCloseTextDocument((doc) => {
      diagnostics.delete(doc.uri);
    }),
    vscode.workspace.onDidChangeConfiguration((e) => {
      if (!e.affectsConfiguration('litTemplateDx')) return;
      for (const editor of vscode.window.visibleTextEditors) {
        if (SUPPORTED_LANGUAGE_IDS.has(editor.document.languageId)) {
          refreshTemplateDiagnostics(editor.document, diagnostics);
        }
        todoHighlighter.updateEditor(editor);
      }
    })
  );
}

export function deactivate(): void {
  // Disposables are cleaned up via context.subscriptions
}
