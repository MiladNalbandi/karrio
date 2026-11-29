import type {
  ActionNode, CustomBlock, EvaluationContext, EvaluationResult, GateExpr, GateInput,
  Node, Rule, Test, TraceEntry, Unit,
} from "./types.ts";
import { RuleEngineError } from "./errors.ts";
import { compare } from "./compare.ts";
import { canonicalValue, fieldUnitKind, normalizeParcel, resolvePath, type NormalizedParcel } from "./context.ts";
import { evaluateExpression, parseExpression } from "./expression.ts";

export interface EvaluateOptions {
  /** Custom blocks available to `custom` nodes, keyed by block key. */
  blocks?: Record<string, CustomBlock> | CustomBlock[];
  /** Hard limit on walked nodes, guards against malformed (cyclic) input. Default 10 000. */
  maxSteps?: number;
}

interface Scope {
  parcel: NormalizedParcel;
  recipient?: object;
  options?: object;
  units: { weight: Unit; dimension: Unit };
  computed: Record<string, { value: number; unit?: Unit }>;
}

interface Walker {
  trace: TraceEntry[];
  blocks: Record<string, CustomBlock>;
  steps: number;
  maxSteps: number;
}

/**
 * Evaluate a rule. Pure: no I/O. Walks the tree from `root`, records each visited
 * node in `trace` and returns the reached action (or null when the rule is inactive).
 * Gate inputs are traced as `<gateId>.<index>` (or their own id); short-circuited
 * inputs do not appear in the trace.
 */
export function evaluate(rule: Rule, ctx: EvaluationContext, opts: EvaluateOptions = {}): EvaluationResult {
  const trace: TraceEntry[] = [];
  if (rule.is_active === false) return { action: null, trace };
  const blocks = Array.isArray(opts.blocks)
    ? Object.fromEntries(opts.blocks.map((b) => [b.key, b]))
    : (opts.blocks ?? {});
  const w: Walker = { trace, blocks, steps: 0, maxSteps: opts.maxSteps ?? 10_000 };
  const scope: Scope = {
    parcel: normalizeParcel(ctx.parcel ?? {}),
    recipient: ctx.recipient,
    options: ctx.options,
    units: { weight: rule.units?.weight ?? "kg", dimension: rule.units?.dimension ?? "cm" },
    computed: {},
  };

  let node: Node = rule.root;
  for (;;) {
    tick(w);
    if (node.type === "action") {
      trace.push({ node: node.id, passed: true });
      return { action: node as ActionNode, trace };
    }
    const passed = evalBranch(node, scope, w);
    trace.push({ node: node.id, passed });
    node = passed ? node.yes : node.no;
    if (!node) throw new RuleEngineError(`Node is missing its ${passed ? "yes" : "no"} exit`);
  }
}

function tick(w: Walker): void {
  if (++w.steps > w.maxSteps) throw new RuleEngineError("Evaluation exceeded the step limit (cycle?)");
}

function evalBranch(node: Exclude<Node, ActionNode>, scope: Scope, w: Walker): boolean {
  switch (node.type) {
    case "condition": return evalTest(node.test, scope);
    case "gate": return evalGate(node, node.id, scope, w);
    case "custom": return evalCustom(node.ref, scope, w);
    default: throw new RuleEngineError(`Unknown node type "${(node as { type: string }).type}"`);
  }
}

function evalTest(test: Test, scope: Scope): boolean {
  const computed = scope.computed[test.field];
  if (computed) {
    return compare(computed.value, test.op, inUnitOf(test.value, test.unit, computed.unit));
  }
  const field = test.field.includes(".") ? test.field : `parcel.${test.field}`;
  const actual = resolvePath(scope, field);
  const kind = fieldUnitKind(field);
  const unit = kind ? (test.unit ?? scope.units[kind]) : undefined;
  return compare(actual, test.op, canonicalValue(test.value, unit));
}

/** Express a test value given in `from` in the computed field's own unit `to`. */
function inUnitOf<T>(value: T, from: Unit | undefined, to: Unit | undefined): T {
  if (!from || !to || from === to) return value;
  const factor = canonicalValue(1, to);
  const conv = (v: unknown) => (typeof v === "number" ? Math.round((canonicalValue(v, from) / factor) * 1e9) / 1e9 : v);
  return (Array.isArray(value) ? value.map(conv) : conv(value)) as T;
}

function evalGate(gate: GateExpr, gid: string, scope: Scope, w: Walker): boolean {
  const inputs = gate.inputs ?? [];
  const run = (i: number): boolean => {
    tick(w);
    const input = inputs[i]!;
    const id = input.id ?? `${gid}.${i}`;
    const passed = evalInput(input, id, scope, w);
    w.trace.push({ node: id, passed });
    return passed;
  };
  switch (gate.op) {
    case "and":
      for (let i = 0; i < inputs.length; i++) if (!run(i)) return false;
      return true;
    case "or":
      for (let i = 0; i < inputs.length; i++) if (run(i)) return true;
      return false;
    case "not":
      if (inputs.length !== 1) throw new RuleEngineError(`"not" gate ${gid} needs exactly one input`);
      return !run(0);
    case "at_least": {
      const n = gate.n ?? 0;
      if (!Number.isInteger(n) || n < 1 || n > inputs.length)
        throw new RuleEngineError(`"at_least" gate ${gid} needs 1 <= n <= ${inputs.length}`);
      let yes = 0;
      for (let i = 0; i < inputs.length; i++) {
        if (run(i)) yes++;
        if (yes >= n) return true;
        if (yes + (inputs.length - i - 1) < n) return false;
      }
      return false;
    }
    default: throw new RuleEngineError(`Unknown gate op "${String(gate.op)}"`);
  }
}

function evalInput(input: GateInput, id: string, scope: Scope, w: Walker): boolean {
  if ("field" in input) return evalTest(input, scope);
  if (input.type === "gate") return evalGate(input, id, scope, w);
  if (input.type === "custom") return evalCustom(input.ref, scope, w);
  throw new RuleEngineError(`Unknown gate input at ${id}`);
}

function evalCustom(ref: string, scope: Scope, w: Walker): boolean {
  const block = w.blocks[ref];
  if (!block) throw new RuleEngineError(`Unknown custom block "${ref}"`);
  const computed = computeFields(block, scope.parcel);
  // Inside a block, values are canonical (kg / cm) unless a test states a unit.
  const inner: Scope = { ...scope, units: { weight: "kg", dimension: "cm" }, computed };
  return evalGate(block.logic, `${ref}`, inner, w);
}

/** Compute a block's derived fields from the normalised parcel (kg / cm). */
export function computeFields(block: CustomBlock, parcel: NormalizedParcel): Record<string, { value: number; unit?: Unit }> {
  const vars: Record<string, number> = {};
  for (const [k, v] of Object.entries(parcel)) if (typeof v === "number") vars[k] = v;
  const out: Record<string, { value: number; unit?: Unit }> = {};
  for (const f of block.computed ?? []) {
    let value: number;
    try {
      value = evaluateExpression(parseExpression(f.expr), vars);
    } catch {
      continue; // missing data -> field absent -> tests on it fail
    }
    vars[f.key] = value;
    out[f.key] = { value, unit: f.unit };
  }
  return out;
}
