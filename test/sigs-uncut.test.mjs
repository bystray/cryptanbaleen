import test from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { listSignatures } from "../src/solana-load.mjs";

const sigs = (times) => times.map((t, i) => ({ signature: "s" + i, slot: 100 - i, blockTime: t, err: null })); // от новых к старым
const fake = (list) => ({ official: async (_m, [, o]) => (o.until ? [] : list) });
const file = () => join(mkdtempSync(join(tmpdir(), "sigs-")), "x.jsonl");

test("токен моложе окна: окно ничего не отрезает", async () => {
  const now = Math.floor(Date.now() / 1000);
  const out = await listSignatures(fake(sigs([now - 100, now - 3600, now - 7200])), "m", { sinceSec: now - 7 * 86400, file: file() });
  assert.equal(out.length, 3);
  assert.equal(out.uncut, true);
});

test("токен старше окна: окно отрезает часть", async () => {
  const now = Math.floor(Date.now() / 1000);
  const out = await listSignatures(fake(sigs([now - 100, now - 10 * 86400])), "m", { sinceSec: now - 7 * 86400, file: file() });
  assert.equal(out.length, 1);
  assert.equal(out.uncut, false);
});

test("без окна uncut верно, если дошли до начала", async () => {
  const out = await listSignatures(fake(sigs([5, 4])), "m", { file: file() });
  assert.equal(out.uncut, true);
});
