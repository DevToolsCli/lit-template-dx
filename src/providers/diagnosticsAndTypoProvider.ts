import * as vscode from 'vscode';
import {
  analyzeDocumentDiagnostics,
  type AnalyzedDiagnosticItem,
} from '../core/diagnosticsCore.ts';

export { analyzeDocumentDiagnostics, type AnalyzedDiagnosticItem };

const diagnosticPayloadCache = new WeakMap<vscode.Diagnostic, AnalyzedDiagnosticItem>();

export function refreshTemplateDiagnostics(
  document: vscode.TextDocument,
  collection: vscode.DiagnosticCollection
): void {
  const cfg = vscode.workspace.getConfiguration('litTemplateDx');
  const enableTypo = cfg.get<boolean>('typoAssist', true);
  const analyzed = analyzeDocumentDiagnostics(document.getText(), {
    enableTypoAssist: enableTypo,
  });

  const vsDiags: vscode.Diagnostic[] = analyzed.map((item) => {
    const range = new vscode.Range(
      document.positionAt(item.start),
      document.positionAt(item.end)
    );
    const severity =
      item.severity === 'warning'
        ? vscode.DiagnosticSeverity.Warning
        : vscode.DiagnosticSeverity.Information;
    const diag = new vscode.Diagnostic(range, item.message, severity);
    diag.source = 'lit-template-dx';
    diag.code = item.code;
    diagnosticPayloadCache.set(diag, item);
    return diag;
  });

  collection.set(document.uri, vsDiags);
}

/**
 * 1-click QuickFix provider for dyslexia-friendly typos (fixes both open & close tags together).
 */
export class LitTypoCodeActionProvider implements vscode.CodeActionProvider {
  public static readonly providedCodeActionKinds = [vscode.CodeActionKind.QuickFix];

  provideCodeActions(
    document: vscode.TextDocument,
    _range: vscode.Range | vscode.Selection,
    context: vscode.CodeActionContext
  ): vscode.CodeAction[] {
    const actions: vscode.CodeAction[] = [];

    for (const diag of context.diagnostics) {
      if (diag.source !== 'lit-template-dx') continue;
      const payload = diagnosticPayloadCache.get(diag);
      if (!payload || !payload.suggestion) continue;

      const label =
        payload.code === 'lit-typo-tag'
          ? `Corregir etiqueta a <${payload.suggestion}>`
          : payload.code === 'lit-typo-decorator'
            ? `Corregir decorador a @${payload.suggestion}`
            : `Corregir a "${payload.suggestion}"`;

      const action = new vscode.CodeAction(label, vscode.CodeActionKind.QuickFix);
      action.isPreferred = true;
      action.diagnostics = [diag];

      const edit = new vscode.WorkspaceEdit();
      edit.replace(
        document.uri,
        new vscode.Range(document.positionAt(payload.start), document.positionAt(payload.end)),
        payload.suggestion
      );
      if (payload.pairedStart !== undefined && payload.pairedEnd !== undefined) {
        edit.replace(
          document.uri,
          new vscode.Range(
            document.positionAt(payload.pairedStart),
            document.positionAt(payload.pairedEnd)
          ),
          payload.suggestion
        );
      }
      action.edit = edit;
      actions.push(action);
    }

    return actions;
  }
}
