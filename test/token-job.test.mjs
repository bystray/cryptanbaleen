// Раздел Tokens: даты первого получения, обновление по расписанию, доступ к API и строки с новинками.
import { test } from "node:test";
import assert from "node:assert/strict";
import { createServer } from "node:http";
import { markedWallets, makeMemoryHoldingBook, handleHoldings } from "../src/onchain.mjs";
import { withFirstDates, solanaFirst } from "../src/first-seen.mjs";
import { makeMemoryVerdictBook } from "../src/token-check.mjs";
import { evmDrops, solanaDrop } from "../src/airdrop.mjs";
import { makeTokenJob, makeMemoryScheduleBook, nextAfter, EVERY } from "../src/token-job.mjs";
import { tokenRows, withMe, totalValue, junkTokens, candidates, viewRows, rowValue, freshness, groupPeople, DAY_MS } from "../server/public/tokens-core.js";

const A = "0x" + "a".repeat(40), B = "0x" + "b".repeat(40), T = "0x" + "d".repeat(40), U = "0x" + "e".repeat(40);
const reply = (body, status = 200) => ({ ok: status === 200, status, headers: { get: () => null }, json: async () => body });
const held = (token, balance = "0x0de0b6b3a7640000") => ({ network: "robinhood-mainnet", tokenAddress: token, tokenBalance: balance, tokenMetadata: { symbol: "S", name: "S", decimals: 18 } });
const noSleep = async () => {};

test("дата — первое получение по блокчейну: прежняя сохраняется, история читается только ради новых, отказ не портит снимок", async () => {
  const tok = (token, more) => ({ chain: "robinhood", token, amount: "1", ...more });
  const move = (token, at) => ({ rawContract: { address: token }, metadata: { blockTimestamp: new Date(at).toISOString() } });
  const pages = [{ transfers: [move(T.toUpperCase().replace("0X", "0x"), 1000)], pageKey: "2" }, { transfers: [move(T, 9000), move(U, 5000)] }];
  const sent = [];
  const fetcher = async (url, o) => { sent.push(JSON.parse(o.body).params[0]); return reply({ result: pages.shift() }); };
  const out = await withFirstDates(A, [tok(T), tok(U)], undefined, { key: "k", fetcher, sleep: noSleep });
  assert.deepEqual(out.map((t) => t.first), [1000, 5000]);
  assert.deepEqual([sent[0].order, sent[0].toAddress, sent[1].pageKey], ["asc", A, "2"]);
  assert.deepEqual(await withFirstDates(A, [tok(T)], { tokens: out }, { key: "k", fetcher: async () => { throw new Error("не должен звать"); } }), [tok(T, { first: 1000 })]);
  const failed = await withFirstDates(A, [tok(T), tok("0x1")], { tokens: out }, { key: "k", fetcher: async () => reply({}, 401), sleep: noSleep });
  assert.deepEqual(failed, [tok(T, { first: 1000 }), tok("0x1")]);
});

test("Solana: самая старая операция на токен-счёте", async () => {
  const fetcher = async (url, o) => (JSON.parse(o.body).method === "getTokenAccountsByOwner" ? reply({ result: { value: [{ pubkey: "acc" }] } }) : reply({ result: [{ blockTime: 90, signature: "b" }, { blockTime: 30, signature: "a" }] }));
  assert.equal(await solanaFirst("So1", "Mint", { key: "k", fetcher, sleep: noSleep }), 30_000);
});

test("люди и кошельки: биржи и службы не обновляются; метка без ссылки — тот же человек по имени", () => {
  const labels = [{ wallet: A, name: "Ann", profile: "https://x.com/ann/" }, { wallet: B, name: "ann", profile: "" }, { wallet: T, name: "L", category: "service" }];
  assert.deepEqual(markedWallets(labels), [A, B]);
  assert.equal(groupPeople(labels).length, 2);
});

