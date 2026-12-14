// Кнопка Cash в начале ряда позиций и разбивка по кошелькам и стейблкоинам под рядом. Свои кошельки или смотримого человека; пока только администратору.
import { loadMine } from "/my-wallets.js";

const CSS = `
.tp .tab.tp-cash { border-style:dashed; }
.tp .tab.tp-cash[aria-expanded="true"] { border-color:var(--accent, #2f6bff); color:var(--accent, #2f6bff); }
.tp-cash-card { flex:0 0 100%; display:flex; justify-content:flex-start; }
.tp-cash-card div { width:min(340px, 100%); box-sizing:border-box; padding:10px 14px; background:var(--surface, #fff); border:1px solid var(--line, #d3dde4); border-radius:14px; font-size:13px; text-align:left; }
.tp-cash-card p { display:flex; justify-content:space-between; gap:12px; margin:0; padding:4px 0; font-variant-numeric:tabular-nums; }
.tp-cash-card span, .tp-cash-card small { color:var(--muted, #6a7280); }
.tp-cash-card p.sum { border-top:1px solid var(--line, #d3dde4); font-weight:600; }
.tp-cash-card p.who { border-top:1px solid var(--line, #d3dde4); margin-top:4px; padding-top:8px; font-weight:600; }
.tp-cash-card p.who:first-child { border-top:0; margin-top:0; padding-top:4px; }
.tp-cash-card p.who { align-items:center; padding-bottom:2px; }
.tp-cash-card .tag { min-width:0; overflow:hidden; text-overflow:ellipsis; white-space:nowrap; padding:1px 9px; border:1px solid var(--line, #d3dde4); border-radius:999px; color:inherit; }
.tp-cash-card a.tag { border-style:dashed; color:var(--muted, #6a7280); }
.tp-cash-card p.addr { justify-content:flex-start; padding:0 0 2px; font-size:11.5px; }
.tp-cash-card a { font-weight:400; }
.tp-cash-card a { color:var(--muted, #6a7280); text-decoration:none; }
.tp-cash-card a:hover { color:var(--accent, #2f6bff); }
.tp-cash-card p.coin { padding:2px 0 2px 14px; color:var(--muted, #6a7280); }
.tp-cash-card small { display:block; font-size:12px; margin-top:4px; }`;

const el = (tag, cls, text) => { const e = document.createElement(tag); if (cls) e.className = cls; if (text != null) e.textContent = text; return e; };
const dollars = (v) => "$" + Math.round(v).toLocaleString("en-US");

/** Остатки или null: кошельков нет, вошедший не администратор. { stop: true } — спрашивать больше незачем. */
export async function loadCash() {
  const list = await loadMine(), where = list.where, mine = list.wallets.slice(0, 20), wallets = mine.map((w) => w.wallet);
  if (!wallets.length) return null;
  const r = await fetch("/api/admin/cash?addrs=" + encodeURIComponent(wallets.join(",")), { credentials: "same-origin", headers: { "x-gate-quiet": "1" } });
  if (r.status === 401 || r.status === 403) return { stop: true };
  if (!r.ok) return null;
  if (!document.getElementById("cash-css")) { const st = el("style"); st.id = "cash-css"; st.textContent = CSS; document.head.append(st); }
  const data = await r.json(), names = new Map(mine.map((w) => [w.wallet, w.label]));
  return { ...data, viewing: where === "viewas", wallets: data.wallets.map((w) => ({ ...w, name: names.get(w.wallet) || "" })) };
}

/** Название кошелька плашкой; у своего безымянного — ссылка туда, где его дать. */
function tag(name, viewing) {
  if (name) { const s = el("span", "tag", name); s.title = name; return s; }
  if (viewing) return el("span");
  const a = el("a", "tag", "+ name"); a.href = "/me"; a.title = "Name this wallet on My wallets";
  return a;
}

/** Адрес коротко, ссылкой на обозреватель сети, если она известна. */
function address(wallet) {
  const net = window.tokenNet?.(wallet.startsWith("0x") ? "robinhood" : "solana"), text = wallet.slice(0, 6) + "…" + wallet.slice(-4);
  if (!net) return el("span", null, text);
  const a = el("a", null, text + " ↗"); a.href = net.explorer + encodeURIComponent(wallet); a.target = "_blank"; a.rel = "noopener noreferrer nofollow"; a.title = wallet;
  return a;
}

/** Доля денег в процентах от денег и токенов; null — стоимость токенов неизвестна. */
export const cashShare = (total, inTokens) => (inTokens == null || !(total + inTokens > 0) ? null : Math.round((total / (total + inTokens)) * 100));

/** short — деньги коротко ($10.2k), от ряда токенов. */
export function chip(data, inTokens, open, short) {
  const b = el("button", "tab tp-cash"), share = cashShare(data.total, inTokens);
  b.type = "button"; b.dataset.cash = "1"; b.setAttribute("aria-expanded", String(open));
  b.title = "Stablecoins on the wallets" + (data.failed.length ? " — incomplete, no answer from " + data.failed.join(", ") : "");
  b.append("Cash", el("small", "tp-v", (data.failed.length ? "≈" : "") + short(data.total) + (share == null ? "" : " · " + share + "%")));
  return b;
}

export function card(data, inTokens) {
  const box = el("div", "tp-cash-card"), body = el("div");
  box.setAttribute("role", "region"); box.setAttribute("aria-label", "Cash");
  const plain = (node) => { node.style.color = "inherit"; return node; };
  const line = (left, value, cls) => { const p = el("p", cls); p.append(typeof left === "string" ? plain(el("span", null, left)) : left, plain(el("span", null, dollars(value)))); body.append(p); };
  for (const w of data.wallets) {
    line(tag(w.name, data.viewing), w.total, "who");
    const p = el("p", "addr"); p.append(address(w.wallet)); body.append(p);
    for (const i of w.items) line(i.symbol + " · " + i.chain, i.amount, "coin");
  }
  line("Cash", data.total, "sum");
  if (inTokens != null) line("In tokens", inTokens);
  body.append(el("small", null, "Stablecoins only, counted at $1. ETH, SOL and HYPE are not included." + (data.failed.length ? " No answer from " + data.failed.join(", ") + ": the sum is incomplete." : "")));
  box.append(body);
  return box;
}
