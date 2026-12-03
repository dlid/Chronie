export type QuoteMode = "auto" | "never";

const QUOTES = new Set(['"', "'", "`"]);

/** Returns the quote character of the string literal that `column` is inside of on this line, if any. */
export function enclosingQuote(lineText: string, column: number): string | undefined {
  let open: string | undefined;
  for (let i = 0; i < column && i < lineText.length; i++) {
    const c = lineText[i];
    if (open) {
      if (c === "\\") {
        i++;
      } else if (c === open) {
        open = undefined;
      }
    } else if (QUOTES.has(c)) {
      open = c;
    }
  }
  return open;
}

/**
 * Decides how to wrap `expression` when inserting it over `[start, end)` on `lineText`:
 * quotes are added unless the caret already sits inside a string literal. If the replaced text
 * was itself a quoted string, its quote character is reused.
 */
export function wrapForInsert(expression: string, lineText: string, start: number, end: number, mode: QuoteMode): string {
  if (mode === "never" || enclosingQuote(lineText, start)) {
    return expression;
  }
  const replaced = lineText.slice(start, end);
  const quote =
    replaced.length >= 2 && QUOTES.has(replaced[0]) && replaced[0] === replaced[replaced.length - 1]
      ? replaced[0]
      : '"';
  return `${quote}${expression}${quote}`;
}