test("следующий запуск: шагами от прежнего срока, без гонки за пропущенными", () => {
  const h = 3600_000;
  assert.equal(nextAfter(100 * h, 24, 100 * h), 124 * h);
  assert.equal(nextAfter(100 * h, 6, 119 * h), 124 * h);
});

test("обновление: остатки, затем рынок у новых; по расписанию только в срок", async () => {
  const holdings = makeMemoryHoldingBook(), verdicts = makeMemoryVerdictBook(), schedule = makeMemoryScheduleBook();
  let now = 1000 * 3600_000, tokens = [held(T)], down = false, price = 2;
  const fetcher = async (url) => {
    if (!url.includes("alchemy")) return reply([{ baseToken: { address: T }, liquidity: { usd: 5000 }, priceUsd: String(price) }]);
    if (down) return reply({}, 401);
    if (url.includes("/v2/")) return reply({ result: { transfers: tokens.map((t, i) => ({ rawContract: { address: t.tokenAddress }, metadata: { blockTimestamp: new Date((i + 1) * 1000).toISOString() } })) } });
    return reply({ data: { tokens } });
  };
  const job = makeTokenJob({ labels: { all: async () => [{ wallet: A, name: "Ann", profile: "" }] }, holdings, verdicts, schedule, tokens: () => ({}), key: "k", own: async () => [{ wallet: B }, { wallet: A }], fetcher, sleep: noSleep, now: () => now, log: () => {} });
  assert.equal(await job.tick(), false, "расписание выключено");
  await schedule.set({ every: 24, nextRun: now + 1 });
  assert.equal(await job.tick(), false, "рано");
  now += 2;
  assert.equal(await job.tick(), true);
  assert.equal(job.run(), false, "пока идёт, второй не запускается");
  await job.wait();
  let s = await schedule.get();
  assert.equal(s.nextRun, 1000 * 3600_000 + 1 + 24 * 3600_000);
  assert.deepEqual([s.last.wallets, s.last.failed, s.last.checked, s.last.error], [2, 0, 1, null], "свой кошелёк обновляется вместе с помеченными, без повторов");
  assert.equal((await verdicts.list())["robinhood|" + T].good, true);

  tokens = [held(T), held(U)];
  job.run(); await job.wait();
  const after = (await holdings.list([A]))[A].tokens;
  assert.deepEqual(after.map((t) => t.first), [1000, 2000]);
  assert.equal((await verdicts.list())["robinhood|" + U].good, false, "у нового нет пула");

  assert.equal((await verdicts.list())["robinhood|" + T].price, 2);
  price = 3;
  job.run(); await job.wait();
  assert.equal((await verdicts.list())["robinhood|" + T].price, 3, "цена белого списка обновляется при каждом запуске");

  job.run([B, "0x" + "f".repeat(40)]); await job.wait();
  s = await schedule.get();
  assert.deepEqual([s.last.wallets, s.last.of], [1, 2], "только названный из своих и помеченных, посторонний не запрашивается");

  down = true;
  job.run(); await job.wait();
  s = await schedule.get();
  assert.deepEqual([s.last.wallets, s.last.failed], [0, 2]);
  assert.equal((await holdings.list([A]))[A].tokens.length, 2, "прежний список на месте");
});

