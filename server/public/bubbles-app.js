/* Вкладка Bubbles: кластеры связанных кошельков токена. Размер пузыря — доля эмиссии на пике, цвет — результат (реализованный плюс открытый). */
const ROUTE = window.BUB_ROUTE;
const $ = (s) => document.querySelector(s);
/* «Другие токены»: позиции этих же кошельков в других токенах той же сети; грузятся по галочке, пачками, и копятся в кэше */
const other = { wallets: new Map(), traders: new Map(), asked: new Set(), key: null, busy: false };
const otherOn = () => $("#otherTokens")?.checked && !$("#otherBox").hidden;
const sameNet = (a, b) => (a?.chain ?? "robinhood") === "solana" === ((b?.chain ?? "robinhood") === "solana");
async function loadOther() {
  if (!otherOn() || other.busy || !state.data) return;
  if (other.key !== state.key) { other.key = state.key; other.wallets.clear(); other.traders.clear(); other.asked.clear(); }
  const need = visible().flatMap((c) => c.wallets).sort((a, b) => b.peakPct - a.peakPct).map((w) => w.wallet).filter((w) => !other.asked.has(w)).slice(0, 200);
  if (!need.length) return;
  other.busy = true;
  try {
    const r = await api("/api/wallets-tokens?key=" + state.key + "&addrs=" + encodeURIComponent(need.join(",")));
    need.forEach((w) => other.asked.add(w));
    for (const [w, list] of Object.entries(r.wallets)) other.wallets.set(w, list);
    for (const [w, t] of Object.entries(r.traders)) other.traders.set(w, t);
  } catch { /* без данных: галочка просто ничего не добавит */ }
  other.busy = false;
  draw(); table(); detail();
}
const tokTotal = (v) => (v >= 0 ? "+" : "−") + usd(Math.abs(v));
const otherChips = (w) => {
  const list = other.wallets.get(w.wallet);
  if (!list?.length) return '<span class="mute">—</span>';
  return list.map((t) => `<a class="tk ${t.total > 0.005 ? "up" : t.total < -0.005 ? "down" : ""}${t.held ? "" : " out"}" href="${ROUTE.bay(t.key)}?w=${esc(w.wallet)}" target="_blank" rel="noopener" title="${esc(t.name)} · ${t.held ? "holds" : "exited"} · result ${esc(usd(t.total))}">${esc(t.symbol)} ${esc(tokTotal(t.total))}${t.held ? "" : " · out"}</a>`).join(" ");
};

