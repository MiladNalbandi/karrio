import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";
import { evaluate, graphToRule, ruleToGraph, tracedEdges, nextNodeId, edgeId, type FlowGraph, type Rule } from "../src/index.ts";

const fixturesDir = new URL("../fixtures/", import.meta.url);
const fixtures = readdirSync(fixturesDir).filter((f) => f.endsWith(".json"));
const meta = (r: Rule) => ({ id: r.id, name: r.name, priority: r.priority, is_active: r.is_active, units: r.units });
const act = (id: string) => ({ type: "action" as const, id, do: "use_service" as const, carrier: "ups" });
const t = { field: "parcel.weight", op: "gt" as const, value: 5 };

/** Gate inputs get explicit ids on the way back; drop ids that match the implicit `<gate>.<i>` form. */
function normalise(node: any, parent?: string, index?: number): any {
  if (Array.isArray(node)) return node.map((n) => normalise(n, parent, index));
  if (!node || typeof node !== "object") return node;
  const out: any = {};
  for (const [k, v] of Object.entries(node)) {
    if (k === "inputs") out.inputs = (v as any[]).map((i, n) => normalise(i, node.id ?? `${parent}.${index}`, n));
    else if (k === "yes" || k === "no") out[k] = normalise(v);
    else out[k] = v;
  }
  if (parent !== undefined && out.id === `${parent}.${index}`) delete out.id;
  if (parent !== undefined && out.type === "test") delete out.type;
  return out;
}

for (const file of fixtures) {
  const data = JSON.parse(readFileSync(new URL(file, fixturesDir), "utf8"));
  test(`round-trip rule -> graph -> rule: ${file}`, () => {
    const graph = ruleToGraph(data.rule);
    const back = graphToRule(graph, meta(data.rule));
    assert.deepEqual(back.errors, []);
    assert.deepEqual(back.warnings, []);
    assert.deepEqual(normalise(back.rule!.root), normalise(data.rule.root));
    for (const c of data.cases) {
      const a = evaluate(data.rule, c.ctx, { blocks: data.blocks });
      const b = evaluate(back.rule!, c.ctx, { blocks: data.blocks });
      assert.deepEqual(b, a, c.name);
    }
  });
}

test("layout gives every node a unique position", () => {
  for (const file of fixtures) {
    const { rule } = JSON.parse(readFileSync(new URL(file, fixturesDir), "utf8"));
    const g = ruleToGraph(rule);
    const keys = g.nodes.map((n) => `${n.position.x},${n.position.y}`);
    assert.equal(new Set(keys).size, keys.length, file);
    assert.equal(g.nodes[0].kind, "start");
  }
});

test("missing exits, missing start link and unconnected blocks", () => {
  const g: FlowGraph = {
    nodes: [
      { id: "start", kind: "start", position: { x: 0, y: 0 }, data: {} },
      { id: "c", kind: "condition", position: { x: 1, y: 0 }, data: { test: t } },
      { id: "a", kind: "action", position: { x: 2, y: 0 }, data: { do: "select", strategy: "cheapest" } },
      { id: "lonely", kind: "action", position: { x: 2, y: 1 }, data: { do: "select" } },
    ],
    edges: [
      { id: "1", source: "start", sourceHandle: "out", target: "c", targetHandle: "in" },
      { id: "2", source: "c", sourceHandle: "yes", target: "a", targetHandle: "in" },
    ],
  };
  const r = graphToRule(g, { id: "r", name: "R" });
  assert.equal(r.rule, null);
  assert.deepEqual(r.errors, [{ node: "c", message: 'Missing "NO" exit' }]);
  assert.deepEqual(r.warnings, [{ node: "lonely", message: "Block is not connected and will be ignored" }]);

  const noStart = graphToRule({ nodes: g.nodes.slice(1), edges: [] }, { id: "r", name: "R" });
  assert.deepEqual(noStart.errors, [{ message: "The graph has no Start block" }]);
  const unlinked = graphToRule({ nodes: g.nodes.slice(0, 1), edges: [] }, { id: "r", name: "R" });
  assert.deepEqual(unlinked.errors, [{ node: "start", message: "Connect Start to the first block" }]);
});

