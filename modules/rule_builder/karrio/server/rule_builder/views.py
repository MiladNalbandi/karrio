"""REST API under /v1/rule-builder/ (see docs/rule-builder/SPEC.md)."""

import typing

import django.urls as urls
from django.db import transaction
from rest_framework import status
from rest_framework.request import Request
from rest_framework.response import Response

import karrio.server.core.views.api as api
import karrio.server.openapi as openapi
import karrio.server.providers.models as providers
import karrio.server.rule_builder.engine as engine
import karrio.server.rule_builder.models as models
import karrio.server.rule_builder.serializers as serializers

TAGS = ["Rule Builder"]


def _bad_request(errors: list, warnings: typing.Optional[list] = None) -> Response:
    return Response({"errors": errors, "warnings": warnings or []}, status=status.HTTP_400_BAD_REQUEST)


def _parse(serializer_class, request: Request) -> typing.Tuple[typing.Optional[dict], typing.Optional[Response]]:
    s = serializer_class(data=request.data)
    if not s.is_valid():
        return None, _bad_request([{"path": f"$.{k}", "message": " ".join(map(str, v))} for k, v in s.errors.items()])
    return s.validated_data, None


def _blocks(request: Request, exclude_key: typing.Optional[str] = None) -> typing.List[dict]:
    qs = models.CustomBlock.access_by(request)
    if exclude_key:
        qs = qs.exclude(key=exclude_key)
    return [b.document for b in qs]


def _connected_carriers(request: Request) -> typing.List[str]:
    try:
        rows = providers.CarrierConnection.access_by(request).values_list("carrier_code", "carrier_id")
    except Exception:  # noqa: BLE001 - carrier lookup must never break validation
        return []
    return sorted({v for row in rows for v in row if v})


def _validate_rule(request: Request, document: dict) -> dict:
    return engine.validate_rule(document, blocks=_blocks(request), connected_carriers=_connected_carriers(request))


def _rule_columns(document: dict) -> dict:
    return dict(
        name=document.get("name") or "",
        priority=document.get("priority", 1),
        is_active=document.get("is_active", True),
    )


def _test_mode(request: Request) -> bool:
    return bool(getattr(request, "test_mode", False))


class RuleList(api.APIView):
    @openapi.extend_schema(tags=TAGS, operation_id="rule_builder_rules_list", summary="List rules", responses={200: serializers.Rule(many=True)})
    def get(self, request: Request):
        rules = models.Rule.access_by(request)
        return Response({"results": serializers.Rule(rules, many=True).data})

    @openapi.extend_schema(tags=TAGS, operation_id="rule_builder_rules_create", summary="Create a rule", request=serializers.RuleData(), responses={201: serializers.Rule(), 400: serializers.ValidationResult()})
    def post(self, request: Request):
        data, error = _parse(serializers.RuleData, request)
        if error:
            return error
        document = data["rule"]
        result = _validate_rule(request, document)
        if result["errors"]:
            return _bad_request(result["errors"], result["warnings"])
        with transaction.atomic():
            rule = models.Rule.objects.create(
                **_rule_columns(document), document=document, version=1,
                test_mode=_test_mode(request), created_by=request.user,
            )
            models.RuleVersion.objects.create(
                rule=rule, version=1, document=document,
                message=data.get("message") or "Created", created_by=request.user,
            )
        return Response(serializers.Rule(rule).data, status=status.HTTP_201_CREATED)


class RuleDetail(api.APIView):
    @openapi.extend_schema(tags=TAGS, operation_id="rule_builder_rules_retrieve", summary="Retrieve a rule", responses={200: serializers.Rule()})
    def get(self, request: Request, pk: str):
        rule = models.Rule.access_by(request).get(pk=pk)
        return Response(serializers.Rule(rule).data)

    @openapi.extend_schema(tags=TAGS, operation_id="rule_builder_rules_update", summary="Update a rule (bumps version)", request=serializers.RulePatchData(), responses={200: serializers.Rule(), 400: serializers.ValidationResult()})
    def patch(self, request: Request, pk: str):
        data, error = _parse(serializers.RulePatchData, request)
        if error:
            return error
        with transaction.atomic():
            rule = models.Rule.access_by(request).select_for_update().get(pk=pk)
            document = dict(data["rule"]) if "rule" in data else dict(rule.document)
            for field in ("name", "priority", "is_active"):
                if field in data:
                    document[field] = data[field]
            result = _validate_rule(request, document)
            if result["errors"]:
                return _bad_request(result["errors"], result["warnings"])
            rule.version += 1
            rule.document = document
            for k, v in _rule_columns(document).items():
                setattr(rule, k, v)
            rule.save()
            models.RuleVersion.objects.create(
                rule=rule, version=rule.version, document=document,
                message=data.get("message") or f"Version {rule.version}", created_by=request.user,
            )
        return Response(serializers.Rule(rule).data)

    @openapi.extend_schema(tags=TAGS, operation_id="rule_builder_rules_delete", summary="Delete a rule", responses={200: serializers.Rule()})
    def delete(self, request: Request, pk: str):
        rule = models.Rule.access_by(request).get(pk=pk)
        payload = serializers.Rule(rule).data
        rule.delete()
        return Response(payload)


class RuleVersionList(api.APIView):
    @openapi.extend_schema(tags=TAGS, operation_id="rule_builder_rule_versions", summary="List rule versions", responses={200: serializers.RuleVersion(many=True)})
    def get(self, request: Request, pk: str):
        rule = models.Rule.access_by(request).get(pk=pk)
        return Response({"results": serializers.RuleVersion(rule.versions.all(), many=True).data})


