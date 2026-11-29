import type { CustomBlock, Issue, Test, ValidationResult } from "./types.ts";
import { OPERATORS } from "./compare.ts";
import { parseExpression, variablesOf } from "./expression.ts";
import { DIMENSION_UNITS, WEIGHT_UNITS } from "./units.ts";
import { ExpressionError } from "./errors.ts";

export const BLOCK_KEY_PATTERN = /^[a-z][a-z0-9_]{1,62}$/;
const GATE_OPS = ["and", "or", "not", "at_least"];
const ACTION_DOS = ["use_service", "select", "block_service"];
const STRATEGIES = ["cheapest", "fastest"];
const UNITS: readonly string[] = [...WEIGHT_UNITS, ...DIMENSION_UNITS];
const PARCEL_VARS = ["weight", "length", "width", "depth", "height", "quantity", "declared_value"];

export interface ValidateOptions {
  /** Known custom blocks; refs to unknown keys are errors. */
  blocks?: Record<string, CustomBlock> | CustomBlock[];
  /** Carriers connected for the org; when given, unknown action carriers are warnings. */
  connectedCarriers?: string[];
}

const isObj = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null && !Array.isArray(v);
const isStr = (v: unknown): v is string => typeof v === "string" && v.length > 0;

class Collector {
  errors: Issue[] = [];
  warnings: Issue[] = [];
  err(path: string, message: string) { this.errors.push({ path, message }); }
  warn(path: string, message: string) { this.warnings.push({ path, message }); }
}

/** Validate a `karrio.rule/v1` document. Never throws on bad input. */
export function validateRule(input: unknown, opts: ValidateOptions = {}): ValidationResult {
  const c = new Collector();
  const blocks = toMap(opts.blocks);
  if (!isObj(input)) { c.err("$", "Rule must be an object"); return result(c); }
  if (input.$schema !== "karrio.rule/v1") c.err("$.$schema", `Must be "karrio.rule/v1"`);
  if (!isStr(input.id)) c.err("$.id", "Required string");
  if (!isStr(input.name)) c.err("$.name", "Required string");
  if (input.priority !== undefined && !Number.isInteger(input.priority)) c.err("$.priority", "Must be an integer");
  if (input.is_active !== undefined && typeof input.is_active !== "boolean") c.err("$.is_active", "Must be a boolean");
  if (input.units !== undefined) {
    if (!isObj(input.units)) c.err("$.units", "Must be an object");
    else {
      if (input.units.weight !== undefined && !(WEIGHT_UNITS as string[]).includes(input.units.weight as string)) c.err("$.units.weight", `Must be one of ${WEIGHT_UNITS.join(", ")}`);
      if (input.units.dimension !== undefined && !(DIMENSION_UNITS as string[]).includes(input.units.dimension as string)) c.err("$.units.dimension", `Must be one of ${DIMENSION_UNITS.join(", ")}`);
    }
  }
  const ids = new Map<string, string>();
  const onPath = new Set<object>();
  const walk = (node: unknown, path: string): void => {
    if (!isObj(node)) { c.err(path, "Node must be an object"); return; }
    if (onPath.has(node)) { c.err(path, "Cycle detected"); return; }
    onPath.add(node);
    checkId(node.id, path, ids, c, true);
    switch (node.type) {
      case "action": checkAction(node, path, c, opts.connectedCarriers); break;
      case "condition": checkTest(node.test, `${path}.test`, c); break;
      case "gate": checkGate(node, path, c, ids, blocks, onPath); break;
      case "custom": checkRef(node.ref, `${path}.ref`, c, blocks); break;
      default: c.err(`${path}.type`, `Must be one of condition, gate, custom, action`);
    }
    if (node.type === "condition" || node.type === "gate" || node.type === "custom") {
      for (const exit of ["yes", "no"] as const) {
        if (node[exit] === undefined) c.err(`${path}.${exit}`, `Missing "${exit}" exit`);
        else walk(node[exit], `${path}.${exit}`);
      }
    }
    onPath.delete(node);
  };
  if (input.root === undefined) c.err("$.root", "Required");
  else walk(input.root, "$.root");
  return result(c);
}

