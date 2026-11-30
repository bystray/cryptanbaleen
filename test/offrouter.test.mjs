// Регрессия потокового расчёта OffRouter против эталона wallet_lifo_compute на блоке 121 488 572.
// Сеть не нужна: ответы RPC записаны в fixtures/offrouter-rpc.json.gz (test/record-offrouter.mjs).
// Пороги — то, что расчёт даёт сейчас (docs/STAGE0.md, «Потоковый режим»); известные расхождения эталона перечислены там же.
import { test } from "node:test";
import assert from "node:assert/strict";
import { copyFileSync, mkdtempSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { blockClock, runStream, newState, exportRows, stateFromRows, MINUTE_KEEP_MS } from "../src/stream.mjs";
import { openStore } from "../src/store.mjs";
import { OFFROUTER, fixtureRate } from "./offrouter-setup.mjs";
import { replay } from "./replay.mjs";

const fx = (f) => fileURLToPath(new URL("../fixtures/" + f, import.meta.url));
const csv = (f) => readFileSync(fx(f), "utf8").trim().split("\n").map((l) => l.trim().split(","));
const FLOOR = { remOk: 76, entry05: 66, entry5: 74, realOk: 62 }; // docs/STAGE0.md: 76 из 77, 66 и 74 из 76, 62 из 76
const tmp = mkdtempSync(join(tmpdir(), "baleen-test-"));
const { START, HEAD, cfg } = OFFROUTER;

async function compute(from, to, st = newState()) {
  const c = replay(fx("offrouter-rpc.json.gz"));
  const anchors = join(tmp, "anchors.json");
  copyFileSync(fx("block-anchors-robinhood.json"), anchors); // blockClock перезаписывает кэш якорей
  const clock = await blockClock(c, { from: START - 100_000, to: HEAD, step: 50_000, cachePath: anchors });
  const stats = await runStream(c, cfg, st, { from, to, rate: fixtureRate(), clock });
  return { st, stats };
}

const full = await compute(START, HEAD);
const rows = exportRows(full.st, cfg);
const mine = new Map(rows.map((r) => [r.wallet, r]));

test("прочитаны все события журнала", () => {
  assert.equal(full.stats.transfers, 26_384);
  assert.equal(full.stats.swaps, 9_953);
  assert.equal(full.stats.curve, 2_080);
  assert.equal(rows.length, 2_197);
});

test("балансы держателей совпадают с эталоном token_balances", () => {
  const ref = csv("ref-balances-50.csv").map(([a, b]) => [a, +b]).filter(([, b]) => b > 0.001);
  const skip = new Set([...cfg.skip, "0x000000000000000000000000000000000000dead"]); // адрес сжигания в эталоне не держатель
  let checked = 0;
  const bad = [];
  for (const [a, b] of ref) {
    if (skip.has(a)) continue;
    checked++;
    const m = mine.get(a);
    if (!m || Math.abs(m.balance - b) > Math.max(0.01, b * 1e-9)) bad.push([a, b, m?.balance]);
  }
  assert.ok(checked > 200, "в эталоне мало держателей: " + checked);
  assert.deepEqual(bad, []);
  const ours = rows.filter((r) => r.balance > 0.001 && !skip.has(r.wallet)).length;
  const extra = rows.filter((r) => r.balance > 0.001 && !skip.has(r.wallet) && !ref.some(([a]) => a === r.wallet)).map((r) => [r.wallet, r.balance]);
  assert.deepEqual(extra, [], "держатели, которых нет в эталоне");
});

test("остаток, вход и результат против wallet_lifo_compute", () => {
  const ref = csv("ref-all-50.csv").map(([a, rem, cost, entry, at, real]) => ({ a, rem: +rem, entry: +entry, at: Date.parse(at), real: +real }));
  const m = { refHolders: 0, missing: 0, remOk: 0, entryComp: 0, entry05: 0, entry5: 0, atComp: 0, at5: 0, realComp: 0, realOk: 0 };
  for (const r of ref) {
    if (r.rem <= 0.01) continue;
    m.refHolders++;
    const x = mine.get(r.a);
    if (!x) { m.missing++; continue; }
    if (Math.abs(x.remaining / r.rem - 1) > 1e-4) continue;
    m.remOk++;
    if (x.entry_usd != null && r.entry > 0) { m.entryComp++; const d = Math.abs(x.entry_usd / r.entry - 1); if (d <= 0.005) m.entry05++; if (d <= 0.05) m.entry5++; }
    if (x.entry_at && r.at) { m.atComp++; if (Math.abs(x.entry_at - r.at) <= 300_000) m.at5++; }
    m.realComp++;
    if (Math.abs(x.realized_usd - r.real) <= Math.max(0.5, Math.abs(r.real) * 0.01)) m.realOk++;
  }
  console.log(JSON.stringify(m));
  assert.equal(m.missing, 0, "держатели эталона, которых нет в расчёте");
  assert.ok(m.remOk >= FLOOR.remOk, `остаток совпал у ${m.remOk} из ${m.refHolders}, ожидалось не меньше ${FLOOR.remOk}`);
  assert.ok(m.entry05 >= FLOOR.entry05, `вход в пределах 0,5 %: ${m.entry05}, ожидалось не меньше ${FLOOR.entry05}`);
  assert.ok(m.entry5 >= FLOOR.entry5, `вход в пределах 5 %: ${m.entry5}, ожидалось не меньше ${FLOOR.entry5}`);
  assert.equal(m.at5, m.atComp, "время входа в пределах 5 минут у всех");
  assert.ok(m.realOk >= FLOOR.realOk, `результат в пределах 1 % или 0,5 $: ${m.realOk}, ожидалось не меньше ${FLOOR.realOk}`);
});

test("минутные свечи хранятся за 26 часов и сходятся с часовыми", () => {
  const keys = [...full.st.ohlc1m.keys()];
  assert.ok(keys.length > 0);
  assert.deepEqual(keys, [...keys].sort((a, b) => a - b), "минуты идут по времени");
  assert.ok(keys.at(-1) - keys[0] <= MINUTE_KEEP_MS);
  const hours = new Map();
  for (const [m, [o, hi, lo, c]] of full.st.ohlc1m) {
    const h = Math.floor(m / 3_600_000) * 3_600_000, e = hours.get(h);
    if (e) { e[1] = Math.max(e[1], hi); e[2] = Math.min(e[2], lo); e[3] = c; } else hours.set(h, [o, hi, lo, c]);
  }
  // первый час может быть обрезан сроком хранения
  for (const [h, candle] of [...hours].slice(1)) assert.deepEqual(candle, full.st.ohlc.get(h));
});

test("инкремент через хранилище даёт то же, что полный проход", async () => {
  const split = HEAD - 3_000_000;
  const part = await compute(START, split);
  const store = openStore(join(tmp, "inc.sqlite"));
  try {
    store.savePositions(cfg.token, exportRows(part.st, cfg), split);
    const loaded = stateFromRows(store.loadPositions(cfg.token), store.cursor(cfg.token));
    loaded.codes = part.st.codes;
    await compute(split + 1, HEAD, loaded);
    const inc = new Map(exportRows(loaded, cfg).map((r) => [r.wallet, r]));
    assert.equal(inc.size, rows.length);
    for (const r of rows) {
      const x = inc.get(r.wallet);
      assert.ok(x, "нет кошелька после инкремента: " + r.wallet);
      assert.ok(Math.abs(x.remaining - r.remaining) < 1e-3 && Math.abs(x.realized_usd - r.realized_usd) < 1e-3, "расхождение у " + r.wallet);
    }
  } finally { store.db.close(); }
});
