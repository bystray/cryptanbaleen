// Выбор токена над Заливом, Позициями и Пузырями: строка «My positions» (токены, где сидят свои кошельки, по стоимости),
// поиск по символу, названию и адресу контракта и панель «All tokens» с группами: свои позиции, закрытые позиции с результатом,
// избранное (звёздочка), недавние и остальные по морям (сетям) от A до Z.
// Без своих кошельков строка показывает недавние токены. Избранное вошедшего хранит сервер (/api/me/favorites), без входа — браузер.
// В режиме «смотреть как» администратору есть третий переключатель «Not on site»: позиции человека вне сайта (offsite.js).
// В режиме «смотреть как» пустые переключатели не показываются, и свои недавние токены вместо чужих позиций не подставляются.
// Администратору первой в ряду позиций — кнопка Cash: стейблкоины на кошельках (cash.js).
// Кнопки строки — .tab[data-k]: их по-прежнему красят tintTabs (доходность) и markTabs (помеченные кошельки).

const FAV_LS = "bln-fav-tokens", RECENT_LS = "bln-recent-tokens", MODE_LS = "bln-row-mode", RECENT_MAX = 5;
const SEAS = [["robinhood", "Robinhood"], ["solana", "Solana"], ["elysium", "Elysium"]];

const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);
const readLs = (k) => { try { const v = JSON.parse(localStorage.getItem(k) || "[]"); return Array.isArray(v) ? v.filter((x) => typeof x === "string") : []; } catch { return []; } };
const viewingAs = () => { try { return !!sessionStorage.getItem("bln-view-as"); } catch { return false; } };
const writeLs = (k, v) => { try { localStorage.setItem(k, JSON.stringify(v)); } catch { /* приватный режим: без запоминания */ } };

/** Деньги коротко: $950, $12.3k, $1.4M. */
export function money(v) {
  if (v == null || !Number.isFinite(v)) return "";
  const a = Math.abs(v), s = v < 0 ? "−$" : "$";
  if (a >= 1e6) return s + (a / 1e6).toFixed(a >= 1e7 ? 0 : 1) + "M";
  if (a >= 1e3) return s + (a / 1e3).toFixed(a >= 1e4 ? 0 : 1) + "k";
  return s + a.toFixed(0);
}
/** Доходность стрелкой: ▲ +12 %, ▼ −4.5 %; «≈» при неполных данных. */
export function retText(x) {
  if (!x || x.ret == null || !Number.isFinite(x.ret)) return "";
  const n = Math.abs(x.ret), v = n >= 10 ? Math.round(n) : Math.round(n * 10) / 10;
  return (x.approx ? "≈" : "") + (x.ret > 0 ? "▲ +" : x.ret < 0 ? "▼ −" : "") + v.toLocaleString("en-US") + "%";
}
const retCls = (x) => (x?.ret > 0 ? "up" : x?.ret < 0 ? "down" : "");

/**
 * Группы панели. list — /api/tokens; summary — /api/mine-all ({tokens, returns}) или null; favs, recent — ключи.
 * Возвращает [{id, title, items:[token]}] без пустых групп. Без запроса: свои позиции по стоимости, закрытые по результату,
 * избранное и недавние в своём порядке, затем остальные (не свои и не закрытые) по морям A–Z.
 * С запросом — одна группа «Matches»: совпадение в начале символа выше, затем в символе, названии, адресе.
 */
