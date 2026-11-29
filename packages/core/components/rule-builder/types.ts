import type { Node as RFNode, Edge as RFEdge } from "@xyflow/react";
import type { ActionData, ConditionData, CustomData, GateData } from "@karrio/rule-engine";

/** Extra view state the canvas adds to each block. */
export type ViewState = {
  /** `true` passed, `false` failed, `undefined` not walked by the last test. */
  traced?: boolean;
  hasError?: boolean;
  /** Custom block display name, when known. */
  title?: string;
};

export type StartRFNode = RFNode<ViewState, "start">;
export type ConditionRFNode = RFNode<ConditionData & ViewState, "condition">;
export type GateRFNode = RFNode<GateData & ViewState, "gate">;
export type CustomRFNode = RFNode<CustomData & ViewState, "custom">;
export type ActionRFNode = RFNode<ActionData & ViewState, "action">;
export type RuleRFNode = StartRFNode | ConditionRFNode | GateRFNode | CustomRFNode | ActionRFNode;
export type RuleRFEdge = RFEdge<{ traced?: boolean }>;
