// Режимы отслеживания: расписание, правила пометок, реестр и Longs. Без сети и базы.
import test from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { due, dyingRule, isLocked, modeOf, trackingView, RARE_MS, ALWAYS_TRACKED } from "../src/tracking.mjs";
import { longsView } from "../src/longs.mjs";
import { setTracking, mergeTokens, readRegistry, removeToken } from "../src/registry.mjs";

const NOW = 1_800_000_000_000, H = 3_600_000;
const SCORE = [...ALWAYS_TRACKED][0];

test("расписание: остановленный не обновляется, редкий — раз в три дня, SCORE и токен входа всегда обычные", () => {
  const t = (tracking, address = "0x1") => ({ address, tracking });
  assert.equal(due(t(), NOW - H, { now: NOW }), true);
  assert.equal(due(t("stopped"), null, { now: NOW }), false);
  assert.equal(due(t("rare"), NOW - RARE_MS + H, { now: NOW }), false);
  assert.equal(due(t("rare"), NOW - RARE_MS, { now: NOW }), true);
  assert.equal(due(t("rare"), null, { now: NOW }), true);
  assert.equal(modeOf(t("stopped", SCORE)), "normal");
  assert.equal(modeOf(t("stopped", "0xAbC"), "0xabc"), "normal");
  assert.equal(isLocked(t(undefined, "0x1"), "0xabc"), false);
});

test("«умирающий»: китов от 4 до 9 и цена не выше самого дешёвого входа", () => {
  const row = (n, price) => ({ price, whales: { n, entries: Array.from({ length: n }, (_, i) => 10 + i) } });
  assert.equal(dyingRule(row(4, 10)).met, true);
  assert.equal(dyingRule(row(9, 5)).met, true);
  assert.equal(dyingRule(row(3, 5)).met, false);
  assert.equal(dyingRule(row(10, 5)).met, false);
  assert.equal(dyingRule(row(5, 10.01)).met, false);
  assert.deepEqual(dyingRule(row(0, 5)), { count: false, below: null, met: false });
});

const whale = (i) => ({ wallet: "0x" + String(i).repeat(40), remaining: 20, entry_usd: 10 + i, priced_amount: 20, cost_usd: 200, realized_usd: 0 });
const store = (built) => ({
  async cursor(a) { return built.includes(a) ? 1 : null; },
  async cursorAt() { return NOW - 2 * 24 * H; },
  async getMeta(a, k) { return k === "last" ? { px: 5, at: NOW } : null; },
  async loadPositions() { return [1, 2, 3, 4].map(whale); },
  async positionsOf() { return new Map(); },
});
const tok = (address, extra = {}) => ({ key: address, symbol: address, name: address, address, supply: 1000, public: true, ...extra });

test("вкладка Tracking: пометки, режимы, непосчитанный тяжёлый токен и SCORE без правил", async () => {
  const tokens = { a: tok("0xa"), big: tok("So1", { chain: "solana", tracking: "stopped" }), score: tok(SCORE) };
  const rows = await trackingView(store(["0xa", SCORE]), tokens, { plans: { big: { est: { total: 500 } } }, limit: 400 });
  const by = Object.fromEntries(rows.map((r) => [r.key, r]));
  assert.equal(by.a.dying.met, true);
  assert.equal(by.a.firstCap, 11 * 1000);
  assert.equal(by.a.heavy.met, null);
  assert.deepEqual([by.big.built, by.big.whales, by.big.mode, by.big.heavy.met], [false, null, "stopped", true]);
  assert.deepEqual([by.score.locked, by.score.dying, by.score.heavy.met], [true, null, null]);
});

test("Longs: остановленный пропадает, редкий не уходит в Stale между обновлениями", async () => {
  const tokens = { a: tok("0xa"), r: tok("0xb", { tracking: "rare" }), s: tok("0xc", { tracking: "stopped" }) };
  const list = await longsView(store(["0xa", "0xb", "0xc"]), tokens, { hidden: true, now: NOW });
  assert.deepEqual(list.map((r) => [r.key, r.stale]), [["0xa", true], ["0xb", false]]);
});

test("реестр: режим сохраняется, обычный не хранится, удаление токена снимает запись", () => {
  const dir = mkdtempSync(join(tmpdir(), "baleen-tracking-")), file = join(dir, "r.json");
  try {
    const base = { a: { symbol: "A", address: "0xa" } };
    setTracking(file, base, "a", "rare");
    assert.equal(mergeTokens(base, readRegistry(file)).a.tracking, "rare");
    setTracking(file, base, "a", "normal");
    assert.equal(mergeTokens(base, readRegistry(file)).a.tracking, undefined);
    assert.throws(() => setTracking(file, base, "a", "off"), /mode/);
    assert.throws(() => setTracking(file, base, "zz", "rare"), /no such token/);
    setTracking(file, base, "a", "stopped");
    removeToken(file, "a", "a", base);
    assert.deepEqual(readRegistry(file).tracking, {});
  } finally { rmSync(dir, { recursive: true, force: true }); }
});
