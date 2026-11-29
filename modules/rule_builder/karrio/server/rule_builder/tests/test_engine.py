"""Engine tests: shared parity fixtures plus unit tests mirroring packages/rule-engine/test."""

import json
import pathlib
import unittest

import karrio.server.rule_builder.engine as engine
from karrio.server.rule_builder.engine import units


def _fixtures_dir() -> pathlib.Path:
    for parent in pathlib.Path(__file__).resolve().parents:
        candidate = parent / "packages" / "rule-engine" / "fixtures"
        if candidate.is_dir():
            return candidate
    raise RuntimeError("packages/rule-engine/fixtures not found")


FIXTURES = sorted(_fixtures_dir().glob("*.json"))
ACT = lambda i: {"type": "action", "id": i, "do": "use_service", "carrier": "ups"}  # noqa: E731
BASE = lambda root: {"$schema": "karrio.rule/v1", "id": "r", "name": "R", "root": root}  # noqa: E731


def paths(result):
    return [e["path"] for e in result["errors"]]


class TestSharedFixtures(unittest.TestCase):
    def test_fixtures_exist(self):
        self.assertGreaterEqual(len(FIXTURES), 4)

    def test_every_case(self):
        count = 0
        for file in FIXTURES:
            fx = json.loads(file.read_text())
            blocks = fx.get("blocks") or []
            with self.subTest(file=file.name, check="documents valid"):
                for b in blocks:
                    self.assertEqual(engine.validate_block(b)["errors"], [])
                self.assertEqual(engine.validate_rule(fx["rule"], blocks=blocks)["errors"], [])
            for case in fx["cases"]:
                count += 1
                with self.subTest(file=file.name, case=case["name"]):
                    r = engine.evaluate(fx["rule"], case["ctx"], blocks=blocks)
                    self.assertEqual((r["action"] or {}).get("id"), case["expected"]["action"])
                    self.assertEqual(r["trace"], case["expected"]["trace"])
        self.assertGreaterEqual(count, 13)


class TestExpression(unittest.TestCase):
    def ev(self, src, **v):
        return engine.evaluate_expression(engine.parse_expression(src), v)

    def test_precedence_and_functions(self):
        self.assertEqual(self.ev("1 + 2 * 3"), 7)
        self.assertEqual(self.ev("(1 + 2) * 3"), 9)
        self.assertEqual(self.ev("-2 * -3"), 6)
        self.assertEqual(self.ev("max(length, width, 3)", length=10, width=20), 20)
        self.assertEqual(self.ev("min(4, 2.5)"), 2.5)
        self.assertEqual(self.ev("(length * width * depth) / 5000", length=50, width=40, depth=60), 24)

    def test_round_half_away_from_zero(self):
        self.assertEqual(self.ev("round(2.5)"), 3)
        self.assertEqual(self.ev("round(-2.5)"), -3)
        self.assertEqual(self.ev("round(1.005 * 1000) / 1000"), 1.005)
        self.assertEqual(self.ev("round(1.25, 1)"), 1.3)
        self.assertEqual(self.ev("round(-1.25, 1)"), -1.3)

    def test_errors(self):
        for src, msg in [
            ("", "Empty expression"), ("1 +", "Unexpected end"), ("(1", 'Expected ")"'),
            ("foo(1)", 'Unknown function "foo"'), ("1 $ 2", 'Unexpected character "$"'),
            ("round()", "Wrong number of arguments"), ("1 2", 'Unexpected token'),
            ("__import__('os')", "Unexpected character"), ("x" * 1001, "too long"),
            ("(" * 70 + "1" + ")" * 70, "nested too deeply"),
        ]:
            with self.subTest(src=src[:20]):
                with self.assertRaises(engine.ExpressionError) as ctx:
                    engine.parse_expression(src)
                self.assertIn(msg, str(ctx.exception))

    def test_runtime_errors(self):
        with self.assertRaises(engine.ExpressionError):
            self.ev("1 / 0")
        with self.assertRaises(engine.ExpressionError):
            self.ev("weight * 2")

    def test_variables(self):
        self.assertEqual(engine.variables_of(engine.parse_expression("a + max(b, c) * a")), {"a", "b", "c"})


