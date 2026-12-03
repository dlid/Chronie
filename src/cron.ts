import { CronExpressionParser, CronExpression } from "cron-parser";
import cronstrue from "cronstrue";

export interface CronAnalysisOptions {
  /** Max number of characters the (trimmed) selection may have. */
  maxLength: number;
  /** How many upcoming occurrences to compute. */
  occurrences: number;
  /** IANA time zone. Empty/undefined means local time zone. */
  timeZone?: string;
  /** Reference time for computing occurrences. Defaults to now. */
  now?: Date;
}

export interface CronField {
  name: string;
  value: string;
}

export interface CronOccurrence {
  date: Date;
  /** `YYYY-MM-DD HH:mm:ss` in the active time zone. */
  formatted: string;
  /** e.g. "UTC+01:00" */
  offset: string;
  /** e.g. "in 13 hours" */
  relative: string;
}

export interface CronAnalysis {
  expression: string;
  fieldCount: 5 | 6;
  description: string;
  fields: CronField[];
  timeZone: string;
  occurrences: CronOccurrence[];
}

const FIELD_NAMES_6 = ["second", "minute", "hour", "day", "month", "weekday"];
const FIELD_NAMES_5 = FIELD_NAMES_6.slice(1);

// Characters that may legally appear in a cron field: digits, wildcards, ranges, steps, lists,
// Quartz-style '?', and month/day names (JAN, MON, ...).
const FIELD_RE = /^[\d*,\-/?A-Za-z]+$/;
// A bare list of numbers like "1 2 3 4 5" is technically valid cron but almost never what the
// user meant, so require at least one cron-ish operator somewhere in the expression.
const OPERATOR_RE = /[*,\-/?]/;

/**
 * Normalizes a text selection so that `"0 0 0 * * *"`, `'0 0 0 * * *'` and
 * `  0 0 0 * * *  ` all yield `0 0 0 * * *`.
 */
export function normalizeSelection(text: string): string {
  let s = text.trim();
  if (s.length >= 2) {
    const first = s[0];
    const last = s[s.length - 1];
    const quotes = new Set(['"', "'", "`"]);
    if (quotes.has(first) && first === last) {
      s = s.slice(1, -1).trim();
    }
  }
  return s.replace(/\s+/g, " ");
}

/**
 * Cheap, parser-free check for whether the text *looks* like a 5- or 6-field cron expression.
 */
export function looksLikeCron(text: string, maxLength: number): boolean {
  if (!text || text.length > maxLength || /[\r\n]/.test(text)) {
    return false;
  }
  const parts = text.split(" ");
  if (parts.length !== 5 && parts.length !== 6) {
    return false;
  }
  return parts.every((p) => FIELD_RE.test(p)) && OPERATOR_RE.test(text);
}

function resolveTimeZone(tz?: string): string {
  const candidate = tz?.trim();
  if (candidate) {
    try {
      // Throws RangeError for unknown zones.
      new Intl.DateTimeFormat("en-US", { timeZone: candidate });
      return candidate;
    } catch {
      // fall through to local
    }
  }
  return Intl.DateTimeFormat().resolvedOptions().timeZone;
}

function formatDate(date: Date, timeZone: string): { formatted: string; offset: string } {
  const parts = new Intl.DateTimeFormat("en-US", {
    timeZone,
    hourCycle: "h23",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
    timeZoneName: "longOffset",
  }).formatToParts(date);
  const get = (type: Intl.DateTimeFormatPartTypes) => parts.find((p) => p.type === type)?.value ?? "";
  const formatted = `${get("year")}-${get("month")}-${get("day")} ${get("hour")}:${get("minute")}:${get("second")}`;
  let offset = get("timeZoneName");
  if (offset === "GMT") {
    offset = "UTC+00:00";
  } else {
    offset = offset.replace(/^GMT/, "UTC");
  }
  return { formatted, offset };
}

const RELATIVE_UNITS: Array<[Intl.RelativeTimeFormatUnit, number]> = [
  ["year", 365 * 24 * 3600],
  ["month", 30 * 24 * 3600],
  ["week", 7 * 24 * 3600],
  ["day", 24 * 3600],
  ["hour", 3600],
  ["minute", 60],
  ["second", 1],
];

export function formatRelative(from: Date, to: Date): string {
  const diffSeconds = Math.round((to.getTime() - from.getTime()) / 1000);
  const abs = Math.abs(diffSeconds);
  const rtf = new Intl.RelativeTimeFormat("en", { numeric: "always" });
  for (const [unit, seconds] of RELATIVE_UNITS) {
    if (abs >= seconds || unit === "second") {
      return rtf.format(Math.trunc(diffSeconds / seconds), unit);
    }
  }
  return rtf.format(diffSeconds, "second");
}

export function describeCron(expression: string, fieldCount: 5 | 6): string {
  try {
    return cronstrue.toString(expression, {
      use24HourTimeFormat: true,
      verbose: true,
      throwExceptionOnParseError: true,
    });
  } catch {
    return fieldCount === 6 ? "Six-field (seconds-first) cron expression" : "Five-field cron expression";
  }
}

export interface ValidCron {
  expression: string;
  fieldCount: 5 | 6;
  description: string;
}

/**
 * Cheap validation without computing occurrences. Returns `undefined` when `text` is not a cron expression.
 */
export function validateCron(text: string, maxLength: number): ValidCron | undefined {
  const expression = normalizeSelection(text);
  if (!looksLikeCron(expression, maxLength)) {
    return undefined;
  }
  const fieldCount = expression.split(" ").length as 5 | 6;
  try {
    CronExpressionParser.parse(expression, { tz: "UTC" });
  } catch {
    return undefined;
  }
  return { expression, fieldCount, description: describeCron(expression, fieldCount) };
}

/**
 * Analyzes a selection. Returns `undefined` when the text is not a cron expression.
 */
export function analyzeCron(text: string, options: CronAnalysisOptions): CronAnalysis | undefined {
  const expression = normalizeSelection(text);
  if (!looksLikeCron(expression, options.maxLength)) {
    return undefined;
  }

  const parts = expression.split(" ");
  const fieldCount = parts.length as 5 | 6;
  const timeZone = resolveTimeZone(options.timeZone);
  const now = options.now ?? new Date();

  let parsed: CronExpression;
  try {
    parsed = CronExpressionParser.parse(expression, { tz: timeZone, currentDate: now });
  } catch {
    return undefined;
  }

  const names = fieldCount === 6 ? FIELD_NAMES_6 : FIELD_NAMES_5;
  const fields = parts.map((value, i) => ({ name: names[i], value }));

  const occurrences: CronOccurrence[] = [];
  const count = Math.max(1, options.occurrences);
  for (let i = 0; i < count; i++) {
    if (!parsed.hasNext()) {
      break;
    }
    const date = parsed.next().toDate();
    const { formatted, offset } = formatDate(date, timeZone);
    occurrences.push({ date, formatted, offset, relative: formatRelative(now, date) });
  }

  return {
    expression,
    fieldCount,
    description: describeCron(expression, fieldCount),
    fields,
    timeZone,
    occurrences,
  };
}
