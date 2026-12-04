// Прибыльные кошельки: порог оборота, отбор, общий список по токенам. Без сети и базы.
import test from "node:test";
import assert from "node:assert/strict";
import { turnoverOf, tokenLeaders, crossLeaders } from "../src/leaders.mjs";
import { leadersView } from "../src/service.mjs";

/* trades: [сек, код (1 покупка, 2 продажа, 3 приход), токены, цена] */
const row = (wallet, trades, extra = {}) => ({ wallet, trades: JSON.stringify(trades), ntr: trades.length, realized_usd: 0, priced_amount: 0, cost_usd: 0, unpriced_amount: 0, remaining: 0, ...extra });
const buySell = (usd, profit) => [[1, 1, usd, 1], [2, 2, usd + profit, 1]]; // купил на usd, продал на usd+profit

test("оборот: покупки и продажи с ценой, без цены и без переводов не считаются", () => {
  assert.deepEqual(turnoverOf([[1, 1, 100, 2], [2, 2, 50, 3], [3, 1, 10, 0], [4, 3, 999, 5], [5, 4, 999, 5]]), { usd: 350, sells: 1 });
});

test("токен: порог оборота 500, только плюс, relay и служебные отсеиваются, порядок по итогу", () => {
  const rows = [
    row("big", buySell(300, 40), { realized_usd: 40 }),      // оборот 640, +40
    row("best", buySell(400, 100), { realized_usd: 100 }),   // оборот 900, +100
    row("small", buySell(100, 50), { realized_usd: 50 }),    // оборот 250 — ниже порога
    row("loser", buySell(400, -30), { realized_usd: -30 }),  // минус
    row("svc", buySell(400, 100), { realized_usd: 100 }),    // служебный
    row("relay", [[1, 3, 1000, 1], [2, 1, 10, 1], [3, 2, 1010, 1]], { realized_usd: 500 }), // пришёл в основном переводом
  ];
  const out = tokenLeaders(rows, null, { skip: (w) => w === "svc" });
  assert.deepEqual(out.map((x) => x.wallet), ["best", "big"]);
  assert.equal(out[0].turnover, 900);
  assert.equal(out[0].approx, false);
});

test("открытая часть входит в итог, усечённые операции дают approx", () => {
  const open = row("held", [[1, 1, 100, 5]], { priced_amount: 100, cost_usd: 500, remaining: 100, realized_usd: 0, ntr: 1 });
  const cut = row("cut", buySell(400, 100), { realized_usd: 100, ntr: 9 });
  const [a, b] = tokenLeaders([open, cut], 6.5, { rule: { minTurnoverUsd: 500, top: 10 } }); // open: 100*6.5-500 = +150; оборот 500
  assert.equal(a.wallet, "held"); assert.equal(a.total, 150); assert.equal(a.held, true);
  assert.equal(b.wallet, "cut"); assert.equal(b.approx, true);
});

test("общий список: прошёл порог минимум в двух токенах, не обязательно в топ-10", () => {
  const mk = (w, t) => ({ wallet: w, total: t, turnover: 1000, sells: 2, approx: false, held: false });
  const rule = { minTurnoverUsd: 500, top: 1, minTokens: 2 };
  const by = { a: [mk("x", 90), mk("y", 80), mk("z", 70)], b: [mk("y", 60), mk("x", 50)], c: [mk("y", 10)] };
  const out = crossLeaders(by, { rule });
  assert.deepEqual(out.map((e) => e.wallet), ["y", "x"]); // y в трёх токенах, x в двух; z один — не входит
  assert.equal(out[0].tokens.length, 3);
  assert.deepEqual(out[0].tokens.map((t) => [t.key, t.rank, t.top]), [["a", 2, false], ["b", 1, true], ["c", 1, true]]);
  assert.equal(out[1].total, 140);
});

test("ответ сервера: сети раздельно, скрытый токен только администратору, ответ кэшируется", async () => {
  const tok = (address, chain, extra = {}) => ({ address, chain, symbol: address.toUpperCase(), name: address, public: true, ...extra });
  const tokens = { a: tok("a"), b: tok("b", "elysium"), hid: tok("hid", undefined, { public: false }), s1: tok("s1", "solana"), s2: tok("s2", "solana") };
  const good = (w, p = 100) => row(w, buySell(400, p), { realized_usd: p });
  const data = { a: [good("w1"), good("w2")], b: [good("w1"), good("w3")], hid: [good("w2"), good("w3")], s1: [good("w1")], s2: [good("w4")] };
  let loads = 0;
  const store = { async loadPositions(addr) { loads++; return data[addr]; }, async getMeta() { return null; } };
  const pub = await leadersView(store, { tokens, now: 0 });
  assert.deepEqual(pub.evm.cross.map((e) => e.wallet), ["w1"]);
  assert.deepEqual(pub.solana.cross, []);               // w1 есть только в одном токене Solana
  assert.deepEqual(pub.evm.tokens.map((t) => t.key), ["a", "b"]);
  const n = loads;
  await leadersView(store, { tokens, now: 1000 });
  assert.equal(loads, n);                               // из кэша
  const adm = await leadersView(store, { tokens, hidden: true, now: 2000 });
  assert.deepEqual(adm.evm.cross.map((e) => e.wallet).sort(), ["w1", "w2", "w3"]);
});
