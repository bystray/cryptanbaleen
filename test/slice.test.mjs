// Срез с запуска: первые N дней, только для разбора; кэш транзакций читается только в пределах окна. Без сети.
import test from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { listSignatures, readCache } from "../src/solana-load.mjs";
import { addToken, mergeTokens, readRegistry, setHistoryDays, setPlan, setVisible, setWindow } from "../src/registry.mjs";
import { handleAdmin, makeJobs } from "../src/admin.mjs";
import { usdFromSeries } from "../src/solana-service.mjs";

const DAY = 86400, MINT = "9tpHqTJ2d8jMZJjZzsf9MCfnCEmbAjsqjPJ56PzSpump";
const file = (name) => join(mkdtempSync(join(tmpdir(), "slice-")), name);
const token = { key: "opeq", chain: "solana", symbol: "OPEQ", name: "OPEQ", address: MINT, decimals: 6, supply: 1e9 };

test("список подписей: срез берёт только первые дни от первой подписи", async () => {
  const list = [5, 3, 1.5, 0.5, 0].map((d, i) => ({ signature: "s" + i, slot: 100 - i, blockTime: 1000 + d * DAY, err: null }));
  const sol = { official: async (_m, [, o]) => (o.until ? [] : list) };
  const out = await listSignatures(sol, "m", { launchSec: 2 * DAY, file: file("x.sigs.jsonl") });
  assert.deepEqual([out.map((s) => s.signature), out.since, out.until], [["s4", "s3", "s2"], 1000, 1000 + 2 * DAY]);
});

test("кэш транзакций: вне окна записи не читаются", () => {
  const f = file("x.jsonl");
  writeFileSync(f, [10, 20, 30].map((t) => JSON.stringify({ sig: "s" + t, t })).join("\n") + "\n");
  assert.deepEqual([...readCache("m", { file: f }).keys()], ["s10", "s20", "s30"]);
  assert.deepEqual([...readCache("m", { file: f, since: 20 }).keys()], ["s20", "s30"]);
  assert.deepEqual([...readCache("m", { file: f, until: 30 }).keys()], ["s10", "s20"]);
});

test("срез не показывается посетителям и не переводится в окно «последние дни»", () => {
  const f = file("tokens-admin.json");
  addToken(f, {}, token);
  setVisible(f, {}, "opeq", true);
  setWindow(f, "opeq", "first", 8);
  const t = mergeTokens({}, readRegistry(f)).opeq;
  assert.deepEqual([t.launchDays, t.historyDays, t.public], [8, undefined, false]);
  assert.throws(() => setVisible(f, {}, "opeq", true), /admin only/);
  assert.throws(() => setHistoryDays(f, "opeq", 7), /slice from launch/);
  setWindow(f, "opeq", "last", 3);
  assert.deepEqual([mergeTokens({}, readRegistry(f)).opeq.launchDays, mergeTokens({}, readRegistry(f)).opeq.historyDays], [undefined, 3]);
});

/* запрос администратора без сети: handleAdmin с подставными req и send */
async function post(ctx, action, body) {
  const req = { method: "POST", headers: { "content-type": "application/json" }, async *[Symbol.asyncIterator]() { yield JSON.stringify(body); } };
  let got;
  await handleAdmin(req, null, new URL("http://x/api/admin/" + action), ctx, (_res, code, b) => { got = { code, ...b }; });
  return got;
}

test("админка: то, что не помещается в память, не запускается; посчитанный срез не обновляется", async () => {
  const registryFile = file("tokens-admin.json"), started = [];
  addToken(registryFile, {}, token);
  setPlan(registryFile, "opeq", { ask: true, est: { started: 1, total: 900_000, days: [100_000, 200_000, 600_000] } });
  let built = false;
  const jobs = makeJobs(async (key) => { started.push(key); return {}; });
  const ctx = { gate: { session: () => "0xadmin" }, isAdmin: () => true, tokens: () => mergeTokens({}, readRegistry(registryFile)), base: () => ({}), registryFile, jobs, adder: { list: () => [] },
    store: { cursor: async () => (built ? 1 : null), cursorAt: async () => 0, holders: async () => 0, getMeta: async () => null } };
  for (const body of [{ key: "opeq", mode: "all" }, { key: "opeq", mode: "first", days: 3 }, { key: "opeq", mode: "last", days: 2 }]) {
    const r = await post(ctx, "start", body);
    assert.deepEqual([r.code, /do not fit/.test(r.error)], [400, true], JSON.stringify(body));
  }
  assert.equal((await post(ctx, "start", { key: "opeq", mode: "first", days: 2 })).code, 200);
  await new Promise((r) => setTimeout(r, 20));
  assert.deepEqual([started, ctx.tokens().opeq.launchDays], [["opeq"], 2]);
  built = true;
  assert.match((await post(ctx, "refresh", { key: "opeq" })).error, /not updated/);
});

test("курс котировки моложе токена: до первых свечей цены нет, дальше обычный курс", () => {
  const h = 3600_000;
  const usdOf = usdFromSeries({ sol: [[0, 100], [10 * h, 100]], quotes: { q: [[5 * h, 2], [6 * h, 2]] } });
  assert.deepEqual([usdOf("q", 4 * h), usdOf("q", 5 * h), usdOf("q", 5.5 * h)], [null, null, 2]);
});
