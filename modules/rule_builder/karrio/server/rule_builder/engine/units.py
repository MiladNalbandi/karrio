"""Unit conversion to canonical kg / cm (mirror units.ts)."""

import math
import typing

from karrio.server.rule_builder.engine.errors import RuleEngineError

TO_KG: typing.Dict[str, float] = {"kg": 1, "g": 0.001, "lb": 0.45359237, "oz": 0.028349523125}
TO_CM: typing.Dict[str, float] = {"cm": 1, "mm": 0.1, "in": 2.54}

WEIGHT_UNITS = list(TO_KG)
DIMENSION_UNITS = list(TO_CM)
UNITS = WEIGHT_UNITS + DIMENSION_UNITS

WEIGHT_FIELDS = frozenset({"weight"})
DIMENSION_FIELDS = frozenset({"length", "width", "depth"})


def js_round(x: float) -> float:
    """JavaScript ``Math.round``: halves round towards +infinity."""
    return float(math.floor(x + 0.5))


def clean(n: float) -> float:
    """Round away float noise so both engines produce identical numbers."""
    return js_round(n * 1e9) / 1e9


def is_weight_unit(u: typing.Any) -> bool:
    return isinstance(u, str) and u in TO_KG


def is_dimension_unit(u: typing.Any) -> bool:
    return isinstance(u, str) and u in TO_CM


def to_kg(value: float, unit: str = "kg") -> float:
    return clean(value * TO_KG[unit])


def to_cm(value: float, unit: str = "cm") -> float:
    return clean(value * TO_CM[unit])


def to_canonical(value: float, unit: str) -> float:
    if is_weight_unit(unit):
        return to_kg(value, unit)
    if is_dimension_unit(unit):
        return to_cm(value, unit)
    raise RuleEngineError(f'Unknown unit "{unit}"')
