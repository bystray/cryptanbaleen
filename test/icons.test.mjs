// Иконки токенов: что принимается, что отбрасывается и что картинка скачивается один раз. Без сети.
import test from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, rmSync, writeFileSync, readdirSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { makeIcons, imageKind, allowedUrl } from "../src/icons.mjs";

const PNG = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 1, 2, 3]);
const TOKEN = { chain: "robinhood", address: "0x" + "a".repeat(40) };
const URL_OK = "https://coin-images.coingecko.com/coins/images/1/large/logo.png";

/** Подмена fetch: сначала сведения о токене, потом сама картинка. */
function fake(url, body = PNG) {
  const calls = [];
  const get = async (u) => {
    calls.push(u);
    return u.startsWith("https://api.geckoterminal.com/") ? Response.json({ data: { attributes: { image_url: url } } }) : new Response(body);
  };
  return { get, calls };
}
function dir(t) {
  const d = mkdtempSync(join(tmpdir(), "icons-"));
  t.after(() => rmSync(d, { recursive: true, force: true }));
  return d;
}

test("вид картинки определяется по содержимому, SVG не принимается", () => {
  assert.equal(imageKind(PNG), "png");
  assert.equal(imageKind(Buffer.from([0xff, 0xd8, 0xff, 0xe0])), "jpg");
  assert.equal(imageKind(Buffer.from("RIFF0000WEBPVP8 ")), "webp");
  assert.equal(imageKind(Buffer.from("<svg xmlns='http://www.w3.org/2000/svg'/>")), null);
});

test("картинки берутся только с доменов GeckoTerminal, CoinGecko и DexScreener по https", () => {
  assert.equal(allowedUrl(URL_OK), true);
  assert.equal(allowedUrl("https://cdn.dexscreener.com/cms/images/abc?width=800"), true);
  for (const bad of ["http://assets.geckoterminal.com/a", "https://127.0.0.1/a", "https://assets.geckoterminal.com.evil.test/a",
    "https://assets.geckoterminal.com:8443/a", "missing.png", null]) assert.equal(allowedUrl(bad), false, String(bad));
});

test("картинка скачивается один раз и переживает перезапуск", async (t) => {
  const d = dir(t), net = fake(URL_OK), icon = makeIcons(d, net);
  const [a, b] = await Promise.all([icon(TOKEN), icon(TOKEN)]);
  assert.equal(a.type, "image/png");
  assert.deepEqual(b.body, PNG);
  await makeIcons(d, net)(TOKEN);
  assert.equal(net.calls.length, 2);
  assert.deepEqual(readdirSync(d), [TOKEN.address + ".png"]);
});

test("чужой адрес, не картинка и слишком большой файл не сохраняются; повтор не раньше чем через час", async (t) => {
  for (const [url, body] of [["https://example.com/a.png", PNG], [URL_OK, Buffer.from("<svg/>")], [URL_OK, Buffer.concat([PNG, Buffer.alloc(1024 * 1024)])]]) {
    const d = dir(t), net = fake(url, body);
    let time = 0;
    const icon = makeIcons(d, { get: net.get, now: () => time });
    t.mock.method(console, "warn", () => {});
    assert.equal(await icon(TOKEN), null);
    const asked = net.calls.length;
    time = 3_599_000;
    assert.equal(await icon(TOKEN), null);
    assert.equal(net.calls.length, asked);
    time = 3_600_001;
    await icon(TOKEN);
    assert.ok(net.calls.length > asked);
    assert.deepEqual(readdirSync(d), []);
    t.mock.restoreAll();
  }
});

test("файл, положенный вручную, отдаётся без обращения в сеть", async (t) => {
  const d = dir(t), net = fake(URL_OK);
  writeFileSync(join(d, TOKEN.address + ".png"), PNG);
  assert.equal((await makeIcons(d, net)(TOKEN)).type, "image/png");
  assert.equal(net.calls.length, 0);
});

test("нет картинки у GeckoTerminal — берётся с DexScreener, только от пары этого токена в его сети", async (t) => {
  const good = "https://cdn.dexscreener.com/cms/images/good";
  const pair = (chainId, address, name) => ({ chainId, baseToken: { address }, info: { imageUrl: "https://cdn.dexscreener.com/cms/images/" + name } });
  const calls = [];
  const get = async (u) => {
    calls.push(u);
    if (u.startsWith("https://api.geckoterminal.com/")) return Response.json({ data: { attributes: { image_url: null } } });
    if (u.startsWith("https://api.dexscreener.com/")) return Response.json({ pairs: [
      pair("ethereum", TOKEN.address, "other-chain"), pair("robinhood", "0x" + "b".repeat(40), "other-token"),
      pair("robinhood", "0x" + "A".repeat(40), "good")] });
    return new Response(PNG);
  };
  assert.equal((await makeIcons(dir(t), { get })(TOKEN)).type, "image/png");
  assert.equal(calls.at(-1), good);
});

test("токена нет на GeckoTerminal и пар на DexScreener — картинки нет", async (t) => {
  const d = dir(t);
  const get = async (u) => u.startsWith("https://api.geckoterminal.com/") ? new Response("", { status: 404 }) : Response.json({ pairs: null });
  assert.equal(await makeIcons(d, { get })(TOKEN), null);
  assert.deepEqual(readdirSync(d), []);
});
