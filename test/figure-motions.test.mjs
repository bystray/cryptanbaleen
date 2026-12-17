// Движения фигур: книга версий и адреса /api/figures/motions и /api/admin/figures/motions. Без сети, файл во временной папке.
import { test } from "node:test";
import assert from "node:assert/strict";
import { createServer } from "node:http";
import { mkdtempSync, readFileSync, writeFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { makeMotionBook, handleFigureMotions, KEEP_VERSIONS } from "../src/figure-motions.mjs";
import { defaultMotions } from "../server/public/figures/registry.js";

const tmp = () => mkdtempSync(join(tmpdir(), "motions-"));
const draft = (angle, speed = 1) => ({ tail: { angle, speed } });

test("пока ничего не опубликовано, сайт получает значения по умолчанию, версия 0", () => {
  const b = makeMotionBook();
  assert.equal(b.published().v, 0);
  assert.deepEqual(b.published().values, defaultMotions());
  assert.equal(b.draft(), null);
  assert.deepEqual(b.versions(), []);
});

test("черновик → публикация → откат: версии растут, откат — новая версия, черновик после публикации снимается", () => {
  const b = makeMotionBook(null, { now: () => "2026-12-17T10:00:00.000Z" });
  assert.throws(() => b.publish(), (e) => e.code === 409, "нечего публиковать");
  b.saveDraft(draft(20));
  assert.equal(b.published().v, 0, "черновик на сайт не попадает");
  assert.equal(b.publish("wider tail"), 1);
  assert.equal(b.draft(), null);
  assert.equal(b.published().values.tail.angle, 20);
  b.saveDraft(draft(20));
  assert.throws(() => b.publish(), (e) => e.code === 409, "черновик равен опубликованному");
  b.saveDraft(draft(8, 2));
  assert.equal(b.publish(), 2);
  assert.equal(b.rollback(1), 3);
  assert.deepEqual(b.published().values.tail, { angle: 20, speed: 1 });
  assert.deepEqual(b.versions().map((x) => [x.v, x.note]), [[3, "rollback to v1"], [2, ""], [1, "wider tail"]]);
  assert.throws(() => b.rollback(99), (e) => e.code === 404);
});

test("хранится файлом: перезапуск не теряет версии и черновик; битый файл не роняет сервер; запись целиком", () => {
  const dir = tmp(), file = join(dir, "m.json");
  try {
    const a = makeMotionBook(file);
    a.saveDraft(draft(15));
    a.publish("one");
    a.saveDraft(draft(9));
    const b = makeMotionBook(file);
    assert.equal(b.published().v, 1);
    assert.equal(b.published().values.tail.angle, 15);
    assert.equal(b.draft().tail.angle, 9);
    writeFileSync(file, "{ не json");
    const c = makeMotionBook(file);
    assert.equal(c.published().v, 0);
    c.saveDraft(draft(5));
    assert.equal(JSON.parse(readFileSync(file, "utf8")).draft.tail.angle, 5, "после порчи файл переписывается");
  } finally { rmSync(dir, { recursive: true, force: true }); }
});

test("в истории не больше KEEP_VERSIONS версий, номера не повторяются", () => {
  const b = makeMotionBook();
  for (let i = 1; i <= KEEP_VERSIONS + 5; i++) { b.saveDraft(draft(i % 40 + 0.5)); b.publish(); }
  const v = b.versions();
  assert.equal(v.length, KEEP_VERSIONS);
  assert.equal(v[0].v, KEEP_VERSIONS + 5);
});

async function withServer(book, fn) {
  const json = (res, code, body) => { res.writeHead(code, { "content-type": "application/json" }); res.end(JSON.stringify(body)); };
  const srv = createServer(async (req, res) => {
    const u = new URL(req.url, "http://x");
    const who = req.headers["x-user"] || null;
    if (!(await handleFigureMotions(req, res, u, { session: () => who, isAdmin: () => who === "admin", book }, json))) json(res, 404, { error: "no" });
  });
  await new Promise((r) => srv.listen(0, "127.0.0.1", r));
  const base = "http://127.0.0.1:" + srv.address().port;
  const call = async (path, { method = "GET", user, body, type = "application/json" } = {}) => {
    const r = await fetch(base + path, { method, headers: { ...(user ? { "x-user": user } : {}), ...(body ? { "content-type": type } : {}) }, body: body ? JSON.stringify(body) : undefined });
    return [r.status, await r.json()];
  };
  try { await fn(call); } finally { srv.close(); }
}

test("публичный адрес отдаёт только опубликованное и только GET", async () => {
  const b = makeMotionBook();
  await withServer(b, async (call) => {
    let [st, j] = await call("/api/figures/motions");
    assert.deepEqual([st, j.version], [200, 0]);
    b.saveDraft(draft(30));
    [st, j] = await call("/api/figures/motions");
    assert.equal(j.values.tail.angle, 13, "черновик не виден");
    b.publish();
    [st, j] = await call("/api/figures/motions");
    assert.deepEqual([j.version, j.values.tail.angle], [1, 30]);
    assert.ok(!("draft" in j) && !("versions" in j));
    assert.equal((await call("/api/figures/motions", { method: "POST", body: {} }))[0], 405);
  });
});

test("админский адрес: без входа 401, не админ 403, чужой сайт 403, мусор 400, всё честно 200", async () => {
  const b = makeMotionBook();
  await withServer(b, async (call) => {
    const A = "/api/admin/figures/motions";
    assert.equal((await call(A))[0], 401);
    assert.equal((await call(A, { user: "0xabc" }))[0], 403);
    assert.equal((await call(A, { user: "0xabc", method: "POST", body: { action: "publish" } }))[0], 403);
    assert.equal((await call(A, { user: "admin", method: "POST", body: { action: "draft", values: draft(10) }, type: "text/plain" }))[0], 403, "не JSON-запрос со страницы");
    let [st, j] = await call(A, { user: "admin" });
    assert.equal(st, 200);
    assert.ok(j.motions.tail.params.angle && j.defaults.tail && j.published.v === 0 && j.draft === null);
    assert.equal((await call(A, { user: "admin", method: "POST", body: { action: "draft", values: { tail: { angle: 999 } } } }))[0], 400);
    assert.equal((await call(A, { user: "admin", method: "POST", body: { action: "draft", values: { zzz: {} } } }))[0], 400);
    assert.equal((await call(A, { user: "admin", method: "POST", body: { action: "nope" } }))[0], 400);
    assert.equal((await call(A, { user: "admin", method: "POST", body: { action: "publish" } }))[0], 409);
    [st, j] = await call(A, { user: "admin", method: "POST", body: { action: "draft", values: draft(22, 1.5) } });
    assert.deepEqual([st, j.draft.tail.angle, j.published.v], [200, 22, 0]);
    [st, j] = await call(A, { user: "admin", method: "POST", body: { action: "publish", note: "  bigger\n tail " } });
    assert.deepEqual([st, j.published.v, j.published.note, j.draft], [200, 1, "bigger tail", null]);
    [st, j] = await call(A, { user: "admin", method: "POST", body: { action: "rollback", version: 7 } });
    assert.equal(st, 404);
    [st, j] = await call(A, { user: "admin", method: "POST", body: { action: "rollback", version: "x" } });
    assert.equal(st, 400);
    [st, j] = await call(A, { user: "admin", method: "POST", body: { action: "draft", values: draft(5) } });
    [st, j] = await call(A, { user: "admin", method: "POST", body: { action: "discard" } });
    assert.deepEqual([st, j.draft], [200, null]);
    assert.equal((await call(A, { user: "admin", method: "DELETE" }))[0], 405);
  });
});
