"""Engine errors (mirror packages/rule-engine/src/errors.ts)."""


class RuleEngineError(Exception):
    """Raised when a rule cannot be evaluated."""


class ExpressionError(RuleEngineError):
    """Raised when a computed-field expression cannot be parsed or evaluated."""

    def __init__(self, message: str, position: int):
        super().__init__(f"{message} at position {position}")
        self.position = position
