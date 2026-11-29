"use client";
import {
  BLOCK_KEY_PATTERN,
  gateText,
  runBlockTests,
  suggestBlockKey,
  validateBlock,
  type ComputedField,
  type CustomBlock,
  type GateExpr,
  type Issue,
  type Unit,
} from "@karrio/rule-engine";
import { useCustomBlockMutation, useCustomBlocks, type BlockRecord } from "@karrio/hooks/rule-builder";
import { AppLink } from "@karrio/ui/core/components/app-link";
import { Button } from "@karrio/ui/components/ui/button";
import { Input } from "@karrio/ui/components/ui/input";
import { Label } from "@karrio/ui/components/ui/label";
import { toast } from "@karrio/ui/hooks/use-toast";
import { Copy, Plus, Trash2, X } from "lucide-react";
import { useRouter } from "next/navigation";
import { CONDITION_FIELDS } from "./catalog";
import { GroupEditor, type RowField } from "./group-editor";
import { EMPTY_TEST_PARCEL, caseToForm, describeCase, formToCase, type TestParcelForm } from "./block-tests";
import React from "react";

const UNITS: Unit[] = ["kg", "lb", "oz", "g", "cm", "in", "mm"];
const selectClass = "h-9 rounded-md border border-input bg-background py-0 pl-2 pr-7 text-sm";

/** Starter block: the mockup example, so a new user sees how the parts fit together. */
export function starterBlock(): CustomBlock {
  return {
    $schema: "karrio.block/v1",
    key: "fragile_oversized",
    name: "Fragile & oversized",
    computed: [
      { key: "dim_weight", expr: "(length * width * depth) / 5000", unit: "kg" },
      { key: "longest_side", expr: "max(length, width, depth)", unit: "cm" },
    ],
    logic: {
      type: "gate",
      op: "and",
      inputs: [
        { field: "options.fragile", op: "eq", value: true },
        { field: "parcel.weight", op: "gte", value: 2, unit: "kg" },
        { type: "gate", op: "or", inputs: [
          { field: "dim_weight", op: "gt", value: 20, unit: "kg" },
          { field: "longest_side", op: "gt", value: 120, unit: "cm" },
        ] },
      ],
    },
    tests: [
      { name: "Glass vase", ctx: { parcel: { weight: 3, length: 130, width: 20, depth: 20 }, options: { fragile: true } }, expect: true },
      { name: "Book", ctx: { parcel: { weight: 1, length: 30, width: 20, depth: 10 }, options: { fragile: false } }, expect: false },
    ],
  };
}

const NUMERIC_FIELDS = new Set(["parcel.weight", "parcel.length", "parcel.width", "parcel.depth", "parcel.quantity", "parcel.declared_value"]);

function rowFields(computed: ComputedField[]): RowField[] {
  return [
    ...CONDITION_FIELDS.map((f) => ({ field: f.field, label: f.label, kind: NUMERIC_FIELDS.has(f.field) ? ("number" as const) : ("text" as const) })),
    { field: "options.fragile", label: "Option: fragile", kind: "boolean" as const },
    ...computed.filter((c) => c.key).map((c) => ({ field: c.key, label: `ƒ ${c.key}`, kind: "number" as const })),
  ];
}

export function BlockEditor({ blockKey }: { blockKey: string }) {
  const isNew = blockKey === "new";
  const { query, blocks } = useCustomBlocks();
  const record = blocks.find((b) => b.key === blockKey);

  // Wait for the list even for a new block: the starter key must avoid keys that are already used.
  if (query?.isLoading) return <div className="p-6 text-sm text-gray-500">Loading block…</div>;
  if (!isNew && !record) {
    return (
      <div className="p-6 text-sm">
        <p className="text-red-600">Could not find the block “{blockKey}”.</p>
        <AppLink href="/rule-builder" className="text-indigo-600 hover:underline">Back to Rule Builder</AppLink>
      </div>
    );
  }
  return <BlockForm key={record?.key ?? "new"} record={record} others={blocks.filter((b) => b.key !== blockKey)} />;
}

