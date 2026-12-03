import * as vscode from "vscode";
import { analyzeCron, CronAnalysis } from "./cron";

const CONFIG_SECTION = "selectedCrontabHelper";

function readOptions() {
  const cfg = vscode.workspace.getConfiguration(CONFIG_SECTION);
  return {
    occurrences: cfg.get<number>("occurrences", 5),
    timeZone: cfg.get<string>("timeZone", ""),
    maxLength: cfg.get<number>("maxLength", 100),
  };
}

/** Finds a non-empty selection in `document` that contains `position`. */
function selectionAt(document: vscode.TextDocument, position: vscode.Position): vscode.Selection | undefined {
  for (const editor of vscode.window.visibleTextEditors) {
    if (editor.document.uri.toString() !== document.uri.toString()) {
      continue;
    }
    for (const selection of editor.selections) {
      if (!selection.isEmpty && selection.contains(position)) {
        return selection;
      }
    }
  }
  return undefined;
}

function escapeTableCell(value: string): string {
  return value.replace(/\|/g, "\\|");
}

export function buildHoverMarkdown(analysis: CronAnalysis): vscode.MarkdownString {
  const md = new vscode.MarkdownString(undefined, true);
  md.isTrusted = false;

  const fieldOrder = analysis.fields.map((f) => f.name).join(" ");
  md.appendMarkdown(`**$(clock) NCRONTAB expression** \`${analysis.expression}\`\n\n`);
  md.appendMarkdown(`### ${analysis.description}\n\n`);
  md.appendMarkdown(`${analysis.fieldCount} fields: \`${fieldOrder}\`\n\n`);

  md.appendMarkdown(`| ${analysis.fields.map((f) => f.name).join(" | ")} |\n`);
  md.appendMarkdown(`| ${analysis.fields.map(() => ":---:").join(" | ")} |\n`);
  md.appendMarkdown(`| ${analysis.fields.map((f) => `\`${escapeTableCell(f.value)}\``).join(" | ")} |\n\n`);

  md.appendMarkdown(`---\n\n`);
  md.appendMarkdown(`**Next ${analysis.occurrences.length} occurrences** — ${analysis.timeZone}\n\n`);
  if (analysis.occurrences.length === 0) {
    md.appendMarkdown(`_No upcoming occurrences._\n`);
  } else {
    md.appendMarkdown(`| When | Offset | |\n| :--- | :--- | ---: |\n`);
    for (const occ of analysis.occurrences) {
      md.appendMarkdown(`| \`${occ.formatted}\` | ${occ.offset} | _${occ.relative}_ |\n`);
    }
  }
  return md;
}

class CronSelectionHoverProvider implements vscode.HoverProvider {
  provideHover(document: vscode.TextDocument, position: vscode.Position): vscode.Hover | undefined {
    const selection = selectionAt(document, position);
    if (!selection) {
      return undefined;
    }
    const options = readOptions();
    const text = document.getText(selection);
    // Quick bail-out before any parsing work for big selections.
    if (text.length > options.maxLength + 4) {
      return undefined;
    }
    const analysis = analyzeCron(text, options);
    if (!analysis) {
      return undefined;
    }
    return new vscode.Hover(buildHoverMarkdown(analysis), selection);
  }
}

export function activate(context: vscode.ExtensionContext) {
  context.subscriptions.push(
    vscode.languages.registerHoverProvider({ scheme: "*" }, new CronSelectionHoverProvider())
  );
}

export function deactivate() {}
