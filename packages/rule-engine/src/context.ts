import type { DimensionUnit, EvaluationContext, Unit, WeightUnit } from "./types.ts";
import { DIMENSION_FIELDS, WEIGHT_FIELDS, isDimensionUnit, isWeightUnit, toCanonical, toCm, toKg } from "./units.ts";

/** Parcel numbers converted to kg / cm. */
export interface NormalizedParcel {
  [key: string]: unknown;
}

export function normalizeParcel(parcel: EvaluationContext["parcel"]): NormalizedParcel {
  const wu: WeightUnit = isWeightUnit(parcel.weight_unit) ? parcel.weight_unit : "kg";
  const du: DimensionUnit = isDimensionUnit(parcel.dimension_unit) ? parcel.dimension_unit : "cm";
  const out: NormalizedParcel = { ...parcel };
  if (out.depth === undefined && parcel.height !== undefined) out.depth = parcel.height;
  for (const f of Array.from(WEIGHT_FIELDS)) if (typeof out[f] === "number") out[f] = toKg(out[f] as number, wu);
  for (const f of Array.from(DIMENSION_FIELDS)) if (typeof out[f] === "number") out[f] = toCm(out[f] as number, du);
  out.weight_unit = "kg";
  out.dimension_unit = "cm";
  return out;
}

/** Unit family of a well-known field path, if any. */
export function fieldUnitKind(field: string): "weight" | "dimension" | null {
  const name = field.startsWith("parcel.") ? field.slice(7) : field;
  if (WEIGHT_FIELDS.has(name)) return "weight";
  if (DIMENSION_FIELDS.has(name)) return "dimension";
  return null;
}

export function resolvePath(ctx: { parcel: NormalizedParcel; recipient?: object; options?: object }, field: string): unknown {
  const [head, ...rest] = field.split(".");
  let cur: unknown = head === "parcel" ? ctx.parcel : head === "recipient" ? ctx.recipient : head === "options" ? ctx.options : undefined;
  for (const k of rest) {
    if (cur === null || typeof cur !== "object") return undefined;
    cur = (cur as Record<string, unknown>)[k];
  }
  return rest.length ? cur : undefined;
}

export function canonicalValue<T>(value: T, unit: Unit | undefined): T {
  if (unit === undefined) return value;
  const conv = (v: unknown) => (typeof v === "number" ? toCanonical(v, unit) : v);
  return (Array.isArray(value) ? value.map(conv) : conv(value)) as T;
}
