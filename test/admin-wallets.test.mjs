// Раздел «Кошельки» в админке: все метки в одном месте, добавление списком, смена типа, правка и удаление. Без сети и базы.
import { test } from "node:test";
import assert from "node:assert/strict";
import { createServer } from "node:http";
import { fileURLToPath } from "node:url";
import { signHash, personalHash, addressOf, mul, G } from "../src/evm-sig.mjs";
import { loadGateConfig, makeGate } from "../src/gate.mjs";
import { makeMemoryLabelBook, handleLabels, handleAdminWallets, parseBulk, walletHoldings, BULK_MAX, CATEGORIES } from "../src/wallet-labels.mjs";
import { CATEGORIES as UI_CATEGORIES } from "../server/public/labels-core.js";

const A = "0x" + "a".repeat(40), B = "0x" + "b".repeat(40), C = "0x" + "c".repeat(40), SOL = "3RkzUvj17tpcFrWYatMCALtv6LWgALZqJiszDCwpen49";
const tokens = { offrouter: { symbol: "OFF", chain: "robinhood", public: true, address: "0xoff", supply: 1000 }, pacc: { symbol: "PACC", chain: "solana", public: true, address: "pacc", supply: 100 },
  fuel: { symbol: "FUEL", chain: "elysium", public: false, address: "0xfuel", supply: 1000 } };
/* позиции как в хранилище: trades — [сек, код (1 покупка, 2 продажа, 3/4 перевод), …] */
const POS = { "0xoff": { [A]: { remaining: 10, trades: JSON.stringify([[100, 1], [300, 2], [400, 3]]) } },
  "0xfuel": { [A]: { remaining: 0, trades: JSON.stringify([[200, 1], [250, 2]]) }, [B]: { remaining: 5, trades: "[]" } },
  pacc: { [SOL]: { remaining: 1, trades: JSON.stringify([[50, 1]]) } } };
const store = {
  async positionsOf(token, ws) { return new Map(ws.filter((w) => POS[token]?.[w]).map((w) => [w, POS[token][w]])); },
  async getMeta(token, k) { return k === "last" && token === "0xoff" ? { px: 2 } : null; },
};

test("что держат кошельки: сети по позициям, токены с остатком, последняя покупка или продажа", async () => {
  const h = await walletHoldings([A, B, C, SOL], tokens, store);
  assert.deepEqual(h[A].chains, ["robinhood", "elysium"]);
  assert.deepEqual(h[A].seen, ["offrouter", "fuel"]);
  assert.deepEqual(h[A].tokens, [{ key: "offrouter", symbol: "OFF", chain: "robinhood", remaining: 10, pct: 1, value: 20 }], "без остатка токен не показывается, скрытый токен учитывается");
  assert.deepEqual(h[A].last, { at: 300_000, key: "offrouter", side: "sell" }, "перевод сделкой не считается");
  assert.deepEqual([h[B].tokens[0].key, h[B].tokens[0].value, h[B].last], ["fuel", null, null]);
  assert.deepEqual(h[C], { chains: [], tokens: [], seen: [], positions: [], win: { wins: 0, losses: 0, approx: false }, last: null });
  assert.deepEqual(h[A].positions.map((p) => [p.key, p.held]), [["offrouter", true], ["fuel", false]], "все токены с позицией: сначала держащие");
  assert.equal(h[A].positions[1].pct, null, "у вышедшего доли нет");
  assert.deepEqual([h[SOL].chains, h[SOL].last.side], [["solana"], "buy"]);
});

test("категория «Наблюдение» есть и на сервере, и на странице, в одном порядке", () => {
  assert.ok(CATEGORIES.includes("watch"));
  assert.deepEqual(UI_CATEGORIES.map((c) => c[0]), CATEGORIES);
});

