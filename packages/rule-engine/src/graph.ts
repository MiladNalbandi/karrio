/**
 * Conversion between a `karrio.rule/v1` document (a tree) and a flat node/edge
 * graph that a canvas editor (React Flow) can render and edit.
 *
 * Graph conventions:
 * - A single `start` node points (handle `out`) to the rule root (handle `in`).
 * - Branching nodes (`condition`, `gate`, `custom`) leave by handles `yes` / `no`.
 * - A node used as a gate input connects its `out` handle to the gate's `inputs`
 *   handle. Inputs are ordered top-to-bottom (then left-to-right) by position.
 * - `action` nodes are leaves and cannot be gate inputs.
 */
import type {
  ActionDo,
  ActionNode,
  DimensionUnit,
  GateInput,
  GateOp,
  Node,
  Rule,
  Strategy,
  Test,
  WeightUnit,
} from "./types.ts";

export const START_NODE_ID = "start";

export type FlowKind = "start" | "condition" | "gate" | "custom" | "action";
export type SourceHandle = "out" | "yes" | "no";
export type TargetHandle = "in" | "inputs";

export type ConditionData = { test: Test };
export type GateData = { op: GateOp; n?: number };
export type CustomData = { ref: string };
export type ActionData = { do: ActionDo; carrier?: string; service?: string; strategy?: Strategy };

export type FlowNode =
  | { id: string; kind: "start"; position: Position; data: Record<string, never> }
  | { id: string; kind: "condition"; position: Position; data: ConditionData }
  | { id: string; kind: "gate"; position: Position; data: GateData }
  | { id: string; kind: "custom"; position: Position; data: CustomData }
  | { id: string; kind: "action"; position: Position; data: ActionData };

export interface Position { x: number; y: number }

export interface FlowEdge {
  id: string;
  source: string;
  target: string;
  sourceHandle: SourceHandle;
  targetHandle: TargetHandle;
}

export interface FlowGraph { nodes: FlowNode[]; edges: FlowEdge[] }

export interface GraphIssue { node?: string; message: string }

export interface RuleMeta {
  id: string;
  name: string;
  priority?: number;
  is_active?: boolean;
  units?: { weight?: WeightUnit; dimension?: DimensionUnit };
}

export const COLUMN_WIDTH = 300;
export const ROW_HEIGHT = 130;

export function edgeId(source: string, handle: SourceHandle, target: string): string {
  return `${source}:${handle}->${target}`;
}

// ---------------------------------------------------------------------------
// rule -> graph
// ---------------------------------------------------------------------------

/** Turn a rule document into a laid-out graph (left to right). */
export function ruleToGraph(rule: Rule): FlowGraph {
  const nodes: FlowNode[] = [];
  const edges: FlowEdge[] = [];
  let nextRow = 0;

  const pos = (col: number, row: number): Position => ({ x: col * COLUMN_WIDTH, y: row * ROW_HEIGHT });
  const connect = (source: string, handle: SourceHandle, target: string, targetHandle: TargetHandle = "in") =>
    edges.push({ id: edgeId(source, handle, target), source, target, sourceHandle: handle, targetHandle });

  /** Columns needed to the left of a gate to draw its inputs. */
  const inputDepth = (inputs: GateInput[]): number =>
    Math.max(0, ...inputs.map((i) => (i.type === "gate" ? 1 + inputDepth(i.inputs) : 1)));

  /** Lay out gate inputs ending at column `lastCol`; returns the row of the first one. */
  const placeInputs = (gateId: string, inputs: GateInput[], lastCol: number): number => {
    const firstRow = nextRow;
    inputs.forEach((input, index) => {
      const id = input.id ?? `${gateId}.${index}`;
      if (input.type === "gate") {
        const row = placeInputs(id, input.inputs, lastCol - 1);
        nodes.push({ id, kind: "gate", position: pos(lastCol, row), data: gateData(input.op, input.n) });
      } else if (input.type === "custom") {
        nodes.push({ id, kind: "custom", position: pos(lastCol, nextRow++), data: { ref: input.ref } });
      } else {
        const { field, op, value, unit } = input;
        nodes.push({ id, kind: "condition", position: pos(lastCol, nextRow++), data: { test: testOf(field, op, value, unit) } });
      }
      connect(id, "out", gateId, "inputs");
    });
    return firstRow;
  };

  /** Lay out a tree node at column `col`; returns its row. */
  const place = (node: Node, col: number, parent: { id: string; handle: SourceHandle }): number => {
    let row: number;
    let ownCol = col;
    if (node.type === "gate") ownCol = col + inputDepth(node.inputs);
    if (node.type === "action") {
      row = nextRow++;
      nodes.push({ id: node.id, kind: "action", position: pos(ownCol, row), data: actionData(node) });
    } else {
      const startRow = nextRow;
      if (node.type === "gate") placeInputs(node.id, node.inputs, ownCol - 1);
      const afterInputs = nextRow;
      nextRow = startRow;
      const yesRow = place(node.yes, ownCol + 1, { id: node.id, handle: "yes" });
      place(node.no, ownCol + 1, { id: node.id, handle: "no" });
      nextRow = Math.max(nextRow, afterInputs);
      row = node.type === "gate" ? startRow : yesRow;
      if (node.type === "condition") nodes.push({ id: node.id, kind: "condition", position: pos(ownCol, row), data: { test: { ...node.test } } });
      else if (node.type === "custom") nodes.push({ id: node.id, kind: "custom", position: pos(ownCol, row), data: { ref: node.ref } });
      else nodes.push({ id: node.id, kind: "gate", position: pos(ownCol, row), data: gateData(node.op, node.n) });
    }
    connect(parent.id, parent.handle, node.id);
    return row;
  };

  const rootRow = place(rule.root, 1, { id: START_NODE_ID, handle: "out" });
  nodes.unshift({ id: START_NODE_ID, kind: "start", position: pos(0, rootRow), data: {} });
  return { nodes, edges };
}

