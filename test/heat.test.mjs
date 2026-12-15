import { test } from "node:test";
import assert from "node:assert/strict";
import { heatRow } from "../src/heat.mjs";

const base = { key: "k", symbol: "K", name: "Kay", chain: "solana", price: 2, cap: 2000, stale: false };

test("heatRow: медиана входа китов относительно рынка", () => {
  const r = heatRow({ ...base, whales: { n: 3, pct: 12.5, median: 3 } }, 4.2);
  assert.equal(r.rel, 0.5); // вход на 50 % выше цены: киты в минусе
  assert.equal(r.whales, 3);
  assert.equal(r.share, 12.5);
  assert.equal(r.d24, 4.2);
  assert.equal(heatRow({ ...base, whales: { n: 1, pct: 1, median: 1 } }, null).rel, -0.5);
});

test("heatRow: без китов или без цены медианы и отношения нет", () => {
  const none = heatRow({ ...base, whales: { n: 0, pct: 0, median: null } }, null);
  assert.equal(none.median, null);
  assert.equal(none.rel, null);
  assert.equal(heatRow({ ...base, price: null, cap: null, whales: { n: 2, pct: 3, median: 1 } }, null).rel, null);
});
