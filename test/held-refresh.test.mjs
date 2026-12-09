// Цикл обновления токенов с позицией: выбор токенов, порядок, пауза при ошибке. Без сети и базы.
import test from "node:test";
import assert from "node:assert/strict";
import { heldKeys, makeHeldRefresh } from "../src/held-refresh.mjs";

const A = "0x" + "a".repeat(40);
const tokens = {
  big: { address: "0x1", supply: 1000, public: true },
  small: { address: "0x2", supply: 1000, public: true },
  none: { address: "0x3", supply: 1000, public: true },
};
const rows = { "0x1": { remaining: 10 }, "0x2": { remaining: 1 }, "0x3": { remaining: 0 } };
const px = { "0x1": 5, "0x2": 5, "0x3": 5 };
const store = {
  async positionsOf(addr) { return rows[addr] ? new Map([[A, { remaining: rows[addr].remaining, priced_amount: 0, cost_usd: 0, realized_usd: 0, entry_usd: 0 }]]) : new Map(); },
  async getMeta(addr, k) { return k === "last" ? { px: px[addr] } : null; },
};
const lists = async (o) => (o === "me" ? [{ wallet: A }] : []);

test("берутся токены с остатком, дорогая позиция первой, чужие владельцы и пустые остатки не в счёт", async () => {
  assert.deepEqual(await heldKeys({ owners: ["me", "other"], lists, tokens, store }), ["big", "small"]);
  assert.deepEqual(await heldKeys({ owners: ["other"], lists, tokens, store }), []);
});

test("проход обновляет токены по порядку; ошибка останавливает проход и удваивает паузу, успех возвращает её", async () => {
  const calls = [];
  let fail = true;
  const jobs = { async start(key, o) { calls.push([key, o.source]); if (fail) throw new Error("HTTP 429"); } };
  const h = makeHeldRefresh({ jobs, tokens: () => tokens, store, owners: () => ["me"], lists, everyMs: 1000, maxMs: 3000 });
  await h.pass();
  assert.deepEqual(calls, [["big", "timer"]]);
  assert.equal(h.state().waitMs, 2000);
  assert.deepEqual(h.state().failed.map((f) => f.key), ["big"]);
  await h.pass(); assert.equal(h.state().waitMs, 3000);
  await h.pass(); assert.equal(h.state().waitMs, 3000);
  fail = false; calls.length = 0;
  await h.pass();
  assert.deepEqual(calls.map((c) => c[0]), ["big", "small"]);
  assert.equal(h.state().waitMs, 1000);
  assert.deepEqual(h.state().failed, []);
});

test("пока идёт «Update all», проход пропускается", async () => {
  const calls = [];
  const h = makeHeldRefresh({ jobs: { async start(k) { calls.push(k); } }, tokens: () => tokens, store, owners: () => ["me"], lists, busy: () => true });
  await h.pass();
  assert.deepEqual(calls, []);
});

test("start ставит таймер на everyMs, stop его снимает", () => {
  const set = [];
  const h = makeHeldRefresh({ jobs: {}, tokens: () => tokens, store, owners: () => [], lists, everyMs: 777, setTimer: (fn, ms) => (set.push(ms), 1), clearTimer: () => set.push("clear") });
  h.start(); h.stop();
  assert.deepEqual(set, [777, "clear"]);
});
