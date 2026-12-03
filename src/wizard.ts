import * as vscode from "vscode";
import {
  buildExpression,
  CronFormat,
  DaySpec,
  HourWindow,
  MONTH_LABELS,
  parseNumberList,
  parsePositiveInt,
  parseTime,
  parseTimes,
  parseWindow,
  Schedule,
  ScheduleError,
  TimeOfDay,
  WEEKDAY_LABELS,
} from "./builder";
import { analyzeCron, CronAnalysisOptions, describeCron, validateCron } from "./cron";
import { QuoteMode, wrapForInsert } from "./insert";

// --- Minimal multi-step input runner ---------------------------------------------------------

class FlowBack {}
class FlowCancel {}
const BACK = new FlowBack();
const CANCEL = new FlowCancel();

type Step = () => Promise<Step | undefined>;

interface PickOptions<T extends vscode.QuickPickItem> {
  title: string;
  placeholder?: string;
  items: T[];
  activeItem?: T;
  canGoBack: boolean;
  matchOnDescription?: boolean;
}

interface MultiPickOptions<T extends vscode.QuickPickItem> extends PickOptions<T> {
  selectedItems?: T[];
}

interface InputOptions {
  title: string;
  prompt: string;
  value?: string;
  placeholder?: string;
  canGoBack: boolean;
  validate: (value: string) => string | undefined;
  /** Optional live description shown as the prompt while typing valid input. */
  describe?: (value: string) => string | undefined;
}

class Flow {
  private readonly stack: Step[] = [];

  async run(start: Step): Promise<void> {
    let step: Step | undefined = start;
    while (step) {
      if (this.stack[this.stack.length - 1] !== step) {
        this.stack.push(step);
      }
      try {
        step = await step();
      } catch (err) {
        if (err === BACK) {
          this.stack.pop();
          step = this.stack.pop();
        } else if (err === CANCEL) {
          step = undefined;
        } else {
          throw err;
        }
      }
    }
  }

  pick<T extends vscode.QuickPickItem>(options: PickOptions<T>): Promise<T> {
    return new Promise<T>((resolve, reject) => {
      const qp = vscode.window.createQuickPick<T>();
      qp.title = options.title;
      qp.placeholder = options.placeholder;
      qp.items = options.items;
      qp.matchOnDescription = options.matchOnDescription ?? true;
      qp.ignoreFocusOut = true;
      if (options.activeItem) {
        qp.activeItems = [options.activeItem];
      }
      qp.buttons = options.canGoBack ? [vscode.QuickInputButtons.Back] : [];
      let settled = false;
      const done = (fn: () => void) => {
        if (!settled) {
          settled = true;
          fn();
          qp.dispose();
        }
      };
      qp.onDidTriggerButton((b) => b === vscode.QuickInputButtons.Back && done(() => reject(BACK)));
      qp.onDidAccept(() => {
        const item = qp.selectedItems[0] ?? qp.activeItems[0];
        if (item && item.kind !== vscode.QuickPickItemKind.Separator) {
          done(() => resolve(item));
        }
      });
      qp.onDidHide(() => done(() => reject(CANCEL)));
      qp.show();
    });
  }

  pickMany<T extends vscode.QuickPickItem>(options: MultiPickOptions<T>): Promise<T[]> {
    return new Promise<T[]>((resolve, reject) => {
      const qp = vscode.window.createQuickPick<T>();
      qp.title = options.title;
      qp.placeholder = options.placeholder;
      qp.items = options.items;
      qp.canSelectMany = true;
      qp.ignoreFocusOut = true;
      qp.selectedItems = options.selectedItems ?? [];
      qp.buttons = options.canGoBack ? [vscode.QuickInputButtons.Back] : [];
      let settled = false;
      const done = (fn: () => void) => {
        if (!settled) {
          settled = true;
          fn();
          qp.dispose();
        }
      };
      qp.onDidTriggerButton((b) => b === vscode.QuickInputButtons.Back && done(() => reject(BACK)));
      qp.onDidAccept(() => done(() => resolve([...qp.selectedItems])));
      qp.onDidHide(() => done(() => reject(CANCEL)));
      qp.show();
    });
  }