export function pickerGroups(list, { summary = null, favs = [], recent = [], query = "" } = {}) {
  const byKey = new Map(list.map((t) => [t.key, t]));
  const held = summary?.tokens ?? {}, rets = summary?.returns ?? {};
  const q = query.trim().toLowerCase();
  if (q) {
    const rank = (t) => {
      const s = t.symbol.toLowerCase(), n = (t.name ?? "").toLowerCase(), a = (t.address ?? "").toLowerCase();
      if (s === q) return 0; if (s.startsWith(q)) return 1; if (s.includes(q)) return 2; if (n.includes(q)) return 3;
      if (q.length >= 3 && a.includes(q)) return 4; return 9;
    };
    const items = list.map((t) => [rank(t), t]).filter(([r]) => r < 9).sort((a, b) => a[0] - b[0] || a[1].symbol.localeCompare(b[1].symbol)).map(([, t]) => t);
    return [{ id: "match", title: "Matches", items }];
  }
  const mine = list.filter((t) => held[t.key]).sort((a, b) => (held[b.key].value ?? -1) - (held[a.key].value ?? -1) || held[b.key].pct - held[a.key].pct);
  const closed = list.filter((t) => !held[t.key] && rets[t.key] && !rets[t.key].held).sort((a, b) => (rets[b.key].usd ?? rets[b.key].ret) - (rets[a.key].usd ?? rets[a.key].ret));
  const pick = (keys) => keys.map((k) => byKey.get(k)).filter(Boolean);
  const taken = new Set([...mine, ...closed].map((t) => t.key));
  const groups = [
    { id: "mine", title: "My positions", items: mine },
    { id: "closed", title: "Closed positions", items: closed },
    { id: "fav", title: "Favourites", items: pick(favs) },
    { id: "recent", title: "Recent", items: pick(recent) },
  ];
  for (const [chain, name] of SEAS) {
    groups.push({ id: "sea-" + chain, title: name, items: list.filter((t) => (t.chain ?? "robinhood") === chain && !taken.has(t.key)).sort((a, b) => a.symbol.localeCompare(b.symbol)) });
  }
  const known = new Set(SEAS.map(([c]) => c));
  groups.push({ id: "sea-other", title: "Other", items: list.filter((t) => !known.has(t.chain ?? "robinhood") && !taken.has(t.key)).sort((a, b) => a.symbol.localeCompare(b.symbol)) });
  return groups.filter((g) => g.items.length);
}

/** Строка над страницей: свои позиции по стоимости, без них — недавние; текущий токен добавляется, если его там нет. */
export function rowTokens(list, { summary = null, recent = [], current = null, max = 8 } = {}) {
  const byKey = new Map(list.map((t) => [t.key, t]));
  const held = summary?.tokens ?? {};
  const mine = list.filter((t) => held[t.key]).sort((a, b) => (held[b.key].value ?? -1) - (held[a.key].value ?? -1) || held[b.key].pct - held[a.key].pct);
  let row = mine.length ? mine : recent.map((k) => byKey.get(k)).filter(Boolean);
  if (!row.length) row = list.filter((t) => t.built).slice(0, 5); // первое посещение: несколько токенов, чтобы строка не пустовала
  row = row.slice(0, max);
  const cur = current && byKey.get(current);
  if (cur && !row.includes(cur)) row = [...row, cur];
  return { row, lead: mine.length ? "My positions" : "Recent" };
}

/** Строка в режиме «Watching»: избранное в порядке добавления; ключи, которых нет в списке токенов, пропускаются. */
export function watchTokens(list, { favs = [], max = 12 } = {}) {
  const byKey = new Map(list.map((t) => [t.key, t]));
  return favs.map((k) => byKey.get(k)).filter(Boolean).slice(0, max);
}

/* ── избранное: сервер для вошедшего, браузер без входа; при первом входе браузерное переносится на сервер ── */
async function favServer(method, keys) {
  const r = await fetch("/api/me/favorites", { method, credentials: "same-origin", headers: { "content-type": "application/json", "x-gate-quiet": "1" }, body: keys && JSON.stringify({ keys }) });
  if (r.status === 401) return null;
  const j = await r.json();
  if (!r.ok) throw new Error(j.error || r.status);
  return j.keys;
}
let favCache = null;
export function loadFavs() {
  if (!favCache) favCache = (async () => {
    let s = null;
    try { s = await favServer("GET"); } catch { /* сервер недоступен: избранное браузера */ }
    if (!s) return { keys: readLs(FAV_LS), where: "local" };
    const local = readLs(FAV_LS);
    if (!s.length && local.length) { try { s = await favServer("PUT", local); writeLs(FAV_LS, []); } catch { /* перенесём в следующий раз */ } }
    return { keys: s, where: "server" };
  })();
  return favCache;
}
export async function saveFavs(state) {
  if (state.where === "server") { try { const s = await favServer("PUT", state.keys); if (s) { state.keys = s; return; } } catch { /* ниже — в браузер */ } state.where = "local"; }
  writeLs(FAV_LS, state.keys);
}

