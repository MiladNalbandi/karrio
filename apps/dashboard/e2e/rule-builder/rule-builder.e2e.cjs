// End-to-end flows for the Rule Builder (issue #6). Run with: node --test apps/dashboard/e2e/rule-builder/
const { test, before, after } = require("node:test");
const assert = require("node:assert/strict");
const path = require("node:path");
const { SHOTS, launch, open, connect, deleteEdge, fitView, apiCalls } = require("./helpers.cjs");

let browser;
before(async () => { browser = await launch(); });
after(async () => { await browser?.close(); });
const newContext = () => browser.newContext({ viewport: { width: 1440, height: 940 } });

test("create a rule with drag, gates and test panel, then save and reload", async () => {
  const ctx = await newContext();
  const { page, errors } = await open(ctx);

  // List: empty state -> New rule.
  await page.getByText("No rules yet").waitFor();
  await page.getByRole("link", { name: "New rule" }).click();
  await page.getByTestId("rb-node-start").waitFor();
  assert.match(await page.getByTestId("rb-node-condition_1").innerText(), /Weight > 5 kg/);

  // Drag an OR gate and a Country condition from the palette onto the canvas.
  await page.getByTestId("rb-palette-or").dragTo(page.getByTestId("rb-canvas"), { targetPosition: { x: 420, y: 560 } });
  await page.getByTestId("rb-node-gate_1").waitFor();
  assert.match(await page.getByTestId("rb-settings").innerText(), /Logic gate/);
  await page.getByTestId("rb-palette-country").dragTo(page.getByTestId("rb-canvas"), { targetPosition: { x: 160, y: 620 } });
  await page.getByTestId("rb-node-condition_2").waitFor();
  await page.getByLabel("Value").fill("CA");
  assert.match(await page.getByTestId("rb-node-condition_2").innerText(), /CA/);

  // Rewire: Start -> OR(weight > 5, country = CA) -> YES action_1 / NO action_2.
  await fitView(page);
  await deleteEdge(page, "start:out->condition_1");
  await deleteEdge(page, "condition_1:yes->action_1");
  await deleteEdge(page, "condition_1:no->action_2");
  await connect(page, "condition_1", "out", "gate_1", "inputs");
  await connect(page, "condition_2", "out", "gate_1", "inputs");
  await connect(page, "start", "out", "gate_1", "in");
  await connect(page, "gate_1", "yes", "action_1", "in");
  await connect(page, "gate_1", "no", "action_2", "in");

  await page.getByTestId("rb-node-gate_1").click();
  const gate = JSON.parse(await page.getByTestId("rb-gate-code").innerText());
  assert.equal(gate.op, "or");
  assert.equal(gate.inputs.length, 2);

  // Test panel: 7 kg goes YES through the OR gate.
  await page.getByTestId("rb-run-test").click();
  await page.getByTestId("rb-test-result").waitFor();
  assert.match(await page.getByTestId("rb-test-result").innerText(), /dhl_express/);
  assert.equal(await page.getByTestId("rb-node-gate_1").getAttribute("data-traced"), "true");
  assert.ok((await page.locator(".react-flow__edge.animated").count()) > 0, "traced path is highlighted");
  await page.screenshot({ path: path.join(SHOTS, "app-main.png") });

  // Save -> POST, then the router moves to the new id.
  await page.getByLabel("Rule name").fill("Heavy & big boxes");
  await page.getByTestId("rb-save").click();
  await page.waitForFunction(() => location.hash === "#/rule-builder/rbr_1");
  const [create] = await apiCalls(page);
  assert.equal(create.method, "post");
  assert.equal(create.url, "/v1/rule-builder/rules");
  assert.equal(create.body.rule.$schema, "karrio.rule/v1");
  assert.equal(create.body.rule.root.type, "gate");
  assert.equal(create.body.rule.root.op, "or");

  // Reload: the saved rule comes back from the API with the same graph.
  await page.reload();
  await page.getByTestId("rb-node-gate_1").waitFor();
  assert.equal(await page.getByLabel("Rule name").inputValue(), "Heavy & big boxes");
  assert.match(await page.getByTestId("rb-node-condition_2").innerText(), /CA/);
  assert.equal(await page.locator('[data-testid="rf__edge-gate_1:no->action_2"]').count(), 1);

  // Edit and save again -> PATCH bumps the version.
  await page.getByTestId("rb-node-condition_1").click();
  await page.getByLabel("Value").fill("10");
  await page.getByTestId("rb-save").click();
  await page.waitForFunction(() => window.__rbCalls.some((c) => c.method === "patch"));
  const patch = (await apiCalls(page)).find((c) => c.method === "patch");
  assert.equal(patch.status, 200);

  // List shows the rule with version 2; toggling active is a PATCH too.
  await page.goto(page.url().replace(/#.*$/, "#/rule-builder"));
  const row = page.getByTestId("rb-rule-row");
  await row.waitFor();
  assert.match(await row.innerText(), /Heavy & big boxes[\s\S]*v2/);
  await page.getByLabel("Active Heavy & big boxes").click();
  await page.waitForFunction(() => /v3/.test(document.querySelector('[data-testid="rb-rule-row"]').innerText));
  assert.deepEqual(errors, []);
  await ctx.close();
});

test("a missing exit blocks saving with clear errors", async () => {
  const ctx = await newContext();
  const { page, errors } = await open(ctx, "/rule-builder/new");
  await page.getByTestId("rb-node-action_2").click();
  await page.getByRole("button", { name: "Delete block" }).click();
  await page.getByTestId("rb-save").click();
  await page.getByTestId("rb-issues").waitFor();
  assert.match(await page.getByTestId("rb-issues").innerText(), /Missing "NO" exit/);
  assert.equal((await apiCalls(page)).length, 0);
  assert.deepEqual(errors, []);
  await ctx.close();
});

test("custom block: build, test, save, then use it in a rule", async () => {
  const ctx = await newContext();
  const { page, errors } = await open(ctx, "/rule-builder/new");
  await page.getByTestId("rb-new-block").click();
  await page.getByTestId("rb-block-editor").waitFor();
  assert.match(await page.getByTestId("rb-block-status").innerText(), /Valid · 0 errors/);
  assert.equal(await page.getByTestId("rb-test-result-0").innerText(), "YES");
  assert.equal(await page.getByTestId("rb-test-result-1").innerText(), "NO");
  await page.locator("#rb-block-name").fill("Big fragile parcel");
  assert.equal(await page.locator("#rb-block-key").inputValue(), "big_fragile_parcel");

  await page.getByTestId("rb-computed-0").getByLabel("Expression").fill("(length * width");
  assert.match(await page.getByTestId("rb-computed-0").innerText(), /Expected "\)"/);
  await page.getByTestId("rb-block-save").click();
  assert.equal((await apiCalls(page)).length, 0, "invalid block is not posted");
  await page.getByTestId("rb-computed-0").getByLabel("Expression").fill("(length * width * depth) / 5000");
  await page.screenshot({ path: path.join(SHOTS, "app-custom-block.png") });

  await page.getByTestId("rb-block-save").click();
  await page.waitForFunction(() => location.hash === "#/rule-builder/blocks/big_fragile_parcel");
  const [post] = await apiCalls(page);
  assert.equal(post.url, "/v1/rule-builder/blocks");
  assert.equal(post.body.block.$schema, "karrio.block/v1");

  // Reload the block page: it now opens in edit mode with a locked key.
  await page.reload();
  await page.getByTestId("rb-block-editor").waitFor();
  assert.equal(await page.locator("#rb-block-key").isDisabled(), true);

  // Use it in a rule: it appears under My blocks and can be dropped on the canvas.
  await page.goto(page.url().replace(/#.*$/, "#/rule-builder/new"));
  await page.getByTestId("rb-palette-big-fragile-parcel").waitFor();
  await page.getByTestId("rb-palette-big-fragile-parcel").dblclick();
  const custom = page.locator('[data-testid^="rb-node-custom_"]').first();
  await custom.waitFor();
  assert.match(await custom.innerText(), /Big fragile parcel/);

  // Deleting a block that a saved rule uses is refused by the API (409).
  const id = (await custom.getAttribute("data-testid")).replace("rb-node-", "");
  await fitView(page);
  await deleteEdge(page, "condition_1:yes->action_1");
  await connect(page, "condition_1", "yes", id, "in");
  await connect(page, id, "yes", "action_1", "in");
  await page.getByTestId("rb-palette-cheapest-rate").dblclick();
  const last = await page.locator('[data-testid^="rb-node-action_"]').last().getAttribute("data-testid");
  await connect(page, id, "no", last.replace("rb-node-", ""), "in");
  await page.getByTestId("rb-save").click();
  await page.waitForFunction(() => /rbr_/.test(location.hash));
  const status = await page.evaluate(() => window.__rbApi("delete", "/v1/rule-builder/blocks/big_fragile_parcel"));
  assert.equal(status, 409);
  assert.deepEqual(errors, []);
  await ctx.close();
});

test("code view: two-way JSON editing, checks, versions and save", async () => {
  const ctx = await newContext();
  const { page, errors } = await open(ctx, "/rule-builder/new");
  await page.getByTestId("rb-node-start").waitFor();
  await page.getByTestId("rb-save").click();
  await page.waitForFunction(() => /rbr_/.test(location.hash));
  await page.getByTestId("rb-node-start").waitFor();

  await page.getByTestId("rb-view-code").click();
  const editor = page.getByTestId("rb-code-editor");
  const text = await editor.inputValue();
  assert.equal(JSON.parse(text).$schema, "karrio.rule/v1");
  assert.match(await page.getByTestId("rb-code-status").innerText(), /schema ok/);
  assert.match(await page.getByTestId("rb-checks").innerText(), /JSON matches schema[\s\S]*Every condition has YES and NO[\s\S]*No loops/);
  assert.match(await page.getByTestId("rb-versions").innerText(), /v1/);
  await page.screenshot({ path: path.join(SHOTS, "app-code.png") });

  await editor.fill('{\n  "id": 1,\n  oops\n}');
  assert.match(await page.getByTestId("rb-code-status").innerText(), /syntax error · line 3/);
  await page.getByTestId("rb-view-visual").click();
  assert.equal(await page.getByTestId("rb-code-view").count(), 1, "stays in code on invalid JSON");

  await editor.fill(text.replace('"name": "New rule"', '"name": "From code"').replace('"value": 5', '"value": 9'));
  await page.getByTestId("rb-save").click();
  await page.waitForFunction(() => window.__rbCalls.some((c) => c.method === "patch"));
  const patch = (await apiCalls(page)).find((c) => c.method === "patch");
  assert.equal(patch.body.rule.name, "From code");
  await page.getByTestId("rb-view-visual").click();
  await page.getByTestId("rb-canvas").waitFor();
  assert.match(await page.getByTestId("rb-node-condition_1").innerText(), /Weight > 9 kg/);

  await page.reload();
  await page.getByTestId("rb-view-code").click();
  assert.match(await page.getByTestId("rb-versions").innerText(), /v2[\s\S]*v1/);
  assert.deepEqual(errors, []);
  await ctx.close();
});
