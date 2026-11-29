"""Rule and block validation (mirror validate.ts). Never raises on bad input."""

import re
import typing

from karrio.server.rule_builder.engine.compare import OPERATORS, is_number
from karrio.server.rule_builder.engine.errors import ExpressionError
from karrio.server.rule_builder.engine.evaluate import Blocks, blocks_by_key
from karrio.server.rule_builder.engine.expression import parse_expression, variables_of
from karrio.server.rule_builder.engine.units import DIMENSION_UNITS, UNITS, WEIGHT_UNITS

BLOCK_KEY_PATTERN = re.compile(r"^[a-z][a-z0-9_]{1,62}$")
BLOCK_KEY_SOURCE = "^[a-z][a-z0-9_]{1,62}$"
GATE_OPS = ("and", "or", "not", "at_least")
ACTION_DOS = ("use_service", "select", "block_service")
STRATEGIES = ("cheapest", "fastest")
PARCEL_VARS = ("weight", "length", "width", "depth", "height", "quantity", "declared_value")


def _is_obj(v: typing.Any) -> bool:
    return isinstance(v, dict)


def _is_str(v: typing.Any) -> bool:
    return isinstance(v, str) and len(v) > 0


def _is_int(v: typing.Any) -> bool:
    return is_number(v) and float(v).is_integer()


def _is_scalar(v: typing.Any) -> bool:
    return isinstance(v, (str, int, float, bool))


def _key_ok(v: typing.Any) -> bool:
    return isinstance(v, str) and BLOCK_KEY_PATTERN.match(v) is not None and "\n" not in v


class _Collector:
    def __init__(self):
        self.errors: typing.List[dict] = []
        self.warnings: typing.List[dict] = []

    def err(self, path: str, message: str) -> None:
        self.errors.append({"path": path, "message": message})

    def warn(self, path: str, message: str) -> None:
        self.warnings.append({"path": path, "message": message})

    def result(self) -> dict:
        return {"errors": self.errors, "warnings": self.warnings}


def validate_rule(
    data: typing.Any,
    blocks: Blocks = None,
    connected_carriers: typing.Optional[typing.Sequence[str]] = None,
) -> dict:
    """Validate a ``karrio.rule/v1`` document. Custom refs are only checked when ``blocks`` is given."""
    c = _Collector()
    known = blocks_by_key(blocks) if blocks is not None else None
    if not _is_obj(data):
        c.err("$", "Rule must be an object")
        return c.result()
    if data.get("$schema") != "karrio.rule/v1":
        c.err("$.$schema", 'Must be "karrio.rule/v1"')
    if not _is_str(data.get("id")):
        c.err("$.id", "Required string")
    if not _is_str(data.get("name")):
        c.err("$.name", "Required string")
    if "priority" in data and not _is_int(data["priority"]):
        c.err("$.priority", "Must be an integer")
    if "is_active" in data and not isinstance(data["is_active"], bool):
        c.err("$.is_active", "Must be a boolean")
    if "units" in data:
        u = data["units"]
        if not _is_obj(u):
            c.err("$.units", "Must be an object")
        else:
            if "weight" in u and u["weight"] not in WEIGHT_UNITS:
                c.err("$.units.weight", f"Must be one of {', '.join(WEIGHT_UNITS)}")
            if "dimension" in u and u["dimension"] not in DIMENSION_UNITS:
                c.err("$.units.dimension", f"Must be one of {', '.join(DIMENSION_UNITS)}")

    ids: typing.Dict[str, str] = {}
    on_path: typing.Set[int] = set()

    def walk(node: typing.Any, path: str) -> None:
        if not _is_obj(node):
            c.err(path, "Node must be an object")
            return
        if id(node) in on_path:
            c.err(path, "Cycle detected")
            return
        on_path.add(id(node))
        _check_id(node.get("id"), path, ids, c, True)
        kind = node.get("type")
        if kind == "action":
            _check_action(node, path, c, connected_carriers)
        elif kind == "condition":
            _check_test(node.get("test"), f"{path}.test", c)
        elif kind == "gate":
            _check_gate(node, path, c, ids, known, on_path)
        elif kind == "custom":
            _check_ref(node.get("ref"), f"{path}.ref", c, known)
        else:
            c.err(f"{path}.type", "Must be one of condition, gate, custom, action")
        if kind in ("condition", "gate", "custom"):
            for exit_ in ("yes", "no"):
                if node.get(exit_) is None:
                    c.err(f"{path}.{exit_}", f'Missing "{exit_}" exit')
                else:
                    walk(node[exit_], f"{path}.{exit_}")
        on_path.discard(id(node))

    if data.get("root") is None:
        c.err("$.root", "Required")
    else:
        walk(data["root"], "$.root")
    return c.result()


