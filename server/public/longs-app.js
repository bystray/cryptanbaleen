// Longs: по каждому токену — вход китов, их медиана, цена сейчас и своя позиция. Данные: /api/longs.
// Своё берётся из «Мои кошельки», избранное — то же, что в строке токенов (звёздочка).
import { loadFavs, saveFavs } from "/token-picker.js";
import { loadMine } from "/my-wallets.js";
import { wallFace, wallZoom, wallZoomOff } from "/wall-view.js";
import { MIN_WHALES, exitOpacity } from "/wall.js";

const $ = (s) => document.querySelector(s);
const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);
const nf = (d = 0) => new Intl.NumberFormat("en-US", { maximumFractionDigits: d, minimumFractionDigits: d });
const usd = (v) => v == null ? "—" : (v < 0 ? "−" : "") + "$" + (Math.abs(v) >= 1000 ? nf(0).format(Math.abs(v)) : nf(2).format(Math.abs(v)));
const px = (v) => v == null ? "—" : "$" + (v >= 0.01 ? nf(4).format(v) : Number(v.toPrecision(3)).toString());
const cls = (v) => v == null ? "mute" : v > 0 ? "up" : v < 0 ? "down" : "mute";
const ago = (ms) => { if (ms == null) return "no data"; const m = Math.round((Date.now() - ms) / 60000); return m < 1 ? "just now" : m < 90 ? m + " min ago" : m < 2880 ? Math.round(m / 60) + " h ago" : Math.round(m / 1440) + " d ago"; };

const TAB_LS = "bln-longs-tab", TABS = ["all", "pos", "fav"];
const CHIPS = [["all", "All"], ["below", "Below median"], ["above", "Above median"], ["cheap", "Below every whale"]];
const S = { data: null, favs: { keys: [], where: "local" }, tab: "fav", chip: "all", sort: { k: "toMedian", dir: 1 }, mine: false };
try { const t = localStorage.getItem(TAB_LS); if (TABS.includes(t)) S.tab = t; } catch { /* без запоминания */ }

/* стена строится от трёх китов с известным входом; токены с меньшим числом уходят в свёрнутый блок */
const hasWall = (r) => r.whales.list.length >= MIN_WHALES;
const inTab = (r) => S.tab === "all" || (S.tab === "pos" ? r.me?.held : S.favs.keys.includes(r.key));
const chipOf = {
  all: () => true,
  below: (r) => r.toMedian != null && r.toMedian < 0,
  above: (r) => r.toMedian != null && r.toMedian > 0,
  cheap: (r) => r.price > 0 && r.whales.entries.length > 0 && r.price < r.whales.entries[0],
};
/* разница медиан в долларах капитализации: средние минус киты, то же число, что фиолетовое на стене */
const gapOf = (r) => r.whales.median > 0 && r.whales.medianM > 0 ? (r.whales.medianM - r.whales.median) * r.supply : null;
const keyOf = { toMedian: (r) => r.toMedian, whales: (r) => r.whales.list.length, gap: (r) => { const v = gapOf(r); return v == null ? null : Math.abs(v); }, /* по модулю: важна величина разрыва, не знак */
  pl: (r) => r.me?.held ? r.me.open : null, sym: (r) => r.symbol.toLowerCase() };
const sorted = (list) => {
  const f = keyOf[S.sort.k], d = S.sort.dir;
  return [...list].sort((a, b) => { const x = f(a), y = f(b); if (x == null || y == null) return x == null && y == null ? 0 : x == null ? 1 : -1; return (x < y ? -1 : x > y ? 1 : 0) * d; });
};

/** Деньги крупно, как в Заливе: «$437.77 K» с неразрывным пробелом; плашка стены показывает цену входа капитализацией. */
const fmtCap = (v) => {
  const a = Math.abs(v), sign = v < 0 ? "−" : "";
  for (const [base, word] of [[1e9, "B"], [1e6, "M"], [1e3, "K"]]) if (a >= base) return sign + "$" + nf(2).format(a / base) + " " + word;
  return sign + "$" + Math.round(a);
};
/* в колонке только число: единица «$ K» стоит в шапке, поэтому все значения в тысячах */
const fmtGap = (v) => v == null ? "—" : (v > 0 ? "+" : v < 0 ? "−" : "") + nf(2).format(Math.abs(v) / 1000);
const pct2 = (v) => nf(2).format(v) + " %";

