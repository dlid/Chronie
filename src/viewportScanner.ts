import * as vscode from "vscode";
import { CronMatch, scanLines } from "./scanner";

export interface FileMatches {
  uri: vscode.Uri;
  matches: CronMatch[];
}

export interface ScanOptions {
  maxLength: number;
  scope: "viewport" | "file";
}

const MAX_FILE_SCAN_LINES = 5000;
const DEBOUNCE_MS = 200;
const CACHE_LIMIT = 64;

/**
 * Keeps an up-to-date list of cron expressions found in the visible part of all visible editors.
 */
export class ViewportScanner implements vscode.Disposable {
  private readonly _onDidChange = new vscode.EventEmitter<void>();
  readonly onDidChange = this._onDidChange.event;

  private readonly disposables: vscode.Disposable[] = [];
  private readonly cache = new Map<string, CronMatch[]>();
  private timer: NodeJS.Timeout | undefined;
  private _results: FileMatches[] = [];

  constructor(private readOptions: () => ScanOptions) {
    this.disposables.push(
      vscode.window.onDidChangeVisibleTextEditors(() => this.schedule()),
      vscode.window.onDidChangeActiveTextEditor(() => this.schedule()),
      vscode.window.onDidChangeTextEditorVisibleRanges(() => this.schedule()),
      vscode.workspace.onDidChangeTextDocument((e) => {
        if (vscode.window.visibleTextEditors.some((ed) => ed.document === e.document)) {
          this.schedule();
        }
      }),
      vscode.workspace.onDidCloseTextDocument(() => this.schedule())
    );
    this.schedule();
  }

  get results(): readonly FileMatches[] {
    return this._results;
  }

  /** Forces a rescan and clears the cache. */
  refresh(): void {
    this.cache.clear();
    this.schedule(0);
  }

  private schedule(delay = DEBOUNCE_MS): void {
    if (this.timer) {
      clearTimeout(this.timer);
    }
    this.timer = setTimeout(() => {
      this.timer = undefined;
      this.rescan();
    }, delay);
  }

  private rescan(): void {
    const options = this.readOptions();
    const byUri = new Map<string, { uri: vscode.Uri; matches: Map<string, CronMatch> }>();

    for (const editor of vscode.window.visibleTextEditors) {
      const doc = editor.document;
      if (doc.uri.scheme === "output" || doc.uri.scheme === "debug") {
        continue;
      }
      const key = doc.uri.toString();
      let entry = byUri.get(key);
      if (!entry) {
        entry = { uri: doc.uri, matches: new Map() };
        byUri.set(key, entry);
      }
      for (const range of this.rangesFor(editor, options.scope)) {
        for (const m of this.scanRange(doc, range, options.maxLength)) {
          entry.matches.set(`${m.line}:${m.start}`, m);
        }
      }
    }

    this._results = [...byUri.values()]
      .map(({ uri, matches }) => ({
        uri,
        matches: [...matches.values()].sort((a, b) => a.line - b.line || a.start - b.start),
      }))
      .filter((f) => f.matches.length > 0);
    this._onDidChange.fire();
  }

  private rangesFor(editor: vscode.TextEditor, scope: ScanOptions["scope"]): vscode.Range[] {
    const doc = editor.document;
    if (scope === "file") {
      const lastLine = Math.min(doc.lineCount, MAX_FILE_SCAN_LINES) - 1;
      return [new vscode.Range(0, 0, lastLine, 0)];
    }
    return editor.visibleRanges.map((r) => r);
  }

  private scanRange(doc: vscode.TextDocument, range: vscode.Range, maxLength: number): CronMatch[] {
    const first = range.start.line;
    const last = Math.min(range.end.line, doc.lineCount - 1);
    const key = `${doc.uri.toString()}@${doc.version}:${first}-${last}:${maxLength}`;
    const cached = this.cache.get(key);
    if (cached) {
      return cached;
    }
    const lines: string[] = [];
    for (let i = first; i <= last; i++) {
      lines.push(doc.lineAt(i).text);
    }
    const result = scanLines(lines, first, maxLength);
    if (this.cache.size >= CACHE_LIMIT) {
      this.cache.clear();
    }
    this.cache.set(key, result);
    return result;
  }

  dispose(): void {
    if (this.timer) {
      clearTimeout(this.timer);
    }
    this._onDidChange.dispose();
    for (const d of this.disposables) {
      d.dispose();
    }
  }
}
