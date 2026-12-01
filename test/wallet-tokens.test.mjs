// «Ещё в токенах»: в каких других токенах базы у кошелька есть история. Без сети и базы.
import test from "node:test";
import assert from "node:assert/strict";
import { walletTokensView } from "../src/service.mjs";

const W = "0x" + "a".repeat(40);
const tok = (address, chain, extra = {}) => ({ symbol: address.toUpperCase(), name: address, address, chain, public: true, ...extra });
const tokens = {
  own: tok("own"), gone: tok("gone"), small: tok("small"), big: tok("big", "elysium"), never: tok("never"),
  secret: tok("secret", undefined, { public: false }), sol: tok("sol", "solana"), sol2: tok("sol2", "solana"),
};
const row = (remaining, buys = 1) => ({ remaining, buys, realized_usd: 5 });
const rows = { own: row(10), gone: row(0), small: row(1), big: row(100, 0), secret: row(7), sol: row(3), sol2: row(4) };
const asked = [];
const store = {
  async position(address, wallet) { asked.push(wallet); return rows[address] ?? null; },
  async getMeta() { return { px: 2 }; },
};

test("свой токен и Solana не входят; открытые позиции по стоимости, закрытые в конце", async () => {
  asked.length = 0;
  const v = await walletTokensView("own", "0x" + "A".repeat(40), store, { tokens });
  assert.deepEqual(v.tokens.map((t) => [t.key, t.held, t.value, t.buys]), [["big", true, 200, 0], ["small", true, 2, 1], ["gone", false, null, 1]]);
  assert.ok(asked.every((wallet) => wallet === W));
});

test("скрытый токен виден только администратору", async () => {
  assert.ok(!(await walletTokensView("own", W, store, { tokens })).tokens.some((t) => t.key === "secret"));
  assert.ok((await walletTokensView("own", W, store, { tokens, hidden: true })).tokens.some((t) => t.key === "secret"));
});

test("адрес Solana ищется только в токенах Solana; неизвестный токен — null", async () => {
  assert.deepEqual((await walletTokensView("sol", "Abc", store, { tokens })).tokens.map((t) => t.key), ["sol2"]);
  assert.equal(await walletTokensView("нет", W, store, { tokens }), null);
});
