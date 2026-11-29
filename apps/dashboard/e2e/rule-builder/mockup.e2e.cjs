// Mockup validation (issue #6): renders each mockup in docs/rule-builder/mockup next to the
// matching app screen, writes side-by-side screenshots, and checks that every label the
// mockup promises is present in the real UI.
const { test, before, after } = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const { SHOTS, launch, open, connect, deleteEdge, fitView } = require("./helpers.cjs");

const MOCKUPS = path.resolve(__dirname, "../../../../docs/rule-builder/mockup");
const VIEWPORT = { width: 1440, height: 940 };
let browser;
before(async () => { browser = await launch(); });
after(async () => { await browser?.close(); });

/** Screenshot a mockup and an app page, then stitch them into one compare image. */
async function compare(name, mockupFile, appPage) {
  const ctx = await browser.newContext({ viewport: VIEWPORT });
  const mock = await ctx.newPage();
  await mock.goto(`file://${path.join(MOCKUPS, mockupFile)}`);
  const mockText = await mock.locator("body").innerText();
  const mockPng = await mock.screenshot();
  const appPng = await appPage.screenshot();
  const sheet = await ctx.newPage();
  await sheet.setViewportSize({ width: VIEWPORT.width * 2 + 24, height: VIEWPORT.height + 40 });
  const img = (b) => `data:image/png;base64,${b.toString("base64")}`;
  await sheet.setContent(`<body style="margin:0;background:#334155;font:13px sans-serif;color:#fff">
    <div style="display:flex;gap:24px"><div><div style="padding:6px">Mockup · ${mockupFile}</div><img src="${img(mockPng)}"></div>
    <div><div style="padding:6px">App · ${name}</div><img src="${img(appPng)}"></div></div></body>`);
  await sheet.screenshot({ path: path.join(SHOTS, `compare-${name}.png`) });
  await ctx.close();
  return mockText;
}

async function assertLabels(page, mockText, labels) {
  const appText = await page.locator("body").innerText();
  for (const label of labels) {
    assert.ok(mockText.toLowerCase().includes(label.toLowerCase()), `mockup should contain "${label}"`);
    assert.ok(appText.toLowerCase().includes(label.toLowerCase()), `app is missing mockup label "${label}"`);
  }
}

test("screen 1 · rule builder matches the mockup", async () => {
  const ctx = await browser.newContext({ viewport: VIEWPORT });
  const { page, errors } = await open(ctx, "/rule-builder/new");
  await page.getByTestId("rb-node-start").waitFor();
  await page.getByTestId("rb-node-condition_1").click();
  await page.getByTestId("rb-run-test").click();
  await page.getByTestId("rb-test-result").waitFor();
  const mockText = await compare("main", "Main.dc.html", page);
  await assertLabels(page, mockText, [
    "Rule Builder / Rules", "Visual", "Code", "Undo", "Run test", "Save rule",
    "Conditions · drag to canvas", "Logic", "How?", "AND", "OR", "NOT", "My blocks", "Fragile & oversized",
    "+ New custom block", "Actions", "Start", "Condition · Weight", "Weight > 5 kg ?", "Action · Use carrier",
    "Cheapest rate", "Box type", "Fit view", "Test path", "Other path", "Selected block", "Delete block",
    "Test a parcel", "Result", "Start → Weight",
  ]);
  assert.match(await page.getByTestId("rb-zoom-level").innerText(), /^\d+%$/);
  assert.deepEqual(errors, []);
  await ctx.close();
});

test("screen 2 · custom block builder matches the mockup", async () => {
  const ctx = await browser.newContext({ viewport: VIEWPORT });
  const { page, errors } = await open(ctx, "/rule-builder/blocks/new");
  await page.getByTestId("rb-block-editor").waitFor();
  const mockText = await compare("custom-block", "CustomBlock.dc.html", page);
  await assertLabels(page, mockText, [
    "Back to builder", "Rule Builder / My blocks / New", "Build a custom block", "Valid · 0 errors", "Cancel",
    "Save to My blocks", "Block name", "Key (used in code)", "Block type", "Computed fields", "Add field",
    "dim_weight", "longest_side", "Logic", "Block says YES when", "of these are true", "Condition",
    "Group (AND / OR)", "Preview on canvas", "Generated expression", "Copy", "Test cases", "Add test parcel",
  ]);
  // Selects must not clip their text (forms plugin padding vs. fixed heights).
  const clipped = await page.locator("select").evaluateAll((els) => els.filter((e) => e.offsetParent && e.scrollHeight > e.clientHeight + 1).length);
  assert.equal(clipped, 0, "no clipped select boxes");
  assert.deepEqual(errors, []);
  await ctx.close();
});

test("screen 3 · code view matches the mockup", async () => {
  const ctx = await browser.newContext({ viewport: VIEWPORT });
  const { page, errors } = await open(ctx, "/rule-builder/new");
  await page.getByTestId("rb-save").click();
  await page.waitForFunction(() => /rbr_/.test(location.hash));
  await page.getByTestId("rb-view-code").click();
  await page.getByTestId("rb-code-view").waitFor();
  const mockText = await compare("code", "CodeView.dc.html", page);
  await assertLabels(page, mockText, [
    "Rule Builder / Rules", "Edits here update the canvas live", "schema karrio.rule/v1", "Import JSON", "Save rule",
    "rule.json", "schema ok", "Checks", "Use from the API", "POST /v1/", "Version history",
  ]);
  const bg = await page.getByTestId("rb-code-editor").evaluate((e) => getComputedStyle(e).backgroundColor);
  assert.equal(bg, "rgb(17, 24, 39)", "dark JSON editor like the mockup");
  assert.deepEqual(errors, []);
  await ctx.close();
});

test("screen 4 · AND / OR / NOT gates match the mockup", async () => {
  const ctx = await browser.newContext({ viewport: VIEWPORT });
  const { page, errors } = await open(ctx, "/rule-builder/new");
  await page.getByTestId("rb-node-start").waitFor();
  await page.getByTestId("rb-palette-or").dblclick();
  await page.getByTestId("rb-palette-country").dblclick();
  await page.getByTestId("rb-node-condition_2").waitFor();
  await fitView(page);
  await deleteEdge(page, "start:out->condition_1");
  await deleteEdge(page, "condition_1:yes->action_1");
  await deleteEdge(page, "condition_1:no->action_2");
  await connect(page, "condition_1", "out", "gate_1", "inputs");
  await connect(page, "condition_2", "out", "gate_1", "inputs");
  await connect(page, "start", "out", "gate_1", "in");
  await connect(page, "gate_1", "yes", "action_1", "in");
  await connect(page, "gate_1", "no", "action_2", "in");
  await fitView(page);
  await page.getByTestId("rb-node-gate_1").click();
  const mockText = await compare("gates", "LogicBlocks.dc.html", page);
  await assertLabels(page, mockText, ["OR", "any input is YES", "YES", "NO", "Inputs (2)", "Same thing as code", "Action · Use carrier", "Cheapest rate"]);
  const gate = JSON.parse(await page.getByTestId("rb-gate-code").innerText());
  assert.deepEqual([gate.type, gate.op, gate.inputs.length], ["gate", "or", 2]);
  // Gate tile is a solid dark block, as in the mockup.
  const bg = await page.getByTestId("rb-node-gate_1").evaluate((e) => getComputedStyle(e).backgroundColor);
  assert.notEqual(bg, "rgb(255, 255, 255)");
  assert.deepEqual(errors, []);
  await ctx.close();
});
