import json
from unittest import mock

from django.contrib.auth import get_user_model
from django.urls import reverse
from rest_framework import status
from rest_framework.test import APIClient

from karrio.server.core.middleware import CreatorAccess
from karrio.server.core.tests import APITestCase
from karrio.server.user.models import Token
import karrio.server.rule_builder.models as models

NS = "karrio.server.rule_builder"
RULE = {
    "$schema": "karrio.rule/v1", "id": "rule_heavy", "name": "Heavy boxes", "priority": 1,
    "units": {"weight": "kg", "dimension": "cm"},
    "root": {
        "type": "condition", "id": "c1", "test": {"field": "parcel.weight", "op": "gt", "value": 5},
        "yes": {"type": "action", "id": "a_ups", "do": "use_service", "carrier": "ups", "service": "ups_ground"},
        "no": {"type": "action", "id": "a_cheap", "do": "select", "strategy": "cheapest"},
    },
}
BLOCK = {
    "$schema": "karrio.block/v1", "key": "big_box", "name": "Big box",
    "computed": [{"key": "longest_side", "expr": "max(length, width, depth)", "unit": "cm"}],
    "logic": {"type": "gate", "op": "and", "inputs": [{"field": "longest_side", "op": "gte", "value": 100}]},
}


class RuleBuilderAPITestCase(APITestCase):
    def post(self, name, data, **kwargs):
        return self.client.post(reverse(f"{NS}:{name}", kwargs=kwargs), data, format="json")

    def create_rule(self, rule=RULE):
        r = self.post("rule-builder-rule-list", {"rule": rule})
        self.assertEqual(r.status_code, status.HTTP_201_CREATED, r.data)
        return r.data

    def test_rule_crud_and_versions(self):
        rule = self.create_rule()
        self.assertEqual((rule["version"], rule["name"], rule["test_mode"]), (1, "Heavy boxes", True))
        url = reverse(f"{NS}:rule-builder-rule-detail", kwargs=dict(pk=rule["id"]))

        listed = self.client.get(reverse(f"{NS}:rule-builder-rule-list"))
        self.assertEqual([x["id"] for x in listed.data["results"]], [rule["id"]])

        patched = self.client.patch(url, {"name": "Heavier", "message": "Rename"}, format="json")
        self.assertEqual(patched.status_code, 200, patched.data)
        self.assertEqual((patched.data["version"], patched.data["name"], patched.data["rule"]["name"]), (2, "Heavier", "Heavier"))

        versions = self.client.get(reverse(f"{NS}:rule-builder-rule-versions", kwargs=dict(pk=rule["id"])))
        self.assertEqual([(v["version"], v["message"]) for v in versions.data["results"]], [(2, "Rename"), (1, "Created")])
        self.assertEqual(versions.data["results"][1]["rule"]["name"], "Heavy boxes")

        self.assertEqual(self.client.delete(url).status_code, 200)
        self.assertEqual(self.client.get(url).status_code, 404)
        self.assertFalse(models.RuleVersion.objects.filter(rule_id=rule["id"]).exists())

    def test_invalid_rule_is_rejected_with_paths(self):
        bad = json.loads(json.dumps(RULE))
        del bad["root"]["no"]
        r = self.post("rule-builder-rule-list", {"rule": bad})
        self.assertEqual(r.status_code, 400)
        self.assertEqual([e["path"] for e in r.data["errors"]], ["$.root.no"])

        rule = self.create_rule()
        r = self.client.patch(reverse(f"{NS}:rule-builder-rule-detail", kwargs=dict(pk=rule["id"])), {"rule": bad}, format="json")
        self.assertEqual(r.status_code, 400)
        self.assertEqual(models.Rule.objects.get(pk=rule["id"]).version, 1)

    def test_validate_endpoint_warns_on_unconnected_carrier(self):
        doc = json.loads(json.dumps(RULE))
        doc["root"]["yes"]["carrier"] = "purolator"
        r = self.post("rule-builder-rule-validate", {"rule": doc})
        self.assertEqual(r.status_code, 200)
        self.assertEqual(r.data["errors"], [])
        self.assertEqual([w["path"] for w in r.data["warnings"]], ["$.root.yes.carrier"])
        ok = self.post("rule-builder-rule-validate", {"rule": RULE})  # ups is connected in the base fixtures
        self.assertEqual(ok.data, {"errors": [], "warnings": []})

    def test_evaluate(self):
        rule = self.create_rule()
        r = self.post("rule-builder-rule-evaluate", {"parcel": {"weight": 12, "weight_unit": "lb"}}, pk=rule["id"])
        self.assertEqual(r.status_code, 200, r.data)
        self.assertEqual(r.data["action"]["id"], "a_ups")
        self.assertEqual(r.data["trace"], [{"node": "c1", "passed": True}, {"node": "a_ups", "passed": True}])
        r = self.post("rule-builder-rule-evaluate", {"parcel": {"weight": 2}}, pk=rule["id"])
        self.assertEqual(r.data["action"]["id"], "a_cheap")
        self.assertEqual(self.post("rule-builder-rule-evaluate", {}, pk=rule["id"]).status_code, 400)

    def test_blocks_and_custom_rules(self):
        r = self.post("rule-builder-block-list", {"block": BLOCK})
        self.assertEqual(r.status_code, 201, r.data)
        self.assertEqual(self.post("rule-builder-block-list", {"block": BLOCK}).status_code, 400)  # duplicate key
        bad = {**BLOCK, "key": "bad_one", "computed": [{"key": "x", "expr": "eval(1)"}]}
        self.assertEqual(self.post("rule-builder-block-list", {"block": bad}).data["errors"][0]["path"], "$.computed[0].key")

        doc = {**RULE, "root": {"type": "custom", "id": "cb", "ref": "big_box", "yes": RULE["root"]["yes"], "no": RULE["root"]["no"]}}
        missing = {**doc, "root": {**doc["root"], "ref": "nope"}}
        self.assertEqual(self.post("rule-builder-rule-list", {"rule": missing}).status_code, 400)
        rule = self.create_rule(doc)
        ev = self.post("rule-builder-rule-evaluate", {"parcel": {"length": 110, "width": 10, "height": 10}}, pk=rule["id"])
        self.assertEqual(ev.data["trace"], [{"node": "big_box.0", "passed": True}, {"node": "cb", "passed": True}, {"node": "a_ups", "passed": True}])

        url = reverse(f"{NS}:rule-builder-block-detail", kwargs=dict(key="big_box"))
        patched = self.client.patch(url, {"block": {"name": "Huge box"}}, format="json")
        self.assertEqual((patched.status_code, patched.data["name"]), (200, "Huge box"))
        self.assertEqual(self.client.get(url).data["block"]["name"], "Huge box")
        self.assertEqual(self.client.delete(url).status_code, 409)  # still used by a rule
        self.client.delete(reverse(f"{NS}:rule-builder-rule-detail", kwargs=dict(pk=rule["id"])))
        self.assertEqual(self.client.delete(url).status_code, 200)
        self.assertEqual(self.client.get(url).status_code, 404)

    def test_test_mode_scoping(self):
        rule = self.create_rule()
        live_token = Token.objects.create(user=self.user, test_mode=False)
        live = APIClient()
        live.credentials(HTTP_AUTHORIZATION="Token " + live_token.key)
        self.assertEqual(live.get(reverse(f"{NS}:rule-builder-rule-list")).data["results"], [])
        self.assertEqual(live.get(reverse(f"{NS}:rule-builder-rule-detail", kwargs=dict(pk=rule["id"]))).status_code, 404)

    def test_owner_scoping(self):
        rule = self.create_rule()
        other = get_user_model().objects.create_user("other@example.com", "test")
        token = Token.objects.create(user=other, test_mode=True)
        client = APIClient()
        client.credentials(HTTP_AUTHORIZATION="Token " + token.key)
        with mock.patch("karrio.server.core.models.base.get_access_filter", CreatorAccess()):
            self.assertEqual(client.get(reverse(f"{NS}:rule-builder-rule-list")).data["results"], [])
            r = client.patch(reverse(f"{NS}:rule-builder-rule-detail", kwargs=dict(pk=rule["id"])), {"name": "x"}, format="json")
            self.assertEqual(r.status_code, 404)
