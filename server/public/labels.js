// Метки кошельков на стороне страницы. Личные видит только автор, открытые (их делает администратор) — вошедшие.
// Данные: /api/me/labels. Без входа сервер отвечает 401: тогда меток нет и ставить их нельзя.

import { CATEGORIES, categoryName, categoryColor, pickLabels, shownLabel, labeledWallets, categoryCounts, categorySummary } from "/labels-core.js";
export { CATEGORIES, categoryName, categoryColor, pickLabels, shownLabel, labeledWallets, categoryCounts, categorySummary };

let cache = null;
const call = async (method, body) => {
  const r = await fetch("/api/me/labels", { method, credentials: "same-origin", headers: { "content-type": "application/json", "x-gate-quiet": "1" }, body: body && JSON.stringify(body) });
  if (r.status === 401) return null;
  const j = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(j.error || "ошибка " + r.status);
  return j;
};

/** { signedIn, address, admin, max, own, shared }. Ответ запоминается до изменения меток или входа. */
export function loadLabels(force = false) {
  if (!cache || force) cache = call("GET").then((j) => (j ? { signedIn: true, ...j } : { signedIn: false, own: [], shared: [] }), () => ({ signedIn: false, own: [], shared: [], failed: true }));
  return cache;
}
const changed = () => { cache = null; window.dispatchEvent(new CustomEvent("labels:change")); };
window.addEventListener("gate:change", () => { cache = null; window.dispatchEvent(new CustomEvent("labels:change")); });

/** Сохраняет одну метку: { wallet, token, name, category, note, link, public }. */
export async function saveLabel(label) {
  const j = await call("PUT", label);
  if (!j) throw new Error("войдите кошельком, чтобы ставить метки");
  changed();
  return j.label;
}
/** Удаляет свою метку; { public: true } — открытую (только администратор). */
export async function deleteLabel({ wallet, token = null, open = false }) {
  const j = await call("DELETE", { wallet, token, public: open });
  if (!j) throw new Error("войдите кошельком, чтобы ставить метки");
  changed();
}
