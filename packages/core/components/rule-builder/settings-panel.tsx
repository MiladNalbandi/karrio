"use client";
import type { ActionData, ConditionData, CustomData, GateData, Operator, Unit } from "@karrio/rule-engine";
import { CONDITION_FIELDS, GATES, OPERATORS, fieldDef, formatTestValue, parseTestValue } from "./catalog";
import type { BlockRecord } from "@karrio/hooks/rule-builder";
import { Button } from "@karrio/ui/components/ui/button";
import { Input } from "@karrio/ui/components/ui/input";
import { Label } from "@karrio/ui/components/ui/label";
import type { RuleRFNode } from "./types";
import { Trash2 } from "lucide-react";
import React from "react";

const selectClass = "h-9 w-full rounded-md border border-input bg-background py-0 pl-2 pr-7 text-sm";

function Field({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div className="space-y-1">
      <Label className="text-xs text-gray-600">{label}</Label>
      {children}
    </div>
  );
}

function ConditionSettings({ data, onChange }: { data: ConditionData; onChange: (d: ConditionData) => void }) {
  const def = fieldDef(data.test.field);
  const kind = def?.kind ?? (typeof data.test.value === "number" ? "number" : "text");
  const [text, setText] = React.useState(formatTestValue(data.test.value));
  const [error, setError] = React.useState<string>();
  React.useEffect(() => setText(formatTestValue(data.test.value)), [data.test.value]);

  const commit = (raw: string, op: Operator = data.test.op) => {
    const parsed = parseTestValue(raw, op, kind);
    setError(parsed.error);
    if (parsed.value !== undefined) onChange({ test: { ...data.test, op, value: parsed.value } });
    return parsed;
  };

  return (
    <>
      <Field label="Field">
        <select
          aria-label="Field"
          className={selectClass}
          value={data.test.field}
          onChange={(e) => {
            const next = CONDITION_FIELDS.find((f) => f.field === e.target.value);
            if (next) onChange({ test: { ...next.defaultTest } });
          }}
        >
          {!def && <option value={data.test.field}>{data.test.field}</option>}
          {CONDITION_FIELDS.map((f) => (
            <option key={f.field} value={f.field}>{f.label}</option>
          ))}
        </select>
      </Field>
      <Field label="Operator">
        <select
          aria-label="Operator"
          className={selectClass}
          value={data.test.op}
          onChange={(e) => {
            const op = e.target.value as Operator;
            const parsed = commit(text, op);
            if (parsed.value === undefined) onChange({ test: { ...data.test, op } });
          }}
        >
          {OPERATORS.map((o) => (
            <option key={o.op} value={o.op}>{o.label}</option>
          ))}
        </select>
      </Field>
      <Field label={data.test.op === "between" ? "Value (min, max)" : ["in", "not_in"].includes(data.test.op) ? "Values (comma separated)" : "Value"}>
        <Input aria-label="Value" value={text} onChange={(e) => { setText(e.target.value); commit(e.target.value); }} />
        {error && <p className="text-xs text-red-600" role="alert">{error}</p>}
      </Field>
      {def?.units && (
        <Field label="Unit">
          <select
            aria-label="Unit"
            className={selectClass}
            value={data.test.unit ?? ""}
            onChange={(e) => onChange({ test: { ...data.test, unit: (e.target.value || undefined) as Unit | undefined } })}
          >
            <option value="">Rule default</option>
            {def.units.map((u) => (
              <option key={u} value={u}>{u}</option>
            ))}
          </select>
        </Field>
      )}
    </>
  );
}

function GateSettings({ data, inputCount, inputLabels, code, onChange }: { data: GateData; inputCount: number; inputLabels: string[]; code?: string; onChange: (d: GateData) => void }) {
  return (
    <>
      <Field label="Gate type">
        <select
          aria-label="Gate type"
          className={selectClass}
          value={data.op}
          onChange={(e) => {
            const op = e.target.value as GateData["op"];
            onChange(op === "at_least" ? { op, n: data.n ?? Math.min(2, Math.max(1, inputCount)) } : { op });
          }}
        >
          {GATES.map((g) => (
            <option key={g.op} value={g.op}>{g.label} — {g.help}</option>
          ))}
        </select>
      </Field>
      {data.op === "at_least" && (
        <Field label="N (how many inputs must be YES)">
          <Input aria-label="N" type="number" min={1} max={Math.max(1, inputCount)} value={data.n ?? 1} onChange={(e) => onChange({ op: "at_least", n: Math.max(1, Number(e.target.value) || 1) })} />
        </Field>
      )}
      <p className="text-xs text-gray-500">
        {inputCount} input{inputCount === 1 ? "" : "s"} connected.{data.op === "not" && inputCount !== 1 ? " NOT needs exactly one input." : ""}
        {" "}The engine stops checking as soon as the answer is known.
      </p>
      {inputLabels.length > 0 && (
        <div className="space-y-1" data-testid="rb-gate-inputs">
          <div className="text-xs text-gray-600">Inputs ({inputLabels.length}), top to bottom</div>
          {inputLabels.map((l, i) => (
            <div key={i} className="rounded border bg-gray-50 px-2 py-1 text-xs">{l}</div>
          ))}
        </div>
      )}
      <div className="space-y-1">
        <div className="text-xs text-gray-600">Same thing as code</div>
        <pre className="max-h-56 overflow-auto rounded bg-gray-900 p-2 text-[11px] text-gray-100" data-testid="rb-gate-code">
          {code ?? "Connect the gate's inputs and YES / NO exits to see its code."}
        </pre>
      </div>
    </>
  );
}

