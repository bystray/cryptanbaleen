// Поиск настроек по адресу и добавление в фоне. Сеть не нужна: узлы и GeckoTerminal подменены.
import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { chainOf, evmChainOf, cleanNames, freeKey, abiString, ratePool, discoverRobinhood, discoverEvm, discoverSolana, findLaunchPool } from "../src/discover.mjs";
import { adoptLaunchPool } from "../src/service.mjs";
import { parseToken, readRegistry, mergeTokens, addToken, setPool, ON_CURVE } from "../src/registry.mjs";
import { makeAdder } from "../src/admin.mjs";
import { CURVE_BUY, V4_SWAP } from "../src/price.mjs";
import { USDC, WSOL } from "../src/solana-stream.mjs";

test("сеть по адресу, чистка названий и свободный ключ", () => {
  assert.equal(chainOf("0x" + "a".repeat(40)), "robinhood");
  assert.equal(chainOf("3RkzUvj17tpcFrWYatMCALtv6LWgALZqJiszDCwpen49"), "solana");
  assert.throws(() => chainOf("мой токен"), /not recognized/);
  assert.deepEqual(cleanNames('<img src=x>', 'a "b" <c>', "0xabcdef12"), { symbol: "IMGSRCX", name: "a b c" });
  assert.deepEqual(cleanNames("🚀", "", "0xabcdef1234"), { symbol: "ABCDEF", name: "ABCDEF" });
  assert.equal(freeKey("P/ACC", new Set()), "pacc");
  assert.equal(freeKey("PACC", new Set(["pacc", "pacc2"])), "pacc3");
  assert.equal(freeKey("$", new Set()), "token");
});

const word = (v) => BigInt.asUintN(256, BigInt(v)).toString(16).padStart(64, "0");
const str = (s) => "0x" + word(32) + word(s.length) + Buffer.from(s).toString("hex").padEnd(64, "0");

/** Узел с токеном: два пула к ETH (второй торгуется активнее), выпуск на кривую, сделки на кривой до второго пула. */
function fakeChain({ pools = true, curve = true, held = 0n, hooked = false, born = "2026-09-01" } = {}) {
  const HOOK = "0x" + "e".repeat(40);
  const hookData = "0x" + "0".repeat(128) + "0".repeat(24) + HOOK.slice(2);
  const token = "0x" + "1".repeat(40), holder = "0x" + "2".repeat(40), A = "0x" + "a".repeat(64), B = "0x" + "b".repeat(64);
  const log = (n, topics, data = "0x") => ({ blockNumber: "0x" + n.toString(16), topics, data });
  const events = [
    ...(pools ? [log(1_000_100, ["init", A, "0x0", token]), log(1_000_900, ["init", B, "0x0", token], hooked ? hookData : "0x")] : []),
    log(1_000_000, ["transfer", "0x" + "0".repeat(64), "0x" + "0".repeat(24) + holder.slice(2)]),
    log(1_000_050, [CURVE_BUY]), log(1_000_800, [CURVE_BUY]),
    log(1_500_000, [V4_SWAP, A], "0x" + word(1n * 10n ** 18n)), log(1_500_001, [V4_SWAP, B], "0x" + word(-9n * 10n ** 18n)),
  ];
  const client = { call: async (method, [p]) => {
    if (method === "eth_getCode") return "0x6001";
    if (method === "eth_blockNumber") return "0x" + (2_000_000).toString(16);
    if (method === "eth_getBlockByNumber") return { timestamp: "0x" + Math.floor(Date.parse(born) / 1000).toString(16) };
    if (method === "eth_call" && p.data.startsWith("0x70a08231")) return "0x" + word(held);
    if (method === "eth_call") return { "0x06fdde03": str("My Token"), "0x95d89b41": str("MINE"), "0x313ce567": "0x" + word(18), "0x18160ddd": "0x" + word(10n ** 27n) }[p.data];
    const from = parseInt(p.fromBlock, 16), to = parseInt(p.toBlock, 16);
    assert.ok(to - from < 10_000_000, "окно не больше разрешённого узлом");
    const inside = events.filter((e) => { const n = parseInt(e.blockNumber, 16); return n >= from && n <= to; });
    if (p.address === holder) return curve ? inside.filter((e) => e.topics[0] === CURVE_BUY) : [];
    if (p.topics[0] === V4_SWAP) return inside.filter((e) => e.topics[0] === V4_SWAP && p.topics[1].includes(e.topics[1]));
    if (p.address === token) return inside.filter((e) => e.topics[0] === "transfer");
    return inside.filter((e) => e.topics[0] === "init");
  } };
  return { client, token, holder, A, B, HOOK };
}

test("Robinhood: берётся самый торгуемый пул, начало по выпуску, кривая по её сделкам", async () => {
  const f = fakeChain();
  const { token, notes } = await discoverRobinhood(f.token, { manager: "0xm", client: f.client });
  assert.deepEqual(token, { chain: "robinhood", symbol: "MINE", name: "My Token", address: f.token, decimals: 18, supply: 1e9, poolId: f.B, startBlock: 1_000_000, curve: f.holder, curveRange: [1_000_000, 1_000_800] });
  assert.match(notes[0], /pools against ETH: 2.*10 %/);
  assert.equal(parseToken({ ...token, key: "mine" }).token.poolId, f.B, "найденное проходит проверку списка");
});