def validate_block(data: typing.Any, blocks: Blocks = None) -> dict:
    """Validate a ``karrio.block/v1`` document."""
    c = _Collector()
    if not _is_obj(data):
        c.err("$", "Block must be an object")
        return c.result()
    if data.get("$schema") != "karrio.block/v1":
        c.err("$.$schema", 'Must be "karrio.block/v1"')
    if not _key_ok(data.get("key")):
        c.err("$.key", f"Must match {BLOCK_KEY_SOURCE}")
    if not _is_str(data.get("name")):
        c.err("$.name", "Required string")
    known = set(PARCEL_VARS)
    if "computed" in data:
        computed = data["computed"]
        if not isinstance(computed, list):
            c.err("$.computed", "Must be a list")
        else:
            for i, f in enumerate(computed):
                p = f"$.computed[{i}]"
                if not _is_obj(f):
                    c.err(p, "Must be an object")
                    continue
                key = f.get("key")
                if not _key_ok(key):
                    c.err(f"{p}.key", f"Must match {BLOCK_KEY_SOURCE}")
                elif key in known:
                    c.err(f"{p}.key", f'Duplicate or reserved field "{key}"')
                if "unit" in f and f["unit"] not in UNITS:
                    c.err(f"{p}.unit", f'Unknown unit "{f["unit"]}"')
                expr = f.get("expr")
                if not isinstance(expr, str):
                    c.err(f"{p}.expr", "Required string")
                else:
                    try:
                        for v in sorted(variables_of(parse_expression(expr))):
                            if v not in known:
                                c.err(f"{p}.expr", f'Unknown variable "{v}"')
                    except ExpressionError as e:
                        c.err(f"{p}.expr", str(e))
                if isinstance(key, str):
                    known.add(key)
    known_blocks = blocks_by_key(blocks) if blocks is not None else None
    logic = data.get("logic")
    if not _is_obj(logic) or logic.get("type") != "gate":
        c.err("$.logic", "Must be a gate")
    else:
        _check_gate(logic, "$.logic", c, {}, known_blocks, set(), data.get("key"))
    if "tests" in data:
        tests = data["tests"]
        if not isinstance(tests, list):
            c.err("$.tests", "Must be a list")
        else:
            for i, t in enumerate(tests):
                p = f"$.tests[{i}]"
                if not _is_obj(t):
                    c.err(p, "Must be an object")
                    continue
                if not _is_str(t.get("name")):
                    c.err(f"{p}.name", "Required string")
                ctx = t.get("ctx")
                if not _is_obj(ctx) or not _is_obj(ctx.get("parcel")):
                    c.err(f"{p}.ctx", "Must be an object with a parcel")
                if "expect" in t and not isinstance(t["expect"], bool):
                    c.err(f"{p}.expect", "Must be true or false")
    return c.result()


def _check_id(value, path: str, ids: dict, c: _Collector, required: bool) -> None:
    if value is None and not required:
        return
    if not _is_str(value):
        c.err(f"{path}.id", "Required string")
        return
    if value in ids:
        c.err(f"{path}.id", f'Duplicate id "{value}" (also at {ids[value]})')
    else:
        ids[value] = path


