// Выбор токена в шапке «Залива» и «Позиций»: ряд «Мои позиции» (токены, в которых сидят свои кошельки, со стоимостью и результатом),
// поиск по тикеру, названию и адресу и список «Все токены»: мои позиции → закрытые → избранное → недавние → моря по алфавиту.
// Без своих кошельков вместо позиций в ряду недавние и избранное. Кнопки ряда — .tab[data-k], поэтому markTabs и tintTabs работают как раньше.
// Избранное вошедшего хранит сервер (/api/me/favorites), без входа — браузер; недавние всегда в браузере.

const LS_RECENT = "baleen-recent-tokens", LS_FAV = "baleen-fav-tokens", RECENT_MAX = 6;
const SEAS = [["robinhood", "Robinhood"], ["solana", "Solana"], ["elysium", "Elysium"]];

const readLS = (k) => { try { const v = JSON.parse(localStorage.getItem(k) || "[]"); return Array.isArray(v) ? v.filter((x) => typeof x === "string") : []; } catch { return []; } };
const writeLS = (k, v) => { try { localStorage.setItem(k, JSON.stringify(v)); } catch { /* без запоминания */ } };

export function rememberRecent(key) {
  if (!key) return;
  writeLS(LS_RECENT, [key, ...readLS(LS_RECENT).filter((k) => k !== key)].slice(0, RECENT_MAX));
}

async function favServer(method, keys) {
  const r = await fetch("/api/me/favorites", { method, credentials: "same-origin", headers: { "content-type": "application/json", "x-gate-quiet": "1" }, body: keys && JSON.stringify({ keys }) });
  if (r.status === 401) return null;
  if (!r.ok) throw new Error(r.status);
  return (await r.json()).keys;
}
/** { keys, where: "server" | "local" }; при первом входе звёзды из браузера переносятся на сервер, если там пусто. */
async function loadFavs() {
  let s = null;
  try { s = await favServer("GET"); } catch { /* сервер недоступен */ }
  if (!s) return { keys: readLS(LS_FAV), where: "local" };
  const local = readLS(LS_FAV);
  if (!s.length && local.length) { try { s = await favServer("PUT", local); writeLS(LS_FAV, []); } catch { /* в следующий раз */ } }
  return { keys: s, where: "server" };
}
async function saveFavs(where, keys) {
  if (where === "server") { try { const s = await favServer("PUT", keys); if (s) return { keys: s, where }; } catch { /* оставим в браузере */ } }
  writeLS(LS_FAV, keys); return { keys, where: "local" };
}

/** Сумма в долларах коротко: $1.2K, $640, $3.4M. */
export function money(v) {
  if (v == null || !Number.isFinite(v)) return "";
  const a = Math.abs(v), s = v < 0 ? "−$" : "$";
  return a >= 1e6 ? s + (a / 1e6).toFixed(a >= 1e7 ? 0 : 1) + "M" : a >= 1e3 ? s + (a / 1e3).toFixed(a >= 1e4 ? 0 : 1) + "K" : s + (a >= 10 ? Math.round(a) : a.toFixed(2));
}
const retText = (r) => (r == null || !Number.isFinite(r) ? "" : (r >= 0 ? "▲" : "▼") + Math.round(Math.abs(r)) + "%");

/**
 * Группы списка без поиска: held — позиции (по стоимости), closed — закрытые, favs, recent, seas — все токены по морям по алфавиту.
 * Чистая функция: на ней держатся тесты.
 */
export function groupTokens(list, summary, favKeys = [], recentKeys = []) {
  const by = new Map(list.map((t) => [t.key, t])), pos = summary?.tokens ?? {}, ret = summary?.returns ?? {};
  const held = list.filter((t) => pos[t.key]).sort((a, b) => (pos[b.key].value ?? -1) - (pos[a.key].value ?? -1) || pos[b.key].pct - pos[a.key].pct);
  const closed = list.filter((t) => !pos[t.key] && ret[t.key] && !ret[t.key].held).sort((a, b) => Math.abs(ret[b.key].realized ?? 0) - Math.abs(ret[a.key].realized ?? 0));
  const favs = favKeys.map((k) => by.get(k)).filter(Boolean);
  const recent = recentKeys.map((k) => by.get(k)).filter(Boolean);
  const seas = SEAS.map(([chain, name]) => ({ chain, name, items: list.filter((t) => (t.chain ?? "robinhood") === chain).sort((a, b) => a.symbol.localeCompare(b.symbol)) }))
    .filter((s) => s.items.length);
  return { held, closed, favs, recent, seas };
}