test("Robinhood: без кривой — замечание, без пула к ETH — отказ", async () => {
  const plain = fakeChain({ curve: false });
  const r = await discoverRobinhood(plain.token, { manager: "0xm", client: plain.client });
  assert.equal(r.token.curve, undefined);
  assert.ok(r.notes.some((n) => /no launch curve of a known kind found/.test(n)));
  const none = fakeChain({ pools: false });
  await assert.rejects(discoverRobinhood(none.token, { manager: "0xm", client: none.client }), /neither a Uniswap v4 pool against ETH nor an active curve/);
});

test("на кривой: пула нет в настройках, посторонние пулы не берутся", async () => {
  for (const pools of [true, false]) {
    const f = fakeChain({ pools, held: 4n * 10n ** 26n });
    const { token, notes } = await discoverRobinhood(f.token, { manager: "0xm", launchHook: f.HOOK, client: f.client });
    assert.deepEqual([token.poolId, token.curve, token.curveRange, token.startBlock], [undefined, f.holder, undefined, 1_000_000]);
    assert.ok(notes[0].startsWith(ON_CURVE));
    const parsed = parseToken({ ...token, key: "early" }).token;
    assert.deepEqual([parsed.curve, parsed.poolId, parsed.curveRange], [f.holder, undefined, undefined]);
  }
});

test("после перехода берётся пул площадки, а не самый торгуемый", async () => {
  const f = fakeChain({ hooked: true });
  const { token } = await discoverRobinhood(f.token, { manager: "0xm", launchHook: f.HOOK, client: f.client });
  assert.deepEqual([token.poolId, token.curveRange], [f.B, [1_000_000, 1_000_900]], "кривая закрыта блоком создания пула");
});

test("Elysium: пул площадки к HYPE, кривая не ищется, сеть записана в настройки", async () => {
  const f = fakeChain({ hooked: true, born: "2026-11-29" });
  const { token, notes } = await discoverEvm(f.token, { chain: "elysium", manager: "0xm", launchHook: f.HOOK, client: f.client });
  assert.deepEqual(token, { chain: "elysium", symbol: "MINE", name: "My Token", address: f.token, decimals: 18, supply: 1e9, poolId: f.B, startBlock: 1_000_000 });
  assert.match(notes[0], /pools against HYPE: 2, picked the pool created by the venue at launch/);
  assert.ok(!notes.some((n) => /curve/.test(n)), "у площадки Elysium кривой нет");
  const parsed = parseToken({ ...token, key: "mine" }).token;
  assert.equal(parsed.chain, "elysium");
  assert.equal(parseToken({ ...token, chain: "robinhood", key: "mine" }).token.chain, undefined, "у Robinhood поле сети по-прежнему не пишется");
  await assert.rejects(discoverEvm(fakeChain({ born: "2026-10-01" }).token, { chain: "elysium", manager: "0xm", client: fakeChain({ born: "2026-10-01" }).client }), /before 19\.10\.2026: there is no rate for that time for HYPE/);
  await assert.rejects(discoverEvm(fakeChain({ pools: false, born: "2026-11-29" }).token, { chain: "elysium", manager: "0xm", client: fakeChain({ pools: false, born: "2026-11-29" }).client }), /no Uniswap v4 pool against HYPE/);
});

test("сеть EVM определяется по контракту; в двух сетях сразу — нужен выбор", async () => {
  const node = (has) => ({ call: async () => (has ? "0x6001" : "0x") });
  const addr = "0x" + "1".repeat(40);
  assert.equal(await evmChainOf(addr, { clients: { robinhood: node(false), elysium: node(true) } }), "elysium");
  assert.equal(await evmChainOf(addr, { clients: { robinhood: node(true), elysium: node(false) } }), "robinhood");
  await assert.rejects(evmChainOf(addr, { clients: { robinhood: node(true), elysium: node(true) } }), /on several networks.*choose a network/);
  await assert.rejects(evmChainOf(addr, { clients: { robinhood: node(false), elysium: node(false) } }), /no contract at this address on any EVM network/);
  assert.equal(await evmChainOf(addr, { want: "elysium" }), "elysium");
  await assert.rejects(evmChainOf(addr, { want: "base" }), /unknown network/);
});

