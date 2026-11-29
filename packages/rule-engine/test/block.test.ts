import { test } from "node:test";
import assert from "node:assert/strict";
import { gateText, runBlock, runBlockTests, suggestBlockKey, validateBlock, type CustomBlock } from "../src/index.ts";

// Mockup screen 2: fragile AND weight >= 2 kg AND (dim_weight > 20 kg OR longest_side > 120 cm).
const block: CustomBlock = {
  $schema: "karrio.block/v1",
  key: "fragile_oversized",
  name: "Fragile & oversized",
  computed: [
    { key: "dim_weight", expr: "(length * width * depth) / 5000", unit: "kg" },
    { key: "longest_side", expr: "max(length, width, depth)", unit: "cm" },
  ],
  logic: {
    type: "gate",
    op: "and",
    inputs: [
      { field: "options.fragile", op: "eq", value: true },
      { field: "parcel.weight", op: "gte", value: 2, unit: "kg" },
      { type: "gate", op: "or", inputs: [
        { field: "dim_weight", op: "gt", value: 20, unit: "kg" },
        { field: "longest_side", op: "gt", value: 120, unit: "cm" },
      ] },
    ],
  },
};
const parcel = (weight: number, l: number, w: number, d: number) => ({ weight, length: l, width: w, depth: d, weight_unit: "kg" as const, dimension_unit: "cm" as const });

test("runBlock matches the mockup test cases", () => {
  assert.equal(runBlock(block, { parcel: parcel(3, 130, 20, 20), options: { fragile: true } }).passed, true);
  assert.equal(runBlock(block, { parcel: parcel(1, 30, 20, 10), options: { fragile: true } }).passed, false);
  assert.equal(runBlock(block, { parcel: parcel(12, 110, 70, 20), options: { fragile: true } }).passed, true); // dim 30.8 kg
  assert.equal(runBlock(block, { parcel: parcel(12, 110, 70, 20) }).passed, false); // not fragile
});

test("runBlock traces block inputs and short-circuits", () => {
  const r = runBlock(block, { parcel: parcel(1, 30, 20, 10), options: { fragile: true } });
  assert.deepEqual(r.trace, [
    { node: "fragile_oversized.0", passed: true },
    { node: "fragile_oversized.1", passed: false },
  ]);
});

test("runBlockTests reports ok and engine errors per case", () => {
  const res = runBlockTests(block, [
    { name: "vase", ctx: { parcel: parcel(3, 130, 20, 20), options: { fragile: true } }, expect: true },
    { name: "book", ctx: { parcel: parcel(1, 30, 20, 10) }, expect: true },
    { name: "info", ctx: { parcel: parcel(1, 30, 20, 10) } },
  ]);
  assert.deepEqual(res.map((r) => [r.passed, r.ok]), [[true, true], [false, false], [false, null]]);
  const bad: CustomBlock = { ...block, logic: { type: "gate", op: "not", inputs: [] } };
  const [e] = runBlockTests(bad, [{ name: "x", ctx: { parcel: {} }, expect: false }]);
  assert.equal(e!.ok, false);
  assert.match(e!.error!, /exactly one input/);
});

test("gateText renders the generated expression", () => {
  assert.equal(
    gateText(block.logic),
    "all (\n  options.fragile == true,\n  parcel.weight >= 2 kg,\n  any (\n    dim_weight > 20 kg,\n    longest_side > 120 cm\n  )\n)",
  );
  assert.match(gateText({ type: "gate", op: "at_least", n: 2, inputs: [{ type: "custom", ref: "b" }] }), /^at_least 2 \(\n  block\(b\)\n\)$/);
});

test("suggestBlockKey makes a valid key", () => {
  assert.equal(suggestBlockKey("Fragile & oversized"), "fragile_oversized");
  assert.equal(suggestBlockKey("2 day"), "block_2_day");
  assert.equal(suggestBlockKey("X"), "x_block");
});

test("validateBlock checks saved test cases", () => {
  assert.deepEqual(validateBlock({ ...block, tests: [{ name: "a", ctx: { parcel: {} }, expect: true }] }).errors, []);
  const v = validateBlock({ ...block, tests: [{ name: "", ctx: {}, expect: "yes" }, 5] });
  assert.deepEqual(v.errors.map((e) => e.path), ["$.tests[0].name", "$.tests[0].ctx", "$.tests[0].expect", "$.tests[1]"]);
});
