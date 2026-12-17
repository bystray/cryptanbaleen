/**
 * Версии фигурок: с какой версией картинок и сборки работаем. Версия — номер и отпечаток файлов (hash): отпечаток считается по картинкам вида
 * (обычный и золотой наборы) и по rig.json, у Guardian — по scene.js, whale.js и миниатюре. Номер повышается при любой правке этих файлов,
 * а тест сверяет отпечаток текущей версии с файлами на диске, так что правка без новой версии не пройдёт.
 *
 * Версия движений — отдельная: она у «книги движений» (data/figure-motions.json), её видно в админке и в архиве рядом с версией фигурки.
 *
 * Как поднять версию: node scripts/figure-version.mjs <id> — печатает отпечаток; запись { v, date, hash, note } дописывают в конец списка вида.
 */
export const FIGURE_VERSIONS = {
  whale: [{ v: 1, date: "2026-12-17", hash: "72354db7af79", note: "Starting point: the figure as it is on the site" }],
  dolphin: [{ v: 1, date: "2026-12-17", hash: "98b2cac7cee4", note: "Starting point: the figure as it is on the site" }],
  fish: [{ v: 1, date: "2026-12-17", hash: "78d7ff105380", note: "Starting point: the figure as it is on the site" }],
  "mech-shark": [{ v: 1, date: "2026-12-17", hash: "b398b4d815cd", note: "Starting point: the figure as it is on the site" }],
  "mech-barracuda": [{ v: 1, date: "2026-12-17", hash: "2a3b162a8d4e", note: "Starting point: the figure as it is on the site" }],
  "mech-drone": [{ v: 1, date: "2026-12-17", hash: "0027af54d65d", note: "Starting point: the figure as it is on the site" }],
  "mech-jelly": [{ v: 1, date: "2026-12-17", hash: "240ceae36c1e", note: "Starting point: the figure as it is on the site" }],
  guardian: [{ v: 1, date: "2026-12-17", hash: "61f12334e007", note: "Starting point: the scene as it is on the map" }],
};

/** Текущая запись версии вида (последняя в списке). */
export const currentVersion = (id) => FIGURE_VERSIONS[id]?.[FIGURE_VERSIONS[id].length - 1] ?? null;

const TEXT = /\.(js|json|css|md|html|svg)$/;
const enc = new TextEncoder(), dec = new TextDecoder();
/** Отпечаток набора файлов: имя, длина и содержимое каждого в порядке имён; у текстовых концы строк приводятся к LF, чтобы Windows и сервер считали одно и то же. */
export async function artHash(parts) {
  const chunks = [];
  for (const p of [...parts].sort((a, b) => (a.name < b.name ? -1 : a.name > b.name ? 1 : 0))) {
    let d = typeof p.data === "string" ? enc.encode(p.data) : p.data;
    if (TEXT.test(p.name)) d = enc.encode(dec.decode(d).replace(/\r\n/g, "\n"));
    chunks.push(enc.encode(p.name + ":" + d.length + "\n"), d);
  }
  const all = new Uint8Array(chunks.reduce((n, c) => n + c.length, 0));
  let at = 0; for (const c of chunks) { all.set(c, at); at += c.length; }
  const sum = new Uint8Array(await crypto.subtle.digest("SHA-256", all));
  return [...sum].map((b) => b.toString(16).padStart(2, "0")).join("").slice(0, 12);
}
