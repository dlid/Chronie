import { test } from "node:test";
import assert from "node:assert/strict";
import { matchAt, scanLine, scanLines } from "../scanner";

test("scanLine finds quoted expressions and excludes the quotes", () => {
  const line = '  [TimerTrigger("0 */5 * * * *")] public void Run()';
  const [m] = scanLine(line, 3, 100);
  assert.ok(m);
  assert.equal(m.expression, "0 */5 * * * *");
  assert.equal(m.line, 3);
  assert.equal(line.slice(m.start, m.end), "0 */5 * * * *");
  assert.equal(m.fieldCount, 6);
});

test("scanLine finds multiple quoted expressions on one line", () => {
  const line = `schedules: ['0 0 * * *', "30 4 1,15 * 5"]`;
  const found = scanLine(line, 0, 100);
  assert.deepEqual(
    found.map((m) => m.expression),
    ["0 0 * * *", "30 4 1,15 * 5"]
  );
});

test("scanLine finds a bare expression that is the whole line", () => {
  const [m] = scanLine("   0 30 9 * * MON-FRI,", 7, 100);
  assert.ok(m);
  assert.equal(m.expression, "0 30 9 * * MON-FRI");
  assert.equal(m.start, 3);
  assert.equal(m.end, 3 + "0 30 9 * * MON-FRI".length);
});

test("scanLine ignores unquoted expressions embedded in other text", () => {
  assert.deepEqual(scanLine("runs at 0 0 0 * * * every day", 0, 100), []);
  assert.deepEqual(scanLine('"hello world foo bar baz"', 0, 100), []);
  assert.deepEqual(scanLine("", 0, 100), []);
});

test("scanLines reports absolute line numbers", () => {
  const found = scanLines(["x", '"*/15 * * * *"', "y", "0 0 0 * * *"], 10, 100);
  assert.deepEqual(
    found.map((m) => m.line),
    [11, 13]
  );
});

test("matchAt only returns a match when the column is inside it", () => {
  const line = 'const a = "0 0 0 * * *";';
  assert.ok(matchAt(line, 0, 14, 100));
  assert.equal(matchAt(line, 0, 2, 100), undefined);
});
