import type { Operator, Scalar, TestValue } from "./types.ts";
import { RuleEngineError } from "./errors.ts";

export const OPERATORS: readonly Operator[] = ["eq", "neq", "gt", "gte", "lt", "lte", "in", "not_in", "between"];

/**
 * Compare an actual value against a test value. A missing actual value
 * (undefined / null) never matches, except for `neq` and `not_in`, which also fail:
 * unknown data should not silently route a parcel.
 */
export function compare(actual: unknown, op: Operator, expected: TestValue): boolean {
  if (actual === undefined || actual === null) return false;
  switch (op) {
    case "eq": return actual === expected;
    case "neq": return actual !== expected;
    case "gt": return num(actual) > num(expected);
    case "gte": return num(actual) >= num(expected);
    case "lt": return num(actual) < num(expected);
    case "lte": return num(actual) <= num(expected);
    case "in": return list(expected, op).includes(actual as Scalar);
    case "not_in": return !list(expected, op).includes(actual as Scalar);
    case "between": {
      const [lo, hi] = list(expected, op);
      if (list(expected, op).length !== 2) throw new RuleEngineError(`"between" needs [min, max]`);
      const a = num(actual);
      return a >= num(lo!) && a <= num(hi!);
    }
    default: throw new RuleEngineError(`Unknown operator "${String(op)}"`);
  }
}

function num(v: unknown): number {
  return typeof v === "number" ? v : NaN;
}

function list(v: TestValue, op: Operator): Scalar[] {
  if (!Array.isArray(v)) throw new RuleEngineError(`Operator "${op}" needs a list value`);
  return v;
}