class TestUnitsAndCompare(unittest.TestCase):
    def test_conversions(self):
        self.assertEqual(units.to_kg(10, "lb"), 4.5359237)
        self.assertEqual(units.to_kg(16, "oz"), 0.45359237)
        self.assertEqual(units.to_kg(500, "g"), 0.5)
        self.assertEqual(units.to_cm(40, "in"), 101.6)
        self.assertEqual(units.to_cm(25, "mm"), 2.5)

    def test_normalize_parcel_uses_height_as_depth(self):
        p = engine.normalize_parcel({"weight": 2, "weight_unit": "lb", "length": 1, "height": 2, "dimension_unit": "in"})
        self.assertEqual((p["weight"], p["length"], p["depth"]), (0.90718474, 2.54, 5.08))

    def test_strict_equality_like_js(self):
        self.assertFalse(engine.compare(1, "eq", True))
        self.assertFalse(engine.compare(True, "in", [1]))
        self.assertTrue(engine.compare(1, "eq", 1.0))
        self.assertTrue(engine.compare("CA", "in", ["CA", "MX"]))
        self.assertTrue(engine.compare(5, "between", [5, 10]))
        self.assertFalse(engine.compare("5", "gt", 1))

    def test_missing_value_always_fails(self):
        for op, v in [("eq", 1), ("neq", 1), ("gt", 1), ("in", [1]), ("not_in", [1]), ("between", [0, 1])]:
            self.assertFalse(engine.compare(None, op, v), op)


class TestEvaluate(unittest.TestCase):
    def test_inactive(self):
        self.assertEqual(engine.evaluate({**BASE(ACT("a")), "is_active": False}, {"parcel": {}}), {"action": None, "trace": []})

    def test_rule_units_and_test_unit(self):
        rule = {**BASE({"type": "condition", "id": "c", "test": {"field": "weight", "op": "gt", "value": 10}, "yes": ACT("y"), "no": ACT("n")}), "units": {"weight": "lb"}}
        self.assertEqual(engine.evaluate(rule, {"parcel": {"weight": 5}})["action"]["id"], "y")  # 5 kg > 10 lb
        rule["root"]["test"]["unit"] = "kg"
        self.assertEqual(engine.evaluate(rule, {"parcel": {"weight": 5}})["action"]["id"], "n")

    def test_at_least_and_not(self):
        t = lambda v: {"field": "parcel.weight", "op": "gt", "value": v}  # noqa: E731
        gate = {"type": "gate", "id": "g", "op": "at_least", "n": 2, "inputs": [t(1), t(100), t(2)], "yes": ACT("y"), "no": ACT("n")}
        r = engine.evaluate(BASE(gate), {"parcel": {"weight": 5}})
        self.assertEqual(r["action"]["id"], "y")
        self.assertEqual([e["node"] for e in r["trace"]], ["g.0", "g.1", "g.2", "g", "y"])
        neg = {"type": "gate", "id": "g", "op": "not", "inputs": [t(1)], "yes": ACT("y"), "no": ACT("n")}
        self.assertEqual(engine.evaluate(BASE(neg), {"parcel": {"weight": 5}})["action"]["id"], "n")

    def test_errors(self):
        with self.assertRaises(engine.RuleEngineError):
            engine.evaluate(BASE({"type": "custom", "id": "c", "ref": "nope", "yes": ACT("y"), "no": ACT("n")}), {"parcel": {}})
        cyc = {"type": "condition", "id": "c", "test": {"field": "weight", "op": "gt", "value": 1}}
        cyc["yes"] = cyc
        with self.assertRaises(engine.RuleEngineError):
            engine.evaluate(BASE(cyc), {"parcel": {"weight": 5}}, max_steps=50)


