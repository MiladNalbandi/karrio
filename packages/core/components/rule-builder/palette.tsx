"use client";
import { ACTIONS, CONDITION_FIELDS, DRAG_MIME, GATES, GATE_TONE, type BlockTemplate } from "./catalog";
import type { BlockRecord } from "@karrio/hooks/rule-builder";
import { AppLink } from "@karrio/ui/core/components/app-link";
import { GripVertical } from "lucide-react";
import React from "react";

function Item({ label, template, onAdd, tone }: { label: string; template: BlockTemplate; onAdd: (t: BlockTemplate) => void; tone: string }) {
  return (
    <div
      role="button"
      tabIndex={0}
      draggable
      data-testid={`rb-palette-${label.toLowerCase().replace(/[^a-z0-9]+/g, "-")}`}
      onDragStart={(e) => {
        e.dataTransfer.setData(DRAG_MIME, JSON.stringify(template));
        e.dataTransfer.effectAllowed = "move";
      }}
      onDoubleClick={() => onAdd(template)}
      onKeyDown={(e) => e.key === "Enter" && onAdd(template)}
      title="Drag to the canvas, or double-click to add"
      className={`flex cursor-grab items-center justify-between rounded-md border px-2 py-1.5 text-sm hover:shadow-sm ${tone}`}
    >
      <span>{label}</span>
      <GripVertical className="h-3.5 w-3.5 opacity-50" />
    </div>
  );
}

function Group({ title, extra, children }: { title: string; extra?: React.ReactNode; children: React.ReactNode }) {
  return (
    <div className="space-y-1.5">
      <div className="flex items-center justify-between text-[11px] font-semibold uppercase tracking-wide text-gray-500">
        <span>{title}</span>
        {extra}
      </div>
      {children}
    </div>
  );
}

export function Palette({ blocks, onAdd }: { blocks: BlockRecord[]; onAdd: (t: BlockTemplate) => void }) {
  return (
    <aside className="w-56 shrink-0 space-y-5 overflow-y-auto border-r bg-gray-50 p-3" data-testid="rb-palette">
      <Group title="Conditions · drag to canvas">
        {CONDITION_FIELDS.map((f) => (
          <Item key={f.field} label={f.label} tone="bg-white border-indigo-100" onAdd={onAdd} template={{ kind: "condition", data: { test: { ...f.defaultTest } } }} />
        ))}
      </Group>
      <Group title="Logic" extra={<span title="Connect 2 or more conditions to the left dot of a gate, then use its YES / NO exits." className="cursor-help normal-case text-indigo-600">How?</span>}>
        <div className="grid grid-cols-2 gap-1.5">
          {GATES.map((g) => (
            <Item key={g.op} label={g.label} tone={`${GATE_TONE[g.op]} justify-center font-semibold`} onAdd={onAdd} template={{ kind: "gate", data: g.op === "at_least" ? { op: g.op, n: 2 } : { op: g.op } }} />
          ))}
        </div>
      </Group>
      <Group title="My blocks">
        {blocks.length === 0 && <p className="text-xs text-gray-500">No custom blocks yet.</p>}
        {blocks.map((b) => (
          <div key={b.key} className="group relative">
            <Item label={b.name} tone="bg-sky-50 border-sky-200" onAdd={onAdd} template={{ kind: "custom", data: { ref: b.key } }} />
            <AppLink href={`/rule-builder/blocks/${b.key}`} className="absolute right-6 top-1.5 hidden text-[11px] text-indigo-600 hover:underline group-hover:block" data-testid={`rb-edit-block-${b.key}`}>
              edit
            </AppLink>
          </div>
        ))}
        <AppLink href="/rule-builder/blocks/new" className="block text-xs text-indigo-600 hover:underline" data-testid="rb-new-block">
          + New custom block
        </AppLink>
      </Group>
      <Group title="Actions">
        {ACTIONS.map((a) => (
          <Item key={a.label} label={a.label} tone="bg-emerald-50 border-emerald-200" onAdd={onAdd} template={{ kind: "action", data: { ...a.data } }} />
        ))}
      </Group>
    </aside>
  );
}
