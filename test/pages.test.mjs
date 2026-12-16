import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync, existsSync } from "node:fs";
import { runInNewContext } from "node:vm";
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

test("guide.html: подключаемые файлы существуют, Залив и карта ведут на /guide", () => {
  for (const r of localRefs(readFileSync(pub("guide.html"), "utf8"))) assert.ok(existsSync(pub(r.slice(1))), r);
  assert.ok(readFileSync(pub("bay-app.js"), "utf8").includes('a.href = "/guide"'));
  assert.ok(readFileSync(pub("sea.html"), "utf8").includes('href="/guide"'));
});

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
    /* значки вкладки по теме системы — не тема страницы: их ссылки не в счёт */
    assert.ok(!readFileSync(pub(f), "utf8").replace(/<link rel="icon"[^>]*>/g, "").includes("prefers-color-scheme: dark"), f);
});

/** Меню, которое site-nav.js строит на странице с адресом path; token — последний открытый токен. */
function menuOn(path, token) {
  const make = () => ({ children: [], attrs: {}, hidden: false, textContent: "",
    appendChild(c) { this.children.push(c); c.parentNode = this; }, setAttribute(k, v) { this.attrs[k] = v; } });
  const header = make(), nav = make(), store = new Map(token ? [["baleen-last-token", token[0]], ["baleen-last-symbol", token.join(" ")]] : []);
  header.appendChild(nav);
  const window = {};
  runInNewContext(readFileSync(pub("site-nav.js"), "utf8"), {
    window, location: { pathname: path }, document: { querySelector: () => nav, createElement: make },
    localStorage: { getItem: (k) => store.get(k) ?? null, setItem: (k, v) => store.set(k, v) },
    fetch: () => new Promise(() => {}),
  });
  const items = (box) => box.children.filter((c) => c.href && !c.hidden).map((c) => [c.textContent, c.href, c.className === "on"]);
  return { window, header, top: () => items(nav), sub: () => (header.children[1] ? items(header.children[1]) : null) };
}

test("меню на всех страницах одно: пустой блок и site-nav.js сразу после шапки", () => {
  for (const f of SITE) {
    const html = readFileSync(pub(f), "utf8");
    assert.match(html, /<nav[^>]*aria-label="Sections"><\/nav>/, f);
    assert.match(html, /<\/header>\r?\n<script src="\/site-nav\.js"><\/script>/, f);
    assert.ok(!html.includes('href="/sea.html"') && !html.includes('href="/bay.html'), f + ": старые адреса");
    assert.ok(html.includes('<footer class="site-foot">') || f === "sea.html", f + ": подвал");
  }
});

test("верхний ряд: Map · Tokens · Radar · My wallets; без открытого токена Tokens ведёт в список бухт", () => {
  assert.deepEqual(menuOn("/sea").top(), [["Map", "/sea", true], ["Tokens", "/sea#seas", false], ["Radar", "/longs", false], ["My wallets", "/me", false]]);
  const m = menuOn("/longs", ["bell", "BELL"]);
  assert.deepEqual(m.top(), [["Map", "/sea", false], ["Tokens", "/bay/bell", false], ["Radar", "/longs", true], ["My wallets", "/me", false]]);
  assert.equal(m.sub(), null, "вне страниц токена второго ряда нет");
});

test("страница токена: второй ряд Bay · Holders · Clusters · Creator, смена токена меняет ссылки и заголовок ряда", () => {
  const m = menuOn("/bay/bell/bubbles", ["bell", "BELL"]);
  assert.deepEqual(m.sub(), [["Bay", "/bay/bell", false], ["Holders", "/bay/bell/positions", false], ["Clusters", "/bay/bell/bubbles", true], ["Creator", "/bay/bell/dev", false]]);
  m.window.siteNav.setToken("nomad", "NOMAD");
  assert.deepEqual(m.top()[1], ["Tokens", "/bay/nomad", true]);
  assert.equal(m.header.children[1].children[0].textContent, "NOMAD");
  assert.deepEqual(m.sub().map((x) => x[1]), ["/bay/nomad", "/bay/nomad/positions", "/bay/nomad/bubbles", "/bay/nomad/dev"]);
});

test("sea-longs.html: файлы на месте, заголовок Radar, а страница берёт избранное и кошельки у общих модулей", () => {
  const html = readFileSync(pub("sea-longs.html"), "utf8");
  for (const r of localRefs(html)) assert.ok(existsSync(pub(r.slice(1))), r);
  assert.ok(html.includes('<h1 class="lg-h">Radar</h1>'));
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

test("sea-bay.html: modulepreload перечисляет ровно те модули, что bay-app.js импортирует статически", () => {
  const seen = new Set(), walk = (f) => {
    if (seen.has(f)) return;
    seen.add(f);
    for (const m of readFileSync(pub(f.slice(1)), "utf8").matchAll(/^import [^;]*? from "(\/[\w.-]+\.js)";/gm)) walk(m[1]);
  };
  walk("/bay-app.js");
  const preload = [...readFileSync(pub("sea-bay.html"), "utf8").matchAll(/rel="modulepreload" href="([^"]+)"/g)].map((m) => m[1]);
  assert.deepEqual(preload.sort(), [...seen].sort());
});
