// Доходность своих кошельков в токене и цвет вкладки. Без сети и базы.
import test from "node:test";
import assert from "node:assert/strict";
import { positionResult, sumResult } from "../src/return-pct.mjs";
import { mineSummary } from "../src/my-wallets.mjs";
import { tintOf, tintText } from "../server/public/my-wallets.js";

/* куплено 100 по 1 и 100 по 3 (вложено 400), продано 100 по 2: прибыль −100 (лот по 3); остаток 100 по 1 при курсе 2 */
const pos = { trades: [[1, 1, 100, 1], [2, 1, 100, 3], [3, 2, 100, 2]], ntr: 3, cost_usd: 100, priced_amount: 100, unpriced_amount: 0, remaining: 100, realized_usd: -100 };

test("доходность: (зафиксированная + открытая) / вложено", () => {
  const x = positionResult(pos, 2);
  assert.deepEqual([x.invested, x.realized, x.open, x.approx], [400, -100, 100, false]);
  assert.equal(sumResult([pos], 2).ret, 0, "−100 + 100 = 0");
  assert.equal(sumResult([pos], 4).ret, 50, "открытая 100 · 4 − 100 = 300: (−100 + 300) / 400");
});

test("закрытая позиция тоже имеет доходность; несколько кошельков суммируются", () => {
  const closed = { trades: [[1, 1, 100, 1], [2, 2, 100, 3]], ntr: 2, cost_usd: 0, priced_amount: 0, unpriced_amount: 0, remaining: 0, realized_usd: 200 };
  assert.equal(sumResult([closed], 5).ret, 200);
  assert.equal(sumResult([closed, pos], 2).ret, (200 + 0) / (100 + 400) * 100);
});

test("приблизительно: усечённые операции, приход переводом, нет курса; без вложений процента нет", () => {
  assert.equal(positionResult({ ...pos, ntr: 500 }, 2).approx, true);
  assert.equal(positionResult({ ...pos, trades: [...pos.trades, [4, 3, 5, null]], ntr: 4 }, 2).approx, true);
  assert.equal(positionResult(pos, null).approx, true);
  assert.equal(sumResult([{ trades: [[1, 3, 100, null]], ntr: 1, cost_usd: 0, priced_amount: 0, unpriced_amount: 100, remaining: 100, realized_usd: 0 }], 2).ret, null);
  assert.equal(sumResult([], 2).ret, null);
});

test("цвет: плавно от нуля до потолка ±100 %, внутри ±1 % без цвета", () => {
  assert.equal(tintOf(0.5), null);
  assert.equal(tintOf(null), null);
  const a = (c) => Number(/,([\d.]+)\)$/.exec(c.bg)[1]);
  assert.ok(a(tintOf(10)) < a(tintOf(50)) && a(tintOf(50)) < a(tintOf(100)));
  assert.equal(a(tintOf(100)), a(tintOf(1000)), "потолок");
  assert.match(tintOf(30).bg, /^rgba\(34,160,90/);
  assert.match(tintOf(-30).bg, /^rgba\(215,60,60/);
  assert.equal(a(tintOf(30)), a(tintOf(-30)));
});

test("подпись: стрелка, процент, ≈ и пометка закрытой позиции", () => {
  assert.equal(tintText({ ret: 42.34, approx: false, held: true }), "Your result: ▲ +42.3 %");
  assert.equal(tintText({ ret: -8, approx: true, held: false }), "Your result: ≈ ▼ −8 % (position closed)");
});

test("сводка /api/mine-all отдаёт returns и по закрытым позициям; tokens по-прежнему только с остатком", async () => {
  const A = "0x" + "a".repeat(40);
  const rows = { held: pos, gone: { trades: [[1, 1, 100, 1], [2, 2, 100, 3]], ntr: 2, cost_usd: 0, priced_amount: 0, unpriced_amount: 0, remaining: 0, realized_usd: 200 }, none: null };
  const tokens = Object.fromEntries(Object.keys(rows).map((k) => [k, { address: k, chain: "robinhood", supply: 1000, public: true }]));
  const store = { async positionsOf(a, ws) { return new Map(rows[a] ? [[ws[0], rows[a]]] : []); }, async getMeta() { return { px: 2 }; } };
  const s = await mineSummary([A], tokens, store);
  assert.deepEqual(Object.keys(s.tokens), ["held"]);
  assert.deepEqual(Object.keys(s.returns).sort(), ["gone", "held"]);
  assert.deepEqual(s.returns.gone, { ret: 200, approx: false, held: false, usd: 200 }); // usd — результат в долларах для группы «закрытые позиции»
  assert.equal(s.returns.held.held, true);
});
