// Белый список раздела Tokens: проверка рынка, что проверять дальше.
import { test } from "node:test";
import assert from "node:assert/strict";
import { checkMarket } from "../src/token-check.mjs";
import { candidates, lastCheck, RECHECK_MS } from "../server/public/tokens-core.js";

const addr = (n) => "0x" + String(n).padStart(40, "0");
const pair = (token, usd, side = "baseToken") => ({ [side]: { address: token }, liquidity: { usd } });
const reply = (body, status = 200) => ({ ok: status === 200, status, json: async () => body });
const noSleep = async () => {};

test("рынок: порог ликвидности, обе стороны пула, без ответа токен остаётся непроверенным", async () => {
  const urls = [];
  const out = await checkMarket([{ chain: "robinhood", token: addr(1) }, { chain: "robinhood", token: addr(2) }, { chain: "robinhood", token: addr(3) }, { chain: "solana", token: "Mint" }], {
    sleep: noSleep,
    fetcher: async (url) => { urls.push(url); return url.includes("/solana/") ? reply({}, 500) : reply([pair(addr(1), 50), pair(addr(1), 5000), pair(addr(2), 999), pair(addr(3).toUpperCase().replace("0X", "0x"), 2000, "quoteToken")]); },
  });
  assert.deepEqual(out.map((t) => [t.token, t.good, t.liquidity]), [[addr(1), true, 5000], [addr(2), false, 999], [addr(3), true, 2000]]);
  assert.equal(urls.filter((u) => u.includes("/solana/")).length, 4, "повторы, затем отказ");
});

test("рынок: не поместившихся в 30 пар спрашивают ещё раз", async () => {
  const list = [{ chain: "robinhood", token: addr(1) }, { chain: "robinhood", token: addr(2) }], urls = [];
  const answers = [reply(Array.from({ length: 30 }, () => pair(addr(1), 2000))), reply([pair(addr(2), 3000)])];
  const out = await checkMarket(list, { sleep: noSleep, fetcher: async (url) => { urls.push(url); return answers.shift(); } });
  assert.deepEqual(out.map((t) => [t.token, t.good]), [[addr(1), true], [addr(2), true]]);
  assert.ok(urls[1].endsWith("/" + addr(2)));
});

test("что проверять", () => {
  const row = (token, people = 1, site = null) => ({ chain: "robinhood", token, people, site });
  const rows = [row("good"), row("fresh", 3), row("lonely"), row("old"), row("recent"), row("removed"), row("junk", 5), row("site", 1, "s")];
  const now = 100 * RECHECK_MS, v = (good, at, manual = false) => ({ good, at, manual }), id = (t) => "robinhood|" + t;
  const verdicts = { [id("good")]: v(true, now - 2 * RECHECK_MS), [id("old")]: v(false, now - RECHECK_MS), [id("recent")]: v(false, now - 1000), [id("removed")]: v(false, 1, true) };
  const junk = new Set([id("junk")]);
  assert.deepEqual(candidates(rows, verdicts, junk, now).map((t) => t.token), ["fresh", "lonely", "old"]);
  assert.equal(lastCheck(verdicts), now - 1000);
  assert.equal(lastCheck({}), 0);
});

test("рынок: капитализация из самого большого пула, где токен базовый; marketCap важнее fdv", async () => {
  const pool = (usd, more) => ({ baseToken: { address: addr(1) }, quoteToken: { address: addr(9) }, liquidity: { usd }, priceUsd: "1", priceNative: "2", ...more });
  const out = await checkMarket([1, 9].map((n) => ({ chain: "robinhood", token: addr(n) })), {
    sleep: noSleep, fetcher: async () => reply([pool(100, { fdv: 7 }), pool(9000, { marketCap: 500, fdv: 900 }), pool(50, { fdv: 3 })]),
  });
  assert.deepEqual(out.map((t) => t.cap), [500, null], "у котируемого капитализация неизвестна");
});

test("рынок: цена из лучшего пула, картинка только с DexScreener, у пустого пула цены нет", async () => {
  const img = "https://cdn.dexscreener.com/a.png";
  const full = (token, usd, priceUsd, more) => ({ baseToken: { address: token }, quoteToken: { address: addr(9) }, liquidity: { usd }, priceUsd, priceNative: "2", ...more });
  const out = await checkMarket([1, 2, 3, 9].map((n) => ({ chain: "robinhood", token: addr(n) })), {
    sleep: noSleep,
    fetcher: async () => reply([full(addr(1), 2000, "1"), full(addr(1), 9000, "3", { info: { imageUrl: img } }), full(addr(2), 10, "7", { info: { imageUrl: "https://evil.example/x.png" } })]),
  });
  const by = Object.fromEntries(out.map((t) => [t.token, [t.price, t.image]]));
  assert.deepEqual(by[addr(1)], [3, img]);
  assert.deepEqual(by[addr(2)], [7, ""], "цена из малого пула тоже сохраняется");
  assert.deepEqual(by[addr(3)], [null, ""]);
  assert.deepEqual(by[addr(9)], [1.5, ""], "у котируемого цена = priceUsd / priceNative");
});
