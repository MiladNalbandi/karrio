"""Context normalisation and field lookup (mirror context.ts)."""

import typing

from karrio.server.rule_builder.engine import units
from karrio.server.rule_builder.engine.compare import is_number

_MISSING = object()


def normalize_parcel(parcel: dict) -> dict:
    wu = parcel.get("weight_unit") if units.is_weight_unit(parcel.get("weight_unit")) else "kg"
    du = parcel.get("dimension_unit") if units.is_dimension_unit(parcel.get("dimension_unit")) else "cm"
    out = dict(parcel)
    if "depth" not in out and "height" in parcel:
        out["depth"] = parcel["height"]
    for f in units.WEIGHT_FIELDS:
        if is_number(out.get(f)):
            out[f] = units.to_kg(out[f], wu)
    for f in units.DIMENSION_FIELDS:
        if is_number(out.get(f)):
            out[f] = units.to_cm(out[f], du)
    out["weight_unit"] = "kg"
    out["dimension_unit"] = "cm"
    return out


def field_unit_kind(field: str) -> typing.Optional[str]:
    name = field[7:] if field.startswith("parcel.") else field
    if name in units.WEIGHT_FIELDS:
        return "weight"
    if name in units.DIMENSION_FIELDS:
        return "dimension"
    return None


def resolve_path(scope: dict, field: str) -> typing.Any:
    head, *rest = field.split(".")
    cur = scope.get(head) if head in ("parcel", "recipient", "options") else None
    for k in rest:
        if not isinstance(cur, dict):
            return None
        cur = cur.get(k)
    return cur if rest else None


def canonical_value(value: typing.Any, unit: typing.Optional[str]) -> typing.Any:
    if unit is None:
        return value
    conv = lambda v: units.to_canonical(v, unit) if is_number(v) else v
    return [conv(v) for v in value] if isinstance(value, list) else conv(value)
