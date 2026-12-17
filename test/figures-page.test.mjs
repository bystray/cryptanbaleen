// Публичная страница /figures: открыта по адресу, но спрятана — не индексируется и на неё нет ни одной ссылки с сайта.
// Когда страницу решат показать, этот тест правят вместе со ссылкой.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync, readdirSync, statSync } from "node:fs";
import { join, relative } from "node:path";
import { fileURLToPath } from "node:url";

const PUB = fileURLToPath(new URL("../server/public", import.meta.url));
const walk = (dir) => readdirSync(dir).flatMap((f) => { const p = join(dir, f); return statSync(p).isDirectory() ? (f === "vendor" || f === "assets" ? [] : walk(p)) : [p]; });

test("страница не индексируется и не просит аналитику", () => {
  const html = readFileSync(join(PUB, "figures.html"), "utf8");
  assert.match(html, /<meta name="robots" content="noindex">/);
  assert.doesNotMatch(html, /stats\.baleen\.fit/);
});

test("ни один файл сайта не ссылается на /figures (кроме самой страницы)", () => {
  const own = new Set(["figures.html", "figures.js"]);
  const link = /["'`(]\/figures(?:["'`)?#\s]|$)/;
  const hits = walk(PUB).filter((f) => /\.(html|js|css|webmanifest|txt|xml|json)$/.test(f) && !own.has(relative(PUB, f)))
    .filter((f) => link.test(readFileSync(f, "utf8"))).map((f) => relative(PUB, f));
  assert.deepEqual(hits, []);
});

test("маршрут /figures есть на сервере", () => {
  assert.match(readFileSync(fileURLToPath(new URL("../server/server.mjs", import.meta.url)), "utf8"), /u\.pathname === "\/figures" \? "figures\.html"/);
});