class TestValidate(unittest.TestCase):
    def test_valid(self):
        r = engine.validate_rule(BASE({"type": "condition", "id": "c", "test": {"field": "parcel.weight", "op": "gt", "value": 1}, "yes": ACT("a"), "no": ACT("b")}))
        self.assertEqual(r, {"errors": [], "warnings": []})

    def test_schema_errors(self):
        self.assertEqual(paths(engine.validate_rule(None)), ["$"])
        self.assertEqual(paths(engine.validate_rule({"root": ACT("a")})), ["$.$schema", "$.id", "$.name"])
        self.assertEqual(paths(engine.validate_rule({**BASE(ACT("a")), "units": {"weight": "stone"}})), ["$.units.weight"])

    def test_exits_ids_ops_values(self):
        r = engine.validate_rule(BASE({"type": "condition", "id": "a", "test": {"field": "x", "op": "like", "value": 1}, "yes": ACT("a")}))
        self.assertEqual(paths(r), ["$.root.test.op", "$.root.yes.id", "$.root.no"])
        v = engine.validate_rule(BASE({"type": "condition", "id": "c", "test": {"field": "parcel.weight", "op": "between", "value": [5, 1]}, "yes": ACT("a"), "no": ACT("b")}))
        self.assertEqual(paths(v), ["$.root.test.value"])

    def test_gates(self):
        t = {"field": "parcel.weight", "op": "gt", "value": 1}
        g = lambda **extra: engine.validate_rule(BASE({"type": "gate", "id": "g", "inputs": [t, t], "yes": ACT("a"), "no": ACT("b"), **extra}))  # noqa: E731
        self.assertEqual(paths(g(op="not")), ["$.root.inputs"])
        self.assertEqual(paths(g(op="at_least", n=3)), ["$.root.n"])
        self.assertEqual(paths(g(op="and", n=1)), ["$.root.n"])
        self.assertEqual(paths(g(op="at_least", n=2)), [])

    def test_cycle(self):
        c = {"type": "condition", "id": "c", "test": {"field": "parcel.weight", "op": "gt", "value": 1}, "no": ACT("b")}
        c["yes"] = c
        self.assertTrue(any(e["message"] == "Cycle detected" for e in engine.validate_rule(BASE(c))["errors"]))

    def test_custom_refs_and_carrier_warning(self):
        r = BASE({"type": "custom", "id": "c", "ref": "missing", "yes": ACT("a"), "no": ACT("b")})
        self.assertEqual(paths(engine.validate_rule(r)), [])
        self.assertEqual(paths(engine.validate_rule(r, blocks=[])), ["$.root.ref"])
        w = engine.validate_rule(BASE({"type": "condition", "id": "c", "test": {"field": "f", "op": "eq", "value": "x"},
                                       "yes": {"type": "action", "id": "a", "do": "select"},
                                       "no": {"type": "action", "id": "b", "do": "use_service", "carrier": "dhl"}}), connected_carriers=["ups"])
        self.assertEqual(paths(w), ["$.root.yes.strategy"])
        self.assertEqual([x["path"] for x in w["warnings"]], ["$.root.no.carrier"])

    def test_block(self):
        b = engine.validate_block({
            "$schema": "karrio.block/v1", "key": "Bad-Key", "name": "B",
            "computed": [{"key": "dw", "expr": "(length * width"}, {"key": "x2", "expr": "foo * 2"}, {"key": "x3", "expr": "dw * 2", "unit": "kg"}],
            "logic": {"type": "gate", "op": "and", "inputs": [{"type": "custom", "ref": "Bad-Key"}]},
        })
        self.assertEqual(paths(b), ["$.key", "$.computed[0].expr", "$.computed[1].expr", "$.logic.inputs[0].ref"])
        self.assertIn('Expected ")"', b["errors"][1]["message"])

    def test_block_tests(self):
        base = {"$schema": "karrio.block/v1", "key": "bk", "name": "B",
                "logic": {"type": "gate", "op": "and", "inputs": [{"field": "weight", "op": "gt", "value": 1}]}}
        ok = engine.validate_block({**base, "tests": [{"name": "a", "ctx": {"parcel": {}}, "expect": True}]})
        self.assertEqual(paths(ok), [])
        bad = engine.validate_block({**base, "tests": [{"name": "", "ctx": {}, "expect": "yes"}, 5]})
        self.assertEqual(paths(bad), ["$.tests[0].name", "$.tests[0].ctx", "$.tests[0].expect", "$.tests[1]"])
