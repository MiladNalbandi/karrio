import type { BlockTestCase, EvaluationContext } from "@karrio/rule-engine";

/** Form state of one test parcel in the block builder. Numbers are kept as text while typing. */
export interface TestParcelForm {
  name: string;
  weight: string;
  length: string;
  width: string;
  depth: string;
  packaging_type: string;
  country_code: string;
  fragile: boolean;
  expect: "" | "yes" | "no";
}

export const EMPTY_TEST_PARCEL: TestParcelForm = { name: "Test parcel", weight: "1", length: "30", width: "20", depth: "10", packaging_type: "", country_code: "", fragile: false, expect: "" };

const num = (s: string) => (s.trim() === "" || !Number.isFinite(Number(s)) ? undefined : Number(s));

export function formToCase(f: TestParcelForm): BlockTestCase {
  const parcel: EvaluationContext["parcel"] = { weight_unit: "kg", dimension_unit: "cm" };
  for (const k of ["weight", "length", "width", "depth"] as const) {
    const v = num(f[k]);
    if (v !== undefined) parcel[k] = v;
  }
  if (f.packaging_type.trim()) parcel.packaging_type = f.packaging_type.trim();
  const ctx: EvaluationContext = { parcel, options: { fragile: f.fragile } };
  if (f.country_code.trim()) ctx.recipient = { country_code: f.country_code.trim().toUpperCase() };
  const out: BlockTestCase = { name: f.name.trim() || "Test parcel", ctx };
  if (f.expect) out.expect = f.expect === "yes";
  return out;
}

export function caseToForm(c: BlockTestCase): TestParcelForm {
  const p = c.ctx.parcel ?? {};
  const s = (v: unknown) => (typeof v === "number" ? String(v) : "");
  return {
    name: c.name,
    weight: s(p.weight),
    length: s(p.length),
    width: s(p.width),
    depth: s(p.depth ?? p.height),
    packaging_type: typeof p.packaging_type === "string" ? p.packaging_type : "",
    country_code: typeof c.ctx.recipient?.country_code === "string" ? c.ctx.recipient.country_code : "",
    fragile: c.ctx.options?.fragile === true,
    expect: c.expect === undefined ? "" : c.expect ? "yes" : "no",
  };
}

/** Short label like `3 kg · 130×20×20`. */
export function describeCase(f: TestParcelForm): string {
  const dims = [f.length, f.width, f.depth].filter((x) => x.trim()).join("×");
  return [f.weight.trim() && `${f.weight} kg`, dims, f.fragile && "fragile"].filter(Boolean).join(" · ");
}
