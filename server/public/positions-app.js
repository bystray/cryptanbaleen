/* Адреса страницы. Боевая index.html живёт на «/?t=ключ»; новая (sea-positions.html) задаёт window.POS_ROUTE и живёт на /bay/ключ/positions. */
const POS = window.POS_ROUTE || {
  key: () => new URLSearchParams(location.search).get("t"),
  url: (key) => "?t=" + key,
  bay: (key) => "/bay.html?t=" + key,
};
const $ = (s) => document.querySelector(s);
const nf = (d = 0) => new Intl.NumberFormat("en-US", { maximumFractionDigits: d, minimumFractionDigits: d });
const usd = (v) => v == null ? "—" : (v < 0 ? "−" : "") + "$" + (Math.abs(v) >= 1000 ? nf(0).format(Math.abs(v)) : nf(2).format(Math.abs(v)));
const price = (v) => v == null ? "—" : "$" + (v >= 0.01 ? nf(4).format(v) : Number(v.toPrecision(3)).toLocaleString("en-US", { maximumSignificantDigits: 3, minimumFractionDigits: 0, maximumFractionDigits: 10 }));
const tokens = (v) => v >= 1e6 ? nf(2).format(v / 1e6) + "M" : v >= 1e3 ? nf(1).format(v / 1e3) + "K" : nf(1).format(v);
const pct = (v) => v == null ? "—" : (v > 0 ? "+" : "") + nf(1).format(v * 100) + "%";
const cls = (v) => v == null ? "mute" : v > 0 ? "up" : v < 0 ? "down" : "mute";
const short = (a) => a.slice(0, 6) + "…" + a.slice(-4);
const when = (iso) => iso ? new Date(iso).toLocaleString("en-US", { day: "2-digit", month: "2-digit", year: "2-digit", hour: "2-digit", minute: "2-digit" }) : "—";
const ago = (iso) => { if (!iso) return "—"; const m = Math.round((Date.now() - new Date(iso)) / 60000); return m < 1 ? "just now" : m < 90 ? m + "min ago" : m < 2880 ? Math.round(m / 60) + "h ago" : Math.round(m / 1440) + "d ago"; };

let state = { labels: null, L: null, key: null, data: null, sort: { k: "remaining", dir: -1 }, shown: 200 };

async function api(path, opt) { const r = await fetch(path, opt); const j = await r.json(); if (!r.ok) throw new Error(j.error || r.status); return j; }

/* Метки кошельков (только просмотр): свои и открытые администратором, видны вошедшим. Страница работает и без них. */
const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]);
const labelOf = (wallet) => (state.labels?.signedIn ? state.L.shownLabel(state.labels, wallet, state.key) : null);
const labelTag = (wallet) => {
  const l = labelOf(wallet);
  if (!l) return "";
  const hint = state.L.categoryName(l.category) + (l.public ? " · shared" : "") + (l.note ? " · " + l.note.split("\n")[0].slice(0, 120) : "");
  return `<span class="tag lbl" title="${esc(hint)}"><i style="background:${state.L.categoryColor(l.category)}"></i><span>${esc(l.name)}</span></span>`;
};
async function loadLabelsState() {
  try { state.L = state.L ?? await import("/labels.js"); state.labels = await state.L.loadLabels(); } catch { state.labels = null; }
}
window.addEventListener("labels:change", async () => { await loadLabelsState(); if (state.data) render(); });

async function init() {
  await loadLabelsState();
  let list = await api("/api/tokens");
  let mw = null;
  try { mw = await import("/my-wallets.js"); list = await mw.orderTokens(list, (await mw.loadMine()).wallets.map((w) => w.wallet)); } catch { /* порядок по умолчанию */ }
  state.list = list;
  $("#tabs").innerHTML = list.map((t) => `<button class="tab" role="tab" data-k="${t.key}" ${t.built ? "" : "disabled title=\"data not built yet\""}>${t.symbol}</button>`).join("");
  $("#tabs").querySelectorAll(".tab").forEach((b, i) => b.prepend(window.tokenTabIcon(list[i])));
  window.tokenTabNets($("#tabs"), list); // подпись сети у одинаковых символов
  import("/labels.js").then((m) => m.markTabs($("#tabs")), () => {});
  if (mw?.lastSummary) mw.tintTabs($("#tabs"), mw.lastSummary.returns); // цвет вкладки по доходности своих кошельков
  $("#tabs").onclick = (e) => { const b = e.target.closest(".tab"); if (b && !b.disabled) load(b.dataset.k); };
  const first = list.find((t) => t.built);
  if (first) load(POS.key() || first.key); else $("#bar").innerHTML = '<span class="err">No data built. Run: npm run build</span>';
}

