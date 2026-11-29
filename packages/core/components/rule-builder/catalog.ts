import type { ActionData, ConditionData, CustomData, GateData, GateOp, Operator, Test, Unit } from "@karrio/rule-engine";

export type FieldKind = "number" | "text";

export interface FieldDef {
  label: string;
  field: string;
  kind: FieldKind;
  units?: Unit[];
  defaultTest: Test;
}

const WEIGHT: Unit[] = ["kg", "lb", "oz", "g"];
const DIMENSION: Unit[] = ["cm", "in", "mm"];

export const CONDITION_FIELDS: FieldDef[] = [
  { label: "Weight", field: "parcel.weight", kind: "number", units: WEIGHT, defaultTest: { field: "parcel.weight", op: "gt", value: 5, unit: "kg" } },
  { label: "Length", field: "parcel.length", kind: "number", units: DIMENSION, defaultTest: { field: "parcel.length", op: "gt", value: 30, unit: "cm" } },
  { label: "Width", field: "parcel.width", kind: "number", units: DIMENSION, defaultTest: { field: "parcel.width", op: "gt", value: 30, unit: "cm" } },
  { label: "Depth", field: "parcel.depth", kind: "number", units: DIMENSION, defaultTest: { field: "parcel.depth", op: "gt", value: 30, unit: "cm" } },
  { label: "Quantity", field: "parcel.quantity", kind: "number", defaultTest: { field: "parcel.quantity", op: "gt", value: 1 } },
  { label: "Box type", field: "parcel.packaging_type", kind: "text", defaultTest: { field: "parcel.packaging_type", op: "eq", value: "pallet" } },
  { label: "Country", field: "recipient.country_code", kind: "text", defaultTest: { field: "recipient.country_code", op: "eq", value: "US" } },
  { label: "Declared value", field: "parcel.declared_value", kind: "number", defaultTest: { field: "parcel.declared_value", op: "gt", value: 100 } },
];

export const OPERATORS: { op: Operator; label: string }[] = [
  { op: "eq", label: "=" },
  { op: "neq", label: "≠" },
  { op: "gt", label: ">" },
  { op: "gte", label: "≥" },
  { op: "lt", label: "<" },
  { op: "lte", label: "≤" },
  { op: "in", label: "is one of" },
  { op: "not_in", label: "is not one of" },
  { op: "between", label: "between" },
];

export const GATES: { op: GateOp; label: string; help: string }[] = [
  { op: "and", label: "AND", help: "YES when all inputs are YES" },
  { op: "or", label: "OR", help: "YES when at least one input is YES" },
  { op: "not", label: "NOT", help: "YES when the input is NO" },
  { op: "at_least", label: "≥ N", help: "YES when at least N inputs are YES" },
];

export interface ActionDef { label: string; data: ActionData }

export const ACTIONS: ActionDef[] = [
  { label: "Use carrier", data: { do: "use_service", carrier: "" } },
  { label: "Cheapest rate", data: { do: "select", strategy: "cheapest" } },
  { label: "Fastest rate", data: { do: "select", strategy: "fastest" } },
  { label: "Block service", data: { do: "block_service", carrier: "" } },
];

/** What a palette item drops on the canvas. */
export type BlockTemplate =
  | { kind: "condition"; data: ConditionData }
  | { kind: "gate"; data: GateData }
  | { kind: "custom"; data: CustomData }
  | { kind: "action"; data: ActionData };

export const DRAG_MIME = "application/x-karrio-rule-block";

export function fieldDef(field: string): FieldDef | undefined {
  return CONDITION_FIELDS.find((f) => f.field === field);
}

export function fieldLabel(field: string): string {
  return fieldDef(field)?.label ?? field.replace(/^(parcel|recipient|options)\./, "");
}

export function operatorLabel(op: Operator): string {
  return OPERATORS.find((o) => o.op === op)?.label ?? op;
}

function valueText(value: Test["value"]): string {
  if (!Array.isArray(value)) return String(value);
  const isRange = value.length === 2 && value.every((v) => typeof v === "number");
  return value.join(isRange ? " – " : ", ");
}

/** Human sentence for a test, e.g. `Weight > 5 kg`. */
export function describeTest(test: Test): string {
  return [fieldLabel(test.field), operatorLabel(test.op), valueText(test.value), test.unit].filter(Boolean).join(" ");
}

export function describeGate(data: GateData): string {
  if (data.op === "at_least") return `At least ${data.n ?? "?"}`;
  return GATES.find((g) => g.op === data.op)?.label ?? data.op;
}

/** Short subtitle shown under the gate label on the canvas (mockup screen 4). */
export function gateSubtitle(data: GateData): string {
  switch (data.op) {
    case "and": return "all inputs YES";
    case "or": return "any input is YES";
    case "not": return "flips the answer";
    default: return `${data.n ?? "N"} or more inputs YES`;
  }
}

/** Tile colours per gate type, shared by the palette and the canvas node. */
export const GATE_TONE: Record<GateOp, string> = {
  and: "bg-emerald-900 border-emerald-900 text-white",
  or: "bg-indigo-950 border-indigo-950 text-white",
  not: "bg-red-900 border-red-900 text-white",
  at_least: "bg-slate-700 border-slate-700 text-white",
};

export function describeAction(data: ActionData): { title: string; label: string } {
  if (data.do === "select") return { title: "Strategy", label: data.strategy === "fastest" ? "Fastest rate" : "Cheapest rate" };
  const target = [data.carrier || "Choose a carrier", data.service].filter(Boolean).join(" · ");
  return data.do === "block_service" ? { title: "Block", label: `Block ${target}` } : { title: "Use carrier", label: target };
}

/** Parse the settings-panel value text into a test value for `op`. Returns an error message on bad input. */
export function parseTestValue(text: string, op: Operator, kind: FieldKind): { value?: Test["value"]; error?: string } {
  const scalar = (raw: string): string | number | boolean | undefined => {
    const s = raw.trim();
    if (s === "") return undefined;
    if (kind === "number") {
      const n = Number(s);
      return Number.isFinite(n) ? n : undefined;
    }
    if (s === "true" || s === "false") return s === "true";
    return s;
  };
  if (op === "in" || op === "not_in" || op === "between") {
    const parts = text.split(",").map(scalar);
    if (parts.some((p) => p === undefined) || parts.length === 0) return { error: kind === "number" ? "Enter numbers separated by commas" : "Enter values separated by commas" };
    if (op === "between" && (parts.length !== 2 || parts.some((p) => typeof p !== "number"))) return { error: "Enter two numbers: min, max" };
    return { value: parts as (string | number | boolean)[] };
  }
  const v = scalar(text);
  if (v === undefined) return { error: kind === "number" ? "Enter a number" : "Enter a value" };
  return { value: v };
}

export function formatTestValue(value: Test["value"]): string {
  return Array.isArray(value) ? value.join(", ") : String(value);
}