test("/api/admin/holdings: только администратору; запуск, расписание, отметка", async () => {
  const schedule = makeMemoryScheduleBook(), verdicts = makeMemoryVerdictBook();
  let user = null, key = "k", runs = 0, asked;
  const json = (res, code, body) => { res.writeHead(code, { "content-type": "application/json" }); res.end(JSON.stringify(body)); };
  const srv = createServer(async (req, res) => {
    const ctx = { session: () => user, isAdmin: () => user === "admin", labels: { all: async () => [] }, holdings: makeMemoryHoldingBook(), verdicts, schedule,
      job: { run: (only) => { runs++; asked = only; }, state: () => ({ running: runs > 0 }) }, every: EVERY, tokens: () => ({}), key, own: async (who) => (who === "admin" ? [{ wallet: B, label: "" }] : []) };
    if (!(await handleHoldings(req, res, new URL(req.url, "http://x"), ctx, json))) json(res, 404, {});
  });
  await new Promise((r) => srv.listen(0, "127.0.0.1", r));
  const url = `http://127.0.0.1:${srv.address().port}/api/admin/holdings`;
  const call = async (body, query = "", type = "application/json") => {
    const r = await fetch(url + query, body ? { method: "POST", headers: { "content-type": type }, body: JSON.stringify(body) } : undefined);
    return { code: r.status, body: await r.json() };
  };
  try {
    assert.equal((await call()).code, 401);
    user = "someone";
    assert.equal((await call({ run: true })).code, 403);
    assert.equal(runs, 0);
    user = "admin";
    assert.deepEqual((await call()).body.mine, [B]);
    assert.equal((await call({ run: true }, "", "text/plain")).code, 403);
    assert.equal((await call({ run: true })).body.job.running, true);
    assert.equal(runs, 1);
    assert.equal(asked, undefined);
    assert.equal((await call({ run: true, wallets: [] })).code, 400);
    assert.equal((await call({ run: true, wallets: [A] })).code, 200);
    assert.deepEqual(asked, [A]);
    assert.deepEqual(Object.keys((await call(null, "?status=1")).body), ["job", "schedule"]);
    assert.equal((await call({ schedule: { every: 5, nextRun: Date.now() + 1000 } })).code, 400);
    assert.equal((await call({ schedule: { every: 24, nextRun: 1 } })).code, 400);
    assert.equal((await call({ schedule: { every: 6, nextRun: Date.now() + 1000 } })).body.schedule.every, 6);
    assert.equal((await call({ schedule: { every: 0 } })).body.schedule.nextRun, null);
    assert.equal((await call({ mark: { chain: "robinhood", token: "x" } })).code, 400);
    assert.equal((await call({ mark: { chain: "robinhood", token: T, good: true } })).body.verdicts["robinhood|" + T].manual, true);
    assert.equal((await call({ wallet: A })).code, 400);
    key = "";
    assert.equal((await call({ run: true })).code, 503);
  } finally { srv.close(); }
});

test("монета сети: в белом списке всегда, не проверяется и не мусор; итог без токенов без цены", () => {
  const coin = { chain: "solana", token: "native", symbol: "SOL", name: "Solana", amount: "100" };
  const people = [{ key: "ann", labels: [{ wallet: "w", name: "Ann" }] }], wallets = { w: { tokens: [coin, { ...coin, token: "Mint" }] } };
  const rows = tokenRows(people, wallets), junk = junkTokens(people, wallets);
  assert.deepEqual(candidates(rows, {}, junk).map((t) => t.token), []);
  assert.deepEqual([...junk], ["solana|Mint"]);
  const verdicts = { "solana|native": { good: true, price: 58, liquidity: 0 } };
  assert.deepEqual(viewRows(rows, { view: "good", verdicts, junk }).map((r) => r.token), ["native"]);
  assert.deepEqual(totalValue(rows, verdicts), { sum: 5800, unpriced: 1 });
});

