"use client";
import { Handle, Position, type NodeProps } from "@xyflow/react";
import { GATE_TONE, describeAction, describeGate, describeTest, fieldLabel, gateSubtitle } from "./catalog";
import type { ActionRFNode, ConditionRFNode, CustomRFNode, GateRFNode, StartRFNode, ViewState } from "./types";
import { cn } from "@karrio/ui/lib/utils";
import React from "react";

const handleClass = "!h-3 !w-3 !border-2 !border-white";

function Shell({
  view,
  selected,
  accent,
  kicker,
  children,
  testId,
}: {
  view: ViewState;
  selected?: boolean;
  accent: string;
  kicker: string;
  children: React.ReactNode;
  testId: string;
}) {
  return (
    <div
      data-testid={testId}
      data-traced={view.traced === undefined ? undefined : String(view.traced)}
      className={cn(
        "min-w-[190px] max-w-[240px] rounded-lg border bg-white px-3 py-2 shadow-sm transition-shadow",
        selected && "ring-2 ring-indigo-500",
        view.traced !== undefined && "ring-2 ring-emerald-500 shadow-md",
        view.hasError && "border-red-500",
      )}
      style={{ borderLeft: `4px solid ${accent}` }}
    >
      <div className="text-[10px] font-semibold uppercase tracking-wide text-gray-500">{kicker}</div>
      <div className="text-sm font-medium text-gray-900">{children}</div>
    </div>
  );
}

function BranchHandles() {
  return (
    <>
      <Handle type="source" id="yes" position={Position.Right} style={{ top: "35%" }} className={cn(handleClass, "!bg-emerald-500")} />
      <Handle type="source" id="no" position={Position.Right} style={{ top: "75%" }} className={cn(handleClass, "!bg-rose-500")} />
      <Handle type="source" id="out" position={Position.Bottom} className={cn(handleClass, "!bg-gray-400")} title="Use as a gate input" />
    </>
  );
}

export function StartNode({ data }: NodeProps<StartRFNode>) {
  return (
    <div
      data-testid="rb-node-start"
      className={cn("rounded-full bg-indigo-600 px-4 py-2 text-sm font-semibold text-white shadow", data.traced !== undefined && "ring-2 ring-emerald-500")}
    >
      Start
      <Handle type="source" id="out" position={Position.Right} className={cn(handleClass, "!bg-indigo-600")} />
    </div>
  );
}

export function ConditionNode({ data, selected, id }: NodeProps<ConditionRFNode>) {
  return (
    <Shell testId={`rb-node-${id}`} view={data} selected={selected} accent="#6366F1" kicker={`Condition · ${fieldLabel(data.test.field)}`}>
      <Handle type="target" id="in" position={Position.Left} className={cn(handleClass, "!bg-indigo-500")} />
      {describeTest(data.test)} ?
      <BranchHandles />
    </Shell>
  );
}

export function GateNode({ data, selected, id }: NodeProps<GateRFNode>) {
  return (
    <div
      data-testid={`rb-node-${id}`}
      data-traced={data.traced === undefined ? undefined : String(data.traced)}
      title="Logic gate"
      className={cn(
        "min-w-[150px] rounded-xl border px-5 py-3 text-center shadow-md transition-shadow",
        GATE_TONE[data.op],
        selected && "ring-2 ring-indigo-400 ring-offset-2",
        data.traced !== undefined && "ring-2 ring-emerald-400 ring-offset-2",
        data.hasError && "ring-2 ring-red-500 ring-offset-2",
      )}
    >
      <Handle type="target" id="in" position={Position.Top} className={cn(handleClass, "!bg-indigo-500")} />
      <Handle type="target" id="inputs" position={Position.Left} className={cn(handleClass, "!h-6 !rounded-sm !bg-amber-500")} title="Inputs" />
      <div className="text-lg font-bold leading-tight">{describeGate(data)}</div>
      <div className="text-[11px] opacity-80">{gateSubtitle(data)}</div>
      <BranchHandles />
    </div>
  );
}

export function CustomNode({ data, selected, id }: NodeProps<CustomRFNode>) {
  return (
    <Shell testId={`rb-node-${id}`} view={data} selected={selected} accent="#0EA5E9" kicker={`Custom · ${data.ref || "choose a block"}`}>
      <Handle type="target" id="in" position={Position.Left} className={cn(handleClass, "!bg-indigo-500")} />
      {data.title ?? data.ref} ?
      <BranchHandles />
    </Shell>
  );
}

export function ActionNode({ data, selected, id }: NodeProps<ActionRFNode>) {
  const { title, label } = describeAction(data);
  return (
    <Shell testId={`rb-node-${id}`} view={data} selected={selected} accent="#10B981" kicker={`Action · ${title}`}>
      <Handle type="target" id="in" position={Position.Left} className={cn(handleClass, "!bg-indigo-500")} />
      {label}
    </Shell>
  );
}

export const NODE_TYPES = {
  start: StartNode,
  condition: ConditionNode,
  gate: GateNode,
  custom: CustomNode,
  action: ActionNode,
};
