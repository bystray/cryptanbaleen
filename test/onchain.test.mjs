// Раздел Tokens: разбор ответа Alchemy, страницы и сбои, доступ только администратору, строки таблицы.
import { test } from "node:test";
import assert from "node:assert/strict";
import { createServer } from "node:http";
import { amountOf, parseTokens, fetchHoldings, makeMemoryHoldingBook, handleHoldings } from "../src/onchain.mjs";
import { makeMemoryVerdictBook } from "../src/token-check.mjs";
import { tokenRows, withoutServices, junkTokens, fmtAmount, fmtPct } from "../server/public/tokens-core.js";

const A = "0x" + "a".repeat(40), B = "0x" + "b".repeat(40), SOL = "3RkzUvj17tpcFrWYatMCALtv6LWgALZqJiszDCwpen49";
const T = "0x" + "D".repeat(40);
const row = (network, tokenAddress, tokenBalance, symbol = "X", decimals = 18) => ({ network, tokenAddress, tokenBalance, tokenMetadata: { symbol, name: symbol, decimals } });
const reply = (body, status = 200) => ({ ok: status === 200, status, headers: { get: () => null }, json: async () => body });
const noSleep = async () => {};

test("количество из минимальных единиц без потери цифр", () => {
  assert.equal(amountOf("0x0de0b6b3a7640000", 18), "1");
  assert.equal(amountOf("123456789012345678901234567", 18), "123456789.012345678901234567");
  assert.equal(amountOf("5", 6), "0.000005");
  assert.equal(amountOf("5", 0), "5");
  assert.equal(amountOf("5", null), null);
  assert.equal(amountOf("мусор", 18), null);
});

test("разбор ответа: без монеты сети и нулей, адреса EVM в нижнем регистре, счета Solana складываются", () => {
  const out = parseTokens([row("robinhood-mainnet", T, "0x0de0b6b3a7640000"), row("robinhood-mainnet", null, "0x1"), row("elysium-mainnet", T, "0x0"),
    row("solana-mainnet", "Mint", "1500000", "S", 6), row("solana-mainnet", "Mint", "500000", "S", 6), row("eth-mainnet", T, "0x1")]);
  assert.deepEqual(out.map((t) => [t.chain, t.token, t.amount]), [["robinhood", T.toLowerCase(), "1"], ["solana", "Mint", "2"]]);
});

test("запрос кошелька: все страницы, сети по виду адреса, повтор после отказа, ошибка вместо неполного списка", async () => {
  const sent = [];
  const pages = [reply({}, 429), reply({ data: { tokens: [row("robinhood-mainnet", T, "0x1")], pageKey: "p2" } }), reply({ data: { tokens: [row("elysium-mainnet", T, "0x1")] } })];
  const r = await fetchHoldings(A, { key: "k", sleep: noSleep, fetcher: async (url, o) => { sent.push(JSON.parse(o.body)); return pages.shift(); } });
  assert.equal(r.tokens.length, 2);
  assert.equal(r.truncated, false);
  assert.deepEqual(sent[0].addresses, [{ address: A, networks: ["robinhood-mainnet", "elysium-mainnet"] }]);
  assert.equal(sent[2].pageKey, "p2");
  assert.equal(sent[0].withPrices, false);

  await fetchHoldings(SOL, { key: "k", fetcher: async (url, o) => { assert.deepEqual(JSON.parse(o.body).addresses[0].networks, ["solana-mainnet"]); return reply({ data: { tokens: [] } }); } });
  await assert.rejects(fetchHoldings(A, { key: "k", sleep: noSleep, fetcher: async () => reply({}, 401) }), /Alchemy answered 401/);
  await assert.rejects(fetchHoldings(A, { key: "k", sleep: noSleep, fetcher: async () => reply({ data: { tokens: [{ network: "elysium-mainnet", error: "down" }] } }) }), /elysium: down/);
  const cut = await fetchHoldings(A, { key: "k", fetcher: async () => reply({ data: { tokens: [], pageKey: "again" } }) });
  assert.equal(cut.truncated, true);
});