test("аирдроп на EVM: без обмена, многим, от обычного кошелька, подписали не свои", async () => {
  const S = "0x" + "5".repeat(40), P = "0x" + "6".repeat(40), tokens = ["gift", "bought", "curve", "moved", "single", "missing"].map((n, i) => "0x" + String(i + 1).repeat(40));
  const [gift, bought, curve, moved, single] = tokens;
  const sends = (token, n, more = []) => ({ from: S, logs: [...more, ...Array.from({ length: n }, (_, i) => ({ address: token, topics: ["0xddf252ad" + "0".repeat(56), S, "0x" + i] }))] });
  const move = (token, hash, from) => ({ rawContract: { address: token }, hash, from, metadata: { blockTimestamp: new Date(1000).toISOString() } });
  const txs = { gift: sends(gift, 4), bought: sends(bought, 4, [{ address: P, topics: ["0x40e9cecb" + "0".repeat(56)] }]), curve: sends(curve, 4), moved: { ...sends(moved, 4), from: B }, single: sends(single, 1) };
  const fetcher = async (url, o) => {
    const { method, params } = JSON.parse(o.body);
    if (method === "alchemy_getAssetTransfers") return reply({ result: { transfers: [move(gift, "gift", S), move(bought, "bought", S), move(curve, "curve", P), move(moved, "moved", S), move(single, "single", S)] } });
    if (method === "eth_getCode") return reply({ result: params[0] === P ? "0x60" : "0x" });
    return reply({ result: txs[params[0]] });
  };
  const out = await evmDrops(A, "robinhood", tokens, [A, B], { key: "k", fetcher, sleep: noSleep });
  assert.deepEqual(tokens.map((t) => out.get(t)), [true, false, false, false, false, false]);
});

test("аирдроп на Solana: не подписывали, другие токены не двигались, получателей много", async () => {
  const bal = (accountIndex, mint, amount) => ({ accountIndex, mint, uiTokenAmount: { uiAmountString: String(amount) } });
  const ask = (signer, post) => solanaDrop("me", "M", ["me"], { key: "k", sleep: noSleep, fetcher: async (url, o) => {
    const { method } = JSON.parse(o.body);
    if (method === "getTokenAccountsByOwner") return reply({ result: { value: [{ pubkey: "acc" }] } });
    if (method === "getSignaturesForAddress") return reply({ result: [{ blockTime: 30, signature: "s" }] });
    return reply({ result: { transaction: { message: { accountKeys: [{ pubkey: signer, signer: true }] } }, meta: { preTokenBalances: [], postTokenBalances: post } } });
  } });
  const many = [1, 2, 3, 4].map((i) => bal(i, "M", 5));
  assert.equal(await ask("other", many), true);
  assert.equal(await ask("me", many), false);
  assert.equal(await ask("other", many.slice(0, 1)), false, "один получатель может быть покупкой");
  assert.equal(await ask("other", [...many, bal(9, "USDC", 1)]), false, "обмен");
});

test("аирдропы на EVM проверяются порциями: ход виден по пути", async () => {
  const tokens = Array.from({ length: 12 }, (_, i) => "0xab" + String(i).padStart(38, "0")), steps = [];
  const fetcher = async (_, init) => ({ ok: true, status: 200, json: async () => (JSON.parse(init.body).method === "alchemy_getAssetTransfers" ? { result: { transfers: [] } } : {}) });
  const out = await evmDrops(A, "robinhood", tokens, [A], { key: "k", fetcher, step: (part, seen) => steps.push([part.size, seen]) });
  assert.equal(out.size, 12);
  assert.deepEqual(steps, [[5, 5], [5, 5], [2, 2]]);
});

test("аирдроп не в белом списке и не в итоге, пока не добавлен руками", () => {
  const tok = (token, drop) => ({ chain: "robinhood", token, symbol: token, amount: "1", ...(drop ? { drop: true } : {}) });
  const people = [{ key: "me", labels: [{ wallet: A, name: "Me" }] }];
  const rows = tokenRows(people, { [A]: { tokens: [tok("gift", true), tok("bought")] } });
  const verdicts = { "robinhood|gift": { good: true }, "robinhood|bought": { good: true } };
  const names = (more) => viewRows(rows, { view: "good", verdicts, junk: new Set(), ...more }).map((r) => r.token).sort();
  assert.deepEqual(names(), ["bought"]);
  assert.deepEqual(names({ view: "all", hide: true }), ["bought"]);
  assert.deepEqual(names({ view: "all", hide: false }), ["bought", "gift"]);
  assert.deepEqual(names({ verdicts: { ...verdicts, "robinhood|gift": { good: true, manual: true } } }), ["bought", "gift"]);
});