/** Поиск по тикеру, названию и адресу: сначала совпадение начала тикера, потом свои позиции, потом остальное по алфавиту. */
export function searchTokens(list, q, summary) {
  const s = String(q ?? "").trim().toLowerCase();
  if (!s) return [];
  const pos = summary?.tokens ?? {};
  const score = (t) => {
    const sym = t.symbol.toLowerCase(), name = String(t.name ?? "").toLowerCase(), addr = String(t.address ?? "").toLowerCase();
    if (sym.startsWith(s)) return 0;
    if (sym.includes(s) || name.includes(s)) return 1;
    if (s.length >= 4 && addr.includes(s)) return 2;
    return -1;
  };
  return list.map((t) => [t, score(t)]).filter(([, sc]) => sc >= 0)
    .sort(([a, x], [b, y]) => x - y || (pos[b.key] ? 1 : 0) - (pos[a.key] ? 1 : 0) || a.symbol.localeCompare(b.symbol)).map(([t]) => t);
}

const PICKER_CSS = `
header:has(.tp-host) { position:relative; z-index:40; }
#tabs.tp-host, .tp-host { display:block; min-width:0; max-width:100%; }
.tp { display:flex; align-items:center; gap:10px 12px; width:100%; min-width:0; position:relative; }
.tp-row { display:flex; align-items:center; gap:8px; flex:1 1 0; min-width:0; overflow-x:auto; -webkit-mask-image:linear-gradient(90deg,#000 calc(100% - 28px),transparent); mask-image:linear-gradient(90deg,#000 calc(100% - 28px),transparent); padding-right:24px; scrollbar-width:none; padding:7px 2px 3px; }
.tp-row::-webkit-scrollbar { display:none; }
.tp-lab { flex:none; font:500 11px var(--font-mono, ui-monospace, monospace); letter-spacing:.08em; text-transform:uppercase; color:var(--muted, var(--text-muted, #6a7280)); }
.tp-row .tab { flex:none; white-space:nowrap; }
.tp-row .tab .tp-v { font:500 12px var(--font-mono, ui-monospace, monospace); font-variant-numeric:tabular-nums; opacity:.85; }
.tp-up { color:var(--up, #12865a); } .tp-down { color:var(--down, #c43c3c); }
.tp-ctl { display:flex; align-items:center; gap:8px; flex:0 1 auto; margin-left:auto; }
.tp-search { display:flex; align-items:center; gap:6px; width:240px; height:36px; padding:0 8px 0 12px; box-sizing:border-box; border:1px solid var(--line, var(--border, #d3dde4)); border-radius:10px; background:var(--surface, var(--bg-surface, #fff)); }
.tp-search:focus-within { border-color:var(--accent, #2f6bff); }
.tp-search input { all:unset; flex:1; min-width:0; font:14px var(--font-body, system-ui); color:inherit; }
.tp-search input:focus, .tp-search input:focus-visible { outline:none; }
.tp-search kbd { font:11px var(--font-mono, monospace); padding:1px 6px; border:1px solid var(--line, #d3dde4); border-radius:5px; color:var(--muted, #6a7280); }
.tp-all { all:unset; cursor:pointer; box-sizing:border-box; display:inline-flex; align-items:center; gap:8px; height:36px; padding:0 12px; border:1px solid var(--accent, #2f6bff); border-radius:10px; color:var(--accent, #2f6bff); background:var(--surface, #fff); font:500 14px var(--font-body, system-ui); white-space:nowrap; }
.tp-all:focus-visible { outline:2px solid var(--accent, #2f6bff); outline-offset:2px; }
.tp-all .tp-cur { display:inline-flex; align-items:center; gap:8px; color:var(--fg, var(--text-primary, #0c1b2a)); font-weight:600; }
.tp-all .tp-n { opacity:.8; }
.tp-panel { position:absolute; z-index:60; top:calc(100% + 6px); left:0; right:0; max-height:min(70vh, 640px); overflow:auto; padding:18px 20px; box-sizing:border-box;
  background:var(--surface, #fff); border:1px solid var(--line, #d3dde4); border-radius:16px; box-shadow:0 18px 48px -16px rgba(12,27,42,.35); }
.tp-panel[hidden] { display:none; }
.tp-psearch { display:none; margin-bottom:12px; }
.tp-top { display:grid; grid-template-columns:repeat(auto-fit, minmax(260px, 1fr)); gap:4px 28px; }
.tp-seas { display:grid; grid-template-columns:repeat(auto-fit, minmax(220px, 1fr)); gap:4px 28px; margin-top:14px; padding-top:14px; border-top:1px solid var(--line, #d3dde4); }
.tp-top:empty + .tp-seas { margin-top:0; padding-top:0; border-top:0; }
.tp-h { display:flex; justify-content:space-between; gap:10px; margin:10px 0 4px; font:500 11px var(--font-mono, monospace); letter-spacing:.08em; text-transform:uppercase; color:var(--muted, #6a7280); }
.tp-g:first-child > .tp-h:first-child, .tp-col > .tp-g:first-child > .tp-h { margin-top:0; }
.tp-it { display:flex; align-items:center; gap:10px; width:100%; min-height:38px; padding:4px 6px; box-sizing:border-box; border-radius:8px; cursor:pointer; }
.tp-it:hover, .tp-it.on { background:color-mix(in srgb, var(--accent, #2f6bff) 8%, transparent); }
.tp-it.cur .tp-sym { color:var(--accent, #2f6bff); }
.tp-it.off { opacity:.45; cursor:default; }
.tp-it button.tp-open { all:unset; display:flex; align-items:center; gap:10px; flex:1; min-width:0; cursor:inherit; }
.tp-it button.tp-open:focus-visible { outline:2px solid var(--accent, #2f6bff); outline-offset:3px; border-radius:6px; }
.tp-sym { font-weight:600; white-space:nowrap; }
.tp-name { color:var(--muted, #6a7280); white-space:nowrap; overflow:hidden; text-overflow:ellipsis; min-width:0; }
.tp-meta { margin-left:auto; flex:none; font:500 12.5px var(--font-mono, monospace); font-variant-numeric:tabular-nums; white-space:nowrap; }
.tp-star { all:unset; cursor:pointer; flex:none; width:28px; height:28px; display:grid; place-items:center; border-radius:6px; color:var(--muted, #6a7280); opacity:.35; font-size:15px; }
.tp-it:hover .tp-star, .tp-star.on, .tp-star:focus-visible { opacity:1; }
.tp-star.on { color:#d49b00; }
.tp-star:focus-visible { outline:2px solid var(--accent, #2f6bff); }
.tp-empty, .tp-more { color:var(--muted, #6a7280); padding:6px; }
.tp-hint { margin-top:12px; font-size:12px; color:var(--muted, #6a7280); }
@media (max-width: 640px) {
  .tp { display:grid; grid-template-columns:minmax(0,1fr); }
  .tp-row { padding-top:6px; }
  .tp-ctl { margin-left:0; }
  .tp-ctl .tp-search { display:none; }
  .tp-all { width:100%; justify-content:space-between; }
  .tp-psearch { display:flex; width:auto; min-width:0; }
  .tp-hint { display:none; }
}
/* на телефоне список выезжает снизу; он переносится в body, потому что шапка с backdrop-filter держит position:fixed внутри себя */
.tp-panel.tp-sheet { position:fixed; z-index:200; top:auto; bottom:0; left:0; right:0; max-height:82vh; border-radius:18px 18px 0 0; padding:10px 16px 24px; font:14px/1.45 var(--font-body, system-ui); color:var(--fg, #0c1b2a); }
.tp-panel.tp-sheet::before { content:""; display:block; width:40px; height:4px; margin:0 auto 12px; border-radius:2px; background:var(--line, #d3dde4); }
.tp-veil { position:fixed; inset:0; z-index:199; background:rgba(12,27,42,.35); }
.tp-veil[hidden] { display:none; }`;

