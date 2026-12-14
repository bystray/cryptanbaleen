// Кэш файлов страницы: ETag и ответ 304. Настоящий http-сервер на случайном порту.
import { test } from "node:test";
import assert from "node:assert/strict";
import { createServer } from "node:http";
import { sendStatic, etagOf, fresh } from "../src/static.mjs";

test("свежая копия получает 304 без тела, изменённый файл — 200 с новым ETag", async () => {
  let body = Buffer.from("first");
  const server = createServer((req, res) => sendStatic(req, res, body, "text/javascript; charset=utf-8"));
  await new Promise((done) => server.listen(0, "127.0.0.1", done));
  const url = "http://127.0.0.1:" + server.address().port + "/a.js";
  try {
    const first = await fetch(url), etag = first.headers.get("etag");
    assert.equal(first.status, 200);
    assert.equal(await first.text(), "first");
    assert.equal(first.headers.get("cache-control"), "no-cache");

    const again = await fetch(url, { headers: { "if-none-match": etag } });
    assert.equal(again.status, 304);
    assert.equal(await again.text(), "");
    assert.equal(again.headers.get("etag"), etag);

    body = Buffer.from("second");
    const changed = await fetch(url, { headers: { "if-none-match": etag } });
    assert.equal(changed.status, 200);
    assert.equal(await changed.text(), "second");
    assert.notEqual(changed.headers.get("etag"), etag);
  } finally {
    server.closeAllConnections();
    server.close();
  }
});

test("If-None-Match: список меток и метка без W/", () => {
  const etag = etagOf("x");
  assert.ok(fresh('"other", ' + etag, etag));
  assert.ok(fresh(etag.slice(2), etag));
  assert.ok(!fresh('"other"', etag));
  assert.ok(!fresh(undefined, etag));
});
