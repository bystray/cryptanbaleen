// Метки кошельков: правила полей, личные метки, открытые метки администратора. Без сети и базы.
import { test } from "node:test";
import assert from "node:assert/strict";
import { createServer } from "node:http";
import { fileURLToPath } from "node:url";
import { signHash, personalHash, addressOf, mul, G } from "../src/evm-sig.mjs";
import { loadGateConfig, makeGate } from "../src/gate.mjs";
import { cleanLabel, cleanLink, makeMemoryLabelBook, handleLabels, MAX_LABELS } from "../src/wallet-labels.mjs";

const A = "0x" + "a".repeat(40), B = "0x" + "b".repeat(40), SOL = "3RkzUvj17tpcFrWYatMCALtv6LWgALZqJiszDCwpen49";
const tokens = { offrouter: {}, pacc: {} };

test("поля метки: название обязательно, текст чистится, категория и токен из списка", () => {
  const ok = cleanLabel({ wallet: A.toUpperCase().replace("0X", "0x"), name: "  Ли\nтос   кит ", category: "friend", note: "  одна\r\n\r\n\r\n\r\nдве \u0007 ", link: "", token: "pacc" }, { tokens });
  assert.deepEqual(ok, { wallet: A, token: "pacc", name: "Ли тос кит", category: "friend", note: "одна\n\nдве", link: "", profile: "", public: false });
  assert.equal(cleanLabel({ wallet: SOL, name: "x" }, { tokens }).category, "other");
  assert.equal(cleanLabel({ wallet: SOL, name: "x", token: "" }, { tokens }).token, null);
  for (const [bad, re] of [[{ wallet: "мусор", name: "x" }, /адрес/], [{ wallet: A, name: "  " }, /название/], [{ wallet: A, name: "x".repeat(41) }, /название/],
    [{ wallet: A, name: "x", category: "king" }, /категория/], [{ wallet: A, name: "x", token: "нет" }, /токен/], [{ wallet: A, name: "x", note: "x".repeat(501) }, /заметка/]]) {
    assert.throws(() => cleanLabel(bad, { tokens }), re, JSON.stringify(bad).slice(0, 40));
  }
});

test("ссылка-основание: только https без логина", () => {
  assert.equal(cleanLink(""), "");
  assert.equal(cleanLink(" https://x.com/a?b=1 "), "https://x.com/a?b=1");
  for (const bad of ["http://x.com", "javascript:alert(1)", "https://user:pw@x.com", "x.com", "https://x.com/" + "a".repeat(300)]) assert.throws(() => cleanLink(bad), /ссылка/, bad.slice(0, 30));
});

test("открытая метка: только администратор; «Мой» не открывается; «Подозрительный» — только со ссылкой", () => {
  const base = { wallet: A, name: "x", public: true };
  assert.throws(() => cleanLabel(base, { tokens }), (e) => e.code === 403);
  assert.equal(cleanLabel(base, { tokens, admin: true }).public, true);
  assert.throws(() => cleanLabel({ ...base, category: "mine" }, { tokens, admin: true }), /свой кошелёк/);
  assert.throws(() => cleanLabel({ ...base, category: "suspect" }, { tokens, admin: true }), /ссылка-основание/);
  assert.equal(cleanLabel({ ...base, category: "suspect", link: "https://x.com/proof" }, { tokens, admin: true }).public, true);
  assert.equal(cleanLabel({ wallet: A, name: "x", category: "suspect", public: false }, { tokens }).public, false, "личная метка без ссылки допустима");
  assert.throws(() => cleanLabel({ ...base, category: "profile" }, { tokens, admin: true }), /ссылка на профиль/);
  assert.equal(cleanLabel({ ...base, category: "profile", link: "https://fomo.family/u/x" }, { tokens, admin: true }).category, "profile");
  assert.equal(cleanLabel({ wallet: A, name: "x", category: "profile" }, { tokens }).category, "profile", "личная метка профиля без ссылки допустима");
});

