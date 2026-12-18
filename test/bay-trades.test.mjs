// Колонка «Сделки» в Заливе: какой ряд получает сделку и как считаются итоги ряда.
import { test } from "node:test";
import assert from "node:assert/strict";
import { isTrade, placeTrades, sideTotals, sides, positionSummary, withOpen, parts, selectionResult } from "../server/public/bay-trades.js";

const tr = (kind, px, tokens = 1000, t = 1) => ({ kind, px, tokens, t });
const ENTRIES = [0.001, 0.0005, 0.0002]; // киты сверху вниз: от дорогого входа к дешёвому

test("сделка годится, если это покупка или продажа с ценой и количеством", () => {
  assert.equal(isTrade(tr("buy", 1)), true);
  assert.equal(isTrade(tr("sell", 1)), true);
  for (const bad of [tr("in", 1), tr("out", 1), tr("buy", 0), tr("buy", 1, 0), null, undefined]) assert.equal(isTrade(bad), false);
});

test("сделка встаёт в ряд кита с ближайшей ценой входа, считая в логарифме цены", () => {
  const { rows, end } = placeTrades(ENTRIES, [tr("buy", 0.00098), tr("sell", 0.0006), tr("buy", 0.00021)]);
  assert.deepEqual(rows.map((r) => r.map((x) => x.px)), [[0.00098], [0.0006], [0.00021]]);
  assert.deepEqual(end, []);
  /* 0,0003 ближе к 0,0002 (×1,5), чем к 0,0005 (×1,67) */
  assert.deepEqual(placeTrades(ENTRIES, [tr("buy", 0.0003)]).rows.map((r) => r.length), [0, 0, 1]);
  /* выше самого дорогого кита — в верхний ряд */
  assert.deepEqual(placeTrades(ENTRIES, [tr("sell", 0.01)]).rows.map((r) => r.length), [1, 0, 0]);
});

test("заметно дешевле самого дешёвого кита — в нижний ряд, чуть дешевле — ещё в ряд кита", () => {
  assert.deepEqual(placeTrades(ENTRIES, [tr("buy", 0.0001)]).end.length, 1);
  assert.deepEqual(placeTrades(ENTRIES, [tr("buy", 0.00018)]).rows.map((r) => r.length), [0, 0, 1]);
  /* без нижнего ряда они остаются в ряду самого дешёвого кита */
  const r = placeTrades(ENTRIES, [tr("buy", 0.0001)], { endRow: false });
  assert.deepEqual([r.rows.map((x) => x.length), r.end.length], [[0, 0, 1], 0]);
});

test("без китов все сделки идут в нижний ряд; сделки без цены и переводы пропускаются", () => {
  const { rows, end } = placeTrades([], [tr("buy", 1), tr("sell", 2), tr("in", 3), tr("buy", 0)]);
  assert.deepEqual([rows.length, end.length], [0, 2]);
});

test("итоги ряда: доллары и число сделок по сторонам", () => {
  const t = sideTotals([tr("buy", 0.001, 1_000_000), tr("buy", 0.002, 500_000), tr("sell", 0.004, 250_000)]);
  assert.deepEqual(t, { buy: 2000, sell: 1000, nBuy: 2, nSell: 1 });
  assert.deepEqual(sideTotals([]), { buy: 0, sell: 0, nBuy: 0, nSell: 0 });
  assert.deepEqual(sideTotals(null), { buy: 0, sell: 0, nBuy: 0, nSell: 0 });
});

test("строки ряда: средняя цена по стороне, дорогая выше — продажа дороже покупки стоит над ней", () => {
  const rows = sides([tr("buy", 0.0000197, 2_700_000), tr("sell", 0.00002038, 3_500_000)]);
  assert.deepEqual(rows.map((r) => r.side), ["sell", "buy"]);
  assert.deepEqual(sides([tr("buy", 2, 10), tr("buy", 4, 10), tr("sell", 1, 10)]).map((r) => [r.side, r.tokens, r.usd, r.price]), [["buy", 20, 60, 3], ["sell", 10, 10, 1]]);
  assert.deepEqual(sides(null), []);
});

