// Раздел Tokens: разбор ответа Alchemy, страницы и сбои, доступ только администратору, строки таблицы.
import { makeMemoryLabelBook } from "../src/wallet-labels.mjs";
import { makeMemoryVerdictBook } from "../src/token-check.mjs";
import { test } from "node:test";
import assert from "node:assert/strict";
import { amountOf, parseTokens, fetchHoldings, handleHoldings, makeMemoryHoldingBook } from "../src/onchain.mjs";
import { offsiteRows, tokenRows, withoutServices, junkTokens, viewRows, isAirdrop, fmtAmount, fmtUsd, fmtPct } from "../server/public/tokens-core.js";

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

test("разбор ответа: монета сети как native, без нулей, адреса EVM в нижнем регистре, счета Solana складываются", () => {
  const out = parseTokens([row("robinhood-mainnet", T, "0x0de0b6b3a7640000"), row("robinhood-mainnet", null, "0x1"), row("elysium-mainnet", T, "0x0"),
    row("solana-mainnet", "Mint", "1500000", "S", 6), row("solana-mainnet", "Mint", "500000", "S", 6), row("eth-mainnet", T, "0x1")]);
  assert.deepEqual(out.map((t) => [t.chain, t.token, t.amount]), [["robinhood", T.toLowerCase(), "1"], ["robinhood", "native", "0.000000000000000001"], ["solana", "Mint", "2"]]);
  const coins = parseTokens([row("solana-mainnet", null, "1500000000"), row("solana-mainnet", null, "1500000000")]);
  assert.deepEqual(coins.map((t) => [t.symbol, t.amount]), [["SOL", "1.5"]], "повтор монеты не складывается");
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

test("стоимость: меньше цента не расписывается", () => {
  assert.deepEqual([0.000000413, 0.0099, 0.01, 0.7, 8.12, 1235].map(fmtUsd), ["<$0.01", "<$0.01", "$0.01", "$0.70", "$8.12", "$1,235"]);
});

test("ряд Not on site: только чужие для сайта позиции смотримого от $20; по капитализации от меньшей, неизвестная в конце", () => {
  const C = "0x" + "c".repeat(40);
  const label = (wallet, name) => ({ wallet, name, category: "watch", profile: "" });
  const tok = (token, amount, symbol = token) => ({ chain: "robinhood", token, symbol, name: symbol, amount, first: 5 });
  const wallets = {
    [A]: { tokens: [tok("solo", "1000.5"), tok("both", "500.5"), tok("dust", "1.5"), tok("site", "900.5"), tok("cash", "900.5", "USDC"), tok("bad", "700.5")] },
    [B]: { tokens: [tok("both", "100.5"), tok("other", "800.5")] },
    [C]: { tokens: [tok("both", "0.5")] },
  };
  const good = { good: true, price: 1, liquidity: 50_000 };
  const verdicts = Object.fromEntries(["solo", "both", "dust", "site", "cash", "other"].map((t) => ["robinhood|" + t, good]));
  verdicts["robinhood|both"] = { ...good, cap: 90_000 };
  verdicts["robinhood|solo"] = { ...good, cap: 7000 };
  verdicts["robinhood|bad"] = { good: false, price: 1, liquidity: 50_000 };
  const rows = offsiteRows([label(A, "me"), label(B, "pal"), label(C, "tiny")], wallets, { "robinhood|site": { key: "s" } }, verdicts, [A]);
  assert.deepEqual(rows.map((r) => [r.token, r.cap, r.value, r.people.map((p) => [p.name, p.viewed])]), [["solo", 7000, 1000.5, [["me", true]]], ["both", 90_000, 500.5, [["me", true], ["pal", false]]]]);
  delete verdicts["robinhood|solo"].cap;
  assert.deepEqual(offsiteRows([label(A, "me")], wallets, { "robinhood|site": { key: "s" } }, verdicts, [A]).map((r) => r.token), ["both", "solo"]);
});

test("GET ?offsite=: только администратору, из сохранённых остатков, по меткам вошедшего", async () => {
  const labels = makeMemoryLabelBook(), holdings = makeMemoryHoldingBook(), verdicts = makeMemoryVerdictBook();
  await labels.save("admin", { wallet: A, token: null, name: "rj", category: "watch", note: "", link: "", profile: "", public: false }, { max: 5 });
  await holdings.save(A, { tokens: [{ chain: "robinhood", token: "0x" + "d".repeat(40), symbol: "NEW", name: "New", amount: "100.5" }], truncated: false });
  await verdicts.save([{ chain: "robinhood", token: "0x" + "d".repeat(40), good: true, liquidity: 9000, price: 1, image: "" }]);
  const ask = async (admin) => {
    let out;
    await handleHoldings({ method: "GET" }, {}, new URL("http://x/api/admin/holdings?offsite=" + A), { session: () => "admin", isAdmin: () => admin, labels, holdings, verdicts, tokens: () => ({}) }, (res, code, body) => { out = { code, body }; });
    return out;
  };
  assert.equal((await ask(false)).code, 403);
  const { code, body } = await ask(true);
  assert.deepEqual([code, body.loaded, body.wallets, body.tokens.map((t) => [t.symbol, t.value, t.people[0].name])], [200, 1, 1, [["NEW", 100.5, "rj"]]]);
  /* токен, заведённый срезом, на сайте есть: в «вне сайта» не попадает */
  const slice = { s: { address: "0x" + "d".repeat(40), chain: "robinhood", symbol: "NEW", launchDays: 8 } };
  let got;
  await handleHoldings({ method: "GET" }, {}, new URL("http://x/api/admin/holdings?offsite=" + A), { session: () => "admin", isAdmin: () => true, labels, holdings, verdicts, tokens: () => slice }, (res, c, b) => { got = b; });
  assert.deepEqual(got.tokens, []);
});

test("стейблкоины по адресу: не раздача и видны в белом списке при любом пороге капитализации; подделка с тем же тикером — нет", () => {
  const usdc = "EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v", usdg = "0x5fc5360d0400a0fd4f2af552add042d716f1d168";
  const tok = (chain, token, symbol) => ({ chain, token, symbol, name: symbol, amount: "100", drop: true });
  const wallets = { a: { tokens: [tok("solana", usdc, "USDC"), tok("robinhood", usdg, "USDG"), tok("solana", "fake", "USDC")] } };
  wallets.b = wallets.a;
  const people = [{ key: "a", labels: [{ wallet: "a", name: "A" }] }, { key: "b", labels: [{ wallet: "b", name: "B" }] }];
  const junk = junkTokens(people, wallets);
  assert.deepEqual([...junk], ["solana|fake"]);
  const verdicts = { ["solana|" + usdc]: { good: true, price: 1, liquidity: 2e6, cap: 7e10 } };
  const rows = viewRows(tokenRows(people, wallets), { view: "good", verdicts, junk, hide: true, max: 1e6, min: 20 });
  assert.deepEqual(rows.map((r) => r.token).sort(), [usdg, usdc].sort()); // у USDG ещё нет цены: порог стоимости его не прячет
  assert.ok(rows.every((r) => !isAirdrop(r, verdicts)));
});
