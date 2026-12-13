// Белый список раздела Tokens: проверка рынка, память о проверенных, доступ и строки видов.
import { test } from "node:test";
import assert from "node:assert/strict";
import { createServer } from "node:http";
import { checkMarket, makeMemoryVerdictBook } from "../src/token-check.mjs";
import { handleHoldings, makeMemoryHoldingBook } from "../src/onchain.mjs";
import { viewRows, candidates, lastCheck, RECHECK_MS } from "../server/public/tokens-core.js";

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

test("проверка и отметка: только администратору; отметку администратора проверка не меняет", async () => {
  const verdicts = makeMemoryVerdictBook();
  let user = "someone";
  const json = (res, code, body) => { res.writeHead(code, { "content-type": "application/json" }); res.end(JSON.stringify(body)); };
  const srv = createServer(async (req, res) => {
    const ctx = { session: () => user, isAdmin: () => user === "admin", labels: { all: async () => [] }, holdings: makeMemoryHoldingBook(), verdicts, tokens: () => ({}), key: "",
      sleep: noSleep, fetcher: async () => reply([pair(addr(1), 5000)]) };
    if (!(await handleHoldings(req, res, new URL(req.url, "http://x"), ctx, json))) json(res, 404, {});
  });
  await new Promise((r) => srv.listen(0, "127.0.0.1", r));
  const url = `http://127.0.0.1:${srv.address().port}/api/admin/holdings`;
  const call = async (body) => { const r = await fetch(url, body ? { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) } : undefined); return { code: r.status, body: await r.json() }; };
  const id = "robinhood|" + addr(1), check = { check: [{ chain: "robinhood", token: addr(1) }] };
  try {
    assert.equal((await call(check)).code, 403);
    user = "admin";
    assert.equal((await call({ check: [{ chain: "robinhood", token: "junk/../x" }] })).code, 400);
    assert.equal((await call({ check: Array.from({ length: 151 }, () => check.check[0]) })).code, 400);
    assert.equal((await call({ mark: { chain: "robinhood", token: addr(1) } })).code, 400);
    assert.equal((await call(check)).body.verdicts[id].good, true);
    assert.equal((await call({ mark: { chain: "robinhood", token: addr(1), good: false } })).body.verdicts[id].manual, true);
    assert.equal((await call(check)).body.verdicts[id].good, false, "убранное вручную не возвращается");
    assert.equal((await call()).body.verdicts[id].good, false);
  } finally { srv.close(); }
});

test("что проверять и что показывать в видах", () => {
  const row = (token, people = 1, site = null) => ({ chain: "robinhood", token, people, site });
  const rows = [row("good"), row("fresh", 3), row("lonely"), row("old"), row("recent"), row("removed"), row("junk", 5), row("site", 1, "s")];
  const now = 100 * RECHECK_MS, v = (good, at, manual = false) => ({ good, at, manual }), id = (t) => "robinhood|" + t;
  const verdicts = { [id("good")]: v(true, now - 2 * RECHECK_MS), [id("old")]: v(false, now - RECHECK_MS), [id("recent")]: v(false, now - 1000), [id("removed")]: v(false, 1, true) };
  const junk = new Set([id("junk")]);
  assert.deepEqual(candidates(rows, verdicts, junk, now).map((t) => t.token), ["fresh", "lonely", "old"]);
  const names = (view, more) => viewRows(rows, { view, verdicts, junk, ...more }).map((r) => r.token);
  assert.deepEqual(names("good"), ["good", "site"]);
  assert.deepEqual(names("new"), ["fresh"]);
  assert.equal(names("all", { hide: true }).includes("junk"), false);
  assert.equal(names("all", { hide: false }).length, rows.length);
  assert.equal(lastCheck(verdicts), now - 1000);
  assert.equal(lastCheck({}), 0);
});
