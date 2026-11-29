export type Operator = "eq" | "neq" | "gt" | "gte" | "lt" | "lte" | "in" | "not_in" | "between";
export type GateOp = "and" | "or" | "not" | "at_least";
export type WeightUnit = "kg" | "lb" | "oz" | "g";
export type DimensionUnit = "cm" | "in" | "mm";
export type Unit = WeightUnit | DimensionUnit;
export type Scalar = string | number | boolean;
export type TestValue = Scalar | Scalar[];

/** A single comparison, e.g. `parcel.weight gt 5`. */
export interface Test {
  field: string;
  op: Operator;
  value: TestValue;
  unit?: Unit;
}

/** Bare test used as a gate input (optionally tagged and identified). */
export interface TestInput extends Test {
  type?: "test";
  id?: string;
}

export interface CustomRef {
  type: "custom";
  id?: string;
  ref: string;
}

/** Gate used as an input of another gate (no exits). */
export interface GateExpr {
  type: "gate";
  id?: string;
  op: GateOp;
  n?: number;
  inputs: GateInput[];
}

export type GateInput = TestInput | GateExpr | CustomRef;

interface Branching {
  yes: Node;
  no: Node;
}

export interface ConditionNode extends Branching {
  type: "condition";
  id: string;
  test: Test;
}

export interface GateNode extends GateExpr, Branching {
  id: string;
}

export interface CustomNode extends CustomRef, Branching {
  id: string;
}

export type ActionDo = "use_service" | "select" | "block_service";
export type Strategy = "cheapest" | "fastest";

export interface ActionNode {
  type: "action";
  id: string;
  do: ActionDo;
  carrier?: string;
  service?: string;
  strategy?: Strategy;
}

export type Node = ConditionNode | GateNode | CustomNode | ActionNode;

export interface Rule {
  $schema: "karrio.rule/v1";
  id: string;
  name: string;
  priority?: number;
  is_active?: boolean;
  units?: { weight?: WeightUnit; dimension?: DimensionUnit };
  root: Node;
}

export interface ComputedField {
  key: string;
  expr: string;
  unit?: Unit;
}

export interface CustomBlock {
  $schema: "karrio.block/v1";
  key: string;
  name: string;
  description?: string;
  computed?: ComputedField[];
  logic: GateExpr;
  /** Saved test parcels, shown in the block builder. Ignored by the engine. */
  tests?: { name: string; ctx: EvaluationContext; expect?: boolean }[];
}

export interface Parcel {
  weight?: number;
  weight_unit?: WeightUnit;
  length?: number;
  width?: number;
  depth?: number;
  height?: number;
  dimension_unit?: DimensionUnit;
  quantity?: number;
  packaging_type?: string;
  declared_value?: number;
  [key: string]: unknown;
}

export interface EvaluationContext {
  parcel: Parcel;
  recipient?: { country_code?: string; [key: string]: unknown };
  options?: Record<string, unknown>;
}

export interface TraceEntry {
  node: string;
  passed: boolean;
}

export interface EvaluationResult {
  action: ActionNode | null;
  trace: TraceEntry[];
}

export interface Issue {
  path: string;
  message: string;
}

export interface ValidationResult {
  errors: Issue[];
  warnings: Issue[];
}
