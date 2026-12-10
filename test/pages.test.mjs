import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync, existsSync } from "node:fs";
import { fileURLToPath } from "node:url";

const pub = (f) => fileURLToPath(new URL("../server/public/" + f, import.meta.url));
const localRefs = (html) => [...html.matchAll(/(?:src|href)="(\/[\w.\-\/]+)"/g)].map((m) => m[1]).filter((p) => !p.endsWith("/") && (p !== "/me" && p !== "/sea" && p !== "/longs" && !p.startsWith("/admin")) && p !== "/");

const SHARED = { "bay.html": ["/bay-app.js", "/bay.css"], "sea-bay.html": ["/bay-app.js", "/bay.css"], "index.html": ["/positions-app.js", "/positions.css"], "sea-positions.html": ["/positions-app.js", "/positions.css"], "me.html": ["/me-app.js", "/me.css"], "sea-me.html": ["/me-app.js", "/me.css"] };
for (const [page, shared] of Object.entries(SHARED)) {
  test(`${page}: все подключаемые файлы существуют`, () => {
    const refs = localRefs(readFileSync(pub(page), "utf8"));
    for (const f of shared) assert.ok(refs.includes(f), `страница подключает общий файл ${f}`);
    for (const r of refs) assert.ok(existsSync(pub(r.slice(1))), r);
  });
}

test("bay-app.js: адреса страницы идут через ROUTE, а не вшиты", () => {
  const js = readFileSync(pub("bay-app.js"), "utf8");
  assert.ok(js.includes("window.BAY_ROUTE"));
  assert.ok(!/history\.replaceState\(null, "", "\?t="/.test(js), "replaceState берёт адрес у ROUTE");
});

test("sea-bay.html задаёт маршрут /bay/<токен>", () => {
  const html = readFileSync(pub("sea-bay.html"), "utf8");
  assert.ok(html.includes("window.BAY_ROUTE") && html.includes('"/bay/"'));
});

test("positions-app.js: адреса страницы идут через POS_ROUTE, а не вшиты", () => {
  const js = readFileSync(pub("positions-app.js"), "utf8");
  assert.ok(js.includes("window.POS_ROUTE"));
  assert.ok(!/history\.replaceState\(null, "", "\?t="/.test(js), "replaceState берёт адрес у POS_ROUTE");
});

test("sea-positions.html задаёт маршрут /bay/<токен>/positions, а Bay ведёт на /bay/<токен>", () => {
  const html = readFileSync(pub("sea-positions.html"), "utf8");
  assert.ok(html.includes("window.POS_ROUTE") && html.includes('"/positions"'));
  assert.ok(readFileSync(pub("sea-bay.html"), "utf8").includes('"/positions"'), "Bay ведёт на позиции токена");
});

test("me-app.js: ссылка на Залив идёт через ME_ROUTE, а sea-me.html задаёт /bay/<токен>", () => {
  assert.ok(readFileSync(pub("me-app.js"), "utf8").includes("window.ME_ROUTE"));
  const html = readFileSync(pub("sea-me.html"), "utf8");
  assert.ok(html.includes("window.ME_ROUTE") && html.includes('"/bay/"'));
});

test("gate.js встаёт в .wrap новой шапки, а в старых страницах в header", () => {
  assert.ok(readFileSync(pub("gate.js"), "utf8").includes('querySelector("header .wrap")'));
});

test("на всех страницах для посетителей стоит счётчик Umami", () => {
  for (const f of ["sea.html", "sea-bay.html", "sea-positions.html", "sea-me.html", "sea-longs.html"]) {
    const html = readFileSync(new URL("../server/public/" + f, import.meta.url), "utf8");
    assert.match(html, /stats\.baleen\.fit\/script\.js/, f);
  }
});

const SITE = ["sea.html", "sea-bay.html", "sea-positions.html", "sea-bubbles.html", "sea-dev.html", "sea-me.html", "sea-longs.html", "admin.html", "admin-jobs.html", "admin-wallets.html", "admin-access.html", "admin-history.html"];

test("sea-dev.html: все подключаемые файлы существуют, маршрут /bay/<токен>/dev", () => {
  const html = readFileSync(pub("sea-dev.html"), "utf8");
  for (const r of localRefs(html)) assert.ok(existsSync(pub(r.slice(1))), r);
  assert.ok(html.includes("window.DEV_ROUTE") && html.includes('"/dev"'));
});

test("тёмной темы нет: ни одна страница и ни один общий стиль не переключаются по теме системы", () => {
  for (const f of [...SITE, "bay.css", "positions.css", "me.css", "admin.css", "sea-theme.css"])
    assert.ok(!readFileSync(pub(f), "utf8").includes("prefers-color-scheme: dark"), f);
});

test("одно меню на всех страницах: Chart · Bay · Positions · Bubbles · Dev · Longs · My wallets, карта по адресу /sea", () => {
  for (const f of SITE) {
    const html = readFileSync(pub(f), "utf8"), nav = html.match(/<nav[^>]*aria-label="Sections">(.*?)<\/nav>/);
    assert.ok(nav, f);
    assert.deepEqual([...nav[1].matchAll(/>([^<]+)<\/a>/g)].map((m) => m[1]), ["Chart", "Bay", "Positions", "Bubbles", "Dev", "Longs", "My wallets"], f);
    assert.ok(!html.includes('href="/sea.html"') && !html.includes('href="/bay.html'), f + ": старые адреса");
    assert.ok(html.includes('<footer class="site-foot">') || f === "sea.html", f + ": подвал");
    assert.ok(html.includes('src="/site-nav.js"'), f + ": ссылки Bay, Positions и Bubbles на последний токен");
  }
});

test("sea-longs.html: файлы на месте, пункт Longs подсвечен, а страница берёт избранное и кошельки у общих модулей", () => {
  const html = readFileSync(pub("sea-longs.html"), "utf8");
  for (const r of localRefs(html)) assert.ok(existsSync(pub(r.slice(1))), r);
  assert.match(html, /<a href="\/longs" class="on" aria-current="page">Longs<\/a>/);
  const js = readFileSync(pub("longs-app.js"), "utf8");
  assert.ok(js.includes("/token-picker.js") && js.includes("/my-wallets.js") && js.includes("/api/longs"));
  assert.ok(readFileSync(pub("token-picker.js"), "utf8").includes("export async function saveFavs"));
  assert.ok(js.includes("/wall-view.js") && html.includes('href="/wall.css"'), "тот же элемент, что в Заливе");
});

test("стена китов: Залив и Longs строят её одним модулем и одним стилем, а bay.css её уже не содержит", () => {
  for (const f of ["bay.html", "sea-bay.html", "sea-longs.html"]) assert.ok(readFileSync(pub(f), "utf8").includes('href="/wall.css"'), f);
  assert.ok(readFileSync(pub("bay-app.js"), "utf8").includes('from "/wall-view.js"'));
  assert.ok(!readFileSync(pub("bay.css"), "utf8").includes(".lm-wl"));
  assert.ok(readFileSync(pub("wall.css"), "utf8").includes(".lm-wl-side"));
});
