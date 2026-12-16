import { test } from "node:test";
import assert from "node:assert/strict";
import { heatRow, whaleMoves, whalePL, priceThen, whalePulse, rankPulse, pulseProof } from "../src/heat.mjs";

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
  const pair = (h) => m[h].slice(0, 2);
  assert.deepEqual(pair(1), [1, 1]);
  assert.deepEqual(pair(6), [2, 1]);
  assert.deepEqual(pair(168), [2, 1]);
});

test("whaleMoves: периоды по умолчанию — час, 3 часа, 6 часов, сутки, неделя", () => {
  const rows = [w("new", 20_000, [[sec(2 * HOUR), 1, 20_000, 1]])]; // купил 2 ч назад: за час китом уже был, за 3 ч и дальше стал
  const m = whaleMoves(rows, SUP, { now: NOW });
  assert.deepEqual(Object.keys(m), ["1", "3", "6", "24", "168"]);
  assert.deepEqual([m[1], m[3], m[24]].map((x) => x.slice(0, 2)), [[0, 0], [1, 0], [1, 0]]);
});

test("whaleMoves: изменение доли китов и медианы входа за период", () => {
  const rows = [
    w("a", 20_000, [[sec(10 * HOUR), 1, 20_000, 1]]), // кит давно, вход 1
    w("b", 20_000, [[sec(30 * MIN), 1, 20_000, 3]]), // стал китом полчаса назад по цене 3
  ];
  const [joined, left, dShare, medThen, medNow] = whaleMoves(rows, SUP, { now: NOW, hours: [1] })[1];
  assert.deepEqual([joined, left], [1, 0]);
  assert.equal(dShare, 2); // 20 000 из 1 000 000 = 2 п.п.
  assert.equal(medThen, 1); // час назад китом был один «a»
  assert.equal(medNow, 2); // сейчас два кита со входами 1 и 3
});

test("whaleMoves: без китов на начало периода медианы входа нет", () => {
  const rows = [w("b", 20_000, [[sec(30 * MIN), 1, 20_000, 3]])];
  const [joined, , dShare, medThen, medNow] = whaleMoves(rows, SUP, { now: NOW, hours: [1] })[1];
  assert.equal(joined, 1);
  assert.equal(dShare, 2);
  assert.equal(medThen, null);
  assert.equal(medNow, 3);
});

test("whalePL: реализованный и нереализованный P/L нынешних китов и изменение суммы за период", () => {
  /* купил 20 000 по 1 неделю с лишним назад, час с половиной назад продал 5 000 по 3: реализовано 10 000 */
  const r = w("a", 15_000, [[sec(200 * HOUR), 1, 20_000, 1], [sec(90 * MIN), 2, 5_000, 3]], { remaining: 15_000, priced_amount: 15_000, cost_usd: 15_000, realized_usd: 10_000 });
  const fish = w("b", 100, [[sec(200 * HOUR), 1, 100, 1]], { remaining: 100, priced_amount: 100, cost_usd: 100, realized_usd: 0 });
  const pl = whalePL([r, fish], SUP, { price: 2, priceAt: () => 1, now: NOW, hours: [1, 3] });
  assert.deepEqual(pl.now, { realized: 10_000, unrealized: 15_000 });
  /* час назад: уже продал, цена 1 → 10 000 + 0; сейчас 10 000 + 15 000. Три часа назад: ещё не продавал, P/L 0 */
  assert.deepEqual(pl.change, { 1: { realized: 0, unrealized: 15_000 }, 3: { realized: 10_000, unrealized: 15_000 } });
});

test("whalePL: у токена моложе периода изменение — весь нынешний P/L с пометкой young", () => {
  const r = w("a", 20_000, [[sec(5 * HOUR), 1, 20_000, 1]], { remaining: 20_000, priced_amount: 20_000, cost_usd: 20_000, realized_usd: 0 });
  const priceAt = (at) => (at >= NOW - 6 * HOUR ? 1 : null);
  const pl = whalePL([r], SUP, { price: 2, priceAt, born: NOW - 6 * HOUR, now: NOW, hours: [1, 168] });
  assert.equal(pl.change[1].young, undefined);
  assert.deepEqual(pl.change[168], { realized: 0, unrealized: 20_000, young: true });
  /* цены нет по другой причине (время запуска неизвестно) — по-прежнему «нет данных» */
  assert.equal(whalePL([r], SUP, { price: 2, priceAt, now: NOW, hours: [168] }).change[168], null);
});

