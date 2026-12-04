// «Другие токены» для пачки кошельков: позиции в других токенах той же сети и общий итог. Без сети и базы.
import test from "node:test";
import assert from "node:assert/strict";
import { walletsOtherTokensView, OTHER_TOKENS_MAX } from "../src/service.mjs";

const A = "0x" + "a".repeat(40), B = "0x" + "b".repeat(40);
const tok = (address, chain, extra = {}) => ({ symbol: address.toUpperCase(), name: address, address, chain, public: true, ...extra });
const tokens = { own: tok("own"), other: tok("other"), secret: tok("secret", undefined, { public: false }), sol: tok("sol", "solana") };
const row = (remaining, realized) => ({ remaining, buys: 1, realized_usd: realized, priced_amount: 0, cost_usd: 0 });
const data = { own: { [A]: row(10, 50), [B]: row(0, 5) }, other: { [A]: row(0, -20) }, secret: { [A]: row(5, 1) }, sol: { [A]: row(1, 1) } };
const store = {
  async positionsOf(address, wallets) { return new Map(wallets.filter((w) => data[address]?.[w]).map((w) => [w, data[address][w]])); },
  async getMeta() { return { px: 2 }; },
};

test("кошелёк в другом токене той же сети: символ, держит или вышел, итог; Solana и скрытый токен не входят", async () => {
  const v = await walletsOtherTokensView("own", [A, B], store, { tokens });
  assert.deepEqual(Object.keys(v.wallets), [A]);
  assert.deepEqual(v.wallets[A].map((t) => [t.key, t.held, t.total]), [["other", false, -20]]);
  assert.equal(v.traders[A].n, 2, "общий итог считается вместе с собственным токеном");
});

test("администратор видит скрытый токен; неизвестный токен — null; адресов не больше лимита", async () => {
  assert.ok((await walletsOtherTokensView("own", [A], store, { tokens, hidden: true })).wallets[A].some((t) => t.key === "secret"));
  assert.equal(await walletsOtherTokensView("нет", [A], store, { tokens }), null);
  let asked = 0;
  await walletsOtherTokensView("own", Array.from({ length: OTHER_TOKENS_MAX + 50 }, (_, i) => "0x" + String(i + 1).padStart(40, "0")), { async positionsOf(a, w) { asked = Math.max(asked, w.length); return new Map(); }, async getMeta() { return null; } }, { tokens });
  assert.equal(asked, OTHER_TOKENS_MAX);
});
