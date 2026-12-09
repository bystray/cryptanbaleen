import { test } from "node:test";
import assert from "node:assert/strict";
import { median, longRow, longsView, STALE_MS } from "../src/longs.mjs";

const SUP = 1_000_000, NOW = 1_800_000_000_000;
const T = { key: "x", symbol: "X", name: "X", supply: SUP, address: "0xtoken", public: true };
const row = (wallet, remaining, entry, o = {}) => ({ wallet, balance: remaining, remaining, entry_usd: entry, priced_amount: remaining, cost_usd: remaining * (entry ?? 0), realized_usd: 0, ...o });

test("median: нечётное, чётное и пустой список", () => {
  assert.equal(median([]), null);
  assert.equal(median([3, 1, 2]), 2);
  assert.equal(median([4, 1, 3, 2]), 2.5);
});

test("longRow: китов отбирают по 1 % остатка и известному входу, служебные и создатель не в счёте", () => {
  const rows = [
    row("a", 20_000, 0.10), row("b", 30_000, 0.20), row("c", 15_000, 0.40),
    row("d", 5_000, 0.01), // 0,5 %: не кит
    row("e", 50_000, null), // вход неизвестен
    row("hook", 40_000, 0.05), row("dev", 60_000, 0.01),
    row("0x000000000000000000000000000000000000dead", 90_000, 0.5),
  ];
  const r = longRow(T, { rows, price: 0.10, updatedAt: NOW - 1000, svc: new Set(["hook"]), dev: "dev", now: NOW });
  assert.deepEqual(r.whales.entries, [0.10, 0.20, 0.40]);
  assert.equal(r.whales.n, 3);
  assert.equal(r.whales.median, 0.20);
  assert.deepEqual(r.whales.list.map((w) => w.e).sort(), [0.10, 0.20, 0.40]);
  assert.equal(r.whales.medianM, 0.01, "средние (0,05–1 %): один кошелёк d");
  assert.equal(r.supply, SUP);
  assert.equal(r.toMedian, 0.10 / 0.20 - 1);
  assert.equal(r.cap, 0.10 * SUP);
  assert.equal(r.stale, false);
  assert.equal(r.me, null);
});

test("longRow: без китов медианы нет, без цены нет и положения; срез старше суток — устаревший", () => {
  const r = longRow(T, { rows: [row("d", 5_000, 0.01)], price: null, updatedAt: NOW - STALE_MS - 1, now: NOW });
  assert.equal(r.whales.median, null);
  assert.equal(r.toMedian, null);
  assert.equal(r.cap, null);
  assert.equal(r.stale, true);
  assert.equal(longRow(T, { rows: [], updatedAt: null, now: NOW }).stale, true);
});

test("longRow: позиция своих кошельков — вход, открытый результат, остаток", () => {
  const mine = [row("m1", 10_000, 0.05), row("m2", 10_000, 0.15)];
  const r = longRow(T, { rows: [], mineRows: mine, price: 0.20 });
  assert.equal(r.me.held, true);
  assert.equal(r.me.remaining, 20_000);
  assert.ok(Math.abs(r.me.entry - 0.10) < 1e-12);
  assert.ok(Math.abs(r.me.open - 2000) < 1e-9); // 20 000 × 0,20 − (500 + 1500)
  const closed = longRow(T, { rows: [], mineRows: [row("m1", 0, 0.05, { realized_usd: 70 })], price: 0.20 });
  assert.equal(closed.me.held, false);
  assert.equal(closed.me.realized, 70);
});

test("longsView: только построенные токены, скрытые — по флагу, чужие кошельки не мешают цепи", async () => {
  const tokens = { x: T, h: { ...T, key: "h", address: "0xh", public: false }, n: { ...T, key: "n", address: "0xn" } };
  const meta = { last: { px: 0.1, at: NOW } };
  const store = {
    cursor: async (a) => (a === "0xn" ? null : 1),
    getMeta: async (a, k) => meta[k] ?? null,
    cursorAt: async () => NOW,
    loadPositions: async () => [row("a", 20_000, 0.1)],
    positionsOf: async (a, ws) => new Map(ws.map((w) => [w, row(w, 1000, 0.05)])),
  };
  const evm = "0x" + "ab".repeat(20), sol = "So11111111111111111111111111111111111111112";
  const pub = await longsView(store, tokens, { addrs: [evm, sol, "junk"], now: NOW });
  assert.deepEqual(pub.map((r) => r.key), ["x"]);
  assert.equal(pub[0].me.remaining, 1000);
  assert.deepEqual((await longsView(store, tokens, { hidden: true, now: NOW })).map((r) => r.key), ["x", "h"]);
});
