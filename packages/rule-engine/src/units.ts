import type { DimensionUnit, Unit, WeightUnit } from "./types.ts";
import { RuleEngineError } from "./errors.ts";

const TO_KG: Record<WeightUnit, number> = { kg: 1, g: 0.001, lb: 0.45359237, oz: 0.028349523125 };
const TO_CM: Record<DimensionUnit, number> = { cm: 1, mm: 0.1, in: 2.54 };

export const WEIGHT_UNITS = Object.keys(TO_KG) as WeightUnit[];
export const DIMENSION_UNITS = Object.keys(TO_CM) as DimensionUnit[];

export function isWeightUnit(u: unknown): u is WeightUnit {
  return typeof u === "string" && u in TO_KG;
}
export function isDimensionUnit(u: unknown): u is DimensionUnit {
  return typeof u === "string" && u in TO_CM;
}

/** Round away float noise so both engines produce identical numbers. */
function clean(n: number): number {
  return Math.round(n * 1e9) / 1e9;
}

export function toKg(value: number, unit: WeightUnit = "kg"): number {
  return clean(value * TO_KG[unit]);
}
export function toCm(value: number, unit: DimensionUnit = "cm"): number {
  return clean(value * TO_CM[unit]);
}

/** Convert a value expressed in `unit` to the canonical unit (kg or cm). */
export function toCanonical(value: number, unit: Unit): number {
  if (isWeightUnit(unit)) return toKg(value, unit);
  if (isDimensionUnit(unit)) return toCm(value, unit);
  throw new RuleEngineError(`Unknown unit "${unit}"`);
}

export const WEIGHT_FIELDS = new Set(["weight"]);
export const DIMENSION_FIELDS = new Set(["length", "width", "depth"]);
