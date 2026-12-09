// Запись только изменившихся позиций: сравнение выгрузки расчёта со строками, прочитанными из хранилища. Без сети.
import test from "node:test";
import assert from "node:assert/strict";
import { openStore, changedRows } from "../src/store.mjs";

const T = { address: "0xtoken" };
const pos = (wallet, extra = {}) => ({
  wallet, balance: 1234.5678901234567, remaining: 1000.1, priced_amount: 900.3, unpriced_amount: 99.8, cost_usd: 12.345678901234567,
  entry_usd: 0.013712, entry_at: new Date("2026-12-01T10:00:00.123Z"), realized_usd: -3.5, realized_unknown: 0, peak: 2000, buys: 2,
  acts: [[1764583200000, 1], [1764583260000, -1]], trades: [[1764583200000, 1.5, 0.01]], ntr: 3, status: "stream",
  lots: [{ amt: 1000.1, px: 0.013712, at: new Date("2026-12-01T10:00:00.123Z"), inherited: false }], ...extra,
});
const save = (db, rows, block = 10) => db.saveState(T, { rows, block, links: new Map(), meta: {}, at: "2026-12-09T10:00:00.000Z" });

test("после записи и чтения из базы те же строки считаются неизменившимися", () => {
  const db = openStore(":memory:");
  const rows = [pos("0xa"), pos("0xb", { balance: 0, remaining: 0, entry_usd: null, entry_at: null, lots: [], priced_amount: 0, unpriced_amount: 0, cost_usd: 0 })];
  save(db, rows);
  assert.deepEqual(changedRows(rows, db.loadPositions(T.address)), []);
});

test("изменился один кошелёк — возвращается только он; новый кошелёк тоже", () => {
  const db = openStore(":memory:");
  const rows = [pos("0xa"), pos("0xb"), pos("0xc")];
  save(db, rows);
  const next = [pos("0xa"), pos("0xb", { remaining: 999.1, balance: 1233.5678901234567, trades: [[1764583200000, 1.5, 0.01], [1764583999000, -1, 0.02]] }), pos("0xc"), pos("0xd")];
  assert.deepEqual(changedRows(next, db.loadPositions(T.address)).map((r) => r.wallet), ["0xb", "0xd"]);
});

test("изменение только партий, действий или даты входа тоже замечается", () => {
  const db = openStore(":memory:");
  save(db, [pos("0xa")]);
  const old = db.loadPositions(T.address);
  for (const extra of [{ lots: [{ amt: 1000.1, px: 0.02, at: new Date("2026-12-01T10:00:00.123Z"), inherited: false }] }, { acts: [[1, 1]] }, { entry_at: new Date("2026-12-02T00:00:00Z") }, { peak: 2001 }, { status: "x" }]) {
    assert.equal(changedRows([pos("0xa", extra)], old).length, 1, JSON.stringify(Object.keys(extra)));
  }
});

test("пустая база: пишется всё", () => {
  assert.equal(changedRows([pos("0xa"), pos("0xb")], []).length, 2);
});
