"""Safe arithmetic language for computed fields (mirror expression.ts).

Recursive-descent parser producing an AST. Nothing is ever passed to ``eval``.
Grammar: expr := term (('+'|'-') term)* ; term := unary (('*'|'/') unary)* ;
unary := ('-'|'+') unary | primary ; primary := number | name | fn '(' args ')' | '(' expr ')'.
"""

import math
import re
import typing
from dataclasses import dataclass

from karrio.server.rule_builder.engine.errors import ExpressionError

MAX_LENGTH = 1000
MAX_DEPTH = 64
FUNCTIONS = frozenset({"min", "max", "round"})

_NUMBER = re.compile(r"(?:\d+\.?\d*|\.\d+)")
_IDENT = re.compile(r"[A-Za-z_][A-Za-z0-9_]*")


@dataclass(frozen=True)
class Num:
    value: float


@dataclass(frozen=True)
class Var:
    name: str


@dataclass(frozen=True)
class Neg:
    arg: "Expr"


@dataclass(frozen=True)
class Bin:
    op: str
    left: "Expr"
    right: "Expr"


@dataclass(frozen=True)
class Call:
    fn: str
    args: typing.Tuple["Expr", ...]


Expr = typing.Union[Num, Var, Neg, Bin, Call]


@dataclass(frozen=True)
class _Tok:
    t: str  # num | id | op | end
    v: typing.Any
    p: int


def _tokenize(src: str) -> typing.List[_Tok]:
    out: typing.List[_Tok] = []
    i = 0
    while i < len(src):
        c = src[i]
        if c.isspace():
            i += 1
            continue
        if c.isdigit() or c == ".":
            m = _NUMBER.match(src, i)
            if not m:
                raise ExpressionError("Invalid number", i)
            out.append(_Tok("num", float(m.group(0)), i))
            i = m.end()
            continue
        if c.isalpha() or c == "_":
            m = _IDENT.match(src, i)
            if m:
                out.append(_Tok("id", m.group(0), i))
                i = m.end()
                continue
        if c in "+-*/(),":
            out.append(_Tok("op", c, i))
            i += 1
            continue
        raise ExpressionError(f'Unexpected character "{c}"', i)
    out.append(_Tok("end", None, len(src)))
    return out


class _Parser:
    def __init__(self, src: str):
        self.toks = _tokenize(src)
        self.pos = 0
        self.depth = 0

    def peek(self) -> _Tok:
        return self.toks[self.pos]

    def is_op(self, v: str) -> bool:
        k = self.peek()
        return k.t == "op" and k.v == v

    def expect(self, v: str) -> None:
        if not self.is_op(v):
            raise ExpressionError(f'Expected "{v}"', self.peek().p)
        self.pos += 1

    def expr(self) -> Expr:
        self.depth += 1
        if self.depth > MAX_DEPTH:
            raise ExpressionError("Expression nested too deeply", self.peek().p)
        left = self.term()
        while self.is_op("+") or self.is_op("-"):
            op = self.toks[self.pos].v
            self.pos += 1
            left = Bin(op, left, self.term())
        self.depth -= 1
        return left

    def term(self) -> Expr:
        left = self.unary()
        while self.is_op("*") or self.is_op("/"):
            op = self.toks[self.pos].v
            self.pos += 1
            left = Bin(op, left, self.unary())
        return left

    def unary(self) -> Expr:
        if self.is_op("-"):
            self.pos += 1
            return Neg(self.unary())
        if self.is_op("+"):
            self.pos += 1
            return self.unary()
        return self.primary()

    def primary(self) -> Expr:
        k = self.peek()
        if k.t == "num":
            self.pos += 1
            return Num(k.v)
        if k.t == "id":
            self.pos += 1
            if self.is_op("("):
                if k.v not in FUNCTIONS:
                    raise ExpressionError(f'Unknown function "{k.v}"', k.p)
                self.pos += 1
                args: typing.List[Expr] = []
                if not self.is_op(")"):
                    args.append(self.expr())
                    while self.is_op(","):
                        self.pos += 1
                        args.append(self.expr())
                self.expect(")")
                bad = (len(args) < 1 or len(args) > 2) if k.v == "round" else len(args) < 1
                if bad:
                    raise ExpressionError(f"Wrong number of arguments for {k.v}()", k.p)
                return Call(k.v, tuple(args))
            return Var(k.v)
        if self.is_op("("):
            self.pos += 1
            e = self.expr()
            self.expect(")")
            return e
        if k.t == "end":
            raise ExpressionError("Unexpected end of expression", k.p)
        raise ExpressionError(f'Unexpected token "{k.v}"', k.p)


def parse_expression(src: typing.Any) -> Expr:
    """Parse ``src`` into an AST. Raises ExpressionError on bad input."""
    if not isinstance(src, str) or src.strip() == "":
        raise ExpressionError("Empty expression", 0)
    if len(src) > MAX_LENGTH:
        raise ExpressionError("Expression too long", MAX_LENGTH)
    p = _Parser(src)
    ast = p.expr()
    if p.peek().t != "end":
        raise ExpressionError(f'Unexpected token "{p.peek().v}"', p.peek().p)
    return ast


def variables_of(ast: Expr, acc: typing.Optional[typing.Set[str]] = None) -> typing.Set[str]:
    acc = set() if acc is None else acc
    if isinstance(ast, Var):
        acc.add(ast.name)
    elif isinstance(ast, Neg):
        variables_of(ast.arg, acc)
    elif isinstance(ast, Bin):
        variables_of(ast.left, acc)
        variables_of(ast.right, acc)
    elif isinstance(ast, Call):
        for a in ast.args:
            variables_of(a, acc)
    return acc


def round_half_away_from_zero(x: float, digits: float = 0) -> float:
    f = 10 ** digits
    return math.copysign(1, x) * math.floor(abs(x) * f + 0.5) / f if x != 0 else 0.0


def evaluate_expression(ast: Expr, variables: typing.Mapping[str, float]) -> float:
    """Evaluate an AST. Missing variables and division by zero raise ExpressionError."""
    if isinstance(ast, Num):
        return ast.value
    if isinstance(ast, Var):
        v = variables.get(ast.name)
        if not isinstance(v, (int, float)) or isinstance(v, bool) or not math.isfinite(v):
            raise ExpressionError(f'Unknown or missing variable "{ast.name}"', 0)
        return float(v)
    if isinstance(ast, Neg):
        return -evaluate_expression(ast.arg, variables)
    if isinstance(ast, Bin):
        left = evaluate_expression(ast.left, variables)
        right = evaluate_expression(ast.right, variables)
        if ast.op == "+":
            return left + right
        if ast.op == "-":
            return left - right
        if ast.op == "*":
            return left * right
        if right == 0:
            raise ExpressionError("Division by zero", 0)
        return left / right
    if isinstance(ast, Call):
        a = [evaluate_expression(x, variables) for x in ast.args]
        if ast.fn == "min":
            return min(a)
        if ast.fn == "max":
            return max(a)
        return round_half_away_from_zero(a[0], a[1] if len(a) > 1 else 0)
    raise ExpressionError("Unknown expression node", 0)
