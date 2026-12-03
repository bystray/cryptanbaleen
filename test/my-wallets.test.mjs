// «Мои кошельки»: разбор адресов, список вошедшего через /api/me/wallets и сумма позиций по своим кошелькам.
import { test } from "node:test";
import assert from "node:assert/strict";
import { createServer } from "node:http";
import { fileURLToPath } from "node:url";
import { signHash, personalHash, addressOf, mul, G } from "../src/evm-sig.mjs";
import { loadGateConfig, makeGate } from "../src/gate.mjs";
import { parseWallet, cleanList, makeMemoryBook, handleMyWallets, mineView, MAX_WALLETS } from "../src/my-wallets.mjs";
import { loadConfig } from "../src/service.mjs";

const SOL = "3RkzUvj17tpcFrWYatMCALtv6LWgALZqJiszDCwpen49";

test("адреса: EVM в нижний регистр, Solana как есть, прочее отбрасывается", () => {
  assert.deepEqual(parseWallet(" 0x5aAeb6053F3E94C9b9A09f33669435E7Ef1BeAed "), { wallet: "0x5aaeb6053f3e94c9b9a09f33669435e7ef1beaed", chain: "evm" });
  assert.deepEqual(parseWallet(SOL), { wallet: SOL, chain: "solana" });
  for (const bad of ["", "0x123", "0x" + "g".repeat(40), "hello world", SOL + "0", "O" + SOL.slice(1), null]) assert.equal(parseWallet(bad), null, String(bad));

  const { wallets, errors } = cleanList([
    { wallet: "0x5AAEB6053F3E94C9B9A09F33669435E7EF1BEAED", label: "  основной\n кошелёк " },
    "0x5aaeb6053f3e94c9b9a09f33669435e7ef1beaed", // повтор в другом регистре
    { wallet: SOL, label: "x".repeat(100) },
    { wallet: "нет" },
  ]);
  assert.deepEqual(wallets, [
    { wallet: "0x5aaeb6053f3e94c9b9a09f33669435e7ef1beaed", label: "основной кошелёк" },
    { wallet: SOL, label: "x".repeat(40) },
  ]);
  assert.deepEqual(errors, ["нет"]);
  const many = Array.from({ length: MAX_WALLETS + 1 }, (_, i) => "0x" + String(i).padStart(40, "0"));
  assert.throws(() => cleanList(many), /no more than/);
  assert.throws(() => cleanList("0x1"), /list/);
});

test("/api/me/wallets: без входа 401, вошедший хранит и меняет свой список, чужой не видит", async () => {
  const g = loadGateConfig(fileURLToPath(new URL("../config/gate.json", import.meta.url)));
  const gate = makeGate(g, { secret: "test", balanceOf: async () => 0n }); // список доступен и без токена доступа
  const book = makeMemoryBook();
  const json = (res, code, body) => { res.writeHead(code, { "content-type": "application/json" }); res.end(JSON.stringify(body)); };
  const srv = createServer(async (req, res) => {
    const u = new URL(req.url, "http://x");
    if (await gate.handle(req, res, u)) return;
    if (await handleMyWallets(req, res, u, { session: gate.session, book }, json)) return;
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
      const signature = signHash(personalHash(n.body.message), d, 0x777n + d);
      assert.equal((await call("/api/gate/login", "POST", { address, signature })).code, 200);
      return address;
    };
    return { call, signIn };
  };
  try {
    const a = client(), b = client();
    assert.equal((await a.call("/api/me/wallets")).code, 401);
    assert.equal((await a.call("/api/me/wallets", "PUT", { wallets: [] })).code, 401);
    const me = await a.signIn(0x1234567n);
    const empty = await a.call("/api/me/wallets");
    assert.equal(empty.code, 200);
    assert.deepEqual(empty.body, { address: me, max: MAX_WALLETS, wallets: [] });

    const put = await a.call("/api/me/wallets", "PUT", { wallets: [{ wallet: "0x5AAEB6053F3E94C9B9A09F33669435E7EF1BEAED", label: "биржа" }, SOL, "мусор"] });
    assert.equal(put.code, 200);
    assert.deepEqual(put.body.errors, ["мусор"]);
    assert.deepEqual((await a.call("/api/me/wallets")).body.wallets, [{ wallet: "0x5aaeb6053f3e94c9b9a09f33669435e7ef1beaed", label: "биржа" }, { wallet: SOL, label: "" }]);

    await b.signIn(0x7654321n);
    assert.deepEqual((await b.call("/api/me/wallets")).body.wallets, [], "у другого пользователя свой список");

    assert.equal((await a.call("/api/me/wallets", "PUT", { wallets: "0x1" })).code, 400);
    assert.equal((await a.call("/api/me/wallets", "PUT", { wallets: [] })).code, 200);
    assert.deepEqual((await a.call("/api/me/wallets")).body.wallets, []);
  } finally { srv.close(); }
});

test("позиции своих кошельков: сумма, средний вход по известной цене, ненайденные отдельно", async () => {
  const t = loadConfig().tokens.offrouter;
  const A = "0x" + "a".repeat(40), B = "0x" + "b".repeat(40), C = "0x" + "c".repeat(40);
  const rows = {
    [A]: { wallet: A, remaining: 10_000_000, priced_amount: 10_000_000, cost_usd: 100, entry_usd: 0.00001, realized_usd: 5, entry_at: null },
    [B]: { wallet: B, remaining: 5_000_000, priced_amount: 0, cost_usd: 0, entry_usd: null, realized_usd: -2, entry_at: null },
  };
  const store = {
    getMeta: async (token, k) => (token === t.address && k === "last" ? { px: 0.00002, at: 1 } : null),
    positionsOf: async (token, ws) => new Map(ws.filter((w) => rows[w]).map((w) => [w, rows[w]])),
    cursor: async () => 123,
  };
  const v = await mineView("offrouter", [A.toUpperCase().replace("0X", "0x"), B, C, "мусор", A], store);
  assert.deepEqual(v.wallets.map((w) => [w.wallet, w.found]), [[A, true], [B, true], [C, false]]);
  assert.equal(v.total.wallets, 2);
  assert.equal(v.total.remaining, 15_000_000);
  assert.equal(v.total.pct, (15_000_000 / t.supply) * 100);
  assert.equal(v.total.entry, 0.00001);
  assert.ok(Math.abs(v.total.open - 100) < 1e-9, "10 млн по 0,00002 минус 100 стоимости");
  assert.equal(v.total.realized, 3);
  assert.equal(v.wallets[1].open, null, "без цены входа открытой прибыли нет");
  assert.equal(await mineView("нет-такого", [A], store), null);
});
