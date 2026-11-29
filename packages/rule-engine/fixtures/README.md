Shared parity fixtures. Each file: `{ "name", "rule", "blocks"?, "cases": [{ "name", "ctx", "expected": { "action" (action id or null), "trace" } }] }`.
Both the TypeScript (`packages/rule-engine`) and Python (`modules/rule_builder`) test suites must pass every case.
Trace semantics: tree nodes by id; gate inputs as their own `id` or `<gateId>.<index>`; inputs skipped by short-circuit are absent; custom-block logic inputs use `<blockKey>.<index>`.
