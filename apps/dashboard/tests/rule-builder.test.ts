import { test } from "node:test";
import assert from "node:assert/strict";
import { evaluate, graphToRule, ruleToGraph } from "@karrio/rule-engine";
import { describeAction, describeTest, parseTestValue } from "@karrio/core/components/rule-builder/catalog.ts";
import { canConnect, fromRF, makeEdge, toRFEdges, toRFNodes } from "@karrio/core/components/rule-builder/adapter.ts";
import { DEFAULT_TEST_INPUTS, toContext } from "@karrio/core/components/rule-builder/test-context.ts";

const rule = {
  $schema: "karrio.rule/v1" as const,
  id: "rule_t3",
  name: "Heavy & big boxes",
  units: { weight: "kg" as const, dimension: "cm" as const },
  root: {
    type: "condition" as const,
    id: "c_weight",
    test: { field: "parcel.weight", op: "gt" as const, value: 5, unit: "kg" as const },
    yes: {
      type: "condition" as const,
      id: "c_depth",
      test: { field: "parcel.depth", op: "gt" as const, value: 30, unit: "cm" as const },
      yes: { type: "action" as const, id: "a_dhl", do: "use_service" as const, carrier: "dhl_express" },
      no: { type: "action" as const, id: "a_ups", do: "use_service" as const, carrier: "ups", service: "ups_ground" },
    },
    no: { type: "action" as const, id: "a_cheap", do: "select" as const, strategy: "cheapest" as const },
  },
};

test("describe helpers render the mockup labels", () => {
  assert.equal(describeTest({ field: "parcel.weight", op: "gt", value: 5, unit: "kg" }), "Weight > 5 kg");
  assert.equal(describeTest({ field: "recipient.country_code", op: "in", value: ["CA", "MX"] }), "Country is one of CA, MX");
  assert.equal(describeTest({ field: "parcel.weight", op: "between", value: [1, 5] }), "Weight between 1 – 5");
  assert.equal(describeAction({ do: "select", strategy: "fastest" }).label, "Fastest rate");
  assert.equal(describeAction({ do: "block_service", carrier: "usps" }).label, "Block usps");
});

test("parseTestValue checks the value for the operator", () => {
  assert.deepEqual(parseTestValue("7.5", "gt", "number"), { value: 7.5 });
  assert.deepEqual(parseTestValue("abc", "gt", "number"), { error: "Enter a number" });
  assert.deepEqual(parseTestValue("CA, MX", "in", "text"), { value: ["CA", "MX"] });
  assert.deepEqual(parseTestValue("1, 5", "between", "number"), { value: [1, 5] });
  assert.deepEqual(parseTestValue("1", "between", "number"), { error: "Enter two numbers: min, max" });
  assert.deepEqual(parseTestValue("true", "eq", "text"), { value: true });
  assert.deepEqual(parseTestValue("  ", "eq", "text"), { error: "Enter a value" });
});

test("React Flow adapter round-trips a rule without losing anything", () => {
  const graph = ruleToGraph(rule);
  const nodes = toRFNodes(graph);
  const edges = toRFEdges(graph);
  assert.equal(edges.find((e) => e.sourceHandle === "yes")?.label, "YES");
  // Canvas-only view state must not leak into the document.
  (nodes[1].data as any).traced = true;
  (nodes[1].data as any).hasError = true;
  const back = graphToRule(fromRF(nodes, edges), { id: rule.id, name: rule.name, units: rule.units });
  assert.deepEqual(back.errors, []);
  assert.deepEqual(back.rule, rule);
});

test("canConnect enforces YES / NO / input conventions", () => {
  const graph = ruleToGraph(rule);
  const nodes = toRFNodes(graph);
  nodes.push({ id: "gate_1", type: "gate", position: { x: 0, y: 900 }, data: { op: "or" } } as any);
  nodes.push({ id: "condition_1", type: "condition", position: { x: 0, y: 1000 }, data: { test: { field: "parcel.weight", op: "gt", value: 1 } } } as any);
  const edges = toRFEdges(graph);
  const c = (source: string, sourceHandle: string, target: string, targetHandle: string) => canConnect(nodes, edges, { source, sourceHandle, target, targetHandle });
  assert.equal(c("c_weight", "yes", "gate_1", "in"), false, "YES already used");
  assert.equal(c("condition_1", "out", "gate_1", "inputs"), true, "condition into gate inputs");
  assert.equal(c("condition_1", "yes", "gate_1", "inputs"), false, "only the out handle feeds a gate");
  assert.equal(c("a_dhl", "out", "gate_1", "inputs"), true, "handle check is by node, graphToRule rejects action inputs");
  assert.equal(c("condition_1", "out", "c_depth", "in"), false, "out handle cannot start a tree step");
  assert.equal(c("condition_1", "yes", "start", "in"), false, "nothing connects into Start");
  assert.equal(c("gate_1", "yes", "gate_1", "in"), false, "no self loops");
  assert.equal(c("condition_1", "yes", "gate_1", "in"), true);
  const withInput = [...edges, makeEdge("condition_1", "out", "gate_1", "inputs")];
  assert.equal(canConnect(nodes, withInput, { source: "condition_1", sourceHandle: "out", target: "gate_1", targetHandle: "inputs" }), false, "no duplicate edge");
});

test("test panel context walks the mockup path (7 kg, 40 cm -> DHL)", () => {
  const ctx = toContext(DEFAULT_TEST_INPUTS);
  assert.equal(ctx.recipient?.country_code, "US");
  assert.equal(ctx.parcel.packaging_type, undefined, "empty fields are left out");
  const res = evaluate(rule, ctx);
  assert.equal(res.action?.id, "a_dhl");
  assert.deepEqual(res.trace.map((t) => t.node), ["c_weight", "c_depth", "a_dhl"]);
  const light = evaluate(rule, toContext({ ...DEFAULT_TEST_INPUTS, weight: "2" }));
  assert.equal(light.action?.id, "a_cheap");
});
