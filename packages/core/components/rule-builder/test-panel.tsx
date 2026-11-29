"use client";
import type { EvaluationResult } from "@karrio/rule-engine";
import type { TestInputs } from "./test-context";
import { Button } from "@karrio/ui/components/ui/button";
import { Input } from "@karrio/ui/components/ui/input";
import { Label } from "@karrio/ui/components/ui/label";
import { describeAction } from "./catalog";
import { Play } from "lucide-react";
import React from "react";

const FIELDS: { key: keyof TestInputs; label: string; numeric?: boolean }[] = [
  { key: "weight", label: "Weight (kg)", numeric: true },
  { key: "depth", label: "Depth (cm)", numeric: true },
  { key: "length", label: "Length (cm)", numeric: true },
  { key: "width", label: "Width (cm)", numeric: true },
  { key: "quantity", label: "Quantity", numeric: true },
  { key: "packaging_type", label: "Box type" },
  { key: "country_code", label: "Country" },
];

export function TestPanel({
  inputs,
  onInputs,
  onRun,
  result,
  pathLabels,
  error,
}: {
  inputs: TestInputs;
  onInputs: (i: TestInputs) => void;
  onRun: () => void;
  result?: EvaluationResult;
  pathLabels: string[];
  error?: string;
}) {
  return (
    <div className="space-y-3" data-testid="rb-test-panel">
      <div className="text-[11px] font-semibold uppercase tracking-wide text-gray-500">Test a parcel</div>
      <div className="grid grid-cols-2 gap-2">
        {FIELDS.map((f) => (
          <div key={f.key} className="space-y-1">
            <Label className="text-xs text-gray-600" htmlFor={`rb-test-${f.key}`}>{f.label}</Label>
            <Input id={`rb-test-${f.key}`} inputMode={f.numeric ? "decimal" : undefined} value={inputs[f.key]} onChange={(e) => onInputs({ ...inputs, [f.key]: e.target.value })} />
          </div>
        ))}
      </div>
      <Button size="sm" className="w-full" onClick={onRun} data-testid="rb-run-test-panel">
        <Play className="mr-1 h-4 w-4" /> Run test
      </Button>
      {error && <p className="text-xs text-red-600" role="alert">{error}</p>}
      {result && (
        <div className="rounded-md border bg-gray-50 p-2 text-sm" data-testid="rb-test-result">
          <div className="text-[11px] font-semibold uppercase tracking-wide text-gray-500">Result</div>
          <div className="font-semibold">{result.action ? describeAction(result.action).label : "No action (rule did not match)"}</div>
          <div className="mt-1 text-xs text-gray-600">{["Start", ...pathLabels].join(" → ")}</div>
        </div>
      )}
    </div>
  );
}
