// Регрессия расчёта p/acc (PACC, Solana) без сети: вход записан в fixtures/pac-input.json.gz (test/record-pac.mjs).
// Эталона wallet_lifo_compute для Solana нет, поэтому проверяется: балансы всех владельцев против цепи на момент записи
// и совпадение позиций с записанным итогом (остаток, вход, время входа, результат, число покупок и переводов).
import { test } from "node:test";
import assert from "node:assert/strict";
import { computePac, loadPacInput, snapshot } from "./pac-setup.mjs";

const input = loadPacInput();
const out = await computePac(input);
const exp = input.expected;

test("площадки и счётчики сделок как в записи", () => {
  assert.deepEqual([...out.venues].sort(), [...exp.venues].sort());
  assert.deepEqual(out.stats, exp.stats);
});

test("восстановленные балансы совпадают с цепью у всех владельцев", () => {
  const mine = new Map(out.rows.map((r) => [r.wallet, r.balance]));
  const bad = [];
  let holders = 0;
  for (const [owner, v] of input.chain) {
    if (v <= 0.001 || out.venues.has(owner)) continue;
    holders++;
    if (Math.abs((mine.get(owner) ?? 0) - v) >= 0.01) bad.push([owner, v, mine.get(owner) ?? 0]);
  }
  assert.ok(holders > 80, "держателей на цепи: " + holders);
  assert.deepEqual(bad, []);
});

test("позиции совпадают с записанным итогом", () => {
  const got = snapshot(out.rows);
  assert.equal(got.length, exp.rows.length, "число строк");
  const want = new Map(exp.rows.map((r) => [r[0], r]));
  const diff = [];
  for (const g of got) {
    const w = want.get(g[0]);
    if (!w) { diff.push(["лишний", g[0]]); continue; }
    for (let i = 1; i < g.length; i++) {
      const a = g[i], b = w[i];
      const same = a === b || (typeof a === "number" && typeof b === "number" && Math.abs(a - b) <= 1e-9 * Math.max(1, Math.abs(b)));
      if (!same) { diff.push([g[0], i, b, a]); break; }
    }
  }
  assert.deepEqual(diff.slice(0, 10), [], `расходится строк: ${diff.length}`);
});
