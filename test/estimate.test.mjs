// Оценка первого расчёта и выбор окна при добавлении токена Solana. Без сети.
import test from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { countSignatures, etaSeconds, isHeavy, planView, selectionTx, maxTx } from "../src/estimate.mjs";
import { makeAdder } from "../src/admin.mjs";
import { mergeTokens, readRegistry } from "../src/registry.mjs";

const DAY = 86400;
const MINT = "9tpHqTJ2d8jMZJjZzsf9MCfnCEmbAjsqjPJ56PzSpump";

test("считаются успешные транзакции за всю жизнь и за окна, старт — первая подпись", () => {
  const now = 100 * DAY;
  const est = countSignatures([{ blockTime: 40 * DAY }, { blockTime: 80 * DAY }, { blockTime: 95 * DAY }, { blockTime: 96 * DAY, err: true }], now);
  assert.deepEqual([est.started, est.total, est.windows], [40 * DAY, 3, { 30: 2, 7: 1 }]);
  assert.deepEqual([est.days.length, est.days[0], est.days[40], est.days[55], est.days.reduce((a, b) => a + b)], [61, 1, 1, 1, 3]);
});

test("объём окна: вся история, первые и последние дни", () => {
  const est = { total: 10, days: [5, 3, 0, 2] };
  assert.deepEqual([selectionTx(est, "all", 0), selectionTx(est, "first", 2), selectionTx(est, "last", 2)], [10, 8, 2]);
  assert.equal(isHeavy({ total: maxTx() + 1 }), true);
});

test("время растёт с объёмом; тяжёлым считается расчёт дольше четверти часа", () => {
  assert.ok(etaSeconds(500_000, true)[1] > etaSeconds(50_000, true)[1]);
  assert.deepEqual(etaSeconds(100_000, true), [215, 490]);
  assert.equal(isHeavy({ total: 100 }), false);
  assert.equal(isHeavy({ total: 5_000_000 }), true);
});

test("окно, в которое входит вся история, не предлагается", () => {
  assert.deepEqual(planView({ total: 10, windows: { 30: 10, 7: 4 } }).map((o) => o.days), [0, 7]);
});

async function add(total) {
  const registryFile = join(mkdtempSync(join(tmpdir(), "est-")), "tokens-admin.json");
  const started = [];
  const adder = makeAdder(async () => ({ token: { chain: "solana", symbol: "OPEQ", name: "OPEQ", address: MINT, decimals: 6, supply: 1e9 }, notes: [], info: { pools: 2, liquidity: 5 } }),
    { estimate: total == null ? async () => { throw new Error("нет узла"); } : async () => ({ started: 1, total, windows: { 30: 100, 7: 10 } }) });
  const ctx = { tokens: () => mergeTokens({}, readRegistry(registryFile)), base: () => ({}), registryFile,
    store: { cursor: async () => null }, jobs: { start: async (key) => { started.push(key); } } };
  await adder.start(MINT, ctx);
  const r = readRegistry(registryFile);
  return { started, token: r.added.opeq, plan: r.plans.opeq, notes: r.notes.opeq ?? [] };
}

test("небольшой токен тоже ждёт выбора, окно не навязывается", async () => {
  const x = await add(100);
  assert.deepEqual([x.started, x.token.historyDays, x.plan.ask], [[], undefined, true]);
});

test("большой токен ждёт выбора: расчёт не ставится, на всякий случай стоит окно 7 дней", async () => {
  const x = await add(5_000_000);
  assert.deepEqual([x.started, x.token.historyDays, x.plan.ask, x.plan.est.total], [[], 7, true, 5_000_000]);
});

test("не удалось посчитать объём — как раньше: окно 7 дней и расчёт сразу", async () => {
  const x = await add(null);
  assert.deepEqual([x.started, x.token.historyDays], [["opeq"], 7]);
  assert.match(x.notes.join(" "), /transaction count failed/);
});
