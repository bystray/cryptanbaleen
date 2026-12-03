import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync, existsSync } from "node:fs";
import { fileURLToPath } from "node:url";

const pub = (f) => fileURLToPath(new URL("../server/public/" + f, import.meta.url));
const localRefs = (html) => [...html.matchAll(/(?:src|href)="(\/[\w.\-\/]+)"/g)].map((m) => m[1]).filter((p) => !p.endsWith("/") && !/^\/(me|admin)/.test(p) && p !== "/");

for (const page of ["bay.html", "sea-bay.html"]) {
  test(`${page}: все подключаемые файлы существуют`, () => {
    const refs = localRefs(readFileSync(pub(page), "utf8"));
    assert.ok(refs.includes("/bay-app.js") && refs.includes("/bay.css"), "страница подключает общий скрипт и стили Залива");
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