/** Тот же элемент, что вверху Залива («стена китов»): серая линия на каждого кита, жёлтая медиана китов, фиолетовая средних, точка рынка, синяя линия ваш вход. */
function fillWalls(root) {
  for (const cell of root.querySelectorAll(".wall-cell")) {
    const r = S.data.tokens.find((x) => x.key === cell.dataset.k);
    if (!r) continue;
    const face = wallFace({ whales: r.whales.list, rate: r.price, mine: r.me?.held ? r.me.entry : null, medianW: r.whales.median, medianM: r.whales.medianM,
      fmtE: (p) => fmtCap(p * r.supply), pctFmt: pct2, fishMin: "0.05" });
    if (!face) { const n = r.whales.list.length; cell.innerHTML = '<span class="mute" title="The wall needs at least 3 whales with a known entry price">' + (n ? n + " whale" + (n === 1 ? "" : "s") + " with a known entry" : "no whales with a known entry") + "</span>"; continue; }
    /* без title: всплывающая подсказка ложилась поверх увеличенной стены */
    cell.setAttribute("aria-label", face.text.replace(/\n/g, ". "));
    cell.replaceChildren(...face.parts);
  }
}

function rowHtml(r) {
  const fav = S.favs.keys.includes(r.key);
  return `<tr class="lg-row" data-k="${esc(r.key)}">
    <td><div class="sym-cell"><button type="button" class="star" data-fav="${esc(r.key)}" aria-pressed="${fav}" aria-label="${fav ? "Remove from" : "Add to"} favourites: ${esc(r.symbol)}" title="${fav ? "Remove from favourites" : "Add to favourites"}">${fav ? "★" : "☆"}</button>
      <span><a class="sym" href="/bay/${encodeURIComponent(r.key)}">${esc(r.symbol)}</a><span class="age">data ${ago(r.updatedAt)}</span></span></div></td>
    <td><div class="wall-cell" data-k="${esc(r.key)}"></div></td>
    <td>${r.whales.list.length}</td>
    <td class="${gapOf(r) == null ? "mute" : "gap"}">${fmtGap(gapOf(r))}</td>
    <td class="${cls(r.me?.held ? r.me.open : null)}">${r.me?.held ? usd(r.me.open) : "—"}${r.me?.held && r.me.entry ? `<span class="sub">entry ${px(r.me.entry)}</span>` : ""}</td></tr>`;
}

function render() {
  const d = S.data;
  if (!d) return;
  for (const b of document.querySelectorAll("#tabs button")) b.setAttribute("aria-selected", String(b.dataset.t === S.tab));
  const fresh = d.tokens.filter((r) => !r.stale), stale = d.tokens.filter((r) => r.stale);
  const freshTab = fresh.filter(inTab), base = freshTab.filter(hasWall), baseFew = freshTab.filter((r) => !hasWall(r)), baseStale = stale.filter(inTab);
  $("#chips").innerHTML = CHIPS.map(([id, label]) => `<button type="button" class="chip" data-c="${id}" aria-pressed="${S.chip === id}">${label} · ${base.filter(chipOf[id]).length}</button>`).join("");
  const shown = sorted(base.filter(chipOf[S.chip])), shownFew = sorted(baseFew.filter(chipOf[S.chip])), shownStale = sorted(baseStale.filter(chipOf[S.chip]));
  const th = (k, label, sortable = true) => `<th ${sortable ? `data-s="${k}"` : 'class="nosort"'}${S.sort.k === k ? ` class="sorted" data-dir="${S.sort.dir > 0 ? "↑" : "↓"}"` : ""}>${label}</th>`;
  $("#tbl thead").innerHTML = `<tr>${th("sym", "Token")}${th("toMedian", "Whales · you · market")}${th("whales", "Whales")}${th("gap", "Median gap, $ K")}${th("pl", "Your open result")}</tr>`;
  const empty = S.tab === "fav" && !S.favs.keys.length
    ? `<tr><td colspan="5" class="empty">No favourites yet. Star a token to watch it here, or <button type="button" data-all>show all tokens</button>.</td></tr>`
    : S.tab === "pos" && !S.mine ? `<tr><td colspan="5" class="empty">Add your wallets in <a href="/me">My wallets</a> to see the tokens you hold.</td></tr>`
    : shownStale.length || shownFew.length ? `<tr><td colspan="5" class="empty">No tokens with fresh data and a wall here. See the groups below.</td></tr>`
    : `<tr><td colspan="5" class="empty">Nothing matches.</td></tr>`;
  $("#tbl tbody").innerHTML = shown.length ? shown.map(rowHtml).join("") : empty;
  $("#count").textContent = `${shown.length} of ${base.length} token${base.length === 1 ? "" : "s"}` + (baseFew.length ? ` · ${baseFew.length} with few whales` : "") + (baseStale.length ? ` · ${baseStale.length} stale` : "");
  $("#few").hidden = !baseFew.length;
  if (!shown.length && shownFew.length) $("#few").open = true;
  $("#fewSum").textContent = `Few whales · ${baseFew.length} (fewer than ${MIN_WHALES} with a known entry price)`;
  $("#tblFew tbody").innerHTML = shownFew.map(rowHtml).join("");
  $("#stale").hidden = !baseStale.length;
  if (!shown.length && shownStale.length) $("#stale").open = true;
  $("#staleSum").textContent = `Stale · ${baseStale.length} (data older than a day)`;
  $("#tblStale tbody").innerHTML = shownStale.map(rowHtml).join("");
  hoverOff(); /* ячейки перерисованы: увеличенной по наведению копии не от чего закрыться */
  fillWalls(document);
  $("#upd").textContent = "Updated " + ago(d.at) + " · refreshes by itself";
  $("#mineNote").hidden = S.mine;
}