class RuleEvaluate(api.APIView):
    @openapi.extend_schema(tags=TAGS, operation_id="rule_builder_rules_evaluate", summary="Evaluate a rule", request=serializers.EvaluateData(), responses={200: serializers.EvaluationResult()})
    def post(self, request: Request, pk: str):
        rule = models.Rule.access_by(request).get(pk=pk)
        data, error = _parse(serializers.EvaluateData, request)
        if error:
            return error
        try:
            result = engine.evaluate(rule.document, dict(data), blocks=_blocks(request))
        except engine.RuleEngineError as e:
            return _bad_request([{"path": "$", "message": str(e)}])
        return Response(result)


class RuleValidate(api.APIView):
    @openapi.extend_schema(tags=TAGS, operation_id="rule_builder_rules_validate", summary="Validate a rule document", request=serializers.ValidateData(), responses={200: serializers.ValidationResult()})
    def post(self, request: Request):
        data, error = _parse(serializers.ValidateData, request)
        if error:
            return error
        return Response(_validate_rule(request, data["rule"]))


class BlockList(api.APIView):
    @openapi.extend_schema(tags=TAGS, operation_id="rule_builder_blocks_list", summary="List custom blocks", responses={200: serializers.CustomBlock(many=True)})
    def get(self, request: Request):
        return Response({"results": serializers.CustomBlock(models.CustomBlock.access_by(request), many=True).data})

    @openapi.extend_schema(tags=TAGS, operation_id="rule_builder_blocks_create", summary="Create a custom block", request=serializers.BlockData(), responses={201: serializers.CustomBlock(), 400: serializers.ValidationResult()})
    def post(self, request: Request):
        data, error = _parse(serializers.BlockData, request)
        if error:
            return error
        document = data["block"]
        result = engine.validate_block(document, blocks=_blocks(request))
        if result["errors"]:
            return _bad_request(result["errors"], result["warnings"])
        if models.CustomBlock.access_by(request).filter(key=document["key"]).exists():
            return _bad_request([{"path": "$.key", "message": f'A block with key "{document["key"]}" already exists'}])
        block = models.CustomBlock.objects.create(
            key=document["key"], name=document["name"], document=document,
            test_mode=_test_mode(request), created_by=request.user,
        )
        return Response(serializers.CustomBlock(block).data, status=status.HTTP_201_CREATED)


class BlockDetail(api.APIView):
    @openapi.extend_schema(tags=TAGS, operation_id="rule_builder_blocks_retrieve", summary="Retrieve a custom block", responses={200: serializers.CustomBlock()})
    def get(self, request: Request, key: str):
        return Response(serializers.CustomBlock(models.CustomBlock.access_by(request).get(key=key)).data)

    @openapi.extend_schema(tags=TAGS, operation_id="rule_builder_blocks_update", summary="Update a custom block", request=serializers.BlockData(), responses={200: serializers.CustomBlock(), 400: serializers.ValidationResult()})
    def patch(self, request: Request, key: str):
        block = models.CustomBlock.access_by(request).get(key=key)
        data, error = _parse(serializers.BlockData, request)
        if error:
            return error
        document = {**block.document, **data["block"], "key": block.key}
        result = engine.validate_block(document, blocks=_blocks(request))
        if result["errors"]:
            return _bad_request(result["errors"], result["warnings"])
        block.name = document["name"]
        block.document = document
        block.save()
        return Response(serializers.CustomBlock(block).data)

    @openapi.extend_schema(tags=TAGS, operation_id="rule_builder_blocks_delete", summary="Delete a custom block", responses={200: serializers.CustomBlock(), 409: serializers.ValidationResult()})
    def delete(self, request: Request, key: str):
        block = models.CustomBlock.access_by(request).get(key=key)
        users = [r.id for r in models.Rule.access_by(request) if _references(r.document, key)]
        if users:
            return Response(
                {"errors": [{"path": "$.key", "message": f'Block "{key}" is used by rules: {", ".join(users)}'}], "warnings": []},
                status=status.HTTP_409_CONFLICT,
            )
        payload = serializers.CustomBlock(block).data
        block.delete()
        return Response(payload)


def _references(node: typing.Any, key: str) -> bool:
    """True when a rule document references custom block ``key`` anywhere."""
    if isinstance(node, dict):
        if node.get("type") == "custom" and node.get("ref") == key:
            return True
        return any(_references(v, key) for v in node.values())
    if isinstance(node, list):
        return any(_references(v, key) for v in node)
    return False


urlpatterns = [
    urls.path("rule-builder/rules", RuleList.as_view(), name="rule-builder-rule-list"),
    urls.path("rule-builder/rules/validate", RuleValidate.as_view(), name="rule-builder-rule-validate"),
    urls.path("rule-builder/rules/<str:pk>", RuleDetail.as_view(), name="rule-builder-rule-detail"),
    urls.path("rule-builder/rules/<str:pk>/versions", RuleVersionList.as_view(), name="rule-builder-rule-versions"),
    urls.path("rule-builder/rules/<str:pk>/evaluate", RuleEvaluate.as_view(), name="rule-builder-rule-evaluate"),
    urls.path("rule-builder/blocks", BlockList.as_view(), name="rule-builder-block-list"),
    urls.path("rule-builder/blocks/<str:key>", BlockDetail.as_view(), name="rule-builder-block-detail"),
]
