import { test } from "node:test";
import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { evaluate, validateBlock, validateRule, type CustomBlock, type Rule } from "../src/index.ts";

const dir = join(import.meta.dirname, "..", "fixtures");
for (const file of readdirSync(dir).filter((f) => f.endsWith(".json"))) {
  const fx = JSON.parse(readFileSync(join(dir, file), "utf8")) as {
    rule: Rule; blocks?: CustomBlock[];
    cases: { name: string; ctx: Parameters<typeof evaluate>[1]; expected: { action: string | null; trace: unknown } }[];
  };
  test(`${file}: fixture documents are valid`, () => {
    for (const b of fx.blocks ?? []) assert.deepEqual(validateBlock(b).errors, []);
    assert.deepEqual(validateRule(fx.rule, { blocks: fx.blocks }).errors, []);
  });
  for (const c of fx.cases) {
    test(`${file}: ${c.name}`, () => {
      const r = evaluate(fx.rule, c.ctx, { blocks: fx.blocks });
      assert.equal(r.action?.id ?? null, c.expected.action);
      assert.deepEqual(r.trace, c.expected.trace);
    });
  }
}
