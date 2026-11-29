"use client";
import type { GateExpr, GateInput, Operator, TestInput, Unit } from "@karrio/rule-engine";
import { OPERATORS, formatTestValue, parseTestValue, type FieldKind } from "./catalog";
import { Button } from "@karrio/ui/components/ui/button";
import { Input } from "@karrio/ui/components/ui/input";
import { Plus, X } from "lucide-react";
import React from "react";

const selectClass = "h-8 rounded-md border border-input bg-background py-0 pl-2 pr-7 text-sm";
const UNITS: Unit[] = ["kg", "lb", "oz", "g", "cm", "in", "mm"];

/** A field a block row can test: parcel fields, options and the block's own computed fields. */
export interface RowField { field: string; label: string; kind: FieldKind | "boolean" }

const GROUP_LABEL: Record<GateExpr["op"], string> = { and: "ALL", or: "ANY", not: "NOT", at_least: "AT LEAST" };
const GROUP_HELP: Record<GateExpr["op"], string> = {
  and: "of these are true",
  or: "of these are true",
  not: "flips the one input below",
  at_least: "of these are true",
};

function TestRow({ value, fields, onChange, onRemove, testId }: { value: TestInput; fields: RowField[]; onChange: (t: TestInput) => void; onRemove: () => void; testId: string }) {
  const def = fields.find((f) => f.field === value.field);
  const kind: FieldKind = def?.kind === "number" ? "number" : "text";
  const [text, setText] = React.useState(formatTestValue(value.value));
  const [error, setError] = React.useState<string>();
  React.useEffect(() => setText(formatTestValue(value.value)), [value.value]);

  const commit = (raw: string, op: Operator = value.op) => {
    const parsed = parseTestValue(raw, op, kind);
    setError(parsed.error);
    if (parsed.value !== undefined) onChange({ ...value, op, value: parsed.value });
    return parsed;
  };

  return (
    <div className="space-y-1" data-testid={testId}>
      <div className="flex items-center gap-1.5 rounded-md border bg-white px-2 py-1.5">
        <select aria-label="Row field" className={`${selectClass} min-w-0 flex-1`} value={value.field}
          onChange={(e) => {
            const next = fields.find((f) => f.field === e.target.value);
            const v = next?.kind === "boolean" ? true : next?.kind === "number" ? 0 : "";
            onChange({ field: e.target.value, op: next?.kind === "number" ? "gt" : "eq", value: v });
          }}>
          {!def && <option value={value.field}>{value.field}</option>}
          {fields.map((f) => <option key={f.field} value={f.field}>{f.label}</option>)}
        </select>
        <select aria-label="Row operator" className={`${selectClass} w-24`} value={value.op}
          onChange={(e) => { const op = e.target.value as Operator; if (commit(text, op).value === undefined) onChange({ ...value, op }); }}>
          {OPERATORS.map((o) => <option key={o.op} value={o.op}>{o.label}</option>)}
        </select>
        <Input aria-label="Row value" className="h-8 w-24" value={text} onChange={(e) => { setText(e.target.value); commit(e.target.value); }} />
        {kind === "number" && (
          <select aria-label="Row unit" className={`${selectClass} w-16`} value={value.unit ?? ""}
            onChange={(e) => onChange({ ...value, unit: (e.target.value || undefined) as Unit | undefined })}>
            <option value="">—</option>
            {UNITS.map((u) => <option key={u} value={u}>{u}</option>)}
          </select>
        )}
        <button type="button" aria-label="Remove row" className="text-gray-400 hover:text-red-600" onClick={onRemove}><X className="h-4 w-4" /></button>
      </div>
      {error && <p className="text-xs text-red-600" role="alert">{error}</p>}
    </div>
  );
}

