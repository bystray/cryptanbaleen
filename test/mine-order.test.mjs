// Порядок кнопок токенов по позиции своих кошельков: сводка по токенам и сортировка. Без сети и базы.
import { test } from "node:test";
import assert from "node:assert/strict";
import { mineSummary } from "../src/my-wallets.mjs";
import { sortTokens } from "../server/public/my-wallets.js";

const A = "0x" + "a".repeat(40), B = "0x" + "b".repeat(40), SOL = "3RkzUvj17tpcFrWYatMCALtv6LWgALZqJiszDCwpen49";
const tokens = {
  big: { address: "big", chain: "robinhood", supply: 1000, public: true }, small: { address: "small", chain: "elysium", supply: 1000, public: true },
  nopx: { address: "nopx", chain: "robinhood", supply: 1000, public: true }, empty: { address: "empty", chain: "robinhood", supply: 1000, public: true },
  secret: { address: "secret", chain: "robinhood", supply: 1000, public: false }, sol: { address: "sol", chain: "solana", supply: 1000, public: true },
};
const rows = { big: { [A]: 100, [B]: 50 }, small: { [A]: 10 }, nopx: { [A]: 500 }, empty: { [A]: 0 }, secret: { [A]: 9 }, sol: { [SOL]: 20, [A]: 7 } };
const px = { big: 2, small: 1, nopx: null, empty: 5, secret: 100, sol: 3 };
const store = {
  async positionsOf(address, ws) { return new Map(ws.filter((w) => rows[address]?.[w] !== undefined).map((w) => [w, { remaining: rows[address][w] }])); },
  async getMeta(address) { return px[address] ? { px: px[address] } : null; },
};

test("сводка по токенам: стоимость остатка своих кошельков, только токены с остатком; сети не смешиваются; скрытый токен только администратору", async () => {
  const { tokens: t } = await mineSummary([A.toUpperCase().replace("0X", "0x"), B, SOL, "мусор", A], tokens, store);
  assert.deepEqual(Object.keys(t).sort(), ["big", "nopx", "small", "sol"]);
  assert.deepEqual(t.big, { remaining: 150, pct: 15, value: 300 });
  assert.deepEqual(t.sol, { remaining: 20, pct: 2, value: 60 }, "в токене Solana только адрес Solana");
  assert.equal(t.nopx.value, null, "без цены значения нет, но позиция есть");
  assert.ok(!("secret" in t) && !("empty" in t));
  assert.ok("secret" in (await mineSummary([A], tokens, store, { hidden: true })).tokens);
  assert.deepEqual((await mineSummary([], tokens, store)).tokens, {});
});

test("порядок кнопок: дорогая позиция первой, без цены после позиций с ценой, без позиции в конце в прежнем порядке", async () => {
  const list = Object.keys(tokens).map((key) => ({ key }));
  const summary = await mineSummary([A, B, SOL], tokens, store);
  assert.deepEqual(sortTokens(list, summary).map((t) => t.key), ["big", "sol", "small", "nopx", "empty", "secret"]);
  assert.deepEqual(sortTokens(list, null).map((t) => t.key), list.map((t) => t.key), "без данных порядок прежний");
  assert.deepEqual(sortTokens(list, { tokens: {} }).map((t) => t.key), list.map((t) => t.key));
  const tie = { tokens: { big: { value: 10, pct: 1 }, small: { value: 10, pct: 5 } } };
  assert.deepEqual(sortTokens(list, tie).slice(0, 2).map((t) => t.key), ["small", "big"], "при равной стоимости больше доля эмиссии");
});
