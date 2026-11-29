import { test } from "node:test";
import assert from "node:assert/strict";
import { RuleEngineError, evaluate, type Node, type Rule } from "../src/index.ts";

const rule = (root: Node, units?: Rule["units"]): Rule => ({ $schema: "karrio.rule/v1", id: "r", name: "r", units, root });
const yes = { type: "action", id: "y", do: "select", strategy: "cheapest" } as const;
const no = { type: "action", id: "n", do: "select", strategy: "fastest" } as const;

test("rule default units apply to test values", () => {
  const r = rule({ type: "condition", id: "c", test: { field: "parcel.weight", op: "gt", value: 10 }, yes, no }, { weight: "lb" });
  assert.equal(evaluate(r, { parcel: { weight: 5 } }).action?.id, "y"); // 5 kg > 10 lb (4.54 kg)
  assert.equal(evaluate(r, { parcel: { weight: 4 } }).action?.id, "n");
});
test("bare field names resolve to parcel fields; quantity is unitless", () => {
  const r = rule({ type: "condition", id: "c", test: { field: "quantity", op: "gte", value: 3 }, yes, no }, { weight: "lb" });
  assert.equal(evaluate(r, { parcel: { quantity: 3 } }).action?.id, "y");
});
test("unknown custom block is a clear error", () => {
  const r = rule({ type: "custom", id: "c", ref: "nope", yes, no });
  assert.throws(() => evaluate(r, { parcel: {} }), (e: unknown) => e instanceof RuleEngineError && /Unknown custom block "nope"/.test(e.message));
});
test("invalid at_least n throws", () => {
  const r = rule({ type: "gate", id: "g", op: "at_least", n: 3, inputs: [{ field: "parcel.weight", op: "gt", value: 1 }], yes, no });
  assert.throws(() => evaluate(r, { parcel: {} }), /1 <= n <= 1/);
});
test("cyclic object graph hits the step limit instead of hanging", () => {
  const c: any = { type: "condition", id: "c", test: { field: "parcel.weight", op: "gt", value: 1 }, no };
  c.yes = c;
  assert.throws(() => evaluate(rule(c), { parcel: { weight: 5 } }, { maxSteps: 50 }), /step limit/);
});
test("evaluate is pure: input is not mutated", () => {
  const ctx = { parcel: { weight: 2, weight_unit: "lb" as const } };
  const r = rule({ type: "condition", id: "c", test: { field: "parcel.weight", op: "gt", value: 0.5 }, yes, no });
  const before = JSON.stringify([r, ctx]);
  evaluate(r, ctx);
  assert.equal(JSON.stringify([r, ctx]), before);
});
