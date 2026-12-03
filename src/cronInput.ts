import { analyzeCron, CronAnalysisOptions, validateCron } from "./cron";
import { Flow, CANCEL, BACK } from "./flow";

export interface CronInputOptions {
  title: string;
  value?: string;
  placeholder?: string;
  /** When set, expressions with a different number of fields are rejected. */
  fieldCount?: 5 | 6;
  analysisOptions: CronAnalysisOptions;
  canGoBack?: boolean;
  flow?: Flow;
}

/** One-line summary used as the live prompt: description plus the next couple of run times. */
export function liveSummary(expression: string, options: CronAnalysisOptions, count = 2): string | undefined {
  const analysis = analyzeCron(expression, { ...options, occurrences: count });
  if (!analysis) {
    return undefined;
  }
  const next = analysis.occurrences.map((o) => `${o.formatted} (${o.relative})`).join(", ");
  return next ? `${analysis.description}  ·  next: ${next}` : analysis.description;
}

export function validateInput(value: string, options: CronInputOptions): string | undefined {
  const valid = validateCron(value, options.analysisOptions.maxLength);
  if (!valid) {
    return value.trim() ? "Not a valid cron expression." : "Type a cron expression.";
  }
  if (options.fieldCount && valid.fieldCount !== options.fieldCount) {
    const name = options.fieldCount === 6 ? "NCRONTAB" : "crontab";
    return `Expected ${options.fieldCount} fields for ${name}, got ${valid.fieldCount}.`;
  }
  return undefined;
}

/**
 * Shows an input box that validates a cron expression as you type and shows its meaning in the prompt.
 * Resolves to the normalized expression, or `undefined` when dismissed. Rethrows BACK when used inside a Flow.
 */
export async function promptCronExpression(options: CronInputOptions): Promise<string | undefined> {
  const flow = options.flow ?? new Flow();
  const fieldHint =
    options.fieldCount === 6
      ? "second minute hour day month weekday"
      : options.fieldCount === 5
        ? "minute hour day month weekday"
        : "second minute hour day month weekday  —  or 5 fields without seconds";
  try {
    const value = await flow.input({
      title: options.title,
      prompt: fieldHint,
      value: options.value ?? "",
      placeholder: options.placeholder ?? (options.fieldCount === 5 ? "*/5 * * * *" : "0 */5 * * * *"),
      canGoBack: options.canGoBack ?? false,
      validate: (v) => validateInput(v, options),
      describe: (v) => liveSummary(v, options.analysisOptions),
    });
    return validateCron(value, options.analysisOptions.maxLength)?.expression;
  } catch (err) {
    if (err === CANCEL) {
      return undefined;
    }
    if (err === BACK && !options.flow) {
      return undefined;
    }
    throw err;
  }
}