async function load(key) {
  state.key = key; state.shown = 200;
  try { localStorage.setItem("baleen-last-token", key); } catch { /* без запоминания */ }
  history.replaceState(null, "", POS.url(key));
  document.querySelectorAll(".tab").forEach((b) => b.setAttribute("aria-selected", b.dataset.k === key));
  state.data = await api("/api/token?key=" + key);
  const navbay = $("#navbay"), navpos = $("#navpos"); if (navbay) navbay.href = POS.bay(key); if (navpos) navpos.href = POS.url(key);
  render();
  const w = new URLSearchParams(location.search).get("w");
  if (w) openWallet(w);
}

function derive(r, p) {
  const value = p != null ? r.remaining * p : null;
  const pnl = r.entry && p != null ? p / r.entry - 1 : null;
  return { ...r, value, pnl, share: r.remaining / state.data.supply, upnl: value != null && r.priced > 0 ? r.priced * p - r.cost : null };
}

function render() {
  const d = state.data, p = d.price;
  const rowsAll = d.rows.map((r) => derive(r, p));
  const hold = rowsAll.filter((r) => r.remaining > 0.001);
  const priced = hold.filter((r) => r.pnl != null);
  const inProfit = priced.filter((r) => r.pnl > 0).length;
  const totCost = priced.reduce((s, r) => s + r.cost, 0), totVal = priced.reduce((s, r) => s + r.priced * p, 0);
  const sorted = [...priced].sort((a, b) => a.entry - b.entry);
  const median = sorted.length ? sorted[sorted.length >> 1].entry : null;
  const top10 = hold.slice().sort((a, b) => b.remaining - a.remaining).slice(0, 10).reduce((s, r) => s + r.share, 0);
  const realizedTot = rowsAll.reduce((s, r) => s + r.realized, 0);
  $("#bar").innerHTML = `<span>Block ${nf(0).format(d.cursor)} · recomputed ${ago(d.updatedAt)}</span>`;
  const info = state.list.find((t) => t.key === state.key);
  if (info) {
    const title = document.createElement("h2");
    title.textContent = d.name;
    $("#bar").prepend(window.tokenId(info, title));
    document.title = "Holder positions " + d.symbol + " — " + window.tokenChainName(info.chain);
  }
  $("#cards").innerHTML = [
    ["Price now", price(p), "from the pool's last trade · " + ago(d.priceAt ? new Date(d.priceAt).toISOString() : null)],
    ["Holders", nf(0).format(hold.length), `with history: ${nf(0).format(rowsAll.length)}` + (d.burned > 1 ? `, burned ${nf(1).format(d.burned / d.supply * 100)}% of supply` : "")],
    ["In profit", priced.length ? nf(0).format(inProfit / priced.length * 100) + "%" : "—", `${nf(0).format(inProfit)} of ${nf(0).format(priced.length)} with a known entry price`],
    ["Total position result", totCost ? `<span class="${cls(totVal - totCost)}">${usd(totVal - totCost)}</span>` : "—", totCost ? `invested ${usd(totCost)}, now ${usd(totVal)}` : ""],
    ["Median entry", price(median), median && p ? `vs price now: <span class="${cls(p / median - 1)}">${pct(p / median - 1)}</span>` : ""],
    ["Top 10 hold", nf(1).format(top10 * 100) + "%", "of total supply"],
    ["Realized by sales", `<span class="${cls(realizedTot)}">${usd(realizedTot)}</span>`, "across all wallets with history"],
  ].map(([k, v, s]) => `<div class="card"><div class="k">${k}</div><div class="v">${v}</div><div class="s">${s || "&nbsp;"}</div></div>`).join("");
  // распределение токенов по P&L позиции
  const buckets = [["< −50%", -Infinity, -0.5, "var(--down)"], ["−50…−20%", -0.5, -0.2, "var(--down)"], ["−20…0%", -0.2, 0, "var(--down)"], ["0…+50%", 0, 0.5, "var(--up)"], ["+50…+100%", 0.5, 1, "var(--up)"], ["> +100%", 1, Infinity, "var(--up)"]];
  const sums = buckets.map(([, lo, hi]) => priced.filter((r) => r.pnl >= lo && r.pnl < hi).reduce((s, r) => s + r.remaining, 0));
  const unp = hold.filter((r) => r.pnl == null).reduce((s, r) => s + r.remaining, 0);
  const all = sums.reduce((a, b) => a + b, 0) + unp || 1, max = Math.max(...sums, unp, 1);
  $("#hist").innerHTML = buckets.map(([l, , , c], i) => `<div class="col"><div class="n">${nf(1).format(sums[i] / all * 100)}%</div><div class="b" style="height:${sums[i] / max * 80}px;background:${c}"></div><div class="l">${l}</div></div>`).join("")
    + `<div class="col"><div class="n">${nf(1).format(unp / all * 100)}%</div><div class="b" style="height:${unp / max * 80}px;background:var(--mute)"></div><div class="l">entry price<br>unknown</div></div>`;
  renderTable(rowsAll);
}

