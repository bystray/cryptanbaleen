import { test } from "node:test";
import assert from "node:assert/strict";
import { makeCashReader, handleCash, SOLANA_RPC } from "../src/cash.mjs";

const EVM = "0x" + "a".repeat(40), SOL = "DqdrK5PLPobbnuN3UbCdNXvaqqnUEVS2KbaiFEkZRJ1Y";
const ok = (result) => ({ ok: true, json: async () => ({ result }) });
const account = (v) => ({ account: { data: { parsed: { info: { tokenAmount: { uiAmountString: v } } } } } });
const node = (url, { body }) => {
  const { method, params } = JSON.parse(body);
  if (method === "eth_call") return ok("0x" + (256_500_000).toString(16));
  assert.equal(url, SOLANA_RPC);
  return ok({ value: params[1].mint.startsWith("EPj") ? [account("100.5"), account("9")] : [] });
};

test("остатки стейблкоинов: по кошелькам от большего, счета Solana складываются, нули и посторонние строки не в счёт, ответ узла помнится", async () => {
  let calls = 0;
  const reader = makeCashReader({ fetcher: async (u, o) => { calls++; return node(u, o); } });
  const d = await reader.read([EVM, SOL, "not-a-wallet"]);
  assert.deepEqual(d.wallets, [
    { wallet: EVM, total: 256.5, items: [{ chain: "Robinhood", symbol: "USDG", amount: 256.5 }] },
    { wallet: SOL, total: 109.5, items: [{ chain: "Solana", symbol: "USDC", amount: 109.5 }] },
  ]);
  assert.equal(d.total, 366);
  assert.deepEqual(d.failed, []);
  await reader.read([EVM, SOL]);
  assert.equal(calls, 3);
});

test("сеть без ответа называется, остальные суммы остаются", async () => {
  const reader = makeCashReader({ sleep: async () => {}, fetcher: async (u, o) => (u === SOLANA_RPC ? { ok: false, status: 429 } : node(u, o)) });
  const d = await reader.read([EVM, SOL]);
  assert.equal(d.total, 256.5);
  assert.deepEqual(d.failed, ["Solana"]);
});

test("/api/admin/cash: только администратору", async () => {
  const call = async (me, admin) => {
    let code;
    await handleCash({ method: "GET" }, {}, new URL("http://x/api/admin/cash?addrs=" + EVM), { session: () => me, isAdmin: () => admin, reader: { read: async () => ({}) } }, (_res, c) => { code = c; });
    return code;
  };
  assert.equal(await call(null, false), 401);
  assert.equal(await call(EVM, false), 403);
  assert.equal(await call(EVM, true), 200);
});
