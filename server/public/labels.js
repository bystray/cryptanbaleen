// Метки кошельков на стороне страницы. Личные видит только автор, открытые (их делает администратор) — вошедшие.
// Данные: /api/me/labels. Без входа сервер отвечает 401: тогда меток нет и ставить их нельзя.

import { CATEGORIES, categoryName, categoryColor, pickLabels, shownLabel, labeledWallets, categoryCounts, categorySummary, labelPeople, viewAsPeople } from "/labels-core.js";
export { CATEGORIES, categoryName, categoryColor, pickLabels, shownLabel, labeledWallets, categoryCounts, categorySummary, labelPeople, viewAsPeople };

let cache = null;
const call = async (method, body) => {
  const r = await fetch("/api/me/labels", { method, credentials: "same-origin", headers: { "content-type": "application/json", "x-gate-quiet": "1" }, body: body && JSON.stringify(body) });
  if (r.status === 401) return null;
  const j = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(j.error || "error " + r.status);
  return j;
};

/** { signedIn, address, admin, max, own, shared }. Ответ запоминается до изменения меток или входа. */
export function loadLabels(force = false) {
  if (!cache || force) cache = call("GET").then((j) => (j ? { signedIn: true, ...j } : { signedIn: false, own: [], shared: [] }), () => ({ signedIn: false, own: [], shared: [], failed: true }));
  return cache;
}
let countsCache = null;
const changed = () => { cache = null; countsCache = null; window.dispatchEvent(new CustomEvent("labels:change")); };
window.addEventListener("gate:change", changed);

/** Сохраняет одну метку: { wallet, token, name, category, note, link, public }. */
export async function saveLabel(label) {
  const j = await call("PUT", label);
  if (!j) throw new Error("sign in with a wallet to set labels");
  changed();
  return j.label;
}
/** Удаляет свою метку; { public: true } — открытую (только администратор). */
export async function deleteLabel({ wallet, token = null, open = false }) {
  const j = await call("DELETE", { wallet, token, public: open });
  if (!j) throw new Error("sign in with a wallet to set labels");
  changed();
}

/** { ключ токена: { holding: [названия], exited: [названия] } } — помеченные кошельки по токенам; без входа пусто. */
export function loadLabelCounts() {
  if (!countsCache) {
    countsCache = fetch("/api/me/label-counts", { credentials: "same-origin", headers: { "x-gate-quiet": "1" } })
      .then((r) => (r.ok ? r.json().then((j) => j.counts) : {}), () => ({}));
  }
  return countsCache;
}

/** Серый кружок с числом в правом верхнем углу кнопки токена: сколько помеченных кошельков в нём сейчас; подсказка называет их. */
export function markTabs(container) {
  if (!container) return;
  if (!document.getElementById("tab-lb-css")) {
    const st = document.createElement("style");
    st.id = "tab-lb-css";
    st.textContent = `
    #tabs { padding-top:6px; row-gap:10px; }
    #tabs .tab { position:relative; }
    #tabs .tab-lb { position:absolute; top:-7px; right:-5px; min-width:16px; height:16px; padding:0 4px; box-sizing:border-box; border-radius:999px; font-size:10px; font-weight:500; line-height:14px; text-align:center; font-variant-numeric:tabular-nums;
      background:var(--bg-surface, var(--card, #fff)); color:var(--text-muted, var(--mute, #6a7280)); border:1px solid var(--border-strong, var(--line, #c9cfd8)); }`;
    document.head.appendChild(st);
  }
  const paint = async () => {
    const counts = await loadLabelCounts();
    for (const b of container.querySelectorAll(".tab[data-k]")) {
      b.querySelector(".tab-lb")?.remove();
      const c = counts[b.dataset.k];
      if (!c?.holding.length) continue;
      const badge = document.createElement("span"), text = "Labeled wallets now:" + c.holding.length + " — " + c.holding.join(", ") + (c.exited.length ? ". Exited: " + c.exited.join(", ") : "");
      badge.className = "tab-lb"; badge.textContent = String(c.holding.length); badge.title = text; badge.setAttribute("role", "img"); badge.setAttribute("aria-label", text);
      b.append(badge);
    }
  };
  paint();
  if (!container.dataset.lbBound) { container.dataset.lbBound = "1"; window.addEventListener("labels:change", paint); }
}
