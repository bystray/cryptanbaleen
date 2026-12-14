// Круг «результат в токенах базы»: когда он есть и что в нём. Без сети и базы.
import test from "node:test";
import assert from "node:assert/strict";
import { traderOf, totalOf } from "../src/traders.mjs";
import { bayTradersView } from "../src/service.mjs";

test("итог позиции: продажи плюс открытая часть, без цены — только продажи", () => {
  const r = { realized_usd: 68, priced_amount: 10, cost_usd: 120 };
  assert.equal(totalOf(r, 2), -32);
  assert.equal(totalOf(r, null), 68);
});

test("круг: от двух токенов с итогом и $20 оборота; отметка, когда решает один токен", () => {
  assert.deepEqual(traderOf([60, -40]), { plus: 60, minus: 40, wins: 1, n: 2, one: false });
  assert.deepEqual(traderOf([80, -10, -10, 0]), { plus: 80, minus: 20, wins: 1, n: 3, one: true });
  assert.equal(traderOf([500]), null);
  assert.equal(traderOf([500, 0.001]), null);
  assert.equal(traderOf([10, -9]), null);
  assert.ok(traderOf([10, -10]));
});

test("круги Залива: мелкие и служебные кошельки не считаются, скрытый токен и чужая сеть не входят", async () => {
  const tok = (address, chain, extra = {}) => ({ address, chain, supply: 1000, public: true, ...extra });
  const tokens = { own: tok("own", undefined, { launchHook: "0xhook" }), two: tok("two", "elysium"), secret: tok("secret", undefined, { public: false }), sol: tok("sol", "solana") };
  const row = (wallet, realized_usd, size = 5) => ({ wallet, realized_usd, priced_amount: 0, cost_usd: 0, peak: size, remaining: size, balance: size });
  const data = { own: [row("a", 30), row("dust", 30, 0.5), row("0xhook", 30), row("b", 30)], two: [row("a", -10), row("dust", -10), row("0xhook", -10)], secret: [row("b", -10)], sol: [row("b", -10)] };
  const store = {
    async resultRows(address) { return data[address]; },
    async resultRowsOf(addresses, wallets) { return addresses.flatMap((token) => data[token].filter((r) => wallets.includes(r.wallet)).map((r) => ({ ...r, token }))); },
    async metaOf() { return new Map(); },
  };
  assert.deepEqual(Object.keys((await bayTradersView("own", store, { tokens })).traders), ["a"]);
  assert.deepEqual(Object.keys((await bayTradersView("own", store, { tokens, hidden: true })).traders).sort(), ["a", "b"]);
  assert.equal(await bayTradersView("нет", store, { tokens }), null);
});
