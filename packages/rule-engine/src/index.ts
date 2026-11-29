export * from "./types.ts";
export { RuleEngineError, ExpressionError } from "./errors.ts";
export { parseExpression, evaluateExpression, variablesOf, type Expr } from "./expression.ts";
export { toKg, toCm, toCanonical, WEIGHT_UNITS, DIMENSION_UNITS } from "./units.ts";
export { compare, OPERATORS } from "./compare.ts";
export { normalizeParcel } from "./context.ts";
export { evaluate, computeFields, type EvaluateOptions } from "./evaluate.ts";
export { validateRule, validateBlock, BLOCK_KEY_PATTERN, type ValidateOptions } from "./validate.ts";

/** Extension point (out of scope for v1): call `evaluate` during shipment purchase to filter rates. */
