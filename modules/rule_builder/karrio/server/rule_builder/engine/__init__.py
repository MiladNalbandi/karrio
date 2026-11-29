"""Pure-Python rule engine. Must agree with packages/rule-engine (shared fixtures)."""

from karrio.server.rule_builder.engine.errors import ExpressionError, RuleEngineError
from karrio.server.rule_builder.engine.expression import evaluate_expression, parse_expression, variables_of
from karrio.server.rule_builder.engine.compare import OPERATORS, compare
from karrio.server.rule_builder.engine.context import normalize_parcel
from karrio.server.rule_builder.engine.evaluate import compute_fields, evaluate
from karrio.server.rule_builder.engine.validate import BLOCK_KEY_PATTERN, validate_block, validate_rule

__all__ = [
    "ExpressionError", "RuleEngineError", "evaluate_expression", "parse_expression", "variables_of",
    "OPERATORS", "compare", "normalize_parcel", "compute_fields", "evaluate",
    "BLOCK_KEY_PATTERN", "validate_block", "validate_rule",
]