test("whalePL: без цены ничего не считается; priceThen берёт минутную свечу, иначе часовую", () => {
  assert.deepEqual(whalePL([], SUP, { now: NOW }), { now: null, change: {} });
  const hours = [[NOW - 5 * HOUR, 1, 1, 1, 2]], minutes = [[NOW - 30 * MIN, 1, 1, 1, 7]];
  assert.equal(priceThen(NOW, minutes, hours), 7);
  assert.equal(priceThen(NOW - 2 * HOUR, minutes, hours), 2);
  assert.equal(priceThen(NOW - 10 * HOUR, minutes, hours), null);
});

const pos = (wallet, balance, trades) => w(wallet, balance, trades, { remaining: balance, priced_amount: balance, cost_usd: balance, realized_usd: 0 });
const old = sec(200 * HOUR), recent = sec(2 * HOUR);

test("whalePulse: продавший всё не выпадает; прибыль и убыток не гасят друг друга", () => {
  const rows = [
    pos("out", 0, [[old, 1, 20_000, 1], [recent, 2, 20_000, 1.1]]), // вышел с прибылью 2000
    pos("cut", 15_000, [[old, 1, 20_000, 1], [recent, 2, 5_000, 0.6]]), // убыток 2000
  ];
  assert.deepEqual(whalePulse(rows, SUP, { price: 1, now: NOW }), { type: "profit", value: 2000, other: -2000, usd: 2000 });
});

test("whalePulse: перевод не накопление и не распределение, сделка — да", () => {
  const moved = [pos("a", 0, [[old, 1, 20_000, 1], [recent, 4, 20_000, 0]])];
  assert.equal(whalePulse(moved, SUP, { price: 1, now: NOW }), null);
  const bought = [pos("b", 30_000, [[old, 1, 20_000, 1], [recent, 1, 10_000, 1]])];
  assert.deepEqual(whalePulse(bought, SUP, { price: 2, now: NOW }), { type: "accumulation", value: 1, usd: 20_000 });
});

test("whalePulse: бумажное изменение — только выше обоих порогов; без цены и без событий — null", () => {
  const rows = [pos("a", 20_000, [[old, 1, 20_000, 1]])];
  const at = (unrealized) => whalePulse(rows, SUP, { price: 1, now: NOW, pl: { change: { 24: { realized: 0, unrealized } } } });
  assert.deepEqual(at(-2500), { type: "unrealized", value: -2500, usd: 2500 });
  assert.equal(at(1500), null);
  assert.equal(at(0), null);
  assert.equal(whalePulse(rows, SUP, { now: NOW }), null);
});

test("rankPulse: реализации выше остатков и бумажных, не больше трёх", () => {
  const out = rankPulse([{ type: "unrealized", usd: 9000 }, { type: "accumulation", usd: 500 }, { type: "loss", usd: 100 }, { type: "unrealized", usd: 3000 }]);
  assert.deepEqual(out.map((e) => e.type + e.usd), ["loss100", "accumulation500", "unrealized9000"]);
});

test("pulseProof: кошельки складываются в число карточки; без вклада в список не попадают", () => {
  const rows = [
    pos("out", 0, [[old, 1, 20_000, 1], [recent, 2, 20_000, 1.1]]), // +2000
    pos("cut", 15_000, [[old, 1, 20_000, 1], [recent, 2, 5_000, 0.6]]), // −2000
    pos("idle", 20_000, [[old, 1, 20_000, 1]]),
  ];
  const sold = pulseProof("profit", rows, SUP, { price: 1, now: NOW });
  assert.deepEqual(sold.wallets.map((w) => [w.wallet, Math.round(w.delta)]).sort(), [["cut", -2000], ["out", 2000]]);
  const bought = pulseProof("accumulation", [pos("b", 30_000, [[old, 1, 20_000, 1], [recent, 1, 10_000, 1]])], SUP, { price: 2, now: NOW });
  assert.equal(bought.wallets[0].delta, 1);
  assert.deepEqual(bought.totals, { traded: 1, held: 1 });
  const paper = pulseProof("unrealized", [pos("a", 20_000, [[old, 1, 20_000, 1]], { remaining: 20_000 })], SUP, { price: 1, now: NOW, priceAt: () => 1.5 });
  assert.equal(Math.round(paper.wallets[0].delta), -10_000);
});
