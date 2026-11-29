/**
 * In-memory fake of the /v1/rule-builder REST API, persisted to localStorage so
 * a page reload keeps saved rules. It mirrors the server contract used by
 * packages/hooks/rule-builder.ts: list/create/get/patch/delete rules (PATCH bumps
 * the version and records a RuleVersion), versions, validate, evaluate and
 * custom blocks (409 when a rule still uses a block).
 */
import { evaluate, validateBlock, validateRule, type CustomBlock, type Rule } from "@karrio/rule-engine";

const STORE_KEY = "rb-e2e-store";
const CARRIERS = ["dhl_express", "dhl", "ups", "fedex"];

interface RuleRow { id: string; name: string; priority: number; is_active: boolean; version: number; test_mode: boolean; rule: Rule; created_at: string; updated_at: string; object_type: string }
interface VersionRow { id: string; rule_id: string; version: number; message: string; rule: Rule; created_at: string }
interface BlockRow { id: string; key: string; name: string; test_mode: boolean; block: CustomBlock; created_at: string; updated_at: string }
interface Store { seq: number; rules: RuleRow[]; versions: VersionRow[]; blocks: BlockRow[] }

export const SEED_BLOCK: CustomBlock = {
  $schema: "karrio.block/v1", key: "fragile_oversized", name: "Fragile & oversized",
  logic: { type: "gate", op: "and", inputs: [{ field: "options.fragile", op: "eq", value: true }, { field: "parcel.length", op: "gt", value: 120 }] },
} as CustomBlock;

function now() { return new Date().toISOString(); }
function seed(): Store {
  return { seq: 1, rules: [], versions: [], blocks: [{ id: "rbb_1", key: SEED_BLOCK.key, name: SEED_BLOCK.name, test_mode: false, block: SEED_BLOCK, created_at: now(), updated_at: now() }] };
}
function load(): Store {
  try { const raw = localStorage.getItem(STORE_KEY); if (raw) return JSON.parse(raw); } catch { /* fall through */ }
  return seed();
}
function save(s: Store) { try { localStorage.setItem(STORE_KEY, JSON.stringify(s)); } catch { /* ignore */ } }

export class HttpError extends Error {
  constructor(public status: number, public data: unknown) { super(`Request failed with status code ${status}`); }
}

const blockMap = (s: Store) => Object.fromEntries(s.blocks.map((b) => [b.key, b.block]));
function usesBlock(node: any, key: string): boolean {
  if (!node || typeof node !== "object") return false;
  if (node.type === "custom" && node.ref === key) return true;
  if (node.ref === key && !node.type) return true;
  return Object.values(node).some((v) => (Array.isArray(v) ? v.some((x) => usesBlock(x, key)) : usesBlock(v, key)));
}
function checkRule(s: Store, rule: unknown) {
  const res = validateRule(rule, { blocks: blockMap(s), connectedCarriers: CARRIERS });
  if (res.errors.length) throw new HttpError(400, res);
  return res;
}

export interface Call { method: string; url: string; body?: any; status: number }
export const calls: Call[] = [];
(window as any).__rbCalls = calls;
(window as any).__rbApi = (method: string, url: string, body?: unknown) => handle(method, url, body).then(() => 200, (e) => (e instanceof HttpError ? e.status : 500));

export async function handle(method: string, url: string, body: any): Promise<unknown> {
  const s = load();
  const [path] = url.split("?");
  const parts = path.replace(/^\/v1\/rule-builder\/?/, "").split("/").filter(Boolean);
  const call: Call = { method, url: path, body, status: 200 };
  calls.push(call);
  try {
    const out = route(s, method, parts, body ?? {});
    save(s);
    return out;
  } catch (e) {
    call.status = e instanceof HttpError ? e.status : 500;
    throw e;
  }
}

function route(s: Store, method: string, [res, id, sub]: string[], body: any): unknown {
  if (res === "rules" && id === "validate" && method === "post") {
    return validateRule(body.rule, { blocks: blockMap(s), connectedCarriers: CARRIERS });
  }
  if (res === "rules" && !id) {
    if (method === "get") return { results: s.rules };
    if (method === "post") {
      const rule = body.rule as Rule;
      checkRule(s, rule);
      const row: RuleRow = { id: `rbr_${s.seq++}`, object_type: "rule", name: rule.name, priority: rule.priority ?? 1, is_active: rule.is_active ?? true, version: 1, test_mode: false, rule, created_at: now(), updated_at: now() };
      s.rules.push(row);
      s.versions.push({ id: `rbv_${s.seq++}`, rule_id: row.id, version: 1, message: body.message ?? "", rule, created_at: now() });
      return row;
    }
  }
  if (res === "rules" && id) {
    const row = s.rules.find((r) => r.id === id);
    if (!row) throw new HttpError(404, { detail: "Not found." });
    if (sub === "versions") return { results: s.versions.filter((v) => v.rule_id === id).sort((a, b) => b.version - a.version) };
    if (sub === "evaluate") return evaluate(row.rule, body, { blocks: blockMap(s) });
    if (method === "get") return row;
    if (method === "delete") { s.rules = s.rules.filter((r) => r.id !== id); s.versions = s.versions.filter((v) => v.rule_id !== id); return {}; }
    if (method === "patch") {
      const rule: Rule = { ...(body.rule ?? row.rule) };
      for (const k of ["name", "priority", "is_active"] as const) if (k in body) (rule as any)[k] = body[k];
      checkRule(s, rule);
      Object.assign(row, { rule, name: rule.name, priority: rule.priority ?? row.priority, is_active: rule.is_active ?? row.is_active, version: row.version + 1, updated_at: now() });
      s.versions.push({ id: `rbv_${s.seq++}`, rule_id: id, version: row.version, message: body.message ?? "", rule, created_at: now() });
      return row;
    }
  }
  if (res === "blocks" && !id) {
    if (method === "get") return { results: s.blocks };
    if (method === "post") {
      const block = body.block as CustomBlock;
      const v = validateBlock(block, { blocks: blockMap(s) });
      if (v.errors.length) throw new HttpError(400, v);
      if (s.blocks.some((b) => b.key === block.key)) throw new HttpError(400, { errors: [{ path: "$.key", message: "Key already used" }], warnings: [] });
      const row: BlockRow = { id: `rbb_${s.seq++}`, key: block.key, name: block.name, test_mode: false, block, created_at: now(), updated_at: now() };
      s.blocks.push(row);
      return row;
    }
  }
  if (res === "blocks" && id) {
    const row = s.blocks.find((b) => b.key === id);
    if (!row) throw new HttpError(404, { detail: "Not found." });
    if (method === "get") return row;
    if (method === "patch") {
      const v = validateBlock(body.block, { blocks: blockMap(s) });
      if (v.errors.length) throw new HttpError(400, v);
      Object.assign(row, { block: body.block, name: body.block.name, updated_at: now() });
      return row;
    }
    if (method === "delete") {
      if (s.rules.some((r) => usesBlock(r.rule.root, id))) throw new HttpError(409, { detail: `Block "${id}" is used by a rule.` });
      s.blocks = s.blocks.filter((b) => b.key !== id);
      return {};
    }
  }
  throw new HttpError(404, { detail: `No route ${method} ${res}/${id ?? ""}` });
}
