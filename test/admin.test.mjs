// Администратор: проверка описания токена, список токенов и права на /api/admin/*. Сеть не нужна.
import { test } from "node:test";
import assert from "node:assert/strict";
import { createServer, request } from "node:http";
import { mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { readRegistry, mergeTokens, parseToken, addToken, setVisible, removeToken } from "../src/registry.mjs";
import { adminList, handleAdmin, makeJobs, makeAdder, makeRefreshAll, refreshOrder } from "../src/admin.mjs";
import { loadGateConfig, makeGate } from "../src/gate.mjs";
import { openStore } from "../src/store.mjs";
import { signHash, personalHash, addressOf, mul, G } from "../src/evm-sig.mjs";

const tmp = () => mkdtempSync(join(tmpdir(), "baleen-admin-"));
const base = { main: { symbol: "MAIN", name: "Main", address: "0x" + "1".repeat(40), public: true } };
const good = { key: "newone", chain: "robinhood", symbol: "NEW", name: "New token", address: "0x" + "A".repeat(40), decimals: 18, supply: 1e9, poolId: "0x" + "b".repeat(64), startBlock: 100 };

test("описание токена: лишние поля отбрасываются, разметка и неверные адреса не проходят", () => {
  const { token } = parseToken({ ...good, public: true, extra: 1 });
  assert.deepEqual(Object.keys(token).sort(), ["address", "decimals", "name", "poolId", "startBlock", "supply", "symbol"]);
  assert.equal(token.address, "0x" + "a".repeat(40));
  for (const bad of [{ symbol: "<img>" }, { name: 'a"b' }, { key: "constructor" }, { key: "a b" }, { address: "0x12" }, { poolId: "" }, { startBlock: 0 }, { decimals: -1 }, { supply: 0 }, { curve: "0x" + "c".repeat(40) },
    { chain: "solana", address: "3RkzUvj17tpcFrWYatMCALtv6LWgALZqJiszDCwpen49", quotes: { x: { name: "q", geckoPool: "../../a" } } }])
    assert.throws(() => parseToken({ ...good, ...bad }), JSON.stringify(bad));
});

test("добавленный токен скрыт; удаляется только он и только с подтверждением", () => {
  const file = join(tmp(), "tokens-admin.json");
  addToken(file, base, good);
  let all = mergeTokens(base, readRegistry(file));
  assert.deepEqual([all.main.public, all.newone.public, all.newone.added], [true, false, true]);
  assert.throws(() => addToken(file, base, good), /already taken/);
  assert.throws(() => addToken(file, base, { ...good, key: "other" }), /already in the list/);
  setVisible(file, base, "main", false);
  setVisible(file, base, "newone", true);
  all = mergeTokens(base, readRegistry(file));
  assert.deepEqual([all.main.public, all.newone.public], [false, true]);
  assert.throws(() => removeToken(file, "nope", "nope", base), /no such token/);
  assert.throws(() => removeToken(file, "main", "да", base), /enter the token key/);
  assert.throws(() => removeToken(file, "newone", "да"), /enter the token key/);
  removeToken(file, "newone", "newone");
  assert.ok(!Object.hasOwn(mergeTokens(base, readRegistry(file)), "newone"));
  /* в базе остался расчёт: вернуть можно только с теми же настройками */
  assert.throws(() => addToken(file, base, { ...good, startBlock: 200 }, () => true), /other settings/);
  addToken(file, base, good, () => true);
});

test("токен из config/tokens.json удаляется пометкой в реестре, файл конфига не меняется", () => {
  const file = join(tmp(), "tokens-admin.json"), before = JSON.stringify(base);
  setVisible(file, base, "main", true);
  removeToken(file, "main", "main", base);
  const r = readRegistry(file);
  assert.ok(!Object.hasOwn(mergeTokens(base, r), "main"));
  assert.deepEqual([r.deleted.main, r.removed.main.address, Object.hasOwn(r.visible, "main")], [true, base.main.address, false]);
  assert.throws(() => removeToken(file, "main", "main", base), /no such token/);
  assert.equal(JSON.stringify(base), before);
  /* тот же адрес можно добавить заново: ключ свободен */
  addToken(file, base, { ...good, key: "main", address: base.main.address });
  assert.equal(mergeTokens(base, readRegistry(file)).main.added, true);
});

test("«Обновить все»: порядок — крупнейшая позиция, избранные, остальные", () => {
  const keys = ["a", "b", "c", "d", "e"];
  assert.deepEqual(refreshOrder(keys, { c: 50, d: 700, a: 0 }, ["e", "zzz", "d", "b"]), ["d", "e", "b", "a", "c"]);
  assert.deepEqual(refreshOrder(keys, {}, []), keys, "без позиций и избранного — как в списке");
  assert.deepEqual(refreshOrder(["x"], { x: 5 }, ["x"]), ["x"]);
});

test("«Обновить все»: по одному в этом порядке, непосчитанные пропускаются, ошибка не останавливает, повторный запуск отклонён", async () => {
  const addr = (c) => "0x" + c.repeat(40), toks = { a: { address: addr("a") }, b: { address: addr("b") }, c: { address: addr("c") }, n: { address: addr("d") } };
  const ran = [];
  let release;
  const gate = new Promise((r) => { release = r; });
  const jobs = { start: async (k) => { ran.push(k); if (k === "a") await gate; if (k === "b") throw new Error("boom"); } };
  const store = { cursor: async (a) => (a === addr("d") ? null : 1) };
  const ra = makeRefreshAll({ jobs, tokens: () => toks, store, lists: async () => ({ addrs: [], favs: ["c"] }) });
  const st = await ra.start("0xadmin");
  assert.deepEqual([st.running, st.total], [true, 3]);
  await assert.rejects(ra.start("0xadmin"), /already running/);
  release();
  for (let i = 0; i < 50 && ra.state().running; i++) await new Promise((r) => setTimeout(r, 5));
  assert.deepEqual(ran, ["c", "a", "b"]);
  assert.deepEqual([ra.state().running, ra.state().done, ra.state().failed.map((f) => f.key)], [false, 3, ["b"]]);
});

test("адреса администраторов: нет файла или он испорчен — администраторов нет", () => {
  const file = join(tmp(), "admin.json"), list = adminList(file);
  assert.equal(list().size, 0);
  writeFileSync(file, "{");
  assert.equal(list().size, 0);
  writeFileSync(file, JSON.stringify({ admins: ["0xABC"] }));
  assert.deepEqual([...list()], ["0xabc"]);
});

test("расчёт токена не запускается дважды и помнит ошибку", async () => {
  let runs = 0, fail;
  const jobs = makeJobs(() => { runs++; return new Promise((_, rej) => { fail = rej; }); });
  const a = jobs.start("x"), b = jobs.start("x");
  assert.equal(a, b);
  await new Promise((r) => setImmediate(r)); // задача сначала заводит строку в журнале
  assert.deepEqual([runs, jobs.state("x").running], [1, true]);
  fail(new Error("узел недоступен"));
  await assert.rejects(a);
  assert.deepEqual([jobs.state("x").running, jobs.state("x").error], [false, "узел недоступен"]);
});

test("/api/admin: без входа 401, чужой кошелёк 403, администратор без токенов проходит, чужой сайт — нет", async () => {
  const dir = tmp(), dAdmin = 0x1234n * 0x9e3779b97f4a7c15n, dUser = 0x5678n * 0x9e3779b97f4a7c15n;
  const adminFile = join(dir, "admin.json"), registryFile = join(dir, "tokens-admin.json");
  writeFileSync(adminFile, JSON.stringify({ admins: [addressOf(mul(G, dAdmin))] }));
  const store = openStore(join(dir, "db.sqlite"));
  const gate = makeGate(loadGateConfig(fileURLToPath(new URL("../config/gate.json", import.meta.url))), { secret: "t", admins: adminList(adminFile), balanceOf: async () => 0n });
  const devRuns = [];
  const ctx = { gate, isAdmin: gate.isAdmin, tokens: () => mergeTokens(base, readRegistry(registryFile)), base: () => base, registryFile, store, jobs: makeJobs(async () => ({})),
    devJobs: makeJobs(async (key) => { devRuns.push(key); return {}; }, { kindOf: async () => "dev" }),
    adder: makeAdder(async (address) => { const { key, ...token } = good; return { token: { ...token, address }, notes: [] }; }) };
  const send = (res, code, body) => { res.writeHead(code, { "content-type": "application/json" }); res.end(JSON.stringify(body)); };
  const srv = createServer(async (req, res) => {
    const u = new URL(req.url, "http://x");
    if (await gate.handle(req, res, u)) return;
    if (await handleAdmin(req, res, u, ctx, send)) return;
    const deny = await gate.check(req, u.pathname, u.searchParams.get("key"));
    send(res, deny ? deny.code : 200, deny ? deny.body : {});
  });
  await new Promise((r) => srv.listen(0, "127.0.0.1", r));
  const port = srv.address().port;
  /* node:http, а не fetch: нужен свой заголовок Origin */
  const call = (path, { cookie = "", body, headers = {} } = {}) => new Promise((resolve, reject) => {
    const r = request({ port, host: "127.0.0.1", path, method: body ? "POST" : "GET", headers: { cookie, ...(body ? { "content-type": "application/json" } : {}), ...headers } }, (res) => {
      let data = "";
      res.on("data", (c) => { data += c; });
      res.on("end", () => resolve({ code: res.statusCode, body: JSON.parse(data), cookies: res.headers["set-cookie"] ?? [] }));
    });
    r.on("error", reject);
    r.end(body ? JSON.stringify(body) : undefined);
  });
  const jar = (list) => list.map((c) => c.split(";")[0]).join("; ");
  const login = async (d) => {
    const address = addressOf(mul(G, d)), n = await call("/api/gate/nonce", { body: { address } });
    const res = await call("/api/gate/login", { cookie: jar(n.cookies), body: { address, signature: signHash(personalHash(n.body.message), d, 0x9e3779b97f4a7c15n * 99n) } });
    return jar(res.cookies.filter((c) => c.startsWith("bln_s=")));
  };
  try {
    assert.equal((await call("/api/admin/state")).code, 401);
    const user = await login(dUser), admin = await login(dAdmin);
    /* кнопка «Get API Key» ведёт в админку только по этому признаку */
    assert.equal((await call("/api/gate", { cookie: admin })).body.admin, true);
    assert.equal((await call("/api/gate", { cookie: user })).body.admin, false);
    assert.equal((await call("/api/admin/state", { cookie: user })).code, 403);
    assert.equal((await call("/api/admin/add", { cookie: user, body: good })).code, 403);
    assert.equal((await call("/api/admin/state", { cookie: admin })).code, 200);
    assert.equal((await call("/api/admin/add", { cookie: admin, body: good, headers: { origin: "https://evil.example" } })).code, 403);
    assert.equal((await call("/api/admin/add", { cookie: admin, body: good, headers: { "content-type": "text/plain" } })).code, 403);
    assert.equal(Object.keys(readRegistry(registryFile).added).length, 0);
    assert.equal((await call("/api/admin/add", { cookie: admin, body: { address: good.address }, headers: { origin: "http://127.0.0.1:" + port } })).code, 200);
    await new Promise((r) => setImmediate(r));
    assert.deepEqual(Object.keys(readRegistry(registryFile).added), ["new"], "ключ берётся из символа");
    const early = await call("/api/admin/visible", { cookie: admin, body: { key: "new", visible: true } });
    assert.equal(early.code, 400, "непосчитанный токен на главную не выводится");
    assert.equal((await call("/api/refresh", { cookie: admin })).code, 200, "администратору порог по токену не нужен");
    assert.equal((await call("/api/refresh", { cookie: user })).code, 403);
    /* анализ создателя: только администратор и только у посчитанного токена */
    const origin = { origin: "http://127.0.0.1:" + port };
    assert.equal((await call("/api/admin/dev-audit", { cookie: user, body: { key: "new" }, headers: origin })).code, 403);
    const notBuilt = await call("/api/admin/dev-audit", { cookie: admin, body: { key: "new" }, headers: origin });
    assert.equal(notBuilt.code, 400);
    assert.match(notBuilt.body.error, /compute the token first/);
    assert.equal((await call("/api/admin/dev-audit", { cookie: admin, body: { key: "nope" }, headers: origin })).code, 400);
    assert.deepEqual(devRuns, []);
    const st = await call("/api/admin/state", { cookie: admin });
    assert.ok(st.body.tokens.every((t) => t.dev && "saved" in t.dev), "в карточке токена есть состояние анализа dev");
    writeFileSync(adminFile, JSON.stringify({ admins: [] }));
    assert.equal((await call("/api/admin/state", { cookie: admin })).code, 403, "отозванный администратор теряет доступ сразу");
  } finally { srv.close(); store.db.close(); }
});
