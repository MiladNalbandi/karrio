from rest_framework import serializers

import karrio.server.rule_builder.models as models


class Issue(serializers.Serializer):
    path = serializers.CharField()
    message = serializers.CharField()


class ValidationResult(serializers.Serializer):
    errors = Issue(many=True)
    warnings = Issue(many=True)


class RuleData(serializers.Serializer):
    rule = serializers.JSONField(help_text="The karrio.rule/v1 document")
    message = serializers.CharField(max_length=255, required=False, allow_blank=True)


class RulePatchData(serializers.Serializer):
    rule = serializers.JSONField(required=False, help_text="The full karrio.rule/v1 document")
    name = serializers.CharField(max_length=100, required=False)
    priority = serializers.IntegerField(required=False)
    is_active = serializers.BooleanField(required=False)
    message = serializers.CharField(max_length=255, required=False, allow_blank=True)


class ValidateData(serializers.Serializer):
    rule = serializers.JSONField()


class EvaluateData(serializers.Serializer):
    parcel = serializers.DictField()
    recipient = serializers.DictField(required=False)
    options = serializers.DictField(required=False)


class EvaluationResult(serializers.Serializer):
    action = serializers.JSONField(allow_null=True)
    trace = serializers.ListField(child=serializers.DictField())


class Rule(serializers.ModelSerializer):
    object_type = serializers.CharField(read_only=True)
    rule = serializers.JSONField(source="document")

    class Meta:
        model = models.Rule
        fields = ["id", "object_type", "name", "priority", "is_active", "version", "test_mode", "rule", "created_at", "updated_at"]


class RuleVersion(serializers.ModelSerializer):
    object_type = serializers.CharField(read_only=True)
    rule = serializers.JSONField(source="document")

    class Meta:
        model = models.RuleVersion
        fields = ["id", "object_type", "version", "message", "rule", "created_at"]


class BlockData(serializers.Serializer):
    block = serializers.JSONField(help_text="The karrio.block/v1 document")


class CustomBlock(serializers.ModelSerializer):
    object_type = serializers.CharField(read_only=True)
    block = serializers.JSONField(source="document")

    class Meta:
        model = models.CustomBlock
        fields = ["id", "object_type", "key", "name", "test_mode", "block", "created_at", "updated_at"]