test("/api/admin/holdings: только администратору и только помеченные; при сбое остаются прежние данные, ключ не виден", async () => {
  const holdings = makeMemoryHoldingBook();
  let user = null, answer = () => reply({ data: { tokens: [row("robinhood-mainnet", T, "0x0de0b6b3a7640000", "AAA")] } }), key = "SECRETKEY";
  const json = (res, code, body) => { res.writeHead(code, { "content-type": "application/json" }); res.end(JSON.stringify(body)); };
  const srv = createServer(async (req, res) => {
    const ctx = { session: () => user, isAdmin: () => user === "admin", labels: { all: async () => [{ wallet: A }, { wallet: SOL, category: "service" }] }, holdings, verdicts: makeMemoryVerdictBook(), key, sleep: noSleep, fetcher: async () => answer(),
      tokens: () => ({ aaa: { symbol: "AAA", address: T, supply: 100 } }) };
    if (!(await handleHoldings(req, res, new URL(req.url, "http://x"), ctx, json))) json(res, 404, {});
  });
  await new Promise((r) => srv.listen(0, "127.0.0.1", r));
  const url = `http://127.0.0.1:${srv.address().port}/api/admin/holdings`;
  const call = async (body, headers = { "content-type": "application/json" }) => {
    const r = await fetch(url, body ? { method: "POST", headers, body: JSON.stringify(body) } : undefined);
    return { code: r.status, body: await r.json() };
  };
  try {
    assert.equal((await call()).code, 401);
    user = "someone";
    assert.equal((await call()).code, 403);
    assert.equal((await call({ wallet: A })).code, 403);
    user = "admin";
    assert.deepEqual((await call()).body, { configured: true, wallets: {}, sites: { ["robinhood|" + T.toLowerCase()]: { key: "aaa", symbol: "AAA", supply: 100 } }, verdicts: {} });
    assert.equal((await call({ wallet: B })).code, 404, "кошелёк без метки не запрашивается");
    assert.equal((await call({ wallet: SOL })).code, 404, "биржи и службы не запрашиваются");
    assert.equal((await call({ wallet: A }, { "content-type": "text/plain" })).code, 403);
    const ok = (await call({ wallet: A })).body.snapshot;
    assert.deepEqual([ok.tokens[0].amount, ok.error], ["1", null]);
    answer = () => reply({ error: { message: "bad SECRETKEY" } });
    const bad = (await call({ wallet: A })).body.snapshot;
    assert.equal(bad.tokens.length, 1, "прежний список на месте");
    assert.equal(bad.at, ok.at);
    assert.ok(bad.error && !bad.error.includes("SECRETKEY"));
    key = "";
    assert.equal((await call({ wallet: A })).code, 503);
    assert.equal((await call()).body.configured, false);
  } finally { srv.close(); }
});

test("строки таблицы: люди, а не кошельки; фильтр «двое и больше»; доля только у токенов сайта", () => {
  const people = [{ key: "one", labels: [{ wallet: A, name: "Один", category: "team" }, { wallet: B, name: "Один", category: "team" }] }, { key: "two", labels: [{ wallet: SOL, name: "Два", category: "friend" }] }];
  const tok = (token, amount, chain = "robinhood", symbol = token) => ({ chain, token, symbol, name: symbol, amount });
  const wallets = { [A]: { tokens: [tok("t1", "10"), tok("t2", "1")] }, [B]: { tokens: [tok("t1", "5")] }, [SOL]: { tokens: [tok("t1", "1")] } };
  const rows = tokenRows(people, wallets, { "robinhood|t1": { key: "one-token", supply: 1000 } });
  assert.deepEqual(rows.map((r) => [r.token, r.people, r.amount, r.pct, r.site]), [["t1", 2, 16, 1.6, "one-token"], ["t2", 1, 1, null, null]]);
  assert.deepEqual(rows[0].holders.map((h) => h.wallet), [A, B, SOL]);
  assert.deepEqual(tokenRows(people, wallets, {}, { two: true }).map((r) => r.token), ["t1"]);
  assert.deepEqual(tokenRows(people, wallets, {}, { q: "T2" }).map((r) => r.token), ["t2"]);
  assert.deepEqual(tokenRows(people, wallets, {}, { chain: "solana" }), []);
  assert.deepEqual([fmtAmount(1234567), fmtAmount(41200), fmtAmount(1264), fmtAmount(null), fmtPct(0.0004), fmtPct(null)], ["1.23M", "41.2K", "1,264", "?", "<0.001%", "—"]);
});

test("кошельки бирж и служб не считаются, в том числе по метке другого автора", () => {
  const people = [{ key: "one", labels: [{ wallet: A, category: "team" }, { wallet: B, category: "team" }] }, { key: "locker", labels: [{ wallet: B, category: "service" }] }];
  assert.deepEqual(withoutServices(people).map((p) => [p.key, p.labels.map((l) => l.wallet)]), [["one", [A]]]);
});

test("раздачи: одинаковое количество у разных людей, круглые числа, ссылка в названии; токены сайта не скрываются", () => {
  const people = [{ key: "one", labels: [{ wallet: A }, { wallet: B }] }, { key: "two", labels: [{ wallet: SOL }] }];
  const tok = (token, amount, symbol = token) => ({ chain: "robinhood", token, symbol, name: symbol, amount });
  const wallets = {
    [A]: { tokens: [tok("same", "12.5"), tok("own", "7.25"), tok("round", "1000"), tok("link", "3.1", "Visit x.com"), tok("site", "1000"), tok("bought", "1234.5678"), tok("small", "50"), tok("none", null)] },
    [B]: { tokens: [tok("own", "7.25")] },
    [SOL]: { tokens: [tok("same", "12.5"), tok("site", "1000"), tok("bought", "999.1"), tok("none", null)] },
  };
  assert.deepEqual([...junkTokens(people, wallets, { "robinhood|site": { key: "s" } })].sort(), ["robinhood|link", "robinhood|round", "robinhood|same"]);
});
