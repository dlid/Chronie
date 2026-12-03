import { test } from "node:test";
import assert from "node:assert/strict";
import { analyzeCron, looksLikeCron, normalizeSelection, formatRelative } from "../cron";

const opts = { maxLength: 100, occurrences: 3, timeZone: "UTC", now: new Date("2026-12-03T10:00:00Z") };

test("normalizeSelection strips quotes and collapses whitespace", () => {
  assert.equal(normalizeSelection('  "0  0 0 * * *" '), "0 0 0 * * *");
  assert.equal(normalizeSelection("'*/5 * * * *'"), "*/5 * * * *");
});

test("looksLikeCron accepts 5 and 6 field expressions", () => {
  assert.ok(looksLikeCron("0 0 0 * * *", 100));
  assert.ok(looksLikeCron("*/5 * * * *", 100));
  assert.ok(looksLikeCron("0 30 9 * * MON-FRI", 100));
});

test("looksLikeCron rejects non-cron text", () => {
  assert.ok(!looksLikeCron("hello world foo bar baz", 100));
  assert.ok(!looksLikeCron("1 2 3 4 5", 100), "bare numbers need an operator");
  assert.ok(!looksLikeCron("0 0 0 *", 100), "too few fields");
  assert.ok(!looksLikeCron("0 0 0 * * * *", 100), "too many fields");
  assert.ok(!looksLikeCron("0 0 0 * * *", 5), "respects maxLength");
});

test("analyzeCron returns occurrences for a 6-field expression", () => {
  const result = analyzeCron("0 0 0 * * *", opts);
  assert.ok(result);
  assert.equal(result.fieldCount, 6);
  assert.deepEqual(
    result.fields.map((f) => f.name),
    ["second", "minute", "hour", "day", "month", "weekday"]
  );
  assert.equal(result.occurrences.length, 3);
  assert.equal(result.occurrences[0].formatted, "2026-12-04 00:00:00");
  assert.equal(result.occurrences[0].offset, "UTC+00:00");
  assert.equal(result.occurrences[0].relative, "in 14 hours");
  assert.match(result.description, /00:00/);
});

test("analyzeCron handles 5-field expressions", () => {
  const result = analyzeCron("*/15 * * * *", opts);
  assert.ok(result);
  assert.equal(result.fieldCount, 5);
  assert.equal(result.fields[0].name, "minute");
  assert.equal(result.occurrences[0].formatted, "2026-12-03 10:15:00");
});

test("analyzeCron rejects syntactically invalid cron", () => {
  assert.equal(analyzeCron("99 99 99 * * *", opts), undefined);
  assert.equal(analyzeCron("a-b * * * *", opts), undefined);
});

test("analyzeCron falls back to local zone for unknown time zone", () => {
  const result = analyzeCron("0 0 0 * * *", { ...opts, timeZone: "Not/AZone" });
  assert.ok(result);
  assert.equal(result.timeZone, Intl.DateTimeFormat().resolvedOptions().timeZone);
});

test("formatRelative picks a sensible unit", () => {
  const from = new Date("2026-01-01T00:00:00Z");
  assert.equal(formatRelative(from, new Date("2026-01-01T00:00:30Z")), "in 30 seconds");
  assert.equal(formatRelative(from, new Date("2026-01-01T13:00:00Z")), "in 13 hours");
  assert.equal(formatRelative(from, new Date("2026-01-03T00:00:00Z")), "in 2 days");
});
