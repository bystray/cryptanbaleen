// Периоды Залива отсчитываются от текущего времени, а не от последней сделки токена.
import test from "node:test";
import assert from "node:assert/strict";
import { bayView } from "../src/service.mjs";

const MIN = 60_000, NOW = Date.UTC(2026, 11, 9, 18, 0), TRADE = NOW - 90 * MIN, BUYER = "0x" + "1".repeat(40);

/* один кошелёк купил 2 % эмиссии полтора часа назад, после этого сделок не было */
const row = { wallet: BUYER, balance: 20_000_000, remaining: 20_000_000, peak: 20_000_000, buys: 1, entry_usd: 0.00001, cost_usd: 200, priced_amount: 20_000_000,
  realized_usd: 0, realized_unknown: 0, entry_at: new Date(TRADE).toISOString(), acts: JSON.stringify([[TRADE, 1]]), trades: JSON.stringify([[TRADE / 1000, 1, 20_000_000, 0.00001]]), ntr: 1 };
const store = {
  cursor: async () => 1, cursorAt: async () => NOW - MIN,
  getMeta: async (_, k) => (k === "last" ? { at: TRADE, px: 0.00001 } : null),
  loadPositions: async () => [row], positionsOf: async () => new Map(), loadLinks: async () => new Map(),
};

test("тихий токен: в «15 мин» изменений нет, в «3 ч» покупатель новый", async () => {
  const d = await bayView("offrouter", store, [], { now: NOW });
  assert.equal(d.asOf, NOW);
  assert.equal(d.lastTradeAt, TRADE);
  assert.equal(d.changes[0.25].fresh, 0);
  assert.equal(d.changes[1].fresh, 0);
  assert.equal(d.changes[3].fresh, 1);
});

test("сделка с временем блока впереди часов сервера остаётся в периоде", async () => {
  const d = await bayView("offrouter", store, [], { now: TRADE - 1000 });
  assert.equal(d.asOf, TRADE);
  assert.equal(d.changes[0.25].fresh, 1);
});

test("Залив на прошлый момент: сделок после него нет, периоды отсчитываются от него", async () => {
  const before = await bayView("offrouter", store, [], { at: TRADE - 1000 });
  assert.equal(before.rows.length, 0);
  assert.equal(before.asOf, TRADE - 1000);
  const after = await bayView("offrouter", store, [], { at: TRADE + 1000 });
  assert.equal(after.rows.length, 1);
  assert.equal(after.rows[0].remaining, 20_000_000);
  assert.equal(after.changes[0.25].fresh, 1);
});
