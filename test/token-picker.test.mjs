// Выбор токена: группы панели, строка «My positions», поиск, короткие числа и избранное на сервере (/api/me/favorites).
import { test } from "node:test";
import assert from "node:assert/strict";
import { createServer } from "node:http";
import { fileURLToPath } from "node:url";
import { signHash, personalHash, addressOf, mul, G } from "../src/evm-sig.mjs";
import { loadGateConfig, makeGate } from "../src/gate.mjs";
import { cleanFavorites, makeMemoryFavoriteBook, handleFavorites, MAX_FAVORITES } from "../src/favorites.mjs";
import { pickerGroups, rowTokens, watchTokens, money, retText } from "../server/public/token-picker.js";

const T = (key, symbol, chain = "robinhood", extra = {}) => ({ key, symbol, name: symbol + " token", chain, address: "0x" + key.padEnd(40, "0"), built: true, ...extra });
const list = [
  T("offrouter", "OFFROUTER"), T("pacc", "PACC"), T("bell", "BELL"), T("bellsol", "BELL", "solana"), T("gh0st", "GH0ST", "elysium"),
  T("score", "SCORE"), T("fuel", "FUEL", "solana"), T("lumi", "LUMI", "robinhood", { built: false }),
];
const summary = {
  tokens: { pacc: { remaining: 1, pct: 0.1, value: 900 }, offrouter: { remaining: 1, pct: 0.5, value: 12_000 } },
  returns: { offrouter: { ret: 40, held: true, usd: 4000 }, pacc: { ret: -5, held: true, usd: -50 }, gh0st: { ret: 120, held: false, usd: 600 }, bell: { ret: -30, held: false, usd: -90 } },
};

test("группы: свои по стоимости, закрытые по результату, избранное, недавние, остальные по морям A–Z", () => {
  const g = pickerGroups(list, { summary, favs: ["fuel", "nope"], recent: ["lumi", "offrouter"] });
  const view = Object.fromEntries(g.map((x) => [x.id, x.items.map((t) => t.key)]));
  assert.deepEqual(g.map((x) => x.id), ["mine", "closed", "fav", "recent", "sea-robinhood", "sea-solana"]);
  assert.deepEqual(view.mine, ["offrouter", "pacc"]);
  assert.deepEqual(view.closed, ["gh0st", "bell"], "закрытые: больший результат выше");
  assert.deepEqual(view.fav, ["fuel"], "неизвестный ключ избранного пропущен");
  assert.deepEqual(view.recent, ["lumi", "offrouter"]);
  assert.deepEqual(view["sea-robinhood"], ["lumi", "score"], "свои и закрытые в морях не повторяются");
  assert.deepEqual(view["sea-solana"], ["bellsol", "fuel"]);
});

test("гость: без групп своих и закрытых, все токены по морям", () => {
  const g = pickerGroups(list, {});
  assert.deepEqual(g.map((x) => x.id), ["sea-robinhood", "sea-solana", "sea-elysium"]);
  assert.equal(g.reduce((n, x) => n + x.items.length, 0), list.length);
});

test("поиск: символ точно, начало символа, внутри, название, адрес с трёх знаков", () => {
  const keys = (q) => pickerGroups(list, { summary, query: q })[0].items.map((t) => t.key);
  assert.deepEqual(keys("bell"), ["bell", "bellsol"]);
  assert.deepEqual(keys("BEL"), ["bell", "bellsol"]);
  assert.deepEqual(keys("cor"), ["score"]);
  assert.deepEqual(keys("fuel tok"), ["fuel"], "по названию");
  assert.deepEqual(keys("0xgh0"), ["gh0st"], "по адресу контракта");
  assert.deepEqual(keys("zzz"), []);
  assert.deepEqual(pickerGroups(list, { query: "pac" }).map((g) => g.id), ["match"], "при поиске группы сворачиваются в одну");
});

test("строка: свои позиции по стоимости, без них недавние, текущий добавлен в конец", () => {
  assert.deepEqual(rowTokens(list, { summary, current: "score" }), { row: [list[0], list[1], list[5]], lead: "My positions" });
  assert.deepEqual(rowTokens(list, { summary, current: "pacc" }).row.map((t) => t.key), ["offrouter", "pacc"], "текущий уже в строке");
  const guest = rowTokens(list, { recent: ["fuel", "gone", "bell"], current: "pacc" });
  assert.equal(guest.lead, "Recent");
  assert.deepEqual(guest.row.map((t) => t.key), ["fuel", "bell", "pacc"]);
  assert.deepEqual(rowTokens(list, {}).row.map((t) => t.key), ["offrouter", "pacc", "bell", "bellsol", "gh0st"], "первое посещение: первые готовые токены");
});

