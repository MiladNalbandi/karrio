"""karrio server rule builder module urls"""

from django.urls import include, path

app_name = "karrio.server.rule_builder"
urlpatterns = [
    path("v1/", include("karrio.server.rule_builder.views")),
]
