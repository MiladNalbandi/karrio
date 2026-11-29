import { test } from "node:test";
import assert from "node:assert/strict";
import { validateBlock, validateRule } from "../src/index.ts";

const act = (id: string) => ({ type: "action", id, do: "use_service", carrier: "ups" });
const base = (root: unknown) => ({ $schema: "karrio.rule/v1", id: "r", name: "R", root });
const paths = (r: { errors: { path: string }[] }) => r.errors.map((e) => e.path);

test("valid rule has no errors", () => {
  const r = validateRule(base({ type: "condition", id: "c", test: { field: "parcel.weight", op: "gt", value: 1 }, yes: act("a"), no: act("b") }));
  assert.deepEqual(r, { errors: [], warnings: [] });
});
test("non-object and schema errors", () => {
  assert.deepEqual(paths(validateRule(null)), ["$"]);
  assert.deepEqual(paths(validateRule({ root: act("a") })), ["$.$schema", "$.id", "$.name"]);
  assert.deepEqual(paths(validateRule({ ...base(act("a")), units: { weight: "stone" } })), ["$.units.weight"]);
});
test("missing exits, duplicate ids, bad ops and values", () => {
  const r = validateRule(base({ type: "condition", id: "a", test: { field: "x", op: "like", value: 1 }, yes: act("a") }));
  assert.deepEqual(paths(r), ["$.root.test.op", "$.root.yes.id", "$.root.no"]);
  const v = validateRule(base({ type: "condition", id: "c", test: { field: "parcel.weight", op: "between", value: [5, 1] }, yes: act("a"), no: act("b") }));
  assert.deepEqual(paths(v), ["$.root.test.value"]);
});
test("gate rules: not takes one input, at_least n range, n only for at_least", () => {
  const t = { field: "parcel.weight", op: "gt", value: 1 };
  const g = (extra: object) => validateRule(base({ type: "gate", id: "g", inputs: [t, t], yes: act("a"), no: act("b"), ...extra }));
  assert.deepEqual(paths(g({ op: "not" })), ["$.root.inputs"]);
  assert.deepEqual(paths(g({ op: "at_least", n: 3 })), ["$.root.n"]);
  assert.deepEqual(paths(g({ op: "and", n: 1 })), ["$.root.n"]);
  assert.deepEqual(paths(g({ op: "at_least", n: 2 })), []);
  assert.deepEqual(paths(validateRule(base({ type: "gate", id: "g", op: "or", inputs: [], yes: act("a"), no: act("b") }))), ["$.root.inputs"]);
});
test("cycles are detected", () => {
  const c: any = { type: "condition", id: "c", test: { field: "parcel.weight", op: "gt", value: 1 }, no: act("b") };
  c.yes = c;
  assert.ok(validateRule(base(c)).errors.some((e) => e.message === "Cycle detected"));
});
test("custom refs must exist when blocks are given", () => {
  const r = base({ type: "custom", id: "c", ref: "missing", yes: act("a"), no: act("b") });
  assert.deepEqual(paths(validateRule(r)), []);
  assert.deepEqual(paths(validateRule(r, { blocks: [] })), ["$.root.ref"]);
});
test("action checks and carrier warning", () => {
  const r = validateRule(base({ type: "condition", id: "c", test: { field: "f", op: "eq", value: "x" },
    yes: { type: "action", id: "a", do: "select" }, no: { type: "action", id: "b", do: "use_service", carrier: "dhl" } }), { connectedCarriers: ["ups"] });
  assert.deepEqual(paths(r), ["$.root.yes.strategy"]);
  assert.deepEqual(r.warnings.map((w) => w.path), ["$.root.no.carrier"]);
});
test("block validation: key pattern, expressions, unknown variables, self ref", () => {
  const b = validateBlock({
    $schema: "karrio.block/v1", key: "Bad-Key", name: "B",
    computed: [{ key: "dw", expr: "(length * width" }, { key: "x2", expr: "foo * 2" }, { key: "x3", expr: "dw * 2", unit: "kg" }],
    logic: { type: "gate", op: "and", inputs: [{ type: "custom", ref: "Bad-Key" }] },
  });
  assert.deepEqual(paths(b), ["$.key", "$.computed[0].expr", "$.computed[1].expr", "$.logic.inputs[0].ref"]);
  assert.match(b.errors[1]!.message, /Expected "\)"/);
});