def _check_test(t, path: str, c: _Collector) -> None:
    if not _is_obj(t):
        c.err(path, "Test must be an object")
        return
    if not _is_str(t.get("field")):
        c.err(f"{path}.field", "Required string")
    op = t.get("op")
    if op not in OPERATORS:
        c.err(f"{path}.op", f"Must be one of {', '.join(OPERATORS)}")
        return
    if "unit" in t and t["unit"] not in UNITS:
        c.err(f"{path}.unit", f'Unknown unit "{t["unit"]}"')
    v = t.get("value")
    if op in ("in", "not_in"):
        if not isinstance(v, list) or not all(_is_scalar(x) for x in v):
            c.err(f"{path}.value", "Must be a list of values")
    elif op == "between":
        if not isinstance(v, list) or len(v) != 2 or not all(is_number(x) for x in v):
            c.err(f"{path}.value", "Must be [min, max] numbers")
        elif v[0] > v[1]:
            c.err(f"{path}.value", "min must be <= max")
    elif op in ("gt", "gte", "lt", "lte"):
        if not is_number(v):
            c.err(f"{path}.value", "Must be a number")
    elif not _is_scalar(v):
        c.err(f"{path}.value", "Must be a string, number or boolean")


def _check_ref(ref, path: str, c: _Collector, blocks: typing.Optional[dict], self_key=None) -> None:
    if not _is_str(ref):
        c.err(path, "Required string")
        return
    if self_key and ref == self_key:
        c.err(path, "A block cannot reference itself")
    elif blocks is not None and ref not in blocks:
        c.err(path, f'Unknown custom block "{ref}"')


def _check_gate(g: dict, path: str, c: _Collector, ids: dict, blocks, on_path: set, self_key=None) -> None:
    op = g.get("op")
    if op not in GATE_OPS:
        c.err(f"{path}.op", f"Must be one of {', '.join(GATE_OPS)}")
    inputs = g.get("inputs")
    if not isinstance(inputs, list) or len(inputs) == 0:
        c.err(f"{path}.inputs", "Must be a non-empty list")
        return
    if op == "not" and len(inputs) != 1:
        c.err(f"{path}.inputs", '"not" takes exactly one input')
    if op == "at_least":
        n = g.get("n")
        if not _is_int(n) or n < 1 or n > len(inputs):
            c.err(f"{path}.n", f"Must be an integer with 1 <= n <= {len(inputs)}")
    elif "n" in g:
        c.err(f"{path}.n", 'Only allowed for "at_least"')
    for i, inp in enumerate(inputs):
        p = f"{path}.inputs[{i}]"
        if not _is_obj(inp):
            c.err(p, "Input must be an object")
            continue
        if id(inp) in on_path:
            c.err(p, "Cycle detected")
            continue
        _check_id(inp.get("id"), p, ids, c, False)
        kind = inp.get("type")
        if kind == "gate":
            on_path.add(id(inp))
            _check_gate(inp, p, c, ids, blocks, on_path, self_key)
            on_path.discard(id(inp))
        elif kind == "custom":
            _check_ref(inp.get("ref"), f"{p}.ref", c, blocks, self_key)
        elif kind is None or kind == "test":
            _check_test(inp, p, c)
        else:
            c.err(f"{p}.type", "Must be test, gate or custom")


def _check_action(a: dict, path: str, c: _Collector, carriers) -> None:
    do = a.get("do")
    if do not in ACTION_DOS:
        c.err(f"{path}.do", f"Must be one of {', '.join(ACTION_DOS)}")
        return
    if "strategy" in a and a["strategy"] not in STRATEGIES:
        c.err(f"{path}.strategy", f"Must be one of {', '.join(STRATEGIES)}")
    if do in ("use_service", "block_service") and not _is_str(a.get("carrier")):
        c.err(f"{path}.carrier", f'"{do}" needs a carrier')
    if do == "select" and "strategy" not in a:
        c.err(f"{path}.strategy", '"select" needs a strategy')
    if carriers is not None and _is_str(a.get("carrier")) and a["carrier"] not in carriers:
        c.warn(f"{path}.carrier", f'Carrier "{a["carrier"]}" is not connected for this organization')
