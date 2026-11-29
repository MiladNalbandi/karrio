const { chromium } = require("playwright");
const path = require("node:path");
const fs = require("node:fs");

const OUT = process.env.RB_E2E_OUT || path.join(__dirname, ".out");
const SHOTS = process.env.RB_E2E_SHOTS || path.join(OUT, "screenshots");
fs.mkdirSync(SHOTS, { recursive: true });

async function launch() {
  const exe = process.env.CHROME || (fs.existsSync("/usr/bin/chromium") ? "/usr/bin/chromium" : undefined);
  return chromium.launch(exe ? { executablePath: exe } : {});
}

/** Opens the harness at a hash route and collects page errors. */
async function open(context, route = "/rule-builder") {
  const page = await context.newPage();
  const errors = [];
  page.on("pageerror", (e) => errors.push(e.message));
  page.on("console", (m) => { if (m.type() === "error") errors.push(m.text()); });
  await page.goto(`file://${OUT}/index.html#${route}`);
  return { page, errors };
}

/** Drags a connection from one node handle to another and waits for the edge. */
async function connect(page, src, sh, dst, th) {
  const a = await page.locator(`.react-flow__handle[data-nodeid="${src}"][data-handleid="${sh}"]`).boundingBox();
  const b = await page.locator(`.react-flow__handle[data-nodeid="${dst}"][data-handleid="${th}"]`).boundingBox();
  await page.mouse.move(a.x + a.width / 2, a.y + a.height / 2);
  await page.mouse.down();
  await page.mouse.move(b.x + b.width / 2, b.y + b.height / 2, { steps: 12 });
  await page.mouse.up();
  await page.locator(`[data-testid="rf__edge-${src}:${sh}->${dst}"]`).waitFor();
}

async function deleteEdge(page, id) {
  await page.locator(`[data-testid="rf__edge-${id}"]`).click({ force: true });
  await page.keyboard.press("Delete");
  await page.locator(`[data-testid="rf__edge-${id}"]`).waitFor({ state: "detached" });
}

async function fitView(page) {
  await page.getByRole("button", { name: /fit view/i }).click().catch(() => {});
  await page.waitForTimeout(250);
}

const apiCalls = (page) => page.evaluate(() => window.__rbCalls.filter((c) => c.method !== "get"));

module.exports = { OUT, SHOTS, launch, open, connect, deleteEdge, fitView, apiCalls };