test("Me: свой помеченный кошелёк не считается вторым человеком", () => {
  const people = [{ key: "ann", labels: [{ wallet: A, name: "Ann" }] }, { key: "bob", labels: [{ wallet: B, name: "Bob" }] }];
  assert.deepEqual(withMe(people, [A]).map((p) => p.key), ["bob", "me"]);
  assert.equal(withMe(people, []), people);
});

test("новинки: New — не было ни у кого, +N — взяли ещё; белый список показывает и свежие без пула у троих", () => {
  const now = 100 * DAY_MS, fresh = now - 3600_000, old = now - 40 * DAY_MS;
  const person = (key, wallet) => ({ key, labels: [{ wallet, name: key }] });
  const people = [person("one", "w1"), person("two", "w2"), person("three", "w3")];
  const tok = (token, since) => ({ chain: "robinhood", token, symbol: token, name: token, amount: "1.5", ...(since ? { first: since } : {}) });
  const wallets = {
    w1: { tokens: [tok("early", fresh), tok("joined"), tok("listed"), tok("ancient", old)] },
    w2: { tokens: [tok("early", fresh), tok("joined", fresh), tok("listed")] },
    w3: { tokens: [tok("early", now - 2 * DAY_MS), tok("lonely", fresh)] },
  };
  const rows = tokenRows(people, wallets);
  const by = (name) => rows.find((r) => r.token === name);
  assert.deepEqual(freshness(by("early"), now - DAY_MS), { added: 2, at: fresh });
  assert.deepEqual([freshness(by("joined"), now - DAY_MS).added, by("joined").people], [1, 2]);
  assert.deepEqual(freshness(by("listed"), 0), { added: 0, at: null });

  const verdicts = { "robinhood|listed": { good: true }, "robinhood|early": { good: false } };
  const names = (more) => viewRows(rows, { view: "good", verdicts, junk: new Set(), now, ...more }).map((r) => r.token).sort();
  assert.deepEqual(names(), ["early", "listed"]);
  assert.deepEqual(names({ from: now - 7 * DAY_MS }), ["early"]);
  assert.deepEqual(names({ junk: new Set(["robinhood|early"]) }), ["listed"]);
  assert.deepEqual(names({ verdicts: { ...verdicts, "robinhood|early": { good: false, manual: true } } }), ["listed"], "убранное вручную не возвращается");
  assert.deepEqual(names({ view: "all", from: now - 7 * DAY_MS }), ["early", "joined", "lonely"]);

  const priced = { ...verdicts, "robinhood|listed": { good: true, price: 2 } };
  assert.deepEqual(names({ verdicts: priced, min: 10 }), [], "при пороге скрыты и дешёвые, и без цены");
  assert.deepEqual(names({ verdicts: priced, min: 1 }), ["listed"]);
  assert.deepEqual(names({ verdicts: { ...priced, "robinhood|early": { good: true, manual: true } }, min: 10 }), ["early"], "добавленный руками без цены остаётся");

  const capped = { ...priced, "robinhood|listed": { good: true, price: 2, cap: 90_000 }, "robinhood|early": { good: true, cap: 5_000_000 } };
  assert.deepEqual(names({ verdicts: capped, max: 100_000 }), ["listed"], "крупнее порога и без капитализации скрыты");
  assert.deepEqual(names({ verdicts: capped, max: 10_000_000 }), ["early", "listed"]);

  // из малого пула не вынуть больше, чем в нём лежит; добавленному руками верим
  const dust = { chain: "robinhood", token: "dust", amount: 1000, site: null };
  const v = (more) => ({ "robinhood|dust": { price: 5, liquidity: 40, ...more } });
  assert.equal(rowValue(dust, v()), 40);
  assert.equal(rowValue(dust, v({ liquidity: 0 })), null);
  assert.equal(rowValue(dust, v({ liquidity: 2000 })), 5000);
  assert.equal(rowValue(dust, v({ good: true, manual: true })), 5000);
});