function BlockForm({ record, others }: { record?: BlockRecord; others: BlockRecord[] }) {
  const router = useRouter();
  const { createBlock, updateBlock } = useCustomBlockMutation();
  const [block, setBlock] = React.useState<CustomBlock>(() => {
    if (record) return structuredClone(record.block);
    const starter = starterBlock();
    const taken = new Set(others.map((b) => b.key));
    let key = starter.key;
    for (let i = 2; taken.has(key); i++) key = `${starter.key}_${i}`;
    return { ...starter, key };
  });
  const [keyTouched, setKeyTouched] = React.useState(!!record);
  const [tests, setTests] = React.useState<TestParcelForm[]>(() => (block.tests ?? []).map(caseToForm));
  const [serverIssues, setServerIssues] = React.useState<Issue[]>([]);

  const computed = block.computed ?? [];
  const fields = React.useMemo(() => rowFields(computed), [computed]);
  const otherBlocks = React.useMemo(() => others.map((b) => b.block), [others]);
  const doc = React.useMemo<CustomBlock>(() => ({ ...block, tests: tests.map(formToCase) }), [block, tests]);
  const checks = React.useMemo(() => validateBlock(doc, { blocks: otherBlocks }), [doc, otherBlocks]);
  const keyTaken = !record && others.some((b) => b.key === block.key);
  const errors: Issue[] = [...(keyTaken ? [{ path: "$.key", message: `Key "${block.key}" is already used` }] : []), ...checks.errors];
  const results = React.useMemo(() => (checks.errors.length ? [] : runBlockTests(doc, doc.tests ?? [], otherBlocks)), [doc, checks.errors.length, otherBlocks]);
  const expression = React.useMemo(() => gateText(block.logic), [block.logic]);

  const setComputed = (next: ComputedField[]) => setBlock({ ...block, computed: next });
  const setTest = (i: number, patch: Partial<TestParcelForm>) => setTests(tests.map((t, j) => (j === i ? { ...t, ...patch } : t)));
  const saving = createBlock.isLoading || updateBlock.isLoading;

  const save = async () => {
    if (errors.length) {
      toast({ variant: "destructive", title: "Block not saved", description: "Fix the problems listed at the top." });
      return;
    }
    try {
      if (record) {
        await updateBlock.mutateAsync(doc);
        toast({ title: "Block saved" });
      } else {
        await createBlock.mutateAsync(doc);
        toast({ title: "Block added to My blocks" });
        router.push(`./${doc.key}`);
      }
      setServerIssues([]);
    } catch (error: any) {
      setServerIssues(error?.errors?.length ? error.errors : [{ path: "$", message: error?.message ?? "Save failed" }]);
      toast({ variant: "destructive", title: "Block not saved", description: error?.message });
    }
  };

  const allErrors = [...errors, ...serverIssues];

  return (
    <div className="flex min-h-[calc(100vh-4rem)] flex-col bg-gray-50" data-testid="rb-block-editor">
      <header className="flex flex-wrap items-center gap-3 border-b bg-white px-4 py-3">
        <div>
          <AppLink href="/rule-builder" className="text-xs text-indigo-600 hover:underline">← Back to builder</AppLink>
          <div className="text-xs text-gray-500">Rule Builder / My blocks / {record ? record.key : "New"}</div>
          <h1 className="text-lg font-semibold">{record ? "Edit custom block" : "Build a custom block"}</h1>
        </div>
        <div className="ml-auto flex items-center gap-2">
          <span data-testid="rb-block-status" className={`rounded-full px-2 py-0.5 text-xs font-medium ${allErrors.length ? "bg-red-100 text-red-700" : "bg-emerald-100 text-emerald-700"}`}>
            {allErrors.length ? `${allErrors.length} error${allErrors.length === 1 ? "" : "s"}` : "Valid · 0 errors"}
          </span>
          <AppLink href="/rule-builder"><Button variant="outline" size="sm">Cancel</Button></AppLink>
          <Button size="sm" onClick={save} disabled={saving} data-testid="rb-block-save">{saving ? "Saving…" : "Save to My blocks"}</Button>
        </div>
      </header>

      {allErrors.length > 0 && (
        <div className="border-b bg-white px-4 py-2 text-xs" data-testid="rb-block-issues">
          {allErrors.map((e, i) => <div key={i} className="text-red-600">✕ {e.path}: {e.message}</div>)}
          {checks.warnings.map((w, i) => <div key={`w${i}`} className="text-amber-600">! {w.path}: {w.message}</div>)}
        </div>
      )}

      <div className="grid flex-1 gap-4 p-4 lg:grid-cols-[minmax(0,1fr)_360px]">
        <div className="space-y-4">
          <section className="grid gap-3 rounded-lg border bg-white p-4 sm:grid-cols-3">
            <div className="space-y-1">
              <Label htmlFor="rb-block-name" className="text-xs">Block name</Label>
              <Input id="rb-block-name" value={block.name}
                onChange={(e) => setBlock({ ...block, name: e.target.value, key: keyTouched ? block.key : suggestBlockKey(e.target.value || "block") })} />
            </div>
            <div className="space-y-1">
              <Label htmlFor="rb-block-key" className="text-xs">Key (used in code)</Label>
              <Input id="rb-block-key" className="font-mono" value={block.key} disabled={!!record}
                onChange={(e) => { setKeyTouched(true); setBlock({ ...block, key: e.target.value }); }} />
              {!BLOCK_KEY_PATTERN.test(block.key) && <p className="text-xs text-red-600">Lowercase letters, digits and _ ; starts with a letter.</p>}
            </div>
            <div className="space-y-1">
              <Label className="text-xs">Block type</Label>
              <div className="flex h-9 items-center rounded-md border bg-gray-50 px-2 text-sm text-gray-600">Condition (YES / NO)</div>
            </div>
          </section>

          <section className="space-y-2 rounded-lg border bg-white p-4" data-testid="rb-computed">
            <div className="flex items-center justify-between">
              <div>
                <div className="text-xs font-semibold uppercase tracking-wide text-gray-500">Computed fields</div>
                <p className="text-xs text-gray-500">Make a new value from parcel data. Use + - * / ( ), min, max, round and the names weight, length, width, depth, quantity, declared_value.</p>
              </div>
              <Button size="sm" variant="outline" data-testid="rb-add-field"
                onClick={() => setComputed([...computed, { key: `field_${computed.length + 1}`, expr: "length + width" }])}>
                <Plus className="mr-1 h-3.5 w-3.5" /> Add field
              </Button>
            </div>
            {computed.length === 0 && <p className="text-xs text-gray-500">No computed fields.</p>}
            {computed.map((f, i) => {
              const fieldErrors = checks.errors.filter((e) => e.path.startsWith(`$.computed[${i}]`));
              const set = (patch: Partial<ComputedField>) => setComputed(computed.map((x, j) => (j === i ? { ...x, ...patch } : x)));
              return (
                <div key={i} className="space-y-1" data-testid={`rb-computed-${i}`}>
                  <div className="flex items-center gap-2">
                    <Input aria-label="Field key" className="h-8 w-40 font-mono" value={f.key} onChange={(e) => set({ key: e.target.value })} />
                    <span className="text-gray-400">=</span>
                    <Input aria-label="Expression" className="h-8 flex-1 font-mono" value={f.expr} onChange={(e) => set({ expr: e.target.value })} />
                    <select aria-label="Field unit" className={`${selectClass} h-8`} value={f.unit ?? ""}
                      onChange={(e) => set({ unit: (e.target.value || undefined) as Unit | undefined })}>
                      <option value="">no unit</option>
                      {UNITS.map((u) => <option key={u} value={u}>unit: {u}</option>)}
                    </select>
                    <button type="button" aria-label="Remove field" className="text-gray-400 hover:text-red-600" onClick={() => setComputed(computed.filter((_, j) => j !== i))}><X className="h-4 w-4" /></button>
                  </div>
                  {fieldErrors.map((e, k) => <p key={k} className="text-xs text-red-600" role="alert">{e.message}</p>)}
                </div>
              );
            })}
          </section>

          <section className="space-y-2 rounded-lg border bg-white p-4">
            <div className="text-xs font-semibold uppercase tracking-wide text-gray-500">Logic</div>
            <p className="text-sm text-gray-600">Block says YES when:</p>
            <GroupEditor gate={block.logic} fields={fields} blockRefs={others.map((b) => ({ key: b.key, name: b.name }))}
              onChange={(logic: GateExpr) => setBlock({ ...block, logic })} />
          </section>
        </div>

        <aside className="space-y-4">
          <section className="rounded-lg border bg-white p-4">
            <div className="mb-2 text-xs font-semibold uppercase tracking-wide text-gray-500">Preview on canvas</div>
            <div className="rounded-lg border bg-white px-3 py-2 shadow-sm" style={{ borderLeft: "4px solid #0EA5E9" }} data-testid="rb-block-preview">
              <div className="text-[10px] font-semibold uppercase tracking-wide text-gray-500">Custom · {block.key}</div>
              <div className="text-sm font-medium">{block.name || "Untitled"} ?</div>
              <div className="mt-1 flex justify-between text-[11px] font-semibold"><span className="text-emerald-600">● YES</span><span className="text-rose-600">NO ●</span></div>
            </div>
          </section>

          <section className="rounded-lg border bg-white p-4">
            <div className="mb-2 flex items-center justify-between">
              <span className="text-xs font-semibold uppercase tracking-wide text-gray-500">Generated expression</span>
              <button type="button" className="flex items-center gap-1 text-xs text-indigo-600"
                onClick={() => navigator.clipboard?.writeText(expression).catch(() => undefined)}>
                <Copy className="h-3 w-3" /> Copy
              </button>
            </div>
            <pre className="overflow-x-auto rounded bg-gray-900 p-3 text-xs text-gray-100" data-testid="rb-block-expression">{expression}</pre>
          </section>

          <section className="space-y-2 rounded-lg border bg-white p-4" data-testid="rb-block-tests">
            <div className="text-xs font-semibold uppercase tracking-wide text-gray-500">Test cases</div>
            {tests.map((t, i) => {
              const r = results[i];
              const verdict = r?.error ? "ERROR" : r?.passed === undefined || r.passed === null ? "—" : r.passed ? "YES" : "NO";
              const tone = r?.ok === false ? "bg-red-100 text-red-700" : verdict === "YES" ? "bg-indigo-100 text-indigo-800" : "bg-gray-100 text-gray-700";
              return (
                <div key={i} className="space-y-1.5 rounded-md border p-2" data-testid={`rb-test-case-${i}`}>
                  <div className="flex items-center gap-2">
                    <Input aria-label="Test name" className="h-7 flex-1 text-sm" value={t.name} onChange={(e) => setTest(i, { name: e.target.value })} />
                    <span className={`rounded px-1.5 py-0.5 text-xs font-semibold ${tone}`} data-testid={`rb-test-result-${i}`} title={r?.error}>{verdict}</span>
                    <button type="button" aria-label="Remove test" className="text-gray-400 hover:text-red-600" onClick={() => setTests(tests.filter((_, j) => j !== i))}><Trash2 className="h-3.5 w-3.5" /></button>
                  </div>
                  <div className="grid grid-cols-4 gap-1">
                    {(["weight", "length", "width", "depth"] as const).map((k) => (
                      <Input key={k} aria-label={`Test ${k}`} placeholder={k} className="h-7 text-xs" value={t[k]} onChange={(e) => setTest(i, { [k]: e.target.value })} />
                    ))}
                  </div>
                  <div className="flex flex-wrap items-center gap-2 text-xs">
                    <label className="flex items-center gap-1"><input type="checkbox" aria-label="Test fragile" checked={t.fragile} onChange={(e) => setTest(i, { fragile: e.target.checked })} /> fragile</label>
                    <Input aria-label="Test country" placeholder="country" className="h-7 w-20 text-xs" value={t.country_code} onChange={(e) => setTest(i, { country_code: e.target.value })} />
                    <select aria-label="Expected" className="h-7 rounded border py-0 pl-1 pr-7 text-xs" value={t.expect} onChange={(e) => setTest(i, { expect: e.target.value as TestParcelForm["expect"] })}>
                      <option value="">expect: any</option>
                      <option value="yes">expect: YES</option>
                      <option value="no">expect: NO</option>
                    </select>
                    <span className="text-gray-400">{describeCase(t)}</span>
                  </div>
                  {r?.error && <p className="text-xs text-red-600">{r.error}</p>}
                  {r?.ok === false && !r.error && <p className="text-xs text-red-600">Expected {t.expect.toUpperCase()}, got {verdict}.</p>}
                </div>
              );
            })}
            <Button size="sm" variant="outline" className="w-full" data-testid="rb-add-test"
              onClick={() => setTests([...tests, { ...EMPTY_TEST_PARCEL, name: `Test parcel ${tests.length + 1}` }])}>
              <Plus className="mr-1 h-3.5 w-3.5" /> Add test parcel
            </Button>
          </section>
        </aside>
      </div>
    </div>
  );
}
