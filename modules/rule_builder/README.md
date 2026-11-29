# karrio.server.rule_builder

Visual Rule Builder backend: storage, Python rule engine and REST API under `/v1/rule-builder/`.
See `docs/rule-builder/SPEC.md`.

- `engine/` — pure-Python engine (no Django). It mirrors `packages/rule-engine` and must pass the
  shared fixtures in `packages/rule-engine/fixtures/`.
- `models.py` — `Rule`, `RuleVersion`, `CustomBlock`. Rows are scoped with `access_by`
  (owner / organization access filter and test mode), like other karrio resources.
- `views.py` — REST endpoints.

Extension point (out of scope for v1): call `engine.evaluate(rule.document, ctx, blocks=...)`
during rate selection / shipment purchase to filter rates.