function CustomSettings({ data, blocks, onChange }: { data: CustomData; blocks: BlockRecord[]; onChange: (d: CustomData) => void }) {
  return (
    <Field label="Custom block">
      <select aria-label="Custom block" className={selectClass} value={data.ref} onChange={(e) => onChange({ ref: e.target.value })}>
        {!blocks.some((b) => b.key === data.ref) && <option value={data.ref}>{data.ref || "Choose…"}</option>}
        {blocks.map((b) => (
          <option key={b.key} value={b.key}>{b.name} ({b.key})</option>
        ))}
      </select>
    </Field>
  );
}

function ActionSettings({ data, carriers, onChange }: { data: ActionData; carriers: string[]; onChange: (d: ActionData) => void }) {
  return (
    <>
      <Field label="Action">
        <select
          aria-label="Action"
          className={selectClass}
          value={data.do}
          onChange={(e) => {
            const kind = e.target.value as ActionData["do"];
            onChange(kind === "select" ? { do: kind, strategy: data.strategy ?? "cheapest" } : { do: kind, carrier: data.carrier ?? "", service: data.service });
          }}
        >
          <option value="use_service">Use carrier</option>
          <option value="select">Pick by strategy</option>
          <option value="block_service">Block service</option>
        </select>
      </Field>
      {data.do === "select" ? (
        <Field label="Strategy">
          <select aria-label="Strategy" className={selectClass} value={data.strategy ?? "cheapest"} onChange={(e) => onChange({ ...data, strategy: e.target.value as ActionData["strategy"] })}>
            <option value="cheapest">Cheapest rate</option>
            <option value="fastest">Fastest rate</option>
          </select>
        </Field>
      ) : (
        <>
          <Field label="Carrier">
            <Input aria-label="Carrier" list="rb-carriers" value={data.carrier ?? ""} placeholder="e.g. dhl_express" onChange={(e) => onChange({ ...data, carrier: e.target.value })} />
            <datalist id="rb-carriers">
              {carriers.map((c) => (
                <option key={c} value={c} />
              ))}
            </datalist>
          </Field>
          <Field label="Service (optional)">
            <Input aria-label="Service" value={data.service ?? ""} onChange={(e) => onChange({ ...data, service: e.target.value || undefined })} />
          </Field>
        </>
      )}
    </>
  );
}

const TITLES: Record<string, string> = { condition: "Condition", gate: "Logic gate", custom: "Custom block", action: "Action", start: "Start" };

export function SettingsPanel({
  node,
  inputCount,
  inputLabels = [],
  code,
  blocks,
  carriers,
  onChange,
  onDelete,
}: {
  node?: RuleRFNode;
  inputCount: number;
  inputLabels?: string[];
  code?: string;
  blocks: BlockRecord[];
  carriers: string[];
  onChange: (id: string, data: Record<string, unknown>) => void;
  onDelete: (id: string) => void;
}) {
  if (!node) {
    return <p className="text-sm text-gray-500">Select a block on the canvas to edit it.</p>;
  }
  const change = (d: object) => onChange(node.id, d as Record<string, unknown>);
  return (
    <div className="space-y-3" data-testid="rb-settings">
      <div>
        <div className="text-[11px] font-semibold uppercase tracking-wide text-gray-500">Selected block</div>
        <div className="font-semibold">{TITLES[node.type]} <span className="font-mono text-xs text-gray-400">{node.id}</span></div>
      </div>
      {node.type === "condition" && <ConditionSettings key={node.id} data={node.data} onChange={change} />}
      {node.type === "gate" && <GateSettings data={node.data} inputCount={inputCount} inputLabels={inputLabels} code={code} onChange={change} />}
      {node.type === "custom" && <CustomSettings data={node.data} blocks={blocks} onChange={change} />}
      {node.type === "action" && <ActionSettings data={node.data} carriers={carriers} onChange={change} />}
      {node.type === "start" ? (
        <p className="text-xs text-gray-500">Every parcel enters the rule here. Connect Start to the first block.</p>
      ) : (
        <Button variant="outline" size="sm" className="w-full text-red-600" onClick={() => onDelete(node.id)}>
          <Trash2 className="mr-1 h-4 w-4" /> Delete block
        </Button>
      )}
    </div>
  );
}