const nf = (d = 0) => new Intl.NumberFormat("en-US", { maximumFractionDigits: d, minimumFractionDigits: d });
const usd = (v) => v == null ? "—" : (v < 0 ? "−" : "") + "$" + (Math.abs(v) >= 1000 ? nf(0).format(Math.abs(v)) : nf(2).format(Math.abs(v)));
const pc = (v, d = 2) => (v == null ? "—" : nf(d).format(v) + "%");
const ret = (v) => (v == null ? "—" : (v > 0 ? "+" : v < 0 ? "−" : "") + nf(0).format(Math.abs(v)) + "%");
const cls = (v) => (v == null || v === 0 ? "mute" : v > 0 ? "up" : "down");
const short = (a) => a.slice(0, 6) + "…" + a.slice(-4);
const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]);
const day = (sec) => (sec == null ? "—" : new Date(sec * 1000).toLocaleString("en-US", { day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit" }));
const dur = (sec) => (sec < 3600 ? Math.round(sec / 60) + " min" : sec < 172800 ? nf(1).format(sec / 3600) + " h" : nf(1).format(sec / 86400) + " d");
const ago = (iso) => { if (!iso) return "—"; const m = Math.round((Date.now() - new Date(iso)) / 60000); return m < 1 ? "just now" : m < 90 ? m + "min ago" : m < 2880 ? Math.round(m / 60) + "h ago" : Math.round(m / 1440) + "d ago"; };
const state = { key: null, data: null, list: [], sel: null, mine: new Map(), labels: null, L: null, cat: null };
const isMine = (w) => state.mine.has(w);
const youTag = (w) => (isMine(w) ? `<span class="tag me">You${state.mine.get(w) ? " · " + esc(state.mine.get(w)) : ""}</span>` : "");
/* свои адреса той сети, к которой относится токен */
function mineIn(key) { const sol = state.list.find((t) => t.key === key)?.chain === "solana"; return [...state.mine.keys()].filter((w) => w.startsWith("0x") !== sol); }

/* Кнопка «копировать адрес»: рядом с коротким адресом, копируется полный. Один обработчик на документ (copyHandler) ловит клики по .cp. */
const COPY_SVG = '<svg viewBox="0 0 16 16" width="13" height="13" fill="none" stroke="currentColor" stroke-width="1.5" aria-hidden="true"><rect x="5.5" y="5.5" width="8" height="8" rx="1.8"/><path d="M10.5 3.5v-.2A1.8 1.8 0 0 0 8.7 1.5H3.8a1.8 1.8 0 0 0-1.8 1.8v4.9a1.8 1.8 0 0 0 1.8 1.8h.2"/></svg>';
const copyBtn = (addr) => `<button type="button" class="cp" data-addr="${esc(addr)}" title="${esc(addr)} — click to copy" aria-label="Copy address ${esc(addr)}">${COPY_SVG}</button>`;
function copyText(text) {
  if (navigator.clipboard) return navigator.clipboard.writeText(text);
  return new Promise((ok, fail) => { /* без Clipboard API (старый браузер, не https): через временное поле */
    const t = document.createElement("textarea"); t.value = text; t.style.cssText = "position:fixed;opacity:0"; document.body.append(t); t.select();
    try { document.execCommand("copy") ? ok() : fail(); } catch (e) { fail(e); } finally { t.remove(); }
  });
}
function copyHandler(e) {
  const b = e.target.closest(".cp");
  if (!b) return;
  e.stopPropagation();
  copyText(b.dataset.addr).then(() => { b.classList.add("done"); b.textContent = "✓"; clearTimeout(b._t); b._t = setTimeout(() => { b.classList.remove("done"); b.innerHTML = COPY_SVG; }, 1500); },
    () => { window.prompt("Copy the address", b.dataset.addr); });
}

/* Метки кошельков (только просмотр): свои и открытые администратором, видны вошедшим. Страница работает и без них. */
const labelOf = (wallet) => (state.labels?.signedIn ? state.L.shownLabel(state.labels, wallet, state.key) : null);
/* категория метки для квадратика и фильтра; метка «Мой» отдельным знаком не нужна: свои кошельки и так с синей обводкой */
const catOf = (wallet) => { const l = labelOf(wallet); return l && l.category !== "mine" ? l.category : null; };
const clusterMine = (c) => c.wallets.some((w) => isMine(w.wallet));
const labelTag = (wallet) => {
  const l = labelOf(wallet);
  if (!l) return "";
  const hint = state.L.categoryName(l.category) + (l.public ? " · shared" : "") + (l.note ? " · " + l.note.split("\n")[0].slice(0, 120) : "");
  return `<span class="tag lbl" title="${esc(hint)}"><i style="background:${state.L.categoryColor(l.category)}"></i><span>${esc(l.name)}</span></span>`;
};
async function loadLabelsState() {
  try { state.L = state.L ?? await import("/labels.js"); state.labels = await state.L.loadLabels(); } catch { state.labels = null; }
}
/* адреса, которые просим у сервера всегда включить в ответ: свои, потом помеченные в этой сети (не больше 100) */
function addrsFor(key) {
  const sol = state.list.find((t) => t.key === key)?.chain === "solana", set = new Set(mineIn(key));
  if (state.labels?.signedIn) for (const l of [...state.labels.own, ...state.labels.shared]) if ((l.token == null || l.token === key) && l.wallet.startsWith("0x") !== sol) set.add(l.wallet);
  return [...set].slice(0, 100);
}
/* цвет рамки кластера по самой заметной категории внутри: подозрительный, потом команда токена */
function ringColor(c) {
  if (c.launch) return LAUNCH_COLOR[c.launch];
  if (!state.L) return null;
  for (const k of ["suspect", "team"]) if (c.wallets.some((w) => catOf(w.wallet) === k)) return state.L.categoryColor(k);
  return null;
}
const catSummary = (c) => (state.L ? state.L.categorySummary(state.L.categoryCounts(c.wallets.filter((w) => catOf(w.wallet)).map((w) => ({ label: { category: catOf(w.wallet) } })))) : "");

async function api(path) { const r = await fetch(path); const j = await r.json(); if (!r.ok) throw new Error(j.error || r.status); return j; }

/* Упаковка кругов: крупные в центре, каждый следующий — в касание к уже стоящим, ближайший к центру без наложения. Меняет x, y. */
function pack(items, gap = 2) {
  const placed = [];
  for (const c of [...items].sort((a, b) => b.r - a.r)) {
    if (!placed.length) { c.x = 0; c.y = 0; placed.push(c); continue; }
    let best = null, bestD = Infinity;
    for (const p of placed) {
      const dist = p.r + c.r + gap;
      for (let k = 0; k < 28; k++) {
        const a = (k / 28) * 2 * Math.PI, x = p.x + dist * Math.cos(a), y = p.y + dist * Math.sin(a);
        const d = x * x + y * y;
        if (d >= bestD) continue;
        if (placed.every((q) => (q.x - x) ** 2 + (q.y - y) ** 2 >= (q.r + c.r + gap - 1e-6) ** 2)) { best = [x, y]; bestD = d; }
      }
    }
    c.x = best[0]; c.y = best[1]; placed.push(c);
  }
  return items;
}

/* Цвет пузыря по результату кошелька: знак задаёт оттенок, величина — насыщенность. */
function fillOf(pnl) {
  if (!pnl) return ["color-mix(in srgb, var(--mute) 25%, transparent)", "var(--mute)"];
  const k = 0.25 + 0.65 * Math.min(1, Math.log10(1 + Math.abs(pnl)) / 4), col = pnl > 0 ? "var(--up)" : "var(--down)";
  return [`color-mix(in srgb, ${col} ${Math.round(k * 100)}%, transparent)`, col];
}

/* Роли запуска (сервер: launch): Dev — создатель запуска, Early — купили или получили токены в первую минуту торгов */
const LAUNCH_COLOR = { dev: "#d9363e", early: "#e08a00" }, LAUNCH_NAME = { dev: "Dev", early: "Early" };
const launchTag = (w) => (w.launch ? `<span class="tag ${w.launch}" title="${w.launch === "dev" ? "created the launch (sender of the token creation transaction)" : "bought or received in the first " + (state.data.launch?.windowSec ?? 60) + " s of trading"}">${LAUNCH_NAME[w.launch]}</span>` : "");

/* «в позиции» — как в заливе: остаток от 0,05 % эмиссии; свой кошелёк считается при любом заметном остатке */
const HOLD_MIN = 0.05, DUST_PCT = 0.0001;
const holding = (w) => w.sharePct > DUST_PCT;
const inPos = (w) => w.sharePct >= HOLD_MIN || (isMine(w.wallet) && holding(w));
const held = (c) => c.wallets.some(inPos);

function visible() {
  const onlyHold = $("#onlyHold").checked, profitOnly = $("#onlyProfit").checked, singles = $("#showSingles").checked, onlyMine = $("#onlyMine").checked, onlyLabeled = $("#onlyLabeled").checked, onlyLaunch = $("#onlyLaunch").checked;
  /* кластеры со своими и помеченными кошельками видны всегда: фильтры прибыли и одиночек их не прячут (сервер включает их в ответ сам) */
  return state.data.clusters.filter((c) => (onlyMine ? clusterMine(c) : onlyLaunch ? !!c.launch : onlyLabeled ? c.labeled > 0 : c.labeled > 0 || c.launch === "dev" || ((singles || c.size > 1) && (!profitOnly || c.pnl > 0) && (!onlyHold || held(c)))));
}

function layout(clusters) {
  const K = 14, items = clusters.map((c) => {
    const ws = c.wallets.map((w) => ({ w, r: Math.max(3, K * Math.sqrt(Math.max(w.peakPct, 0.02))) }));
    if (c.size === 1) return { c, r: ws[0].r, ws, single: true };
    pack(ws, 10);
    let sx = 0, sy = 0, sm = 0;
    for (const m of ws) { sx += m.x * m.r * m.r; sy += m.y * m.r * m.r; sm += m.r * m.r; }
    const cx = sx / sm, cy = sy / sm;
    for (const m of ws) { m.x -= cx; m.y -= cy; }
    /* при наведении кластер раскрывается: те же кошельки, раздвинутые, со стрелками и подписями; место среди соседей не меняется */
    const r = Math.max(...ws.map((m) => Math.hypot(m.x, m.y) + m.r)) + 5, k = 2.2;
    const ex = ws.map((m) => ({ ...m, x: m.x * k, y: m.y * k }));
    return { c, r, ws, ex, rx: Math.max(...ex.map((m) => Math.hypot(m.x, m.y) + m.r)) + 30 };
  });
  pack(items, 18);
  return items;
}

/* Переводы между кошельками выбранного кластера: стрелка от отправителя к получателю, толщина — доля эмиссии; встречные переводы расходятся в стороны */
function arrowsOf(c, i) {
  const pos = new Map(i.ws.map((m) => [m.w.wallet, m])), sup = state.data.supply;
  return '<g class="arrows">' + c.edges.slice(0, 12).map(([a, b, t]) => {
    const A = pos.get(a), B = pos.get(b);
    if (!A || !B) return "";
    const dx = B.x - A.x, dy = B.y - A.y, len = Math.hypot(dx, dy) || 1, ux = dx / len, uy = dy / len, off = 3.5;
    const x1 = i.x + A.x + ux * A.r - uy * off, y1 = i.y + A.y + uy * A.r + ux * off, x2 = i.x + B.x - ux * (B.r + 2) - uy * off, y2 = i.y + B.y - uy * (B.r + 2) + ux * off;
    const share = (t / sup) * 100, wd = Math.min(4, 1 + 1.2 * Math.sqrt(share));
    return `<line class="ar" x1="${x1.toFixed(1)}" y1="${y1.toFixed(1)}" x2="${x2.toFixed(1)}" y2="${y2.toFixed(1)}" stroke-width="${wd.toFixed(1)}" marker-end="url(#ah)"/><text class="at" x="${((x1 + x2) / 2 - uy * 9).toFixed(1)}" y="${((y1 + y2) / 2 + ux * 9 + 3).toFixed(1)}">${pc(share)}</text>`;
  }).join("") + "</g>";
}

function draw() {
  const items = layout(visible()), svg = $("#map");
  const hidden = $("#onlyHold").checked ? state.data.clusters.filter((c) => !held(c) && (c.size > 1 || $("#showSingles").checked) && (!$("#onlyProfit").checked || c.pnl > 0) && !c.labeled && c.launch !== "dev").length : 0;
  $("#count").textContent = items.length + " shown" + (hidden ? ` · ${hidden} exited hidden` : "");
  if (!items.length) { svg.setAttribute("viewBox", "0 0 640 120"); svg.innerHTML = '<text x="320" y="62" style="font-weight:400">No clusters match the filters</text>'; return; }
  let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
  for (const i of items) { const r = i.r + (i.rx ? (i.rx - i.r) * 0.5 : 0); x0 = Math.min(x0, i.x - r); y0 = Math.min(y0, i.y - r); x1 = Math.max(x1, i.x + r); y1 = Math.max(y1, i.y + r); }
  const W = Math.max(x1 - x0 + 30, 560), H = Math.max(y1 - y0 + 30, 300), mx = (x0 + x1) / 2, my = (y0 + y1) / 2;
  svg.setAttribute("viewBox", `${(mx - W / 2).toFixed(1)} ${(my - H / 2).toFixed(1)} ${W.toFixed(1)} ${H.toFixed(1)}`);
  const inCat = (w) => !state.cat || catOf(w.wallet) === state.cat;
  svg.innerHTML = '<defs><marker id="ah" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="4" markerHeight="4" orient="auto-start-reverse"><path d="M0 0 10 5 0 10z" class="ah"/></marker></defs>' + items.map((i) => {
    const c = i.c, tip = `${short(c.id)} · ${c.size} wallet${c.size > 1 ? "s" : ""} · peak ${pc(c.peakPct)} of supply · result ${usd(c.pnl)}${c.approx ? " ≈" : ""}`;
    const mineC = clusterMine(c), rc = mineC ? null : ringColor(c);
    const ring = i.single ? "" : `<circle class="ring${mineC ? " mine" : ""}" cx="${i.x.toFixed(1)}" cy="${i.y.toFixed(1)}" r="${i.r.toFixed(1)}"${rc ? ` style="stroke:${rc};stroke-width:1.5"` : ""}/>`;
    const dotsOf = (wsList, zoomed) => wsList.map((m) => {
      const w = m.w, [f, s] = fillOf(w.pnl), cx = i.x + (i.single ? 0 : m.x), cy = i.y + (i.single ? 0 : m.y), me = isMine(w.wallet), lb = labelOf(w.wallet), cat = catOf(w.wallet);
      const who = (w.launch ? LAUNCH_NAME[w.launch] + (w.launch === "dev" && state.data.launch?.devBoughtPct ? " (took " + pc(state.data.launch.devBoughtPct) + " at launch)" : "") + " · " : "") + (me ? "You" + (state.mine.get(w.wallet) ? " (" + state.mine.get(w.wallet) + ")" : "") : "") + (lb ? (me ? " · " : "") + lb.name + " · " + state.L.categoryName(lb.category) + (lb.note ? " · " + lb.note.split("\n")[0].slice(0, 100) : "") : "");
      const bs = Math.max(6, Math.min(10, m.r * 0.8 + 4)), badge = cat ? `<rect class="bd" x="${(cx + m.r * 0.62 - 1).toFixed(1)}" y="${(cy - m.r * 0.62 - bs + 2).toFixed(1)}" width="${bs.toFixed(1)}" height="${bs.toFixed(1)}" rx="2" fill="${state.L.categoryColor(cat)}"/>` : "";
      const lcol = w.launch ? LAUNCH_COLOR[w.launch] : null, lx = cx - m.r * 0.62 - bs + 1, ly = cy - m.r * 0.62 - bs + 2;
      const lbadge = lcol ? `<rect class="bd" x="${lx.toFixed(1)}" y="${ly.toFixed(1)}" width="${bs.toFixed(1)}" height="${bs.toFixed(1)}" rx="2" fill="${lcol}"/><text class="bdl" x="${(lx + bs / 2).toFixed(1)}" y="${(ly + bs - 1.6).toFixed(1)}" style="font-size:${(bs * 0.85).toFixed(1)}px">${w.launch === "dev" ? "D" : "E"}</text>` : "";
      /* название — у крупных пузырей с меткой и у своих; у мелких оно в подсказке */
      const nm = me ? (lb?.name || state.mine.get(w.wallet) || "You") : lb && (m.r >= 18 || zoomed) ? lb.name : zoomed ? "…" + w.wallet.slice(-4) : "";
      const name = nm ? `<text class="${me ? "you" : "nm"}" x="${cx.toFixed(1)}" y="${(cy + m.r + 12).toFixed(1)}">${esc(nm.length > 14 ? nm.slice(0, 13) + "…" : nm)}</text>` : "";
      const hold = holding(w), ratio = w.peakPct > 0 ? Math.min(1, w.sharePct / w.peakPct) : 0, ri = hold ? Math.max(2.5, m.r * Math.sqrt(ratio)) : 0;
      const now = hold ? `<circle class="in ${w.role}" cx="${cx.toFixed(1)}" cy="${cy.toFixed(1)}" r="${Math.min(ri, m.r).toFixed(1)}" fill="${f}" stroke="${s}" stroke-width="1.2"/>` : "";
      const held$ = hold ? `holds ${pc(w.sharePct)} now (${nf(0).format(ratio * 100)}% of peak)` : "exited";
      const ol = otherOn() ? other.wallets.get(w.wallet) : null, tr = ol ? other.traders.get(w.wallet) : null;
      const oc = !tr ? "var(--mute)" : tr.plus > tr.minus ? "var(--up)" : "var(--down)";
      const otherMark = ol?.length ? `<circle class="ot" cx="${cx.toFixed(1)}" cy="${cy.toFixed(1)}" r="${(m.r + 3).toFixed(1)}" stroke="${oc}"/><rect class="otb" x="${(cx - m.r - 4).toFixed(1)}" y="${(cy - m.r - 7).toFixed(1)}" width="${ol.length > 9 ? 22 : 18}" height="11" rx="5.5"/><text class="otn" x="${(cx - m.r - 4 + (ol.length > 9 ? 11 : 9)).toFixed(1)}" y="${(cy - m.r - 1.5).toFixed(1)}">+${ol.length}</text>` : "";
      return `<g class="wg${inCat(w) ? "" : " dim"}" data-w="${esc(w.wallet)}"><circle class="w ${w.role}${hold ? "" : " gone"}${me ? " mine" : ""}" cx="${cx.toFixed(1)}" cy="${cy.toFixed(1)}" r="${m.r.toFixed(1)}" fill="color-mix(in srgb, ${s} 12%, transparent)"><title>${esc(who ? who + " · " : "")}${esc(w.wallet)} · ${w.role} · peak ${pc(w.peakPct)} · ${held$} · ${usd(w.pnl)}${w.approx ? " ≈" : ""}</title></circle>${now}${otherMark}${badge}${lbadge}${name}</g>`;
    }).join("");
    const dots = dotsOf(i.ws, false);
    const sum = i.single ? "" : catSummary(c), hs = held(c) || c.sharePct > DUST_PCT ? `holds ${pc(c.sharePct)} of ${pc(c.peakPct)}` : "exited";
    const labelAt = (r) => `<text x="${i.x.toFixed(1)}" y="${(i.y - r - 4).toFixed(1)}">${usd(c.pnl)}${sum ? " · " + esc(sum) : ""}</text><text class="hs" x="${i.x.toFixed(1)}" y="${(i.y + r + 11).toFixed(1)}">${hs}</text>`;
    const dim = state.cat && !c.wallets.some(inCat) ? " dim" : "";
    const ex = i.ex ? `<g class="ee"><circle class="ring xr${mineC ? " mine" : ""}" cx="${i.x.toFixed(1)}" cy="${i.y.toFixed(1)}" r="${i.rx.toFixed(1)}"${rc ? ` style="stroke:${rc};stroke-width:1.5"` : ""}/>${dotsOf(i.ex, true)}${arrowsOf(c, { x: i.x, y: i.y, ws: i.ex })}${labelAt(i.rx)}</g>` : "";
    return `<g class="cl${state.sel === c.id ? " sel" : ""}${dim}" data-id="${esc(c.id)}"><title>${esc(tip)}</title><g class="cc">${ring}${dots}${i.single ? "" : labelAt(i.r)}</g>${ex}</g>`;
  }).join("");
}

function table() {
  const rows = visible().slice(0, 60);
  $("#tbl thead").innerHTML = "<tr><th>Cluster</th><th>Wallets</th><th>Peak share</th><th>Now</th><th>Invested</th><th>Result</th><th>Return</th></tr>";
  $("#tbl tbody").innerHTML = rows.map((c) => `<tr class="${clusterMine(c) ? "mine" : ""}" data-id="${esc(c.id)}"><td class="mono">${short(c.id)}${copyBtn(c.id)}${clusterMine(c) ? ' <span class="tag me">You</span>' : ""}${c.launch ? launchTag({ launch: c.launch }) : ""}${c.wallets.filter((w) => labelOf(w.wallet)).slice(0, 2).map((w) => labelTag(w.wallet)).join("")}${c.approx ? ' <span class="tag w" title="approximate">≈</span>' : ""}</td><td>${c.size}</td><td>${pc(c.peakPct)}</td><td>${pc(c.sharePct)}</td><td>${usd(c.invested)}</td><td class="${cls(c.pnl)}">${usd(c.pnl)}</td><td class="${cls(c.ret)}">${ret(c.ret)}</td></tr>`).join("");
}

function pattern(c) {
  const parts = [];
  if (c.firstBuy != null) parts.push(`first pool buy ${day(c.firstBuy)}`);
  if (c.lastSell != null) parts.push(`last pool sale ${day(c.lastSell)}`);
  if (c.firstBuy != null && c.lastSell != null && c.lastSell > c.firstBuy) parts.push(`in the token for ${dur(c.lastSell - c.firstBuy)}`);
  const held = c.peakPct > 0 ? (c.sharePct / c.peakPct) * 100 : 0;
  parts.push(held >= 99 ? "still holds everything" : held < 1 ? "has exited" : `still holds ${nf(0).format(held)}% of its peak`);
  const relays = c.wallets.filter((w) => w.role === "relay").length;
  if (relays) parts.push(`${relays} of ${c.size} wallets received tokens mostly by transfer`);
  return parts.join(" · ");
}

function detail() {
  const el = $("#detail"), c = state.data.clusters.find((x) => x.id === state.sel);
  if (!c) { el.hidden = true; return; }
  const key = state.key, about = c.approx ? ' <span class="tag w" title="approximate">≈</span>' : "";
  const kv = [["Peak share", pc(c.peakPct)], ["Share now", pc(c.sharePct)], ["Invested", usd(c.invested)], ["Realized", `<span class="${cls(c.realized)}">${usd(c.realized)}</span>`],
    ["Open", `<span class="${cls(c.open)}">${usd(c.open)}</span>`], ["Result", `<span class="${cls(c.pnl)}">${usd(c.pnl)}</span>${about}`], ["Return", `<span class="${cls(c.ret)}">${ret(c.ret)}</span>`]];
  const wl = c.wallets.map((w) => `<tr class="${isMine(w.wallet) ? "mine" : ""}"><td class="addr mono"><a href="${ROUTE.positions(key)}?w=${esc(w.wallet)}" title="${esc(w.wallet)}">${short(w.wallet)}</a>${copyBtn(w.wallet)}${youTag(w.wallet)}${launchTag(w)}${labelTag(w.wallet)}</td><td><span class="role ${w.role}">${w.role}</span></td><td>${pc(w.peakPct)}</td><td>${pc(w.sharePct)}</td><td>${pc(w.bought / state.data.supply * 100)}</td><td>${pc(w.sold / state.data.supply * 100)}</td><td>${pc(w.recv / state.data.supply * 100)}</td><td>${pc(w.sent / state.data.supply * 100)}</td><td class="${cls(w.pnl)}">${usd(w.pnl)}${w.approx ? " ≈" : ""}</td>${otherOn() ? `<td class="tks">${otherChips(w)}</td>` : ""}</tr>`).join("");
  const edges = c.edges.slice(0, 8).map(([s, d, t]) => `${short(s)} → ${short(d)} ${pc(t / state.data.supply * 100)}`).join(" · ");
  el.innerHTML = `<button class="x" aria-label="Close" id="closeDetail">×</button><h2>Cluster ${short(c.id)} <span class="mute">${c.size} wallet${c.size > 1 ? "s" : ""}</span></h2>
    <p class="sub">${esc(pattern(c))}</p>
    <div class="kv">${kv.map(([k, v]) => `<div><div class="k">${k}</div><div class="v">${v}</div></div>`).join("")}</div>
    <div class="tbl"><table><thead><tr><th>Wallet</th><th>Role</th><th>Peak</th><th>Now</th><th>Bought</th><th>Sold</th><th>Received</th><th>Sent</th><th>Result</th>${otherOn() ? "<th>Other tokens</th>" : ""}</tr></thead><tbody>${wl}</tbody></table></div>
    ${edges ? `<div class="edges">Transfers between wallets (share of supply): ${esc(edges)}</div>` : ""}`;
  el.hidden = false;
}

function select(id) {
  state.sel = state.sel === id ? null : id;
  document.querySelectorAll("#map .cl").forEach((g) => g.classList.toggle("sel", g.dataset.id === state.sel));
  detail();
  if (state.sel) $("#detail").scrollIntoView({ behavior: "smooth", block: "nearest" });
}

/* Кнопки категорий: сколько помеченных кошельков какой категории на схеме; нажатие подсвечивает только их. */
function renderCats(cats) {
  const el = $("#cats");
  if (state.cat && !cats.some(([k]) => k === state.cat)) state.cat = null;
  if (state.labels && !state.labels.signedIn) { el.innerHTML = '<span class="mute">Sign in at <a href="/me">My wallets</a> to see your labels on the map.</span>'; return; }
  el.innerHTML = cats.map(([k, n]) => `<button class="chip" data-k="${k}" aria-pressed="${state.cat === k}"><i style="background:${state.L.categoryColor(k)}"></i>${esc(state.L.categoryName(k))} ${n}</button>`).join("");
}

/* Карточки считаются по тем же кластерам, что и схема: «в позиции» фильтрует и их */
function drawCards(mineCard, labCard, launchCard = []) {
  const d = state.data, cl = d.clusters, onlyHold = $("#onlyHold").checked;
  const multi = cl.filter((c) => c.size > 1 && (!onlyHold || held(c))), profit = multi.filter((c) => c.pnl > 0), best = multi[0];
  const holders = multi.flatMap((c) => c.wallets.filter(inPos));
  const cards = [
    ["Clusters", nf(0).format(multi.length), `of 2+ wallets${onlyHold ? " in position" : ""} · hubs left out: ${nf(0).format(d.hubs)}`],
    ["In profit", multi.length ? nf(0).format(profit.length) : "—", multi.length ? `${nf(0).format(profit.length / multi.length * 100)}% of clusters` : ""],
    ["Held by clusters", pc(multi.reduce((s, c) => s + c.sharePct, 0)), `${nf(0).format(holders.length)} wallet${holders.length === 1 ? "" : "s"} in position now`],
    ["Total result", `<span class="${cls(multi.reduce((s, c) => s + c.pnl, 0))}">${usd(multi.reduce((s, c) => s + c.pnl, 0))}</span>`, "realized plus open, these clusters"],
    ["Best cluster", best ? `<span class="${cls(best.pnl)}">${usd(best.pnl)}</span>` : "—", best ? `${best.size} wallets · holds ${pc(best.sharePct)} of ${pc(best.peakPct)}` : ""],
    ["Single wallets", nf(0).format(d.singlesTotal ?? 0), "without links; the top 100 by result can be shown"],
    ...mineCard,
    ...labCard,
    ...launchCard,
  ];
  $("#cards").innerHTML = cards.map(([k, v, s]) => `<div class="card"><div class="k">${k}</div><div class="v">${v}</div><div class="s">${s || "&nbsp;"}</div></div>`).join("");
}

/* Карточки Dev и Early: данные берутся из кошельков с ролью launch, которые сервер всегда кладёт в ответ */
function launchCards() {
  const d = state.data, L = d.launch;
  if (!L) return [];
  const all = d.clusters.flatMap((c) => c.wallets), dev = all.find((w) => w.launch === "dev"), early = all.filter((w) => w.launch === "early");
  const out = [];
  out.push(["Dev", dev ? `<span class="${cls(dev.pnl)}">${usd(dev.pnl)}</span>` : "—", dev ? `${esc(short(dev.wallet))} · holds ${pc(dev.sharePct)} · bought ${pc(dev.bought / d.supply * 100)} · sold ${pc(dev.sold / d.supply * 100)}` : L.dev ? `${esc(short(L.dev))} · did not buy or hold this token` : "creator of the launch not found"]);
  const still = early.filter((w) => w.sharePct > DUST_PCT);
  out.push(["Early", nf(0).format(early.length), `first ${L.windowSec} s of trading · ${nf(0).format(still.length)} still hold ${pc(early.reduce((s, w) => s + w.sharePct, 0))} · result <span class="${cls(early.reduce((s, w) => s + w.pnl, 0))}">${usd(early.reduce((s, w) => s + w.pnl, 0))}</span>`]);
  return out;
}

let lastCards = [[], [], []];
const drawCardsNow = () => drawCards(...lastCards);
function render() {
  const d = state.data, cl = d.clusters;
  const info = state.list.find((t) => t.key === state.key);
  $("#bar").innerHTML = `<span>Block ${nf(0).format(d.cursor)} · recomputed ${ago(d.updatedAt)}</span>`;
  if (info) { const h = document.createElement("h2"); h.textContent = d.name; $("#bar").prepend(window.tokenId(info, h)); document.title = "Bubbles " + d.symbol + " — " + window.tokenChainName(info.chain); }
  const mineW = cl.flatMap((c) => c.wallets.filter((w) => isMine(w.wallet))), mineTotal = mineIn(state.key).length;
  $("#mineBox").hidden = !mineTotal;
  const mineCard = mineTotal ? [["Your wallets", `${nf(0).format(mineW.length)} of ${nf(0).format(mineTotal)}`, mineW.length ? `result <span class="${cls(mineW.reduce((s, w) => s + w.pnl, 0))}">${usd(mineW.reduce((s, w) => s + w.pnl, 0))}</span> · ${pc(mineW.reduce((s, w) => s + w.sharePct, 0))} of supply · ${nf(0).format(cl.filter((c) => clusterMine(c) && c.size > 1).length)} in clusters` : "none of them has a position in this token"]] : [];
  const lbW = cl.flatMap((c) => c.wallets.filter((w) => catOf(w.wallet))), cats = state.L && lbW.length ? state.L.categoryCounts(lbW.map((w) => ({ label: { category: catOf(w.wallet) } }))) : [];
  $("#labBox").hidden = !lbW.length;
  renderCats(cats);
  const labCard = lbW.length ? [["Labeled", nf(0).format(lbW.length), esc(state.L.categorySummary(cats, 4))]] : [];
  const info2 = state.list.find((t) => t.key === state.key);
  $("#otherBox").hidden = !state.list.some((t) => t.key !== state.key && t.built && sameNet(t, info2));
  const launchCard = launchCards(), L = d.launch;
  $("#launchBox").hidden = !(L && (L.dev || L.early));
  lastCards = [mineCard, labCard, launchCard]; drawCards(mineCard, labCard, launchCard);
  draw(); table(); detail(); loadOther(); loadLeaders();
}

/* Прибыльные кошельки: топ-10 этого токена и кошельки, прошедшие порог минимум в двух токенах сети (/api/leaders).
   Метка «new» — у вошедшего нет своей метки на этом кошельке. */
const lead = { data: null, busy: false, noLabel: false, all: false };
async function loadLeaders() {
  if (!lead.data && !lead.busy) {
    lead.busy = true;
    try { lead.data = await api("/api/leaders"); } catch { lead.data = null; }
    lead.busy = false;
  }
  drawLeaders();
}
function drawLeaders() {
  const box = $("#leaders"), info = state.list.find((t) => t.key === state.key), d = lead.data?.[info?.chain === "solana" ? "solana" : "evm"];
  if (!d) { box.hidden = true; return; }
  const here = d.tokens.find((t) => t.key === state.key), symOf = (k) => d.tokens.find((t) => t.key === k)?.symbol ?? k;
  const signed = !!state.labels?.signedIn, rule = lead.data.rule;
  const keep = (w) => !(lead.noLabel && signed && labelOf(w));
  const who = (w) => `<a href="${ROUTE.bay(state.key)}?w=${esc(w)}" target="_blank" rel="noopener">${esc(short(w))}</a>${copyBtn(w)} ${youTag(w)}${labelTag(w) || (signed ? '<span class="tag" title="no label of yours on this wallet">new</span>' : "")}`;
  const top = (here?.top ?? []).filter((x) => keep(x.wallet));
  const cross = d.cross.filter((e) => keep(e.wallet)), shownCross = lead.all ? cross : cross.slice(0, 50);
  const res = (x) => `<td class="up">${x.approx ? "≈ " : ""}+${esc(usd(x.total))}</td>`;
  const topRows = top.map((x, i) => `<tr><td>${i + 1}</td><td>${who(x.wallet)}</td>${res(x)}<td>${esc(usd(x.turnover))}</td><td>${x.sells}</td><td>${x.held ? "holds" : "exited"}</td></tr>`).join("");
  const chips = (e) => e.tokens.map((t) => `<a class="tk up" href="${ROUTE.bay(t.key)}?w=${esc(e.wallet)}" target="_blank" rel="noopener" title="result ${esc(usd(t.total))} · place ${t.rank}${t.top ? " (top " + rule.top + ")" : ""}">${esc(symOf(t.key))} +${esc(usd(t.total))}</a>`).join(" ");
  const crossRows = shownCross.map((e) => `<tr><td>${e.tokens.length}</td><td>${who(e.wallet)}</td>${res(e)}<td>${esc(usd(e.turnover))}</td><td>${chips(e)}</td></tr>`).join("");
  const none = (n) => `<tr><td colspan="${n}" class="mute">none</td></tr>`;
  box.innerHTML = `<div class="lead-head"><h3>Profitable wallets</h3><span class="mute">in profit, turnover from ${esc(usd(rule.minTurnoverUsd))} in the pool</span>${signed ? `<label class="chk"><input type="checkbox" id="leadNoLabel"${lead.noLabel ? " checked" : ""}> not labeled yet</label>` : ""}</div>
    <h4>Top ${rule.top} in ${esc(here?.symbol ?? state.key)} <span class="mute">${here ? nf(0).format(here.passed) + " passed the threshold" : "no data"}</span></h4>
    <div class="tbl"><table><thead><tr><th>#</th><th>Wallet</th><th>Result</th><th>Turnover</th><th>Sells</th><th>Now</th></tr></thead><tbody>${topRows || none(6)}</tbody></table></div>
    <h4>In ${rule.minTokens}+ tokens of this network <span class="mute">${nf(0).format(cross.length)} wallets · passed the threshold in each token, not only the top ${rule.top}</span></h4>
    <div class="tbl"><table><thead><tr><th>Tokens</th><th>Wallet</th><th>Sum of results</th><th>Turnover</th><th>Where</th></tr></thead><tbody>${crossRows || none(5)}</tbody></table></div>
    ${cross.length > 50 && !lead.all ? `<button class="chip" id="leadAll">Show all ${cross.length}</button>` : ""}`;
  box.hidden = false;
}

async function load(key) {
  state.key = key; state.sel = null;
  try { localStorage.setItem("baleen-last-token", key); } catch { /* без запоминания */ }
  history.replaceState(null, "", ROUTE.url(key));
  state.picker?.setCurrent(key);
  const nb = $("#navbay"), np = $("#navpos"), nu = $("#navbub");
  if (nb) nb.href = ROUTE.bay(key); if (np) np.href = ROUTE.positions(key); if (nu) nu.href = ROUTE.url(key);
  const nd = $("#navdev"); if (nd) nd.href = "/bay/" + key + "/dev";
  $("#map").innerHTML = ""; $("#cards").innerHTML = "";
  const addrs = addrsFor(key);
  try { state.data = await api("/api/bubbles?key=" + key + (addrs.length ? "&addrs=" + encodeURIComponent(addrs.join(",")) : "")); } catch (e) { $("#bar").innerHTML = `<span class="err">${esc(e.message)}</span>`; return; }
  if (!state.data.built) { $("#bar").innerHTML = '<span class="err">No data built for this token yet.</span>'; return; }
  render();
}

async function init() {
  let mw = null;
  try { mw = await import("/my-wallets.js"); state.mine = new Map((await mw.loadMine()).wallets.map((w) => [w.wallet, w.label])); } catch { /* без своих кошельков */ }
  await loadLabelsState();
  let list = await api("/api/tokens");
  try { if (mw && state.mine?.size) list = await mw.orderTokens(list, [...state.mine.keys()]); } catch { /* без сводки своих позиций */ }
  state.list = list;
  $("#onlyMine").checked = new URLSearchParams(location.search).get("mine") === "1";
  state.picker = (await import("/token-picker.js")).mountPicker($("#tabs"), { list, summary: mw?.lastSummary ?? null, onPick: load }); // свои позиции, поиск и все токены
  $("#onlyHold").onchange = () => { drawCardsNow(); draw(); table(); loadOther(); };
  $("#otherTokens").checked = (() => { try { return localStorage.getItem("baleen-bub-other") === "1"; } catch { return false; } })();
  $("#otherTokens").onchange = () => { try { localStorage.setItem("baleen-bub-other", $("#otherTokens").checked ? "1" : "0"); } catch { /* без запоминания */ } draw(); table(); detail(); loadOther(); };
  $("#onlyProfit").onchange = () => { draw(); table(); loadOther(); };
  $("#showSingles").onchange = () => { draw(); table(); loadOther(); };
  $("#onlyMine").onchange = () => { draw(); table(); };
  $("#leaders").addEventListener("change", (e) => { if (e.target.id === "leadNoLabel") { lead.noLabel = e.target.checked; drawLeaders(); } });
  $("#leaders").addEventListener("click", (e) => { if (e.target.id === "leadAll") { lead.all = true; drawLeaders(); } });
  $("#onlyLabeled").onchange = () => { draw(); table(); };
  $("#onlyLaunch").onchange = () => { draw(); table(); };
  $("#cats").addEventListener("click", (e) => { const b = e.target.closest(".chip"); if (!b) return; state.cat = state.cat === b.dataset.k ? null : b.dataset.k; document.querySelectorAll("#cats .chip").forEach((x) => x.setAttribute("aria-pressed", x.dataset.k === state.cat)); draw(); });
  window.addEventListener("labels:change", async () => { await loadLabelsState(); if (state.key) load(state.key); });
  document.addEventListener("keydown", (e) => { if (e.key === "Escape" && state.sel) select(state.sel); });
  /* раскрытие по наведению с задержкой входа и выхода: перерисовка под курсором не вызывает мигания; поднятый над соседями кластер переносится один раз */
  const svgEl = $("#map");
  let hot = null, tIn = 0, tOut = 0;
  const cool = () => { if (hot) { hot.classList.remove("hot"); hot = null; } svgEl.classList.remove("has-hot"); };
  svgEl.addEventListener("mouseover", (e) => {
    const g = e.target.closest(".cl");
    if (!g) return;
    clearTimeout(tOut);
    if (g === hot) return;
    if (!g.querySelector(":scope > .ee")) { clearTimeout(tIn); tOut = setTimeout(cool, 140); return; } /* одиночка раскрывать нечем: схема остаётся как есть */
    clearTimeout(tIn);
    tIn = setTimeout(() => { cool(); hot = g; if (g !== svgEl.lastElementChild) svgEl.appendChild(g); g.classList.add("hot"); svgEl.classList.add("has-hot"); }, hot ? 60 : 140);
  });
  svgEl.addEventListener("mouseout", (e) => {
    const g = e.target.closest(".cl");
    if (!g || g.contains(e.relatedTarget)) return;
    clearTimeout(tIn);
    clearTimeout(tOut);
    tOut = setTimeout(cool, 140);
  });
  /* два клика подряд по одному кошельку — он в заливе, в новой вкладке; свой счётчик, потому что схема может перерисоваться между кликами */
  let lastW = null, lastT = 0;
  $("#map").addEventListener("click", (e) => {
    const wg = e.target.closest(".wg"), now = Date.now();
    if (wg && wg.dataset.w === lastW && now - lastT < 450) { lastW = null; window.open(ROUTE.bay(state.key) + "?w=" + encodeURIComponent(wg.dataset.w), "_blank", "noopener"); return; }
    lastW = wg ? wg.dataset.w : null; lastT = now;
    const g = e.target.closest(".cl"); if (g) select(g.dataset.id);
  });
  document.addEventListener("click", copyHandler, true); /* до обработчиков строк: копирование не открывает кластер */
  $("#tbl tbody").addEventListener("click", (e) => { if (e.target.closest(".cp")) return; const r = e.target.closest("tr"); if (r) select(r.dataset.id); });
  $("#detail").addEventListener("click", (e) => { if (e.target.id === "closeDetail") select(state.sel); });
  const first = list.find((t) => t.built);
  if (first) load(ROUTE.key() || first.key); else $("#bar").innerHTML = '<span class="err">No data built. Run: npm run build</span>';
}
init();