test("строка «Watching»: избранное в порядке добавления, неизвестные ключи пропущены", () => {
  assert.deepEqual(watchTokens(list, { favs: ["bell", "gone-key", "offrouter"] }).map((t) => t.key), ["bell", "offrouter"]);
  assert.deepEqual(watchTokens(list, {}), []);
  assert.equal(watchTokens(list, { favs: ["bell", "offrouter", "pacc"], max: 2 }).length, 2);
});

test("короткие деньги и доходность", () => {
  assert.equal(money(950), "$950");
  assert.equal(money(12_345), "$12k");
  assert.equal(money(1234), "$1.2k");
  assert.equal(money(1_400_000), "$1.4M");
  assert.equal(money(-90), "−$90");
  assert.equal(money(null), "");
  assert.equal(retText({ ret: 40.4 }), "▲ +40%");
  assert.equal(retText({ ret: -4.54, approx: true }), "≈▼ −4.5%");
  assert.equal(retText(null), "");
});

test("избранное: чистка ключей, без входа 401, у каждого своё", async () => {
  assert.deepEqual(cleanFavorites(["pacc", " pacc ", "bad key", "", "elysium:0xab"]), ["pacc", "elysium:0xab"]);
  assert.throws(() => cleanFavorites("pacc"), /list/);
  assert.throws(() => cleanFavorites(Array.from({ length: MAX_FAVORITES + 1 }, (_, i) => "k" + i)), /no more than/);

  const g = loadGateConfig(fileURLToPath(new URL("../config/gate.json", import.meta.url)));
  const gate = makeGate(g, { secret: "test", balanceOf: async () => 0n });
  const book = makeMemoryFavoriteBook();
  const json = (res, code, body) => { res.writeHead(code, { "content-type": "application/json" }); res.end(JSON.stringify(body)); };
  const srv = createServer(async (req, res) => {
    const u = new URL(req.url, "http://x");
    if (await gate.handle(req, res, u)) return;
    if (await handleFavorites(req, res, u, { session: gate.session, book }, json)) return;
    json(res, 404, {});
  });
  await new Promise((r) => srv.listen(0, "127.0.0.1", r));
  const base = `http://127.0.0.1:${srv.address().port}`;
  const client = () => {
    const jar = {};
    const call = async (path, method = "GET", body) => {
      const r = await fetch(base + path, { method, headers: { "content-type": "application/json", cookie: Object.entries(jar).map(([k, v]) => k + "=" + v).join("; ") }, body: body && JSON.stringify(body) });
      for (const c of r.headers.getSetCookie()) { const [kv] = c.split(";"); const [k, v] = kv.split("="); if (v) jar[k] = v; else delete jar[k]; }
      return { code: r.status, body: await r.json() };
    };
    const signIn = async (d) => {
      const address = addressOf(mul(G, d));
      const n = await call("/api/gate/nonce", "POST", { address });
      assert.equal((await call("/api/gate/login", "POST", { address, signature: signHash(personalHash(n.body.message), d, 0x777n + d) })).code, 200);
      return address;
    };
    return { call, signIn };
  };
  try {
    const a = client(), b = client();
    assert.equal((await a.call("/api/me/favorites")).code, 401);
    assert.equal((await a.call("/api/me/favorites", "PUT", { keys: ["pacc"] })).code, 401);
    const me = await a.signIn(0x1234567n);
    assert.deepEqual((await a.call("/api/me/favorites")).body, { address: me, keys: [] });
    assert.deepEqual((await a.call("/api/me/favorites", "PUT", { keys: ["fuel", "score", "fuel"] })).body.keys, ["fuel", "score"]);
    assert.deepEqual((await a.call("/api/me/favorites")).body.keys, ["fuel", "score"]);
    await b.signIn(0x7654321n);
    assert.deepEqual((await b.call("/api/me/favorites")).body.keys, [], "у другого пользователя своё избранное");
    assert.equal((await a.call("/api/me/favorites", "PUT", { keys: "fuel" })).code, 400);
    assert.equal((await a.call("/api/me/favorites", "DELETE")).code, 405);
  } finally { srv.close(); }
});