test("/api/me/labels: личные метки у каждого свои, открывает только администратор, видят открытые только вошедшие", async () => {
  const g = loadGateConfig(fileURLToPath(new URL("../config/gate.json", import.meta.url)));
  const adminAddr = addressOf(mul(G, 0x99n));
  const gate = makeGate(g, { secret: "test", balanceOf: async () => 0n, admins: () => new Set([adminAddr]) });
  const book = makeMemoryLabelBook();
  const json = (res, code, body) => { res.writeHead(code, { "content-type": "application/json" }); res.end(JSON.stringify(body)); };
  const srv = createServer(async (req, res) => {
    const u = new URL(req.url, "http://x");
    if (await gate.handle(req, res, u)) return;
    if (await handleLabels(req, res, u, { session: gate.session, isAdmin: gate.isAdmin, book, tokens: () => tokens }, json)) return;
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
    };
    return { call, signIn };
  };
  try {
    const anon = client(), u1 = client(), u2 = client(), adm = client();
    assert.equal((await anon.call("/api/me/labels")).code, 401, "без входа ничего");
    await u1.signIn(0x1234567n); await u2.signIn(0x7654321n); await adm.signIn(0x99n);

    const mine = await u1.call("/api/me/labels", "PUT", { wallet: A, name: "Мой друг", category: "friend", note: "заметка" });
    assert.equal(mine.code, 200);
    assert.equal(mine.body.label.public, false);
    assert.deepEqual((await u2.call("/api/me/labels")).body.own, [], "чужие личные метки не видны");
    assert.deepEqual((await u2.call("/api/me/labels")).body.shared, []);
    const edit = await u1.call("/api/me/labels", "PUT", { wallet: A, name: "Друг", category: "friend" });
    assert.equal((await u1.call("/api/me/labels")).body.own.length, 1, "та же метка на адрес и токен обновляется, а не дублируется");
    assert.equal(edit.body.label.name, "Друг");
    await u1.call("/api/me/labels", "PUT", { wallet: A, token: "pacc", name: "Для PACC" });
    assert.equal((await u1.call("/api/me/labels")).body.own.length, 2, "метка на токен отдельная");

    assert.equal((await u1.call("/api/me/labels", "PUT", { wallet: B, name: "x", public: true })).code, 403, "обычный пользователь открыть не может");
    assert.equal((await u1.call("/api/me/labels", "DELETE", { wallet: B, public: true })).code, 403);

    const shared = await adm.call("/api/me/labels", "PUT", { wallet: B, name: "Команда", category: "team", public: true });
    assert.equal(shared.code, 200);
    assert.equal((await adm.call("/api/me/labels")).body.admin, true);
    const seen = (await u2.call("/api/me/labels")).body;
    assert.deepEqual(seen.shared.map((l) => [l.wallet, l.name, l.public]), [[B, "Команда", true]], "открытую видят вошедшие");
    assert.deepEqual(seen.own, []);
    assert.equal((await adm.call("/api/me/labels")).body.shared.length, 0, "своя открытая лежит в own, а не в чужих");
    assert.equal((await u2.call("/api/me/labels", "PUT", { wallet: B, name: "Моё имя" })).code, 200, "личная метка на тот же адрес возможна рядом с открытой");
    assert.equal((await adm.call("/api/me/labels", "PUT", { wallet: B, name: "Ещё", public: true })).code, 200, "свою открытую метку администратор меняет");

    assert.equal((await u1.call("/api/me/labels", "DELETE", { wallet: B })).code, 404, "чужую открытую обычный пользователь не снимет");
    assert.equal((await adm.call("/api/me/labels", "DELETE", { wallet: B, public: true })).body.removed, true);
    assert.deepEqual((await u1.call("/api/me/labels")).body.shared, []);
    assert.equal((await u1.call("/api/me/labels", "DELETE", { wallet: A })).body.removed, true);
    assert.equal((await u1.call("/api/me/labels", "PUT", { wallet: A, name: "" })).code, 400);
    assert.equal((await u1.call("/api/me/labels", "PATCH", {})).code, 405);

    for (let i = 0; i < MAX_LABELS; i++) await u2.call("/api/me/labels", "PUT", { wallet: "0x" + String(i + 1).padStart(40, "0"), name: "n" + i });
    assert.equal((await u2.call("/api/me/labels", "PUT", { wallet: "0x" + "9".repeat(40), name: "лишняя" })).code, 400, "лимит меток");
    assert.equal((await u2.call("/api/me/labels", "PUT", { wallet: "0x" + "1".padStart(40, "0"), name: "правка при полном списке" })).code, 200, "существующую метку править можно");
  } finally { srv.close(); }
});

test("две открытые метки на один адрес: вторая отклоняется, пока первую не сняли", async () => {
  const book = makeMemoryLabelBook(), label = { wallet: A, token: null, name: "x", category: "team", note: "", link: "", public: true };
  await book.save("0x1", label, { max: 5 });
  await assert.rejects(book.save("0x2", { ...label, name: "y" }, { max: 5 }), (e) => e.code === 409);
  await book.save("0x1", { ...label, name: "z" }, { max: 5 }); // тот же автор правит свою
  assert.equal(await book.removeOpen(A, null), true);
  await book.save("0x2", { ...label, name: "y" }, { max: 5 });
});
