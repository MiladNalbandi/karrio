export class RuleEngineError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "RuleEngineError";
  }
}

export class ExpressionError extends RuleEngineError {
  readonly position: number;
  constructor(message: string, position: number) {
    super(`${message} at position ${position}`);
    this.name = "ExpressionError";
    this.position = position;
  }
}
