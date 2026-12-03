// «Зашли и вышли за период»: кто попадает и что о нём сообщается. Сеть не нужна.
import { test } from "node:test";
import assert from "node:assert/strict";
import { passerOf } from "../src/passers.mjs";

const SUPPLY = 2_000_000, SINCE = 1_000_000; // порог 0,05 % = 1000 токенов, период с 1000-й секунды
const of = (trades, balance = 0, ntr = trades.length) => passerOf({ balance, trades, ntr }, SINCE, SUPPLY);

test("купил и продал внутри периода: пик, время входа и выхода, суммы", () => {
  const x = of([[1100, 1, 600, 2], [1200, 1, 900, 3], [1300, 2, 700, 4], [1400, 2, 800, 5]]);
  assert.deepEqual([x.peak, x.enteredAt, x.leftAt, x.bought, x.boughtUsd, x.sold, x.soldUsd, x.moved, x.left], [1500, 1_200_000, 1_300_000, 1500, 3900, 1500, 6800, 0, 0]);
  assert.equal(x.entry, 3900 / 1500);
  assert.deepEqual(x.acts.map((a) => a[1]), [1, 1, -1, -1]);
});

test("не попадают: держатели сейчас, бывшие на начало периода, мелкие, пересылки и старые сделки", () => {
  assert.equal(of([[1100, 1, 5000, 1]], 5000), null, "сейчас от порога: это фигура Залива");
  assert.equal(of([[900, 1, 5000, 1], [1100, 2, 5000, 1]]), null, "держал на начало периода: это «ушедший»");
  assert.equal(of([[1100, 1, 999, 1], [1200, 2, 999, 1]]), null, "до порога не дошёл");
  assert.equal(of([[1100, 3, 5000, null], [1100, 4, 5000, null]]), null, "переводы без сделок");
  assert.equal(of([[100, 1, 5000, 1], [200, 2, 5000, 1]]), null, "всё было до периода");
  assert.equal(of([[1100, 1, 5000, 1], [1200, 2, 5000, 1]], 0, 900), null, "сохранённые операции не достают до начала периода");
});

test("остаток ниже порога, но не ноль, и переводы: попадает, переводы отмечаются", () => {
  const x = of([[1100, 3, 2000, null], [1200, 2, 1500, 2]], 500);
  assert.deepEqual([x.peak, x.moved, x.sold, x.bought, x.entry, x.left], [2000, 2000, 1500, 0, null, 500]);
});
