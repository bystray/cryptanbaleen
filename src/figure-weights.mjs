// Вес картинок фигур для атласа в админке: по видам и наборам (светлый, золотой, тёмный), из настоящих файлов assets/img/bay.
// Какие файлы у какого вида — server/public/figures/registry.js (FIGURE_FILES). Нагрузку на браузер (элементы, слои, анимации) считает сама страница по живой фигуре.
import { readdirSync, statSync } from "node:fs";
import { join } from "node:path";
import { FIGURE_FILES, FILE_SETS } from "../server/public/figures/registry.js";

/**
 * → { species: { id: { files, sets: { light|mine|dark|mineDark: { bytes, files } | null } } }, total: { bytes, files }, other: [{ name, bytes }] }
 * other — файлы в папке, которые не входят ни в один вид (забытые копии, переименованные части).
 */
export function figureWeights(dir) {
  const sizes = new Map(readdirSync(dir).filter((f) => f.endsWith(".webp")).map((f) => [f, statSync(join(dir, f)).size]));
  const known = new Set(), species = {};
  for (const [id, bases] of Object.entries(FIGURE_FILES)) {
    const sets = {};
    for (const [set, suffix] of Object.entries(FILE_SETS)) {
      let bytes = 0, files = 0;
      for (const b of bases) {
        const name = b + suffix + ".webp";
        known.add(name);
        if (sizes.has(name)) { bytes += sizes.get(name); files++; }
      }
      sets[set] = files ? { bytes, files } : null;
    }
    species[id] = { files: bases.length, sets };
  }
  const other = [...sizes].filter(([name]) => !known.has(name)).map(([name, bytes]) => ({ name, bytes })).sort((a, b) => b.bytes - a.bytes);
  const all = [...sizes.values()];
  return { species, total: { bytes: all.reduce((n, b) => n + b, 0), files: all.length }, other };
}

/** GET /api/admin/figures/weights — только администратору. */
export async function handleFigureWeights(req, res, u, { session, isAdmin, dir }, json) {
  if (u.pathname !== "/api/admin/figures/weights") return false;
  const me = session(req);
  if (!me) return json(res, 401, { error: "sign in with the admin wallet" }), true;
  if (!isAdmin(req)) return json(res, 403, { error: "wallet " + me + " is not an admin" }), true;
  if (req.method !== "GET") return json(res, 405, { error: "GET required" }), true;
  try { return json(res, 200, figureWeights(dir)), true; }
  catch (e) { console.error(JSON.stringify({ figure_weights_error: String(e.message || e) })); return json(res, 500, { error: "internal error" }), true; }
}
