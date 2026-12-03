import * as vscode from "vscode";
import { CronAnalysisOptions, validateCron } from "./cron";
import { promptCronExpression } from "./cronInput";
import { matchAt } from "./scanner";

export const EDIT_COMMAND = "chronie.edit";
export const CURSOR_CONTEXT_KEY = "chronie.cursorOnExpression";

export interface EditTarget {
  range: vscode.Range;
  expression: string;
}

const STRIP_RE = { lead: /^[\s"'`]*/, trail: /[\s"'`]*$/ };

/**
 * Finds the cron expression to edit: the selection if it holds one (quotes/whitespace excluded from the
 * resulting range), otherwise the confident match under the cursor.
 */
export function findEditTarget(
  document: vscode.TextDocument,
  selection: vscode.Selection,
  maxLength: number
): EditTarget | undefined {
  if (!selection.isEmpty && selection.isSingleLine) {
    const text = document.getText(selection);
    const valid = text.length <= maxLength + 4 ? validateCron(text, maxLength) : undefined;
    if (valid) {
      const lead = STRIP_RE.lead.exec(text)?.[0].length ?? 0;
      const trail = STRIP_RE.trail.exec(text)?.[0].length ?? 0;
      const range = new vscode.Range(
        selection.start.translate(0, lead),
        selection.end.translate(0, -trail)
      );
      return { range, expression: valid.expression };
    }
  }
  const pos = selection.active;
  const match = matchAt(document.lineAt(pos.line).text, pos.line, pos.character, maxLength);
  if (!match) {
    return undefined;
  }
  return { range: new vscode.Range(match.line, match.start, match.line, match.end), expression: match.expression };
}

export async function runEditExpression(readOptions: () => CronAnalysisOptions, insertCommand: string): Promise<void> {
  const editor = vscode.window.activeTextEditor;
  if (!editor) {
    return;
  }
  const options = readOptions();
  const target = findEditTarget(editor.document, editor.selection, options.maxLength);
  if (!target) {
    const choice = await vscode.window.showInformationMessage(
      "No crontab expression at the cursor.",
      "Insert one…"
    );
    if (choice) {
      await vscode.commands.executeCommand(insertCommand);
    }
    return;
  }

  const result = await promptCronExpression({
    title: "Edit Crontab Expression (Chronie)",
    value: target.expression,
    analysisOptions: options,
  });
  if (result === undefined || result === target.expression) {
    return;
  }
  const ok = await editor.edit((eb) => eb.replace(target.range, result));
  if (ok) {
    const end = target.range.start.translate(0, result.length);
    editor.selection = new vscode.Selection(end, end);
    await vscode.window.showTextDocument(editor.document, { viewColumn: editor.viewColumn, preserveFocus: false });
  }
}

/** Offers "Edit crontab expression" in the lightbulb / Ctrl+. menu when the cursor is on one. */
export class EditCronCodeActionProvider implements vscode.CodeActionProvider {
  static readonly kinds = [vscode.CodeActionKind.RefactorRewrite];

  constructor(private readonly readOptions: () => CronAnalysisOptions) {}

  provideCodeActions(document: vscode.TextDocument, range: vscode.Range): vscode.CodeAction[] {
    const selection = new vscode.Selection(range.start, range.end);
    const target = findEditTarget(document, selection, this.readOptions().maxLength);
    if (!target) {
      return [];
    }
    const action = new vscode.CodeAction(`Edit crontab expression "${target.expression}" (Chronie)`, vscode.CodeActionKind.RefactorRewrite);
    action.command = { command: EDIT_COMMAND, title: "Edit crontab expression" };
    return [action];
  }
}

/** Keeps the `chronie.cursorOnExpression` context key in sync for menu `when` clauses. */
export function updateCursorContext(readOptions: () => CronAnalysisOptions): void {
  const editor = vscode.window.activeTextEditor;
  const on = !!editor && !!findEditTarget(editor.document, editor.selection, readOptions().maxLength);
  void vscode.commands.executeCommand("setContext", CURSOR_CONTEXT_KEY, on);
}
