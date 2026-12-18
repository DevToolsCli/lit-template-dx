import * as vscode from 'vscode';
import {
  findTodoAnnotations,
  type TodoAnnotationMatch,
  type TodoKeyword,
} from '../core/todoCore.ts';

export { findTodoAnnotations, type TodoAnnotationMatch, type TodoKeyword };

interface TodoStyleSpec {
  backgroundColor: string;
  color: string;
  rulerColor: string;
}

const TODO_STYLES: Record<TodoKeyword, TodoStyleSpec> = {
  TODO: {
    backgroundColor: 'rgba(245, 158, 11, 0.22)',
    color: '#f59e0b',
    rulerColor: 'rgba(245, 158, 11, 0.85)',
  },
  FIXME: {
    backgroundColor: 'rgba(239, 68, 68, 0.22)',
    color: '#ef4444',
    rulerColor: 'rgba(239, 68, 68, 0.85)',
  },
  BUG: {
    backgroundColor: 'rgba(220, 38, 38, 0.25)',
    color: '#f87171',
    rulerColor: 'rgba(220, 38, 38, 0.9)',
  },
  NOTE: {
    backgroundColor: 'rgba(14, 165, 233, 0.2)',
    color: '#38bdf8',
    rulerColor: 'rgba(14, 165, 233, 0.85)',
  },
  HACK: {
    backgroundColor: 'rgba(249, 115, 22, 0.22)',
    color: '#fb923c',
    rulerColor: 'rgba(249, 115, 22, 0.85)',
  },
  PERF: {
    backgroundColor: 'rgba(168, 85, 247, 0.22)',
    color: '#c084fc',
    rulerColor: 'rgba(168, 85, 247, 0.85)',
  },
};

export class TodoHighlighter implements vscode.Disposable {
  private readonly decorations: Record<TodoKeyword, vscode.TextEditorDecorationType>;

  constructor() {
    const entries = Object.entries(TODO_STYLES).map(([kw, style]) => [
      kw,
      vscode.window.createTextEditorDecorationType({
        backgroundColor: style.backgroundColor,
        color: style.color,
        fontWeight: 'bold',
        borderRadius: '3px',
        overviewRulerColor: style.rulerColor,
        overviewRulerLane: vscode.OverviewRulerLane.Right,
      }),
    ]);
    this.decorations = Object.fromEntries(entries) as Record<
      TodoKeyword,
      vscode.TextEditorDecorationType
    >;
  }

  public updateEditor(editor: vscode.TextEditor | undefined): void {
    if (!editor) return;
    const cfg = vscode.workspace.getConfiguration('litTemplateDx');
    const enabled = cfg.get<boolean>('todoHighlight', true);

    const grouped: Record<TodoKeyword, vscode.Range[]> = {
      TODO: [],
      FIXME: [],
      BUG: [],
      NOTE: [],
      HACK: [],
      PERF: [],
    };

    if (enabled) {
      const doc = editor.document;
      const matches = findTodoAnnotations(doc.getText());
      for (const m of matches) {
        grouped[m.keyword].push(new vscode.Range(doc.positionAt(m.start), doc.positionAt(m.end)));
      }
    }

    for (const kw of Object.keys(grouped) as TodoKeyword[]) {
      editor.setDecorations(this.decorations[kw], grouped[kw]);
    }
  }

  public dispose(): void {
    for (const dec of Object.values(this.decorations)) {
      dec.dispose();
    }
  }
}
