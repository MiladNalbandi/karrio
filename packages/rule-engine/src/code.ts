import type { Issue, Rule, ValidationResult } from "./types.ts";
import { validateRule, type ValidateOptions } from "./validate.ts";

/** Pretty-print a rule document the way the Code view shows it. */
export function formatRule(rule: Rule): string {
  return JSON.stringify(rule, null, 2);
}

export interface JsonSyntaxError {
  message: string;
  /** 1-based line and column of the error, when the runtime reports a position. */
  line?: number;
  column?: number;
}

export type ParseRuleResult =
  | { ok: true; rule: Rule; errors: Issue[]; warnings: Issue[] }
  | { ok: false; syntax?: JsonSyntaxError; rule?: undefined; errors: Issue[]; warnings: Issue[] };

/** Turn a character offset into a 1-based line / column pair. */
export function offsetToLineColumn(text: string, offset: number): { line: number; column: number } {
  const before = text.slice(0, Math.max(0, Math.min(offset, text.length)));
  const lines = before.split("\n");
  return { line: lines.length, column: lines[lines.length - 1].length + 1 };
}

function syntaxError(text: string, error: unknown): JsonSyntaxError {
  const message = error instanceof Error ? error.message : String(error);
  const lc = /line (\d+) column (\d+)/i.exec(message);
  if (lc) return { message, line: Number(lc[1]), column: Number(lc[2]) };
  const pos = /position (\d+)/i.exec(message);
  if (pos) return { message, ...offsetToLineColumn(text, Number(pos[1])) };
  return { message };
}

/**
 * Parse and validate Code-view text. JSON.parse only (no eval); a syntax error
 * is reported with its line / column, otherwise the document goes through `validateRule`.
 */
export function parseRuleText(text: string, opts: ValidateOptions = {}): ParseRuleResult {
  let data: unknown;
  try {
    data = JSON.parse(text);
  } catch (error) {
    const syntax = syntaxError(text, error);
    const where = syntax.line ? ` (line ${syntax.line}, column ${syntax.column})` : "";
    return { ok: false, syntax, errors: [{ path: "$", message: `Invalid JSON${where}: ${syntax.message}` }], warnings: [] };
  }
  const { errors, warnings } = validateRule(data, opts);
  if (errors.length) return { ok: false, errors, warnings };
  return { ok: true, rule: data as Rule, errors, warnings };
}

export type CheckStatus = "ok" | "warn" | "error";
export interface Check {
  id: "schema" | "exits" | "loops" | "refs" | "carriers";
  status: CheckStatus;
  text: string;
  issues: Issue[];
}

const isExitIssue = (i: Issue) => /Missing "(yes|no)" exit/.test(i.message);
const isLoopIssue = (i: Issue) => /Cycle detected/.test(i.message);
const isRefIssue = (i: Issue) => /custom block/i.test(i.message);
const isCarrierIssue = (i: Issue) => /\.carrier$/.test(i.path) && /not connected/.test(i.message);

function collectCarriers(node: unknown, out: Set<string>): void {
  if (!node || typeof node !== "object") return;
  const n = node as Record<string, unknown>;
  if (n.type === "action" && typeof n.carrier === "string") out.add(n.carrier);
  for (const child of [n.yes, n.no]) collectCarriers(child, out);
}

/**
 * Summarise validation as the "Checks" list of mockup screen 3. Each issue lands in
 * exactly one check; anything not matched by a specific check counts against "schema".
 */
export function ruleChecks(parsed: ParseRuleResult | (ValidationResult & { rule?: Rule; syntax?: JsonSyntaxError }), opts: Pick<ValidateOptions, "connectedCarriers"> = {}): Check[] {
  const { errors, warnings } = parsed;
  const exits = errors.filter(isExitIssue);
  const loops = errors.filter(isLoopIssue);
  const refs = errors.filter(isRefIssue);
  const other = errors.filter((e) => !isExitIssue(e) && !isLoopIssue(e) && !isRefIssue(e));
  const checks: Check[] = [];
  const syntax = "syntax" in parsed && parsed.syntax;
  checks.push(
    other.length
      ? { id: "schema", status: "error", text: syntax ? "JSON could not be read" : `JSON does not match schema karrio.rule/v1 (${other.length})`, issues: other }
      : { id: "schema", status: "ok", text: "JSON matches schema karrio.rule/v1", issues: [] },
  );
  if (syntax) return checks;
  checks.push(exits.length ? { id: "exits", status: "error", text: `${exits.length} exit(s) missing`, issues: exits } : { id: "exits", status: "ok", text: "Every condition has YES and NO", issues: [] });
  checks.push(loops.length ? { id: "loops", status: "error", text: "Loop found in the tree", issues: loops } : { id: "loops", status: "ok", text: "No loops in the tree", issues: [] });
  if (refs.length) checks.push({ id: "refs", status: "error", text: "Unknown custom block reference", issues: refs });
  if (opts.connectedCarriers && parsed.rule) {
    const used = new Set<string>();
    collectCarriers(parsed.rule.root, used);
    const missing = warnings.filter(isCarrierIssue);
    const bad = new Set(missing.map((w) => /"([^"]+)"/.exec(w.message)?.[1]).filter(Boolean) as string[]);
    const good = Array.from(used).filter((c) => !bad.has(c));
    if (good.length) checks.push({ id: "carriers", status: "ok", text: `Carriers ${good.join(", ")} ${good.length === 1 ? "is" : "are"} connected`, issues: [] });
    if (bad.size) checks.push({ id: "carriers", status: "warn", text: `${Array.from(bad).join(", ")} ${bad.size === 1 ? "is" : "are"} not connected`, issues: missing });
  }
  return checks;
}

/** The "Use from the API" snippet for a saved rule. */
export function apiExample(ruleId: string): string {
  return [
    `POST /v1/rule-builder/rules/${ruleId}/evaluate`,
    `{ "parcel": { "weight": 7, "depth": 40, "weight_unit": "KG" } }`,
    `→ 200 { "action": { ... }, "trace": [{ "node": "...", "passed": true }] }`,
  ].join("\n");
}
