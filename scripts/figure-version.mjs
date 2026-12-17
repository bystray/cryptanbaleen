// Отпечаток файлов фигурки для версий (server/public/figures/versions.js).
//   node scripts/figure-version.mjs            — отпечатки всех видов и Guardian, и совпадают ли они с записью текущей версии
//   node scripts/figure-version.mjs whale      — один вид
// Чтобы поднять версию: поправить файлы, запустить скрипт и дописать в конец списка вида запись { v, date, hash, note } с новым отпечатком.
import "./lib/browser-stubs.mjs";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

const PUB = fileURLToPath(new URL("../server/public", import.meta.url));
const { figureHash, guardianHash } = await import("../server/public/figures/source.js");
const { FIGURE_VERSIONS, currentVersion } = await import("../server/public/figures/versions.js");
const { bayRig } = await import("../server/public/bay-fig.js");

const env = { get: async (u) => new Uint8Array(readFileSync(PUB + u)), rig: bayRig() };
const ids = process.argv[2] ? [process.argv[2]] : Object.keys(FIGURE_VERSIONS);
for (const id of ids) {
  if (!FIGURE_VERSIONS[id]) { console.error("нет такого вида: " + id); process.exitCode = 1; continue; }
  const hash = id === "guardian" ? await guardianHash(env) : await figureHash(id, env);
  const cur = currentVersion(id);
  console.log(id.padEnd(15), "v" + cur.v, hash, cur.hash === hash ? "совпадает с записью" : "НЕ совпадает с записью (" + (cur.hash || "пусто") + ")");
}