/** Recursive ALL / ANY group editor for a block's logic. */
export function GroupEditor({
  gate,
  fields,
  blockRefs,
  onChange,
  onRemove,
  path = "logic",
}: {
  gate: GateExpr;
  fields: RowField[];
  blockRefs: { key: string; name: string }[];
  onChange: (g: GateExpr) => void;
  onRemove?: () => void;
  path?: string;
}) {
  const inputs = gate.inputs ?? [];
  const setInput = (i: number, next: GateInput | null) =>
    onChange({ ...gate, inputs: next === null ? inputs.filter((_, j) => j !== i) : inputs.map((x, j) => (j === i ? next : x)) });
  const add = (input: GateInput) => onChange({ ...gate, inputs: [...inputs, input] });
  const first = fields[0];
  const tone = gate.op === "or" ? "border-sky-200 bg-sky-50/50" : "border-indigo-200 bg-indigo-50/40";

  return (
    <div className={`space-y-2 rounded-lg border p-3 ${tone}`} data-testid={`rb-group-${path}`}>
      <div className="flex items-center gap-2 text-sm">
        <select aria-label="Group type" className={`${selectClass} font-semibold`} value={gate.op}
          onChange={(e) => {
            const op = e.target.value as GateExpr["op"];
            onChange(op === "at_least" ? { ...gate, op, n: gate.n ?? 1 } : { ...gate, op, n: undefined });
          }}>
          {(Object.keys(GROUP_LABEL) as GateExpr["op"][]).map((op) => <option key={op} value={op}>{GROUP_LABEL[op]}</option>)}
        </select>
        {gate.op === "at_least" && (
          <Input aria-label="Group N" type="number" min={1} max={Math.max(1, inputs.length)} className="h-8 w-16" value={gate.n ?? 1}
            onChange={(e) => onChange({ ...gate, n: Math.max(1, Number(e.target.value) || 1) })} />
        )}
        <span className="text-gray-600">{GROUP_HELP[gate.op]}</span>
        {onRemove && (
          <button type="button" aria-label="Remove group" className="ml-auto text-gray-400 hover:text-red-600" onClick={onRemove}><X className="h-4 w-4" /></button>
        )}
      </div>
      {inputs.length === 0 && <p className="text-xs text-red-600">Add at least one condition.</p>}
      {inputs.map((input, i) => {
        const p = `${path}-${i}`;
        if ("field" in input) return <TestRow key={i} testId={`rb-row-${p}`} value={input} fields={fields} onChange={(t) => setInput(i, t)} onRemove={() => setInput(i, null)} />;
        if (input.type === "gate")
          return <GroupEditor key={i} path={p} gate={input} fields={fields} blockRefs={blockRefs} onChange={(g) => setInput(i, g)} onRemove={() => setInput(i, null)} />;
        return (
          <div key={i} className="flex items-center gap-2 rounded-md border bg-white px-2 py-1.5 text-sm">
            <span className="text-xs font-semibold text-sky-700">BLOCK</span>
            <select aria-label="Block reference" className={`${selectClass} flex-1`} value={input.ref} onChange={(e) => setInput(i, { ...input, ref: e.target.value })}>
              {!blockRefs.some((b) => b.key === input.ref) && <option value={input.ref}>{input.ref || "Choose…"}</option>}
              {blockRefs.map((b) => <option key={b.key} value={b.key}>{b.name}</option>)}
            </select>
            <button type="button" aria-label="Remove row" className="text-gray-400 hover:text-red-600" onClick={() => setInput(i, null)}><X className="h-4 w-4" /></button>
          </div>
        );
      })}
      <div className="flex flex-wrap gap-2">
        <Button type="button" variant="outline" size="sm" disabled={!first} data-testid={`rb-add-condition-${path}`}
          onClick={() => first && add({ field: first.field, op: first.kind === "number" ? "gt" : "eq", value: first.kind === "number" ? 0 : first.kind === "boolean" ? true : "" })}>
          <Plus className="mr-1 h-3.5 w-3.5" /> Condition
        </Button>
        <Button type="button" variant="outline" size="sm" data-testid={`rb-add-group-${path}`}
          onClick={() => add({ type: "gate", op: gate.op === "and" ? "or" : "and", inputs: [] })}>
          <Plus className="mr-1 h-3.5 w-3.5" /> Group (AND / OR)
        </Button>
        {blockRefs.length > 0 && (
          <Button type="button" variant="outline" size="sm" onClick={() => add({ type: "custom", ref: blockRefs[0]!.key })}>
            <Plus className="mr-1 h-3.5 w-3.5" /> Block
          </Button>
        )}
      </div>
    </div>
  );
}
