// Вес картинок фигур для атласа: суммы по видам и наборам из настоящих файлов, лишние файлы, доступ только админу. Без сети.
import { test } from "node:test";
import assert from "node:assert/strict";
import { createServer } from "node:http";
import { mkdtempSync, writeFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { figureWeights, handleFigureWeights } from "../src/figure-weights.mjs";
import { FIGURE_FILES, FILE_SETS, SPECIES, MOTION_CSS, MOTIONS, cssBlocks, motionBytes } from "../server/public/figures/registry.js";

const REAL = fileURLToPath(new URL("../server/public/assets/img/bay", import.meta.url));

test("в реестре файлов те же виды, что в реестре видов, и у каждого движения есть имена анимаций", () => {
  assert.deepEqual(Object.keys(FIGURE_FILES), Object.keys(SPECIES));
  assert.deepEqual(Object.keys(MOTION_CSS), Object.keys(MOTIONS));
});

test("настоящая папка: у каждого вида есть все светлые файлы, лишних файлов нет", () => {
  const w = figureWeights(REAL);
  for (const [id, s] of Object.entries(w.species)) assert.equal(s.sets.light?.files, s.files, id + ": не хватает светлых файлов");
  assert.deepEqual(w.other, [], "файлы вне видов: " + w.other.map((o) => o.name).join(", "));
  assert.equal(Object.keys(FILE_SETS).length, 4);
});

test("суммы по видам и наборам; нет набора — null; лишний файл попадает в other", () => {
  const dir = mkdtempSync(join(tmpdir(), "bay-img-"));
  try {
    const put = (name, n) => writeFileSync(join(dir, name + ".webp"), Buffer.alloc(n));
    put("fish", 100); put("fish-mine", 90); put("fish-dark", 300);
    put("whale-body", 1000); put("whale-fin-back", 10); put("whale-fin-front", 20);
    put("old-copy", 5);
    const w = figureWeights(dir);
    assert.deepEqual(w.species.fish.sets, { light: { bytes: 100, files: 1 }, mine: { bytes: 90, files: 1 }, dark: { bytes: 300, files: 1 }, mineDark: null });
    assert.deepEqual(w.species.whale.sets.light, { bytes: 1030, files: 3 });
    assert.equal(w.species.whale.sets.mine, null);
    assert.equal(w.species.dolphin.sets.light, null);
    assert.deepEqual(w.other, [{ name: "old-copy.webp", bytes: 5 }]);
    assert.deepEqual(w.total, { bytes: 1525, files: 7 });
  } finally { rmSync(dir, { recursive: true, force: true }); }
});

test("CSS режется на верхние блоки; вес движения — блоки, где упомянута его анимация", () => {
  const css = ".a{x:1}@keyframes bay-ftail{0%{r:1}50%{r:2}}.b{animation:bay-ftail 1s}.c{y:2}";
  assert.deepEqual(cssBlocks(css), [".a{x:1}", "@keyframes bay-ftail{0%{r:1}50%{r:2}}", ".b{animation:bay-ftail 1s}", ".c{y:2}"]);
  const b = motionBytes(css, (s) => s.length);
  assert.equal(b.tail, "@keyframes bay-ftail{0%{r:1}50%{r:2}}".length + ".b{animation:bay-ftail 1s}".length);
  assert.equal(b.bob, 0);
});

test("адрес веса: без входа 401, не админ 403, админ 200 и только GET", async () => {
  const json = (res, code, body) => { res.writeHead(code, { "content-type": "application/json" }); res.end(JSON.stringify(body)); };
  const srv = createServer(async (req, res) => {
    const who = req.headers["x-user"] || null;
    if (!(await handleFigureWeights(req, res, new URL(req.url, "http://x"), { session: () => who, isAdmin: () => who === "admin", dir: REAL }, json))) json(res, 404, {});
  });
  await new Promise((r) => srv.listen(0, "127.0.0.1", r));
  const url = "http://127.0.0.1:" + srv.address().port + "/api/admin/figures/weights";
  try {
    assert.equal((await fetch(url)).status, 401);
    assert.equal((await fetch(url, { headers: { "x-user": "0xabc" } })).status, 403);
    const ok = await fetch(url, { headers: { "x-user": "admin" } });
    assert.equal(ok.status, 200);
    assert.ok((await ok.json()).total.bytes > 100_000);
    assert.equal((await fetch(url, { method: "POST", headers: { "x-user": "admin" } })).status, 405);
  } finally { srv.close(); }
});
