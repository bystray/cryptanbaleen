// Движения фигур Залива: черновик и опубликованные версии. Опубликованную версию читают все (/api/figures/motions), черновик и публикацию
// ведёт только администратор. Что можно настраивать и в каких границах — server/public/figures/registry.js.
// Хранение: файл data/figure-motions.json (как data/tokens-admin.json), без файла — память процесса (тесты).
import { readFileSync, writeFileSync, renameSync, existsSync } from "node:fs";
import { readJson } from "./gate.mjs";
import { sameSite } from "./admin.mjs";
import { MOTIONS, defaultMotions, cleanMotions } from "../server/public/figures/registry.js";

export const KEEP_VERSIONS = 50;
const NOTE_MAX = 120;

const fail = (code, message) => Object.assign(new Error(message), { code });
const note = (s) => String(s ?? "").replace(/[\u0000-\u001f\u007f]/g, " ").replace(/\s+/g, " ").trim().slice(0, NOTE_MAX);
const clone = (v) => JSON.parse(JSON.stringify(v));

/**
 * Книга движений. file — путь к JSON или null (память). Версия 0 — значения по умолчанию, пока ничего не опубликовано.
 * Состояние: { versions: [{ v, at, note, values }] (новые первыми), draft: values | null }.
 */
export function makeMotionBook(file = null, { now = () => new Date().toISOString() } = {}) {
  let st = { versions: [], draft: null };
  if (file && existsSync(file)) {
    try {
      const raw = JSON.parse(readFileSync(file, "utf8"));
      st = {
        versions: (Array.isArray(raw.versions) ? raw.versions : []).map((x) => ({ v: Number(x.v), at: x.at, note: x.note ?? "", values: cleanMotions(x.values, { strict: false }) })).filter((x) => Number.isSafeInteger(x.v) && x.v > 0),
        draft: raw.draft ? cleanMotions(raw.draft, { strict: false }) : null,
      };
    } catch { /* битый файл: начинаем с пустой книги, прежний файл перезапишется при первой правке */ }
  }
  const save = () => {
    if (!file) return;
    const tmp = file + ".tmp";
    writeFileSync(tmp, JSON.stringify(st));
    renameSync(tmp, file);   // файл целиком или прежний: недописанного не бывает
  };
  const published = () => (st.versions[0] ? clone(st.versions[0]) : { v: 0, at: null, note: "built-in defaults", values: defaultMotions() });
  const next = (values, text) => {
    const v = (st.versions[0]?.v ?? 0) + 1;
    st.versions.unshift({ v, at: now(), note: note(text), values: clone(values) });
    st.versions.length = Math.min(st.versions.length, KEEP_VERSIONS);
    return v;
  };
  return {
    published,
    draft: () => (st.draft ? clone(st.draft) : null),
    /** Версии без значений, новые первыми. */
    versions: () => st.versions.map(({ v, at, note: n }) => ({ v, at, note: n })),
    saveDraft(values) { st.draft = cleanMotions(values); save(); return clone(st.draft); },
    discardDraft() { st.draft = null; save(); },
    /** Черновик → новая версия. Без черновика или с черновиком, равным опубликованному, — ошибка: пустых версий не бывает. */
    publish(text) {
      if (!st.draft) throw fail(409, "there is no draft to publish");
      if (JSON.stringify(st.draft) === JSON.stringify(published().values)) throw fail(409, "the draft equals the published version");
      const v = next(st.draft, text);
      st.draft = null;
      save();
      return v;
    },
    /** Откат — тоже новая версия с прежними значениями: история только растёт, откат можно откатить. */
    rollback(version, text) {
      const old = st.versions.find((x) => x.v === version);
      if (!old) throw fail(404, "no such version");
      const v = next(old.values, text || "rollback to v" + version);
      st.draft = null;
      save();
      return v;
    },
  };
}

/**
 * Адреса:
 *   GET  /api/figures/motions        — опубликованный набор { version, at, values }, всем
 *   GET  /api/admin/figures/motions  — админу: опубликованная версия, черновик, история, описание движений
 *   POST /api/admin/figures/motions  — админу: { action: "draft", values } | "discard" | "publish", note | "rollback", version, note
 */
export async function handleFigureMotions(req, res, u, { session, isAdmin, book }, json) {
  if (u.pathname === "/api/figures/motions") {
    if (req.method !== "GET") return json(res, 405, { error: "GET required" }), true;
    const p = book.published();
    return json(res, 200, { version: p.v, at: p.at, values: p.values }), true;
  }
  if (u.pathname !== "/api/admin/figures/motions") return false;
  const me = session(req);
  if (!me) return json(res, 401, { error: "sign in with the admin wallet" }), true;
  if (!isAdmin(req)) return json(res, 403, { error: "wallet " + me + " is not an admin" }), true;
  try {
    const view = () => ({ published: book.published(), draft: book.draft(), versions: book.versions(), motions: MOTIONS, defaults: defaultMotions(), keep: KEEP_VERSIONS });
    if (req.method === "GET") return json(res, 200, view()), true;
    if (req.method !== "POST") return json(res, 405, { error: "GET or POST required" }), true;
    if (!sameSite(req)) return json(res, 403, { error: "request not from this site" }), true;
    const body = await readJson(req, 65_536);
    if (body.action === "draft") book.saveDraft(body.values);
    else if (body.action === "discard") book.discardDraft();
    else if (body.action === "publish") book.publish(body.note);
    else if (body.action === "rollback") {
      const v = Number(body.version);
      if (!Number.isSafeInteger(v) || v <= 0) throw fail(400, "no version number");
      book.rollback(v, body.note);
    } else throw fail(400, "unknown action");
    return json(res, 200, view()), true;
  } catch (e) {
    const code = e.code >= 400 && e.code < 500 ? e.code : 500;
    if (code === 500) console.error(JSON.stringify({ figure_motions_error: String(e.message || e) }));
    return json(res, code, { error: code === 500 ? "internal error" : e.message }), true;
  }
}
