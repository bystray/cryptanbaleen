// «Мои кошельки» на стороне страницы. Вошедшему список отдаёт сервер (/api/me/wallets), без входа он лежит в этом браузере.
// При первом входе список из браузера переносится на сервер, если там ещё пусто.
const LS = "bln-my-wallets";
export const MAX_WALLETS = 20;

const EVM = /^0x[0-9a-fA-F]{40}$/, SOLANA = /^[1-9A-HJ-NP-Za-km-z]{32,44}$/;
/** Адрес EVM в нижнем регистре, Solana как есть; null — не адрес. */
export const normWallet = (s) => { const a = String(s ?? "").trim(); return EVM.test(a) ? a.toLowerCase() : SOLANA.test(a) ? a : null; };
export const chainOf = (w) => (w.startsWith("0x") ? "evm" : "solana");

function readLocal() {
  try {
    const v = JSON.parse(localStorage.getItem(LS) || "[]");
    return Array.isArray(v) ? v.filter((x) => x && normWallet(x.wallet)).map((x) => ({ wallet: normWallet(x.wallet), label: String(x.label || "").slice(0, 40) })) : [];
  } catch { return []; }
}
function writeLocal(list) { try { localStorage.setItem(LS, JSON.stringify(list)); return true; } catch { return false; } }

async function server(method, body) {
  const r = await fetch("/api/me/wallets", { method, credentials: "same-origin", headers: { "content-type": "application/json", "x-gate-quiet": "1" }, body: body && JSON.stringify(body) });
  if (r.status === 401) return null;
  const j = await r.json();
  if (!r.ok) throw new Error(j.error || r.status);
  return j;
}

/** { wallets: [{wallet, label}], where: "server" | "local", address } */
export async function loadMine() {
  let s = null;
  try { s = await server("GET"); } catch { /* сервер недоступен: остаётся список браузера */ }
  if (!s) return { wallets: readLocal(), where: "local", address: null };
  const local = readLocal();
  if (!s.wallets.length && local.length) {
    try { s = await server("PUT", { wallets: local }); writeLocal([]); } catch { /* перенесём в следующий раз */ }
  }
  return { wallets: s.wallets, where: "server", address: s.address };
}

/** Сохраняет список туда же, откуда он пришёл; возвращает сохранённый вид. */
export async function saveMine(where, wallets) {
  if (where === "server") {
    const s = await server("PUT", { wallets });
    if (s) return { wallets: s.wallets, where: "server", address: s.address };
  }
  if (!writeLocal(wallets)) throw new Error("the browser won't let the list be saved (private mode?)");
  return { wallets, where: "local", address: null };
}

/** Строки «адрес [подпись]» из вставленного текста; неверные — в bad. */
export function parseLines(text) {
  const ok = [], bad = [];
  for (const line of String(text).split(/[\n;]+/)) {
    const s = line.trim();
    if (!s) continue;
    const parts = s.split(/[\s,]+/);
    /* несколько адресов в строке через пробел или запятую — каждый отдельно, без подписи */
    if (parts.length > 1 && parts.every(normWallet)) { ok.push(...parts.map((p) => ({ wallet: normWallet(p), label: "" }))); continue; }
    const m = s.match(/^(\S+?)[\s,]+(.*)$/) || [s, s, ""];
    const w = normWallet(m[1]);
    if (w) ok.push({ wallet: w, label: m[2].trim().slice(0, 40) }); else bad.push(m[1]);
  }
  return { ok, bad };
}

/**
 * Кнопки токенов по значимости позиции своих кошельков: сначала токены с самой дорогой позицией (при равенстве больше доля эмиссии),
 * токены без позиции в конце в прежнем порядке. summary — ответ /api/mine-all; без него порядок не меняется.
 */
export function sortTokens(list, summary) {
  const pos = (t) => summary?.tokens?.[t.key];
  const held = list.filter((t) => pos(t)).sort((a, b) => (pos(b).value ?? -1) - (pos(a).value ?? -1) || pos(b).pct - pos(a).pct);
  return [...held, ...list.filter((t) => !pos(t))];
}

/** Последняя сводка /api/mine-all: из неё же красятся вкладки (tintTabs), второго запроса нет. */
export let lastSummary = null;

/** Список токенов в порядке позиции своих кошельков; wallets — адреса. Без своих кошельков и при любой ошибке — как есть. */
export async function orderTokens(list, wallets) {
  const addrs = (wallets ?? []).filter(normWallet);
  lastSummary = null;
  if (!addrs.length) return list;
  try {
    const r = await fetch("/api/mine-all?addrs=" + encodeURIComponent(addrs.slice(0, MAX_WALLETS).join(",")), { credentials: "same-origin", headers: { "x-gate-quiet": "1" } });
    if (!r.ok) return list;
    lastSummary = await r.json();
    return sortTokens(list, lastSummary);
  } catch { return list; }
}

/** Цвет вкладки по доходности: плавная шкала, насыщенность растёт с процентом и упирается в потолок на ±100 %. Меньше ±1 % — без цвета. */
export const TINT_CAP = 100, TINT_FLAT = 1;
export function tintOf(ret) {
  if (ret == null || !Number.isFinite(ret) || Math.abs(ret) < TINT_FLAT) return null;
  const k = Math.min(Math.abs(ret), TINT_CAP) / TINT_CAP, [r, g, b] = ret > 0 ? [34, 160, 90] : [215, 60, 60];
  return { bg: `rgba(${r},${g},${b},${(0.08 + 0.24 * k).toFixed(3)})`, border: `rgba(${r},${g},${b},${(0.35 + 0.5 * k).toFixed(3)})` };
}

/** Текст подсказки и подписи вкладки: стрелка и процент, «≈» при неполных данных, «закрыта» у вышедших из токена. */
export function tintText(x) {
  const n = Math.round(Math.abs(x.ret) * 10) / 10, sign = x.ret > 0 ? "▲ +" : x.ret < 0 ? "▼ −" : "";
  return "Your result: " + (x.approx ? "≈ " : "") + sign + n.toLocaleString("en-US") + " %" + (x.held ? "" : " (position closed)");
}

/** Красит вкладки токенов (.tab[data-k]) по доходности своих кошельков; returns — поле ответа /api/mine-all. Закрытые позиции бледнее. */
export function tintTabs(container, returns) {
  for (const b of container.querySelectorAll(".tab[data-k]")) {
    const x = returns?.[b.dataset.k], t = x && tintOf(x.ret);
    b.style.background = b.style.borderColor = "";
    if (!t) continue;
    b.style.background = x.held ? t.bg : t.bg.replace(/,([\d.]+)\)$/, (_, a) => "," + (a * 0.6).toFixed(3) + ")");
    if (!b.matches('[aria-selected="true"]')) b.style.borderColor = t.border;
    const text = tintText(x);
    b.title = text; b.setAttribute("aria-label", [...b.childNodes].filter((n) => n.nodeType === 3).map((n) => n.textContent).join("").trim() + ". " + text); // имя — только свой текст вкладки, без иконки и значка меток
  }
}
