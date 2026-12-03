// Защита записи пересчёта: мелкие сдвиги проходят, потеря строк и заметные сдвиги — нет.
import test from "node:test";
import assert from "node:assert/strict";
import { compareRows, refusal } from "../src/recompute-guard.mjs";

const row = (wallet, realized, remaining = 10, entry = 1) => ({ wallet, realized_usd: realized, remaining, entry_usd: entry });
const base = Array.from({ length: 100 }, (_, i) => row("w" + i, 100));

test("мелкие сдвиги у всех кошельков — не повод отказывать", () => {
  const next = base.map((r) => ({ ...r, realized_usd: r.realized_usd + 2 }));
  const c = compareRows(base, next);
  assert.equal(c.diffs.length, 100);
  assert.equal(c.material, 0);
  assert.equal(refusal(100, 100, c), null);
});

test("заметный сдвиг у многих кошельков — отказ", () => {
  const next = base.map((r, i) => (i < 5 ? { ...r, realized_usd: r.realized_usd + 500 } : r));
  const c = compareRows(base, next);
  assert.equal(c.material, 5);
  assert.match(refusal(100, 100, c), /notably changed: 5 of 100/);
});

test("заметный сдвиг у одного кошелька не блокирует запись", () => {
  const next = base.map((r, i) => (i === 0 ? { ...r, realized_usd: r.realized_usd + 500 } : r));
  assert.equal(refusal(100, 100, compareRows(base, next)), null);
});

test("сдвиг остатка больше процента — заметный", () => {
  const next = base.map((r, i) => (i < 3 ? { ...r, remaining: 11 } : r));
  assert.equal(compareRows(base, next).material, 3);
});

test("строк меньше или кошельки пропали — отказ", () => {
  assert.match(refusal(100, 99, compareRows(base, base.slice(1))), /wallets disappeared/);
  const swapped = [...base.slice(1), row("new", 1)];
  const c = compareRows(base, swapped);
  assert.equal(c.gone, 1);
  assert.match(refusal(100, 100, c), /wallets disappeared/);
});

test("без изменений — всё совпало", () => {
  const c = compareRows(base, base);
  assert.deepEqual([c.same, c.added, c.gone, c.diffs.length], [100, 0, 0, 0]);
});

test("пропавший служебный контракт запуска ожидаем и отказа не даёт; чужая пропажа — даёт", () => {
  const next = base.slice(1);
  const c = compareRows(base, next);
  assert.equal(refusal(100, 99, c, ["W0"]), null, "регистр адреса не важен");
  assert.match(refusal(100, 99, c, ["w50"]), /wallets disappeared: 1/);
  assert.match(refusal(100, 99, c), /wallets disappeared: 1/);
});
