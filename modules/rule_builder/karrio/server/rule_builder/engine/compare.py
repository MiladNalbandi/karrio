"""The 9 comparison operators (mirror compare.ts, incl. JS strict equality)."""

import math
import typing

from karrio.server.rule_builder.engine.errors import RuleEngineError

OPERATORS = ("eq", "neq", "gt", "gte", "lt", "lte", "in", "not_in", "between")


def is_number(v: typing.Any) -> bool:
    return isinstance(v, (int, float)) and not isinstance(v, bool)


def strict_eq(a: typing.Any, b: typing.Any) -> bool:
    """JavaScript ``===`` for JSON scalars: no bool/number coercion."""
    if is_number(a) and is_number(b):
        return a == b
    if isinstance(a, bool) or isinstance(b, bool):
        return isinstance(a, bool) and isinstance(b, bool) and a == b
    if isinstance(a, str) and isinstance(b, str):
        return a == b
    return a is b


def _num(v: typing.Any) -> float:
    return float(v) if is_number(v) else math.nan


def _list(v: typing.Any, op: str) -> list:
    if not isinstance(v, list):
        raise RuleEngineError(f'Operator "{op}" needs a list value')
    return v


def _includes(items: list, x: typing.Any) -> bool:
    return any(strict_eq(i, x) for i in items)


def compare(actual: typing.Any, op: str, expected: typing.Any) -> bool:
    """A missing actual value (None) never matches, for every operator."""
    if actual is None:
        return False
    if op == "eq":
        return strict_eq(actual, expected)
    if op == "neq":
        return not strict_eq(actual, expected)
    if op == "gt":
        return _num(actual) > _num(expected)
    if op == "gte":
        return _num(actual) >= _num(expected)
    if op == "lt":
        return _num(actual) < _num(expected)
    if op == "lte":
        return _num(actual) <= _num(expected)
    if op == "in":
        return _includes(_list(expected, op), actual)
    if op == "not_in":
        return not _includes(_list(expected, op), actual)
    if op == "between":
        values = _list(expected, op)
        if len(values) != 2:
            raise RuleEngineError('"between" needs [min, max]')
        a = _num(actual)
        return _num(values[0]) <= a <= _num(values[1])
    raise RuleEngineError(f'Unknown operator "{op}"')