  input(options: InputOptions): Promise<string> {
    return new Promise<string>((resolve, reject) => {
      const ib = vscode.window.createInputBox();
      ib.title = options.title;
      ib.prompt = options.prompt;
      ib.value = options.value ?? "";
      ib.placeholder = options.placeholder;
      ib.ignoreFocusOut = true;
      ib.buttons = options.canGoBack ? [vscode.QuickInputButtons.Back] : [];
      let settled = false;
      const done = (fn: () => void) => {
        if (!settled) {
          settled = true;
          fn();
          ib.dispose();
        }
      };
      const refresh = (value: string) => {
        const error = options.validate(value);
        ib.validationMessage = error;
        if (!error && options.describe) {
          ib.prompt = options.describe(value) ?? options.prompt;
        } else {
          ib.prompt = options.prompt;
        }
        return error;
      };
      refresh(ib.value);
      ib.onDidChangeValue(refresh);
      ib.onDidTriggerButton((b) => b === vscode.QuickInputButtons.Back && done(() => reject(BACK)));
      ib.onDidAccept(() => {
        if (!refresh(ib.value)) {
          done(() => resolve(ib.value));
        }
      });
      ib.onDidHide(() => done(() => reject(CANCEL)));
      ib.show();
    });
  }
}

// --- Wizard ----------------------------------------------------------------------------------

interface Item<V = string> extends vscode.QuickPickItem {
  value: V;
}

type Unit = "second" | "minute" | "hour";
type Kind = "interval" | "daily" | "monthly" | "yearly" | "custom";

interface WizardState {
  format: CronFormat;
  kind?: Kind;
  schedule?: Schedule;
  /** Set when the user typed a raw expression in the Custom step. */
  customExpression?: string;
  unit?: Unit;
  step?: number;
  window?: HourWindow;
  days?: DaySpec;
  times?: TimeOfDay[];
  time?: TimeOfDay;
  daysOfMonth?: number[];
  months?: number[];
  dayOfMonth?: number;
}

export interface InsertWizardDeps {
  readAnalysisOptions: () => CronAnalysisOptions;
  readQuoteMode: () => QuoteMode;
  defaultFormat: () => CronFormat;
  memento: vscode.Memento;
}

const LAST_FORMAT_KEY = "insertWizard.lastFormat";

function validateWith(fn: (value: string) => unknown): (value: string) => string | undefined {
  return (value) => {
    try {
      fn(value);
      return undefined;
    } catch (err) {
      return err instanceof ScheduleError ? err.message : String(err);
    }
  };
}

function formatTime(t: TimeOfDay): string {
  const hh = String(t.hour).padStart(2, "0");
  const mm = String(t.minute).padStart(2, "0");
  return t.second ? `${hh}:${mm}:${String(t.second).padStart(2, "0")}` : `${hh}:${mm}`;
}