/** Validate a `karrio.block/v1` document. */
export function validateBlock(input: unknown, opts: Pick<ValidateOptions, "blocks"> = {}): ValidationResult {
  const c = new Collector();
  if (!isObj(input)) { c.err("$", "Block must be an object"); return result(c); }
  if (input.$schema !== "karrio.block/v1") c.err("$.$schema", `Must be "karrio.block/v1"`);
  if (typeof input.key !== "string" || !BLOCK_KEY_PATTERN.test(input.key)) c.err("$.key", `Must match ${BLOCK_KEY_PATTERN.source}`);
  if (!isStr(input.name)) c.err("$.name", "Required string");
  const known = new Set(PARCEL_VARS);
  if (input.computed !== undefined) {
    if (!Array.isArray(input.computed)) c.err("$.computed", "Must be a list");
    else input.computed.forEach((f, i) => {
      const p = `$.computed[${i}]`;
      if (!isObj(f)) { c.err(p, "Must be an object"); return; }
      if (typeof f.key !== "string" || !BLOCK_KEY_PATTERN.test(f.key)) c.err(`${p}.key`, `Must match ${BLOCK_KEY_PATTERN.source}`);
      else if (known.has(f.key)) c.err(`${p}.key`, `Duplicate or reserved field "${f.key}"`);
      if (f.unit !== undefined && !UNITS.includes(f.unit as string)) c.err(`${p}.unit`, `Unknown unit "${String(f.unit)}"`);
      if (typeof f.expr !== "string") c.err(`${p}.expr`, "Required string");
      else {
        try {
          for (const v of Array.from(variablesOf(parseExpression(f.expr)))) if (!known.has(v)) c.err(`${p}.expr`, `Unknown variable "${v}"`);
        } catch (e) {
          c.err(`${p}.expr`, e instanceof ExpressionError ? e.message : String(e));
        }
      }
      if (typeof f.key === "string") known.add(f.key);
    });
  }
  const blocks = toMap(opts.blocks);
  if (!isObj(input.logic) || input.logic.type !== "gate") c.err("$.logic", "Must be a gate");
  else checkGate(input.logic, "$.logic", c, new Map(), blocks, new Set(), input.key as string);
  if (input.tests !== undefined) {
    if (!Array.isArray(input.tests)) c.err("$.tests", "Must be a list");
    else input.tests.forEach((t, i) => {
      const p = `$.tests[${i}]`;
      if (!isObj(t)) { c.err(p, "Must be an object"); return; }
      if (!isStr(t.name)) c.err(`${p}.name`, "Required string");
      if (!isObj(t.ctx) || !isObj(t.ctx.parcel)) c.err(`${p}.ctx`, "Must be an object with a parcel");
      if (t.expect !== undefined && typeof t.expect !== "boolean") c.err(`${p}.expect`, "Must be true or false");
    });
  }
  return result(c);
}

function toMap(b: ValidateOptions["blocks"]): Record<string, CustomBlock> | undefined {
  if (!b) return undefined;
  return Array.isArray(b) ? Object.fromEntries(b.map((x) => [x.key, x])) : b;
}

function result(c: Collector): ValidationResult {
  return { errors: c.errors, warnings: c.warnings };
}

function checkId(id: unknown, path: string, ids: Map<string, string>, c: Collector, required: boolean): void {
  if (id === undefined && !required) return;
  if (!isStr(id)) { c.err(`${path}.id`, "Required string"); return; }
  const prev = ids.get(id);
  if (prev) c.err(`${path}.id`, `Duplicate id "${id}" (also at ${prev})`);
  else ids.set(id, path);
}

