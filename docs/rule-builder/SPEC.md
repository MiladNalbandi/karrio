# Rule Builder — Spec

A new dashboard tab, **Rule Builder**, that lets users build carrier-selection rules visually:
drag blocks onto a canvas, connect them with YES / NO edges, combine conditions with
AND / OR / NOT / AT-LEAST-N gates, create their own custom blocks, and see / edit the
same rule as code. Rules can be tested in the UI and evaluated by the API.

The approved mockup is in `docs/rule-builder/mockup/` (4 screens, `.dc.html` files — open
them as HTML; ignore the `<x-dc>` / `{{ }}` templating, it is mockup tooling only).

| Screen | File | What it shows |
|---|---|---|
| 1 | `Main.dc.html` | Builder tab: sidebar link, block palette, canvas, settings panel, test panel |
| 2 | `CustomBlock.dc.html` | Build a custom block: computed fields, ALL/ANY groups, preview, tests |
| 3 | `CodeView.dc.html` | Visual / Code toggle, rule JSON, engine, checks, API, version history |
| 4 | `LogicBlocks.dc.html` | AND / OR / NOT / ≥N gate blocks and how to wire them |

## Why it is not built on the existing Shipping Rules

`ShippingRule` and its engine live in the private `ee/insiders` submodule. This feature
must be fully open-source and self-contained, so it ships its own engine and storage.

## Rule document — schema `karrio.rule/v1`

```jsonc
{
  "$schema": "karrio.rule/v1",
  "id": "rule_heavy_big",
  "name": "Heavy & big boxes",
  "priority": 1,
  "is_active": true,
  "units": { "weight": "kg", "dimension": "cm" },
  "root": Node
}
```

`Node` is one of:

| type | fields | exits |
|---|---|---|
| `condition` | `id`, `test: { field, op, value, unit? }` | `yes`, `no` |
| `gate` | `id`, `op: and \| or \| not \| at_least`, `n?` (for at_least), `inputs: (Test \| Gate \| CustomRef)[]` | `yes`, `no` |
| `custom` | `id`, `ref` (custom block key) | `yes`, `no` |
| `action` | `id`, `do: use_service \| select \| block_service`, `carrier?`, `service?`, `strategy?: cheapest \| fastest` | — (leaf) |

- Fields: `parcel.weight`, `parcel.length`, `parcel.width`, `parcel.depth` (= height),
  `parcel.quantity` (item count), `parcel.packaging_type`, `recipient.country_code`,
  `parcel.declared_value`, `options.<name>`, plus custom block computed fields.
- Operators: `eq, neq, gt, gte, lt, lte, in, not_in, between`.
- Units are normalised before comparing (lb→kg, oz→kg, g→kg, in→cm, mm→cm).
- `not` takes exactly one input. `at_least` needs `n` with 1 ≤ n ≤ inputs.length.

## Custom block — schema `karrio.block/v1`

```jsonc
{
  "$schema": "karrio.block/v1",
  "key": "fragile_oversized",           // ^[a-z][a-z0-9_]{1,62}$, unique per org
  "name": "Fragile & oversized",
  "computed": [
    { "key": "dim_weight", "expr": "(length * width * depth) / 5000", "unit": "kg" },
    { "key": "longest_side", "expr": "max(length, width, depth)", "unit": "cm" }
  ],
  "logic": Gate                            // ALL = and, ANY = or; nesting allowed
}
```

Computed `expr` is a tiny, safe arithmetic language: numbers, parcel field names,
`+ - * / ( )`, `min()`, `max()`, `round()`. **Never `eval`.** Parse it into an AST.

## Engine

`evaluate(rule, ctx) -> { action, trace }` — pure, no I/O. `trace` is the list of
`{ node, passed }` it walked. Gates short-circuit. Two implementations that MUST agree:

- TypeScript: `packages/rule-engine` (used by the dashboard for live tests).
- Python: `modules/rule_builder` (used by the API).

Parity is enforced by shared JSON fixtures in `packages/rule-engine/fixtures/*.json`
(input rule + ctx + expected action + trace) run by both test suites.

## Validation (the "Checks" panel and API 400 errors)

- Matches the JSON schema.
- Every `condition`, `gate`, `custom` has both `yes` and `no`.
- No cycles; node ids are unique.
- Custom refs exist; computed-field expressions parse.
- Warning (not error): action carrier is not connected for this org.

## API (REST, under `/v1/rule-builder/`)

- `GET/POST /rules`, `GET/PATCH/DELETE /rules/{id}` — PATCH bumps `version` and stores a
  `RuleVersion` snapshot with a message.
- `GET /rules/{id}/versions`.
- `POST /rules/{id}/evaluate` `{ parcel, recipient?, options? }` → `{ action, trace }`.
- `POST /rules/validate` `{ rule }` → `{ errors, warnings }`.
- `GET/POST /blocks`, `GET/PATCH/DELETE /blocks/{key}`.
- Org / test-mode scoped like other karrio resources.

## UI

- New sidebar item **Rule Builder** (badge NEW), routes mirroring `shipping-rules`
  (all 4 variants under `apps/dashboard/src/app/(base)/...`).
- List page → editor page. Editor = screen 1 layout: palette (Conditions, Logic, My blocks,
  Actions), React Flow canvas (drag from palette, YES/NO handles, delete, zoom, fit view),
  settings panel for the selected node, test panel that highlights the walked path.
- Visual / Code toggle: Code view edits JSON two-way with live validation, shows checks and
  version history.
- Custom block builder page (screen 2).
- Styling follows the dashboard's existing Tailwind / shadcn components.

## Out of scope (v1)

Hooking the engine into shipment purchase. Leave a documented extension point only.