export function pushRecent(key) {
  const r = [key, ...readLs(RECENT_LS).filter((k) => k !== key)].slice(0, RECENT_MAX);
  writeLs(RECENT_LS, r);
  return r;
}

const CSS = `
.tp { position:relative; display:flex; flex-wrap:wrap; align-items:center; gap:8px; width:100%; }
.tp-lead { font:500 11px var(--font-mono, ui-monospace, monospace); letter-spacing:.06em; text-transform:uppercase; color:var(--muted, var(--text-muted, #6a7280)); margin-right:2px; }
.tp .tp-lead { text-transform:none; letter-spacing:0; margin:0; }
.tp-seg { display:inline-flex; border:1px solid var(--line, var(--border, #d3dde4)); border-radius:999px; overflow:hidden; background:var(--surface, var(--bg-surface, #fff)); }
.tp-seg button { all:unset; box-sizing:border-box; cursor:pointer; padding:5px 12px; font:500 12.5px var(--font-sans, inherit); color:var(--muted, var(--text-muted, #6a7280)); white-space:nowrap; }
.tp-seg button:hover { color:var(--fg, var(--text-primary, #0c1b2a)); }
.tp-seg button[aria-pressed="true"] { background:color-mix(in srgb, var(--accent, #2f6bff) 12%, transparent); color:var(--accent, #2f6bff); }
.tp-seg button:focus-visible { outline:2px solid var(--accent, #2f6bff); outline-offset:-2px; }
.tp .tab.tp-watch, .tp .tab.tp-off { border-style:dashed; }
.tp-hint { font-size:12.5px; color:var(--muted, var(--text-muted, #6a7280)); }
.tp .tab .tp-v { font-size:11.5px; font-weight:400; font-variant-numeric:tabular-nums; color:var(--muted, var(--text-muted, #6a7280)); margin-left:-2px; }
.tp .tab .tp-v.up { color:var(--up, #12865a); } .tp .tab .tp-v.down { color:var(--down, #c43c3c); }
.tp-tools { display:flex; gap:8px; margin-left:auto; align-items:center; }
.tp-search { position:relative; display:flex; align-items:center; }
.tp-search input { width:220px; max-width:52vw; box-sizing:border-box; min-height:32px; padding:5px 30px 5px 30px; border:1px solid var(--line, var(--border, #d3dde4)); border-radius:999px;
  background:var(--surface, var(--bg-surface, #fff)); color:inherit; font:inherit; font-size:13px; }
.tp-search input:focus { outline:none; border-color:var(--accent, #2f6bff); box-shadow:0 0 0 3px color-mix(in srgb, var(--accent, #2f6bff) 18%, transparent); }
.tp-search svg { position:absolute; left:10px; width:14px; height:14px; color:var(--muted, #6a7280); pointer-events:none; }
.tp-search kbd { position:absolute; right:9px; font:11px var(--font-mono, monospace); padding:0 5px; border:1px solid var(--line, #d3dde4); border-radius:5px; color:var(--muted, #6a7280); pointer-events:none; }
.tp-search input:focus + kbd, .tp-search input:not(:placeholder-shown) + kbd { display:none; }
.tp-all { all:unset; box-sizing:border-box; cursor:pointer; display:inline-flex; align-items:center; gap:6px; min-height:32px; padding:5px 12px; border:1px solid var(--line, var(--border, #d3dde4)); border-radius:999px;
  background:var(--surface, var(--bg-surface, #fff)); font-size:13px; white-space:nowrap; }
.tp-all:hover, .tp-all[aria-expanded="true"] { border-color:var(--accent, #2f6bff); color:var(--accent, #2f6bff); }
.tp-all:focus-visible { outline:2px solid var(--accent, #2f6bff); outline-offset:2px; }
.tp-panel { position:absolute; z-index:60; top:calc(100% + 8px); right:0; width:min(560px, calc(100vw - 24px)); max-height:min(70vh, 620px); overflow:auto; box-sizing:border-box;
  padding:6px 0 10px; background:var(--surface, var(--bg-surface, #fff)); color:var(--fg, var(--text-primary, #0c1b2a)); border:1px solid var(--line, var(--border, #d3dde4)); border-radius:14px;
  box-shadow:0 18px 40px -16px rgba(12,27,42,.35), 0 2px 6px rgba(12,27,42,.08); }
.tp-g h4 { margin:10px 16px 4px; font:500 11px var(--font-mono, ui-monospace, monospace); letter-spacing:.06em; text-transform:uppercase; color:var(--muted, #6a7280); }
.tp-g h4 small { font:inherit; opacity:.7; margin-left:4px; }
.tp-it { display:grid; grid-template-columns:26px 20px minmax(0,1fr) auto; align-items:center; gap:10px; padding:5px 16px 5px 10px; cursor:pointer; }
.tp-it:hover, .tp-it.hot { background:color-mix(in srgb, var(--accent, #2f6bff) 8%, transparent); }
.tp-it.cur { box-shadow:inset 3px 0 0 var(--accent, #2f6bff); }
.tp-it.off { opacity:.45; cursor:default; }
.tp-it .tid-ic-s .tid-net { border-color:var(--surface, #fff); }
.tp-star { all:unset; cursor:pointer; width:26px; height:26px; display:inline-flex; align-items:center; justify-content:center; border-radius:6px; color:var(--muted, #6a7280); font-size:15px; line-height:1; }
.tp-star:hover { color:#d99a00; background:color-mix(in srgb, #d99a00 12%, transparent); }
.tp-star[aria-pressed="true"] { color:#d99a00; }
.tp-star:focus-visible { outline:2px solid var(--accent, #2f6bff); }
.tp-nm { min-width:0; display:flex; align-items:baseline; gap:8px; white-space:nowrap; overflow:hidden; }
.tp-nm b { font-weight:600; }
.tp-nm span { font-size:12.5px; color:var(--muted, #6a7280); overflow:hidden; text-overflow:ellipsis; }
.tp-r { font:12.5px var(--font-mono, ui-monospace, monospace); font-variant-numeric:tabular-nums; text-align:right; white-space:nowrap; color:var(--muted, #6a7280); }
.tp-r .up { color:var(--up, #12865a); } .tp-r .down { color:var(--down, #c43c3c); }
.tp-empty { padding:14px 16px; color:var(--muted, #6a7280); }
.tp-foot { margin:8px 16px 0; font-size:12px; color:var(--muted, #6a7280); } .tp-foot a { color:var(--accent, #2f6bff); }
@media (max-width:640px) { .tp-tools { width:100%; margin-left:0; } .tp-search { flex:1; } .tp-search input { width:100%; max-width:none; } .tp-panel { left:0; right:auto; } }`;