function checkTest(t: unknown, path: string, c: Collector): void {
  if (!isObj(t)) { c.err(path, "Test must be an object"); return; }
  if (!isStr(t.field)) c.err(`${path}.field`, "Required string");
  if (!OPERATORS.includes(t.op as Test["op"])) { c.err(`${path}.op`, `Must be one of ${OPERATORS.join(", ")}`); return; }
  if (t.unit !== undefined && !UNITS.includes(t.unit as string)) c.err(`${path}.unit`, `Unknown unit "${String(t.unit)}"`);
  const v = t.value;
  const scalar = (x: unknown) => ["string", "number", "boolean"].includes(typeof x);
  if (t.op === "in" || t.op === "not_in") {
    if (!Array.isArray(v) || !v.every(scalar)) c.err(`${path}.value`, "Must be a list of values");
  } else if (t.op === "between") {
    if (!Array.isArray(v) || v.length !== 2 || !v.every((x) => typeof x === "number")) c.err(`${path}.value`, "Must be [min, max] numbers");
    else if ((v[0] as number) > (v[1] as number)) c.err(`${path}.value`, "min must be <= max");
  } else if (["gt", "gte", "lt", "lte"].includes(t.op as string)) {
    if (typeof v !== "number") c.err(`${path}.value`, "Must be a number");
  } else if (!scalar(v)) c.err(`${path}.value`, "Must be a string, number or boolean");
}

function checkRef(ref: unknown, path: string, c: Collector, blocks?: Record<string, CustomBlock>, self?: string): void {
  if (!isStr(ref)) { c.err(path, "Required string"); return; }
  if (self && ref === self) c.err(path, "A block cannot reference itself");
  else if (blocks && !blocks[ref]) c.err(path, `Unknown custom block "${ref}"`);
}

function checkGate(g: Record<string, unknown>, path: string, c: Collector, ids: Map<string, string>, blocks: Record<string, CustomBlock> | undefined, onPath: Set<object>, self?: string): void {
  if (!GATE_OPS.includes(g.op as string)) c.err(`${path}.op`, `Must be one of ${GATE_OPS.join(", ")}`);
  if (!Array.isArray(g.inputs) || g.inputs.length === 0) { c.err(`${path}.inputs`, "Must be a non-empty list"); return; }
  const inputs = g.inputs as unknown[];
  if (g.op === "not" && inputs.length !== 1) c.err(`${path}.inputs`, `"not" takes exactly one input`);
  if (g.op === "at_least") {
    if (!Number.isInteger(g.n) || (g.n as number) < 1 || (g.n as number) > inputs.length) c.err(`${path}.n`, `Must be an integer with 1 <= n <= ${inputs.length}`);
  } else if (g.n !== undefined) c.err(`${path}.n`, `Only allowed for "at_least"`);
  inputs.forEach((inp, i) => {
    const p = `${path}.inputs[${i}]`;
    if (!isObj(inp)) { c.err(p, "Input must be an object"); return; }
    if (onPath.has(inp)) { c.err(p, "Cycle detected"); return; }
    checkId(inp.id, p, ids, c, false);
    if (inp.type === "gate") {
      onPath.add(inp);
      checkGate(inp, p, c, ids, blocks, onPath, self);
      onPath.delete(inp);
    } else if (inp.type === "custom") checkRef(inp.ref, `${p}.ref`, c, blocks, self);
    else if (inp.type === undefined || inp.type === "test") checkTest(inp, p, c);
    else c.err(`${p}.type`, "Must be test, gate or custom");
  });
}

function checkAction(a: Record<string, unknown>, path: string, c: Collector, carriers?: string[]): void {
  if (!ACTION_DOS.includes(a.do as string)) { c.err(`${path}.do`, `Must be one of ${ACTION_DOS.join(", ")}`); return; }
  if (a.strategy !== undefined && !STRATEGIES.includes(a.strategy as string)) c.err(`${path}.strategy`, `Must be one of ${STRATEGIES.join(", ")}`);
  if (a.do === "use_service" && !isStr(a.carrier)) c.err(`${path}.carrier`, `"use_service" needs a carrier`);
  if (a.do === "block_service" && !isStr(a.carrier)) c.err(`${path}.carrier`, `"block_service" needs a carrier`);
  if (a.do === "select" && a.strategy === undefined) c.err(`${path}.strategy`, `"select" needs a strategy`);
  if (carriers && isStr(a.carrier) && !carriers.includes(a.carrier)) c.warn(`${path}.carrier`, `Carrier "${a.carrier}" is not connected for this organization`);
}

