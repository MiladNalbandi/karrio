import type { EvaluationContext } from "@karrio/rule-engine";

export interface TestInputs {
  weight: string;
  depth: string;
  length: string;
  width: string;
  quantity: string;
  packaging_type: string;
  country_code: string;
}

export const DEFAULT_TEST_INPUTS: TestInputs = { weight: "7", depth: "40", length: "50", width: "35", quantity: "2", packaging_type: "", country_code: "US" };

/** Build an evaluation context from the form. Empty fields are left out so tests on them fail. */
export function toContext(inputs: TestInputs): EvaluationContext {
  const num = (s: string) => (s.trim() === "" || !Number.isFinite(Number(s)) ? undefined : Number(s));
  const parcel: EvaluationContext["parcel"] = { weight_unit: "kg", dimension_unit: "cm" };
  for (const k of ["weight", "depth", "length", "width", "quantity"] as const) {
    const v = num(inputs[k]);
    if (v !== undefined) parcel[k] = v;
  }
  if (inputs.packaging_type.trim()) parcel.packaging_type = inputs.packaging_type.trim();
  const ctx: EvaluationContext = { parcel };
  if (inputs.country_code.trim()) ctx.recipient = { country_code: inputs.country_code.trim().toUpperCase() };
  return ctx;
}
