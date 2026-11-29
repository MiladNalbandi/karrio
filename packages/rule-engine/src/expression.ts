import { ExpressionError } from "./errors.ts";

/** AST of the computed-field arithmetic language. */
export type Expr =
  | { kind: "num"; value: number }
  | { kind: "var"; name: string }
  | { kind: "neg"; arg: Expr }
  | { kind: "bin"; op: "+" | "-" | "*" | "/"; left: Expr; right: Expr }
  | { kind: "call"; fn: FnName; args: Expr[] };

export type FnName = "min" | "max" | "round";
const FUNCTIONS: ReadonlySet<string> = new Set<FnName>(["min", "max", "round"]);

type Token =
  | { t: "num"; v: number; p: number }
  | { t: "id"; v: string; p: number }
  | { t: "op"; v: string; p: number }
  | { t: "end"; p: number };

function tokenize(src: string): Token[] {
  const out: Token[] = [];
  let i = 0;
  while (i < src.length) {
    const c = src[i]!;
    if (/\s/.test(c)) { i++; continue; }
    if (/[0-9.]/.test(c)) {
      const m = /^(?:\d+\.?\d*|\.\d+)/.exec(src.slice(i));
      if (!m) throw new ExpressionError(`Invalid number`, i);
      out.push({ t: "num", v: Number(m[0]), p: i });
      i += m[0].length;
      continue;
    }
    if (/[A-Za-z_]/.test(c)) {
      const m = /^[A-Za-z_][A-Za-z0-9_]*/.exec(src.slice(i))!;
      out.push({ t: "id", v: m[0], p: i });
      i += m[0].length;
      continue;
    }
    if ("+-*/(),".includes(c)) { out.push({ t: "op", v: c, p: i }); i++; continue; }
    throw new ExpressionError(`Unexpected character "${c}"`, i);
  }
  out.push({ t: "end", p: src.length });
  return out;
}

/** Parse an expression into an AST. Throws ExpressionError on bad input. Never evaluates code. */
export function parseExpression(src: string): Expr {
  if (typeof src !== "string" || src.trim() === "") throw new ExpressionError("Empty expression", 0);
  if (src.length > 1000) throw new ExpressionError("Expression too long", 1000);
  const toks = tokenize(src);
  let pos = 0;
  const peek = () => toks[pos]!;
  const isOp = (v: string) => { const k = peek(); return k.t === "op" && k.v === v; };
  const expect = (v: string) => {
    if (!isOp(v)) throw new ExpressionError(`Expected "${v}"`, peek().p);
    pos++;
  };

  let depth = 0;
  function expr(): Expr {
    if (++depth > 64) throw new ExpressionError("Expression nested too deeply", peek().p);
    let left = term();
    while (isOp("+") || isOp("-")) {
      const op = (toks[pos++] as { v: "+" | "-" }).v;
      left = { kind: "bin", op, left, right: term() };
    }
    depth--;
    return left;
  }
  function term(): Expr {
    let left = unary();
    while (isOp("*") || isOp("/")) {
      const op = (toks[pos++] as { v: "*" | "/" }).v;
      left = { kind: "bin", op, left, right: unary() };
    }
    return left;
  }
  function unary(): Expr {
    if (isOp("-")) { pos++; return { kind: "neg", arg: unary() }; }
    if (isOp("+")) { pos++; return unary(); }
    return primary();
  }
  function primary(): Expr {
    const k = peek();
    if (k.t === "num") { pos++; return { kind: "num", value: k.v }; }
    if (k.t === "id") {
      pos++;
      if (isOp("(")) {
        if (!FUNCTIONS.has(k.v)) throw new ExpressionError(`Unknown function "${k.v}"`, k.p);
        pos++;
        const args: Expr[] = [];
        if (!isOp(")")) {
          args.push(expr());
          while (isOp(",")) { pos++; args.push(expr()); }
        }
        expect(")");
        const fn = k.v as FnName;
        if (fn === "round" ? args.length < 1 || args.length > 2 : args.length < 1)
          throw new ExpressionError(`Wrong number of arguments for ${fn}()`, k.p);
        return { kind: "call", fn, args };
      }
      return { kind: "var", name: k.v };
    }
    if (isOp("(")) { pos++; const e = expr(); expect(")"); return e; }
    throw new ExpressionError(k.t === "end" ? "Unexpected end of expression" : `Unexpected token "${k.v}"`, k.p);
  }

  const ast = expr();
  if (peek().t !== "end") throw new ExpressionError(`Unexpected token "${(peek() as { v: string }).v}"`, peek().p);
  return ast;
}

/** Variable names referenced by an AST. */
export function variablesOf(ast: Expr, acc: Set<string> = new Set()): Set<string> {
  switch (ast.kind) {
    case "var": acc.add(ast.name); break;
    case "neg": variablesOf(ast.arg, acc); break;
    case "bin": variablesOf(ast.left, acc); variablesOf(ast.right, acc); break;
    case "call": ast.args.forEach((a) => variablesOf(a, acc)); break;
  }
  return acc;
}

function roundHalfAwayFromZero(x: number, digits: number): number {
  const f = 10 ** digits;
  return (Math.sign(x) * Math.round(Math.abs(x) * f)) / f;
}

/** Evaluate an AST against numeric variables. Missing variables and division by zero throw. */
export function evaluateExpression(ast: Expr, vars: Record<string, number>): number {
  switch (ast.kind) {
    case "num": return ast.value;
    case "var": {
      const v = vars[ast.name];
      if (typeof v !== "number" || !Number.isFinite(v)) throw new ExpressionError(`Unknown or missing variable "${ast.name}"`, 0);
      return v;
    }
    case "neg": return -evaluateExpression(ast.arg, vars);
    case "bin": {
      const l = evaluateExpression(ast.left, vars);
      const r = evaluateExpression(ast.right, vars);
      if (ast.op === "+") return l + r;
      if (ast.op === "-") return l - r;
      if (ast.op === "*") return l * r;
      if (r === 0) throw new ExpressionError("Division by zero", 0);
      return l / r;
    }
    case "call": {
      const a = ast.args.map((x) => evaluateExpression(x, vars));
      if (ast.fn === "min") return Math.min(...a);
      if (ast.fn === "max") return Math.max(...a);
      return roundHalfAwayFromZero(a[0]!, a[1] ?? 0);
    }
  }
}
