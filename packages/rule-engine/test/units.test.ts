import { test } from "node:test";
import assert from "node:assert/strict";
import { compare, normalizeParcel, toCm, toKg } from "../src/index.ts";

test("unit conversion", () => {
  assert.equal(toKg(1, "lb"), 0.45359237);
  assert.equal(toKg(16, "oz"), 0.45359237);
  assert.equal(toKg(500, "g"), 0.5);
  assert.equal(toCm(1, "in"), 2.54);
  assert.equal(toCm(25, "mm"), 2.5);
});
test("normalizeParcel converts and maps height to depth", () => {
  const p = normalizeParcel({ weight: 2, weight_unit: "lb", length: 10, height: 5, dimension_unit: "in", packaging_type: "box" });
  assert.equal(p.weight, 0.90718474);
  assert.equal(p.length, 25.4);
  assert.equal(p.depth, 12.7);
  assert.equal(p.packaging_type, "box");
});
test("compare operators", () => {
  assert.ok(compare(5, "eq", 5));
  assert.ok(compare("CA", "neq", "US"));
  assert.ok(compare(6, "gt", 5) && compare(5, "gte", 5) && compare(4, "lt", 5) && compare(5, "lte", 5));
  assert.ok(compare("CA", "in", ["CA", "MX"]));
  assert.ok(compare("US", "not_in", ["CA", "MX"]));
  assert.ok(compare(5, "between", [5, 10]) && !compare(11, "between", [5, 10]));
  assert.ok(!compare(undefined, "neq", 1) && !compare(null, "not_in", [1]));
  assert.ok(!compare("6", "gt", 5));
  assert.throws(() => compare(1, "in", 1), /needs a list/);
});