// ---------------------------------------------------------------------------
// graph -> rule
// ---------------------------------------------------------------------------

export interface GraphToRuleResult { rule: Rule | null; errors: GraphIssue[]; warnings: GraphIssue[] }

/** Turn an edited graph back into a rule document. Structural problems are returned as errors. */
export function graphToRule(graph: FlowGraph, meta: RuleMeta): GraphToRuleResult {
  const errors: GraphIssue[] = [];
  const warnings: GraphIssue[] = [];
  const byId = new Map(graph.nodes.map((n) => [n.id, n]));
  const out = new Map<string, Partial<Record<SourceHandle, string[]>>>();
  const inputsOf = new Map<string, string[]>();
  const parents = new Map<string, number>();

  for (const e of graph.edges) {
    if (!byId.has(e.source) || !byId.has(e.target)) continue;
    const handles = out.get(e.source) ?? {};
    (handles[e.sourceHandle] ??= []).push(e.target);
    out.set(e.source, handles);
    if (e.targetHandle === "inputs") {
      const list = inputsOf.get(e.target) ?? [];
      list.push(e.source);
      inputsOf.set(e.target, list);
    }
    parents.set(e.target, (parents.get(e.target) ?? 0) + (e.targetHandle === "inputs" ? 0 : 1));
  }

  const visited = new Set<string>();
  const onPath = new Set<string>();
  const single = (id: string, handle: SourceHandle): string | undefined => {
    const targets = out.get(id)?.[handle] ?? [];
    if (targets.length > 1) errors.push({ node: id, message: `"${handle.toUpperCase()}" exit has more than one connection` });
    return targets[0];
  };
  const enter = (id: string): boolean => {
    if (onPath.has(id)) {
      errors.push({ node: id, message: "Connections form a loop" });
      return false;
    }
    if (visited.has(id)) {
      errors.push({ node: id, message: "Block is connected to more than one parent" });
      return false;
    }
    visited.add(id);
    onPath.add(id);
    return true;
  };

  const orderedInputs = (gateId: string): string[] =>
    [...(inputsOf.get(gateId) ?? [])].sort((a, b) => {
      const pa = byId.get(a)!.position;
      const pb = byId.get(b)!.position;
      return pa.y - pb.y || pa.x - pb.x;
    });

  const buildInput = (id: string): GateInput | null => {
    if (!enter(id)) return null;
    const node = byId.get(id)!;
    try {
      if (out.get(id)?.yes?.length || out.get(id)?.no?.length) {
        errors.push({ node: id, message: "A gate input cannot also have YES / NO exits" });
      }
      switch (node.kind) {
        case "condition":
          return { type: "test", id, ...node.data.test };
        case "custom":
          return { type: "custom", id, ref: node.data.ref };
        case "gate": {
          const inputs = buildGateInputs(id);
          return inputs && { type: "gate", id, ...gateData(node.data.op, node.data.n), inputs };
        }
        default:
          errors.push({ node: id, message: `A ${node.kind} block cannot be a gate input` });
          return null;
      }
    } finally {
      onPath.delete(id);
    }
  };

  const buildGateInputs = (gateId: string): GateInput[] | null => {
    const ids = orderedInputs(gateId);
    if (ids.length === 0) errors.push({ node: gateId, message: "Gate has no inputs" });
    const inputs = ids.map(buildInput);
    return inputs.every((i): i is GateInput => i !== null) ? inputs : null;
  };

  const build = (id: string): Node | null => {
    if (!enter(id)) return null;
    const node = byId.get(id)!;
    try {
      if (node.kind === "action") return { type: "action", id, ...actionData(node.data) };
      if (node.kind === "start") {
        errors.push({ node: id, message: "Start cannot be connected as a step" });
        return null;
      }
      const yesId = single(id, "yes");
      const noId = single(id, "no");
      if (!yesId) errors.push({ node: id, message: 'Missing "YES" exit' });
      if (!noId) errors.push({ node: id, message: 'Missing "NO" exit' });
      const yes = yesId ? build(yesId) : null;
      const no = noId ? build(noId) : null;
      let inputs: GateInput[] | null = [];
      if (node.kind === "gate") inputs = buildGateInputs(id);
      if (!yes || !no || !inputs) return null;
      if (node.kind === "condition") return { type: "condition", id, test: { ...node.data.test }, yes, no };
      if (node.kind === "custom") return { type: "custom", id, ref: node.data.ref, yes, no };
      return { type: "gate", id, ...gateData(node.data.op, node.data.n), inputs, yes, no };
    } finally {
      onPath.delete(id);
    }
  };

  const start = graph.nodes.find((n) => n.kind === "start");
  let root: Node | null = null;
  if (!start) errors.push({ message: "The graph has no Start block" });
  else {
    const rootId = single(start.id, "out");
    if (!rootId) errors.push({ node: start.id, message: "Connect Start to the first block" });
    else {
      visited.add(start.id);
      root = build(rootId);
    }
  }

  for (const n of graph.nodes) {
    if (!visited.has(n.id)) warnings.push({ node: n.id, message: "Block is not connected and will be ignored" });
  }

  if (errors.length > 0 || !root) return { rule: null, errors, warnings };
  const rule: Rule = { $schema: "karrio.rule/v1", id: meta.id, name: meta.name, root };
  if (meta.priority !== undefined) rule.priority = meta.priority;
  if (meta.is_active !== undefined) rule.is_active = meta.is_active;
  if (meta.units) rule.units = { ...meta.units };
  return { rule, errors, warnings };
}

