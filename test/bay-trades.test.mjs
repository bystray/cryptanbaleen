// Колонка «Сделки» в Заливе: какой ряд получает сделку и как считаются итоги ряда.
import { test } from "node:test";
import assert from "node:assert/strict";
import { isTrade, placeTrades, sideTotals, sides } from "../server/public/bay-trades.js";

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