async function load() {
  let addrs = [];
  try { addrs = (await loadMine()).wallets.map((w) => w.wallet); } catch { /* без своих кошельков */ }
  S.mine = addrs.length > 0;
  try {
    const r = await fetch("/api/longs" + (addrs.length ? "?addrs=" + encodeURIComponent(addrs.slice(0, 20).join(",")) : ""), { credentials: "same-origin", headers: { "x-gate-quiet": "1" } });
    const j = await r.json();
    if (!r.ok) throw new Error(j.error || r.status);
    S.data = j;
    render();
  } catch (e) {
    if (!S.data) $("#tbl tbody").innerHTML = `<tr><td colspan="5" class="empty err">Couldn't load tokens: ${esc(e.message)}</td></tr>`;
  }
}

async function toggleFav(key) {
  const keys = S.favs.keys;
  S.favs.keys = keys.includes(key) ? keys.filter((k) => k !== key) : [...keys, key];
  render();
  await saveFavs(S.favs);
  render();
}

/* увеличение стены: мышью — по наведению (клик ведёт в Залив, как вся строка), пальцем — по нажатию на стену */
let pointer = "mouse";
const hoverOff = () => { if (document.querySelector(".lm-wall-zoom.hover")) wallZoomOff(); };
/* подпись увеличенной карточки: тикер и название (название не повторяется, если совпадает с тикером) */
const zoomHead = (cell) => {
  const r = S.data.tokens.find((x) => x.key === cell.dataset.k), head = document.createElement("div"), add = (cls, text) => { const e = document.createElement("span"); e.className = cls; e.textContent = text; head.appendChild(e); };
  head.className = "lm-wall-head";
  add("t", r.symbol);
  if (r.name && r.name.toLowerCase() !== r.symbol.toLowerCase()) add("nm", r.name);
  return head;
};
/* фраза под увеличенной стеной: когда рынок в разы выше фиолетовой медианы */
const zoomFoot = (cell) => {
  const r = S.data.tokens.find((x) => x.key === cell.dataset.k), o = exitOpacity(r.price, r.whales.medianM, r.whales.median);
  if (!o) return null;
  const e = document.createElement("div");
  e.className = "lm-wall-foot"; e.textContent = "Exit liquidity is ready"; e.style.opacity = o;
  return e;
};
const openZoom = (cell, opts) => wallZoom(cell, { ...opts, head: zoomHead(cell), foot: zoomFoot(cell) });
const wallAt = (t) => { const c = t instanceof Element ? t.closest("tr.lg-row .wall-cell") : null; return c?.querySelector(".lm-wl") ? c : null; };
document.addEventListener("pointerdown", (e) => { pointer = e.pointerType; }, true);
document.addEventListener("pointerover", (e) => { const c = e.pointerType === "mouse" && wallAt(e.target); if (c && !c.contains(e.relatedTarget)) openZoom(c, { hover: true }); });
document.addEventListener("pointerout", (e) => { const c = e.pointerType === "mouse" && wallAt(e.target); if (c && !c.contains(e.relatedTarget)) hoverOff(); });
window.addEventListener("scroll", hoverOff, { capture: true, passive: true });

document.addEventListener("click", (e) => {
  const t = e.target;
  if (!(t instanceof Element)) return;
  const tab = t.closest("#tabs button"), chip = t.closest(".chip"), star = t.closest(".star"), head = t.closest("#tbl th[data-s]"), all = t.closest("[data-all]"), row = t.closest("tr.lg-row");
  if (tab) { S.tab = tab.dataset.t; try { localStorage.setItem(TAB_LS, S.tab); } catch { /* без запоминания */ } render(); }
  else if (chip) { S.chip = chip.dataset.c; render(); }
  else if (star) toggleFav(star.dataset.fav);
  else if (head) { const k = head.dataset.s; S.sort = { k, dir: S.sort.k === k ? -S.sort.dir : (k === "sym" || k === "toMedian" ? 1 : -1) }; render(); }
  else if (all) { S.tab = "all"; render(); }
  else if (pointer !== "mouse" && wallAt(t)) openZoom(wallAt(t));
  else if (row && !t.closest("a")) location.href = "/bay/" + encodeURIComponent(row.dataset.k);
});

loadFavs().then((f) => { S.favs = { keys: [...f.keys], where: f.where }; render(); }).catch(() => {});
await load();
setInterval(load, 60_000);
