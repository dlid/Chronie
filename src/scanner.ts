import { validateCron } from "./cron";

export interface CronMatch {
  /** Normalized expression, e.g. `0 0 0 * * *`. */
  expression: string;
  fieldCount: 5 | 6;
  description: string;
  /** Zero-based line number (absolute, i.e. `firstLine` + index). */
  line: number;
  /** Zero-based start column of the expression text (quotes excluded). */
  start: number;
  /** Zero-based end column (exclusive). */
  end: number;
}

// A quoted string whose content contains no other quote characters.
const QUOTED_RE = /(["'`])([^"'`\r\n]{9,}?)\1/g;
// Trailing punctuation commonly found after a bare expression in config-ish files.
const TRAILING_RE = /[,;]+$/;

/**
 * "Confident" matcher: finds cron expressions that are either
 *  - inside a quoted string, e.g. `"0 0 12 * * *"`, or
 *  - the only thing on the line (optionally followed by `,` or `;`).
 */
export function scanLine(text: string, line: number, maxLength: number): CronMatch[] {
  const matches: CronMatch[] = [];
  if (text.length === 0) {
    return matches;
  }

  QUOTED_RE.lastIndex = 0;
  let m: RegExpExecArray | null;
  while ((m = QUOTED_RE.exec(text)) !== null) {
    const inner = m[2];
    if (inner.length > maxLength) {
      continue;
    }
    const valid = validateCron(inner, maxLength);
    if (valid) {
      const start = m.index + 1;
      matches.push({ ...valid, line, start, end: start + inner.length });
    }
  }

  if (matches.length === 0) {
    const trimmedStart = text.search(/\S/);
    if (trimmedStart >= 0) {
      const bare = text.trimEnd().replace(TRAILING_RE, "").trimEnd();
      const candidate = bare.slice(trimmedStart);
      if (candidate.length <= maxLength) {
        const valid = validateCron(candidate, maxLength);
        if (valid) {
          matches.push({ ...valid, line, start: trimmedStart, end: trimmedStart + candidate.length });
        }
      }
    }
  }

  return matches;
}

export function scanLines(lines: readonly string[], firstLine: number, maxLength: number): CronMatch[] {
  const out: CronMatch[] = [];
  for (let i = 0; i < lines.length; i++) {
    const found = scanLine(lines[i], firstLine + i, maxLength);
    if (found.length > 0) {
      out.push(...found);
    }
  }
  return out;
}

/** Returns the match on `line` that contains `column`, if any. */
export function matchAt(text: string, line: number, column: number, maxLength: number): CronMatch | undefined {
  return scanLine(text, line, maxLength).find((m) => column >= m.start && column <= m.end);
}
