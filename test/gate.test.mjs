// Доступ к полному деску: подпись personal_sign, nonce, cookie сессии и порог остатка. Сеть не нужна: остаток подменён.
import { test } from "node:test";
import assert from "node:assert/strict";
import { createServer } from "node:http";
import { fileURLToPath } from "node:url";
import { mkdtempSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { keccak256, recoverPersonal, signHash, personalHash, addressOf, mul, G } from "../src/evm-sig.mjs";
import { loadGateConfig, makeGate, serviceKey, checksum } from "../src/gate.mjs";

test("keccak-256 и адрес из ключа совпадают с известными значениями", () => {
  assert.equal(keccak256("").toString("hex"), "c5d2460186f7233c927e7db2dcc703c0e500b653ca82273b7bfad8045d85a470");
  // больше одного блока (136 байт); значение сверено с web3_sha3 узла Robinhood Chain
  assert.equal(keccak256("a".repeat(200)).toString("hex"), "96ea54061def936c4be90b518992fdc6f12f535068a256229aca54267b4d084d");
  assert.equal(addressOf(mul(G, 1n)), "0x7e5f4552091a69125d5dfcb7b8c2659029395bdf");
  assert.equal(addressOf(mul(G, 0x0123456789012345678901234567890123456789012345678901234567890123n)), "0x14791697260e4c9a71f18484c9f997b308e59325");
  assert.equal(checksum("0x5aaeb6053f3e94c9b9a09f33669435e7ef1beaed"), "0x5aAeb6053F3E94C9b9A09f33669435E7Ef1BeAed"); // пример из EIP-55
});

test("подпись восстанавливает адрес, чужое сообщение — другой адрес", () => {
  const d = 0x4c0883a69102937d6231471b5dbb6204fe5129617082792ae468d01a3f362318n;
  const sig = signHash(personalHash("вход"), d, 0x1234567n);
  assert.equal(recoverPersonal("вход", sig), addressOf(mul(G, d)));
  assert.notEqual(recoverPersonal("вход!", sig), addressOf(mul(G, d)));
  assert.throws(() => recoverPersonal("вход", "0x1234"));
});

const cfgPath = fileURLToPath(new URL("../config/gate.json", import.meta.url));

async function harness(balances) {
  const g = loadGateConfig(cfgPath);
  const gate = makeGate(g, { secret: "test", balanceOf: async (a) => balances[a] ?? 0n });
  const srv = createServer(async (req, res) => {
    const u = new URL(req.url, "http://x");
    if (await gate.handle(req, res, u)) return;
    const deny = await gate.check(req, u.pathname);
    res.writeHead(deny ? deny.code : 200, { "content-type": "application/json" });
    res.end(JSON.stringify(deny ? deny.body : { ok: true }));
  });
  await new Promise((r) => srv.listen(0, "127.0.0.1", r));
  const base = `http://127.0.0.1:${srv.address().port}`;
  let jar = {};
  const call = async (path, body) => {
    const r = await fetch(base + path, { method: body ? "POST" : "GET", headers: { "content-type": "application/json", cookie: Object.entries(jar).map(([k, v]) => k + "=" + v).join("; ") }, body: body && JSON.stringify(body) });
    for (const c of r.headers.getSetCookie()) { const [kv] = c.split(";"); const [k, v] = kv.split("="); if (v) jar[k] = v; else delete jar[k]; }
    return { code: r.status, body: await r.json() };
  };
  return { g, call, jar: () => jar, setJar: (j) => { jar = j; }, close: () => srv.close() };
}

const one = (g) => 10n ** BigInt(g.decimals);
const key = (n) => BigInt(n) * 0x9e3779b97f4a7c15n + 7n;
async function signIn(h, d, { tamper } = {}) {
  const address = addressOf(mul(G, d));
  const n = await h.call("/api/gate/nonce", { address });
  assert.equal(n.code, 200);
  assert.match(n.body.message, /wants you to sign in with your Ethereum account:\n0x[0-9a-fA-F]{40}\n/);
  assert.match(n.body.message, /Chain ID: 4663/);
  const signature = signHash(personalHash(tamper ? n.body.message + " " : n.body.message), d, key(99));
  return { address, res: await h.call("/api/gate/login", { address, signature }) };
}

test("закрытые адреса: без входа 401, мало токенов 403, хватает — пускает", async () => {
  const dRich = key(1), dPoor = key(2);
  const rich = addressOf(mul(G, dRich)), poor = addressOf(mul(G, dPoor));
  const h0 = await harness({});
  const g = h0.g;
  h0.close();
  const h = await harness({ [rich]: g.needRaw, [poor]: g.needRaw - 1n });
  try {
    assert.equal((await h.call("/api/tokens")).code, 200, "открытый адрес");
    assert.equal((await h.call("/api/candle")).code, 200, "итоги свечи открыты");
    assert.equal((await h.call("/api/candle-wallets")).code, 401, "кошельки свечи только полному деску");
    const r0 = await h.call("/api/trades");
    assert.equal(r0.code, 401);
    assert.equal(r0.body.gate, "signin");

    const p = await signIn(h, dPoor);
    assert.equal(p.res.code, 200);
    assert.equal(p.res.body.full, false);
    const r1 = await h.call("/api/wallet");
    assert.equal(r1.code, 403);
    assert.equal(r1.body.gate, "balance");

    const s = await signIn(h, dRich);
    assert.equal(s.res.body.full, true);
    assert.equal((await h.call("/api/trades")).code, 200);
    assert.equal((await h.call("/api/gate")).body.address, rich);
    assert.equal((await h.call("/api/gate")).body.admin, false);

    await h.call("/api/gate/logout", {});
    assert.equal((await h.call("/api/trades")).code, 401);
  } finally { h.close(); }
});

test("ключ таймера открывает только обновление", async () => {
  const dir = mkdtempSync(join(tmpdir(), "baleen-key-"));
  const file = join(dir, "refresh-header");
  const refreshKey = serviceKey(file);
  assert.equal(serviceKey(file), refreshKey, "повторное чтение даёт тот же ключ");
  assert.equal(readFileSync(file, "utf8"), `x-baleen-service: ${refreshKey}\n`);
  const gate = makeGate(loadGateConfig(cfgPath), { secret: "test", refreshKey });
  const check = (path, value) => gate.check({ headers: value == null ? {} : { "x-baleen-service": value } }, path);
  assert.equal(await check("/api/refresh", refreshKey), null);
  for (const wrong of [null, "", refreshKey.slice(1), "0".repeat(refreshKey.length)]) assert.equal((await check("/api/refresh", wrong)).code, 401);
  for (const path of ["/api/wallet", "/api/trades", "/api/walkback"]) assert.equal((await check(path, refreshKey)).code, 401);
  const noKey = makeGate(loadGateConfig(cfgPath), { secret: "test" });
  assert.equal((await noKey.check({ headers: { "x-baleen-service": "" } }, "/api/refresh")).code, 401);
});

test("у открытого токена сделки и кошельки доступны без входа, пересчёт и проход назад — нет", async () => {
  const gate = makeGate(loadGateConfig(cfgPath), { secret: "test", isPublic: (key) => key === "shown" });
  const check = (path, key) => gate.check({ headers: {} }, path, key);
  for (const path of ["/api/wallet", "/api/trades", "/api/candle-wallets"]) {
    assert.equal(await check(path, "shown"), null, path);
    for (const key of ["private", "", null, "constructor"]) assert.equal((await check(path, key)).code, 401, path + " " + key);
  }
  for (const path of ["/api/refresh", "/api/walkback"]) assert.equal((await check(path, "shown")).code, 401, path);
});

test("токены из списка помечены открытыми явно", () => {
  const { tokens } = JSON.parse(readFileSync(fileURLToPath(new URL("../config/tokens.json", import.meta.url)), "utf8"));
  assert.deepEqual(Object.entries(tokens).filter(([, t]) => t.public === true).map(([k]) => k), ["offrouter", "pacc"]);
});

test("подпись не того текста, повтор nonce и подделка cookie не проходят", async () => {
  const d = key(3), addr = addressOf(mul(G, d));
  const h = await harness({ [addr]: 10n ** 40n });
  try {
    const bad = await signIn(h, d, { tamper: true });
    assert.equal(bad.res.code, 401);

    // повтор: тот же nonce второй раз не принимается
    const n = await h.call("/api/gate/nonce", { address: addr });
    const signature = signHash(personalHash(n.body.message), d, key(7));
    const saved = { ...h.jar() };
    assert.equal((await h.call("/api/gate/login", { address: addr, signature })).code, 200);
    h.setJar(saved);
    assert.equal((await h.call("/api/gate/login", { address: addr, signature })).code, 400);

    // чужой адрес в cookie без верной подписи HMAC
    const forged = Buffer.from(JSON.stringify({ a: addr, exp: Date.now() + 1e9 })).toString("base64url") + ".xxxx";
    h.setJar({ bln_s: forged });
    assert.equal((await h.call("/api/trades")).code, 401);
  } finally { h.close(); }
});

test("журнал входов: успешный вход пишется, провал подписи и сбой журнала вход не ломают", async () => {
  const { makeMemoryLoginLog } = await import("../src/login-stats.mjs");
  const log = makeMemoryLoginLog();
  const g = loadGateConfig(cfgPath);
  const dRich = key(11), dPoor = key(12);
  const rich = addressOf(mul(G, dRich)), poor = addressOf(mul(G, dPoor));
  let broken = false;
  const gate = makeGate(g, { secret: "test", balanceOf: async (a) => (a === rich ? g.needRaw : 0n), onLogin: (e) => { if (broken) throw new Error("база недоступна"); return log.record(e); } });
  const srv = createServer(async (req, res) => { if (!(await gate.handle(req, res, new URL(req.url, "http://x")))) { res.writeHead(404); res.end(); } });
  await new Promise((r) => srv.listen(0, "127.0.0.1", r));
  const base = `http://127.0.0.1:${srv.address().port}`;
  const login = async (d, tamper) => {
    const address = addressOf(mul(G, d));
    const post = (p, body, cookie) => fetch(base + p, { method: "POST", headers: { "content-type": "application/json", ...(cookie ? { cookie } : {}) }, body: JSON.stringify(body) });
    const n = await post("/api/gate/nonce", { address });
    const cookie = n.headers.getSetCookie().map((c) => c.split(";")[0]).join("; "), m = (await n.json()).message;
    return (await post("/api/gate/login", { address, signature: signHash(personalHash(tamper ? m + " " : m), d, key(99)) }, cookie)).status;
  };
  try {
    assert.equal(await login(dRich), 200);
    assert.equal(await login(dPoor), 200);
    assert.equal(await login(dRich), 200);
    assert.equal(await login(dPoor, true), 401, "чужая подпись не попадает в журнал");
    broken = true;
    assert.equal(await login(dRich), 200, "сбой журнала не мешает входу");
    const s = await log.stats();
    assert.equal(s.logins, 3);
    assert.equal(s.wallets, 2);
    assert.equal(s.allowedShare, 2 / 3);
    assert.deepEqual(s.newWallets, { day: 2, week: 2, month: 2 });
    assert.equal(s.days.length, 30);
    assert.equal(s.days.at(-1).logins, 3);
    assert.equal(s.top.find((w) => w.wallet === rich).logins, 2);
    assert.equal(s.top.find((w) => w.wallet === poor).allowed, false);
  } finally { srv.close(); }
});