const el = (tag, cls, text) => { const e = document.createElement(tag); if (cls) e.className = cls; if (text != null) e.textContent = text; return e; };

/**
 * Ставит выбор токена в box (обычно #tabs). list — /api/tokens, summary — ответ /api/mine-all (или null), onPick(key) — открыть токен.
 * Возвращает { current(key) } — отметить открытый токен (вызывает load страницы).
 */
export function mountPicker(box, { list, summary, onPick }) {
  if (!document.getElementById("tp-css")) { const st = el("style"); st.id = "tp-css"; st.textContent = PICKER_CSS; document.head.appendChild(st); }
  const by = new Map(list.map((t) => [t.key, t])), pos = summary?.tokens ?? {}, ret = summary?.returns ?? {};
  const dup = {}; list.forEach((t) => { dup[t.symbol] = (dup[t.symbol] || 0) + 1; });
  const netName = (t) => (window.tokenChainName ? window.tokenChainName(t.chain) : t.chain ?? "").replace(" Chain", "");
  const S = { cur: null, q: "", favs: { keys: readLS(LS_FAV), where: "local" } };

  box.textContent = "";
  box.classList.add("tp-host");
  const root = el("div", "tp"), row = el("div", "tp-row"), ctl = el("div", "tp-ctl"), panel = el("div", "tp-panel");
  panel.hidden = true; panel.id = "tp-panel"; panel.setAttribute("role", "dialog"); panel.setAttribute("aria-label", "All tokens");
  const mkSearch = (cls) => {
    const lab = el("label", "tp-search " + cls), inp = el("input");
    inp.type = "search"; inp.placeholder = "Find token, name or address"; inp.setAttribute("aria-label", "Find token by ticker, name or address"); inp.autocomplete = "off";
    lab.append("⌕ ", inp, el("kbd", "", "/"));
    inp.addEventListener("input", () => { S.q = inp.value; for (const i of root.querySelectorAll(".tp-search input")) if (i !== inp) i.value = inp.value; open(); paint(); });
    inp.addEventListener("focus", () => { if (S.q) open(); });
    return lab;
  };
  const allBtn = el("button", "tp-all"); allBtn.type = "button"; allBtn.setAttribute("aria-haspopup", "dialog"); allBtn.setAttribute("aria-expanded", "false"); allBtn.setAttribute("aria-controls", "tp-panel");
  ctl.append(mkSearch("tp-hsearch"), allBtn);
  const psearch = mkSearch("tp-psearch");
  root.append(row, ctl, panel);
  box.appendChild(root);

  const metaOf = (t, kind) => {
    const m = el("span", "tp-meta");
    if (kind === "held") { const p = pos[t.key], r = ret[t.key]?.ret; m.append(money(p.value) + " "); if (r != null) m.append(el("span", r >= 0 ? "tp-up" : "tp-down", retText(r))); }
    else if (kind === "closed") {
      const v = ret[t.key]?.realized, r = ret[t.key]?.ret;
      if (v != null) m.append(el("span", v >= 0 ? "tp-up" : "tp-down", (v >= 0 ? "+" : "") + money(v)));
      else if (r != null) m.append(el("span", r >= 0 ? "tp-up" : "tp-down", retText(r)));
    }
    return m;
  };
  const item = (t, kind) => {
    const it = el("div", "tp-it" + (t.built ? "" : " off") + (t.key === S.cur ? " cur" : "")); it.dataset.k = t.key;
    const b = el("button", "tp-open"); b.type = "button"; b.disabled = !t.built; b.dataset.k = t.key;
    b.append(window.tokenTabIcon ? window.tokenTabIcon(t) : "", el("span", "tp-sym", t.symbol));
    const name = [t.name && t.name !== t.symbol ? t.name : "", dup[t.symbol] > 1 ? netName(t) : ""].filter(Boolean).join(" · ");
    if (name) b.append(el("span", "tp-name", name));
    if (!t.built) b.title = "data not built yet";
    it.append(b, metaOf(t, kind));
    const fav = S.favs.keys.includes(t.key), star = el("button", "tp-star" + (fav ? " on" : ""), fav ? "★" : "☆");
    star.type = "button"; star.dataset.star = t.key; star.setAttribute("aria-pressed", String(fav)); star.setAttribute("aria-label", (fav ? "Remove " : "Add ") + t.symbol + (fav ? " from favorites" : " to favorites"));
    it.append(star);
    return it;
  };
  const group = (title, items, kind, right) => {
    const g = el("div", "tp-g"), h = el("div", "tp-h"); h.append(el("span", "", title)); if (right) h.append(el("span", "", right));
    g.append(h, ...items.map((t) => item(t, kind)));
    return g;
  };

  function paintRow() {
    row.textContent = "";
    const g = groupTokens(list, summary, S.favs.keys, readLS(LS_RECENT));
    let items = g.held, lab = "My positions";
    if (!items.length) { items = [...new Map([...g.recent, ...g.favs].map((t) => [t.key, t])).values()].slice(0, 8); lab = items.length ? "Quick" : ""; }
    if (S.cur && !items.some((t) => t.key === S.cur) && by.get(S.cur)) items = [by.get(S.cur), ...items];
    if (lab) row.append(el("span", "tp-lab", lab));
    row.setAttribute("aria-label", lab || "Tokens");
    for (const t of items) {
      const b = el("button", "tab"); b.type = "button"; b.dataset.k = t.key; b.disabled = !t.built;
      b.setAttribute("aria-selected", String(t.key === S.cur));
      b.append(window.tokenTabIcon ? window.tokenTabIcon(t) : "", t.symbol);
      if (dup[t.symbol] > 1) b.append(el("small", "tid-chain", netName(t)));
      const p = pos[t.key], r = ret[t.key]?.ret;
      if (p) { const v = el("span", "tp-v", money(p.value)); if (r != null) v.append(" ", el("span", r >= 0 ? "tp-up" : "tp-down", retText(r))); b.append(v); }
      b.title = t.symbol + " · " + netName(t);
      row.append(b);
    }
    window.dispatchEvent(new CustomEvent("tokenpicker:row", { detail: row }));
  }
  function paintBtn() {
    allBtn.textContent = "";
    const t = by.get(S.cur), cur = el("span", "tp-cur");
    if (t) { if (window.tokenTabIcon) cur.append(window.tokenTabIcon(t)); cur.append(t.symbol); allBtn.append(cur); }
    allBtn.append(el("span", "tp-n", "All tokens · " + list.length + " ▾"));
  }
  function paint() {
    panel.textContent = "";
    panel.append(psearch);
    if (S.q.trim()) {
      const found = searchTokens(list, S.q, summary);
      const g = el("div", "tp-g"); g.append(el("div", "tp-h", found.length ? "Found · " + found.length : "Nothing found"));
      for (const t of found) g.append(item(t, pos[t.key] ? "held" : ret[t.key] ? "closed" : ""));
      panel.append(g);
      if (!found.length) panel.append(el("div", "tp-empty", "Try a ticker, a name or a contract address."));
    } else {
      const g = groupTokens(list, summary, S.favs.keys, readLS(LS_RECENT)), top = el("div", "tp-top"), seas = el("div", "tp-seas");
      const c1 = el("div", "tp-col"), c2 = el("div", "tp-col");
      if (g.held.length) c1.append(group("My positions", g.held, "held", "value · result"));
      if (g.closed.length) c1.append(group("Closed", g.closed, "closed", "realized"));
      if (g.favs.length) c2.append(group("Favorites", g.favs, ""));
      if (g.recent.length) c2.append(group("Recent", g.recent, ""));
      if (c1.childNodes.length) top.append(c1);
      if (c2.childNodes.length) top.append(c2);
      for (const s of g.seas) seas.append(group(s.name + " sea", s.items, "", String(s.items.length)));
      panel.append(top, seas);
      const hint = el("div", "tp-hint"); hint.textContent = "/ search · ↑↓ move · Enter open · Esc close · ☆ add to favorites";
      panel.append(hint);
    }
  }

  const veil = el("div", "tp-veil"); veil.hidden = true; veil.onclick = () => close();
  const phone = () => matchMedia("(max-width: 640px)").matches;
  function open() {
    if (!panel.hidden) return;
    const sheet = phone();
    panel.classList.toggle("tp-sheet", sheet);
    if (sheet) { document.body.append(veil, panel); veil.hidden = false; } else root.append(panel);
    panel.hidden = false; allBtn.setAttribute("aria-expanded", "true"); paint();
  }
  function close(focusBtn) {
    if (panel.hidden) return;
    panel.hidden = true; veil.hidden = true; allBtn.setAttribute("aria-expanded", "false");
    if (panel.parentNode !== root) root.append(panel);
    if (focusBtn) allBtn.focus();
  }
  function pick(key) {
    const t = by.get(key); if (!t || !t.built) return;
    close(); S.q = ""; for (const i of root.querySelectorAll(".tp-search input")) i.value = "";
    onPick(key);
  }

  allBtn.onclick = () => { if (panel.hidden) { open(); if (phone()) psearch.querySelector("input").focus({ preventScroll: true }); } else close(); };
  row.onclick = (e) => { const b = e.target.closest(".tab"); if (b && !b.disabled) pick(b.dataset.k); };
  panel.onclick = async (e) => {
    const s = e.target.closest("[data-star]");
    if (s) {
      const k = s.dataset.star, keys = S.favs.keys.includes(k) ? S.favs.keys.filter((x) => x !== k) : [...S.favs.keys, k];
      S.favs = { keys, where: S.favs.where }; paint(); paintRow();
      panel.querySelector(`[data-star="${CSS.escape(k)}"]`)?.focus();
      S.favs = await saveFavs(S.favs.where, keys);
      return;
    }
    const b = e.target.closest(".tp-open"); if (b && !b.disabled) pick(b.dataset.k);
  };
  document.addEventListener("pointerdown", (e) => { if (!panel.hidden && !root.contains(e.target) && !panel.contains(e.target)) close(); });
  document.addEventListener("keydown", (e) => {
    const typing = /^(INPUT|TEXTAREA|SELECT)$/.test(document.activeElement?.tagName) || document.activeElement?.isContentEditable;
    if (e.key === "/" && !typing && !e.ctrlKey && !e.metaKey && !e.altKey) {
      e.preventDefault();
      const inp = phone() ? (open(), psearch.querySelector("input")) : ctl.querySelector("input");
      inp.focus(); inp.select(); return;
    }
    if (panel.hidden && !(e.key === "ArrowDown" && root.contains(document.activeElement) && document.activeElement.tagName === "INPUT")) return;
    if (e.key === "Escape") { e.preventDefault(); close(true); return; }
    if (e.key === "ArrowDown" || e.key === "ArrowUp") {
      if (panel.hidden) open();
      const items = [...panel.querySelectorAll(".tp-open:not(:disabled)")];
      if (!items.length) return;
      e.preventDefault();
      const i = items.indexOf(document.activeElement);
      items[e.key === "ArrowDown" ? (i + 1) % items.length : i <= 0 ? items.length - 1 : i - 1].focus();
      return;
    }
    if (e.key === "Enter" && document.activeElement?.closest?.(".tp-search")) {
      const first = panel.querySelector(".tp-open:not(:disabled)"); if (first) { e.preventDefault(); pick(first.dataset.k); }
    }
  });

  loadFavs().then((f) => { S.favs = f; paintRow(); if (!panel.hidden) paint(); }, () => {});
  paintBtn(); paintRow();

  return {
    current(key) {
      S.cur = key; rememberRecent(key);
      paintRow(); paintBtn(); if (!panel.hidden) paint();
    },
  };
}