const SUMMARY_POLL_MS = 60_000;
const SEARCH_IC = '<svg viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.6" aria-hidden="true"><circle cx="7" cy="7" r="4.6"/><path d="m10.5 10.5 3.5 3.5" stroke-linecap="round"/></svg>';

/**
 * Ставит выбор токена в box (#tabs). list — /api/tokens, summary — /api/mine-all или null, onPick(key) — открыть токен.
 * Возвращает { setCurrent(key) }: страница зовёт его при каждой смене токена (в том числе из адреса страницы).
 * update({ list, summary }) — сводка позиций пришла позже самого ряда: те же токены в новом порядке.
 */
export function mountPicker(box, { list, summary = null, onPick, current = null }) {
  if (!document.getElementById("tp-css")) { const st = document.createElement("style"); st.id = "tp-css"; st.textContent = CSS; document.head.appendChild(st); }
  const S = { cur: current, recent: readLs(RECENT_LS), rowRecent: readLs(RECENT_LS), favs: { keys: readLs(FAV_LS), where: "local" }, off: null, card: "", cash: null, cashOpen: false, mode: ["pos", "watch", "off"].find((m) => m === readLs(MODE_LS)[0]) || "", open: false, q: "", hot: 0 };
  const byKey = new Map(list.map((t) => [t.key, t]));
  const held = () => summary?.tokens ?? {}, rets = () => summary?.returns ?? {};
  const symCount = {}; list.forEach((t) => { symCount[t.symbol] = (symCount[t.symbol] || 0) + 1; });
  const netName = (t) => (window.tokenChainName ? window.tokenChainName(t.chain) : t.chain ?? "").replace(" Chain", "");

  box.classList.add("tp");
  /* панель раскрывается поверх страницы: шапка с выбором поднимается над содержимым (иначе кнопки и липкие строки ниже перекрывают её) */
  const host = box.closest("header") || box.parentElement;
  /* только пока панель открыта: закрытая шапка не должна закрывать боковую панель кошелька (z-index 40) */
  const hostZ = host?.style.zIndex ?? "";
  if (host && getComputedStyle(host).position === "static") host.style.position = "relative";
  const lift = (v) => { if (host) host.style.zIndex = v ? "50" : hostZ; };
  box.removeAttribute("role");
  box.innerHTML = `<span class="tp-lead"></span><span class="tp-row" style="display:contents"></span>
    <div class="tp-tools">
      <label class="tp-search"><span class="sr-only" style="position:absolute;width:1px;height:1px;overflow:hidden;clip:rect(0 0 0 0)">Find token</span>${SEARCH_IC}
        <input type="search" placeholder="Search token or 0x…" autocomplete="off" spellcheck="false" role="combobox" aria-expanded="false" aria-controls="tp-panel" aria-autocomplete="list"><kbd>/</kbd></label>
      <button type="button" class="tp-all" aria-expanded="false" aria-controls="tp-panel">All tokens · ${list.length} <span aria-hidden="true">▾</span></button>
    </div>
    <div class="tp-panel" id="tp-panel" role="listbox" aria-label="Tokens" hidden></div>`;
  const lead = box.querySelector(".tp-lead"), rowBox = box.querySelector(".tp-row"), input = box.querySelector("input"), allBtn = box.querySelector(".tp-all"), panel = box.querySelector(".tp-panel");

  function chip(t) {
    const b = document.createElement("button");
    b.type = "button"; b.className = "tab"; b.dataset.k = t.key; b.setAttribute("aria-selected", String(t.key === S.cur));
    if (!t.built) { b.disabled = true; b.title = "data not built yet"; }
    b.append(window.tokenTabIcon ? window.tokenTabIcon(t) : "", t.symbol);
    if (symCount[t.symbol] > 1) { const n = document.createElement("small"); n.className = "tid-chain"; n.textContent = netName(t); b.append(n); }
    const h = held()[t.key], r = rets()[t.key];
    if (h || r) {
      const v = document.createElement("small"); v.className = "tp-v " + retCls(r);
      v.textContent = [h ? money(h.value) : "", r ? retText(r) : ""].filter(Boolean).join(" ");
      if (v.textContent) b.append(v);
    }
    return b;
  }
  function renderRow() {
    const { row, lead: l } = rowTokens(list, { summary, recent: S.rowRecent, current: S.cur }) /* недавние строки — на момент открытия страницы, чтобы кнопки не прыгали при выборе */;
    const watch = watchTokens(list, { favs: S.favs.keys });
    const hasPos = Object.keys(held()).length > 0;
    const va = viewingAs(), showPos = !va || hasPos;
    const picked = (S.mode === "off" && !S.off) || (S.mode === "pos" && !showPos) ? "" : S.mode;
    const mode = picked || (va ? (hasPos ? "pos" : S.off ? "off" : "watch") : hasPos || !watch.length ? "pos" : "watch");
    const seg = (m, text, n) => `<button type="button" data-m="${m}" aria-pressed="${mode === m}">${text}${n == null ? "" : " · " + n}</button>`;
    lead.innerHTML = `<span class="tp-seg" role="group" aria-label="Token row">${showPos ? seg("pos", l === "Recent" ? "Recent" : "Positions", hasPos ? Object.keys(held()).length : null) : ""}${seg("watch", "Watching", watch.length)}${S.off ? seg("off", "Not on site", S.off.tokens.length) : ""}</span>`;
    if (mode !== "off") closeCard();
    if (mode === "off") rowBox.replaceChildren(...S.offView.row(S.off, S.card));
    else if (mode === "watch") {
      const chips = watch.map((t) => { const b = chip(t); b.classList.add("tp-watch"); return b; });
      if (!chips.length) { const h = document.createElement("span"); h.className = "tp-hint"; h.textContent = "Star a token (☆ in All tokens) to watch it here."; rowBox.replaceChildren(h); }
      else rowBox.replaceChildren(...chips);
    } else rowBox.replaceChildren(...row.filter((t) => !hasPos || held()[t.key]).map(chip)) /* «Positions» — только открытые позиции; закрытый текущий токен сюда не добавляется */;
    /* оформление вкладок, как раньше: цвет по доходности и число помеченных кошельков */
    import("/my-wallets.js").then((m) => m.tintTabs(box, summary?.returns), () => {});
    import("/labels.js").then((m) => m.markTabs(box), () => {});
    renderCash(mode === "pos" || !hasPos); // последним: сбой кнопки Cash не должен лишать ряд цвета и значков
  }

  /* кнопка Cash в начале ряда и разбивка под ним; в ряду «Watching» при открытых позициях её нет */
  let cashCard = null;
  const inTokens = () => (summary || S.off ? [...Object.values(held()), ...(S.off?.tokens ?? [])].reduce((n, x) => n + (x.value ?? 0), 0) : null);
  function renderCash(shown) {
    cashCard?.remove(); cashCard = null;
    if (!shown || !S.cash || !(S.cash.total >= 1)) { S.cashOpen = false; return; }
    rowBox.prepend(S.cashView.chip(S.cash, inTokens(), S.cashOpen, money));
    if (S.cashOpen) { cashCard = S.cashView.card(S.cash, inTokens()); box.append(cashCard); }
  }
  function toggleCash(v) {
    if (v) closeCard();
    S.cashOpen = v; renderRow();
  }
  let cashStopped = false, cashBusy = false;
  async function pollCash() {
    if (cashStopped || cashBusy || document.hidden) return;
    cashBusy = true;
    try {
      const m = await import("/cash.js"), d = await m.loadCash();
      if (d?.stop) cashStopped = true;
      else if (d && JSON.stringify(d) !== JSON.stringify(S.cash)) { S.cash = d; S.cashView = m; renderRow(); }
    } catch { /* нет связи: остаются прежние значения */ }
    finally { cashBusy = false; }
  }

  /* карточка токена вне сайта под строкой: повторное нажатие, крестик или Esc закрывают */
  let card = null;
  /* пока карточка открыта, страница другого токена под ней скрыта: иначе два токена читаются как один */
  function hidePage(v) {
    if (document.body.classList.contains("of-open") === v) return;
    document.body.classList.toggle("of-open", v);
    if (!v) window.dispatchEvent(new Event("resize")); // графики могли перерисоваться скрытыми, с нулевой шириной
  }
  function closeCard() { hidePage(false); S.card = ""; card?.remove(); card = null; rowBox.querySelectorAll("[data-off]").forEach((b) => b.setAttribute("aria-expanded", "false")); }
  function toggleCard(id) {
    const was = S.card; closeCard();
    const t = S.off.tokens.find((x) => S.offView.idOf(x) === id);
    if (!t || was === id) return;
    if (S.cashOpen) toggleCash(false);
    S.card = id; card = S.offView.card(t, closeCard); box.append(card); hidePage(true);
    rowBox.querySelector(`[data-off="${window.CSS.escape(id)}"]`)?.setAttribute("aria-expanded", "true");
  }

  function itemHtml(t, gid) {
    const h = held()[t.key], r = rets()[t.key], fav = S.favs.keys.includes(t.key);
    let right = "";
    if (h) right = esc(money(h.value)) + (r ? ` <span class="${retCls(r)}">${esc(retText(r))}</span>` : "");
    else if (r) right = (r.usd != null ? `<span class="${retCls(r)}">${esc((r.usd >= 0 ? "+" : "") + money(r.usd))}</span> ` : "") + `<span class="${retCls(r)}">${esc(retText(r))}</span>`;
    else if (!t.built) right = "not built yet";
    const name = [t.name && t.name !== t.symbol ? t.name : "", netName(t)].filter(Boolean).join(" · ");
    return `<div class="tp-it${t.key === S.cur ? " cur" : ""}${t.built ? "" : " off"}" role="option" data-k="${esc(t.key)}" data-g="${gid}" aria-selected="${t.key === S.cur}"${t.built ? "" : ' aria-disabled="true"'}>
      <button type="button" class="tp-star" data-fav="${esc(t.key)}" aria-pressed="${fav}" aria-label="${fav ? "Remove from" : "Add to"} favourites: ${esc(t.symbol)}" title="${fav ? "Remove from favourites" : "Add to favourites"}">${fav ? "★" : "☆"}</button>
      <span class="tp-ic"></span><span class="tp-nm"><b>${esc(t.symbol)}</b><span>${esc(name)}</span></span><span class="tp-r">${right}</span></div>`;
  }
  function renderPanel() {
    const groups = pickerGroups(list, { summary, favs: S.favs.keys, recent: S.recent, query: S.q });
    const total = groups.reduce((n, g) => n + g.items.length, 0);
    if (!total) { panel.innerHTML = `<div class="tp-empty">No token matches “${esc(S.q)}”. Search works by symbol, name or contract address.</div>`; return; }
    panel.innerHTML = groups.map((g) => `<div class="tp-g" role="group" aria-label="${esc(g.title)}"><h4>${esc(g.title)}<small>${g.items.length}</small></h4>${g.items.map((t) => itemHtml(t, g.id)).join("")}</div>`).join("")
      + (S.q || summary ? "" : '<p class="tp-foot"><a href="/me">Add your wallets</a> to see your positions here first.</p>');
    panel.querySelectorAll(".tp-it").forEach((el) => { const t = byKey.get(el.dataset.k); if (t && window.tokenTabIcon) el.querySelector(".tp-ic").append(window.tokenTabIcon(t)); });
    S.hot = Math.min(S.hot, total - 1);
    paintHot(false);
  }
  const items = () => [...panel.querySelectorAll(".tp-it:not(.off)")];
  function paintHot(scroll = true) {
    const its = items();
    its.forEach((el, i) => el.classList.toggle("hot", i === S.hot && (S.q !== "" || S.kbd)));
    if (scroll && its[S.hot]) its[S.hot].scrollIntoView({ block: "nearest" });
  }
  function setOpen(v) {
    S.open = v; panel.hidden = !v; lift(v);
    allBtn.setAttribute("aria-expanded", String(v)); input.setAttribute("aria-expanded", String(v));
    if (v) renderPanel(); else { S.kbd = false; }
  }
  function choose(key) {
    const t = byKey.get(key); if (!t || !t.built) return;
    setOpen(false); closeCard(); S.cashOpen = false; input.value = ""; S.q = ""; input.blur();
    onPick(key);
  }

  lead.addEventListener("click", (e) => { const b = e.target.closest("button[data-m]"); if (!b) return; S.mode = b.dataset.m; writeLs(MODE_LS, [S.mode]); renderRow(); });
  rowBox.addEventListener("click", (e) => { const b = e.target.closest(".tab"); if (!b || b.disabled) return; if (b.dataset.cash) toggleCash(!S.cashOpen); else if (b.dataset.off) toggleCard(b.dataset.off); else choose(b.dataset.k); });
  allBtn.onclick = () => { S.q = input.value = ""; S.hot = 0; setOpen(!S.open); };
  input.addEventListener("input", () => { S.q = input.value; S.hot = 0; setOpen(true); });
  input.addEventListener("focus", () => { if (input.value) setOpen(true); });
  input.addEventListener("keydown", (e) => {
    const n = items().length;
    if (e.key === "ArrowDown") { e.preventDefault(); if (!S.open) setOpen(true); S.kbd = true; S.hot = Math.min(S.hot + 1, n - 1); paintHot(); }
    else if (e.key === "ArrowUp") { e.preventDefault(); S.kbd = true; S.hot = Math.max(S.hot - 1, 0); paintHot(); }
    else if (e.key === "Enter") { const el = items()[S.hot]; if (el && S.open) { e.preventDefault(); choose(el.dataset.k); } }
    else if (e.key === "Escape") { if (S.open) { e.preventDefault(); setOpen(false); } else { input.value = ""; S.q = ""; input.blur(); } }
  });
  panel.addEventListener("click", async (e) => {
    const star = e.target.closest(".tp-star");
    if (star) {
      e.stopPropagation();
      const k = star.dataset.fav, keys = S.favs.keys;
      S.favs.keys = keys.includes(k) ? keys.filter((x) => x !== k) : [...keys, k];
      renderPanel(); renderRow();
      await saveFavs(S.favs);
      return;
    }
    const it = e.target.closest(".tp-it"); if (it) choose(it.dataset.k);
  });
  document.addEventListener("click", (e) => { if (S.open && !box.contains(e.target)) setOpen(false); });
  document.addEventListener("keydown", (e) => {
    if (e.key === "Escape" && S.card && !S.open) { closeCard(); return; }
    if (e.key === "Escape" && S.cashOpen && !S.open) { toggleCash(false); return; }
    if (e.key === "Escape" && S.open && document.activeElement !== input) { setOpen(false); allBtn.focus(); return; }
    if (e.key !== "/" || e.ctrlKey || e.metaKey || e.altKey) return;
    const a = document.activeElement;
    if (a && (a.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(a.tagName))) return;
    e.preventDefault(); input.focus();
  });

  loadFavs().then((f) => { S.favs = { keys: [...f.keys], where: f.where }; renderRow(); if (S.open) renderPanel(); });

  function setCurrent(key) {
    if (!byKey.has(key)) return;
    if (key !== S.cur) closeCard();
    S.cur = key; S.recent = pushRecent(key);
    renderRow();
    if (S.open) renderPanel();
  }
  /* открытая панель не перерисовывается под рукой, как и при опросе сводки */
  function update(next) { list = next.list; summary = next.summary ?? null; renderRow(); }
  renderRow();
  import("/offsite.js").then(async (m) => { const d = await m.loadOffsite(); if (d?.tokens.length) { S.off = d; S.offView = m; renderRow(); } }).catch(() => {});

  /* Сводка позиций (стоимость, результат, порядок кнопок) берётся при открытии страницы; сервер дочитывает «мои» токены каждую минуту,
     поэтому кнопки раз в минуту обновляются сами. Открытая панель «All tokens» не перерисовывается под рукой: она обновится при следующем открытии. */
  let addrs = null, polling = false;
  async function pollSummary() {
    if (polling || document.hidden || !summary) return; // без своих позиций на странице обновлять нечего
    polling = true;
    try {
      const mw = await import("/my-wallets.js");
      addrs ??= (await mw.loadMine()).wallets.map((w) => w.wallet).slice(0, 20);
      if (!addrs.length) return;
      const r = await fetch("/api/mine-all?addrs=" + encodeURIComponent(addrs.join(",")), { credentials: "same-origin", headers: { "x-gate-quiet": "1" } });
      if (!r.ok) return;
      const next = await r.json();
      if (JSON.stringify(next) === JSON.stringify(summary)) return;
      summary = next;
      renderRow();
    } catch { /* нет связи: остаются прежние значения */ }
    finally { polling = false; }
  }
  setInterval(pollSummary, SUMMARY_POLL_MS);
  document.addEventListener("visibilitychange", pollSummary);
  pollCash();
  setInterval(pollCash, SUMMARY_POLL_MS);
  document.addEventListener("visibilitychange", pollCash);
  return { setCurrent, pollSummary, update };
}
