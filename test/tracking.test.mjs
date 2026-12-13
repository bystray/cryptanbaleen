// Режимы отслеживания: расписание, правила пометок, реестр и Longs. Без сети и базы.
import test from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { due, dyingRule, intervalOf, isLocked, modeOf, trackingView, ALWAYS_TRACKED } from "../src/tracking.mjs";
import { longsView } from "../src/longs.mjs";
import { setTracking, setCondition, setOwnInterval, mergeTokens, readRegistry, removeToken } from "../src/registry.mjs";

const NOW = 1_800_000_000_000, H = 3_600_000;
const SCORE = [...ALWAYS_TRACKED][0];

const D = 24 * H;
/* свечи: n часов со сделками подряд до NOW - ago, и одна старая, чтобы токен считался старше недели */
const candles = (n, ago = 0) => [[NOW - 30 * D], ...Array.from({ length: n }, (_, i) => [NOW - ago - (n - 1 - i) * H])];
const every = (t, opts) => intervalOf(t, { updatedAt: NOW, now: NOW, ...opts }).ms;

test("интервал по активности: от 48 часов со сделками — как обычно, 12–47 — раз в час, меньше — раз в сутки", () => {
  const t = { address: "0x1" };
  assert.equal(every(t, { candles: candles(48) }), 0);
  assert.equal(every(t, { candles: candles(47) }), H);
  assert.equal(every(t, { candles: candles(12) }), H);
  assert.equal(every(t, { candles: candles(11) }), D);
  assert.equal(every(t, { candles: candles(3).slice(1) }), 0, "моложе недели не замедляется");
  assert.equal(every(t, { candles: null }), 0);
  /* активность считается на момент последнего обновления: редкое обновление само по себе не замедляет */
  assert.equal(intervalOf(t, { candles: candles(48, 3 * D), updatedAt: NOW - 3 * D, now: NOW }).ms, 0);
});

test("условия «киты» и «тишина»", () => {
  const t = { address: "0x1" }, row = { price: 5, whales: { n: 4, entries: [10, 11, 12, 13] } };
  assert.equal(every(t, { condition: "whales", row, candles: candles(168) }), 3 * D);
  assert.equal(every(t, { condition: "whales", row: { ...row, price: 20 }, candles: candles(1) }), 0);
  assert.equal(every(t, { condition: "silence", candles: candles(1, H) }), 0);
  assert.equal(every(t, { condition: "silence", candles: candles(1, 2 * H) }), H);
  assert.equal(every(t, { condition: "silence", candles: candles(1, D) }), D);
});

test("SCORE: свой интервал, по умолчанию сутки; условие на него не действует и остановить нельзя", () => {
  const t = (extra) => ({ address: SCORE, ...extra });
  assert.equal(every(t(), { candles: candles(168) }), D);
  assert.equal(every(t({ interval: "hour" }), { condition: "whales" }), H);
  assert.equal(every(t({ interval: "10min" }), { candles: candles(1) }), 0);
  assert.equal(modeOf(t({ tracking: "stopped" })), "normal");
  assert.equal(modeOf({ address: "0xAbC", tracking: "stopped" }, "0xabc"), "normal");
  assert.equal(isLocked({ address: "0x1" }, "0xabc"), false);
});

test("свой интервал любого токена сильнее условия", () => {
  const t = (interval) => ({ address: "0x1", interval });
  assert.equal(every(t("3days"), { candles: candles(168) }), 3 * D);
  assert.equal(every(t("10min"), { candles: candles(1) }), 0);
  assert.equal(every(t("hour"), { condition: "silence", candles: candles(1, D) }), H);
  assert.equal(every(t("week"), { candles: candles(12) }), H, "неизвестное значение — по условию");
});

test("расписание: остановленный не обновляется; интервал с запасом на шаг таймера", () => {
  assert.equal(due(0, "normal", NOW, NOW), true);
  assert.equal(due(0, "stopped", null, NOW), false);
  assert.equal(due(H, "normal", NOW - 50 * 60_000, NOW), false);
  assert.equal(due(H, "normal", NOW - 56 * 60_000, NOW), true);
  assert.equal(due(D, "normal", null, NOW), true);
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
  async getMeta(a, k) { return k === "last" ? { px: 5, at: NOW } : k === "ohlc" ? candles(a === "0xb" ? 2 : 60, 2 * D) : null; },
  async loadPositions() { return [1, 2, 3, 4].map(whale); },
  async positionsOf() { return new Map(); },
});
const tok = (address, extra = {}) => ({ key: address, symbol: address, name: address, address, supply: 1000, public: true, ...extra });

test("вкладка Tracking: пометки, режимы, непосчитанный тяжёлый токен и SCORE без правил", async () => {
  const tokens = { a: tok("0xa"), big: tok("So1", { chain: "solana", tracking: "stopped" }), score: tok(SCORE) };
  const rows = await trackingView(store(["0xa", SCORE]), tokens, { plans: { big: { est: { total: 500 } } }, limit: 400 });
  const by = Object.fromEntries(rows.map((r) => [r.key, r]));
  assert.equal(by.a.dying.met, true);
  assert.equal(by.a.wall.list.length, 4);
  assert.equal(by.a.intervalMs, 0);
  assert.equal(by.a.heavy.met, null);
  assert.deepEqual([by.big.built, by.big.whales, by.big.mode, by.big.heavy.met], [false, null, "stopped", true]);
  assert.deepEqual([by.score.locked, by.score.dying, by.score.heavy.met], [true, null, null]);
});

test("Longs: остановленный пропадает, замедленный не уходит в Stale между обновлениями", async () => {
  const tokens = { a: tok("0xa"), r: tok("0xb"), s: tok("0xc", { tracking: "stopped" }) };
  const list = await longsView(store(["0xa", "0xb", "0xc"]), tokens, { hidden: true, now: NOW });
  assert.deepEqual(list.map((r) => [r.key, r.stale]), [["0xa", true], ["0xb", false]]);
});

test("реестр: режим сохраняется, обычный не хранится, удаление токена снимает запись", () => {
  const dir = mkdtempSync(join(tmpdir(), "baleen-tracking-")), file = join(dir, "r.json");
  try {
    const base = { a: { symbol: "A", address: "0xa" } }, merged = () => mergeTokens(base, readRegistry(file)).a;
    setTracking(file, base, "a", "stopped");
    assert.equal(merged().tracking, "stopped");
    setTracking(file, base, "a", "normal");
    assert.equal(merged().tracking, undefined);
    assert.throws(() => setTracking(file, base, "a", "rare"), /mode/);
    assert.throws(() => setTracking(file, base, "zz", "stopped"), /no such token/);
    assert.equal(readRegistry(file).condition, "activity");
    setCondition(file, "silence");
    assert.equal(readRegistry(file).condition, "silence");
    assert.throws(() => setCondition(file, "price"), /condition/);
    setOwnInterval(file, base, "a", "hour");
    assert.equal(merged().interval, "hour");
    assert.throws(() => setOwnInterval(file, base, "a", "week"), /interval/);
    setOwnInterval(file, base, "a", "auto");
    assert.equal(merged().interval, undefined);
    setTracking(file, base, "a", "stopped");
    removeToken(file, "a", "a", base);
    assert.deepEqual([readRegistry(file).tracking, readRegistry(file).intervals], [{}, {}]);
  } finally { rmSync(dir, { recursive: true, force: true }); }
});
