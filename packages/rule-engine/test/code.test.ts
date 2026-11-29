import { test } from "node:test";
import assert from "node:assert/strict";
import { formatRule, offsetToLineColumn, parseRuleText, ruleChecks, type Rule } from "../src/index.ts";

const rule: Rule = {
  $schema: "karrio.rule/v1", id: "r", name: "R",
  root: {
    type: "condition", id: "n1", test: { field: "parcel.weight", op: "gt", value: 5 },
    yes: { type: "action", id: "a1", do: "use_service", carrier: "dhl_express" },
    no: { type: "action", id: "a2", do: "block_service", carrier: "usps" },
  },
} as Rule;

test("format and parse round-trip", () => {
  const r = parseRuleText(formatRule(rule));
  assert.equal(r.ok, true);
  assert.deepEqual(r.rule, rule);
});
test("syntax error reports a line and column", () => {
  const text = '{\n  "id": "r",\n  oops\n}';
  const r = parseRuleText(text);
  assert.equal(r.ok, false);
  assert.ok(!r.ok && r.syntax);
  if (!r.ok && r.syntax?.line) assert.equal(r.syntax.line, 3);
  const checks = ruleChecks(r);
  assert.equal(checks.length, 1);
  assert.equal(checks[0].status, "error");
  assert.match(r.errors[0].message, /^Invalid JSON/);
});
test("offsetToLineColumn", () => {
  assert.deepEqual(offsetToLineColumn("ab\ncd", 4), { line: 2, column: 2 });
  assert.deepEqual(offsetToLineColumn("", 9), { line: 1, column: 1 });
});
test("checks: all ok, carrier warning", () => {
  const r = parseRuleText(formatRule(rule), { connectedCarriers: ["dhl_express"] });
  assert.equal(r.ok, true);
  const checks = ruleChecks(r, { connectedCarriers: ["dhl_express"] });
  assert.deepEqual(checks.map((c) => [c.id, c.status]), [["schema", "ok"], ["exits", "ok"], ["loops", "ok"], ["carriers", "ok"], ["carriers", "warn"]]);
  assert.match(checks[4].text, /usps is not connected/);
});
test("checks: missing exit and unknown block", () => {
  const bad = { ...rule, root: { type: "custom", id: "c", ref: "nope", yes: { type: "action", id: "a", do: "select", strategy: "cheapest" } } };
  const r = parseRuleText(JSON.stringify(bad), { blocks: {} });
  assert.equal(r.ok, false);
  const checks = ruleChecks(r);
  assert.deepEqual(checks.map((c) => [c.id, c.status]), [["schema", "ok"], ["exits", "error"], ["loops", "ok"], ["refs", "error"]]);
});
test("checks: schema error", () => {
  const r = parseRuleText(JSON.stringify({ ...rule, $schema: "x" }));
  assert.equal(ruleChecks(r)[0].status, "error");
});