const COLS = [
  ["#", null], ["Wallet", "wallet"], ["Holds", "remaining"], ["% of supply", "share"], ["Entry", "entry"], ["Entry date", "entryAt"],
  ["Invested", "cost"], ["Now", "value"], ["Result", "pnl"], ["Realized", "realized"], ["Lots", "lots"],
];

function renderTable(rowsAll) {
  const q = $("#q").value.trim().toLowerCase();
  let rows = rowsAll.filter((r) => (!$("#onlyHold").checked || r.remaining > 0.001) && (!q || r.wallet.toLowerCase().includes(q) || (labelOf(r.wallet)?.name.toLowerCase().includes(q) ?? false)));
  const { k, dir } = state.sort;
  rows.sort((a, b) => { const x = a[k], y = b[k]; if (x == null && y == null) return 0; if (x == null) return 1; if (y == null) return -1; return (x < y ? -1 : x > y ? 1 : 0) * dir; });
  $("#count").textContent = `${nf(0).format(rows.length)} wallets`;
  $("#tbl thead").innerHTML = "<tr>" + COLS.map(([n, key]) => `<th data-k="${key || ""}">${n}${key === k ? (dir > 0 ? " ↑" : " ↓") : ""}</th>`).join("") + "</tr>";
  const vis = rows.slice(0, state.shown);
  $("#tbl tbody").innerHTML = vis.map((r, i) => `<tr data-a="${r.wallet}"><td class="mute">${i + 1}</td><td>${short(r.wallet)}${labelTag(r.wallet)}${r.inherited ? '<span class="tag" title="part of the position was received by transfer, entry inherited">transferred</span>' : ""}${r.unpriced > 0.001 ? '<span class="tag w" title="part of the tokens have no known entry price">no price</span>' : ""}</td>`
    + `<td>${tokens(r.remaining)}</td><td>${nf(2).format(r.share * 100)}%</td><td>${price(r.entry)}</td><td>${when(r.entryAt)}</td><td>${r.remaining > 0.001 ? usd(r.cost) : "—"}</td><td>${r.value != null && r.remaining > 0.001 ? usd(r.value) : "—"}</td>`
    + `<td class="${cls(r.pnl)}">${r.remaining > 0.001 ? pct(r.pnl) : "—"}</td><td class="${cls(r.realized)}">${Math.abs(r.realized) < 0.005 ? "—" : usd(r.realized)}</td><td>${r.lots}</td></tr>`).join("")
    + (rows.length > vis.length ? `<tr><td colspan="${COLS.length}" class="empty"><button class="ghost" id="more">Show more (${nf(0).format(rows.length - vis.length)})</button></td></tr>` : "");
  if ($("#more")) $("#more").onclick = (e) => { e.stopPropagation(); state.shown += 500; renderTable(rowsAll); };
}

$("#tbl").addEventListener("click", (e) => {
  const th = e.target.closest("th");
  if (th && th.dataset.k) { state.sort = { k: th.dataset.k, dir: state.sort.k === th.dataset.k ? -state.sort.dir : -1 }; return renderTable(state.data.rows.map((r) => derive(r, state.data.price))); }
  const tr = e.target.closest("tr[data-a]"); if (tr) openWallet(tr.dataset.a);
});
$("#q").addEventListener("input", () => renderTable(state.data.rows.map((r) => derive(r, state.data.price))));
$("#onlyHold").addEventListener("change", () => renderTable(state.data.rows.map((r) => derive(r, state.data.price))));

/* Сервер дочитывает сделки сам по таймеру, открытая страница забирает новый расчёт */
let polling = false;
async function pollData() {
  const key = state.key, shown = state.data;
  if (polling || document.hidden || !shown) return;
  polling = true;
  try {
    const data = await api("/api/token?key=" + key);
    if (state.key === key && state.data === shown && data.updatedAt !== shown.updatedAt) { state.data = data; render(); }
  } catch (e) { /* нет связи: остаются прежние данные, их возраст виден в строке «пересчитано» */ }
  finally { polling = false; }
}
setInterval(pollData, 60_000);
document.addEventListener("visibilitychange", pollData);

/* Проход назад — служебная сверка: снаружи он закрыт, поэтому кнопка есть только при локальном запуске */
const canWalkBack = (wallet) => wallet.startsWith("0x") && ["localhost", "127.0.0.1"].includes(location.hostname);

