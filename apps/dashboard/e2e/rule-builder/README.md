# Rule Builder E2E

Playwright end-to-end tests for the Rule Builder pages (list, rule editor, custom block builder, code view).

`build.mjs` bundles the real pages and the real `@karrio/hooks/rule-builder` with esbuild and the dashboard
Tailwind config. Only auth/HTTP (`stubs/karrio.tsx`), routing and toasts are replaced. `stubs/api.ts` is an
in-memory copy of the `/v1/rule-builder` REST contract stored in localStorage, so save + reload works.

    npm run test:e2e:rule-builder -w apps/dashboard   # or: CHROME=/usr/bin/chromium ...

- `rule-builder.e2e.cjs`: create rule, drag blocks, wire gates, test panel, save, reload, versions, custom blocks, code view.
- `mockup.e2e.cjs`: renders each `docs/rule-builder/mockup/*.dc.html` next to the matching app screen,
  writes `.out/screenshots/compare-*.png`, and checks every mockup label is present in the app.

These tests do not hit the Django API; the server side is covered by `modules/rule_builder` tests.
