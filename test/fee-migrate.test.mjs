// Перенос позиций на ставку комиссии: результат совпадает с расчётом, который сразу шёл с комиссией.
import test from "node:test";
import assert from "node:assert/strict";
import { applyTx, newState, exportRows } from "../src/stream.mjs";
import { positionRecord } from "../src/store.mjs";
import { migratePositions, offlineClock } from "../src/fee-migrate.mjs";

const A = "0xa", B = "0xb", C = "0xc";
const near = (a, b, e = 1e-6) => Math.abs(a - b) <= e * Math.max(1, Math.abs(b));

/** Одна и та же история сделок; f — комиссия в ценах партий. */
async function history(f, { curve = false } = {}) {
  const st = newState();
  const buy = (px) => (f ? px / (1 - f) : px), sell = (px) => (f ? px * (1 - f) : px);
  const deal = (nets, ms, side, px) => applyTx(st, { nets: new Map(nets), ms, side, px, buyPx: side === "buy" ? buy(px) : px, sellPx: side === "sell" ? sell(px) : px });
  let t = Date.parse("2026-12-01T00:00:00Z");
  if (curve) await applyTx(st, { nets: new Map([[A, 40]]), ms: t - 3_600_000, side: "buy", px: 0.5 }); // кривая: без комиссии
  await deal([[A, 100]], t += 1000, "buy", 1);
  await deal([[A, 50]], t += 1000, "buy", 2);
  await deal([[A, -80]], t += 1000, "sell", 3);
  await applyTx(st, { nets: new Map([[A, -30], [B, 30]]), ms: t += 1000, side: null, px: null }); // перевод: B наследует цену A
  await deal([[B, -20]], t += 1000, "sell", 2.5);
  await deal([[C, 10]], t += 1000, "buy", 4);
  return exportRows(st, {});
}
const stored = (rows) => rows.map((p) => {
  const r = positionRecord(p, 0, "");
  return { ...r, lots: JSON.stringify(r.lots), trades: JSON.stringify(r.trades), acts: JSON.stringify(r.acts) };
});

test("перенос без кривой совпадает с расчётом по комиссии: партии, сделки, результат", async () => {
  const f = 0.04, want = new Map((await history(f)).map((p) => [p.wallet, p]));
  const { rows, stats } = migratePositions(stored(await history(0)), { f });
  assert.equal(stats.estimated, 0, "список сделок полный, продаж без цены нет: всё точно");
  for (const r of rows) {
    const w = want.get(r.wallet);
    assert.ok(near(r.realized_usd, w.realized_usd), r.wallet + " результат " + r.realized_usd + " против " + w.realized_usd);
    assert.ok(near(r.cost_usd, w.cost_usd), r.wallet + " стоимость");
    assert.ok(w.entry_usd == null ? r.entry_usd == null : near(r.entry_usd, w.entry_usd), r.wallet + " цена входа");
    assert.deepEqual(r.trades.map((x) => x[3] && +x[3].toPrecision(6)), w.trades.map((x) => x[3] && +x[3].toPrecision(6)), r.wallet + " цены сделок");
  }
});

test("кривая запуска комиссии не несёт: её партии не масштабируются, а кошелёк помечен приближённым", async () => {
  const f = 0.04, curveEndMs = Date.parse("2026-12-01T00:00:00Z") - 1000;
  const { rows, stats } = migratePositions(stored(await history(0, { curve: true })), { f, curveEndMs, hasCurve: true });
  const a = rows.find((r) => r.wallet === A);
  assert.equal(a.lots.find((l) => l.px === 0.5)?.px, 0.5, "партия кривой осталась по 0,5");
  assert.ok(stats.estimated >= 1, "кошелёк с кривой — оценка");
});

test("урезанный список сделок и продажи без цены дают оценку, а не точное число", () => {
  const trades = JSON.stringify([[1_800_000_000, 2, 10, 3, null]]);
  const row = { wallet: A, balance: 0, remaining: 0, priced_amount: 0, unpriced_amount: 0, cost_usd: 0, entry_usd: null, entry_at: null, realized_usd: 20, realized_unknown: 0, peak: 10, buys: 5, acts: "[]", trades, ntr: 900, status: "stream", lots: "[]" };
  const { stats } = migratePositions([row], { f: 0.03 });
  assert.equal(stats.estimated, 1);
});

test("офлайн-часы блоков интерполируют по якорям", () => {
  const clock = offlineClock([[0, 1000], [100, 2000]]);
  assert.equal(clock(50), 1_500_000);
});
