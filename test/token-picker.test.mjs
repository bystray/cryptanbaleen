import { test } from "node:test";
import assert from "node:assert/strict";
import { createServer } from "node:http";
import { groupTokens, searchTokens, money } from "../server/public/token-picker.js";
import { cleanKeys, makeMemoryFavorites, handleMyFavorites, MAX_FAVORITES } from "../src/my-favorites.mjs";

const T = (key, symbol, chain = "robinhood", name = symbol, address = "0x" + key.padEnd(40, "0")) => ({ key, symbol, chain, name, address, built: true });
const LIST = [T("off", "OFFROUTER"), T("bell", "BELL", "robinhood", "BELL POOLS"), T("score", "SCORE"), T("hy", "HYENA"), T("pacc", "PACC", "solana", "p/acc"),
  T("fuel", "FUEL", "elysium", "Fuel"), T("bell-e", "BELL", "elysium", "Bellora")];
const SUM = {
  tokens: { off: { value: 1200, pct: 0.1 }, bell: { value: 640, pct: 0.3 }, score: { value: 310, pct: 0.01 } },
  returns: { off: { ret: 12, held: true, realized: 0 }, hy: { ret: 40, held: false, realized: 85 }, bell: { ret: -8, held: true, realized: 0 } },
};

test("выбор токена: позиции по стоимости, закрытые отдельно, моря по алфавиту", () => {
  const g = groupTokens(LIST, SUM, ["fuel", "nope"], ["pacc", "off"]);
  assert.deepEqual(g.held.map((t) => t.key), ["off", "bell", "score"]);
  assert.deepEqual(g.closed.map((t) => t.key), ["hy"]);
  assert.deepEqual(g.favs.map((t) => t.key), ["fuel"]);
  assert.deepEqual(g.recent.map((t) => t.key), ["pacc", "off"]);
  assert.deepEqual(g.seas.map((s) => [s.chain, s.items.map((t) => t.key)]), [
    ["robinhood", ["bell", "hy", "off", "score"]], ["solana", ["pacc"]], ["elysium", ["bell-e", "fuel"]]]);
  const none = groupTokens(LIST, null);
  assert.equal(none.held.length + none.closed.length, 0);
});

test("выбор токена: поиск по тикеру, названию и адресу", () => {
  assert.deepEqual(searchTokens(LIST, "bel", SUM).map((t) => t.key), ["bell", "bell-e"]); // у кого позиция — выше
  assert.deepEqual(searchTokens(LIST, "p/acc").map((t) => t.key), ["pacc"]);
  assert.deepEqual(searchTokens(LIST, "0xfuel").map((t) => t.key), ["fuel"]);
  assert.deepEqual(searchTokens(LIST, "  "), []);
  assert.deepEqual(searchTokens(LIST, "zzz"), []);
  assert.equal(money(1234), "$1.2K"); assert.equal(money(640), "$640"); assert.equal(money(-22), "−$22"); assert.equal(money(3.4e6), "$3.4M"); assert.equal(money(null), "");
});

test("избранное: ключи без мусора, хранится за вошедшим, без входа 401, чужой сайт 403", async () => {
  assert.deepEqual(cleanKeys(["off", " off ", "bad key", "", "fuel", null]), ["off", "fuel"]);
  assert.throws(() => cleanKeys("off"), /list/);
  assert.throws(() => cleanKeys(Array.from({ length: MAX_FAVORITES + 1 }, (_, i) => "k" + i)), /no more than/);
  const book = makeMemoryFavorites();
  const json = (res, code, body) => { res.writeHead(code, { "content-type": "application/json" }); res.end(JSON.stringify(body)); };
  const srv = createServer(async (req, res) => {
    const u = new URL(req.url, "http://x");
    if (await handleMyFavorites(req, res, u, { session: (r) => r.headers["x-who"] || null, book }, json)) return;
    json(res, 404, {});
  });
  await new Promise((r) => srv.listen(0, "127.0.0.1", r));
  const base = `http://127.0.0.1:${srv.address().port}`;
  const call = async (method, who, body, extra = {}) => {
    const r = await fetch(base + "/api/me/favorites", { method, headers: { "content-type": "application/json", ...(who ? { "x-who": who } : {}), ...extra }, body: body && JSON.stringify(body) });
    return { code: r.status, body: await r.json() };
  };
  try {
    assert.equal((await call("GET")).code, 401);
    assert.deepEqual((await call("GET", "0xa")).body.keys, []);
    assert.deepEqual((await call("PUT", "0xa", { keys: ["fuel", "pacc", "fuel"] })).body.keys, ["fuel", "pacc"]);
    assert.deepEqual((await call("GET", "0xa")).body.keys, ["fuel", "pacc"]);
    assert.deepEqual((await call("GET", "0xb")).body.keys, []); // у другого кошелька свои звёзды
    assert.equal((await call("PUT", "0xa", { keys: [] }, { origin: "https://evil.example" })).code, 403);
    assert.equal((await call("PUT", "0xa", { keys: "x" })).code, 400);
  } finally { srv.close(); }
});
