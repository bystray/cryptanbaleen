// Список связей под фигурой вмещает шесть кошельков: сначала берутся те, у кого есть фигура.
import test from "node:test";
import assert from "node:assert/strict";
import { bayView } from "../src/service.mjs";

const NOW = Date.UTC(2026, 11, 14, 12, 0), TRADE = NOW - 60_000;
const addr = (c) => "0x" + c.repeat(40);
const row = (wallet) => ({ wallet, balance: 20_000_000, remaining: 20_000_000, peak: 20_000_000, buys: 1, entry_usd: 0.00001, cost_usd: 200, priced_amount: 20_000_000,
  realized_usd: 0, realized_unknown: 0, entry_at: new Date(TRADE).toISOString(), acts: JSON.stringify([[TRADE, 1]]), trades: JSON.stringify([[TRADE / 1000, 1, 20_000_000, 0.00001]]), ntr: 1 });
const ME = addr("1"), DRAWN = addr("2"), GONE = ["3", "4", "5", "6", "7", "8"].map(addr);

/* шесть крупных переводов ушли кошелькам без фигуры, один мелкий — кошельку с фигурой */
const links = new Map([...GONE.map((w, i) => [ME + "|" + w, [1_000_000 + i, 1]]), [ME + "|" + DRAWN, [5, 1]]]);
const store = {
  cursor: async () => 1, cursorAt: async () => NOW,
  getMeta: async (_, k) => (k === "last" ? { at: TRADE, px: 0.00001 } : null),
  loadPositions: async () => [row(ME), row(DRAWN)], positionsOf: async () => new Map(), loadLinks: async () => links,
};

test("кошелёк с фигурой попадает в список, даже если его перевод самый мелкий", async () => {
  const d = await bayView("offrouter", store, [], { now: NOW });
  const list = d.rows.find((r) => r.wallet === ME).lkw.map((x) => x[0]);
  assert.equal(list.length, 6);
  assert.ok(list.includes(DRAWN));
  assert.ok(!list.includes(GONE[0]), "вытеснен самый мелкий из кошельков без фигуры");
});
