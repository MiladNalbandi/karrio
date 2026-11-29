from django.apps import AppConfig
from django.utils.translation import gettext_lazy as _


class RuleBuilderConfig(AppConfig):
    name = "karrio.server.rule_builder"
    label = "rule_builder"
    verbose_name = _("Rule Builder")
    default_auto_field = "django.db.models.BigAutoField"
