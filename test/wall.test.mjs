// «Стена китов»: счёт китов выше рынка и выше вашего входа, лесенка, уровни. Без DOM.
import test from "node:test";
import assert from "node:assert/strict";
import { wallOf, ladderRows, slotOf, levelsOf, wallTitle, MIN_WHALES } from "../server/public/wall.js";

const whales = [{ e: 10, pct: 5 }, { e: 8, pct: 3 }, { e: 6, pct: 2 }, { e: 4, pct: 1 }, { e: 2, pct: 1 }];

test("киты выше рынка и выше вашего входа: число и доля эмиссии", () => {
  const w = wallOf(whales, { rate: 5, mine: 7 });
  assert.deepEqual([w.n, w.share, w.above, w.abovePct, w.aboveMine, w.aboveMinePct], [5, 12, 3, 10, 2, 8]);
});

test("кит ровно на цене рынка не выше его; без рынка и без вашего входа полей нет", () => {
  assert.equal(wallOf(whales, { rate: 6 }).above, 2);
  const w = wallOf(whales, {});
  assert.deepEqual([w.above, w.abovePct, w.aboveMine, w.aboveMinePct], [null, null, null, null]);
  assert.equal(wallOf(whales, { rate: 5, mine: 0 }).aboveMine, null);
});

test("китов меньше трёх — стены нет; кит без цены входа не считается", () => {
  assert.equal(MIN_WHALES, 3);
  assert.equal(wallOf(whales.slice(0, 2), { rate: 5 }), null);
  assert.equal(wallOf([...whales.slice(0, 2), { e: null, pct: 9 }], { rate: 5 }), null);
  assert.equal(wallOf([], {}), null);
});

test("лесенка: по убыванию, ваша линия на своём месте; место цены среди линий", () => {
  const rows = ladderRows(whales, 7);
  assert.deepEqual(rows.map((r) => r.p), [10, 8, 7, 6, 4, 2]);
  assert.equal(rows.filter((r) => r.me).length, 1);
  assert.equal(ladderRows(whales, null).length, 5);
  assert.equal(slotOf(rows, 5), 4, "дороже 5: четыре линии");
  assert.equal(slotOf(rows, 99), 0, "выше всех");
  assert.equal(slotOf(rows, 1), 6, "ниже всех");
});

test("уровни по убыванию цены; нет вашего входа — нет и строки", () => {
  const w = wallOf(whales, { rate: 5, mine: 7, medianW: 6, medianM: 3 });
  assert.deepEqual(levelsOf(w, (p) => "$" + p).map((x) => x.key), ["me", "med", "mkt", "mid"]);
  assert.deepEqual(levelsOf(wallOf(whales, { rate: 5 }), String).map((x) => x.key), ["mkt"]);
  assert.equal(levelsOf(w, (p) => "$" + p).find((x) => x.key === "mkt").note, "entered higher: 3 of 5");
});

test("заголовок плашки", () => {
  const f = (x) => x + " %";
  assert.equal(wallTitle(wallOf(whales, { rate: 5, mine: 7 }), f), "Above market: 3 of 5 whales · 10 % of supply; above your entry: 2 · 8 %");
  assert.equal(wallTitle(wallOf(whales, {}), f), "Whales from 1 % of supply: 5 · 12 % of supply");
});
