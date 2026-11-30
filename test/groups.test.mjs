// Группы похожих сделок: пороги, выход участников и то, что попадает в одну свечу. Сеть не нужна.
import { test } from "node:test";
import assert from "node:assert/strict";
import { findGroups, groupMarks, groupsInCandle } from "../src/groups.mjs";

const buy = (name, sec, usd = 100, extra = []) => ({ wallet: name, trades: [[sec, 1, usd, 1], ...extra] });
const four = [buy("a", 1000, 100, [[1100, 2, 100, 1]]), buy("b", 1010, 101, [[1300, 4, 101, 1]]), buy("c", 1030, 99.5, [[1050, 2, 50, 1]]), buy("d", 1060, 100.9)];

test("группа: 4 разных кошелька, одна сторона, 60 с, суммы ±2 %", () => {
  const [g, ...rest] = findGroups(four);
  assert.equal(rest.length, 0);
  assert.deepEqual([g.side, g.members.length, g.from, g.to, g.minUsd, g.maxUsd], ["buy", 4, 1_000_000, 1_060_000, 99.5, 101]);
  for (const broken of [
    four.slice(0, 3), // мало кошельков
    [...four.slice(0, 3), buy("d", 1061)], // позже 60 с
    [...four.slice(0, 3), buy("d", 1060, 103)], // сумма дальше 2 %
    [...four.slice(0, 3), { wallet: "d", trades: [[1060, 2, 100, 1]] }], // другая сторона
    [...four.slice(0, 3), { wallet: "d", trades: [[1060, 3, 100, 1]] }], // перевод — не сделка
    [...four.slice(0, 3), { wallet: "a", trades: [[1060, 1, 100, 1]] }], // тот же кошелёк
    four.map((p) => ({ ...p, trades: [[p.trades[0][0], 1, 4, 1]] })), // меньше $5
  ]) assert.equal(findGroups(broken).length, 0);
});

test("выход: отдано не меньше 99 % купленного в группе, продажами или переводом", () => {
  const [g] = findGroups(four);
  assert.equal(g.exited, 2, "a продал, b перевёл; c отдал половину, d держит");
  assert.equal(g.exitMedianMs, 290_000);
  const earlier = findGroups([{ wallet: "a", trades: [[900, 1, 500, 1], [950, 2, 500, 1], [1000, 1, 100, 1]] }, ...four.slice(1)]);
  assert.equal(earlier[0].exited, 1, "продажи до группы не считаются");
});

test("свеча: сводка без адресов, доля внутри интервала и номера участников", () => {
  const groups = findGroups(four);
  assert.deepEqual(groupMarks(groups), [{ side: "buy", at: [1_000_000, 1_010_000, 1_030_000, 1_060_000] }]);
  const { summaries, of } = groupsInCandle(groups, 960_000, 1_020_000);
  assert.equal(summaries.length, 1);
  assert.deepEqual([summaries[0].wallets, summaries[0].insideUsd, summaries[0].seconds], [4, 201, 60]);
  assert.ok(!JSON.stringify(summaries).includes('"wallet":') && !("members" in summaries[0]));
  assert.deepEqual([...of], [["a", 1], ["b", 1], ["c", 1], ["d", 1]]);
  assert.equal(groupsInCandle(groups, 2_000_000, 2_060_000).summaries.length, 0);
});
