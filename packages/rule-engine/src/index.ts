export * from "./types.ts";
export { RuleEngineError, ExpressionError } from "./errors.ts";
export { parseExpression, evaluateExpression, variablesOf, type Expr } from "./expression.ts";
export { toKg, toCm, toCanonical, WEIGHT_UNITS, DIMENSION_UNITS } from "./units.ts";
export { compare, OPERATORS } from "./compare.ts";
export { normalizeParcel } from "./context.ts";
export { evaluate, computeFields, type EvaluateOptions } from "./evaluate.ts";
export { validateRule, validateBlock, BLOCK_KEY_PATTERN, type ValidateOptions } from "./validate.ts";

/** Extension point (out of scope for v1): call `evaluate` during shipment purchase to filter rates. */
export {
  ruleToGraph,
  graphToRule,
  tracedEdges,
  nextNodeId,
  edgeId,
  START_NODE_ID,
  type FlowGraph,
  type FlowNode,
  type FlowEdge,
  type FlowKind,
  type GraphIssue,
  type RuleMeta,
  type SourceHandle,
  type TargetHandle,
  type ConditionData,
  type GateData,
  type CustomData,
  type ActionData,
  type GraphToRuleResult,
} from "./graph.ts";
export { runBlock, runBlockTests, gateText, suggestBlockKey, type BlockRun, type BlockTestCase, type BlockTestResult } from "./block.ts";
export { formatRule, parseRuleText, ruleChecks, offsetToLineColumn, apiExample, type Check, type CheckStatus, type JsonSyntaxError, type ParseRuleResult } from "./code.ts";
