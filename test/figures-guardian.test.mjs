// Страница-референс /admin/figures/guardian: маршрут админский, кит в шапке по-прежнему стартует сам, а страница берёт у него то, что он отдаёт.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

const read = (p) => readFileSync(fileURLToPath(new URL(p, import.meta.url)), "utf8");

test("маршрут страницы стоит среди админских", () => {
  assert.match(read("../server/server.mjs"), /ADMIN_PAGES = \{[^}]*"\/admin\/figures\/guardian": "admin-guardian\.html"/);
});

test("адреса со слешем на конце тоже открывают админские страницы фигур", () => {
  const src = read("../server/server.mjs");
  assert.match(src, /"\/admin\/figures\/": "admin-figures\.html"/);
  assert.match(src, /"\/admin\/figures\/guardian\/": "admin-guardian\.html"/);
});

test("со страницы фигур есть ссылка на страницу Guardian", () => {
  assert.match(read("../server/public/admin-figures.html"), /href="\/admin\/figures\/guardian"/);
});

test("whale.js отдаёт странице времена событий и effect, а шапка стартует как раньше", () => {
  const src = read("../server/public/whale/whale.js");
  assert.match(src, /export \{[^}]*\bVIEW\b[^}]*\bEAT_FROM\b[^}]*\bGLOW_AT\b[^}]*\bSMILE_END\b[^}]*\bENTER_TIME\b[^}]*\beffect\b[^}]*\};?/);
  assert.match(src, /if \(host\) start\(host\);/);
});

test("страница-референс не лежит в публичной навигации", () => {
  for (const f of ["../server/public/site-nav.js", "../server/public/sea-heat.html", "../server/public/guide.html"]) assert.doesNotMatch(read(f), /admin\/figures\/guardian/, f);
});
