import { test } from "node:test";
import assert from "node:assert/strict";
import { tallyPositions, dayChange } from "../src/sea.mjs";

const SUP = 1_000_000;
const row = (wallet, remaining, o = {}) => ({ wallet, balance: remaining, remaining, peak: remaining, entry_usd: 1, buys: 1, ...o });

test("tallyPositions: киты, дельфины, рыбы и механические хищники считаются как в Заливе", () => {
  const rows = [
    row("a", 20_000), // кит: 2 %
    row("b", 5_000, { peak: 30_000 }), // дельфин: был 3 %, стало 0,5 %
    row("c", 2_000), // рыба: 0,2 %
    row("d", 100), // меньше порога рыбы: не рисуется
    row("e", 15_000, { entry_usd: null, buys: 0 }), // механический: нет покупок на пуле
    row("0x000000000000000000000000000000000000dead", 90_000),
  ];
  assert.deepEqual(tallyPositions(rows, SUP), { holders: 4, whales: 1, dolphins: 1, fish: 1, mech: 1 });
});

test("dayChange: сутки по часовым свечам, null без истории", () => {
  assert.equal(dayChange([]), null);
  assert.equal(dayChange([[100, 1, 1, 1, 1]]), null);
  assert.equal(dayChange([[0, 1, 1, 1, 2], [24, 1, 1, 1, 2], [48, 1, 1, 1, 3]]), 50);
});