export async function runInsertWizard(deps: InsertWizardDeps): Promise<void> {
  const editor = vscode.window.activeTextEditor;
  const flow = new Flow();
  const state: WizardState = {
    format: deps.memento.get<CronFormat>(LAST_FORMAT_KEY) ?? deps.defaultFormat(),
  };

  const is6 = () => state.format === "ncrontab";
  const fieldCount = () => (is6() ? 6 : 5) as 5 | 6;

  /** Title suffix showing the expression built so far, once enough of the current path is known. */
  const preview = (): string => {
    if (state.customExpression) {
      return state.customExpression;
    }
    const sched = state.schedule ?? partialSchedule();
    if (!sched) {
      return "";
    }
    try {
      const expr = buildExpression(sched, state.format);
      return `${expr}  —  ${describeCron(expr, fieldCount())}`;
    } catch {
      return "";
    }
  };
  const title = (s: string) => {
    const p = preview();
    return p ? `${s}   ·   ${p}` : s;
  };

  function partialSchedule(): Schedule | undefined {
    const days: DaySpec = state.days ?? { kind: "every" };
    const time: TimeOfDay = state.time ?? { hour: 0, minute: 0, second: 0 };
    switch (state.kind) {
      case "interval":
        return state.unit && state.step
          ? { kind: "interval", unit: state.unit, step: state.step, window: state.window, days }
          : undefined;
      case "daily":
        return state.times ? { kind: "daily", times: state.times, days } : undefined;
      case "monthly":
        return state.daysOfMonth
          ? { kind: "monthly", daysOfMonth: state.daysOfMonth, months: state.months, time }
          : undefined;
      case "yearly":
        return state.months && state.dayOfMonth
          ? { kind: "yearly", months: state.months, dayOfMonth: state.dayOfMonth, time }
          : undefined;
      default:
        return undefined;
    }
  }

  // Step 1 -------------------------------------------------------------------------------------
  const stepFormat: Step = async () => {
    const items: Item<CronFormat>[] = [
      {
        value: "ncrontab",
        label: "$(azure) NCRONTAB — 6 fields",
        description: "second minute hour day month weekday",
        detail: "Azure Functions timer triggers, NCrontab, Quartz-style",
      },
      {
        value: "crontab",
        label: "$(terminal) Crontab — 5 fields",
        description: "minute hour day month weekday",
        detail: "Classic Unix cron, Kubernetes CronJob, GitHub Actions schedule",
      },
    ];
    const picked = await flow.pick({
      title: "Insert Crontab Expression — Format",
      placeholder: "Which flavour of cron expression?",
      items,
      activeItem: items.find((i) => i.value === state.format),
      canGoBack: false,
    });
    state.format = picked.value;
    await deps.memento.update(LAST_FORMAT_KEY, picked.value);
    return stepKind;
  };

  // Step 2 -------------------------------------------------------------------------------------
  const stepKind: Step = async () => {
    state.schedule = undefined;
    state.customExpression = undefined;
    state.kind = undefined;
    const items: Item<Kind>[] = [
      {
        value: "interval",
        label: "$(sync) At a regular interval",
        description: "every N seconds / minutes / hours",
        detail: "Optionally limited to a window of hours and certain days",
      },
      {
        value: "daily",
        label: "$(calendar) At a specific time of day",
        description: "every day, weekdays, or chosen weekdays",
        detail: "One or more times, e.g. 09:00 and 17:00",
      },
      { value: "monthly", label: "$(history) Monthly", description: "on chosen days of the month" },
      { value: "yearly", label: "$(milestone) Yearly / specific months", description: "on a day in chosen months" },
      { value: "custom", label: "$(edit) Custom", description: "type the expression yourself, with live validation" },
    ];
    const picked = await flow.pick({
      title: title("How often should it run?"),
      placeholder: "Pick the kind of schedule",
      items,
      activeItem: items.find((i) => i.value === state.kind),
      canGoBack: true,
    });
    state.kind = picked.value;
    switch (picked.value) {
      case "interval":
        return stepInterval;
      case "daily":
        return stepTimes;
      case "monthly":
        return stepDaysOfMonth;
      case "yearly":
        return stepMonths("yearly");
      case "custom":
        return stepCustom;
    }
  };

  // Interval path ------------------------------------------------------------------------------
  const stepInterval: Step = async () => {
    type Preset = { unit: Unit; step: number } | { ask: Unit };
    const presets: Item<Preset>[] = [];
    if (is6()) {
      for (const s of [10, 15, 30]) {
        presets.push({ value: { unit: "second", step: s }, label: `Every ${s} seconds` });
      }
      presets.push({ value: { ask: "second" }, label: "Every N seconds…" });
      presets.push({ label: "", kind: vscode.QuickPickItemKind.Separator, value: { ask: "second" } });
    }
    presets.push({ value: { unit: "minute", step: 1 }, label: "Every minute" });
    for (const s of [5, 10, 15, 30]) {
      presets.push({ value: { unit: "minute", step: s }, label: `Every ${s} minutes` });
    }
    presets.push({ value: { ask: "minute" }, label: "Every N minutes…" });
    presets.push({ label: "", kind: vscode.QuickPickItemKind.Separator, value: { ask: "minute" } });
    presets.push({ value: { unit: "hour", step: 1 }, label: "Every hour" });
    for (const s of [2, 3, 4, 6, 8, 12]) {
      presets.push({ value: { unit: "hour", step: s }, label: `Every ${s} hours` });
    }
    presets.push({ value: { ask: "hour" }, label: "Every N hours…" });

    const picked = await flow.pick({
      title: title("Interval"),
      placeholder: "How frequently?",
      items: presets,
      canGoBack: true,
    });
    if ("ask" in picked.value) {
      state.unit = picked.value.ask;
      return stepIntervalCustom;
    }
    state.unit = picked.value.unit;
    state.step = picked.value.step;
    return stepWindow;
  };

  const stepIntervalCustom: Step = async () => {
    const unit = state.unit!;
    const max = unit === "hour" ? 23 : 59;
    const value = await flow.input({
      title: title(`Every N ${unit}s`),
      prompt: `Run every how many ${unit}s? (1-${max})`,
      value: state.step ? String(state.step) : "",
      canGoBack: true,
      validate: validateWith((v) => parsePositiveInt(v, max, `${unit}s`)),
    });
    state.step = parsePositiveInt(value, max, `${unit}s`);
    return stepWindow;
  };

  const stepWindow: Step = async () => {
    const items: Item<"all" | "window">[] = [
      { value: "all", label: "$(globe) All day", description: "00:00 – 24:00" },
      {
        value: "window",
        label: "$(clock) Only between certain hours…",
        description: state.window ? `${state.window.from}-${state.window.to}` : "e.g. 8-18",
      },
    ];
    const picked = await flow.pick({
      title: title("Time window"),
      placeholder: "Should the interval be limited to part of the day?",
      items,
      activeItem: state.window ? items[1] : items[0],
      canGoBack: true,
    });
    if (picked.value === "all") {
      state.window = undefined;
      return stepDays(commitInterval);
    }
    const value = await flow.input({
      title: title("Time window"),
      prompt: "Start and end hour, end exclusive. 8-18 runs from 08:00 up to 17:59; 22-6 wraps past midnight.",
      value: state.window ? `${state.window.from}-${state.window.to}` : "",
      placeholder: "8-18",
      canGoBack: true,
      validate: validateWith(parseWindow),
    });
    state.window = parseWindow(value);
    return stepDays(commitInterval);
  };

  const commitInterval = (): Step => {
    state.schedule = { kind: "interval", unit: state.unit!, step: state.step!, window: state.window, days: state.days! };
    return stepReview;
  };

  // Daily path ---------------------------------------------------------------------------------
  const stepTimes: Step = async () => {
    const value = await flow.input({
      title: title("Time of day"),
      prompt: is6()
        ? "One or more times (HH:mm or HH:mm:ss), separated by commas. Times must share the same minute."
        : "One or more times (HH:mm), separated by commas. Times must share the same minute.",
      value: state.times ? state.times.map(formatTime).join(", ") : "",
      placeholder: "09:00, 17:00",
      canGoBack: true,
      validate: validateWith((v) => buildExpression({ kind: "daily", times: parseTimes(v, is6()), days: { kind: "every" } }, state.format)),
    });
    state.times = parseTimes(value, is6());
    return stepDays(() => {
      state.schedule = { kind: "daily", times: state.times!, days: state.days! };
      return stepReview;
    });
  };

  // Shared "days" sub-step ---------------------------------------------------------------------
  const stepDays = (next: () => Step): Step => async () => {
    const items: Item<DaySpec["kind"]>[] = [
      { value: "every", label: "$(calendar) Every day" },
      { value: "weekdays", label: "$(briefcase) Weekdays", description: "Monday – Friday" },
      { value: "weekends", label: "$(home) Weekends", description: "Saturday & Sunday" },
      { value: "custom", label: "$(checklist) Choose days…" },
    ];
    const picked = await flow.pick({
      title: title("Days"),
      placeholder: "On which days?",
      items,
      activeItem: items.find((i) => i.value === state.days?.kind),
      canGoBack: true,
    });
    if (picked.value !== "custom") {
      state.days = { kind: picked.value };
      return next();
    }
    return stepDaysCustom(next);
  };

  const stepDaysCustom = (next: () => Step): Step => async () => {
    const order = [1, 2, 3, 4, 5, 6, 0];
    const items: Item<number>[] = order.map((d) => ({ value: d, label: WEEKDAY_LABELS[d] }));
    let current = state.days?.kind === "custom" ? state.days.days : [];
    for (;;) {
      const picked = await flow.pickMany({
        title: title("Choose days"),
        placeholder: "Select one or more weekdays, then press Enter",
        items,
        selectedItems: items.filter((i) => current.includes(i.value)),
        canGoBack: true,
      });
      if (picked.length > 0) {
        state.days = { kind: "custom", days: picked.map((i) => i.value) };
        return next();
      }
      void vscode.window.showWarningMessage("Select at least one day.");
      current = [];
    }
  };

  // Monthly path -------------------------------------------------------------------------------
  const stepDaysOfMonth: Step = async () => {
    type Choice = number[] | "ask";
    const items: Item<Choice>[] = [
      { value: [1], label: "1st of the month" },
      { value: [15], label: "15th of the month" },
      { value: [1, 15], label: "1st and 15th" },
      { value: [28], label: "28th", description: "the last day that exists in every month" },
      { value: "ask", label: "$(checklist) Choose days…", description: "e.g. 1, 10, 20" },
    ];
    const picked = await flow.pick({
      title: title("Day of month"),
      placeholder: "On which day(s) of the month?",
      items,
      canGoBack: true,
    });
    if (picked.value !== "ask") {
      state.daysOfMonth = picked.value;
      return stepMonths("monthly");
    }
    const value = await flow.input({
      title: title("Days of month"),
      prompt: "Day numbers separated by commas (1-31). Note: cron has no 'last day of month' in NCRONTAB.",
      value: state.daysOfMonth?.join(", ") ?? "",
      placeholder: "1, 15",
      canGoBack: true,
      validate: validateWith((v) => parseNumberList(v, 1, 31, "day of month")),
    });
    state.daysOfMonth = parseNumberList(value, 1, 31, "day of month");
    return stepMonths("monthly");
  };

  const stepMonths = (mode: "monthly" | "yearly"): Step => async () => {
    if (mode === "monthly") {
      const items: Item<"all" | "pick">[] = [
        { value: "all", label: "$(calendar) Every month" },
        { value: "pick", label: "$(checklist) Only certain months…" },
      ];
      const picked = await flow.pick({
        title: title("Months"),
        placeholder: "In which months?",
        items,
        activeItem: state.months?.length ? items[1] : items[0],
        canGoBack: true,
      });
      if (picked.value === "all") {
        state.months = undefined;
        return stepSingleTime(commitMonthly);
      }
    }
    const items: Item<number>[] = MONTH_LABELS.map((label, i) => ({ value: i + 1, label }));
    for (;;) {
      const picked = await flow.pickMany({
        title: title("Choose months"),
        placeholder: "Select one or more months, then press Enter",
        items,
        selectedItems: items.filter((i) => state.months?.includes(i.value)),
        canGoBack: true,
      });
      if (picked.length > 0) {
        state.months = picked.map((i) => i.value);
        return mode === "monthly" ? stepSingleTime(commitMonthly) : stepDayOfMonth;
      }
      void vscode.window.showWarningMessage("Select at least one month.");
    }
  };

  const commitMonthly = (): Step => {
    state.schedule = { kind: "monthly", daysOfMonth: state.daysOfMonth!, months: state.months, time: state.time! };
    return stepReview;
  };

  // Yearly path --------------------------------------------------------------------------------
  const stepDayOfMonth: Step = async () => {
    const value = await flow.input({
      title: title("Day of month"),
      prompt: "Which day of the month? (1-31)",
      value: state.dayOfMonth ? String(state.dayOfMonth) : "",
      placeholder: "1",
      canGoBack: true,
      validate: validateWith((v) => parsePositiveInt(v, 31, "days")),
    });
    state.dayOfMonth = parsePositiveInt(value, 31, "days");
    return stepSingleTime(() => {
      state.schedule = { kind: "yearly", months: state.months!, dayOfMonth: state.dayOfMonth!, time: state.time! };
      return stepReview;
    });
  };

  const stepSingleTime = (next: () => Step): Step => async () => {
    const value = await flow.input({
      title: title("Time of day"),
      prompt: is6() ? "Time as HH:mm or HH:mm:ss" : "Time as HH:mm",
      value: state.time ? formatTime(state.time) : "",
      placeholder: "09:00",
      canGoBack: true,
      validate: validateWith((v) => parseTime(v, is6())),
    });
    state.time = parseTime(value, is6());
    return next();
  };

  // Custom path --------------------------------------------------------------------------------
  const stepCustom: Step = async () => {
    const opts = deps.readAnalysisOptions();
    const validate = (v: string): string | undefined => {
      const valid = validateCron(v, opts.maxLength);
      if (!valid) {
        return v.trim() ? "Not a valid cron expression." : "Type a cron expression.";
      }
      if (valid.fieldCount !== fieldCount()) {
        return `Expected ${fieldCount()} fields for ${is6() ? "NCRONTAB" : "crontab"}, got ${valid.fieldCount}.`;
      }
      return undefined;
    };
    const value = await flow.input({
      title: title("Custom expression"),
      prompt: is6() ? "second minute hour day month weekday" : "minute hour day month weekday",
      value: state.customExpression ?? "",
      placeholder: is6() ? "0 */5 * * * *" : "*/5 * * * *",
      canGoBack: true,
      validate,
      describe: (v) => validateCron(v, opts.maxLength)?.description,
    });
    state.customExpression = validateCron(value, opts.maxLength)!.expression;
    return stepReview;
  };

  // Review -------------------------------------------------------------------------------------
  type Action = "insert" | "insertPlain" | "copy" | "restart" | "noop";
  const stepReview: Step = async () => {
    const expression = state.customExpression ?? buildExpression(state.schedule!, state.format);
    const analysis = analyzeCron(expression, { ...deps.readAnalysisOptions(), occurrences: 3 });
    const description = analysis?.description ?? describeCron(expression, fieldCount());

    const items: Item<Action>[] = [];
    if (editor) {
      const insertText = computeInsertText(editor, expression, deps.readQuoteMode());
      items.push({
        value: "insert",
        label: "$(insert) Insert",
        description: insertText,
        detail: editor.selection.isEmpty ? "at the cursor" : "replacing the selection",
      });
      if (insertText !== expression) {
        items.push({ value: "insertPlain", label: "$(insert) Insert without quotes", description: expression });
      }
    }
    items.push({ value: "copy", label: "$(copy) Copy to clipboard", description: expression });
    items.push({ value: "restart", label: "$(debug-restart) Start over" });
    if (analysis && analysis.occurrences.length > 0) {
      items.push({ label: `Next occurrences (${analysis.timeZone})`, kind: vscode.QuickPickItemKind.Separator, value: "noop" });
      for (const occ of analysis.occurrences) {
        items.push({ value: "noop", label: `$(watch) ${occ.formatted}`, description: `${occ.offset} · ${occ.relative}` });
      }
      if (is6()) {
        items.push({
          value: "noop",
          label: "$(info) Azure Functions evaluates NCRONTAB in UTC unless WEBSITE_TIME_ZONE is set",
        });
      }
    }

    const picked = await flow.pick({
      title: `${expression}   —   ${description}`,
      placeholder: "Review and insert",
      items,
      canGoBack: true,
      matchOnDescription: false,
    });
    switch (picked.value) {
      case "insert":
        await insertIntoEditor(editor!, expression, deps.readQuoteMode());
        return undefined;
      case "insertPlain":
        await insertIntoEditor(editor!, expression, "never");
        return undefined;
      case "copy":
        await vscode.env.clipboard.writeText(expression);
        void vscode.window.setStatusBarMessage(`$(check) Copied ${expression}`, 3000);
        return undefined;
      case "restart":
        return stepFormat;
      case "noop":
        return stepReview;
    }
  };

  await flow.run(stepFormat);
}

function computeInsertText(editor: vscode.TextEditor, expression: string, mode: QuoteMode): string {
  const sel = editor.selection;
  const lineText = editor.document.lineAt(sel.start.line).text;
  const end = sel.isSingleLine ? sel.end.character : lineText.length;
  return wrapForInsert(expression, lineText, sel.start.character, end, mode);
}

async function insertIntoEditor(editor: vscode.TextEditor, expression: string, mode: QuoteMode): Promise<void> {
  const ok = await editor.edit((eb) => {
    for (const sel of editor.selections) {
      const lineText = editor.document.lineAt(sel.start.line).text;
      const end = sel.isSingleLine ? sel.end.character : lineText.length;
      eb.replace(sel, wrapForInsert(expression, lineText, sel.start.character, end, mode));
    }
  });
  if (!ok) {
    void vscode.window.showErrorMessage("Could not insert the expression.");
    return;
  }
  await vscode.window.showTextDocument(editor.document, { viewColumn: editor.viewColumn, preserveFocus: false });
}
