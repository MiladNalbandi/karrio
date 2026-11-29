import { test } from "node:test";
import assert from "node:assert/strict";
import { ExpressionError, evaluateExpression, parseExpression, variablesOf } from "../src/index.ts";

const ev = (s: string, v: Record<string, number> = {}) => evaluateExpression(parseExpression(s), v);

test("precedence, parentheses and unary minus", () => {
  assert.equal(ev("1 + 2 * 3"), 7);
  assert.equal(ev("(1 + 2) * 3"), 9);
  assert.equal(ev("-2 * -3"), 6);
  assert.equal(ev("10 / 4 - 1"), 1.5);
  assert.equal(ev(".5 + 1."), 1.5);
});
test("variables and functions", () => {
  assert.equal(ev("(length * width * depth) / 5000", { length: 50, width: 40, depth: 60 }), 24);
  assert.equal(ev("max(a, b, 3)", { a: 1, b: 7 }), 7);
  assert.equal(ev("min(a, 2)", { a: 5 }), 2);
  assert.equal(ev("round(2.5)"), 3);
  assert.equal(ev("round(-2.5)"), -3);
  assert.equal(ev("round(1.2345, 2)"), 1.23);
  assert.deepEqual([...variablesOf(parseExpression("max(a, b) + a * c"))].sort(), ["a", "b", "c"]);
});
test("rejects unsafe or malformed input without evaluating it", () => {
  for (const bad of ["", "1 +", "(1", "1)", "foo(1)", "a.b", "a; b", "process.exit()", "1 ** 2", "constructor['x']", "max()", "round(1,2,3)", "1 2", "`x`"]) {
    assert.throws(() => parseExpression(bad), ExpressionError, bad);
  }
  assert.throws(() => parseExpression("(".repeat(100) + "1" + ")".repeat(100)), /nested too deeply/);
});
test("runtime errors", () => {
  assert.throws(() => ev("1 / 0"), /Division by zero/);
  assert.throws(() => ev("x + 1"), /missing variable "x"/);
  assert.throws(() => ev("toString", {} as Record<string, number>), /missing variable/);
});
