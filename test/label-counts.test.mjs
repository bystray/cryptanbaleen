// Число помеченных кошельков по токенам для кнопок токенов. Без сети и базы.
import { test } from "node:test";
import assert from "node:assert/strict";
import { createServer } from "node:http";
import { fileURLToPath } from "node:url";
import { signHash, personalHash, addressOf, mul, G } from "../src/evm-sig.mjs";
import { loadGateConfig, makeGate } from "../src/gate.mjs";
import { labelCountsView, handleLabelCounts, makeMemoryLabelBook } from "../src/wallet-labels.mjs";

const A = "0x" + "a".repeat(40), B = "0x" + "b".repeat(40), C = "0x" + "c".repeat(40), SOL = "3RkzUvj17tpcFrWYatMCALtv6LWgALZqJiszDCwpen49";
const lab = (wallet, name, extra = {}) => ({ wallet, token: null, name, category: "other", note: "", link: "", public: false, ...extra });
const tokens = {
  one: { address: "one", chain: "robinhood", public: true }, two: { address: "two", chain: "elysium", public: true },
  secret: { address: "secret", chain: "robinhood", public: false }, sol: { address: "sol", chain: "solana", public: true },
};
const rows = { one: { [A]: 10, [B]: 0, [SOL]: 5 }, two: { [A]: 3, [C]: 7 }, secret: { [A]: 1 }, sol: { [SOL]: 9, [A]: 4 } };
const store = { async positionsOf(address, ws) { return new Map(ws.filter((w) => rows[address]?.[w] !== undefined).map((w) => [w, { remaining: rows[address][w] }])); } };

test("помеченные кошельки по токенам: держат и вышли; сети не смешиваются; скрытый токен только администратору", async () => {
  const labels = { own: [lab(A, "Алиса"), lab(B, "Боб"), lab(SOL, "Соня"), lab(C, "Только для one", { token: "one" })], shared: [lab(C, "Общая", { public: true })] };
  assert.deepEqual((await labelCountsView(labels, tokens, store)).counts, {
    one: { holding: ["Алиса"], exited: ["Боб"] },
    two: { holding: ["Алиса", "Общая"], exited: [] },
    sol: { holding: ["Соня"], exited: [] },
  });
  assert.ok(!("secret" in (await labelCountsView(labels, tokens, store)).counts));
  assert.deepEqual((await labelCountsView(labels, tokens, store, { hidden: true })).counts.secret, { holding: ["Алиса"], exited: [] });
  assert.deepEqual((await labelCountsView({ own: [], shared: [] }, tokens, store)).counts, {});
});

test("метка на другой токен и открытая метка перекрываются по тем же правилам, что на схеме", async () => {
  const labels = { own: [lab(A, "Для two", { token: "two" })], shared: [lab(A, "Общая", { public: true })] };
  const { counts } = await labelCountsView(labels, tokens, store);
  assert.deepEqual(counts.one.holding, ["Общая"]);
  assert.deepEqual(counts.two.holding, ["Для two"]);
});

test("/api/me/label-counts: без входа 401, вошедший видит числа по своим меткам", async () => {
  const g = loadGateConfig(fileURLToPath(new URL("../config/gate.json", import.meta.url)));
  const gate = makeGate(g, { secret: "test", balanceOf: async () => 0n });
  const book = makeMemoryLabelBook();
  const json = (res, code, body) => { res.writeHead(code, { "content-type": "application/json" }); res.end(JSON.stringify(body)); };
  const srv = createServer(async (req, res) => {
    const u = new URL(req.url, "http://x");
    if (await gate.handle(req, res, u)) return;
    if (await handleLabelCounts(req, res, u, { session: gate.session, isAdmin: gate.isAdmin, book, tokens: () => tokens, store }, json)) return;
    json(res, 404, {});
  });
  await new Promise((r) => srv.listen(0, "127.0.0.1", r));
  const base = `http://127.0.0.1:${srv.address().port}`, jar = {};
  const call = async (path, method = "GET", body) => {
    const r = await fetch(base + path, { method, headers: { "content-type": "application/json", cookie: Object.entries(jar).map(([k, v]) => k + "=" + v).join("; ") }, body: body && JSON.stringify(body) });
    for (const c of r.headers.getSetCookie()) { const [kv] = c.split(";"); const [k, v] = kv.split("="); if (v) jar[k] = v; else delete jar[k]; }
    return { code: r.status, body: await r.json() };
  };
  try {
    assert.equal((await call("/api/me/label-counts")).code, 401);
    const d = 0x1234567n, address = addressOf(mul(G, d)), n = await call("/api/gate/nonce", "POST", { address });
    assert.equal((await call("/api/gate/login", "POST", { address, signature: signHash(personalHash(n.body.message), d, 0x777n + d) })).code, 200);
    assert.deepEqual((await call("/api/me/label-counts")).body, { counts: {} });
    await book.save(address, { wallet: A, token: null, name: "Алиса", category: "other", note: "", link: "", public: false }, { max: 5 });
    assert.deepEqual((await call("/api/me/label-counts")).body.counts.one, { holding: ["Алиса"], exited: [] });
    assert.equal((await call("/api/me/label-counts", "POST", {})).code, 405);
  } finally { srv.close(); }
});
