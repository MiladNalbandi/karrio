"""Rule evaluation (mirror evaluate.ts). Pure: no I/O, no Django."""

import typing

from karrio.server.rule_builder.engine import context as ctxlib
from karrio.server.rule_builder.engine.compare import compare, is_number
from karrio.server.rule_builder.engine.errors import RuleEngineError
from karrio.server.rule_builder.engine.expression import evaluate_expression, parse_expression
from karrio.server.rule_builder.engine.units import js_round

DEFAULT_MAX_STEPS = 10_000
Blocks = typing.Union[typing.Mapping[str, dict], typing.Sequence[dict], None]


class _Walker:
    def __init__(self, blocks: typing.Dict[str, dict], max_steps: int):
        self.trace: typing.List[dict] = []
        self.blocks = blocks
        self.steps = 0
        self.max_steps = max_steps

    def tick(self) -> None:
        self.steps += 1
        if self.steps > self.max_steps:
            raise RuleEngineError("Evaluation exceeded the step limit (cycle?)")


def blocks_by_key(blocks: Blocks) -> typing.Dict[str, dict]:
    if not blocks:
        return {}
    if isinstance(blocks, typing.Mapping):
        return dict(blocks)
    return {b["key"]: b for b in blocks}


def evaluate(rule: dict, ctx: dict, blocks: Blocks = None, max_steps: int = DEFAULT_MAX_STEPS) -> dict:
    """Evaluate ``rule`` against ``ctx``. Returns ``{"action": node | None, "trace": [...]}``."""
    trace: typing.List[dict] = []
    if rule.get("is_active") is False:
        return {"action": None, "trace": trace}
    w = _Walker(blocks_by_key(blocks), max_steps)
    trace = w.trace
    rule_units = rule.get("units") or {}
    scope = {
        "parcel": ctxlib.normalize_parcel(ctx.get("parcel") or {}),
        "recipient": ctx.get("recipient"),
        "options": ctx.get("options"),
        "units": {"weight": rule_units.get("weight") or "kg", "dimension": rule_units.get("dimension") or "cm"},
        "computed": {},
    }
    node = rule.get("root")
    while True:
        w.tick()
        if not isinstance(node, dict):
            raise RuleEngineError("Node must be an object")
        if node.get("type") == "action":
            trace.append({"node": node.get("id"), "passed": True})
            return {"action": node, "trace": trace}
        passed = _eval_branch(node, scope, w)
        trace.append({"node": node.get("id"), "passed": passed})
        exit_ = "yes" if passed else "no"
        node = node.get(exit_)
        if not node:
            raise RuleEngineError(f"Node is missing its {exit_} exit")


def _eval_branch(node: dict, scope: dict, w: _Walker) -> bool:
    kind = node.get("type")
    if kind == "condition":
        return _eval_test(node["test"], scope)
    if kind == "gate":
        return _eval_gate(node, node["id"], scope, w)
    if kind == "custom":
        return _eval_custom(node["ref"], scope, w)
    raise RuleEngineError(f'Unknown node type "{kind}"')


def _eval_test(test: dict, scope: dict) -> bool:
    field = test["field"]
    computed = scope["computed"].get(field)
    if computed is not None:
        return compare(computed["value"], test["op"], _in_unit_of(test.get("value"), test.get("unit"), computed.get("unit")))
    path = field if "." in field else f"parcel.{field}"
    actual = ctxlib.resolve_path(scope, path)
    kind = ctxlib.field_unit_kind(path)
    unit = (test.get("unit") or scope["units"][kind]) if kind else None
    return compare(actual, test["op"], ctxlib.canonical_value(test.get("value"), unit))


def _in_unit_of(value: typing.Any, from_: typing.Optional[str], to: typing.Optional[str]) -> typing.Any:
    """Express a test value given in ``from_`` in the computed field's own unit ``to``."""
    if not from_ or not to or from_ == to:
        return value
    factor = ctxlib.canonical_value(1, to)
    conv = lambda v: js_round((ctxlib.canonical_value(v, from_) / factor) * 1e9) / 1e9 if is_number(v) else v
    return [conv(v) for v in value] if isinstance(value, list) else conv(value)


def _eval_gate(gate: dict, gid: str, scope: dict, w: _Walker) -> bool:
    inputs = gate.get("inputs") or []

    def run(i: int) -> bool:
        w.tick()
        inp = inputs[i]
        iid = inp.get("id") or f"{gid}.{i}"
        passed = _eval_input(inp, iid, scope, w)
        w.trace.append({"node": iid, "passed": passed})
        return passed

    op = gate.get("op")
    if op == "and":
        return all(run(i) for i in range(len(inputs)))
    if op == "or":
        return any(run(i) for i in range(len(inputs)))
    if op == "not":
        if len(inputs) != 1:
            raise RuleEngineError(f'"not" gate {gid} needs exactly one input')
        return not run(0)
    if op == "at_least":
        n = gate.get("n", 0)
        if not isinstance(n, int) or isinstance(n, bool) or n < 1 or n > len(inputs):
            raise RuleEngineError(f'"at_least" gate {gid} needs 1 <= n <= {len(inputs)}')
        yes = 0
        for i in range(len(inputs)):
            if run(i):
                yes += 1
            if yes >= n:
                return True
            if yes + (len(inputs) - i - 1) < n:
                return False
        return False
    raise RuleEngineError(f'Unknown gate op "{op}"')


def _eval_input(inp: dict, iid: str, scope: dict, w: _Walker) -> bool:
    if "field" in inp:
        return _eval_test(inp, scope)
    if inp.get("type") == "gate":
        return _eval_gate(inp, iid, scope, w)
    if inp.get("type") == "custom":
        return _eval_custom(inp["ref"], scope, w)
    raise RuleEngineError(f"Unknown gate input at {iid}")


def _eval_custom(ref: str, scope: dict, w: _Walker) -> bool:
    block = w.blocks.get(ref)
    if not block:
        raise RuleEngineError(f'Unknown custom block "{ref}"')
    computed = compute_fields(block, scope["parcel"])
    # Inside a block, values are canonical (kg / cm) unless a test states a unit.
    inner = {**scope, "units": {"weight": "kg", "dimension": "cm"}, "computed": computed}
    return _eval_gate(block["logic"], ref, inner, w)


def compute_fields(block: dict, parcel: dict) -> typing.Dict[str, dict]:
    """Compute a block's derived fields from the normalised parcel (kg / cm)."""
    variables = {k: v for k, v in parcel.items() if is_number(v)}
    out: typing.Dict[str, dict] = {}
    for f in block.get("computed") or []:
        try:
            value = evaluate_expression(parse_expression(f["expr"]), variables)
        except RuleEngineError:
            continue  # missing data -> field absent -> tests on it fail
        variables[f["key"]] = value
        out[f["key"]] = {"value": value, "unit": f.get("unit")}
    return out