test("список адресов: строка — адрес и название, запятые, повторы, мусор", () => {
  const r = parseBulk(`${A} Dev  кошелёк\n\n  мусор строка\n${B}, ${C}\n${A.toUpperCase().replace("0X", "0x")}\tповтор\n${SOL}`);
  assert.deepEqual(r.items, [{ wallet: A, name: "Dev кошелёк" }, { wallet: B, name: "" }, { wallet: C, name: "" }, { wallet: SOL, name: "" }]);
  assert.deepEqual(r.errors, [{ line: 3, text: "мусор", error: "invalid address" }]);
  const many = Array.from({ length: BULK_MAX + 1 }, (_, i) => "0x" + String(i + 1).padStart(40, "0")).join("\n");
  assert.throws(() => parseBulk(many), /no more than/);
});

test("/api/admin/wallets: только администратор, все метки всех авторов, добавление, тип, правка, удаление", async () => {
  const g = loadGateConfig(fileURLToPath(new URL("../config/gate.json", import.meta.url)));
  const adminAddr = addressOf(mul(G, 0x99n));
  const gate = makeGate(g, { secret: "test", balanceOf: async () => 0n, admins: () => new Set([adminAddr]) });
  const book = makeMemoryLabelBook();
  const json = (res, code, body) => { res.writeHead(code, { "content-type": "application/json" }); res.end(JSON.stringify(body)); };
  const ctx = { session: gate.session, isAdmin: gate.isAdmin, book, tokens: () => tokens, store };
  const srv = createServer(async (req, res) => {
    const u = new URL(req.url, "http://x");
    if (await gate.handle(req, res, u)) return;
    if (await handleAdminWallets(req, res, u, ctx, json)) return;
    if (await handleLabels(req, res, u, ctx, json)) return;
    json(res, 404, {});
  });
  await new Promise((r) => srv.listen(0, "127.0.0.1", r));
  const base = `http://127.0.0.1:${srv.address().port}`;
  const client = () => {
    const jar = {};
    const call = async (path, method = "GET", body, headers = {}) => {
      const r = await fetch(base + path, { method, headers: { "content-type": "application/json", cookie: Object.entries(jar).map(([k, v]) => k + "=" + v).join("; "), ...headers }, body: body && JSON.stringify(body) });
      for (const c of r.headers.getSetCookie()) { const [kv] = c.split(";"); const [k, v] = kv.split("="); if (v) jar[k] = v; else delete jar[k]; }
      return { code: r.status, body: await r.json() };
    };
    const signIn = async (d) => {
      const address = addressOf(mul(G, d));
      const n = await call("/api/gate/nonce", "POST", { address });
      assert.equal((await call("/api/gate/login", "POST", { address, signature: signHash(personalHash(n.body.message), d, 0x777n + d) })).code, 200);
    };
    return { call, signIn };
  };
  const W = "/api/admin/wallets";
  try {
    const anon = client(), user = client(), adm = client();
    assert.equal((await anon.call(W)).code, 401);
    await user.signIn(0x1234567n); await adm.signIn(0x99n);
    assert.equal((await user.call(W)).code, 403, "обычному пользователю раздел закрыт");

    /* метка, поставленная пользователем в карточке кошелька, тоже видна в разделе */
    await user.call("/api/me/labels", "PUT", { wallet: C, name: "Acquaintance", category: "friend" });
    const add = await adm.call(W, "POST", { action: "add", text: `${A} Dev\n${B}\nневерный`, category: "team", token: "offrouter", note: "из чата" });
    assert.equal(add.code, 200);
    assert.equal(add.body.added, 2);
    assert.equal(add.body.errors.length, 1);
    const all = (await adm.call(W)).body;
    assert.equal(all.labels.length, 3);
    assert.deepEqual(all.tokens.map((t) => [t.key, t.chain]), [["offrouter", "robinhood"], ["pacc", "solana"], ["fuel", "elysium"]]);
    assert.deepEqual(all.holdings[A].chains, ["robinhood", "elysium"], "остатки приходят вместе со списком");
    const byWallet = Object.fromEntries(all.labels.map((l) => [l.wallet, l]));
    assert.equal(byWallet[A].name, "Dev");
    assert.equal(byWallet[B].name, "Team " + B.slice(0, 6) + "…" + B.slice(-4), "без названия оно составляется из типа и адреса");
    assert.equal(byWallet[B].note, "из чата");
    assert.equal(byWallet[A].owner, adminAddr);
    assert.equal(byWallet[C].owner.toLowerCase(), addressOf(mul(G, 0x1234567n)).toLowerCase(), "автор чужой метки виден");
    assert.ok(byWallet[A].createdAt);

    /* повторное добавление того же адреса меняет тип, а не дублирует метку; название сохраняется */
    const again = await adm.call(W, "POST", { action: "add", text: A, category: "watch", token: "offrouter" });
    assert.deepEqual([again.body.added, again.body.updated], [0, 1]);
    const a2 = again.body.labels.find((l) => l.wallet === A);
    assert.deepEqual([a2.category, a2.name, a2.note], ["watch", "Dev", "из чата"]);

    /* смена типа и правка любой метки по номеру, в том числе чужой */
    const c = byWallet[C];
    const t = await adm.call(W, "POST", { action: "edit", id: c.id, category: "watch" });
    assert.equal(t.code, 200);
    assert.deepEqual([t.body.label.category, t.body.label.name, t.body.label.owner], ["watch", "Acquaintance", c.owner]);
    const ed = await adm.call(W, "POST", { action: "edit", id: c.id, name: "  Кит  ", note: "смотрим", public: true });
    assert.deepEqual([ed.body.label.name, ed.body.label.note, ed.body.label.public], ["Кит", "смотрим", true]);
    const pr = await adm.call(W, "POST", { action: "edit", id: c.id, profile: "https://fomo.family/profile/kit" });
    assert.deepEqual([pr.body.label.profile, pr.body.label.category, pr.body.label.name], ["https://fomo.family/profile/kit", "watch", "Кит"], "профиль — свойство, тип не меняется");
    assert.equal((await adm.call(W, "POST", { action: "edit", id: c.id, profile: "http://x.com" })).code, 400);
    const withProfile = await adm.call(W, "POST", { action: "add", text: SOL + " Кит", category: "watch", profile: "https://fomo.family/profile/kit" });
    assert.equal(withProfile.body.labels.find((l) => l.wallet === SOL).profile, "https://fomo.family/profile/kit", "профиль ставится и при добавлении списком");
    assert.equal((await adm.call(W, "POST", { action: "edit", id: c.id, category: "mine" })).code, 400, "открытая «Мой» не бывает");
    assert.equal((await adm.call(W, "POST", { action: "edit", id: c.id, category: "king" })).code, 400);
    assert.equal((await adm.call(W, "POST", { action: "edit", id: 999 })).code, 404);
    assert.equal((await adm.call(W, "POST", { action: "edit", id: "x" })).code, 400);
    assert.equal((await user.call("/api/me/labels")).body.own[0].name, "Кит", "автор видит правку администратора");

    /* изменения — только со своих страниц */
    assert.equal((await adm.call(W, "POST", { action: "remove", id: c.id }, { origin: "https://evil.example" })).code, 403);
    assert.equal((await user.call(W, "POST", { action: "remove", id: c.id })).code, 403);
    const rm = await adm.call(W, "POST", { action: "remove", id: c.id });
    assert.equal(rm.code, 200);
    assert.equal(rm.body.labels.length, 3);
    assert.equal((await adm.call(W, "POST", { action: "remove", id: c.id })).code, 404);
    assert.equal((await adm.call(W, "POST", { action: "fly" })).code, 400);
    assert.equal((await adm.call(W, "POST", { action: "add", text: "  " })).code, 400);
    assert.equal((await adm.call(W, "PATCH", {})).code, 405);
  } finally { srv.close(); }
});
