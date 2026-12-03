export type CronFormat = "ncrontab" | "crontab";

export interface TimeOfDay {
  hour: number;
  minute: number;
  second: number;
}

/** Hours window, `from` inclusive, `to` exclusive (24 = end of day). May wrap past midnight. */
export interface HourWindow {
  from: number;
  to: number;
}

export type DaySpec =
  | { kind: "every" }
  | { kind: "weekdays" }
  | { kind: "weekends" }
  /** 0 = Sunday … 6 = Saturday */
  | { kind: "custom"; days: number[] };

export type Schedule =
  | { kind: "interval"; unit: "second" | "minute" | "hour"; step: number; window?: HourWindow; days: DaySpec }
  | { kind: "daily"; times: TimeOfDay[]; days: DaySpec }
  | { kind: "monthly"; daysOfMonth: number[]; months?: number[]; time: TimeOfDay }
  | { kind: "yearly"; months: number[]; dayOfMonth: number; time: TimeOfDay };

export const WEEKDAY_NAMES = ["SUN", "MON", "TUE", "WED", "THU", "FRI", "SAT"];
export const WEEKDAY_LABELS = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];
export const MONTH_LABELS = [
  "January", "February", "March", "April", "May", "June",
  "July", "August", "September", "October", "November", "December",
];

export class ScheduleError extends Error {}

function unique(nums: number[]): number[] {
  return [...new Set(nums)].sort((a, b) => a - b);
}

function stepField(step: number): string {
  return step <= 1 ? "*" : `*/${step}`;
}

function hourField(window: HourWindow | undefined, step: number): string {
  if (!window || (window.from === 0 && window.to === 24)) {
    return stepField(step);
  }
  const suffix = step > 1 ? `/${step}` : "";
  const range = (a: number, b: number) => (a === b ? `${a}` : `${a}-${b}`) + suffix;
  if (window.from < window.to) {
    return range(window.from, window.to - 1);
  }
  // Wraps past midnight, e.g. 22 → 06 becomes 22-23,0-5
  return `${range(window.from, 23)},${range(0, window.to - 1)}`;
}

export function dayOfWeekField(days: DaySpec): string {
  switch (days.kind) {
    case "every":
      return "*";
    case "weekdays":
      return "MON-FRI";
    case "weekends":
      return "SAT,SUN";
    case "custom": {
      const set = unique(days.days);
      if (set.length === 0 || set.length === 7) {
        return "*";
      }
      if (set.join() === "1,2,3,4,5") {
        return "MON-FRI";
      }
      if (set.join() === "0,6") {
        return "SAT,SUN";
      }
      // Present Monday first, Sunday last.
      return [...set].sort((a, b) => ((a + 6) % 7) - ((b + 6) % 7)).map((d) => WEEKDAY_NAMES[d]).join(",");
    }
  }
}

function listField(values: number[], all: number): string {
  const set = unique(values);
  return set.length === 0 || set.length === all ? "*" : set.join(",");
}

function assemble(format: CronFormat, second: string, rest: [string, string, string, string, string]): string {
  if (format === "crontab" && second !== "0" && second !== "*") {
    throw new ScheduleError("Seconds are only supported in NCRONTAB (six-field) expressions.");
  }
  return (format === "ncrontab" ? [second, ...rest] : rest).join(" ");
}

