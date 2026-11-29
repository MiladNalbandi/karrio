import functools

from django.conf import settings
from django.db import models

import karrio.server.core.models as core


@core.register_model
class Rule(core.OwnedEntity):
    """A carrier-selection rule. ``document`` holds the ``karrio.rule/v1`` JSON."""

    class Meta:
        db_table = "rule-builder-rule"
        verbose_name = "Rule Builder Rule"
        verbose_name_plural = "Rule Builder Rules"
        ordering = ["priority", "-created_at"]

    id = models.CharField(
        max_length=50,
        primary_key=True,
        default=functools.partial(core.uuid, prefix="rbr_"),
        editable=False,
    )
    name = models.CharField(max_length=100, db_index=True)
    priority = models.IntegerField(default=1, db_index=True)
    is_active = models.BooleanField(default=True)
    version = models.PositiveIntegerField(default=1)
    document = models.JSONField(default=core.field_default({}))
    test_mode = models.BooleanField(default=False)

    @property
    def object_type(self):
        return "rule"


@core.register_model
class RuleVersion(core.Entity):
    """Immutable snapshot of a rule document, written on create and on every update."""

    class Meta:
        db_table = "rule-builder-rule-version"
        verbose_name = "Rule Builder Rule Version"
        verbose_name_plural = "Rule Builder Rule Versions"
        ordering = ["-version"]
        constraints = [
            models.UniqueConstraint(fields=["rule", "version"], name="rule_builder_unique_rule_version"),
        ]

    id = models.CharField(
        max_length=50,
        primary_key=True,
        default=functools.partial(core.uuid, prefix="rbv_"),
        editable=False,
    )
    rule = models.ForeignKey(Rule, on_delete=models.CASCADE, related_name="versions")
    version = models.PositiveIntegerField()
    document = models.JSONField(default=core.field_default({}))
    message = models.CharField(max_length=255, blank=True, default="")
    created_by = models.ForeignKey(
        settings.AUTH_USER_MODEL, on_delete=models.SET_NULL, null=True, blank=True
    )

    @property
    def object_type(self):
        return "rule-version"


@core.register_model
class CustomBlock(core.OwnedEntity):
    """A reusable custom block. ``document`` holds the ``karrio.block/v1`` JSON."""

    class Meta:
        db_table = "rule-builder-custom-block"
        verbose_name = "Rule Builder Custom Block"
        verbose_name_plural = "Rule Builder Custom Blocks"
        ordering = ["key"]

    id = models.CharField(
        max_length=50,
        primary_key=True,
        default=functools.partial(core.uuid, prefix="rbb_"),
        editable=False,
    )
    key = models.CharField(max_length=63, db_index=True)
    name = models.CharField(max_length=100)
    document = models.JSONField(default=core.field_default({}))
    test_mode = models.BooleanField(default=False)

    @property
    def object_type(self):
        return "custom-block"
