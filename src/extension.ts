import * as vscode from "vscode";
import { analyzeCron, CronAnalysisOptions } from "./cron";
import { buildHoverMarkdown } from "./hover";
import { matchAt } from "./scanner";
import { CronTreeProvider, FlashHighlighter, REVEAL_COMMAND, RevealArgs, VIEW_ID } from "./tree";
import { ScanOptions, ViewportScanner } from "./viewportScanner";

const CONFIG_SECTION = "selectedCrontabHelper";
const REFRESH_COMMAND = "selectedCrontabHelper.refresh";

function readAnalysisOptions(): CronAnalysisOptions {
  const cfg = vscode.workspace.getConfiguration(CONFIG_SECTION);
  return {
    occurrences: cfg.get<number>("occurrences", 5),
    timeZone: cfg.get<string>("timeZone", ""),
    maxLength: cfg.get<number>("maxLength", 100),
  };
}

function readScanOptions(): ScanOptions {
  const cfg = vscode.workspace.getConfiguration(CONFIG_SECTION);
  return {
    maxLength: cfg.get<number>("maxLength", 100),
    scope: cfg.get<"viewport" | "file">("scanScope", "viewport"),
  };
}

function readHighlightDuration(): number {
  return vscode.workspace.getConfiguration(CONFIG_SECTION).get<number>("highlightDurationMs", 1500);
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

class CronHoverProvider implements vscode.HoverProvider {
  provideHover(document: vscode.TextDocument, position: vscode.Position): vscode.Hover | undefined {
    const options = readAnalysisOptions();

    // 1. Explicit selection wins: analyze exactly what the user selected.
    const selection = selectionAt(document, position);
    if (selection) {
      const text = document.getText(selection);
      if (text.length > options.maxLength + 4) {
        return undefined;
      }
      const analysis = analyzeCron(text, options);
      return analysis ? new vscode.Hover(buildHoverMarkdown(analysis), selection) : undefined;
    }

    // 2. No selection: fall back to the "confident" matcher on the hovered line.
    const lineText = document.lineAt(position.line).text;
    const match = matchAt(lineText, position.line, position.character, options.maxLength);
    if (!match) {
      return undefined;
    }
    const analysis = analyzeCron(match.expression, options);
    if (!analysis) {
      return undefined;
    }
    const range = new vscode.Range(match.line, match.start, match.line, match.end);
    return new vscode.Hover(buildHoverMarkdown(analysis), range);
  }
}

export function activate(context: vscode.ExtensionContext) {
  const scanner = new ViewportScanner(readScanOptions);
  const treeProvider = new CronTreeProvider(scanner, readAnalysisOptions);
  const highlighter = new FlashHighlighter();
  const treeView = vscode.window.createTreeView(VIEW_ID, { treeDataProvider: treeProvider, showCollapseAll: false });

  // Clicking an item fires the command; keyboard navigation only fires selection change.
  // Dedupe so a click (which triggers both) only flashes once.
  let lastReveal = { key: "", at: 0 };
  const reveal = async (args: RevealArgs) => {
    const key = `${args.uri}#${args.line}:${args.start}`;
    const now = Date.now();
    if (lastReveal.key === key && now - lastReveal.at < 300) {
      return;
    }
    lastReveal = { key, at: now };
    await highlighter.reveal(args, readHighlightDuration());
  };

  context.subscriptions.push(
    scanner,
    highlighter,
    treeView,
    vscode.languages.registerHoverProvider({ scheme: "*" }, new CronHoverProvider()),
    vscode.commands.registerCommand(REVEAL_COMMAND, reveal),
    vscode.commands.registerCommand(REFRESH_COMMAND, () => scanner.refresh()),
    treeView.onDidChangeSelection((e) => {
      const node = e.selection[0];
      const args = node && treeProvider.nodeArgs(node);
      if (args) {
        void reveal(args);
      }
    }),
    vscode.workspace.onDidChangeConfiguration((e) => {
      if (e.affectsConfiguration(CONFIG_SECTION)) {
        scanner.refresh();
      }
    }),
    scanner.onDidChange(() => {
      const total = scanner.results.reduce((n, f) => n + f.matches.length, 0);
      treeView.badge = total > 0 ? { value: total, tooltip: `${total} crontab expression(s) in view` } : undefined;
    })
  );
}

export function deactivate() {}