test("переход с кривой: нужны и пустая кривая, и пул площадки; настройки дополняются один раз", async () => {
  const ask = (f) => findLaunchPool(f.client, { manager: "0xm", launchHook: f.HOOK, token: f.token, curve: f.holder, supply: 1e9, decimals: 18, from: 1_000_000, to: 2_000_000 });
  assert.equal(await ask(fakeChain({ hooked: true, held: 10n ** 24n })), null, "кривая ещё держит токены");
  assert.equal(await ask(fakeChain({ hooked: false })), null, "пулы без хука площадки посторонние");
  const f = fakeChain({ hooked: true });
  assert.deepEqual(await ask(f), { poolId: f.B, block: 1_000_900 });

  const file = join(mkdtempSync(join(tmpdir(), "baleen-move-")), "tokens-admin.json");
  addToken(file, {}, { key: "early", chain: "robinhood", symbol: "E", name: "Early", address: f.token, decimals: 18, supply: 1e9, startBlock: 1_000_000, curve: f.holder }, () => false, [ON_CURVE + ": сделок на ней 2"]);
  const t = { ...mergeTokens({}, readRegistry(file)).early, key: "early", manager: "0xm", launchHook: f.HOOK };
  await adoptLaunchPool(t, f.client, { head: 2_000_000, from: 1_000_000, file });
  const saved = readRegistry(file);
  assert.deepEqual([saved.added.early.poolId, saved.added.early.curveRange, t.poolId], [f.B, [1_000_000, 1_000_900], f.B]);
  assert.deepEqual(saved.notes.early, ["token moved from the curve to a pool at block 1000900"]);
  assert.throws(() => setPool(file, "early", f.A, 1_000_950), /only to a token on the curve/);
});

test("строки ERC-20: обычные и bytes32", () => {
  assert.equal(abiString(str("OffRouter")), "OffRouter");
  assert.equal(abiString("0x" + Buffer.from("MKR").toString("hex").padEnd(64, "0")), "MKR");
});

test("Solana: котировке нужен пул курса, появившийся раньше пулов токена", async () => {
  const MINT = "3RkzUvj17tpcFrWYatMCALtv6LWgALZqJiszDCwpen49", RING = "65iH8k736QNhuUHm1tt8X7yJXpJ517HPPq8BrVdwring";
  const day = 86_400_000, now = Date.now();
  const pool = (address, base, quote, liq, age) => ({ attributes: { address, reserve_in_usd: String(liq), pool_created_at: new Date(now - age * day).toISOString() }, relationships: { base_token: { data: { id: "solana_" + base } }, quote_token: { data: { id: "solana_" + quote } } } });
  const answers = {
    ["tokens/" + MINT]: { data: { attributes: { name: "p/acc", symbol: "pacc" } } },
    ["tokens/" + MINT + "/pools?page=1"]: { data: [pool("T1111111111111111111111111111111111", MINT, RING, 0, 5)] },
    ["tokens/" + RING]: { data: { attributes: { name: "Rings token", symbol: "RING" } } },
    ["tokens/" + RING + "/pools?page=1"]: { data: [pool("OLD11111111111111111111111111111111", RING, WSOL, 10, 20), pool("NEW11111111111111111111111111111111", RING, WSOL, 999, 1)] },
  };
  const rpc = async () => ({ value: { data: { parsed: { type: "mint", info: { decimals: 6, supply: "999999999999995" } } } } });
  const { token } = await discoverSolana(MINT, { gecko: async (p) => answers[p], rpc });
  assert.deepEqual([token.symbol, token.supply, token.quotes[RING].geckoPool], ["PACC", 1e9, "OLD11111111111111111111111111111111"]);
  assert.equal(ratePool([{ base: RING, quote: USDC, address: "x", liquidity: 1, created: 5 }], RING, 1).address, "x", "раньше нет — берётся самый старый");
  await assert.rejects(discoverSolana(MINT, { gecko: async () => null, rpc }), /knows no pools/);
});

test("добавление в фоне: скрытый токен, расчёт сам, ошибка остаётся до повтора или удаления", async () => {
  const file = join(mkdtempSync(join(tmpdir(), "baleen-add-")), "tokens-admin.json"), base = { main: { symbol: "MAIN", name: "Main", address: "0x" + "9".repeat(40), public: true } };
  const started = [];
  const ctx = { tokens: () => mergeTokens(base, readRegistry(file)), base: () => base, registryFile: file, store: { cursor: () => null }, jobs: { start: async (k) => { started.push(k); } } };
  let calls = 0, broken = true;
  const adder = makeAdder(async (address) => {
    calls++;
    if (broken) throw new Error("узел недоступен");
    return { token: { chain: "robinhood", symbol: "MAIN", name: "Second", address, decimals: 18, supply: 1, poolId: "0x" + "c".repeat(64), startBlock: 5 }, notes: ["пулов к ETH: 2"] };
  });
  const address = "0x" + "A".repeat(40);
  assert.throws(() => adder.start("0x" + "9".repeat(40), ctx), /already in the list/);
  assert.throws(() => adder.start("abc", ctx), /not recognized/);
  await adder.start(address, ctx);
  assert.deepEqual(adder.list().map((p) => p.error), ["узел недоступен"]);
  broken = false;
  const a = adder.start(address, ctx), b = adder.start(address.toLowerCase(), ctx);
  assert.equal(a, b, "один поиск на адрес");
  assert.equal(await a, "main2", "занятый ключ получает номер");
  assert.deepEqual([calls, started, adder.list()], [2, ["main2"], []]);
  assert.equal(ctx.tokens().main2.public, false);
  assert.deepEqual(readRegistry(file).notes.main2, ["пулов к ETH: 2"]);
});
