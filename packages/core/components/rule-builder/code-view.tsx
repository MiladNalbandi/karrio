"use client";
import { apiExample, type Check, type ParseRuleResult } from "@karrio/rule-engine";
import type { RuleVersionRecord } from "@karrio/hooks/rule-builder";
import { Button } from "@karrio/ui/components/ui/button";
import React from "react";

const CHECK_STYLE: Record<Check["status"], { icon: string; className: string }> = {
  ok: { icon: "✓", className: "bg-emerald-100 text-emerald-800" },
  warn: { icon: "!", className: "bg-amber-100 text-amber-800" },
  error: { icon: "✕", className: "bg-red-100 text-red-700" },
};

function timeAgo(iso: string): string {
  const s = Math.max(0, (Date.now() - new Date(iso).getTime()) / 1000);
  if (s < 60) return "now";
  if (s < 3600) return `${Math.floor(s / 60)} min ago`;
  if (s < 86400) return `${Math.floor(s / 3600)} h ago`;
  return `${Math.floor(s / 86400)} d ago`;
}

export interface CodeViewProps {
  text: string;
  onText: (text: string) => void;
  parsed: ParseRuleResult;
  checks: Check[];
  ruleId?: string;
  versions: RuleVersionRecord[];
  onRestore: (version: RuleVersionRecord) => void;
}

/** Screen 3: the rule as JSON, edited two-way with live checks and version history. */
export function CodeView({ text, onText, parsed, checks, ruleId, versions, onRestore }: CodeViewProps) {
  const lines = text.split("\n").length;
  const errorLine = !parsed.ok ? parsed.syntax?.line : undefined;
  const gutter = React.useRef<HTMLPreElement>(null);

  return (
    <div className="flex min-h-0 flex-1" data-testid="rb-code-view">
      <section className="flex min-w-0 flex-1 flex-col bg-gray-900 text-gray-100">
        <div className="flex items-center gap-2 border-b border-gray-700 bg-gray-900 px-3 py-1.5 text-xs">
          <span className="rounded bg-gray-800 px-2 py-0.5 font-mono text-gray-100">rule.json</span>
          <span className={`ml-auto rounded px-2 py-0.5 ${parsed.ok ? "bg-emerald-100 text-emerald-800" : "bg-red-100 text-red-700"}`} data-testid="rb-code-status">
            ● {parsed.ok ? "schema ok" : errorLine ? `syntax error · line ${errorLine}` : `${parsed.errors.length} error(s)`}
          </span>
        </div>
        <div className="flex min-h-0 flex-1 overflow-hidden font-mono text-xs">
          <pre ref={gutter} aria-hidden className="m-0 select-none overflow-hidden bg-gray-900 px-2 py-2 font-mono text-xs text-right text-gray-500">
            {Array.from({ length: lines }, (_, i) => (
              <div key={i} style={{ lineHeight: "1rem", fontSize: "12px" }} className={errorLine === i + 1 ? "bg-red-900 text-red-200" : undefined}>{i + 1}</div>
            ))}
          </pre>
          <textarea
            aria-label="Rule JSON"
            data-testid="rb-code-editor"
            spellCheck={false}
            className="min-h-0 flex-1 resize-none whitespace-pre border-0 bg-gray-900 p-2 font-mono text-xs text-gray-100 caret-white outline-none focus:ring-0"
            style={{ lineHeight: "1rem", fontSize: "12px" }}
            value={text}
            onChange={(e) => onText(e.target.value)}
            onScroll={(e) => { if (gutter.current) gutter.current.scrollTop = e.currentTarget.scrollTop; }}
          />
        </div>
      </section>
      <aside className="w-80 shrink-0 space-y-5 overflow-y-auto border-l bg-white p-4 text-xs">
        <div>
          <h3 className="mb-2 font-semibold tracking-wide text-gray-500">CHECKS</h3>
          <ul className="space-y-1" data-testid="rb-checks">
            {checks.map((c, i) => (
              <li key={`${c.id}${i}`}>
                <div className="flex items-start gap-2">
                  <span className={`inline-flex h-4 w-4 shrink-0 items-center justify-center rounded-full text-[10px] ${CHECK_STYLE[c.status].className}`}>{CHECK_STYLE[c.status].icon}</span>
                  <span data-status={c.status}>{c.text}</span>
                </div>
                {c.status !== "ok" && c.issues.slice(0, 5).map((issue, j) => (
                  <div key={j} className="ml-6 font-mono text-[11px] text-gray-500">{issue.path}: {issue.message}</div>
                ))}
              </li>
            ))}
          </ul>
        </div>
        <div>
          <h3 className="mb-2 font-semibold tracking-wide text-gray-500">USE FROM THE API</h3>
          <pre className="whitespace-pre-wrap rounded bg-gray-900 p-2 text-[11px] text-gray-100">{ruleId ? apiExample(ruleId) : "Save the rule to call it from the API."}</pre>
        </div>
        <div>
          <h3 className="mb-2 font-semibold tracking-wide text-gray-500">VERSION HISTORY</h3>
          {versions.length === 0 ? (
            <p className="text-gray-500">No saved versions yet.</p>
          ) : (
            <ul className="space-y-1" data-testid="rb-versions">
              {[...versions].sort((a, b) => b.version - a.version).map((v) => (
                <li key={v.id} className="flex items-center gap-2">
                  <span className="rounded bg-indigo-100 px-1.5 font-mono text-indigo-700">v{v.version}</span>
                  <span className="min-w-0 flex-1 truncate" title={v.message}>{v.message || "—"}</span>
                  <span className="text-gray-400">{timeAgo(v.created_at)}</span>
                  <Button variant="ghost" size="sm" className="h-6 px-1 text-[11px]" onClick={() => onRestore(v)}>Load</Button>
                </li>
              ))}
            </ul>
          )}
        </div>
      </aside>
    </div>
  );
}
