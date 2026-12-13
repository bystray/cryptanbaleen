// Ряд «Not on site» в режиме «смотреть как»: позиции человека в токенах, которых нет на сайте, и карточка токена по нажатию.
// Остатки берутся из сохранённых (раздел Tokens, только администратору), рынок и ссылки проекта — у DexScreener при открытии карточки.
import { getViewAs, loadMine } from "/my-wallets.js";
import { fmtAmount, fmtUsd } from "/tokens-core.js";
import { money } from "/token-picker.js";

export const idOf = (t) => t.chain + "|" + t.token;

const el = (tag, cls, text) => { const e = document.createElement(tag); if (cls) e.className = cls; if (text != null) e.textContent = text; return e; };
const day = (t) => new Date(t).toLocaleDateString("en-GB", { day: "numeric", month: "short" });
const when = (t) => new Date(t).toLocaleString("en-GB", { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" });
const IMAGE = /^https:\/\/cdn\.dexscreener\.com\//; // другим адресам картинок в страницу хода нет

const CSS = `
.tp-note { flex:0 0 100%; font-size:12px; color:var(--muted, #6a7280); }
body.of-open main { display:none; }
.tp .tab .of-mc { font-size:11px; font-weight:400; color:var(--muted, #6a7280); font-variant-numeric:tabular-nums; border-left:1px solid var(--line, #d3dde4); padding-left:7px; margin-left:-2px; }
.tp .tab[aria-expanded="true"] { border-color:var(--accent, #2f6bff); color:var(--accent, #2f6bff); }
.of-card { flex:0 0 100%; box-sizing:border-box; padding:14px 16px; background:var(--surface, #fff); border:1px solid var(--line, #d3dde4); border-radius:14px; font-size:13px; text-align:left; }
.of-hd { display:flex; align-items:center; gap:12px; }
.of-hd .tid-ic { width:40px; height:40px; }
.of-hd > div { flex:1; min-width:0; }
.of-hd b { font-size:16px; }
.of-sub { color:var(--muted, #6a7280); font-size:12.5px; overflow-wrap:anywhere; }
.of-btn { all:unset; cursor:pointer; color:var(--muted, #6a7280); padding:2px 6px; border-radius:6px; }
.of-btn:hover { color:var(--accent, #2f6bff); }
.of-btn:focus-visible { outline:2px solid var(--accent, #2f6bff); }
.of-x { align-self:flex-start; font-size:18px; line-height:1; }
.of-links { display:flex; flex-wrap:wrap; gap:6px; margin:10px 0; }
.of-links a { border:1px solid var(--line, #d3dde4); border-radius:999px; padding:3px 12px; font-size:12.5px; color:var(--accent, #2f6bff); text-decoration:none; }
.of-stats { display:grid; grid-template-columns:repeat(auto-fit, minmax(110px, 1fr)); gap:8px; }
.of-stats div { background:color-mix(in srgb, currentColor 5%, transparent); border-radius:8px; padding:8px 10px; }
.of-stats span { display:block; font-size:12px; color:var(--muted, #6a7280); }
.of-stats b { font-weight:600; font-size:15px; font-variant-numeric:tabular-nums; }
.of-stats .up { color:var(--up, #12865a); } .of-stats .down { color:var(--down, #c43c3c); }
.of-card table { width:100%; border-collapse:collapse; margin-top:12px; font:13px var(--font-body, inherit); font-variant-numeric:tabular-nums; background:none; }
.of-card th { position:static; font:400 12px var(--font-body, inherit); text-transform:none; letter-spacing:0; background:none; border:0; color:var(--muted, #6a7280); text-align:right; padding:0 0 3px; }
.of-card td { font:13px var(--font-body, inherit); text-align:right; padding:6px 0; border-top:1px solid var(--line, #d3dde4); }
.of-card th:first-child, .of-card td:first-child { text-align:left; overflow-wrap:anywhere; }
.of-card tr.me td:first-child { font-weight:600; }`;

/** Позиции человека вне сайта или null: не в режиме «смотреть как», не администратор, сервер не ответил. */
export async function loadOffsite() {
  if (!getViewAs()) return null;
  const mine = await loadMine();
  if (mine.where !== "viewas") return null;
  const r = await fetch("/api/admin/holdings?offsite=" + encodeURIComponent(mine.wallets.map((w) => w.wallet).join(",")), { credentials: "same-origin", headers: { "x-gate-quiet": "1" } });
  if (!r.ok) return null;
  if (!document.getElementById("of-css")) { const st = el("style"); st.id = "of-css"; st.textContent = CSS; document.head.append(st); }
  return r.json();
}

/** Картинка токена со значком сети; без картинки — буквы. */
function icon(t, small) {
  const net = window.tokenNet?.(t.chain), box = el("span", small ? "tid-ic tid-ic-s" : "tid-ic");
  box.append(el("span", "ph", (t.symbol || "?").replace(/[^\p{L}\p{N}]/gu, "").slice(0, 2).toUpperCase()));
  if (IMAGE.test(t.image)) {
    const img = el("img"); img.alt = ""; img.referrerPolicy = "no-referrer";
    img.onload = () => { box.firstChild.style.display = "none"; };
    img.onerror = () => img.remove();
    img.src = t.image; box.append(img);
  }
  if (net) { const b = el("span", "tid-net"); b.title = "Network: " + net.name; b.innerHTML = '<svg viewBox="0 0 16 16" aria-hidden="true">' + net.mark + "</svg>"; box.append(b); }
  return box;
}

/** Кнопки ряда и строка под ними; open — id открытой карточки. */
export function row(data, open) {
  const chips = data.tokens.map((t) => {
    const b = el("button", "tab tp-off"); b.type = "button"; b.dataset.off = idOf(t); b.setAttribute("aria-expanded", String(idOf(t) === open));
    b.append(icon(t, true), t.symbol || t.token.slice(0, 6), el("small", "tp-v", money(t.value)));
    if (t.cap) b.append(el("small", "of-mc", "MC " + money(t.cap)));
    const names = "Labeled wallets now:" + t.people.length + " — " + t.people.map((p) => p.name).join(", "), badge = el("span", "tab-lb", String(t.people.length));
    badge.title = names; badge.setAttribute("aria-label", names); badge.setAttribute("role", "img");
    b.append(badge);
    return b;
  });
  const note = "Not on Baleen yet · value only, no entry price · smallest market cap first" +
    (data.at ? " · balances as of " + when(data.at) : "") + (data.loaded < data.wallets ? " · " + data.loaded + " of " + data.wallets + " wallets loaded" : "");
  return [...chips, el("span", "tp-note", note)];
}

/** Ссылка проекта годится только https; подпись — по настоящему адресу, а не по тому, что прислали. */
function safeUrl(s) {
  try { const u = new URL(s); return u.protocol === "https:" && !u.username && !u.password ? u : null; } catch { return null; }
}
function projectLinks(info) {
  const out = [];
  for (const w of info?.websites ?? []) { const u = safeUrl(w.url); if (u) out.push([u.hostname.replace(/^www\./, ""), u.href]); }
  for (const s of info?.socials ?? []) {
    const u = safeUrl(s.url);
    if (!u) continue;
    const host = u.hostname.replace(/^www\./, ""), path = u.pathname.replace(/^\/|\/$/g, "");
    out.push([host === "x.com" || host === "twitter.com" ? "X @" + path.split("/")[0] : host === "t.me" ? "Telegram" : host, u.href]);
  }
  return out.slice(0, 6);
}

function link(text, href) {
  const a = el("a", null, text); a.href = href; a.target = "_blank"; a.rel = "noopener noreferrer nofollow"; a.title = href;
  return a;
}

/** Рынок токена у DexScreener: самый ликвидный пул, где он базовый. null — пулов нет; отказ — ошибка. */
export function bestPair(pairs, t) {
  const same = (a) => (t.chain === "solana" ? a === t.token : String(a).toLowerCase() === t.token);
  const own = pairs.filter((p) => same(p.baseToken?.address)).sort((a, b) => (b.liquidity?.usd ?? 0) - (a.liquidity?.usd ?? 0));
  if (!own.length) return null;
  const opened = Math.min(...own.map((p) => p.pairCreatedAt).filter(Boolean));
  return { ...own[0], opened: Number.isFinite(opened) ? opened : null, info: own.find((p) => p.info?.websites || p.info?.socials)?.info };
}

function stats(p) {
  const box = el("div", "of-stats"), usd = (v) => (v > 0 ? fmtUsd(v) : "—"), change = p.priceChange?.h24, tx = p.txns?.h24;
  const add = (name, value, cls) => { const d = el("div"); d.append(el("span", null, name), el("b", cls, value)); box.append(d); };
  add("Market cap", usd(p.marketCap ?? p.fdv));
  add("Liquidity", usd(p.liquidity?.usd));
  add("Volume 24 h", usd(p.volume?.h24));
  add("Price 24 h", change == null ? "—" : (change > 0 ? "+" : change < 0 ? "−" : "") + Math.abs(change) + "%", change > 0 ? "up" : change < 0 ? "down" : "");
  add("Buys / sells 24 h", tx ? tx.buys + " / " + tx.sells : "—");
  return box;
}

export function card(t, close) {
  const box = el("div", "of-card"), net = window.tokenNet?.(t.chain);
  box.setAttribute("role", "region"); box.setAttribute("aria-label", "Token " + t.symbol);

  const head = el("div", "of-hd"), text = el("div"), title = el("div"), sub = el("div", "of-sub");
  title.append(el("b", null, t.symbol), " ", el("span", "of-sub", [t.name, net?.name].filter(Boolean).join(" · ")));
  const copy = el("button", "of-btn", "⧉"), age = el("span");
  copy.type = "button"; copy.title = "Copy address " + t.token; copy.setAttribute("aria-label", "Copy token address");
  copy.onclick = async () => {
    const ok = await Promise.resolve().then(() => navigator.clipboard.writeText(t.token)).then(() => true, () => false);
    if (!ok) return void window.prompt("Copy the address", t.token);
    copy.textContent = "copied"; setTimeout(() => { copy.textContent = "⧉"; }, 1200);
  };
  sub.append(t.token.slice(0, 6) + "…" + t.token.slice(-4), copy, age);
  text.append(title, sub);
  const x = el("button", "of-btn of-x", "×"); x.type = "button"; x.setAttribute("aria-label", "Close"); x.onclick = close;
  head.append(icon(t, false), text, x);

  const links = el("div", "of-links"), market = el("div");
  const fixed = [["DexScreener", "https://dexscreener.com/" + t.chain + "/" + encodeURIComponent(t.token)], ...(net ? [["Explorer", net.explorer + encodeURIComponent(t.token)]] : [])];
  links.append(...fixed.map(([n, h]) => link(n, h)));
  market.append(el("div", "of-sub", "Loading market data…"));

  const table = el("table"), hr = el("tr");
  for (const h of ["Labeled holders", "Tokens", "Value", "First got"]) hr.append(el("th", null, h));
  table.append(hr);
  for (const p of t.people) {
    const tr = el("tr", p.viewed ? "me" : null);
    tr.append(el("td", null, p.name), el("td", null, fmtAmount(p.amount)), el("td", null, money(p.value)), el("td", null, p.first ? day(p.first) : "—"));
    table.append(tr);
  }
  box.append(head, links, market, table);

  fetch("https://api.dexscreener.com/tokens/v1/" + t.chain + "/" + encodeURIComponent(t.token), { credentials: "omit", referrerPolicy: "no-referrer" })
    .then((r) => (r.ok ? r.json() : Promise.reject(new Error(String(r.status)))))
    .then((pairs) => {
      const p = bestPair(Array.isArray(pairs) ? pairs : [], t);
      if (!p) return market.replaceChildren(el("div", "of-sub", "DexScreener has no pool for this token."));
      if (p.opened) age.textContent = " · pool opened " + day(p.opened) + ", " + Math.max(0, Math.floor((Date.now() - p.opened) / 86400_000)) + " days ago";
      const own = projectLinks(p.info);
      links.prepend(...own.map(([n, h]) => link(n, h)));
      market.replaceChildren(stats(p), ...(own.length ? [el("div", "of-sub", "Project links are supplied by the project, not checked by Baleen.")] : []));
    })
    .catch(() => market.replaceChildren(el("div", "of-sub", "No market data from DexScreener right now.")));
  return box;
}
