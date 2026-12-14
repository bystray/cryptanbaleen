// Хранилище в Postgres против SQLite на записанном расчёте OffRouter: те же строки, те же ответы страниц,
// перенос, сверка, двойная запись и настройки продукта. Нужна пустая база, которую тест может портить:
//   BALEEN_TEST_PG_URL=postgres://postgres@127.0.0.1:55432/baleen_test npm test
// Без переменной тесты пропускаются. Схема baleen в этой базе удаляется и создаётся заново.
import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { copyFileSync, mkdtempSync, readdirSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { blockClock, runStream, newState, exportRows, stateFromRows } from "../src/stream.mjs";
import { openStore } from "../src/store.mjs";
import { openPgStore, dualStore } from "../src/pg-store.mjs";
import { copySqliteToPg, compareStores } from "../src/pg-copy.mjs";
import { loadConfig, tokenView, bayView, tradesView, walletView, candlesView, candleDealsView, bayTradersView } from "../src/service.mjs";
import { OFFROUTER, fixtureRate } from "./offrouter-setup.mjs";
import { replay } from "./replay.mjs";

const URL_ = process.env.BALEEN_TEST_PG_URL;
const skip = URL_ ? false : "нет BALEEN_TEST_PG_URL";
const fx = (f) => fileURLToPath(new URL("../fixtures/" + f, import.meta.url));
const tmp = mkdtempSync(join(tmpdir(), "baleen-pg-"));
const { START, HEAD, cfg } = OFFROUTER;
const T = loadConfig().tokens.offrouter; // описание токена, как его видит сервис

async function compute(from, to, st = newState()) {
  const c = replay(fx("offrouter-rpc.json.gz"));
  const anchors = join(tmp, "anchors.json");
  copyFileSync(fx("block-anchors-robinhood.json"), anchors);
  const clock = await blockClock(c, { from: START - 100_000, to: HEAD, step: 50_000, cachePath: anchors });
  await runStream(c, cfg, st, { from, to, rate: fixtureRate(), clock });
  return st;
}
const metaOf = (st) => ({
  codes: [...st.codes.entries()].map(([a, v]) => [a, v ? 1 : 0]), last: st.last,
  ohlc: [...st.ohlc.entries()].sort((a, b) => a[0] - b[0]).map(([h, c]) => [h, ...c]),
  ohlc1m: [...st.ohlc1m.entries()].map(([m, c]) => [m, ...c]), ethusd: 3000.5,
});

let pg, lite, st;
before(async () => {
  if (skip) return;
  pg = openPgStore(URL_);
  await pg.sql`drop schema if exists baleen cascade`;
  assert.deepEqual(await pg.migrate(), readdirSync(fx("../db/migrations")).filter((f) => f.endsWith(".sql")).sort());
  lite = openStore(join(tmp, "a.sqlite"));
  st = await compute(START, HEAD);
});
after(async () => { lite?.close(); await pg?.close(); });

test("двойная запись: обе базы получают одно и то же до последнего знака", { skip }, async () => {
  const dual = dualStore(lite, pg);
  await dual.saveState(T, { rows: exportRows(st, cfg), block: HEAD, links: st.links, meta: metaOf(st) });
  assert.equal(dual.lag.size, 0);
  const res = await compareStores(lite, pg, [T.address]);
  assert.ok(res.ok, JSON.stringify(res.tokens[0].problems));
  assert.equal(res.tokens[0].positions, 2_197);
  assert.equal(await pg.holders(T.address), await lite.holders(T.address));
  assert.equal(await pg.cursor(T.address), HEAD);
});

test("страницы из Postgres отдают то же, что из SQLite", { skip }, async () => {
  const same = async (name, f) => assert.deepEqual(await f(pg), await f(lite), name);
  await same("token", (s) => tokenView("offrouter", s));
  const now = Date.now(); // периоды считаются от часов: обоим хранилищам один и тот же момент
  await same("bay", (s) => bayView("offrouter", s, [], { now }));
  await same("candles", (s) => candlesView("offrouter", s));
  const top = (await lite.loadPositions(T.address)).sort((a, b) => b.remaining - a.remaining).slice(0, 5).map((r) => r.wallet);
  for (const w of [...top, Object.keys(Object.fromEntries(st.links))[0].split("|")[0]]) {
    await same("trades " + w, (s) => tradesView("offrouter", w, s));
    await same("wallet " + w, (s) => walletView("offrouter", w.toUpperCase().replace("0X", "0x"), s));
  }
  const h = (await lite.getMeta(T.address, "ohlc")).at(-2); // предпоследний час: в нём есть сделки
  await same("candle", (s) => candleDealsView("offrouter", h[0], h[0] + 3_600_000, s));
  assert.equal(await tradesView("offrouter", "0x0000000000000000000000000000000000000001", pg), null);
});

test("инкремент через Postgres даёт то же, что полный проход", { skip }, async () => {
  const split = HEAD - 3_000_000;
  const part = await compute(START, split);
  const t2 = { ...T, address: "0x" + "ab".repeat(20), key: "inc" }; // отдельный токен, чтобы не трогать данные других тестов
  await pg.saveState(t2, { rows: exportRows(part, cfg), block: split, links: part.links, meta: {} });
  const loaded = stateFromRows(await pg.loadPositions(t2.address), await pg.cursor(t2.address));
  loaded.codes = part.codes;
  loaded.links = await pg.loadLinks(t2.address);
  await compute(split + 1, HEAD, loaded);
  const full = new Map(exportRows(st, cfg).map((r) => [r.wallet, r]));
  const inc = exportRows(loaded, cfg);
  assert.equal(inc.length, full.size);
  for (const r of inc) {
    const x = full.get(r.wallet);
    assert.ok(x && Math.abs(x.remaining - r.remaining) < 1e-3 && Math.abs(x.realized_usd - r.realized_usd) < 1e-3, "расхождение у " + r.wallet);
  }
});

test("перенос из SQLite: копия совпадает, сверка ловит расхождение, повтор безопасен", { skip }, async () => {
  const src = openStore(join(tmp, "b.sqlite"));
  try {
    const rows = exportRows(st, cfg).slice(0, 300);
    src.saveState(T, { rows, block: HEAD - 1, links: st.links, meta: { last: st.last, venues: ["x"] }, at: "2026-11-30T10:00:00.123Z" });
    const { copied, skipped } = await copySqliteToPg(src, pg, { offrouter: T });
    assert.deepEqual([copied.length, copied[0].positions, skipped.length], [1, 300, 0]);
    let res = await compareStores(src, pg, [T.address]);
    assert.ok(res.ok, JSON.stringify(res.tokens[0].problems)); // строки сверх 300 из прошлого теста удалены заменой
    assert.equal(await pg.cursorAt(T.address), Date.parse("2026-11-30T10:00:00.123Z"));
    await pg.sql`update baleen.positions set realized_usd = realized_usd + 1e-9 where token = ${T.address} and wallet = ${rows[7].wallet}`;
    res = await compareStores(src, pg, [T.address]);
    assert.equal(res.ok, false);
    assert.deepEqual(res.tokens[0].problems.map((p) => [p.wallet, p.column]), [[rows[7].wallet, "realized_usd"]]);
    await copySqliteToPg(src, pg, { offrouter: T });
    assert.ok((await compareStores(src, pg, [T.address])).ok);
    const unknown = await copySqliteToPg(src, pg, {});
    assert.deepEqual(unknown.skipped, [T.address]);
  } finally { src.close(); }
});

test("сбой второй базы не роняет расчёт, а следующая запись её догоняет", { skip }, async () => {
  const src = openStore(join(tmp, "c.sqlite"));
  let fail = true;
  const flaky = { ...pg, saveState: (t, s) => (fail ? Promise.reject(new Error("нет связи")) : pg.saveState(t, s)), close: async () => {} };
  const logs = [];
  const dual = dualStore(src, flaky, { log: (m) => logs.push(m) });
  const rows = exportRows(st, cfg);
  try {
    await dual.saveState(T, { rows: rows.slice(0, 50), block: HEAD, links: new Map(), meta: { last: st.last } });
    assert.equal(src.loadPositions(T.address).length, 50);
    assert.deepEqual([...dual.lag.keys()], [T.address]);
    assert.match(logs[0], /нет связи/);
    fail = false;
    await dual.saveState(T, { rows: rows.slice(0, 60), block: HEAD, links: new Map(), meta: { last: st.last } });
    assert.equal(dual.lag.size, 0);
    assert.equal((await pg.loadPositions(T.address)).length, 60, "запись после сбоя идёт заменой");
  } finally { src.close(); }
});

test("настройки продукта: доступ по токену и администраторы переносятся без дублей", { skip }, async () => {
  const gate = JSON.parse(readFileSync(fileURLToPath(new URL("../config/gate.json", import.meta.url)), "utf8"));
  const admin = "0xB2e9d8d429c426f8D9CCa7935f18E0452315F404";
  await pg.importProduct({ gate, admins: [admin] });
  await pg.importProduct({ gate, admins: [admin] });
  assert.deepEqual(await pg.gateConfig(), gate);
  const users = await pg.sql`select wallet, role from baleen.users`;
  assert.deepEqual(users.map((u) => [u.wallet, u.role]), [[admin.toLowerCase(), "admin"]]);
  const tiers = await pg.sql`select id, min_balance, token_slots from baleen.tiers order by position`;
  assert.deepEqual(tiers.map((t) => [t.id, t.min_balance, t.token_slots]), [["guest", 0, 0], ["holder", gate.threshold, 3]]);
  await pg.syncTokens({ offrouter: { ...T, public: false } });
  assert.equal((await pg.sql`select public from baleen.tokens where address = ${T.address}`)[0].public, false);
});

/* Политики в миграции создаются только там, где есть схема auth (Supabase). Здесь auth.uid() устроена как в Supabase:
   берёт sub из настроек запроса. Тест создаёт роли anon и authenticated, поэтому нужен суперпользователь. */
test("RLS: публичный токен видят все, свой — владелец, настройки — только администратор", { skip }, async () => {
  const { sql } = pg;
  await sql.unsafe(`drop schema if exists baleen cascade;
    create schema if not exists auth;
    create or replace function auth.uid() returns uuid language sql stable as $$ select nullif(current_setting('request.jwt.claim.sub', true), '')::uuid $$;
    do $$ begin
      if not exists (select 1 from pg_roles where rolname = 'anon') then create role anon nologin; end if;
      if not exists (select 1 from pg_roles where rolname = 'authenticated') then create role authenticated nologin; end if;
    end $$;`);
  await pg.migrate();
  const owner = "11111111-1111-1111-1111-111111111111", other = "22222222-2222-2222-2222-222222222222", adm = "33333333-3333-3333-3333-333333333333";
  const pub = { ...T, public: true }, own = { ...T, key: "mine", address: "0x" + "cd".repeat(20), public: false, added: true };
  const rows = exportRows(st, cfg).slice(0, 3);
  await pg.saveState(pub, { rows, block: 1, links: new Map(), meta: { last: { px: 1, at: 2 } } });
  await pg.saveState(own, { rows, block: 1, links: new Map(), meta: { last: { px: 1, at: 2 } } });
  await pg.importProduct({ gate: { token: "0x1", threshold: 5 }, admins: ["0xadm"] });
  await sql`update baleen.users set auth_user_id = ${adm} where wallet = '0xadm'`;
  const [u] = await sql`insert into baleen.users (wallet, auth_user_id) values ('0xowner', ${owner}) returning id`;
  await sql`insert into baleen.users (wallet, auth_user_id) values ('0xother', ${other})`;
  await sql`insert into baleen.user_tokens (user_id, token) values (${u.id}, ${own.address})`;
  const as = (role, sub) => sql.begin(async (tx) => {
    await tx.unsafe(`set local role ${role}`);
    if (sub) await tx`select set_config('request.jwt.claim.sub', ${sub}, true)`;
    const n = async (q) => (await tx.unsafe(q))[0].n;
    return {
      tokens: (await tx`select key from baleen.tokens order by key`).map((r) => r.key),
      positions: await n("select count(*)::int n from baleen.positions"),
      meta: await n("select count(*)::int n from baleen.token_meta"),
      settings: await n("select count(*)::int n from baleen.settings"),
      users: await n("select count(*)::int n from baleen.users"),
      mine: await n("select count(*)::int n from baleen.user_tokens"),
      tiers: await n("select count(*)::int n from baleen.tiers"),
    };
  });
  assert.deepEqual(await as("anon"), { tokens: ["offrouter"], positions: 3, meta: 1, settings: 0, users: 0, mine: 0, tiers: 2 });
  assert.deepEqual(await as("authenticated", other), { tokens: ["offrouter"], positions: 3, meta: 1, settings: 0, users: 1, mine: 0, tiers: 2 });
  assert.deepEqual(await as("authenticated", owner), { tokens: ["mine", "offrouter"], positions: 6, meta: 2, settings: 0, users: 1, mine: 1, tiers: 2 });
  assert.deepEqual(await as("authenticated", adm), { tokens: ["mine", "offrouter"], positions: 6, meta: 2, settings: 1, users: 3, mine: 1, tiers: 2 });
  /* писать рыночные данные посетитель не может ни при каком входе */
  await assert.rejects(as("authenticated", adm).then(() => sql.begin(async (tx) => {
    await tx.unsafe("set local role authenticated");
    await tx`insert into baleen.positions (token, wallet, balance, remaining, priced_amount, unpriced_amount, cost_usd, realized_usd, status, lots, computed_block, computed_at)
      values (${pub.address}, '0xx', 1, 1, 1, 0, 1, 0, 's', '[]', 1, now())`;
  })), { code: "42501" }); // нет права на запись
  /* свой токен добавляется только себе */
  await assert.rejects(sql.begin(async (tx) => {
    await tx.unsafe("set local role authenticated");
    await tx`select set_config('request.jwt.claim.sub', ${other}, true)`;
    await tx`insert into baleen.user_tokens (user_id, token) values (${u.id}, ${pub.address})`;
  }), { code: "42501" }); // отказ политики RLS
});

test("свои кошельки в Postgres: список за кошельком входа, виден только владельцу", { skip }, async () => {
  const { makeWalletBook } = await import("../src/my-wallets.mjs");
  const { sql } = pg, book = makeWalletBook(sql);
  const owner = "11111111-1111-1111-1111-111111111111", other = "22222222-2222-2222-2222-222222222222"; // из теста RLS выше
  const A = "0x" + "a1".repeat(20), SOL = "3RkzUvj17tpcFrWYatMCALtv6LWgALZqJiszDCwpen49";
  await book.save("0xowner", [{ wallet: A, label: "биржа" }, { wallet: SOL, label: "" }]);
  assert.deepEqual(await book.list("0xowner"), [{ wallet: A, label: "биржа" }, { wallet: SOL, label: "" }]);
  await book.save("0xowner", [{ wallet: SOL, label: "phantom" }]); // замена целиком
  assert.deepEqual(await book.list("0xowner"), [{ wallet: SOL, label: "phantom" }]);
  await book.save("0xnew", [{ wallet: A, label: "" }]); // пользователь заводится при первом сохранении
  assert.equal((await sql`select count(*)::int n from baleen.users where wallet = '0xnew'`)[0].n, 1);
  assert.deepEqual(await book.list("0xnobody"), []);
  const seen = (sub) => sql.begin(async (tx) => {
    await tx.unsafe("set local role authenticated");
    await tx`select set_config('request.jwt.claim.sub', ${sub}, true)`;
    return (await tx`select wallet from baleen.user_wallets`).map((r) => r.wallet);
  });
  assert.deepEqual(await seen(owner), [SOL]);
  assert.deepEqual(await seen(other), []);
  await assert.rejects(sql.begin(async (tx) => { await tx.unsafe("set local role anon"); await tx`select 1 from baleen.user_wallets`; }), { code: "42501" });
});

test("журнал задач в Postgres: этапы, ход, последняя задача токена, прерывание при старте", { skip }, async () => {
  const { makeJobs } = await import("../src/jobs.mjs");
  const j = pg.jobs;
  const jobs = makeJobs(async (key, { progress }) => {
    await progress.plan([["signatures", "Список подписей", "подписей"], ["save", "Запись"]]);
    await progress.start("signatures");
    await progress.set("signatures", { done: 1500, note: "дошли до 22.11" });
    await progress.done("signatures", "1500");
    await progress.start("save"); await progress.done("save");
    return { rows: 7, window: { days: 7, since: 1 } };
  }, { journal: j, kindOf: () => "build", addressOf: () => "ADDR" });
  await jobs.start("zol", { by: "0xadmin" });
  const [last] = await j.list({ limit: 1 });
  assert.deepEqual([last.kind, last.token_key, last.address, last.status, last.requested_by, last.result], ["build", "zol", "ADDR", "done", "0xadmin", { rows: 7, window: { days: 7, since: 1 } }]);
  assert.deepEqual(last.steps.map((s) => [s.key, s.status, s.done, s.unit, s.note]), [["signatures", "done", 1500, "подписей", "1500"], ["save", "done", null, null, null]]);
  const stuck = await j.create({ kind: "build", token_key: "zol", source: "admin" });
  await j.step(stuck, "transactions", { label: "Загрузка", status: "running", done: 136, total: 870 });
  assert.equal((await j.lastByToken()).zol.id, stuck);
  assert.equal(await j.requestCancel(stuck), true);
  assert.equal(await j.cancelRequested(stuck), true);
  const gone = await j.interruptActive();
  assert.deepEqual(gone.map((x) => [x.id, x.status]), [[stuck, "interrupted"]]);
  assert.deepEqual((await j.get(stuck)).steps.map((s) => [s.status, s.done, s.total]), [["failed", 136, 870]]);
  assert.equal(await j.requestCancel(stuck), false);
});

test("метки кошельков в Postgres: личные у автора, открытая одна на адрес, чужие личные не видны", { skip }, async () => {
  const { makeLabelBook } = await import("../src/wallet-labels.mjs");
  const { sql } = pg, book = makeLabelBook(sql);
  const W = "0x" + "c1".repeat(20), W2 = "0x" + "c2".repeat(20);
  const lab = (extra = {}) => ({ wallet: W, token: null, name: "Друг", category: "friend", note: "заметка", link: "", public: false, ...extra });
  await book.save("0xa", lab(), { max: 3 });
  await book.save("0xa", lab({ name: "Друг 2" }), { max: 3 }); // та же метка обновляется
  await book.save("0xa", lab({ token: "pacc", name: "Для PACC" }), { max: 3 });
  await book.save("0xb", lab({ name: "Чужая" }), { max: 3 });
  assert.deepEqual((await book.list("0xa")).own.map((l) => [l.token, l.name]).sort(), [[null, "Друг 2"], ["pacc", "Для PACC"]]);
  assert.deepEqual((await book.list("0xa")).shared, []);
  assert.deepEqual((await book.list("0xb")).own.map((l) => l.name), ["Чужая"]);
  await assert.rejects(book.save("0xa", lab({ wallet: W2 }), { max: 2 }), (e) => e.code === 400, "лимит");
  await book.save("0xa", lab({ name: "Друг 3" }), { max: 2 }); // существующую править при полном списке можно

  await book.save("0xadmin", lab({ name: "Команда", category: "team", public: true }), { max: 5 });
  assert.deepEqual((await book.list("0xa")).shared.map((l) => [l.name, l.public]), [["Команда", true]]);
  assert.equal((await book.list("0xadmin")).shared.length, 0);
  await assert.rejects(book.save("0xb", lab({ name: "Вторая открытая", category: "team", public: true }), { max: 5 }), (e) => e.code === 409);
  await assert.rejects(sql`insert into baleen.user_labels (user_id, wallet, name, category, public) select id, ${W2}, 'x', 'mine', true from baleen.users where wallet = '0xa'`, { code: "23514" }); // «Мой» открытым не бывает
  await book.save("0xb", lab({ wallet: W2, name: "Ник", category: "profile" }), { max: 5 }); // новая категория принимается базой
  await assert.rejects(sql`insert into baleen.user_labels (user_id, wallet, name, category) select id, ${W2 + "1"}, 'x', 'king' from baleen.users where wallet = '0xb'`, { code: "23514" });
  assert.equal(await book.remove("0xb", W2, null), true);
  assert.equal(await book.remove("0xb", W, null), true);
  assert.equal(await book.remove("0xb", W, null), false);
  assert.equal(await book.removeOpen(W, null), true);
  assert.deepEqual((await book.list("0xa")).shared, []);

  const seen = (sub) => sql.begin(async (tx) => {
    await tx.unsafe("set local role authenticated");
    await tx`select set_config('request.jwt.claim.sub', ${sub}, true)`;
    return (await tx`select name from baleen.user_labels`).map((r) => r.name).sort();
  });
  await sql`update baleen.users set auth_user_id = '5a5a5a5a-5a5a-5a5a-5a5a-5a5a5a5a5a5a' where wallet = '0xa'`;
  await book.save("0xadmin", lab({ name: "Открытая", category: "team", public: true }), { max: 5 });
  assert.deepEqual(await seen("5a5a5a5a-5a5a-5a5a-5a5a-5a5a5a5a5a5a"), ["Для PACC", "Друг 3", "Открытая"].sort(), "свои и открытые");
  assert.deepEqual(await seen("6b6b6b6b-6b6b-6b6b-6b6b-6b6b6b6b6b6b"), ["Открытая"], "чужой видит только открытые");
  await assert.rejects(sql.begin(async (tx) => { await tx.unsafe("set local role anon"); await tx`select 1 from baleen.user_labels`; }), { code: "42501" });
});

test("раздел «Кошельки» в Postgres: все метки с автором, правка и удаление по номеру, тип «Наблюдение»", { skip }, async () => {
  const { makeLabelBook } = await import("../src/wallet-labels.mjs");
  const { sql } = pg, book = makeLabelBook(sql);
  await sql`delete from baleen.user_labels`;
  const W = "0x" + "d1".repeat(20), W2 = "0x" + "d2".repeat(20);
  const lab = (extra = {}) => ({ wallet: W, token: null, name: "Наблюдаем", category: "watch", note: "", link: "", public: false, ...extra });
  await book.save("0xa", lab(), { max: 5 });
  await book.save("0xadmin", lab({ wallet: W2, name: "Dev", category: "team", public: true }), { max: 5 });
  const all = await book.all();
  assert.deepEqual(all.map((l) => [l.owner, l.wallet, l.category]), [["0xadmin", W2, "team"], ["0xa", W, "watch"]], "новые сверху, с автором");
  assert.ok(all.every((l) => Number.isInteger(l.id) && l.createdAt));
  const id = all[1].id;
  const up = await book.update(id, lab({ name: "Кит", category: "team", note: "смотрим" }));
  assert.deepEqual([up.name, up.category, up.note, up.owner], ["Кит", "team", "смотрим", "0xa"]);
  await book.save("0xb", lab({ name: "Чужая открытая", public: true }), { max: 5 });
  await assert.rejects(book.update(id, lab({ public: true })), (e) => e.code === 409, "вторая открытая на адрес не проходит");
  assert.equal(await book.update(999999, lab()), null);
  assert.equal(await book.removeId(id), true);
  assert.equal(await book.removeId(id), false);
  assert.equal((await book.all()).length, 2);
});

test("миграция 008: профиль fomo.family уходит в поле profile, роль «команда» из названия и заметки", { skip }, async () => {
  const { sql } = pg;
  await sql`delete from baleen.user_labels`;
  const [u] = await sql`insert into baleen.users (wallet) values ('0xmig') on conflict (wallet) do update set wallet = excluded.wallet returning id`;
  const put = (w, name, note, link) => sql`insert into baleen.user_labels (user_id, wallet, name, category, note, link) values (${u.id}, ${w}, ${name}, 'profile', ${note}, ${link})`;
  await put("0x01", "31337___", "fomo_family", "");
  await put("0x02", "huygenaxyz Team", "fomo_family", "");
  await put("0x03", "llmgh0st", "кошелёк команды", "https://fomo.family/profile/llmgh0st");
  await put("0x04", "bigwarzeth", "", "https://fomo.family/profile/bigwarzeth");
  await put("0x05", "Other", "просто заметка", "https://x.com/proof");
  const sqlText = readFileSync(fileURLToPath(new URL("../db/migrations/008_label_profile_url.sql", import.meta.url)), "utf8").replace(/^alter table[^;]+;/m, "");
  await sql.unsafe(sqlText);
  const rows = await sql`select wallet, name, category, note, link, profile from baleen.user_labels order by wallet`;
  assert.deepEqual(rows.map((r) => [r.wallet, r.name, r.category, r.note, r.link, r.profile]), [
    ["0x01", "31337___", "profile", "", "", "https://fomo.family/profile/31337___"],
    ["0x02", "huygenaxyz", "team", "", "", "https://fomo.family/profile/huygenaxyz"],
    ["0x03", "llmgh0st", "team", "кошелёк команды", "", "https://fomo.family/profile/llmgh0st"],
    ["0x04", "bigwarzeth", "profile", "", "", "https://fomo.family/profile/bigwarzeth"],
    ["0x05", "Other", "profile", "просто заметка", "https://x.com/proof", ""],
  ]);
  await sql`delete from baleen.user_labels`;
});

test("круги Залива из Postgres те же, что из SQLite: чужие токены читаются одним запросом", { skip }, async () => {
  const two = { ...T, key: "two", address: "0x" + "2".repeat(40) };
  const rows = exportRows(st, cfg);
  for (const s of [lite, pg]) {
    await s.saveState(T, { rows, block: HEAD, links: st.links, meta: metaOf(st), replace: true });
    await s.saveState(two, { rows: rows.slice(0, 900), block: HEAD, links: new Map(), meta: { last: { px: st.last.px * 2, at: st.last.at } }, replace: true });
  }
  const tokens = { offrouter: { ...T, public: true }, two: { ...two, public: true } };
  const view = await bayTradersView("offrouter", pg, { tokens });
  assert.ok(Object.keys(view.traders).length > 0, "круги есть");
  assert.deepEqual(view, await bayTradersView("offrouter", lite, { tokens }));
  const addrs = [T.address, two.address], wallets = rows.slice(0, 20).map((r) => r.wallet);
  const sorted = (list) => [...list].sort((a, b) => (a.token + a.wallet).localeCompare(b.token + b.wallet)).map((r) => ({ ...r }));
  assert.deepEqual(sorted(await pg.resultRowsOf(addrs, wallets)), sorted(lite.resultRowsOf(addrs, wallets)));
  assert.deepEqual(await pg.metaOf([...addrs, "0xnone"], "last"), lite.metaOf([...addrs, "0xnone"], "last"));
});
