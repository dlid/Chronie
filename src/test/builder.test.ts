import { test } from "node:test";
import assert from "node:assert/strict";
import { buildExpression, parseTimes, parseWindow, parseNumberList, ScheduleError } from "../builder";
import { validateCron } from "../cron";
import { wrapForInsert, enclosingQuote } from "../insert";

const t = (hour: number, minute = 0, second = 0) => ({ hour, minute, second });

test("interval schedules", () => {
  assert.equal(buildExpression({ kind: "interval", unit: "minute", step: 5, days: { kind: "every" } }, "ncrontab"), "0 */5 * * * *");
  assert.equal(buildExpression({ kind: "interval", unit: "minute", step: 5, days: { kind: "every" } }, "crontab"), "*/5 * * * *");
  assert.equal(buildExpression({ kind: "interval", unit: "minute", step: 1, days: { kind: "every" } }, "ncrontab"), "0 * * * * *");
  assert.equal(buildExpression({ kind: "interval", unit: "hour", step: 1, days: { kind: "weekdays" } }, "crontab"), "0 * * * MON-FRI");
  assert.equal(buildExpression({ kind: "interval", unit: "second", step: 30, days: { kind: "every" } }, "ncrontab"), "*/30 * * * * *");
  assert.throws(
    () => buildExpression({ kind: "interval", unit: "second", step: 30, days: { kind: "every" } }, "crontab"),
    ScheduleError
  );
});

test("interval with hour window", () => {
  const days = { kind: "every" } as const;
  assert.equal(buildExpression({ kind: "interval", unit: "minute", step: 15, window: { from: 8, to: 18 }, days }, "ncrontab"), "0 */15 8-17 * * *");
  assert.equal(buildExpression({ kind: "interval", unit: "hour", step: 2, window: { from: 8, to: 18 }, days }, "crontab"), "0 8-17/2 * * *");
  assert.equal(buildExpression({ kind: "interval", unit: "hour", step: 1, window: { from: 22, to: 6 }, days }, "crontab"), "0 22-23,0-5 * * *");
  assert.equal(buildExpression({ kind: "interval", unit: "minute", step: 5, window: { from: 9, to: 10 }, days }, "crontab"), "*/5 9 * * *");
});

test("daily schedules and weekday handling", () => {
  assert.equal(buildExpression({ kind: "daily", times: [t(9)], days: { kind: "every" } }, "ncrontab"), "0 0 9 * * *");
  assert.equal(buildExpression({ kind: "daily", times: [t(9), t(17)], days: { kind: "weekdays" } }, "crontab"), "0 9,17 * * MON-FRI");
  assert.equal(buildExpression({ kind: "daily", times: [t(6, 30, 15)], days: { kind: "weekends" } }, "ncrontab"), "15 30 6 * * SAT,SUN");
  assert.equal(buildExpression({ kind: "daily", times: [t(9)], days: { kind: "custom", days: [0, 3, 1] } }, "crontab"), "0 9 * * MON,WED,SUN");
  assert.equal(buildExpression({ kind: "daily", times: [t(9)], days: { kind: "custom", days: [1, 2, 3, 4, 5] } }, "crontab"), "0 9 * * MON-FRI");
  assert.equal(buildExpression({ kind: "daily", times: [t(9)], days: { kind: "custom", days: [0, 1, 2, 3, 4, 5, 6] } }, "crontab"), "0 9 * * *");
  assert.throws(() => buildExpression({ kind: "daily", times: [t(9, 15), t(17, 30)], days: { kind: "every" } }, "crontab"), /same minute/);
  assert.throws(() => buildExpression({ kind: "daily", times: [t(9, 0, 30)], days: { kind: "every" } }, "crontab"), /NCRONTAB/);
});

test("monthly and yearly schedules", () => {
  assert.equal(buildExpression({ kind: "monthly", daysOfMonth: [15, 1], time: t(12) }, "ncrontab"), "0 0 12 1,15 * *");
  assert.equal(buildExpression({ kind: "monthly", daysOfMonth: [1], months: [1, 7], time: t(8, 30) }, "crontab"), "30 8 1 1,7 *");
  assert.equal(buildExpression({ kind: "yearly", months: [12], dayOfMonth: 24, time: t(18) }, "crontab"), "0 18 24 12 *");
});

test("every built expression is accepted by the parser", () => {
  const samples = [
    buildExpression({ kind: "interval", unit: "hour", step: 3, window: { from: 22, to: 6 }, days: { kind: "weekdays" } }, "ncrontab"),
    buildExpression({ kind: "daily", times: [t(7), t(19)], days: { kind: "custom", days: [2, 4] } }, "ncrontab"),
    buildExpression({ kind: "monthly", daysOfMonth: [28], months: [2], time: t(23, 59) }, "crontab"),
  ];
  for (const s of samples) {
    assert.ok(validateCron(s, 100), `expected valid: ${s}`);
  }
});

test("input parsing", () => {
  assert.deepEqual(parseTimes("9, 17:30", true), [t(9), t(17, 30)]);
  assert.deepEqual(parseTimes("06:15:30", true), [t(6, 15, 30)]);
  assert.throws(() => parseTimes("06:15:30", false), /NCRONTAB/);
  assert.throws(() => parseTimes("25:00", true), /out of range/);
  assert.deepEqual(parseWindow("8-18"), { from: 8, to: 18 });
  assert.deepEqual(parseWindow("08:00 to 24:00"), { from: 8, to: 24 });
  assert.throws(() => parseWindow("8-8"), /differ/);
  assert.deepEqual(parseNumberList("15, 1, 15", 1, 31, "day"), [1, 15]);
  assert.throws(() => parseNumberList("0", 1, 31, "day"), /not a valid day/);
});

test("enclosingQuote detects string literals", () => {
  assert.equal(enclosingQuote('foo("")', 5), '"');
  assert.equal(enclosingQuote("x = '0 0 * * *'", 10), "'");
  assert.equal(enclosingQuote('a = "it\\"s" + ', 13), undefined);
  assert.equal(enclosingQuote("plain text", 5), undefined);
});

test("wrapForInsert adds quotes only when needed", () => {
  const expr = "0 0 9 * * *";
  assert.equal(wrapForInsert(expr, 'TimerTrigger("")', 14, 14, "auto"), expr);
  assert.equal(wrapForInsert(expr, "schedule: ", 10, 10, "auto"), `"${expr}"`);
  assert.equal(wrapForInsert(expr, "x = '* * * * *'", 4, 15, "auto"), `'${expr}'`);
  assert.equal(wrapForInsert(expr, "schedule: ", 10, 10, "never"), expr);
});