export function buildExpression(schedule: Schedule, format: CronFormat): string {
  switch (schedule.kind) {
    case "interval": {
      const dow = dayOfWeekField(schedule.days);
      const { step, window } = schedule;
      if (step < 1) {
        throw new ScheduleError("Interval must be at least 1.");
      }
      switch (schedule.unit) {
        case "second":
          if (format === "crontab") {
            throw new ScheduleError("Second-based intervals need the NCRONTAB (six-field) format.");
          }
          return assemble(format, stepField(step), ["*", hourField(window, 1), "*", "*", dow]);
        case "minute":
          return assemble(format, "0", [stepField(step), hourField(window, 1), "*", "*", dow]);
        case "hour":
          return assemble(format, "0", ["0", hourField(window, step), "*", "*", dow]);
      }
      break;
    }
    case "daily": {
      if (schedule.times.length === 0) {
        throw new ScheduleError("At least one time is required.");
      }
      const [first] = schedule.times;
      if (schedule.times.some((t) => t.minute !== first.minute || t.second !== first.second)) {
        throw new ScheduleError(
          "A single cron expression can only combine times that share the same minute (e.g. 09:00 and 17:00)."
        );
      }
      const hours = unique(schedule.times.map((t) => t.hour)).join(",");
      return assemble(format, `${first.second}`, [`${first.minute}`, hours, "*", "*", dayOfWeekField(schedule.days)]);
    }
    case "monthly": {
      if (schedule.daysOfMonth.length === 0) {
        throw new ScheduleError("At least one day of month is required.");
      }
      const t = schedule.time;
      return assemble(format, `${t.second}`, [
        `${t.minute}`,
        `${t.hour}`,
        listField(schedule.daysOfMonth, 31),
        listField(schedule.months ?? [], 12),
        "*",
      ]);
    }
    case "yearly": {
      if (schedule.months.length === 0) {
        throw new ScheduleError("At least one month is required.");
      }
      const t = schedule.time;
      return assemble(format, `${t.second}`, [
        `${t.minute}`,
        `${t.hour}`,
        `${schedule.dayOfMonth}`,
        listField(schedule.months, 12),
        "*",
      ]);
    }
  }
  throw new ScheduleError("Unsupported schedule.");
}

// --- Input parsing --------------------------------------------------------------------------

const TIME_RE = /^(\d{1,2})(?::(\d{1,2}))?(?::(\d{1,2}))?$/;

/** Parses `9`, `09:30`, `17:05:30`. */
export function parseTime(text: string, allowSeconds: boolean): TimeOfDay {
  const m = TIME_RE.exec(text.trim());
  if (!m) {
    throw new ScheduleError(`"${text.trim()}" is not a time. Use HH:mm${allowSeconds ? " or HH:mm:ss" : ""}.`);
  }
  const hour = Number(m[1]);
  const minute = Number(m[2] ?? 0);
  const second = Number(m[3] ?? 0);
  if (hour > 23 || minute > 59 || second > 59) {
    throw new ScheduleError(`"${text.trim()}" is out of range.`);
  }
  if (second !== 0 && !allowSeconds) {
    throw new ScheduleError("Seconds are only supported in NCRONTAB (six-field) expressions.");
  }
  return { hour, minute, second };
}

/** Parses a list like `09:00, 17:00`. */
export function parseTimes(text: string, allowSeconds: boolean): TimeOfDay[] {
  const parts = text.split(/[,;]|\s+/).map((p) => p.trim()).filter(Boolean);
  if (parts.length === 0) {
    throw new ScheduleError("Enter at least one time.");
  }
  return parts.map((p) => parseTime(p, allowSeconds));
}

const WINDOW_RE = /^(\d{1,2})(?::00)?\s*(?:-|–|to)\s*(\d{1,2})(?::00)?$/i;

/** Parses `8-18`, `08:00-18:00`, `22 to 6`. End hour is exclusive; 24 means midnight. */
export function parseWindow(text: string): HourWindow {
  const m = WINDOW_RE.exec(text.trim());
  if (!m) {
    throw new ScheduleError("Use the form 8-18 (start hour to end hour).");
  }
  const from = Number(m[1]);
  const to = Number(m[2]);
  if (from > 23 || to > 24 || to === 0) {
    throw new ScheduleError("Hours must be 0-23 for the start and 1-24 for the end.");
  }
  if (from === to) {
    throw new ScheduleError("Start and end hour must differ.");
  }
  return { from, to };
}

/** Parses `1,15,28` with a range check. */
export function parseNumberList(text: string, min: number, max: number, what: string): number[] {
  const parts = text.split(/[,;]|\s+/).map((p) => p.trim()).filter(Boolean);
  if (parts.length === 0) {
    throw new ScheduleError(`Enter at least one ${what}.`);
  }
  const nums = parts.map((p) => {
    const n = Number(p);
    if (!Number.isInteger(n) || n < min || n > max) {
      throw new ScheduleError(`"${p}" is not a valid ${what} (${min}-${max}).`);
    }
    return n;
  });
  return unique(nums);
}

export function parsePositiveInt(text: string, max: number, what: string): number {
  const n = Number(text.trim());
  if (!Number.isInteger(n) || n < 1 || n > max) {
    throw new ScheduleError(`Enter a whole number of ${what} between 1 and ${max}.`);
  }
  return n;
}
