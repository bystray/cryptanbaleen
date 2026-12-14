import { test } from "node:test";
import assert from "node:assert/strict";
import { buildHistory, minuteCandles, holderSeries, dealSeries, positionsAt, medianSeries } from "../src/wall-history.mjs";
import { stateAt, statesAt, wallInputs, bucketCandles, encodeMarks, decodeMarks, holdersAt, walletTimeline, walletAt, tradeCounts, calmBelow } from "../server/public/history-core.js";

const SUPPLY = 1000;
const row = (wallet, trades, balance, remaining, entry) => ({ wallet, trades: JSON.stringify(trades), ntr: trades.length, balance, remaining, entry_usd: entry });

test("прошлое восстанавливается по сделкам по LIFO, перевод несёт цену отправителя", () => {
  const rows = [
    row("a", [[10, 1, 100, 1, null], [20, 1, 100, 3, null], [30, 2, 50, 5, null], [40, 4, 50, null, "b"]], 100, 100, 1),
    row("b", [[40, 3, 50, null, "a"]], 50, 50, 5 / 3), // перевод несёт средний вход отправителя
  ];
  const h = buildHistory({ rows, supply: SUPPLY });
  const a = h.points[h.wallets.indexOf("a")], b = h.points[h.wallets.indexOf("b")];
  assert.deepEqual(stateAt(a, 9), null);
  assert.deepEqual(stateAt(a, 15), [10, 1]);
  assert.deepEqual(stateAt(a, 25), [20, 2]);
  assert.deepEqual(stateAt(a, 35), [15, +(250 / 150).toPrecision(7)]);
  assert.deepEqual(stateAt(a, 45), [10, 1]);
  assert.deepEqual(stateAt(b, 45), [5, +(250 / 150).toPrecision(7)]);
  assert.deepEqual(h.check, { whales: 2, matched: 2 });
});

test("служебные адреса не попадают, история не с начала даёт остаток без цены", () => {
  const rows = [row("pool", [[10, 3, 500, null, null]], 500, 500, null), row("c", [[50, 1, 10, 2, null]], 200, 200, 2)];
  const h = buildHistory({ rows, supply: SUPPLY, svc: new Set(["pool"]) });
  assert.deepEqual(h.wallets, ["c"]);
  assert.deepEqual(stateAt(h.points[0], 5), [19, 0]);
  assert.deepEqual(stateAt(h.points[0], 60), [20, 2]);
  assert.equal(h.partial, 1);
});

test("минутные свечи из сделок: комиссия снята, выход за часовую свечу прижат, готовые главнее", () => {
  const hours = [[0, 1, 2, 1, 2]];
  const events = [{ code: 1, sec: 1, px: 2 }, { code: 2, sec: 61, px: 9 }, { code: 3, sec: 121, px: null }];
  assert.deepEqual(minuteCandles(events, hours, [], 0.1), [[0, 1.8, 1.8, 1.8, 1.8], [60000, 2, 2, 2, 2]]);
  assert.deepEqual(minuteCandles(events, hours, [[0, 1, 1, 1, 1]], 0.1)[0], [0, 1, 1, 1, 1]);
});

test("входы элемента: киты от 1 %, средние от нижней границы, помеченные исключаются, с priceAt — сохранённые позиции", () => {
  const states = [[2, 4], [1, 2], [3, 6], [0.5, 10], [0.01, 100], [5, 0], null];
  const w = wallInputs(states);
  assert.equal(w.whales.length, 3);
  assert.equal(w.medianW, 4);
  assert.equal(w.medianM, 10);
  assert.equal(wallInputs(states, { excluded: new Set([2]) }).medianW, 3);
  const data = { priceAt: 5000, current: [[7, 1]], points: [[[1, 2, 3]]] };
  assert.deepEqual(statesAt(data, 5000), [[7, 1]]);
  assert.deepEqual(statesAt(data, 4000), [[2, 3]]);
});

test("свечи по корзинам: пустая стоит на прошлом закрытии, открытие равно прошлому закрытию", () => {
  const src = [[0, 1, 3, 1, 2], [120000, 5, 6, 4, 5]];
  assert.deepEqual(bucketCandles(src, 60000, 0, 120000), [[0, 1, 3, 1, 2], [60000, 2, 2, 2, 2], [120000, 2, 6, 2, 5]]);
  assert.deepEqual(bucketCandles(src, 60000, 60000, 60000), [[60000, 2, 2, 2, 2]]);
});

