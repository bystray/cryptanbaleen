// Потоковый расчёт OffRouter (id 50): полный проход, сверка с wallet_lifo_now, инкрементальное обновление.
import { readFileSync, rmSync, statSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { makeClient } from "../../src/resolver.mjs";
import { ethUsdCoinbase } from "../../src/price.mjs";
import { blockClock, linearRate, runStream, exportRows, newState, stateFromRows } from "../../src/stream.mjs";
import { openStore } from "../../src/store.mjs";

const fx = (f) => fileURLToPath(new URL("../../fixtures/" + f, import.meta.url));
const TOKEN = "0x47b537f7c2c2183967fe5ba883291b8ada490db6";
const MGR = "0x8366a39cc670b4001a1121b8f6a443a643e40951";
const CURVE = "0x9525dcf8f115a4b4c4db99b3b7ceb19172363ad8";
const cfg = { token: TOKEN, decimals: 18, manager: MGR, poolId: "0x08a577c64162ff70293b60b7058d991ab5eeeaa8677a3cc8379bff71805e8a4f", curve: CURVE, curveRange: [80_900_000, 81_700_000],
  skip: new Set(["0x0000000000000000000000000000000000000000", MGR, CURVE, TOKEN]) };
const START = 80_900_000;
const c = makeClient("robinhood");
const head = process.env.TO ? +process.env.TO : parseInt(await c.call("eth_blockNumber", []), 16) - 20;
const series = await ethUsdCoinbase(Date.parse("2026-08-01"), Date.parse("2026-11-25"), fx("eth-usd-coinbase.json"));
const rate = linearRate(series);
let t = Date.now();
const clock = await blockClock(c, { from: START - 100_000, to: head, step: 50_000, cachePath: fx("block-anchors-robinhood.json") });
console.log(JSON.stringify({ step: "clock", sec: +((Date.now() - t) / 1000).toFixed(1), calls: c.stats.calls }));

// 1. полный проход до split, затем инкремент до head
const split = head - 3_000_000;
t = Date.now();
const full = newState();
const s1 = await runStream(c, cfg, full, { from: START, to: head, rate, clock });
const sec1 = (Date.now() - t) / 1000;
const rows = exportRows(full, cfg);
console.log(JSON.stringify({ step: "stream_full", sec: +sec1.toFixed(1), ...s1, rows: rows.length, holders: rows.filter((r) => r.remaining > 0.001).length }));

// 2. сверка с эталоном
const ref = new Map(readFileSync(fx("ref-all-50.csv"), "utf8").trim().split("\n").map((l) => { const [a, rem, cost, entry, at, real] = l.split(","); return [a, { rem: +rem, cost: +cost, entry: +entry, at: Date.parse(at), real: +real }]; }));
const mine = new Map(rows.map((r) => [r.wallet, r]));
let cmp = 0, remOk = 0, entryComp = 0, entry05 = 0, entry5 = 0, atComp = 0, at5 = 0, realComp = 0, realOk = 0;
const outliers = [];
const mism = [];
const realBad = [];
const entryBad = [];
let notInMine = 0;
for (const [a, r] of ref) {
  const m = mine.get(a);
  if (r.rem <= 0.01) continue;
  if (!m) { notInMine++; continue; }
  if (Math.abs(m.remaining / r.rem - 1) > 1e-4) { mism.push([a.slice(0, 10), Math.round(r.rem), Math.round(m.remaining), Math.round(m.balance), Math.round(m.unpriced_amount)]); continue; }
  cmp++;
  if (m.entry_usd != null && r.entry > 0) { entryComp++; const d = Math.abs(m.entry_usd / r.entry - 1); if (d <= 0.005) entry05++; if (d <= 0.05) entry5++; else outliers.push([a.slice(0, 10), (r.entry * 1e6).toFixed(2), (m.entry_usd * 1e6).toFixed(2)]); }
  if (m.entry_at && r.at) { atComp++; if (Math.abs(m.entry_at - r.at) <= 300_000) at5++; }
  realComp++; if (Math.abs(m.realized_usd - r.real) <= Math.max(0.5, Math.abs(r.real) * 0.01)) realOk++; else realBad.push([a.slice(0, 10), +r.real.toFixed(2), +m.realized_usd.toFixed(2), Math.round(m.realized_unknown || 0)]);
  if (m.entry_usd != null && r.entry > 0 && Math.abs(m.entry_usd / r.entry - 1) > 0.005) entryBad.push([a.slice(0, 10), +(r.entry * 1e6).toFixed(2), +(m.entry_usd * 1e6).toFixed(2), m.lots.length, m.lots.filter((l) => l.inherited).length]);
}
console.log(JSON.stringify({ step: "mismatch", ref_positive_not_in_stream: notInMine, mismatched_remaining: mism.length, sample: mism.slice(0, 12) }));
console.log(JSON.stringify({ step: "bad_realized", rows: realBad }));
console.log(JSON.stringify({ step: "bad_entry_over_0_5pct", rows: entryBad }));
console.log(JSON.stringify({ step: "compare", ref_rows: ref.size, stream_holders: rows.filter((r) => r.remaining > 0.001).length, comparable_same_remaining: cmp,
  entry: { comparable: entryComp, within_0_5pct: entry05, within_5pct: entry5 }, entry_at_within_5min: `${at5}/${atComp}`, realized_within_1pct_or_0_5usd: `${realOk}/${realComp}`, entry_outliers_over_5pct: outliers.slice(0, 8) }));

// 3. хранилище + инкремент: полный расчёт до split, сохранить, загрузить, довести до head, сравнить с полным
rmSync(fx("stream-offrouter.sqlite"), { force: true });
const store = openStore(fx("stream-offrouter.sqlite"));
const part = newState();
const sp = await runStream(c, cfg, part, { from: START, to: split, rate, clock });
store.savePositions(TOKEN, exportRows(part, cfg), split);
const loaded = stateFromRows(store.loadPositions(TOKEN), store.cursor(TOKEN));
t = Date.now();
const si = await runStream(c, cfg, loaded, { from: loaded.cursor + 1, to: head, rate, clock });
const secInc = (Date.now() - t) / 1000;
const rowsInc = new Map(exportRows(loaded, cfg).map((r) => [r.wallet, r]));
let diff = 0, maxd = 0;
for (const r of rows) { const m = rowsInc.get(r.wallet); if (!m) { diff++; continue; } const d = Math.max(Math.abs(m.remaining - r.remaining), Math.abs(m.realized_usd - r.realized_usd)); maxd = Math.max(maxd, d); if (d > 1e-3) diff++; }
console.log(JSON.stringify({ step: "incremental", split_block: split, window_blocks: head - split, sec: +secInc.toFixed(1), calls: si.calls, logs: si.transfers, rows_full: rows.length, rows_inc: rowsInc.size, rows_differ: diff, max_abs_diff: +maxd.toExponential(2) }));
store.savePositions(TOKEN, exportRows(full, cfg), head);
store.db.close();
console.log(JSON.stringify({ step: "size", sqlite_bytes: statSync(fx("stream-offrouter.sqlite")).size, rows: rows.length }));