async function openWallet(addr) {
  const s = $("#side"); s.classList.add("open");
  s.innerHTML = `<button class="ghost" id="close">Close</button><p class="mute">Loading…</p>`;
  $("#close").onclick = () => s.classList.remove("open");
  let w;
  try { w = await api(`/api/wallet?key=${state.key}&addr=${addr}`); }
  catch (e) { s.innerHTML = `<button class="ghost" id="close">Close</button><h3>${addr}</h3><p class="err">${e.message}</p>`; $("#close").onclick = () => s.classList.remove("open"); return; }
  const p = state.data.price, d = derive({ ...w, priced: w.remaining - w.unpriced }, p);
  const lots = w.lots.map((l) => `<tr><td>${when(l.at)}</td><td>${tokens(l.amt)}</td><td>${price(l.px)}${l.inherited ? ' <span class="tag">inherited</span>' : ""}</td><td class="${cls(l.px && p ? p / l.px - 1 : null)}">${l.px && p ? pct(p / l.px - 1) : "—"}</td></tr>`).join("");
  s.innerHTML = `<button class="ghost" id="close">Close</button>
    <h3>${w.wallet}</h3>
    <div class="note"><a href="${window.tokenExplorer(state.list.find((t) => t.key === state.key)?.chain ?? (w.wallet.startsWith("0x") ? "robinhood" : "solana"), w.wallet)}" target="_blank" rel="noreferrer">open in explorer</a></div>
    <div id="wlab" style="margin-top:8px"></div>
    <div class="kv"><div>Holds</div><div>${nf(0).format(w.remaining)} (${nf(2).format(d.share * 100)}%)</div><div>Average entry</div><div>${price(w.entry)}</div><div>Entry date</div><div>${when(w.entryAt)}</div>
    <div>Invested in remainder</div><div>${usd(w.cost)}</div><div>Value now</div><div>${d.value != null ? usd(d.value) : "—"}</div><div>Position result</div><div class="${cls(d.pnl)}">${pct(d.pnl)}</div>
    <div>Realized by sales</div><div class="${cls(w.realized)}">${usd(w.realized)}</div></div>
    <table><thead><tr><th>Bought</th><th>Tokens</th><th>Price</th><th>Now</th></tr></thead><tbody>${lots || '<tr><td colspan="4" class="mute">No open lots</td></tr>'}</tbody></table>
    <p ${canWalkBack(w.wallet) ? "" : "hidden"}><button class="act" id="wb">Recompute by walking back</button></p><div id="wbres" ${canWalkBack(w.wallet) ? "" : "hidden"} class="note">Check: the same wallet is recomputed from the current balance backwards, without the stream. Takes a few seconds.</div>`;
  $("#close").onclick = () => s.classList.remove("open");
  import("/label-box.js").then((m) => { const host = $("#wlab"); if (host && s.classList.contains("open")) host.append(m.labelBox(w.wallet, state.key, state.data.symbol, { readOnly: true })); }, () => {});
  $("#wb").onclick = async () => {
    $("#wb").disabled = true; $("#wbres").textContent = "computing…";
    try {
      const r = await api(`/api/walkback?key=${state.key}&addr=${addr}`);
      const same = (a, b, t) => Math.abs(a - b) <= t * Math.max(Math.abs(a), Math.abs(b), 1e-12);
      const row = (n, a, b, f, ok) => `<tr><td>${n}</td><td>${f(a)}</td><td>${f(b)}</td><td class="${ok ? "up" : "down"}">${ok ? "match" : "differs"}</td></tr>`;
      $("#wbres").innerHTML = `<table><thead><tr><th></th><th>Stream</th><th>Walk back</th><th></th></tr></thead><tbody>`
        + row("Holds", w.remaining, r.remaining, (x) => nf(0).format(x), same(w.remaining, r.remaining, 1e-3))
        + row("Entry", w.entry, r.entry, price, w.entry == null && r.entry == null || (w.entry && r.entry && same(w.entry, r.entry, 0.01)))
        + row("Entry date", w.entryAt, r.entryAt, when, w.entryAt && r.entryAt && Math.abs(new Date(w.entryAt) - new Date(r.entryAt)) < 300000)
        + `</tbody></table><div class="note">Walk back: ${r.sec} s, ${r.calls} requests${r.parents ? ", parents " + r.parents : ""}. The walk back computes sale results only over the position window, so it is not compared.</div>`;
    } catch (e) { $("#wbres").innerHTML = `<span class="err">${e.message}</span>`; }
    $("#wb").disabled = false;
  };
}
document.addEventListener("keydown", (e) => { if (e.key === "Escape") $("#side").classList.remove("open"); });
init().catch((e) => { $("#bar").innerHTML = `<span class="err">${e.message}</span>`; });
