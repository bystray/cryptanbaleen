import { test } from "node:test";
import assert from "node:assert/strict";
import { heatRow, whaleMoves } from "../src/heat.mjs";

const base = { key: "k", symbol: "K", name: "Kay", chain: "solana", price: 2, cap: 2000, stale: false };
const SUP = 1_000_000, NOW = 1_700_000_000_000, sec = (msAgo) => Math.round((NOW - msAgo) / 1000), MIN = 60_000, HOUR = 3_600_000;
const w = (wallet, balance, trades, o = {}) => ({ wallet, balance, peak: Math.max(balance, ...trades.map((t) => t[2])), entry_usd: 1, buys: 1, trades: JSON.stringify(trades), ntr: trades.length, ...o });

test("heatRow: медиана и доля китов", () => {
  const r = heatRow({ ...base, whales: { n: 3, pct: 12.5, median: 3 } }, 4.2, { 1: [1, 0] });
  assert.equal(r.median, 3);
  assert.equal(r.whales, 3);
  assert.equal(r.share, 12.5);
  assert.equal(r.d24, 4.2);
  assert.deepEqual(r.moves, { 1: [1, 0] });
});

test("heatRow: без китов медианы нет", () => {
  assert.equal(heatRow({ ...base, whales: { n: 0, pct: 0, median: null } }, null).median, null);
});

test("whaleMoves: кто стал китом и кто перестал, по периодам", () => {
  const rows = [
    w("new", 20_000, [[sec(30 * MIN), 1, 15_000, 1]]), // час назад было 0,5 %: стал китом
    w("gone", 5_000, [[sec(30 * MIN), 2, 15_000, 1]]), // час назад было 2 %: перестал
    w("old", 30_000, [[sec(200 * HOUR), 1, 30_000, 1]]), // кит и неделю назад, и сейчас
    w("late", 20_000, [[sec(3 * HOUR), 1, 20_000, 1]]), // купил 3 ч назад: за 6 ч стал китом, за час нет
    w("fish", 2_000, [[sec(30 * MIN), 1, 2_000, 1]]), // никогда не был китом
    w("0x000000000000000000000000000000000000dead", 90_000, [[sec(30 * MIN), 3, 90_000, 0]]),
    w("svc", 50_000, [[sec(30 * MIN), 1, 50_000, 1]]),
    w("mech", 40_000, [[sec(30 * MIN), 3, 40_000, 0]], { entry_usd: null, buys: 0 }),
    w("cut", 20_000, [[sec(30 * MIN), 1, 1_000, 1]], { ntr: 50 }), // сделок сохранено меньше, чем было: начало неизвестно
  ];
  const m = whaleMoves(rows, SUP, { svc: new Set(["svc"]), now: NOW });
  assert.deepEqual(m[1], [1, 1]);
  assert.deepEqual(m[6], [2, 1]);
  assert.deepEqual(m[168], [2, 1]);
});

test("whaleMoves: периоды по умолчанию — час, 3 часа, 6 часов, сутки, неделя", () => {
  const rows = [w("new", 20_000, [[sec(2 * HOUR), 1, 20_000, 1]])]; // купил 2 ч назад: за час китом уже был, за 3 ч и дальше стал
  const m = whaleMoves(rows, SUP, { now: NOW });
  assert.deepEqual(Object.keys(m), ["1", "3", "6", "24", "168"]);
  assert.deepEqual([m[1], m[3], m[24]], [[0, 0], [1, 0], [1, 0]]);
});
