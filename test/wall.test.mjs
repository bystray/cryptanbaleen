// «Стена китов»: счёт китов выше рынка и выше вашего входа, лесенка, уровни. Без DOM.
import test from "node:test";
import assert from "node:assert/strict";
import { wallOf, ladderRows, slotOf, levelsOf, wallTitle, faceNumbers, spread, belowOf, MIN_WHALES, exitOpacity, marketTimes, expandedNumbers } from "../server/public/wall.js";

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

const cap = (v) => (v >= 1e6 ? "$" + (v / 1e6).toFixed(2) + "\u00a0M" : v >= 1e3 ? "$" + (v / 1e3).toFixed(2) + "\u00a0K" : "$" + Math.round(v));

test("цифры плашки: одна единица на всё, разница медиан со знаком", () => {
  const n = faceNumbers({ rate: 37410, mine: 19820, medianW: 21210, medianM: 22500 }, cap);
  assert.deepEqual(n, { unit: "$ K", mkt: "37.41", me: "19.82", med: "21.21", delta: "+1.29" });
  assert.equal(faceNumbers({ rate: 37410, mine: null, medianW: 21210, medianM: 19900 }, cap).delta, "−1.31");
  assert.equal(faceNumbers({ rate: 37410, medianW: 21210, medianM: 21710 }, cap).delta, "+0.50", "разница меньше тысячи тоже в тысячах");
  assert.equal(faceNumbers({ rate: 37410, medianW: 21210, medianM: 21210 }, cap).delta, "0.00");
  assert.equal(faceNumbers({ rate: 37410, medianW: 21210, medianM: null }, cap).delta, null);
});

test("цифры плашки: разные единицы приводятся к мелкой; цена без единицы", () => {
  const n = faceNumbers({ rate: 1.2e6, mine: null, medianW: 9e5, medianM: null }, cap);
  assert.deepEqual([n.unit, n.mkt, n.med, n.me], ["$ K", "1,200", "900.00", null]);
  const p = faceNumbers({ rate: 0.0000374, medianW: 0.0000212, medianM: 0.0000225 }, (v) => "$" + Number(v.toPrecision(3)).toFixed(7));
  assert.deepEqual([p.unit, p.mkt, p.med, p.delta], ["$", "0.0000374", "0.0000212", "+0.0000013"]);
});

test("цифры не наезжают друг на друга и не выходят за края", () => {
  assert.deepEqual(spread([0, 24], 18, 35), [0, 24]);
  assert.deepEqual(spread([20, 24], 18, 60), [20, 38]);
  assert.deepEqual(spread([30, 34], 18, 35), [17, 35]);
  assert.deepEqual(spread([-9, -5], 18, 35), [0, 18]);
});

test("индекс цифры: номер кита снизу — сколько вошли дешевле", () => {
  assert.equal(belowOf(whales, 99), 5, "выше всех — все киты ниже");
  assert.equal(belowOf(whales, 7), 3);
  assert.equal(belowOf(whales, 6), 2, "кит ровно на этой цене не в счёт");
  assert.equal(belowOf(whales, 1), 0);
  assert.equal(belowOf([...whales, { e: null, pct: 2 }], 99), 5);
});

test("фраза про выход проступает, когда средние вдвое выше китов, а рынок в разы выше средних", () => {
  assert.deepEqual([1.8, 1.9, 2.6, 2.7, 9].map((k) => exitOpacity(10 * k, 10, 5)), [0, 0.25, 0.25, 1, 1]);
  assert.equal(exitOpacity(30, 10, 5.1), 0, "фиолетовая меньше двух жёлтых");
  assert.equal(exitOpacity(30, null, 5), 0);
});

test("под ценой рынка — во сколько раз он выше медианы средних", () => {
  const one = [20, 5, 4].map((e) => ({ e, pct: 1 })), three = [20, 15, 11, 4].map((e) => ({ e, pct: 1 })), four = [20, 15, 12, 11].map((e) => ({ e, pct: 1 }));
  assert.deepEqual([9, 10, 12, 46, 250].map((r) => marketTimes(r, 10, one)), [null, null, "×1.2", "×4.6", "×25"]);
  assert.equal(marketTimes(12, 10, three), "×1.2");
  assert.equal(marketTimes(12, 10, four), null, "выше фиолетовой четыре кита — она не наверху");
  assert.equal(marketTimes(5, null, one), null);
});

test("развёрнутая стена: медиана средних и крайние киты в той же единице", () => {
  const n = expandedNumbers({ rate: 133850, mine: 17580, medianW: 31210, medianM: 103760 }, [{ e: 182950 }, { e: 31210 }, { e: 950 }, { e: 0 }], cap);
  assert.deepEqual([n.unit, n.mkt, n.med, n.mid, n.delta, n.top, n.bottom], ["$ K", "133.85", "31.21", "103.76", "+72.55", "182.95", "0.95"]);
});