test("метки в ссылке: туда и обратно, заметка с запятыми и знаками, мусор отбрасывается", () => {
  const marks = [{ t: 1791216000000, k: "b", n: "дёшево, киты ~держат & не продают" }, { t: 1791219600000, k: "s", n: "" }];
  const text = encodeMarks(marks);
  assert.ok(!/[& #]/.test(text), "строка годится в адрес");
  assert.deepEqual(decodeMarks(text), marks);
  assert.deepEqual(decodeMarks("zz,,12x,"), []);
  const answered = [{ t: 1791216000000, k: "b", n: "как 26.11", v: "y" }, { t: 1791219600000, k: "s", n: "", v: "n" }];
  assert.deepEqual(decodeMarks(encodeMarks(answered)), answered, "предложенные точки с ответом");
});

test("державшие на прошлый момент: все кошельки, группа по остатку, последняя точка по сохранённым", () => {
  const supply = 1_000_000_000;
  const rows = [
    { wallet: "a", balance: 20_000_000, trades: [[100, 1, 600_000, 1], [200, 1, 19_400_000, 1]] },
    { wallet: "b", balance: 0, trades: [[150, 1, 5000, 1], [300, 2, 5000, 1]] },
    { wallet: "c", balance: 500, trades: [[150, 1, 500, 1]] },
    { wallet: "dead", balance: 9_000_000, trades: [] },
    { wallet: "d", balance: 2000, trades: [] },
  ];
  const holders = holderSeries({ rows, supply, skip: new Set(["dead"]) });
  assert.deepEqual(holders.w, ["a", "b", "d"], "пыль и мёртвые не держатели");
  const data = { holders, priceAt: 400_000 };
  assert.deepEqual(holdersAt(data, 50_000), [0, 0, 1]);
  assert.deepEqual(holdersAt(data, 160_000), [2, 1, 1]);
  assert.deepEqual(holdersAt(data, 250_000), [3, 1, 1]);
  assert.deepEqual(holdersAt(data, 400_000), [3, 0, 1]);
});

test("вход, выход и повторный вход подписанного кошелька", () => {
  const data = {
    priceAt: 900_000,
    wallets: ["a", "c"],
    points: [[[10, 2, 1], [20, 3, 1], [30, 4e-10, 1], [40, 1, 1]], [[0, 5, 0]]],
    current: [[1, 1], [5, 0]],
    holders: { w: ["a", "b", "c"], g: [[10, 3, 30, 0, 40, 3], [15, 1, 25, 0], [0, 3]], now: [3, 0, 3] },
  };
  const a = walletTimeline(data, 0, 999_000);
  assert.deepEqual(a.spans, [{ from: 10_000, to: 30_000 }, { from: 40_000, to: null }]);
  assert.deepEqual([5, 25, 35, 45].map((s) => walletAt(a, s * 1000)), [{ state: "before" }, { state: "holds", pct: 3 }, { state: "exited", at: 30_000 }, { state: "holds", pct: 1 }]);
  assert.deepEqual(walletAt(a, 900_000, true), { state: "holds", pct: 1 });
  assert.deepEqual([a.now, a.peak, a.held], [1, 3, true]);
  assert.equal(a.segments.length, 3);

  /* мелкий кошелёк: долей нет, но вход и выход видны */
  const b = walletTimeline(data, 1, 999_000);
  assert.deepEqual(b.spans, [{ from: 15_000, to: 25_000 }]);
  assert.deepEqual([walletAt(b, 20_000), walletAt(b, 900_000, true)], [{ state: "holds", pct: null }, { state: "exited", at: 25_000 }]);
  assert.deepEqual([b.now, b.held], [null, false]);

  /* держал ещё до начала данных: входа нет */
  const c = walletTimeline(data, 2, 999_000);
  assert.deepEqual(c.spans, [{ from: null, to: null }]);
});

test("сделки китов и средних: вход и выход считаются, переводы нет, окно по времени", () => {
  const rows = [
    /* купил 2 %, добрал, перевёл часть, продал всё */
    row("w", [[100, 1, 20, 1, null], [4000, 1, 5, 1, null], [5000, 4, 5, null, "m"], [7300, 2, 20, 1, null]], 0, 0, 0),
    row("m", [[5000, 3, 5, null, "w"], [7200, 1, 1, 1, null]], 6, 6, 1),
    row("s", [[7200, 1, 0.1, 1, null]], 0.1, 0.1, 1),
  ];
  const deals = dealSeries({ rows, wallets: ["w", "m", "s"], supply: SUPPLY });
  assert.deepEqual(deals, [100, 3, 1, 0, 4000, 3, 1, 0, 7200, 2, 1, 1, 7300, 3, -1, 0]);
  const hour = tradeCounts(deals, 7_300_000, 3_600_000), all = tradeCounts(deals, 7_300_000, 3 * 3_600_000);
  assert.deepEqual(hour, { 2: { n: 1, buy: 1, sell: 0, wallets: 1 }, 3: { n: 2, buy: 1, sell: 1, wallets: 1 } });
  assert.deepEqual(all[3], { n: 3, buy: 2, sell: 1, wallets: 1 });
  assert.equal(tradeCounts(deals, 7_300_000, 3_600_000, new Set([0]))[3].n, 0);
});

test("штиль под китами: киты выше рынка и мало сделок, пометка не чаще раза в неделю", () => {
  const H = 3_600_000, hours = Array.from({ length: 300 }, (_, i) => [i * H, 1, 1, 1, i < 100 ? 3 : 1]);
  /* первые 150 часов по сделке в час, потом тишина */
  const deals = Array.from({ length: 150 }, (_, i) => [i * 3600 + 1, 2, 1, 0]).flat();
  const data = { hours, deals, fishMinPct: 0.05, priceAt: null, points: [0, 1, 2].map(() => [[0, 5, 2]]), current: [] };
  const calm = calmBelow(data);
  assert.equal(calm.marks.length, 1);
  assert.equal(calm.marks[0], calm.hours[0]);
  assert.ok(calm.marks[0] > 150 * H && calm.marks[0] < 175 * H);
  /* киты в прибыли: «под китами» нет, а штиль остаётся */
  const above = calmBelow({ ...data, points: data.points.map(() => [[0, 5, 0.5]]) });
  assert.equal(above.hours.length, 0);
  assert.deepEqual(above.quiet, calm.quiet);
  assert.equal(above.quietMarks.length, 1);
});

test("позиции на прошлый момент: остаток, вход, заработанное и пик по сделкам не позже него", () => {
  const rows = [
    row("a", [[10, 1, 100, 1, null], [20, 1, 100, 3, null], [30, 2, 50, 5, null], [40, 4, 50, null, "b"]], 100, 100, 1),
    row("b", [[40, 3, 50, null, "a"]], 50, 50, 5 / 3),
    row("late", [[99, 1, 10, 9, null]], 10, 10, 9),
  ];
  const at = (sec) => new Map(positionsAt({ rows, supply: SUPPLY, at: sec * 1000 }).map((p) => [p.wallet, p]));
  const a = at(35).get("a");
  assert.equal(a.balance, 150);
  assert.equal(a.remaining, 150);
  assert.equal(+a.entry_usd.toFixed(4), 1.6667);
  assert.equal(a.realized_usd, 100); // 50 из партии по 3 продано по 5
  assert.equal(a.peak, 200);
  assert.equal(a.buys, 2);
  assert.deepEqual([at(35).has("b"), at(35).has("late")], [false, false]);
  assert.equal(JSON.parse(a.trades).length, 3);
  const b = at(50).get("b");
  assert.equal(+b.entry_usd.toFixed(4), 1.6667); // перевод принёс цену отправителя
  assert.equal(at(50).get("a").balance, 100);
});

test("medianSeries: медианы по минутам, меньше трёх китов — нет линий", () => {
  const points = [
    [[60, 2, 10]], [[60, 3, 30]], [[120, 1, 20]], [[120, 0.5, 4], [240, 2, 4]], [[120, 0.1, 6]], [[120, 0.01, 99]], [[180, 2, 0]],
  ];
  assert.deepEqual(medianSeries(points), [[120, 20, 5], [240, 15, 6]]);
});
