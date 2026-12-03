import * as vscode from "vscode";
import { analyzeCron, CronAnalysisOptions } from "./cron";
import { buildHoverMarkdown } from "./hover";
import { CronMatch } from "./scanner";
import { FileMatches, ViewportScanner } from "./viewportScanner";

export const VIEW_ID = "selectedCrontabHelper.expressions";
export const REVEAL_COMMAND = "selectedCrontabHelper.revealExpression";

export interface RevealArgs {
  uri: string;
  line: number;
  start: number;
  end: number;
}

type Node = FileNode | MatchNode;

interface FileNode {
  kind: "file";
  uri: vscode.Uri;
  matches: CronMatch[];
}

interface MatchNode {
  kind: "match";
  uri: vscode.Uri;
  match: CronMatch;
}

export class CronTreeProvider implements vscode.TreeDataProvider<Node> {
  private readonly _onDidChangeTreeData = new vscode.EventEmitter<Node | undefined>();
  readonly onDidChangeTreeData = this._onDidChangeTreeData.event;

  constructor(
    private readonly scanner: ViewportScanner,
    private readonly readOptions: () => CronAnalysisOptions
  ) {
    scanner.onDidChange(() => this._onDidChangeTreeData.fire(undefined));
  }

  getChildren(element?: Node): Node[] {
    const files = this.scanner.results;
    if (!element) {
      if (files.length === 1) {
        return files[0].matches.map((match) => ({ kind: "match", uri: files[0].uri, match }));
      }
      return files.map((f) => ({ kind: "file", uri: f.uri, matches: f.matches }));
    }
    if (element.kind === "file") {
      return element.matches.map((match) => ({ kind: "match", uri: element.uri, match }));
    }
    return [];
  }

  getParent(element: Node): Node | undefined {
    if (element.kind === "match" && this.scanner.results.length > 1) {
      const file = this.scanner.results.find((f) => f.uri.toString() === element.uri.toString());
      return file ? { kind: "file", uri: file.uri, matches: file.matches } : undefined;
    }
    return undefined;
  }

  /** Finds the node for the match on `line` in `uri`, if the scanner currently knows about one. */
  findNode(uri: vscode.Uri, line: number): Node | undefined {
    const key = uri.toString();
    const file = this.scanner.results.find((f) => f.uri.toString() === key);
    const match = file?.matches.find((m) => m.line === line);
    return file && match ? { kind: "match", uri: file.uri, match } : undefined;
  }

  getTreeItem(element: Node): vscode.TreeItem {
    if (element.kind === "file") {
      const item = new vscode.TreeItem(element.uri, vscode.TreeItemCollapsibleState.Expanded);
      item.id = element.uri.toString();
      item.description = `${element.matches.length}`;
      item.contextValue = "file";
      return item;
    }
    const { match } = element;
    const item = new vscode.TreeItem(match.expression, vscode.TreeItemCollapsibleState.None);
    item.id = `${element.uri.toString()}#${match.line}:${match.start}`;
    item.description = `${match.description}  ·  line ${match.line + 1}`;
    item.iconPath = new vscode.ThemeIcon("clock");
    item.contextValue = "match";
    const args: RevealArgs = { uri: element.uri.toString(), line: match.line, start: match.start, end: match.end };
    item.command = { command: REVEAL_COMMAND, title: "Reveal", arguments: [args] };
    return item;
  }

  /** Tooltips are computed lazily so "next occurrences" are always fresh when hovered. */
  resolveTreeItem(item: vscode.TreeItem, element: Node): vscode.TreeItem {
    if (element.kind === "match") {
      const analysis = analyzeCron(element.match.expression, this.readOptions());
      if (analysis) {
        item.tooltip = buildHoverMarkdown(analysis);
      }
    }
    return item;
  }

  nodeArgs(node: Node): RevealArgs | undefined {
    if (node.kind !== "match") {
      return undefined;
    }
    return { uri: node.uri.toString(), line: node.match.line, start: node.match.start, end: node.match.end };
  }

  sameNode(a: Node, b: Node): boolean {
    if (a.kind !== b.kind || a.uri.toString() !== b.uri.toString()) {
      return false;
    }
    return a.kind === "file" || (b.kind === "match" && a.match.line === b.match.line && a.match.start === b.match.start);
  }
}

/**
 * Temporarily highlights a range in the editor ("this is where I found it").
 */
export class FlashHighlighter implements vscode.Disposable {
  private readonly decoration = vscode.window.createTextEditorDecorationType({
    isWholeLine: true,
    backgroundColor: new vscode.ThemeColor("editor.findMatchHighlightBackground"),
    overviewRulerColor: new vscode.ThemeColor("editor.findMatchHighlightBackground"),
    overviewRulerLane: vscode.OverviewRulerLane.Center,
  });
  private readonly rangeDecoration = vscode.window.createTextEditorDecorationType({
    backgroundColor: new vscode.ThemeColor("editor.findMatchBackground"),
    border: "1px solid",
    borderColor: new vscode.ThemeColor("editor.findMatchBorder"),
    borderRadius: "2px",
  });
  private timer: NodeJS.Timeout | undefined;
  private active: vscode.TextEditor | undefined;

  async reveal(args: RevealArgs, durationMs: number): Promise<void> {
    const uri = vscode.Uri.parse(args.uri);
    let editor = vscode.window.visibleTextEditors.find((e) => e.document.uri.toString() === args.uri);
    if (!editor) {
      const doc = await vscode.workspace.openTextDocument(uri);
      editor = await vscode.window.showTextDocument(doc, { preserveFocus: true, preview: true });
    }
    const line = Math.min(args.line, editor.document.lineCount - 1);
    const range = new vscode.Range(line, args.start, line, args.end);
    editor.revealRange(range, vscode.TextEditorRevealType.InCenterIfOutsideViewport);
    this.flash(editor, range, durationMs);
  }

  private flash(editor: vscode.TextEditor, range: vscode.Range, durationMs: number): void {
    this.clear();
    this.active = editor;
    editor.setDecorations(this.decoration, [new vscode.Range(range.start.line, 0, range.start.line, 0)]);
    editor.setDecorations(this.rangeDecoration, [range]);
    this.timer = setTimeout(() => this.clear(), durationMs);
  }

  private clear(): void {
    if (this.timer) {
      clearTimeout(this.timer);
      this.timer = undefined;
    }
    if (this.active) {
      this.active.setDecorations(this.decoration, []);
      this.active.setDecorations(this.rangeDecoration, []);
      this.active = undefined;
    }
  }

  dispose(): void {
    this.clear();
    this.decoration.dispose();
    this.rangeDecoration.dispose();
  }
}