test("loops, shared children and double exits are errors", () => {
  const nodes: FlowGraph["nodes"] = [
    { id: "start", kind: "start", position: { x: 0, y: 0 }, data: {} },
    { id: "c", kind: "condition", position: { x: 1, y: 0 }, data: { test: t } },
    { id: "a", kind: "action", position: { x: 2, y: 0 }, data: { do: "select" } },
    { id: "b", kind: "action", position: { x: 2, y: 1 }, data: { do: "select" } },
  ];
  const e = (s: string, h: "out" | "yes" | "no", to: string) => ({ id: edgeId(s, h, to), source: s, sourceHandle: h, target: to, targetHandle: "in" as const });
  const loop = graphToRule({ nodes, edges: [e("start", "out", "c"), e("c", "yes", "c"), e("c", "no", "a")] }, { id: "r", name: "R" });
  assert.deepEqual(loop.errors, [{ node: "c", message: "Connections form a loop" }]);
  const shared = graphToRule({ nodes, edges: [e("start", "out", "c"), e("c", "yes", "a"), e("c", "no", "a")] }, { id: "r", name: "R" });
  assert.deepEqual(shared.errors, [{ node: "a", message: "Block is connected to more than one parent" }]);
  const dbl = graphToRule({ nodes, edges: [e("start", "out", "c"), e("c", "yes", "a"), e("c", "yes", "b"), e("c", "no", "a")] }, { id: "r", name: "R" });
  assert.ok(dbl.errors.some((x) => x.message.includes("more than one connection")));
});

test("gate inputs are ordered by position; actions cannot be inputs; empty gates fail", () => {
  const nodes: FlowGraph["nodes"] = [
    { id: "start", kind: "start", position: { x: 0, y: 0 }, data: {} },
    { id: "low", kind: "condition", position: { x: 1, y: 200 }, data: { test: { field: "recipient.country_code", op: "eq", value: "MX" } } },
    { id: "high", kind: "condition", position: { x: 1, y: 0 }, data: { test: { field: "recipient.country_code", op: "eq", value: "CA" } } },
    { id: "g", kind: "gate", position: { x: 2, y: 0 }, data: { op: "or" } },
    { id: "a", kind: "action", position: { x: 3, y: 0 }, data: { do: "use_service", carrier: "dhl_express" } },
    { id: "b", kind: "action", position: { x: 3, y: 1 }, data: { do: "select", strategy: "cheapest" } },
  ];
  const e = (s: string, h: "out" | "yes" | "no", to: string, th: "in" | "inputs" = "in") => ({ id: edgeId(s, h, to), source: s, sourceHandle: h, target: to, targetHandle: th });
  const edges = [e("start", "out", "g"), e("low", "out", "g", "inputs"), e("high", "out", "g", "inputs"), e("g", "yes", "a"), e("g", "no", "b")];
  const r = graphToRule({ nodes, edges }, { id: "r", name: "R" });
  assert.deepEqual(r.errors, []);
  const root = r.rule!.root as any;
  assert.deepEqual(root.inputs.map((i: any) => i.id), ["high", "low"]);
  const res = evaluate(r.rule!, { parcel: {}, recipient: { country_code: "MX" } });
  assert.equal(res.action?.id, "a");
  const hl = tracedEdges({ nodes, edges }, res.trace);
  assert.deepEqual([...hl].sort(), [edgeId("g", "yes", "a"), edgeId("high", "out", "g"), edgeId("low", "out", "g"), edgeId("start", "out", "g")].sort());

  const bad = graphToRule({ nodes, edges: [...edges.slice(0, 1), e("b", "out", "g", "inputs"), ...edges.slice(3, 4)] }, { id: "r", name: "R" });
  assert.ok(bad.errors.some((x) => x.message === "A action block cannot be a gate input"));
  const empty = graphToRule({ nodes, edges: [edges[0], edges[3], edges[4]] }, { id: "r", name: "R" });
  assert.deepEqual(empty.errors, [{ node: "g", message: "Gate has no inputs" }]);
});

test("nextNodeId skips taken ids", () => {
  assert.equal(nextNodeId("gate", ["gate_1", "gate_2"]), "gate_3");
  assert.equal(nextNodeId("action", []), "action_1");
  void act;
});
