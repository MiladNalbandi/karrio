import { edgeId, type FlowEdge, type FlowGraph, type FlowNode, type SourceHandle, type TargetHandle } from "@karrio/rule-engine";
import type { RuleRFEdge, RuleRFNode } from "./types";

const EDGE_STYLE: Record<SourceHandle, { label?: string; color: string }> = {
  yes: { label: "YES", color: "#10B981" },
  no: { label: "NO", color: "#F43F5E" },
  out: { color: "#9CA3AF" },
};

/** Strip canvas-only view state from node data. */
function cleanData<T extends Record<string, unknown>>(data: T): Record<string, unknown> {
  const { traced: _t, hasError: _e, title: _n, ...rest } = data as Record<string, unknown>;
  return rest;
}

export function toRFNodes(graph: FlowGraph): RuleRFNode[] {
  return graph.nodes.map(
    (n) =>
      ({
        id: n.id,
        type: n.kind,
        position: { ...n.position },
        data: structuredClone(n.data),
        deletable: n.kind !== "start",
      }) as RuleRFNode,
  );
}

export function makeEdge(source: string, sourceHandle: SourceHandle, target: string, targetHandle: TargetHandle): RuleRFEdge {
  const style = EDGE_STYLE[sourceHandle];
  return {
    id: edgeId(source, sourceHandle, target),
    source,
    target,
    sourceHandle,
    targetHandle,
    label: style.label,
    labelStyle: { fill: style.color, fontWeight: 700, fontSize: 11 },
    style: { stroke: style.color, strokeWidth: 2 },
    data: {},
  };
}

export function toRFEdges(graph: FlowGraph): RuleRFEdge[] {
  return graph.edges.map((e) => makeEdge(e.source, e.sourceHandle, e.target, e.targetHandle));
}

export function fromRF(nodes: RuleRFNode[], edges: RuleRFEdge[]): FlowGraph {
  return {
    nodes: nodes.map((n) => ({ id: n.id, kind: n.type, position: { ...n.position }, data: cleanData(n.data) }) as FlowNode),
    edges: edges.map(
      (e): FlowEdge => ({
        id: e.id,
        source: e.source,
        target: e.target,
        sourceHandle: (e.sourceHandle ?? "out") as SourceHandle,
        targetHandle: (e.targetHandle ?? "in") as TargetHandle,
      }),
    ),
  };
}

/** Whether a new connection is allowed by the graph conventions. */
export function canConnect(
  nodes: RuleRFNode[],
  edges: RuleRFEdge[],
  c: { source: string | null; target: string | null; sourceHandle?: string | null; targetHandle?: string | null },
): boolean {
  if (!c.source || !c.target || c.source === c.target) return false;
  const source = nodes.find((n) => n.id === c.source);
  const target = nodes.find((n) => n.id === c.target);
  if (!source || !target || target.type === "start") return false;
  const sh = c.sourceHandle ?? "out";
  const th = c.targetHandle ?? "in";
  if (th === "inputs") {
    if (target.type !== "gate" || source.type === "start" || sh !== "out") return false;
  } else if (sh === "out" && source.type !== "start") {
    return false;
  }
  // One connection per exit (YES / NO / out); a gate may still have many inputs.
  if (edges.some((e) => e.source === c.source && (e.sourceHandle ?? "out") === sh)) return false;
  return !edges.some((e) => e.source === c.source && e.target === c.target && e.targetHandle === th);
}