// ---------------------------------------------------------------------------
// helpers
// ---------------------------------------------------------------------------

function gateData(op: GateOp, n?: number): GateData {
  return op === "at_least" && n !== undefined ? { op, n } : { op };
}

function testOf(field: string, op: Test["op"], value: Test["value"], unit?: Test["unit"]): Test {
  return unit === undefined ? { field, op, value } : { field, op, value, unit };
}

function actionData(a: Pick<ActionNode, "do" | "carrier" | "service" | "strategy">): ActionData {
  const data: ActionData = { do: a.do };
  if (a.carrier !== undefined) data.carrier = a.carrier;
  if (a.service !== undefined) data.service = a.service;
  if (a.strategy !== undefined) data.strategy = a.strategy;
  return data;
}

/** A fresh id for a new block of the given kind that does not clash with `taken`. */
export function nextNodeId(kind: Exclude<FlowKind, "start">, taken: Iterable<string>): string {
  const used = new Set(taken);
  for (let i = 1; ; i++) {
    const id = `${kind}_${i}`;
    if (!used.has(id)) return id;
  }
}

/** Ids of the walked path's edges, for highlighting a test trace on the canvas. */
export function tracedEdges(graph: FlowGraph, trace: { node: string; passed: boolean }[]): Set<string> {
  const passed = new Map(trace.map((t) => [t.node, t.passed]));
  const ids = new Set<string>();
  for (const e of graph.edges) {
    if (!passed.has(e.target)) continue;
    if (e.sourceHandle === "out" && (e.source === START_NODE_ID || passed.has(e.source))) ids.add(e.id);
    else if (e.sourceHandle === "yes" && passed.get(e.source) === true) ids.add(e.id);
    else if (e.sourceHandle === "no" && passed.get(e.source) === false) ids.add(e.id);
  }
  return ids;
}
