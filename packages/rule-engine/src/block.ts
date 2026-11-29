import { evaluate } from "./evaluate.ts";
import { RuleEngineError } from "./errors.ts";
import type { CustomBlock, EvaluationContext, GateExpr, GateInput, Rule, Test, TestValue, TraceEntry } from "./types.ts";

/** A saved test parcel for a custom block (mockup screen 2, "Test cases"). */
export interface BlockTestCase {
  name: string;
  ctx: EvaluationContext;
  /** Expected answer; when omitted the case only reports the result. */
  expect?: boolean;
}

export interface BlockRun {
  passed: boolean;
  trace: TraceEntry[];
}

export interface BlockTestResult {
  name: string;
  passed: boolean | null;
  expect?: boolean;
  /** true / false when `expect` is set, otherwise null. */
  ok: boolean | null;
  error?: string;
}

const PREVIEW_YES = { type: "action", id: "__yes", do: "select", strategy: "cheapest" } as const;
const PREVIEW_NO = { type: "action", id: "__no", do: "select", strategy: "cheapest" } as const;

/**
 * Evaluate a custom block on its own, exactly like a rule with a single custom node would.
 * The trace contains the block's inputs (`<key>.<index>`) only.
 */
export function runBlock(block: CustomBlock, ctx: EvaluationContext, blocks: CustomBlock[] = []): BlockRun {
  const rule: Rule = {
    $schema: "karrio.rule/v1",
    id: "__block_preview",
    name: block.name,
    root: { type: "custom", id: "__block", ref: block.key, yes: PREVIEW_YES, no: PREVIEW_NO },
  };
  const all = [...blocks.filter((b) => b.key !== block.key), block];
  const result = evaluate(rule, ctx, { blocks: all });
  const passed = result.action?.id === PREVIEW_YES.id;
  return { passed, trace: result.trace.filter((t) => !t.node.startsWith("__")) };
}

/** Run every test case of `block`; engine errors become a per-case error instead of throwing. */
export function runBlockTests(block: CustomBlock, cases: BlockTestCase[], blocks: CustomBlock[] = []): BlockTestResult[] {
  return cases.map((c) => {
    try {
      const { passed } = runBlock(block, c.ctx, blocks);
      return { name: c.name, passed, expect: c.expect, ok: c.expect === undefined ? null : c.expect === passed };
    } catch (e) {
      const error = e instanceof RuleEngineError ? e.message : String(e);
      return { name: c.name, passed: null, expect: c.expect, ok: c.expect === undefined ? null : false, error };
    }
  });
}

const OP_TEXT: Record<Test["op"], string> = {
  eq: "==", neq: "!=", gt: ">", gte: ">=", lt: "<", lte: "<=", in: "in", not_in: "not in", between: "between",
};

function valueText(v: TestValue): string {
  const one = (x: unknown) => (typeof x === "string" ? JSON.stringify(x) : String(x));
  return Array.isArray(v) ? `[${v.map(one).join(", ")}]` : one(v);
}

function testText(t: Test): string {
  return [t.field, OP_TEXT[t.op] ?? t.op, valueText(t.value), t.unit].filter(Boolean).join(" ");
}

function inputText(input: GateInput, indent: string): string {
  if ("field" in input) return indent + testText(input);
  if (input.type === "custom") return `${indent}block(${input.ref})`;
  return gateText(input, indent);
}

const GATE_WORD: Record<GateExpr["op"], string> = { and: "all", or: "any", not: "not", at_least: "at_least" };

/** Readable text for a gate (the "Generated expression" box), e.g. `all (\n  weight >= 2 kg\n)`. */
export function gateText(gate: GateExpr, indent = ""): string {
  const head = gate.op === "at_least" ? `at_least ${gate.n ?? "?"}` : GATE_WORD[gate.op] ?? gate.op;
  const inner = (gate.inputs ?? []).map((i) => inputText(i, `${indent}  `)).join(",\n");
  return `${indent}${head} (\n${inner}\n${indent})`;
}

/** Suggest a block key from its name: lower snake case that matches the key pattern. */
export function suggestBlockKey(name: string): string {
  let key = name.toLowerCase().normalize("NFKD").replace(/[^a-z0-9]+/g, "_").replace(/^_+|_+$/g, "");
  if (!/^[a-z]/.test(key)) key = `block_${key}`;
  if (key.length < 2) key = `${key}_block`;
  return key.slice(0, 63).replace(/_+$/, "");
}
