// Винрейт по закрытым сделкам: продажа против лотов по LIFO. Без сети и базы.
import test from "node:test";
import assert from "node:assert/strict";
import { closedSells, sumClosed } from "../src/winrate.mjs";

/* операция: [сек, код, токены, цена] */
test("каждая продажа закрывает последние лоты: прибыль — выигрыш, убыток — проигрыш", () => {
  const t = [[1, 1, 100, 1], [2, 1, 100, 3], [3, 2, 100, 2], [4, 2, 100, 2]];
  // первая продажа бьёт по лоту 3 (убыток 100), вторая по лоту 1 (прибыль 100)
  assert.deepEqual(closedSells(t), { wins: 1, losses: 1, approx: false });
});

test("продажа, закрывающая лоты разной цены, — одна сделка с общим итогом", () => {
  const t = [[1, 1, 50, 1], [2, 1, 50, 4], [3, 2, 100, 2]]; // −100 + 50 = −50
  assert.deepEqual(closedSells(t), { wins: 0, losses: 1, approx: false });
});

test("ноль и меньше полуцента — не сделка; уход переводом не сделка, но забирает лоты", () => {
  assert.deepEqual(closedSells([[1, 1, 100, 1], [2, 2, 100, 1.00001]]), { wins: 0, losses: 0, approx: false });
  const t = [[1, 1, 100, 1], [2, 1, 100, 5], [3, 4, 100], [4, 2, 100, 2]]; // перевод забрал дорогой лот, продажа бьёт по дешёвому
  assert.deepEqual(closedSells(t), { wins: 1, losses: 0, approx: false });
});

test("приход переводом без цены входа и усечённая история — приблизительно, такие продажи не считаются", () => {
  assert.deepEqual(closedSells([[1, 3, 100, null], [2, 2, 100, 2]]), { wins: 0, losses: 0, approx: true });
  assert.deepEqual(closedSells([[2, 1, 100, 1], [3, 2, 100, 2]], 500), { wins: 1, losses: 0, approx: true });
  assert.deepEqual(closedSells([[3, 2, 100, 2]]), { wins: 0, losses: 0, approx: true }, "лотов нет");
});

test("сумма по токенам кошелька", () => {
  assert.deepEqual(sumClosed([{ wins: 2, losses: 1, approx: false }, { wins: 1, losses: 0, approx: true }]), { wins: 3, losses: 1, approx: true });
  assert.deepEqual(sumClosed([]), { wins: 0, losses: 0, approx: false });
});