test("позиция сейчас: остаток из расчёта, результат, и отдельно то, что пришло переводом, а не сделками", () => {
  const total = { remaining: 130, priced: 130, cost: 10, realized: 2, open: 40, entry: 10 / 130 };
  const p = positionSummary(total, 0.5, [tr("buy", 0.1, 100), tr("sell", 0.2, 20)]);
  assert.deepEqual([p.tokens, p.value, p.result, p.moved, p.priced], [130, 65, 42, 50, 1]);
  /* сошлось со сделками — переводов нет; сделки не загрузились — не выдумываем */
  assert.equal(positionSummary({ ...total, remaining: 80 }, 0.5, [tr("buy", 0.1, 100), tr("sell", 0.2, 20)]).moved, null);
  assert.equal(positionSummary(total, 0.5, null).moved, null);
  /* всё продано: остаётся только реализованное */
  const out = positionSummary({ ...total, remaining: 0, open: null, entry: null }, 0.5, null);
  assert.deepEqual([out.tokens, out.value, out.open, out.result, out.cost], [0, 0, null, 2, 0]);
  /* остаток есть, а цены входа нет — общий результат неизвестен */
  assert.equal(positionSummary({ ...total, priced: 0, open: null }, 0.5, null).result, null);
});

test("продажа закрывает по LIFO самые поздние покупки, частично проданная покупка делится на две строки", () => {
  const rows = [tr("buy", 2, 100, 1), tr("buy", 1, 50, 2), tr("in", 0, 10, 3), tr("sell", 3, 40, 4)];
  const marked = withOpen(rows);
  assert.deepEqual(marked.filter((x) => x.kind === "buy").map((x) => x.open), [100, 20]); // сначала ушли 10 из перевода, потом 30 из поздней
  assert.deepEqual(parts(marked.filter(isTrade)).map((p) => [p.side, p.closed, p.tokens, p.price]),
    [["sell", true, 40, 3], ["buy", false, 120, 220 / 120], ["buy", true, 30, 1]]);
  /* на момент до продажи всё открыто */
  assert.deepEqual(withOpen(rows, 2).map((x) => x.open), [100, 50]);
  assert.equal(parts(withOpen(rows, 2)).some((p) => p.closed), false);
});

test("итог выбранных сделок: закрытая часть и открытая long от средней цены покупок", () => {
  const r = selectionResult({ buy: 5e6, buyUsd: 3500, buyN: 3, sell: 3e6, sellUsd: 2400, sellN: 2 }, 0.00075);
  assert.ok(Math.abs(r.closed.usd - 300) < 1e-6 && Math.abs(r.closed.pct - (8 / 7 - 1)) < 1e-9 && r.closed.tokens === 3e6);
  assert.equal(r.open.dir, "long");
  assert.ok(Math.abs(r.open.tokens - 2e6) < 1e-6 && Math.abs(r.open.cost - 1400) < 1e-6 && Math.abs(r.open.pl - 100) < 1e-6 && Math.abs(r.open.pct - 100 / 1400) < 1e-9);
});

test("продано больше, чем куплено: закрыто купленное, остаток — short от средней цены продаж", () => {
  const r = selectionResult({ buy: 1e6, buyUsd: 700, buyN: 1, sell: 3e6, sellUsd: 2400, sellN: 3 }, 0.00075);
  assert.ok(Math.abs(r.closed.usd - 100) < 1e-6);
  assert.equal(r.open.dir, "short");
  assert.ok(Math.abs(r.open.tokens + 2e6) < 1e-6 && Math.abs(r.open.cost - 1600) < 1e-6 && Math.abs(r.open.pl - 100) < 1e-6);
});

test("только покупки, только продажи, равные объёмы и неизвестная цена", () => {
  assert.equal(selectionResult({ buy: 10, buyUsd: 10, buyN: 1, sell: 0, sellUsd: 0, sellN: 0 }, 2).closed, null);
  assert.equal(selectionResult({ buy: 0, buyUsd: 0, buyN: 0, sell: 10, sellUsd: 20, sellN: 1 }, 1).closed, null);
  assert.equal(selectionResult({ buy: 10, buyUsd: 10, buyN: 1, sell: 10, sellUsd: 12, sellN: 1 }, 1).open, null);
  const r = selectionResult({ buy: 10, buyUsd: 10, buyN: 1, sell: 0, sellUsd: 0, sellN: 0 }, null);
  assert.deepEqual([r.open.pl, r.open.pct], [null, null]);
});
