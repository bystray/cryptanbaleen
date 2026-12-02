// Метки кошельков на стороне страницы. Личные видит только автор, открытые (их делает администратор) — вошедшие.
// Данные: /api/me/labels. Без входа сервер отвечает 401: тогда меток нет и ставить их нельзя.

/** [ключ, название, цвет значка]. Порядок — как в списке выбора. */
export const CATEGORIES = [
  ["mine", "Мой", "#e6b400"], ["friend", "Знакомый", "#378ADD"], ["team", "Команда токена", "#7C3AED"], ["bot", "Бот", "#888780"],
  ["service", "Биржа или сервис", "#0F6E56"], ["suspect", "Подозрительный", "#E24B4A"], ["other", "Другое", "#5F5E5A"],
];
export const categoryName = (key) => CATEGORIES.find((c) => c[0] === key)?.[1] ?? "Другое";
export const categoryColor = (key) => CATEGORIES.find((c) => c[0] === key)?.[2] ?? "#5F5E5A";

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

const best = (list, wallet, token) => list.find((l) => l.wallet === wallet && l.token === token) ?? list.find((l) => l.wallet === wallet && l.token == null) ?? null;
/** Метки кошелька в этом токене: своя и открытая. Метка на токен важнее метки на все токены. */
export const pickLabels = (data, wallet, token) => ({ own: best(data?.own ?? [], wallet, token), open: best(data?.shared ?? [], wallet, token) });
/** Метка для показа на схеме: своя важнее открытой. */
export function shownLabel(data, wallet, token) {
  const { own, open } = pickLabels(data, wallet, token);
  return own ?? open;
}
