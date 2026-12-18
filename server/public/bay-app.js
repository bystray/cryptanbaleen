import { bayFigure, bayIcon, bayW, bayMechW, setBayHintHead, setBayHintExtra, showBayHint, hideBayHint, setBayHintAvoid } from "/bay-fig.js";
import { mechKind } from "/figures/registry.js";
import { openWalletModal } from "/wallet-modal.js";
import { loadMine, orderTokens, lastSummary, getViewAs } from "/my-wallets.js";
import { isTrade, placeTrades, tradeCell, tradeHead, sides, positionSummary, positionBlock, withOpen } from "/bay-trades.js";
import { mountPicker } from "/token-picker.js";
import { wallFace, wallExpand, wallZoomOff } from "/wall-view.js";
import { loadLabels, shownLabel, categoryName, categoryColor, labeledWallets, categoryCounts, categorySummary } from "/labels.js";

/* Адреса страницы. Боевая bay.html живёт на «?t=ключ»; новая страница (sea-bay.html) задаёт window.BAY_ROUTE и живёт на /bay/ключ. */
const ROUTE = window.BAY_ROUTE || {
  key: () => new URLSearchParams(location.search).get("t"),
  url: (key, mine) => "?t=" + key + (mine ? "&mine=1" : ""),
  positions: (key) => "/?t=" + key,
};
const $ = (s) => document.querySelector(s);
const el = (tag, cls, text) => { const e = document.createElement(tag); if (cls) e.className = cls; if (text != null) e.textContent = text; return e; };
const num = (v) => (v == null || Number.isNaN(Number(v)) ? null : Number(v));
const nf = (d) => new Intl.NumberFormat("en-US", { maximumFractionDigits: d, minimumFractionDigits: d });
const short = (a) => a.slice(0, 6) + "…" + a.slice(-4);
const fmtTok = (v) => new Intl.NumberFormat("en-US", { notation: "compact", maximumFractionDigits: 1 }).format(v);
/* Деньги крупно, как на сайте: $222,41 тыс; меньше тысячи целым числом */
const fmtCap = (v) => {
  const a = Math.abs(v), sign = v < 0 ? "−" : "";
  for (const [base, word] of [[1e9, "B"], [1e6, "M"], [1e3, "K"]]) if (a >= base) return sign + "$" + nf(2).format(a / base) + " " + word; // неразрывный пробел: число не отрывается от «тыс»
  return sign + "$" + Math.round(a);
};
/* Цена входа покрывает меньше половины остатка: об этом говорит подсказка фигуры. */
const entryNote = (r) => (r.remaining > 0 && r.priced / r.remaining < 0.5 ? " · entry price known only for" + nf(0).format((r.priced / r.remaining) * 100) + " % of balance" : "");
const pct2 = (v) => nf(2).format(v) + " %";
const fmtMoney = (v) => (v < 0 ? "−" : "+") + "$" + (Math.abs(v) >= 1000 ? nf(0).format(Math.abs(v)) : nf(2).format(Math.abs(v)));
const cap = (v) => v >= 1e6 ? "$" + nf(2).format(v / 1e6) + "M" : v >= 1e3 ? "$" + nf(1).format(v / 1e3) + "k" : "$" + nf(0).format(v);
const price = (v) => "$" + Number(v.toPrecision(3)).toLocaleString("en-US", { maximumSignificantDigits: 3, minimumFractionDigits: 0, maximumFractionDigits: 10 });

/* Залив на прошлый момент (?at=мс, открывается из истории стены китов): те же фигуры, периоды отсчитываются от этого момента,
   сверху жёлтая полоса с датой; без at — обычный Залив «сейчас». */
const AT = Number(new URLSearchParams(location.search).get("at")) || null;
const clock = () => AT ?? Date.now();
const withAt = (url) => (AT ? url + (url.includes("?") ? "&" : "?") + "at=" + AT : url);
const ST = { traders: {}, labels: null, lblOpen: false, lblCat: null, lblAll: false, circles: localStorage.getItem("bay-circles") !== "0", passOpen: localStorage.getItem("bay-pass") === "1", key: ROUTE.key(), data: null, unit: "cap", hours: 72, open: new Set(), pin: null, unfold: new Set(), flt: { buy: true, sell: true, move: true, same: true }, chgOpen: false, wallOpen: false, chartOpen: false, chartBar: null, helpOpen: false,
  /* свои кошельки: адрес → подпись; me — их позиции в токене (/api/mine); onlyMine — на схеме только они */
  mine: new Map(), me: null, onlyMine: new URLSearchParams(location.search).get("mine") === "1" };

/* Шесть периодов, как на сайте; выбор запоминается для каждого токена, у нового берётся последний выбранный */
const PERIODS = [[0.25, "15 min"], [1, "1 h"], [3, "3 h"], [24, "24 h"], [72, "3 d"], [336, "14 d"]];
const HOURS_KEY = "pr-bay-hours";
const savedHours = () => { try { return JSON.parse(localStorage.getItem(HOURS_KEY) || "null") || {}; } catch (e) { return {}; } };
const loadHours = (key) => { const m = savedHours(), h = Number(m[key] ?? m.last); return PERIODS.some((p) => p[0] === h) ? h : 72; };
const saveHours = (key, h) => { try { localStorage.setItem(HOURS_KEY, JSON.stringify({ ...savedHours(), [key]: h, last: h })); } catch (e) { /* без запоминания */ } };
const BAY_W = 440;
/* нижняя граница рыбки, % of supply: приходит с сервера (src/changes.mjs FISH_MIN) */
let FMIN = 0.05;
const FM = () => FMIN.toLocaleString("en-US");
let bayN = 0;

/* ── Ценовой график ── */
let chartCandles = null, chartKey = null;
const figureActsMap = new Map();   // wallet → acts [[ms, side], ...]
const walletBaseHidden = new Map(); // wallet → baseHidden (от фильтров движения)

/* Длина свечи в минутах для каждого периода: интервалы, привычные по торговым терминалам */
const CHART_STEP_MIN = { 0.25: 1, 1: 1, 3: 5, 24: 15, 72: 60, 336: 240 };

function groupOhlc(raw, ms) {
  const m = new Map();
  for (const [h, o, hi, lo, c] of raw) {
    const g = Math.floor(h / ms) * ms;
    if (!m.has(g)) m.set(g, { h: g, o, hi, lo, c });
    else { const e = m.get(g); if (hi > e.hi) e.hi = hi; if (lo < e.lo) e.lo = lo; e.c = c; }
  }
  return [...m.values()].sort((a, b) => a.h - b.h);
}

/* Правый край и начало периода те же, что у фигур: от текущего времени. Крайние свечи берутся целиком, как в терминале.
   Интервал без сделок рисуется чертой на цене прошлого закрытия, чтобы ось времени оставалась равномерной.
   Свеча открывается ценой закрытия предыдущей: иначе при редких сделках падение между свечами выглядело бы зелёным.
   Пока минутных свечей нет (токен не обновлялся после их появления), используются часовые. */
function chartVisible(data, hours, asOf) {
  const wanted = CHART_STEP_MIN[hours], coarse = wanted < 60 && !data.minutes.length;
  const stepMs = (coarse ? 60 : wanted) * 60_000, from = asOf - hours * 3_600_000;
  const grouped = groupOhlc(wanted < 60 && !coarse ? data.minutes : data.candles, stepMs);
  const byTime = new Map(grouped.map((c) => [c.h, c]));
  const first = Math.floor(from / stepMs) * stepMs, candles = [];
  let prev = null;
  for (const c of grouped) if (c.h < first) prev = c.c;
  for (let h = first; h < asOf; h += stepMs) {
    const own = byTime.get(h);
    const c = own ? (prev == null ? own : { ...own, o: prev, hi: Math.max(own.hi, prev), lo: Math.min(own.lo, prev) }) : prev == null ? null : { h, o: prev, hi: prev, lo: prev, c: prev, empty: true };
    if (c) { candles.push(c); prev = c.c; }
  }
  return { candles, stepMs };
}

function reapplyChartFilter() {
  $("#main").classList.toggle("lm-bar-on", !!ST.chartBar);
  document.querySelectorAll("[data-fw]").forEach((node) => {
    const w = node.dataset.fw;
    node.classList.toggle("lm-bay-still", !!walletBaseHidden.get(w) || !activeInBar(w));
  });
}
/* ── Кто торговал в выбранную свечу или несколько свечей подряд. Берутся все кошельки токена: цену часто двигают те, кого на Заливе нет ── */
const candleCache = new Map();
/* свечи графика; в прошлом срезе обрезаны на выбранном моменте */
async function candlesOf(key) {
  const x = await api("/api/candles?key=" + key);
  if (!AT) return x;
  const upTo = (list) => (list ?? []).filter((c) => c[0] <= AT);
  return { ...x, candles: upTo(x.candles), minutes: upTo(x.minutes), groups: (x.groups ?? []).map((g) => ({ ...g, at: g.at.filter((t) => t <= AT) })) };
}
const CANDLE_ROWS = 100;
const candleQuery = (bar) => "?key=" + ST.key + "&from=" + bar.from + "&to=" + bar.to;
function cached(path) {
  if (!candleCache.has(path)) candleCache.set(path, api(path, { headers: { "x-gate-quiet": "1" } }).catch((e) => { candleCache.delete(path); throw e; }));
  return candleCache.get(path);
}
const usdText = (v) => (v > 0 ? (v < 10 ? "$" + nf(2).format(v) : fmtCap(v)) : "price unknown");
/* Строка сделок за интервал читается как колонка сделок на лесенке: Tokens · Price · Paid/Rcv, «+» куплено, «−» продано.
   kind: buy, sell или service (служебный адрес, цвет не торговый); first и last — крайние ячейки: кошелёк и переход к фигуре */
function dealRow(kind, tokens, usd, first = null, last = null, sign = kind === "sell" ? "−" : "+", count = null) {
  const row = el("div", "lm-deal " + kind);
  const price = tokens && usd > 0 ? hoverCtx.fmtPxShort(usd / tokens) : "—";
  const cells = [first, count > 0 ? String(count) : "—", tokens ? sign + fmtTok(tokens) : "—", price, usd > 0 ? usdText(usd) : "—", last];
  for (const x of cells) { const cell = el("span"); if (x != null) cell.append(x); row.appendChild(cell); }
  return row;
}
function totalsBlock(totals) {
  const box = el("div", "lm-candle-sum"), head = el("div", "lm-deal head");
  for (const text of ["Wallet", "Trades", "Tokens", "Price", "Paid/Rcv", ""]) head.appendChild(el("span", null, text));
  box.appendChild(head);
  for (const [kind, word] of [["buy", "Bought"], ["sell", "Sold"]]) {
    const t = totals[kind];
    box.appendChild(dealRow(kind, t.wallets ? t.tokens : 0, t.usd, word + " · " + t.wallets, null, undefined, t.n));
  }
  return box;
}
/* Мои кошельки в выделении: одна строка в тех же колонках, что итоги. Токены и сумма — чистые (куплено минус продано),
   цена — средняя покупки, а если покупок не было, продажи. Служебные адреса не считаются. */
function mineTotals(wallets) {
  const m = { wallets: [], buy: 0, buyUsd: 0, buyN: 0, sell: 0, sellUsd: 0, sellN: 0 };
  for (const w of wallets) {
    if (w.service || !isMine(w.wallet)) continue;
    m.wallets.push(w);
    for (const k of ["buy", "sell"]) { m[k] += w[k]; m[k + "Usd"] += w[k + "Usd"]; m[k + "N"] += w[k + "N"] ?? 0; }
  }
  return m;
}
function mineBlock(m, onlyMine, toggle) {
  const box = el("div", "lm-candle-mine"), net = m.buy - m.sell, cash = m.sellUsd - m.buyUsd;
  const avg = m.buy ? m.buyUsd / m.buy : m.sell ? m.sellUsd / m.sell : 0;
  const row = el("div", "lm-deal mine");
  const cells = [m.wallets.length === 1 ? "Mine · 1 wallet" : "Mine · " + m.wallets.length + " wallets", String(m.buyN + m.sellN),
    net ? (net > 0 ? "+" : "−") + fmtTok(Math.abs(net)) : "0", avg > 0 ? hoverCtx.fmtPxShort(avg) : "—",
    Math.abs(cash) >= 0.5 ? (cash > 0 ? "+" : "−") + usdText(Math.abs(cash)) : "—", null];
  for (const x of cells) { const cell = el("span"); if (x != null) cell.append(x); row.appendChild(cell); }
  const note = el("div", "lm-candle-minenote");
  note.append(el("span", null, m.buyN + (m.buyN === 1 ? " buy" : " buys") + " · " + m.sellN + (m.sellN === 1 ? " sell" : " sells") + " · "));
  const b = el("button", "lm-candle-mineonly", onlyMine ? "show all wallets" : "show only mine");
  b.type = "button"; b.onclick = toggle;
  note.appendChild(b);
  box.append(row, note);
  return box;
}
const GROUPS_SHOWN = 3;
const exitText = (ms) => (ms < 90_000 ? Math.max(1, Math.round(ms / 1000)) + " s" : hoverAge(ms));
const shareText = (usd, volume) => { const p = volume > 0 ? usd / volume * 100 : 0; return (p < 1 ? "under 1" : Math.round(p)) + " % of the volume in the selection"; };
/* сводка по всем группам выбранного интервала и подробности о крупнейших */
function groupList(groups, volume) {
  const box = el("div"), ul = el("ul", "lm-candle-groups");
  box.appendChild(el("div", "lm-candle-note", "◆ Groups of similar trades: " + groups.length + ", together " + shareText(groups.reduce((a, g) => a + g.insideUsd, 0), volume) +
    (groups.length > GROUPS_SHOWN ? ". Largest:" : "")));
  groups.slice(0, GROUPS_SHOWN).forEach((g, i) => {
    const li = el("li", g.side === "sell" ? "s" : null);
    const each = usdText(g.minUsd) === usdText(g.maxUsd) ? usdText(g.minUsd) : usdText(g.minUsd) + "–" + usdText(g.maxUsd);
    li.appendChild(el("span", null, "Group " + (i + 1) + ": wallets " + g.wallets + (g.side === "buy" ? " bought at " : " sold at ") + each +
      " within " + Math.max(1, g.seconds) + " s, total " + usdText(g.usd)));
    if (g.side === "buy") li.appendChild(el("small", null, g.exited ? "gave away what they bought: " + g.exited + " of " + g.wallets + ", half of them within " + exitText(g.exitMedianMs) : "all still hold what they bought"));
    ul.appendChild(li);
  });
  box.appendChild(ul);
  return box;
}
/* короткий адрес, по клику копируется полный; если браузер не даёт буфер, адрес раскрывается для выделения вручную */
function copyAddress(wallet) {
  const b = el("button", "a", short(wallet));
  b.type = "button"; b.title = wallet + " — click to copy"; b.setAttribute("aria-label", "Copy address " + wallet);
  let timer = 0;
  const manual = () => { b.classList.add("full"); b.textContent = wallet; getSelection().selectAllChildren(b); };
  b.onclick = () => {
    if (!navigator.clipboard) return manual();
    navigator.clipboard.writeText(wallet).then(() => {
      b.textContent = "Copied ✓";
      clearTimeout(timer); timer = setTimeout(() => { b.textContent = short(wallet); }, 1500);
    }, manual);
  };
  return b;
}
/* служебные адреса — не участники торгов: показаны отдельно от покупателей и продавцов */
const SERVICE = { burn: "burn", hook: "venue contract" };
function serviceText(totals) {
  const sum = (a) => fmtTok(a.tokens) + " · " + usdText(a.usd), parts = [];
  if (totals.burn.tokens) parts.push("burned out of bought: " + sum(totals.burn));
  if (totals.hook.buy.tokens) parts.push("venue contract received " + sum(totals.hook.buy));
  if (totals.hook.sell.tokens) parts.push("venue contract sold " + sum(totals.hook.sell));
  return parts.length ? "Service, not counted as buyers or sellers: " + parts.join("; ") : "";
}
function figureLink(hit, wallet) {
  if (!hit) { const off = el("span", "off"); off.title = "not in the Bay"; off.append(el("span", "wide", "not in Bay"), el("span", "slim", "—")); return off; }
  const b = el("button", "show");
  b.type = "button"; b.title = "Show the figure in the Bay"; b.setAttribute("aria-label", b.title);
  /* без stopPropagation то же нажатие считалось бы кликом мимо и сразу снимало подсветку */
  b.onclick = (e) => { e.stopPropagation(); revealFigure(hit); };
  b.appendChild(bayIcon(hit.kind, isMine(wallet)));
  return b;
}
function walletList(wallets) {
  const ul = el("ul", "lm-candle-list");
  /* только записи с фигурой: у создателя запуска и служебных адресов в реестре есть и строки без неё */
  const onBay = new Map(findReg.filter((r) => r.kind).map((r) => [r.a, r]));
  /* участники групп показываются всегда, даже если не входят в крупнейшие */
  /* мои кошельки идут первыми, остальные в прежнем порядке (по обороту); мои показаны все, как бы мало они ни торговали */
  const mine = wallets.filter((w) => !w.service && isMine(w.wallet)), rest = wallets.filter((w) => w.service || !isMine(w.wallet));
  const shown = [...mine, ...rest.filter((w, i) => i < CANDLE_ROWS || (w.group && w.group <= GROUPS_SHOWN))];
  for (const w of shown) {
    const li = el("li"), who = el("span", "who");
    const mark = !w.service && isMine(w.wallet);
    if (mark) li.classList.add("mine");
    who.appendChild(copyAddress(w.wallet));
    if (mark) who.appendChild(el("span", "mine-tag", "mine"));
    if (w.service) who.appendChild(el("span", "svc", SERVICE[w.service]));
    /* сначала покупка, как в итогах; у служебного адреса «+» — получено, «−» — отдано */
    const sides = ["buy", "sell"].filter((k) => w[k]);
    sides.forEach((k, i) => li.appendChild(dealRow(w.service ? "service" : k, w[k], w[k + "Usd"], i ? null : who,
      i || w.service ? null : figureLink(onBay.get(w.wallet), w.wallet), k === "sell" ? "−" : "+", w[k + "N"])));
    if (w.group && w.group <= GROUPS_SHOWN) li.appendChild(el("span", "grp-tag", "◆ group " + w.group));
    ul.appendChild(li);
  }
  if (wallets.length > shown.length) ul.appendChild(el("li", "rest", "Shown " + shown.length + " of " + wallets.length + ": largest and group members"));
  return ul;
}
async function fillCandle(box, bar) {
  const stale = () => !box.isConnected || ST.chartBar !== bar;
  const fail = (text) => { box.textContent = ""; box.appendChild(el("div", "lm-candle-note", text)); };
  box.textContent = "";
  box.appendChild(el("div", "lm-candle-note", "Loading trades…"));
  let sum;
  try { sum = await cached("/api/candle" + candleQuery(bar)); } catch (e) { if (!stale()) fail("Could not load trades"); return; }
  if (stale()) return;
  box.textContent = "";
  const { totals, partial } = sum, service = serviceText(totals);
  if (!totals.buy.wallets && !totals.sell.wallets && !service) { box.appendChild(el("div", "lm-candle-note", "No wallet trades in this interval")); return; }
  /* список кошельков — сразу под итогами: колонки у них общие */
  const slot = el("div"), mineSlot = el("div");
  box.append(totalsBlock(totals), mineSlot, slot);
  if (service) box.appendChild(el("div", "lm-candle-note", service));
  if (sum.groups?.length) box.appendChild(groupList(sum.groups, totals.buy.usd + totals.sell.usd));
  box.appendChild(el("div", "lm-candle-note", activeText() + (partial ? " · for " + partial + " wallets the history is truncated, totals may be incomplete" : "")));
  /* список кошельков и строка «Мои» над ним; «show only mine» оставляет в списке только мои */
  let onlyMine = false;
  const render = (wallets) => {
    const m = mineTotals(wallets);
    mineSlot.textContent = ""; slot.textContent = "";
    if (m.wallets.length) mineSlot.appendChild(mineBlock(m, onlyMine, () => { onlyMine = !onlyMine; render(wallets); }));
    else onlyMine = false;
    slot.appendChild(walletList(onlyMine ? m.wallets : wallets));
  };
  try {
    const { wallets } = await cached("/api/candle-wallets" + candleQuery(bar));
    if (!stale()) render(wallets);
  } catch (e) {
    if (stale()) return;
    /* без входа: запрос повторяется уже не тихо, и окно входа открывается с причиной отказа */
    const b = el("button", "lm-candle-login", "Who exactly traded — after token sign-in →");
    b.type = "button"; b.onclick = () => api("/api/candle-wallets" + candleQuery(bar)).then((x) => { if (!stale()) render(x.wallets); }, () => {});
    slot.appendChild(b);
  }
}

/* Считаются все кошельки Залива, включая свёрнутые в «ещё N»: иначе «не торговали» могло бы оказаться неправдой */
function activeText() {
  const active = [...new Set(findReg.map((r) => r.a))].filter(activeInBar);
  if (!active.length) return "None of them in the Bay";
  const drawn = new Set([...document.querySelectorAll("[data-fw]")].map((n) => n.dataset.fw));
  const folded = active.filter((w) => !drawn.has(w)).length, off = active.filter((w) => walletBaseHidden.get(w)).length;
  return "In the Bay: " + active.length + (folded ? ", of which collapsed " + folded : "") + (off ? ", hidden by filters " + off : "");
}
function activeInBar(wallet) {
  if (!ST.chartBar) return true;
  const { from, to } = ST.chartBar;
  return (figureActsMap.get(wallet) ?? []).some(([t]) => t >= from && t < to);
}

/* Форматирование цены для оси Y */
function fmtP(p) {
  if (!p) return "0";
  if (Math.abs(p) < 0.0001) return p.toExponential(2);
  if (Math.abs(p) < 1) return String(+p.toPrecision(3));
  return new Intl.NumberFormat("en-US", { maximumFractionDigits: Math.abs(p) < 1000 ? 2 : 0 }).format(p);
}
function fmtCT(ms, stepMs) {
  const d = new Date(ms), pad = (n) => String(n).padStart(2, "0");
  const hm = pad(d.getHours()) + ":" + pad(d.getMinutes());
  const dm = pad(d.getDate()) + "." + pad(d.getMonth() + 1);
  return stepMs >= 86_400_000 ? dm : dm + " " + hm;
}

async function api(path, options) { const r = await fetch(path, options); const j = await r.json(); if (!r.ok) throw new Error(j.error || r.status); return j; }

/* Линии на графике: медианы китов и средних в каждой свече, свой средний вход и свои сделки. Выбор помнится на устройстве. */
const CHART_LINES = [["med", "Whales", "#c99700"], ["mid", "Mid", "#8b5cf6"], ["me", "My entry", "#2f6bff"], ["deals", "My trades", "#1d9e75"], ["gap", "Gap", "#6a7280"]];
/* столбики разницы: полная высота — одна и та же сумма капитализации на любом токене и периоде, выше неё столбик обрезан со стрелкой */
const GAP_FULL_USD = 120_000;
const loadChartLines = () => { const all = { med: true, mid: true, me: true, deals: true, gap: true }; try { return { ...all, ...JSON.parse(localStorage.getItem("bay-chart-lines")) }; } catch { return all; } };
const chartLines = loadChartLines();
const mediansCache = new Map(); // токен → { stamp, points }
function mediansOf(key, stamp) {
  const hit = mediansCache.get(key);
  if (hit?.stamp === stamp) return hit;
  const next = { stamp, points: hit?.points ?? null }; // пока едет новый ответ, рисуются прежние линии
  next.ready = api("/api/medians?key=" + key, { headers: { "x-gate-quiet": "1" } }).then((x) => { next.points = x.points; }, () => { mediansCache.delete(key); });
  mediansCache.set(key, next);
  return next;
}

function renderChart(panel, raw, hours) {
  const { candles, stepMs } = chartVisible(raw, hours, ST.data.asOf);
  const byStart = new Map(candles.map((c, i) => [c.h, i])), groupSides = [];
  for (const g of raw.groups ?? []) for (const at of g.at) {
    const i = byStart.get(Math.floor(at / stepMs) * stepMs);
    if (i != null) (groupSides[i] ??= new Set()).add(g.side);
  }
  const key = ST.key, asOf = ST.data.asOf;
  const bar = el("div", "lm-chart-bar"), toggles = el("div", "lm-chart-toggles"), info = el("span", "lm-chart-info");
  const readout = el("div", "lm-chart-ohlc");
  const canvas = el("canvas", "lm-chart-canvas");
  const barInfo = el("div", "lm-chart-bar-info");
  const deals = el("div", "lm-candle");
  bar.append(toggles, info);
  const gap = el("div", "lm-chart-gap");
  gap.hidden = true;
  panel.append(bar, readout, canvas, barInfo, deals, gap);

  /* свои кошельки с позицией: линия входа и кружки сделок есть только тогда */
  const mineFound = !!ST.me?.wallets.some((w) => w.found);
  const entry = mineFound && ST.me.total.remaining > 0.001 && ST.me.total.entry > 0 ? ST.me.total.entry : null;
  const my = ST.myTrades?.key === key ? ST.myTrades : null;
  if (mineFound && !my && chartLines.deals) loadMyTrades(key);
  const marks = [];
  for (const x of my?.list ?? []) {
    const i = byStart.get(Math.floor(x.t / stepMs) * stepMs);
    if (i == null || x.t > asOf) continue;
    const m = (marks[i] ??= { buy: [], sell: [] }); m[x.kind].push(x);
  }
  let hits = []; // кружки сделок на холсте: по ним наведение показывает карточку
  const tip = el("div", "lm-chart-tip");
  tip.hidden = true;
  panel.append(tip);

  let points = null, hover = null, drag = null; // drag — интервал во время протяжки
  /* медиана в свече — значение на её конец; в последней свече — то же число, что на странице (с учётом ваших меток) */
  const lineAt = (name, i) => {
    const end = candles[i].h + stepMs;
    if (end >= asOf) return ST.medNow?.[name] || null;
    if (!points) return null;
    let lo = 0, hi = points.length;
    while (lo < hi) { const m = (lo + hi) >> 1; if (points[m][0] * 1000 < end) lo = m + 1; else hi = m; }
    return lo ? points[lo - 1][name === "med" ? 1 : 2] || null : null;
  };

  const PAD = { t: 8, r: 64, b: 22, l: 6 };
  const cap = () => ST.unit === "cap" && ST.data.supply > 0;
  const compact = new Intl.NumberFormat("en-US", { notation: "compact", maximumSignificantDigits: 4 });
  const fmtAxis = (p) => (cap() ? "$" + compact.format(p * ST.data.supply) : fmtP(p));
  /* круглые деления: на обычной шкале с ровным шагом, на логарифмической — равные доли, округлённые до двух цифр */
  const ticks = (lo, hi, log) => {
    const k = cap() ? ST.data.supply : 1, a = lo * k, z = hi * k, out = [];
    if (log) {
      for (let i = 0; i <= 4; i++) { const v = a * Math.pow(z / a, (i + 0.5) / 5); out.push(+v.toPrecision(2) / k); }
      return [...new Set(out)];
    }
    const rough = (z - a) / 4, mag = Math.pow(10, Math.floor(Math.log10(rough))), n = rough / mag;
    const step = (n <= 1 ? 1 : n <= 2 ? 2 : n <= 2.5 ? 2.5 : n <= 5 ? 5 : 10) * mag;
    for (let v = Math.ceil(a / step) * step; v <= z; v += step) out.push(v / k);
    return out;
  };
  let geo = null;

  const redraw = () => {
    const W = canvas.clientWidth, H = canvas.clientHeight;
    if (!W || !H) return;
    canvas.width = Math.round(W * devicePixelRatio);
    canvas.height = Math.round(H * devicePixelRatio);
    const ctx = canvas.getContext("2d");
    ctx.scale(devicePixelRatio, devicePixelRatio);
    const cs = getComputedStyle(document.documentElement);
    const g = (v) => cs.getPropertyValue(v).trim();
    const C = { bg: g("--bg-surface") || "#fff", grid: g("--border") || "#e3e6eb",
      text: g("--text-muted") || "#6a7280", buy: g("--buy") || "#1D9E75",
      sell: g("--sell") || "#E24B4A", accent: g("--accent") || "#2f6bff" };
    const cw = W - PAD.l - PAD.r, ch = H - PAD.t - PAD.b;

    ctx.fillStyle = C.bg; ctx.fillRect(0, 0, W, H);

    if (!candles.length) {
      geo = null; readout.textContent = "";
      ctx.fillStyle = C.text; ctx.font = "13px system-ui,sans-serif";
      ctx.textAlign = "center"; ctx.textBaseline = "middle";
      ctx.fillText("No price data", W / 2, H / 2); return;
    }

    const n = candles.length, bw = cw / n, bw2 = Math.max(1, bw * 0.68);
    const xOf = (i) => PAD.l + (i + 0.5) * bw;
    const series = CHART_LINES.filter(([name]) => (name === "med" || name === "mid") && chartLines[name])
      .map(([name, , color]) => ({ name, color, values: candles.map((_, i) => lineAt(name, i)) }));
    const mine = chartLines.me ? entry : null;
    /* включённые линии входят в шкалу; если из-за них разброс велик, шкала логарифмическая */
    const values = candles.flatMap((c) => [c.lo, c.hi]).concat(series.flatMap((l) => l.values), mine).filter((v) => v > 0);
    const plo = Math.min(...values), phi = Math.max(...values), log = phi / plo > 1.6;
    const f = log ? Math.log : (v) => v, pr = (f(phi) - f(plo)) || Math.abs(f(plo)) * 0.1 || 1;
    const flo = f(plo) - pr * 0.07, fhi = f(phi) + pr * 0.08;
    const yOf = (p) => PAD.t + ch * (1 - (f(p) - flo) / (fhi - flo));
    const pOf = (y) => { const v = flo + (1 - (y - PAD.t) / ch) * (fhi - flo); return log ? Math.exp(v) : v; };
    geo = { bw, ch, pOf };

    // горизонтальные линии сетки и метки цены справа
    ctx.font = "11px system-ui,sans-serif"; ctx.textAlign = "left"; ctx.textBaseline = "middle";
    const gridLabels = []; // подписи сетки пишутся позже: там, где встанет цветная метка, подписи нет
    for (const p of ticks(Math.max(pOf(PAD.t + ch), plo * 0.5), pOf(PAD.t), log)) {
      const y = yOf(p);
      ctx.strokeStyle = C.grid; ctx.lineWidth = 0.5;
      ctx.beginPath(); ctx.moveTo(PAD.l, y); ctx.lineTo(W - PAD.r, y); ctx.stroke();
      gridLabels.push({ p, y });
    }

    // метки времени: дата один раз при смене дня
    const lStep = Math.max(1, Math.ceil(n / Math.max(2, Math.floor(cw / 70))));
    ctx.textAlign = "center"; ctx.textBaseline = "top"; ctx.fillStyle = C.text;
    let day = "";
    for (let i = 0; i < n; i += lStep) {
      const x = xOf(i), full = fmtCT(candles[i].h, 1).split(" "), label = stepMs >= 86_400_000 || (full[0] !== day && day) ? full[0] : full[1];
      day = full[0];
      const half = ctx.measureText(label).width / 2;
      ctx.fillText(label, Math.min(Math.max(x, half + 2), W - half - 2), H - PAD.b + 6);
    }

    // свечи
    for (let i = 0; i < n; i++) {
      const c = candles[i], x = xOf(i), green = c.c >= c.o, col = c.empty ? C.text : green ? C.buy : C.sell;
      /* во время протяжки подсвечивается то, что под пальцем, после неё — выбранное; рамка только у одиночной свечи */
      const range = drag ?? ST.chartBar, picked = !!range && c.h >= range.from && c.h < range.to, sel = picked && range.to - range.from <= stepMs;
      if (picked) { ctx.fillStyle = C.accent + "22"; ctx.fillRect(PAD.l + i * bw, PAD.t, bw, ch); }
      const bt = yOf(Math.max(c.o, c.c)), bb = yOf(Math.min(c.o, c.c)), bh = Math.max(1, bb - bt);
      ctx.strokeStyle = col; ctx.lineWidth = 1;
      ctx.beginPath(); ctx.moveTo(x, yOf(c.hi)); ctx.lineTo(x, yOf(c.lo)); ctx.stroke();
      ctx.fillStyle = col; ctx.fillRect(x - bw2 / 2, bt, bw2, bh);
      if (sel) { ctx.strokeStyle = C.accent; ctx.lineWidth = 1.5; ctx.strokeRect(x - bw2 / 2 - 1, bt - 1, bw2 + 2, bh + 2); }
      /* ромб над свечой: в ней была группа похожих сделок; покупки и продажи в одной свече — два ромба друг над другом */
      let top = yOf(c.hi) - 7;
      for (const [side, color] of [["buy", C.buy], ["sell", C.sell]]) {
        if (!groupSides[i]?.has(side)) continue;
        const gy = Math.max(6, top), r = 4;
        ctx.beginPath(); ctx.moveTo(x, gy - r); ctx.lineTo(x + r, gy); ctx.lineTo(x, gy + r); ctx.lineTo(x - r, gy); ctx.closePath();
        ctx.fillStyle = color; ctx.fill(); ctx.strokeStyle = C.bg; ctx.lineWidth = 1; ctx.stroke();
        top = gy - 2 * r - 1;
      }
    }

    // медианы ступеньками
    for (const l of series) {
      ctx.strokeStyle = l.color; ctx.lineWidth = 1.6; ctx.beginPath();
      let on = false;
      l.values.forEach((p, i) => {
        if (!(p > 0)) { on = false; return; }
        const x = PAD.l + i * bw, y = yOf(p);
        if (on) ctx.lineTo(x, y); else ctx.moveTo(x, y);
        ctx.lineTo(x + bw, y); on = true;
      });
      ctx.stroke();
    }

    const dashed = (y, color, dash) => { ctx.strokeStyle = color; ctx.lineWidth = 1; ctx.setLineDash(dash); ctx.beginPath(); ctx.moveTo(PAD.l, y); ctx.lineTo(W - PAD.r, y); ctx.stroke(); ctx.setLineDash([]); };
    const last = candles[n - 1], lastColor = last.c >= last.o ? C.buy : C.sell;
    dashed(yOf(last.c), lastColor, [2, 3]);
    if (mine) dashed(yOf(mine), "#2f6bff", [6, 4]);

    // свои сделки: B под свечой, S над ней; несколько в свече — число рядом
    hits = [];
    if (chartLines.deals) marks.forEach((m, i) => {
      for (const [side, letter, color] of [["buy", "B", C.buy], ["sell", "S", C.sell]]) {
        if (!m[side].length) continue;
        const x = xOf(i), y = Math.max(PAD.t + 8, Math.min(PAD.t + ch - 8, side === "buy" ? yOf(candles[i].lo) + 12 : yOf(candles[i].hi) - (groupSides[i] ? 24 : 12)));
        ctx.beginPath(); ctx.arc(x, y, 8, 0, Math.PI * 2); ctx.fillStyle = color; ctx.fill(); ctx.strokeStyle = C.bg; ctx.lineWidth = 1.5; ctx.stroke();
        ctx.fillStyle = "#fff"; ctx.font = "bold 10px system-ui,sans-serif"; ctx.textAlign = "center"; ctx.textBaseline = "middle"; ctx.fillText(letter, x, y + 0.5);
        if (m[side].length > 1) { ctx.fillStyle = C.text; ctx.textAlign = "left"; ctx.fillText(String(m[side].length), x + 9, y - 6); }
        hits.push({ x, y, side, items: m[side] });
      }
    });

    // числа на шкале цветом своей линии, без подложки: цена сейчас, медианы и свой вход; близкие раздвигаются
    const label = (y, color, text, bold) => {
      ctx.fillStyle = color; ctx.font = (bold ? "bold " : "") + "11px system-ui,sans-serif"; ctx.textAlign = "left"; ctx.textBaseline = "middle"; ctx.fillText(text, W - PAD.r + 6, y);
    };
    /* жёлтый и фиолетовый линий темнее в тексте: светлые на белом читаются плохо */
    const tags = series.map((l) => ({ p: l.values[n - 1], color: l.name === "med" ? "#8a6a00" : "#6d3fe0" }))
      .concat({ p: mine, color: "#2f6bff" }, { p: last.c, color: lastColor }).filter((t) => t.p > 0).map((t) => ({ ...t, y: yOf(t.p) })).sort((a, b) => a.y - b.y);
    tags.forEach((t, i) => { if (i && t.y - tags[i - 1].y < 14) t.y = tags[i - 1].y + 14; });
    for (let i = tags.length - 1, max = PAD.t + ch - 7; i >= 0; i--, max -= 14) if (tags[i].y > max) tags[i].y = max;
    /* числа на оси не наползают друг на друга: цена под перекрестием главнее, потом цветные, потом деления сетки */
    const free = (y) => !hover || Math.abs(hover.y - y) >= 15;
    for (const t of gridLabels) if (free(t.y) && tags.every((x) => Math.abs(x.y - t.y) >= 14)) label(t.y, C.text, fmtAxis(t.p));
    for (const t of tags) if (free(t.y)) label(t.y, t.color, fmtAxis(t.p), true);

    // перекрестие
    if (hover) {
      const x = xOf(hover.i);
      ctx.strokeStyle = C.text; ctx.lineWidth = 0.7; ctx.setLineDash([3, 3]);
      ctx.beginPath(); ctx.moveTo(x, PAD.t); ctx.lineTo(x, PAD.t + ch); ctx.moveTo(PAD.l, hover.y); ctx.lineTo(W - PAD.r, hover.y); ctx.stroke(); ctx.setLineDash([]);
      /* цена под перекрестием остаётся на плашке: иначе она сливается с числами шкалы */
      ctx.fillStyle = C.text; ctx.fillRect(W - PAD.r + 2, hover.y - 8, PAD.r - 3, 16);
      label(hover.y, C.bg, fmtAxis(pOf(hover.y)));
    }
    showReadout(hover ? hover.i : n - 1, series);
    showGap(hover ? hover.i : sel(), W);
  };
  /* без курсора — конец выбранного интервала (на телефоне это способ посмотреть прошлое), иначе последняя свеча */
  const picked = () => (ST.chartBar ? candles.filter((c) => c.h >= ST.chartBar.from && c.h < ST.chartBar.to) : []);
  const sel = () => { const last = picked().at(-1); return last ? candles.indexOf(last) : candles.length - 1; };

  /* два столбика в углу: рынок минус медиана китов (жёлтый) и минус медиана средних (фиолетовый), скобка — разница между ними */
  const showGap = (i, W) => {
    const med = lineAt("med", i), mid = lineAt("mid", i);
    gap.hidden = !chartLines.gap || (!med && !mid);
    if (gap.hidden) return;
    const market = candles[i].h + stepMs >= asOf && ST.data.price > 0 ? ST.data.price : candles[i].c;
    const H = 40, full = GAP_FULL_USD / (ST.data.supply || 1);
    /* черта — цена рынка: столбик вверх, когда рынок выше медианы, вниз, когда ниже. Высота одна и та же в обе стороны: если оба столбика смотрят
       в одну сторону, черта стоит у края и вся высота достаётся им, если в разные — делится между ними */
    const heights = [med, mid].map((line) => (line ? ((market - line) / full) * H : 0));
    const rise = Math.max(0, ...heights), fall = Math.max(0, ...heights.map((h) => -h));
    const up = Math.min(rise, fall ? Math.max(H - fall, H / 2) : H), base = 16 + up;
    const under = base + Math.min(fall, H - up) + 16; // строка с кратностью — сразу под самым низким местом столбиков
    const amount = (v) => (cap() ? compact.format(Math.abs(v) * ST.data.supply) : fmtP(Math.abs(v)));
    const signed = (v) => (v >= 0 ? "+" : "−") + amount(v);
    const text = (x, y, value, anchor = "middle", cls = "") => '<text x="' + x + '" y="' + y + '" text-anchor="' + anchor + '" class="' + cls + '">' + value + "</text>";
    let out = "";
    /* числа стоят по бокам от столбиков, на высоте их вершин: так они не наползают друг на друга */
    const column = (line, x, color, labelX, anchor) => {
      if (!line) return null;
      const d = market - line, raw = (d / full) * H, h = Math.max(up - H, Math.min(up, raw)), top = base - h;
      out += '<rect x="' + x + '" y="' + Math.min(base, top) + '" width="30" height="' + Math.max(1, Math.abs(h)) + '" fill="' + color + '"/>' +
        (Math.abs(raw - h) > 0.5 ? text(x + 15, d >= 0 ? top + 13 : top - 4, d >= 0 ? "↑" : "↓", "middle", "over") : "") +
        text(labelX, top + 5, signed(d), anchor, d >= 0 ? "v" : "v dn") + text(x + 15, under, "×" + (market / line).toFixed(1), "middle");
      return top;
    };
    const a = column(med, 60, "#e0a800", 55, "end"), b = column(mid, 91, "#8b5cf6", 131, "start");
    if (a != null && b != null) out += '<path d="M122 ' + a + "h5V" + b + 'h-5" class="br"/>' + text(131, Math.max((a + b) / 2 + 4, b + 21), amount(mid - med), "start", "g");
    out += '<line x1="52" x2="129" y1="' + base + '" y2="' + base + '" class="br"/>';
    if (fall && !rise) out += text(90.5, base - 5, "price"); // столбики висят вниз: без подписи не видно, от чего они отсчитаны
    gap.innerHTML = '<svg role="img" aria-label="Market against whale and mid medians">' + out + "</svg>";
    /* высота по содержимому: пустое поле закрывало бы свечи */
    const svg = gap.firstChild, drawn = svg.getBBox();
    svg.setAttribute("viewBox", "0 " + (drawn.y - 4) + " 184 " + (drawn.height + 8));
    /* всегда в правом нижнем углу области свечей */
    gap.style.left = canvas.offsetLeft + W - PAD.r - gap.offsetWidth - 4 + "px";
    gap.style.top = canvas.offsetTop + canvas.clientHeight - PAD.b - gap.offsetHeight - 2 + "px";
  };

  /* строка над графиком: свеча под курсором (без курсора — последняя) и значения линий в ней */
  const showReadout = (i, series) => {
    const c = candles[i], move = (c.c / c.o - 1) * 100;
    readout.textContent = "";
    readout.append(el("span", null, fmtCT(c.h, stepMs)), el("span", null, "O " + fmtV(c.o) + "  H " + fmtV(c.hi) + "  L " + fmtV(c.lo) + "  C " + fmtV(c.c)),
      el("span", move >= 0 ? "up" : "dn", (move >= 0 ? "+" : "") + move.toFixed(2) + "%"));
    for (const l of series) {
      if (!(l.values[i] > 0)) continue;
      const s = el("span", null, (l.name === "med" ? "Whales " : "Mid ") + fmtV(l.values[i])); s.style.color = l.color; readout.append(s);
    }
  };

  const select = (b) => { ST.chartBar = b; reapplyChartFilter(); redraw(); updateInfo(); };
  /* шкала и подсказка в тех же единицах, что колонка входа: капитализация или цена */
  const fmtV = (p) => (cap() ? fmtCap(p * ST.data.supply) : fmtP(p));
  const updateInfo = () => {
    barInfo.textContent = ""; deals.textContent = "";
    if (!candles.length) { info.textContent = ""; return; }
    info.textContent = stepMs < 3_600_000 ? stepMs / 60_000 + " min" : stepMs / 3_600_000 + " h";
    const chosen = picked();
    if (!chosen.length) return;
    const first = chosen[0], last = chosen.at(-1), move = (last.c / first.o - 1) * 100;
    const c = { o: first.o, hi: Math.max(...chosen.map((x) => x.hi)), lo: Math.min(...chosen.map((x) => x.lo)), c: last.c };
    const reset = el("button", "lm-chart-reset", "Reset ×");
    reset.type = "button"; reset.onclick = () => select(null);
    barInfo.append(el("span", null, fmtCT(first.h, stepMs) + " → " + fmtCT(last.h + stepMs, stepMs) + "  O: " + fmtV(c.o) + " H: " + fmtV(c.hi) + " L: " + fmtV(c.lo) + " C: " + fmtV(c.c) + "  " + (move >= 0 ? "+" : "") + move.toFixed(2) + "%"), reset);
    fillCandle(deals, ST.chartBar);
  };

  for (const [name, label, color] of CHART_LINES) {
    if ((name === "me" && !entry) || (name === "deals" && !mineFound)) continue;
    const b = el("button", "lm-chart-toggle", label), dot = el("i");
    b.type = "button"; dot.style.background = color; b.prepend(dot);
    b.setAttribute("aria-pressed", String(chartLines[name]));
    b.onclick = () => {
      chartLines[name] = !chartLines[name]; b.setAttribute("aria-pressed", String(chartLines[name]));
      try { localStorage.setItem("bay-chart-lines", JSON.stringify(chartLines)); } catch { /* без запоминания */ }
      if (name === "deals" && chartLines.deals && mineFound && !my) loadMyTrades(key);
      load(); redraw();
    };
    toggles.appendChild(b);
  }
  /* страница перестраивается не раз, поэтому каждый новый график сам дожидается ответа */
  const load = () => {
    if (!chartLines.med && !chartLines.mid && !chartLines.gap) return;
    const m = mediansOf(key, ST.data.updatedAt ?? asOf);
    points = m.points;
    m.ready.then(() => { if (canvas.isConnected) { points = m.points; redraw(); } });
  };
  canvas.title = "Click a candle or drag across several to show the wallets that traded at that time";

  /* карточка сделки, как в терминале: сторона, время, сумма и капитализация (или цена); несколько сделок в свече — вместе, по средней */
  const hitAt = (x, y) => hits.findLast((h) => Math.hypot(h.x - x, h.y - y) <= 10);
  const showTip = (h) => {
    tip.hidden = !h;
    if (!h) return;
    const usd = h.items.reduce((a, t) => a + t.tokens * t.px, 0), tokens = h.items.reduce((a, t) => a + t.tokens, 0);
    const when = new Date(Math.max(...h.items.map((t) => t.t))).toLocaleString("en-US", { month: "short", day: "numeric", hour: "numeric", minute: "2-digit" });
    const names = [...new Set(h.items.map((t) => ST.mine.get(t.wallet) || short(t.wallet)))];
    const top = el("div", "top"), main = el("div", "main");
    top.append(el("b", h.side, h.side === "buy" ? "Buy" : "Sell"), el("span", null, when));
    main.append(el("strong", null, usdText(usd)), " at ", el("strong", null, fmtV(usd / tokens)), cap() ? " MC" : "");
    tip.textContent = "";
    tip.append(top, main, el("div", "sub", [h.items.length > 1 && h.items.length + " trades", fmtTok(tokens) + " " + ST.data.symbol, names.join(", ")].filter(Boolean).join(" · ")));
    /* над кружком, а если там не помещается — под ним; за края графика не выходит */
    const x = canvas.offsetLeft + h.x - tip.offsetWidth / 2, y = canvas.offsetTop + h.y - tip.offsetHeight - 14;
    tip.style.left = Math.max(4, Math.min(x, panel.clientWidth - tip.offsetWidth - 4)) + "px";
    tip.style.top = (y >= 4 ? y : canvas.offsetTop + h.y + 14) + "px";
  };

  const indexAt = (x) => Math.floor((x - PAD.l) / geo.bw);
  /* выделение интервала протяжкой: мышью или пальцем по горизонтали (по вертикали палец листает страницу, touch-action в bay.css) */
  const DRAG_PX = 6;
  let press = null, dragged = false;
  const span = (i, j) => ({ from: candles[Math.min(i, j)].h, to: candles[Math.max(i, j)].h + stepMs });
  const clampIndex = (x) => Math.max(0, Math.min(candles.length - 1, indexAt(x)));
  canvas.addEventListener("pointerdown", (e) => {
    press = null; drag = null; dragged = false;
    if (!geo || e.button !== 0 || !e.isPrimary) return;
    const x = e.clientX - canvas.getBoundingClientRect().left, i = indexAt(x);
    if (i >= 0 && i < candles.length) press = { id: e.pointerId, x, i };
  });
  const release = (e) => {
    if (press?.id !== e.pointerId) return;
    const chosen = drag;
    press = null; drag = null;
    if (!chosen) return;
    if (e.type === "pointerup") { dragged = true; select(chosen); } else redraw();
  };
  canvas.addEventListener("pointerup", release);
  canvas.addEventListener("pointercancel", release);
  canvas.addEventListener("pointermove", (e) => {
    if (!geo) return;
    const rect = canvas.getBoundingClientRect(), x = e.clientX - rect.left, y = e.clientY - rect.top, i = indexAt(x);
    if (press?.id === e.pointerId) {
      /* кнопку отпустили за пределами графика, не начав протяжку */
      if (e.pointerType === "mouse" && !(e.buttons & 1)) press = null;
      else if (drag || Math.abs(x - press.x) > DRAG_PX) {
        if (!drag) canvas.setPointerCapture(e.pointerId);
        drag = span(press.i, clampIndex(x));
        showTip(null);
        hover = e.pointerType === "touch" ? null : { i: clampIndex(x), y: Math.max(PAD.t, Math.min(PAD.t + geo.ch, y)) };
        redraw();
        return;
      }
    }
    if (e.pointerType === "touch") return;
    hover = i >= 0 && i < candles.length && y >= PAD.t && y <= PAD.t + geo.ch ? { i, y } : null;
    redraw();
    const h = hitAt(x, y);
    canvas.style.cursor = h ? "pointer" : "";
    showTip(h);
  });
  canvas.addEventListener("pointerleave", () => { showTip(null); if (hover) { hover = null; redraw(); } });
  canvas.addEventListener("click", (e) => {
    if (!geo || dragged) { dragged = false; return; } // щелчок в конце протяжки выбор не меняет
    const rect = canvas.getBoundingClientRect(), h = hitAt(e.clientX - rect.left, e.clientY - rect.top);
    showTip(h);
    if (h) return; // нажатие по кружку (на телефоне — единственный способ) показывает сделку, а не свечу
    const idx = indexAt(e.clientX - rect.left);
    if (idx >= 0 && idx < candles.length) {
      const c = candles[idx];
      select(ST.chartBar?.from === c.h && ST.chartBar.to === c.h + stepMs ? null : { from: c.h, to: c.h + stepMs });
    }
  });

  const ro = new ResizeObserver(() => redraw());
  ro.observe(canvas);
  /* микрозадача: к этому времени render() достроил ряды, по ним считаются активные */
  queueMicrotask(() => { load(); redraw(); updateInfo(); });
}

/* метку поставили, изменили или сняли, либо вошли и вышли: схема перестраивается */
window.addEventListener("labels:change", async () => {
  if (!ST.data?.built) return;
  ST.labels = await loadLabels();
  render();
});

async function init() {
  const mine = loadMine().then((m) => { ST.mine = new Map(m.wallets.map((w) => [w.wallet, w.label])); }, () => { /* без своих кошельков */ });
  const [, tokens] = await Promise.all([mine, api("/api/tokens")]);
  ST.list = tokens;
  /* ряд токенов и Залив (ключ из адреса) не ждут mine-all: во время тяжёлой дочитки он отвечает секундами. Порядок кнопок и проценты
     подставляются, когда придёт; под ряд пока оставлено место прошлого раза, чтобы страница не съезжала */
  const box = $("#tabs"), first = ST.key, order = orderTokens(tokens, [...ST.mine.keys()]); // кнопки токенов по значимости позиции своих кошельков
  if (ST.mine.size) { box.style.minHeight = (Number(localStorage.getItem("bay-tabs-h")) || 0) + "px"; box.style.alignContent = "flex-start"; }
  ST.picker = mountPicker(box, { list: tokens, onPick: load }); // свои позиции, поиск и все токены по группам (token-picker.js)
  if (first) load(first);
  const list = await order;
  ST.list = list;
  ST.picker.update({ list, summary: lastSummary });
  box.style.minHeight = box.style.alignContent = "";
  if (lastSummary) try { localStorage.setItem("bay-tabs-h", box.offsetHeight); } catch { /* без запоминания */ }
  if (!first) load((list.find((t) => t.built) || {}).key);
}
let loadSeq = 0; // номер последней загрузки: ответы для уже покинутого токена не применяются
async function load(key) {
  try { localStorage.setItem("baleen-last-token", key); } catch { /* без запоминания */ }
  const want = ST.wDone ? null : new URLSearchParams(location.search).get("w"); ST.wDone = true; /* ?w=адрес — открыть залив с найденным кошельком (ссылка со вкладки Bubbles) */
  const seq = ++loadSeq, stale = () => seq !== loadSeq;
  ST.key = key; ST.lblCat = null; ST.lblAll = false; ST.open.clear(); ST.hours = loadHours(key); ST.chartBar = null; ST.myTrades = null; ST.trLoading = null; ST.posOpen = false; ST.walletsOpen = false; ST.traders = {}; ST.cmap = null; chartCandles = null; chartKey = null; hideHover(); tradesCache.clear(); candleCache.clear(); findNode = null;
  history.replaceState(null, "", withAt(ROUTE.url(key, ST.onlyMine)));
  const navpos = $("#navpos"), navbay = $("#navbay"); if (navpos) navpos.href = ROUTE.positions(key); if (navbay) navbay.href = ROUTE.url(key);
  window.siteNav?.setToken(key, ST.list.find((t) => t.key === key)?.symbol);
  ST.picker?.setCurrent(key);
  /* круги и кластеры необязательны: схема их не ждёт, а круги дорисовываются на уже построенной */
  let painted = false, trades = null;
  tradersOf(key).then((x) => { if (stale()) return; ST.traders = x; if (painted && ST.circles && ST.data?.built) addCircles($("#main")); });
  const clusters = clustersOf(key).then((x) => { if (!stale()) ST.cmap = x; });
  const labels = loadLabels();
  /* свои позиции и сделки запрашиваются вместе с Заливом: успели — схема строится один раз */
  const me = meOf(key).then((x) => {
    if (!stale() && ST.trMode !== "fig" && x?.wallets.some((w) => w.found)) myTradesOf(key).then((t) => { trades = t; });
    return x;
  });
  const data = await api(bayUrl(key)), myPos = await me, marks = await labels;
  if (stale()) return;
  ST.data = data; ST.me = myPos; ST.labels = marks;
  if (ST.chartOpen) { chartCandles = await candlesOf(key); chartKey = key; }
  if (stale()) return;
  if (trades) ST.myTrades = trades;
  render();
  painted = true;
  if (want) {
    await clusters;
    if (stale()) return;
    const box = findBox(); box.querySelector("input").value = want; box.querySelector("form").requestSubmit();
    if (clMark(want)) clTimer = setTimeout(clClear, 6000); /* переход с Bubbles: кластер кошелька обведён на несколько секунд */
  }
}

/* ── Кластеры связных кошельков (те же, что на вкладке Bubbles): наведение на фигуру обводит её соседей ── */
const clustersOf = (key) => api("/api/bay-clusters?key=" + key).then((x) => new Map(x.clusters.flatMap((c) => c.wallets.map((w) => [w, c]))), () => new Map());
let clHover = null, clTimer = 0;
const clNotes = new WeakMap(); // строка о кластере в пузыре фигуры
const figOf = (w) => document.querySelector('.bay-fig[data-wallet="' + w + '"]');
function clClear() {
  clearTimeout(clTimer);
  if (clHover) { clNotes.delete(clHover); setExtra(clHover, lineOf.get(clHover)); }
  clHover = null;
  document.querySelectorAll(".bay-fig.lk-cl").forEach((f) => f.classList.remove("lk-cl"));
}
/* «Cluster of N wallets · M on the chart»; null, если кошелёк не в кластере */
const clusterNote = (w) => {
  const c = ST.cmap?.get(w);
  return c ? "Cluster of " + c.size + " wallets · " + c.wallets.filter(figOf).length + " on the chart" : null;
};
/* Обводит фигуры кластера кошелька w и добавляет строку о кластере в пузырь фигуры fig; false, если кошелёк не в кластере */
function clMark(w, fig) {
  clClear();
  const c = ST.cmap?.get(w);
  if (!c) return false;
  for (const x of c.wallets) figOf(x)?.classList.add("lk-cl");
  fig ??= figOf(w);
  if (!fig) return true;
  clHover = fig;
  clNotes.set(fig, clusterNote(w)); setExtra(fig, lineOf.get(fig));
  return true;
}
document.addEventListener("mouseover", (e) => {
  const fig = e.target.closest?.(".bay-fig[data-wallet]");
  if (!fig || fig === clHover) return;
  if (!clMark(fig.dataset.wallet, fig)) clClear();
});
document.addEventListener("mouseout", (e) => {
  const fig = e.target.closest?.(".bay-fig[data-wallet]");
  if (fig && fig === clHover && !fig.contains(e.relatedTarget)) clClear();
});

/* круги необязательны: без них схема строится как обычно */
const tradersOf = (key) => api("/api/bay-traders?key=" + key).then((x) => x.traders, () => ({}));

/* Свои кошельки в токене: только адреса той же сети (EVM или Solana) */
const mineIn = (key) => {
  const info = ST.list?.find((t) => t.key === key), sol = (info?.chain ?? "robinhood") === "solana";
  return [...ST.mine.keys()].filter((w) => w.startsWith("0x") !== sol);
};
/* данные Залива вместе со своими адресами: сервер рисует их фигуры и когда доля меньше 0,1 % */
const bayUrl = (key) => { const a = mineIn(key); return "/api/bay?key=" + key + (a.length ? "&addrs=" + encodeURIComponent(a.join(",")) : "") + (AT ? "&at=" + AT : ""); };
async function meOf(key) {
  const addrs = mineIn(key);
  if (!addrs.length) return null;
  try { return await api("/api/mine?key=" + key + "&addrs=" + encodeURIComponent(addrs.join(","))); } catch { return null; /* блок «Вы» не покажется */ }
}
async function loadMe(key) {
  ST.me = null;
  ST.me = await meOf(key);
}
const isMine = (w) => ST.mine.has(w);
const mineTip = (w) => (isMine(w) ? "You" + (ST.mine.get(w) ? " (" + ST.mine.get(w) + ")" : "") + " · " : "");

/* Активность и направление за период: те же правила, что в основном проекте (bayDirOf, bayFishDirOf в app/longs.html) */
function activity(rows, hours, now) {
  /* вес сделки, как на сайте (db/396): exp(−возраст / (период в часах × 30 минут)). Доля считается от самого активного из показанных кошельков */
  const span = hours * 3_600_000, tau = hours * 1_800_000, out = new Map();
  let max = 0;
  for (const r of rows) {
    let buys = 0, sells = 0, score = 0;
    for (const [t, s] of r.acts) { const age = now - t; if (age < 0 || age > span) continue; score += Math.exp(-age / tau); if (s > 0) buys++; else sells++; }
    out.set(r.wallet, { buys, sells, score }); if (score > max) max = score;
  }
  for (const e of out.values()) e.act = max > 0 ? e.score / max : 0;
  return out;
}
const WHALE_DIR_MIN = 0.6, WHALE_PITCH = [30, 65], FISH_PITCH_MAX = 25, DOLPHIN_LEAP_MIN = 0.6;
function whaleDir(e) {
  const n = e ? e.buys + e.sells : 0; if (!n) return null;
  if (e.buys / n >= WHALE_DIR_MIN) return { fountain: true, pitch: 0 };
  if (e.sells / n >= WHALE_DIR_MIN) { const t = (e.sells / n - WHALE_DIR_MIN) / (1 - WHALE_DIR_MIN); return { fountain: false, pitch: WHALE_PITCH[0] + (WHALE_PITCH[1] - WHALE_PITCH[0]) * t }; }
  return null;
}
function fishDir(e, dolphin) {
  const n = e ? e.buys + e.sells : 0; if (!n) return null;
  const pitch = FISH_PITCH_MAX * (e.sells - e.buys) / n;
  return Math.abs(pitch) < 1 ? null : { fountain: false, pitch, leap: !!dolphin && e.buys / n >= DOLPHIN_LEAP_MIN };
}

/* Колонка «зашли и вышли»: по умолчанию свёрнута, выбор помнится на устройстве */
function setPass(open) { ST.passOpen = open; try { localStorage.setItem("bay-pass", open ? "1" : "0"); } catch (e) { /* без записи */ } render(); }

/* ── Поиск кошелька: фигуры ищутся по реестру, где есть и спрятанные за «ещё N»; их стая раскрывается ── */
let findNode = null, findReg = [], ringTimer = 0;
/* Раскрывает стаю, подсвечивает фигуру и прокручивает к ней; null, если фигуры на схеме нет */
function revealFigure(hit) {
  document.querySelectorAll(".bay-find-ring").forEach((r) => r.remove());
  const sel = '.bay-fig[data-wallet="' + hit.a + '"]';
  if (!$(sel) && hit.key) { ST.open.add(hit.key); if (hit.col) { ST.passOpen = true; try { localStorage.setItem("bay-pass", "1"); } catch (e) { /* без записи */ } } render(); }
  const fig = $(sel);
  if (!fig) return null;
  fig.closest(".lm-bay-still")?.classList.remove("lm-bay-still"); // скрытую фильтром на время показа открываем
  ST.findAddr = hit.a; applyFind();
  unfoldRow(fig);
  fig.scrollIntoView({ behavior: matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth", block: "center" });
  return fig;
}
/* Подсветка найденной фигуры держится, пока не начнут новый поиск, не кликнут мимо или не нажмут Esc: остальные бледнеют, у искомой рамка и плашка с адресом.
   После перестройки страницы (опрос данных) подсветка накладывается заново. */
function unfind() {
  document.querySelectorAll(".bay-find-ring,.bay-find-tag").forEach((r) => r.remove());
  document.querySelectorAll(".bay-found").forEach((f) => {   // возвращаем размер: прежний scale (у убыточных он «1 -1») плавно восстанавливается
    f.style.scale = f.dataset.scale0 || "";
    delete f.dataset.scale0;
    setTimeout(() => { if (f.dataset.scale0 === undefined) f.classList.remove("bay-found"); }, 320);   // класс держит transition, пока фигура уменьшается
  });
}
function clearFind() {
  ST.findAddr = null;
  unfind();
  $("#main")?.classList.remove("lm-finding");
}
function applyFind() {
  unfind();
  const fig = ST.findAddr && $('.bay-fig[data-wallet="' + ST.findAddr + '"]');
  if (!fig) return $("#main")?.classList.remove("lm-finding");
  const flip = /-1/.test(getComputedStyle(fig).scale || "") ? -1 : 1;   // перевёрнутая (убыточная) фигура остаётся перевёрнутой
  const k = Math.max(1, Math.min(2, 120 / (fig.offsetWidth || 60)));   // вдвое, но не шире ~120 px
  fig.dataset.scale0 = fig.style.scale;
  fig.classList.add("bay-found");
  requestAnimationFrame(() => { fig.style.scale = k + " " + k * flip; });   // кадр спустя, чтобы рост шёл плавно
  fig.appendChild(el("span", "bay-find-ring"));
  const tag = el("span", "bay-find-tag", (ST.mine.get(ST.findAddr) || short(ST.findAddr)));
  tag.style.scale = 1 / k + " " + flip / k;   // подпись не растёт и не переворачивается вместе с фигурой
  fig.appendChild(tag);
  $("#main")?.classList.add("lm-finding");
}
document.addEventListener("keydown", (e) => { if (e.key === "Escape" && ST.findAddr) clearFind(); });
document.addEventListener("click", (e) => {
  if (ST.findAddr && !e.target.closest?.(".bay-found,.lm-bay-find")) clearFind();
});
function findBox() {
  if (findNode) return findNode;
  const box = el("div", "lm-bay-find"), form = el("form"), inp = el("input"), btn = el("button", "chip", "Find"), msg = el("div", "lm-bay-find-m");
  inp.type = "text"; inp.placeholder = "Wallet address or label name"; inp.autocomplete = "off"; inp.spellcheck = false; inp.setAttribute("aria-label", "Find wallet");
  btn.type = "submit"; msg.setAttribute("aria-live", "polite");
  const say = (cls, t) => { msg.className = "lm-bay-find-m " + cls; msg.textContent = t; };
  form.onsubmit = (e) => {
    e.preventDefault();
    const q = inp.value.trim().toLowerCase();
    clearFind();
    if (!q) return say("hint", "Full or shortened address, as first and last characters: 0xec9c…32ab");
    /* короткий запрос без 0x — название метки: находится самая крупная фигура с такой меткой */
    const byLabel = q.length >= 10 || q.startsWith("0x") || !ST.labels?.signedIn ? null
      : findReg.filter((r) => shownLabel(ST.labels, r.a, ST.key)?.name.toLowerCase().includes(q)).sort((a, b) => b.pct - a.pct)[0];
    if (byLabel) {
      const txt = shownLabel(ST.labels, byLabel.a, ST.key).name + " · " + byLabel.a + " · " + pct2(byLabel.pct) + " of supply · " + byLabel.type;
      return say("ok", revealFigure(byLabel) ? "Found: " + txt : "Found: " + txt + ". No figure on the chart");
    }
    const parts = q.split(/…|\.\.\./);
    if (parts.join("").length < 6) return say("err", "Query too short: at least 6 address characters needed");
    const hit = findReg.find((r) => r.a.toLowerCase() === q) ??
      (parts.length > 1 ? findReg.find((r) => r.a.toLowerCase().startsWith(parts[0]) && r.a.toLowerCase().endsWith(parts[parts.length - 1])) : findReg.find((r) => r.a.toLowerCase().startsWith(q)));
    if (!hit) return say("err", "This wallet is not in the Bay for the selected period: it did not hold " + FM() + " % of supply or more, or the address belongs to another token");
    const txt = hit.a + " · " + pct2(hit.pct) + " of supply · " + hit.type;
    say("ok", revealFigure(hit) ? "Found: " + txt : "Found: " + txt + ". No figure on the chart");
  };
  form.append(inp, btn); box.append(form, msg);
  return (findNode = box);
}

/* ── Фильтры движения: то же деление, что на сайте. Скрытые фигуры остаются на своих местах ── */
function stateOf(r, kind, e, since) {
  const n = e ? e.buys + e.sells : 0;
  let dir = 0; // −1 покупает, 1 продаёт: по той же позе, что у фигуры
  if (kind === "whale") { const d = whaleDir(e); dir = d ? (d.fountain ? -1 : 1) : 0; }
  else if (kind === "mech") dir = n ? Math.sign(e.sells - e.buys) : 0;
  else { const d = fishDir(e); dir = d ? (d.pitch < 0 ? -1 : 1) : 0; }
  if (dir) return dir < 0 ? "buy" : "sell";
  return n > 0 || (r.xferAt != null && r.xferAt >= since) ? "move" : "same";
}
const poseIcon = (rot, op, wave) => '<svg width="26" height="18" viewBox="0 0 46 32" style="overflow:visible;opacity:' + op + '" aria-hidden="true"><g transform="rotate(' + rot + ' 23 16)"><ellipse cx="26" cy="16" rx="17" ry="6.5" fill="currentColor"/><polygon points="12,16 1,9 1,23" fill="currentColor"/></g>' + (wave ? '<path d="M2 30q4-4 8 0t8 0t8 0" stroke="currentColor" stroke-width="1.4" fill="none"/>' : "") + "</svg>";
/* Фигурки у чисел на кнопке: кит и рыбка головой вправо, нос вверх — покупают, вниз — продают; фонтан у кита только при покупке,
   волна — «Moving», бледные — «No change». Где никого нет, остаётся общий значок позы (poseIcon). */
const WHALE_D = "M0 .8V3.2L1.8 5.6 4.2 7.2 8.4 8.6 12.4 15 17.4 20.2 23.2 23.8 30.4 25.8 30 27.2 22.6 28.2 29 28.4V30L30.4 31H31.8L32.8 30 34.4 29.8 40.4 26H42.8L41.4 29.6 44 29 46.2 27.2 48 24.2 54.4 21 63.8 13.6V12L62.6 10.8 59.6 10.2 49.6 10.4 33.6 13H28.4L24 11.4H22.4L22 12.6 19.6 12.4 15 10.6 12 8.2V7L14.4 3.4 13.8 0H13L12 1.6 8.8 3.2 3.4 2.4 1.2 .8Z";
const FISH_D = "M9 8l-6-3.5v7zM8 8c3-4.5 12-4.5 15 0-3 4.5-12 4.5-15 0z";
const countIcon = (k, whale) => {
  const [w, h, vw, vh, d, deg, wave, sw] = whale
    ? [34, 17, 64, 31.2, WHALE_D, 20, "M4 38q7-7 14 0t14 0t14 0t14 0", 3]
    : [21, 13, 26, 16, FISH_D, 25, "M1 19q3-3 6 0t6 0t6 0t6 0", 1.6];
  const rot = k === "buy" ? -deg : k === "sell" ? deg : 0;
  const line = (path, color, width) => '<path d="' + path + '" stroke="' + color + '" stroke-width="' + width + '" stroke-linecap="round" fill="none"/>';
  return '<svg class="' + (whale ? "w" : "f") + '" width="' + w + '" height="' + h + '" viewBox="0 0 ' + vw + " " + vh + '" style="overflow:visible;opacity:' + (k === "same" ? 0.5 : 1) + '" aria-hidden="true">'
    + '<path transform="rotate(' + rot + " " + vw / 2 + " " + vh / 2 + ')" d="' + d + '" fill="currentColor"/>'
    + (whale && k === "buy" ? line("M47 3V-7M47-6c-1-5-6-5-8-1M47-6c1-5 6-5 8-1", "#3d9fcb", 3.5) : "")
    + (k === "move" ? line(wave, "currentColor", sw) : "") + "</svg>";
};
const FILTERS = [
  ["buy", "Buying", poseIcon(-25, 1), "whale: fountain; fish and dolphin: nose up"],
  ["sell", "Selling", poseIcon(25, 1), "nose down"],
  ["move", "Moving", poseIcon(0, 1, true), "trades with no buy or sell tilt, transfers"],
  ["same", "No change", poseIcon(0, 0.5), "no trades or transfers"],
];

/* ── Сделки при наведении: пилюли на высоте своей цены по лесенке китов; ушедшие за край экрана собираются стопкой у края ── */
const HOVER_MAX_N = 10, EDGE_MAX = 3, STEP = 22;
const tradesCache = new Map();
/* режим сделок: «fig» только фигуры, «tr» только сделки своих кошельков, «both» вместе */
ST.trMode = ["fig", "tr", "both"].includes(localStorage.getItem("bay-trades")) ? localStorage.getItem("bay-trades") : "fig";
ST.myTrades = null; ST.trLoading = null;
const hoursTxt = (h) => PERIODS.find((p) => p[0] === h)[1];
const hoverAge = (ms) => { const m = Math.max(0, Math.round(ms / 60000)); return m < 60 ? Math.max(m, 1) + " min" : m < 1440 ? Math.round(m / 60) + " h" : Math.round(m / 1440) + " d"; };
let hoverSeq = 0, hoverOff = null, tapFig = null, hoverCtx = null;
const baseExtra = new WeakMap();
const hideHover = () => { hoverSeq++; if (hoverOff) { hoverOff(); hoverOff = null; } document.querySelectorAll(".lm-bay-ov").forEach((o) => o.remove()); document.querySelectorAll(".lm-tr-faded").forEach((n) => n.classList.remove("lm-tr-faded")); };
/* Пока видны плашки сделок, залив бледнеет: остальные фигуры и метки в рядах. Цены, колонка сделок и наведённая фигура со своими метками остаются яркими */
function fadeBay(fig) {
  const walk = (node, cell) => {
    for (const c of node.children) {
      if (c === fig) continue;
      if (c.contains(fig)) walk(c, false);
      else if (cell || c.matches(".bay-fig") || c.querySelector(".bay-fig")) c.classList.add("lm-tr-faded"); /* внутри обёртки фигуры её подписи и полоску не гасим */
    }
  };
  for (const cell of document.querySelectorAll("#main .lm-bay-row:not(.lm-bay-head) > .lm-bay-fish, #main .lm-bay-row:not(.lm-bay-head) > .lm-bay-pc")) walk(cell, true);
}
const lineOf = new WeakMap(); // строка о сделках периода, пока она есть в пузыре
const headOf = new WeakMap(); // вход и остаток фигуры: те же, что в пузыре, нужны и карточке связей
const setHead = (fig, head) => { headOf.set(fig, head); setBayHintHead(fig, head); };
const setExtra = (fig, line) => {
  if (line) lineOf.set(fig, line); else lineOf.delete(fig);
  setBayHintExtra(fig, [line, baseExtra.get(fig), clNotes.get(fig)].filter(Boolean).join("\n") || null);
};
/* пузырь фигуры не должен закрывать открытую карточку связей и всплывающие плашки сделок */
setBayHintAvoid(() => [document.querySelector(".lm-bay-list .lm-lkw:not([hidden])"), ...[...document.querySelectorAll(".lm-bay-ov > .lm-bay-tr")].filter((n) => n.offsetWidth)]);
/* сделки кошелька за выбранный период, свежие сверху */
const periodTrades = (rows) => {
  const { now } = hoverCtx, span = ST.hours * 3_600_000;
  return rows.filter((r) => (r.kind === "buy" || r.kind === "sell") && r.px > 0 && r.tokens > 0 && r.t <= now && now - r.t <= span).sort((a, b) => b.t - a.t);
};
/* Шапка карточки связей: всё, что иначе показал бы пузырь фигуры (у фигуры с открытой карточкой пузыря нет) */
function fillCard(box, fig, wallet) {
  box.querySelector(".lm-lkw-h")?.remove();
  const h = el("div", "lm-lkw-h"), head = headOf.get(fig);
  const pair = (label, val) => { const row = el("div", "kv"); row.append(el("span", null, label), el("b", null, val)); h.appendChild(row); return row.lastChild; };
  if (head) { pair("Entry, cap", head.entry ?? "unknown"); pair("Balance", head.left ?? "unknown"); }
  const trades = pair("Trades in " + hoursTxt(ST.hours), "…");
  tradesOf(ST.key, wallet).then((rows) => { const n = rows ? periodTrades(rows).length : null; trades.textContent = n == null ? "unknown" : n ? String(n) : "none"; });
  const note = [baseExtra.get(fig), clusterNote(wallet)].filter(Boolean).join("\n");
  if (note) h.appendChild(el("div", "note", note));
  box.prepend(h);
}
const tradesOf = (key, wallet) => {
  const k = key + "|" + wallet;
  if (!tradesCache.has(k)) tradesCache.set(k, api("/api/trades?key=" + key + "&addr=" + wallet, { headers: { "x-gate-quiet": "1" } }).then((x) => x.trades, () => { tradesCache.delete(k); return null; }));
  return tradesCache.get(k);
};
/* Сделки всех своих кошельков токена одним списком */
async function myTradesOf(key) {
  const parts = await Promise.all(mineIn(key).map((w) => tradesOf(key, w).then((rows) => ({ w, rows }))));
  return { key, failed: parts.length > 0 && parts.every((p) => !p.rows), wallets: parts, list: parts.flatMap(({ w, rows }) => (rows ?? []).filter(isTrade).map((x) => ({ ...x, wallet: w }))) };
}
/* сделки не успели к первой отрисовке (или обновились): после загрузки схема перестраивается */
async function loadMyTrades(key) {
  if (ST.trLoading === key) return;
  ST.trLoading = key;
  const trades = await myTradesOf(key);
  ST.trLoading = null;
  if (ST.key !== key) return; /* пока грузилось, открыли другой токен */
  ST.myTrades = trades;
  render();
}
/* Есть ли что показывать: у своих кошельков позиция или история в этом токене, и после загрузки нашлись покупки или продажи */
function hasTrades() {
  if (!mineIn(ST.key).length || !ST.me?.wallets.some((w) => w.found)) return false;
  const my = ST.myTrades?.key === ST.key ? ST.myTrades : null;
  return !my || my.failed || my.list.length > 0;
}
/* Переключатель «Фигуры / Сделки / Вместе»: только когда есть что показывать */
function tradesBar() {
  const bar = el("div", "lm-tr-bar");
  if (!hasTrades()) return bar;
  const va = getViewAs(), seg = el("div", "lm-bay-seg lm-tr-seg");
  seg.setAttribute("role", "group"); seg.setAttribute("aria-label", "Show");
  seg.title = (va ? va.name + "'s" : "Your") + " buys and sells, placed in the row of the whale whose entry is closest to the price";
  for (const [m, t] of [["fig", "Figures"], ["tr", "Trades"], ["both", "Both"]]) {
    const b = el("button", null, t);
    b.type = "button"; b.setAttribute("aria-pressed", String(ST.trMode === m));
    b.onclick = () => { if (ST.trMode === m) return; ST.trMode = m; try { localStorage.setItem("bay-trades", m); } catch { /* без запоминания */ } render(); };
    seg.appendChild(b);
  }
  bar.appendChild(seg);
  const my = ST.myTrades?.key === ST.key ? ST.myTrades : null;
  if (ST.trMode !== "fig") bar.appendChild(el("span", "lm-tr-note", !my ? "Loading trades…" : my.failed ? "Trades are unavailable for this token" : my.list.length + " trades · hover or tap a row for the dates"));
  return bar;
}
async function showHover(wallet, fig) {
  hideHover();
  const seq = hoverSeq, rows = await tradesOf(ST.key, wallet);
  if (seq !== hoverSeq || !rows || !fig.isConnected) return;
  const { now, fmtPxShort, fmtUsd } = hoverCtx, span = ST.hours * 3_600_000;
  const trades = periodTrades(rows).slice(0, HOVER_MAX_N);
  const title = "Trades in " + hoursTxt(ST.hours) + (trades.length ? ": " + trades.length : " none");
  setExtra(fig, title);
  const list = $(".lm-bay-list");
  const anchors = list ? [...list.querySelectorAll(".lm-bay-row[data-p]:not(.lk-fold)")].map((r) => ({ p: Number(r.dataset.p), y: r.offsetTop + r.offsetHeight / 2 })) : [];
  if (!trades.length || !anchors.length) return;
  const yOf = (p) => {
    if (p >= anchors[0].p) return anchors[0].y;
    for (let i = 0; i < anchors.length - 1; i++) {
      const a = anchors[i], b = anchors[i + 1];
      if (p <= a.p && p >= b.p) return a.y + (b.y - a.y) * (Math.log(a.p / p) / Math.log(a.p / b.p || 1));
    }
    return anchors[anchors.length - 1].y;
  };
  const ys = trades.map((tr) => ({ tr, y: yOf(tr.px) })).sort((a, b) => a.y - b.y);
  const card = list.querySelector(":scope > .lm-lkw");
  for (let i = 0; i < ys.length; i++) {
    if (i && ys[i].y - ys[i - 1].y < STEP) ys[i].y = ys[i - 1].y + STEP;
    if (card && ys[i].y > card.offsetTop - STEP / 2 && ys[i].y < card.offsetTop + card.offsetHeight + STEP / 2) ys[i].y = card.offsetTop + card.offsetHeight + STEP / 2;
  }
  const ov = el("div", "lm-bay-ov"); ov.setAttribute("aria-hidden", "true");
  /* плашка читается как строка колонки сделок: Tokens / Price / Paid/Rcv, плюс время */
  const rowOf = (cls, cells) => { const row = el("div", "lm-bay-tr " + cls); for (const c of cells) row.appendChild(el("span", null, c)); return row; };
  const items = ys.map(({ tr, y }) => {
    /* возраст подписан от настоящего времени, насыщенность плашки — по периоду от asOf (момент ответа сервера) */
    const buy = tr.kind === "buy", f = (now - tr.t) / span;
    const pill = rowOf("lm-tr-" + tr.kind, [(buy ? "+" : "−") + fmtTok(tr.tokens), fmtPxShort(tr.px), fmtUsd(tr.tokens * tr.px), hoverAge(clock() - tr.t)]);
    pill.dataset.lv = String(f < 1 / 72 ? 0 : f < 1 / 3 ? 1 : f < 1 ? 2 : 3);
    ov.appendChild(pill);
    return { pill, y };
  });
  const names = rowOf("lm-bay-tr-hd", ["Tokens", "Price", "Paid/Rcv", "Time"]);
  const upMore = el("div", "lm-bay-tr lm-bay-tr-more"), downMore = el("div", "lm-bay-tr lm-bay-tr-more");
  ov.append(names, upMore, downMore); list.appendChild(ov);
  fadeBay(fig);
  /* по горизонтали — от колонки фигур, чтобы не закрывать цены рядов; если там сама фигура, то правее неё или левее цен. Пузырь фигуры потом обходит плашки сам */
  const place = () => {
    const lr = list.getBoundingClientRect(), cell = list.querySelector(".lm-bay-row[data-p]:not(.lk-fold) > .lm-bay-fish");
    const col = cell ? cell.getBoundingClientRect().left - lr.left : 6;
    ov.classList.remove("is-narrow");
    ov.classList.toggle("is-narrow", list.clientWidth - col - 6 < names.offsetWidth); /* от колонки фигур обычная плашка не влезает — сжатая */
    const w = names.offsetWidth, max = Math.max(6, list.clientWidth - w - 6), home = Math.min(max, col);
    const price = (list.querySelector(".lm-bay-row[data-p]:not(.lk-fold) > .lm-bay-c")?.getBoundingClientRect().left ?? lr.left) - lr.left; /* левее цен — только колонка сделок */
    const fr = fig.getBoundingClientRect(), a = fr.left - lr.left, b = fr.right - lr.left;
    const left = [home, b + 10, price - w - 6].find((v) => v >= 6 && v <= max && (v + w <= a || v >= b)) ?? home;
    for (const n of ov.children) n.style.left = Math.round(left) + "px";
  };
  const layout = () => {
    const lr = list.getBoundingClientRect(), stick = Math.max($(".lm-bay-hd")?.getBoundingClientRect().bottom ?? 0, $(".lm-bay-flt")?.getBoundingClientRect().bottom ?? 0, $(".lm-chg-sticky")?.getBoundingClientRect().bottom ?? 0, $(".lm-bay-head")?.getBoundingClientRect().bottom ?? 0);
    let lo = Math.max(0, stick - lr.top + 6) + STEP, hi = Math.min(lr.height, innerHeight - lr.top - 8); /* STEP сверху — под названия колонок */
    /* карточка связей у края экрана: стопки «ещё» встают перед ней, а не на неё */
    if (card) {
      const top = card.offsetTop, bottom = top + card.offsetHeight, reach = (EDGE_MAX + 1) * STEP;
      if (top < hi && bottom > hi - reach) hi = Math.max(lo, top);
      else if (bottom > lo && top < lo + reach) lo = Math.min(hi, bottom);
    }
    const slotsOf = (n) => Math.min(n, EDGE_MAX) + (n > EDGE_MAX ? 1 : 0);
    let above = [], below = [], su = 0, sd = 0;
    for (let pass = 0; pass < 4; pass++) {
      const lo2 = lo + su * STEP, hi2 = hi - sd * STEP;
      above = items.filter((it) => it.y - 10 < lo2);
      below = items.filter((it) => !above.includes(it) && it.y + 10 > hi2);
      const nu = slotsOf(above.length), nd = slotsOf(below.length);
      if (nu === su && nd === sd) break;
      su = nu; sd = nd;
    }
    for (const it of items) {
      it.pill.style.display = ""; delete it.pill.dataset.arrow;
      if (!above.includes(it) && !below.includes(it)) it.pill.style.top = Math.round(it.y - 10) + "px";
    }
    upMore.style.display = downMore.style.display = "none";
    const stack = (group, more, arrow, atTop) => {
      const shown = atTop ? group.slice(-EDGE_MAX) : group.slice(0, EDGE_MAX), hidden = group.length - shown.length;
      for (const it of group) if (!shown.includes(it)) it.pill.style.display = "none";
      let y = atTop ? lo + 4 : hi - 2 - (shown.length + (hidden > 0 ? 1 : 0)) * STEP;
      const putMore = () => { more.style.display = "flex"; more.textContent = arrow + " more " + hidden; more.style.top = Math.round(y) + "px"; y += STEP; };
      if (hidden > 0 && atTop) putMore();
      for (const it of shown) { it.pill.dataset.arrow = arrow; it.pill.style.top = Math.round(y) + "px"; y += STEP; }
      if (hidden > 0 && !atTop) putMore();
    };
    stack(above, upMore, "↑", true); stack(below, downMore, "↓", false);
    const note = title + (above.length || below.length ? " · off screen" + (above.length ? " ↑" + above.length : "") + (below.length ? " ↓" + below.length : "") : "");
    setExtra(fig, note);
    names.style.top = Math.round(Math.min(...[...ov.children].filter((n) => n !== names && n.style.display !== "none").map((n) => parseFloat(n.style.top))) - STEP) + "px";
    place();
    setExtra(fig, note); /* плашки встали — пузырь перерисовывается в стороне от них */
  };
  let raf = 0;
  const again = () => { if (!raf) raf = requestAnimationFrame(() => { raf = 0; layout(); }); };
  addEventListener("scroll", again, { passive: true }); addEventListener("resize", again);
  hoverOff = () => { removeEventListener("scroll", again); removeEventListener("resize", again); cancelAnimationFrame(raf); };
  layout();
}
/* Телефон: первое касание показывает сделки, второе по той же фигуре открывает окно; касание в другом месте снимает показ */
const tapOff = () => { if (!tapFig) return; const f = tapFig; tapFig = null; hideHover(); setExtra(f, null); hideBayHint(f); };
document.addEventListener("pointerdown", (e) => { if (tapFig && !tapFig.contains(e.target)) tapOff(); }, true);
function wireHover(wallet, fig) {
  fig.addEventListener("pointerenter", (e) => { if (e.pointerType === "mouse") showHover(wallet, fig); });
  fig.addEventListener("pointerleave", (e) => { if (e.pointerType === "mouse") { hideHover(); setExtra(fig, null); } });
  let touch = false;
  fig.addEventListener("pointerdown", (e) => { touch = e.pointerType !== "mouse"; }, true);
  fig.addEventListener("click", (e) => {
    const first = touch && tapFig !== fig;
    touch = false;
    if (!first) { tapOff(); return; }
    e.stopImmediatePropagation(); e.preventDefault();
    tapOff(); tapFig = fig;
    showHover(wallet, fig);
    showBayHint(fig, "Tap again — trades window");
  }, true);
}

/* ── Новые кошельки за период: плашка с числами и метки у фигур ── */
/* группа: ключ, короткое название, граница доли of supply (на узком экране не показывается) */
const groupNames = () => [["whale", "Whales", ", from 1 %"], ["mid", "Mid-size", ", " + FM() + "–1 %"], ["small", "Small", ", under " + FM() + " %"]];
const signed = (v) => (v > 0 ? "+" + v : v < 0 ? "−" + -v : "0");
const IC_WALLET = '<svg class="ic" width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M17 8V5a1 1 0 0 0-1-1H6a2 2 0 0 0 0 4h12a1 1 0 0 1 1 1v3m0 4v3a1 1 0 0 1-1 1H6a2 2 0 0 1-2-2V6"/><path d="M20 12v4h-4a2 2 0 0 1 0-4h4"/></svg>';
const IC_TAG = '<svg class="ic" width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M7.5 7.5h.01"/><path d="M3 6v5.172a2 2 0 0 0 .586 1.414l7.71 7.71a2.41 2.41 0 0 0 3.408 0l5.592-5.592a2.41 2.41 0 0 0 0-3.408l-7.71-7.71A2 2 0 0 0 11.172 3H6a3 3 0 0 0-3 3z"/></svg>';
function iconOf(svg) { const s = el("span"); s.style.display = "inline-flex"; s.innerHTML = svg; return s.firstChild; } // постоянная разметка значка, данных страницы в ней нет
function changesChip(d) {
  const c = d.changes[ST.hours], per = hoursTxt(ST.hours);
  const bar = el("div", "lm-chg-bar"), box = el("div", "lm-chg"), b = el("button", "lm-chip");
  b.type = "button"; b.setAttribute("aria-expanded", String(ST.chgOpen));
  b.title = "Wallets with a balance in " + per + ": was " + c.was + ", now " + c.now + ", +" + c.fresh + " new, −" + c.exited + " exited"; b.setAttribute("aria-label", b.title);
  const arr = el("span", "arr", ST.chgOpen ? "▴" : "▾"); arr.setAttribute("aria-hidden", "true");
  b.append(iconOf(IC_WALLET), el("span", "v", c.was + " → " + c.now), arr);
  const panel = el("div", "lm-chg-panel"); panel.hidden = !ST.chgOpen;
  /* строка читается слева направо: было + новых − вышло ± переходы = стало */
  const table = el("table"), line = (tag, cells, cls) => { const tr = el("tr", cls); for (const v of cells) { const cell = el(tag); cell.append(...[v].flat().map((x) => (x instanceof Node ? x : String(x)))); tr.appendChild(cell); } return tr; };
  table.appendChild(line("th", ["Group", "Was", "New", "Exited", "Moves", "Now"]));
  for (const [k, name, range] of groupNames()) { const g = c.groups[k]; table.appendChild(line("td", [[name, el("span", "lm-chg-range", range)], g.was, signed(g.fresh), signed(-g.exited), signed(g.moved), g.now])); }
  table.appendChild(line("td", ["Total", c.was, signed(c.fresh), signed(-c.exited), "0", c.now], "lm-chg-sum"));
  panel.appendChild(table);
  /* столбец показывает только итог по группе: встречные переходы в нём гасятся, поэтому направления названы отдельно */
  const word = (k) => groupNames().find((g) => g[0] === k)[1].toLowerCase();
  const moves = Object.entries(c.moves).map(([k, n]) => { const [from, to] = k.split(">"); return word(from) + " → " + word(to) + " " + n; });
  panel.append(el("p", null, "Moves between groups: " + (moves.length ? moves.join(", ") : "none") + "."),
    el("p", null, "New: bought " + c.freshBought + ", received by transfer only " + c.freshTransfer + "."),
    el("p", null, "All wallets with a balance above 1000 tokens are counted, excluding pools and the burn address." + (c.unknown ? " Not counted: " + c.unknown + ": the saved 400 operations do not reach the start of the period." : "")));
  b.onclick = () => { ST.chgOpen = !ST.chgOpen; panel.hidden = !ST.chgOpen; b.setAttribute("aria-expanded", String(ST.chgOpen)); arr.textContent = ST.chgOpen ? "▴" : "▾"; };
  bar.appendChild(b); box.appendChild(panel);
  const out = el("div", "lm-chg-sticky"); out.append(bar, box); /* плашки раскрываются внутри закреплённого блока, иначе при прокрутке они остаются выше экрана */
  return out;
}

const NEW_TAG_MIN_W = 44;
const MARK_LABEL = { new: "✦", in: "↑ into Bay ·", whale: "↑ whale ·" };
const MARK_MANY = { new: (n) => "✦ " + n + " new", in: (n) => "↑ " + n + " into Bay", whale: (n) => "↑ " + n + " into whales" };
const markAge = (m) => (m.at != null ? hoverAge(clock() - m.at) : "");
const markText = (m) => (m.kind === "new" ? "New: entered" : m.kind === "whale" ? "Grew into a whale" : "Reached the Bay") + (m.at != null ? " " + markAge(m) + " ago" : "") +
  (m.bought ? " · bought during the period: $" + nf(0).format(m.usd) : m.kind === "new" ? " · received by transfer" : "");
/* появление проигрывается один раз, когда фигура впервые попадает на экран */
const newSeen = new Set();
const newIO = "IntersectionObserver" in window && !matchMedia("(prefers-reduced-motion: reduce)").matches
  ? new IntersectionObserver((list) => { for (const e of list) if (e.isIntersecting) { newIO.unobserve(e.target); newSeen.add(e.target.dataset.key); e.target.classList.replace("lm-bay-nw-pre", "lm-bay-nw-in"); } }, { threshold: 0.6 })
  : null;
function markNew(fig, wallet, m) {
  const small = parseFloat(fig.style.width) < NEW_TAG_MIN_W, key = wallet + "|" + m.kind + "|" + m.at;
  const w = el("span", "lm-bay-nw" + (small ? " lm-bay-nw-s" : "") + (newIO && !newSeen.has(key) ? " lm-bay-nw-pre" : ""));
  w.dataset.key = key; w.dataset.kind = m.kind; if (m.at != null) w.dataset.at = m.at;
  const rise = el("span", "lm-bay-ne"); rise.appendChild(fig); w.appendChild(rise);
  if (!small) w.appendChild(el("b", "lm-bay-nb", (MARK_LABEL[m.kind] + " " + markAge(m)).replace(/ ·? ?$/, "")));
  if (newIO && !newSeen.has(key)) newIO.observe(w);
  return w;
}
/* Одна метка на все мелкие отмеченные фигуры ряда, отдельно по видам: «✦ 18 ч» или «✦ 4 новых · 16 ч – 22 ч» */
function smallTags(box) {
  /* метка считает только фигуры, оставшиеся на экране: скрытые фильтром или режимом «только мои» в счёт не идут, иначе метка висит без фигур */
  const onlyMine = $("#main").classList.contains("lm-only-mine");
  const shown = (w) => { const h = w.closest("[data-fw]"); return !(h && (h.classList.contains("lm-bay-still") || (onlyMine && !h.classList.contains("lm-mine-w")))); };
  const found = [...box.querySelectorAll(".lm-bay-nw-s")].filter(shown);
  for (const kind of ["new", "in", "whale"]) {
    const same = found.filter((w) => w.dataset.kind === kind);
    if (!same.length) continue;
    const times = same.filter((w) => w.dataset.at).map((w) => Number(w.dataset.at));
    const lo = times.length ? hoverAge(clock() - Math.max(...times)) : "", hi = times.length ? hoverAge(clock() - Math.min(...times)) : "";
    const ages = lo === hi ? lo : lo + " – " + hi;
    box.appendChild(el("b", "lm-bay-ng", same.length === 1 ? (MARK_LABEL[kind] + " " + lo).replace(/ ·? ?$/, "") : MARK_MANY[kind](same.length) + (ages ? " · " + ages : "")));
  }
}

/* ── Свежесть данных. Сервер дочитывает сделки сам по таймеру, открытая страница забирает новый расчёт ── */
const POLL_MS = 60_000;
const stamp = (ms) => new Date(ms).toLocaleString("en-US", { day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit" });
let polling = false, pollFailed = false;
/* asOf — текущее время, от него считаются периоды; lastTradeAt — последняя сделка; updatedAt — когда сервер последний раз дочитал сеть */
const hhmm = (ms) => new Date(ms).toLocaleTimeString("en-US", { hour: "2-digit", minute: "2-digit" });
/* дольше этого без обновления — пустой период уже не значит «никто не торговал» */
const STALE_MS = 15 * 60_000;
/* открытая страница пересчитывает периоды и без новых данных, когда они отстали от часов на столько */
const REDRAW_MS = 5 * 60_000;
const dataText = () => {
  const { lastTradeAt, updatedAt } = ST.data, sameDay = updatedAt && lastTradeAt && new Date(updatedAt).toDateString() === new Date(lastTradeAt).toDateString();
  const parts = [], slice = ST.data.slice;
  if (slice) return "Slice: first " + slice.days + " days from launch, until " + stamp(slice.until) + " · not updated, not checked against the chain";
  if (lastTradeAt) parts.push("Last trade " + stamp(lastTradeAt));
  if (updatedAt) parts.push("updated " + (sameDay ? hhmm(updatedAt) : stamp(updatedAt)));
  if (updatedAt && Date.now() - updatedAt > STALE_MS) parts.push("data is out of date: recent trades may be missing");
  if (pollFailed) parts.push("no connection to the server, new data is not loading");
  return parts.join(" · ");
};
async function pollData() {
  const key = ST.key, shown = ST.data;
  if (AT || polling || document.hidden || !shown?.built || shown.key !== key) return;
  polling = true;
  try {
    const data = await api(bayUrl(key));
    pollFailed = false;
    /* пока набирают адрес в поиске, страницу не перестраиваем: данные заберёт следующий опрос */
    const typing = document.activeElement?.closest(".lm-bay-find");
    if ((data.updatedAt !== shown.updatedAt || data.asOf - shown.asOf >= REDRAW_MS) && !typing) {
      const fresh = ST.chartOpen ? await candlesOf(key) : null;
      const traders = await tradersOf(key);
      if (ST.key === key && ST.data === shown) {
        /* период, фильтры, раскрытые стаи, выбранная свеча и место прокрутки остаются; сделки для пилюль и свечи читаются заново */
        ST.traders = traders; ST.data = data; tradesCache.clear(); candleCache.clear(); chartCandles = fresh; chartKey = fresh ? key : null;
        await loadMe(key);
        render();
      }
    }
  } catch (e) {
    pollFailed = true;
  } finally { polling = false; }
  const line = $("#upd");
  if (line) line.textContent = dataText();
}
setInterval(pollData, POLL_MS);
document.addEventListener("visibilitychange", pollData);

/* ── Прошлый срез: жёлтая полоса под шапкой сайта, остаётся на экране при прокрутке ── */
function pastBar() {
  let bar = $("#pastbar");
  if (!bar) {
    bar = el("div"); bar.id = "pastbar"; bar.setAttribute("role", "status");
    $("#main").before(bar);
    document.documentElement.classList.add("bay-past");
    new ResizeObserver(() => document.documentElement.style.setProperty("--past-h", bar.offsetHeight + "px")).observe(bar);
  }
  /* на компьютере всё в одну строку; на узком экране (bay.css) остаются пометка, дата без года и кнопка */
  const date = new Date(AT), off = -date.getTimezoneOffset() / 60;
  const when = (opt) => date.toLocaleString("en-GB", { day: "numeric", hour: "2-digit", minute: "2-digit", ...opt });
  const note = "Labels, circles, links, fee and the wallet window show today's data. Holders, Clusters and Creator show now.";
  const hint = el("small", null, note); hint.title = note;
  const live = el("a"); live.href = ROUTE.url(ST.key); live.setAttribute("aria-label", "Open live Bay");
  live.append(el("span", "wide", "Open live Bay"), el("span", "narrow", "Live →"));
  bar.replaceChildren(el("span", "k", "Past moment"), el("b", "wide", when({ month: "long", year: "numeric" })), el("b", "narrow", when({ month: "short" })),
    el("span", "z", "UTC" + (off >= 0 ? "+" : "−") + Math.abs(off) + " · " + hoverAge(Date.now() - AT) + " ago"), hint, live);
}

/* ── Справка по обозначениям, открывается кнопкой «?» в шапке ── */
const HELP = [
  "Figure size is the share of supply; figures stand in rows by entry price.",
  "A green glow is profit, a dim body is loss. Speed shows trades in the period, a fountain buying, a nose down selling.",
  "Bar under a figure: solid — realized by sales, hatched — open part.",
];
const fmtFee = (r) => +(r * 100).toFixed(2) + "%";
/* Панель комиссии: пример на $100 вместо формул. Свёрнута, пока не нажат чип */
function feePanel(fee) {
  const box = el("div", "lm-help lm-fee"), left = "$" + (100 * (1 - fee.rate)).toFixed(2);
  box.id = "fee"; box.hidden = !ST.feeOpen;
  const ex = el("div", "lm-fee-ex");
  for (const [deal, got] of [["Buy $100", left + " in tokens"], ["Sell $100", left + " to you"]]) ex.append(el("span", null, deal), el("span", null, "→"), el("span", null, got));
  box.append(el("b", null, "Fee " + fmtFee(fee.rate) + " on every trade"), ex,
    el("div", "lm-fee-note", (fee.applied ? "Counted in entry and exit." : "Not yet counted in entry and exit of this token.") + " Gas not included."));
  return box;
}

/* страница с разбором фигурок: ссылка над ними и в панели «?» */
function guideLink(text, title) {
  const a = el("a", "lm-guide", text + " →");
  a.href = "/guide";
  if (title) a.title = title;
  return a;
}

function helpPanel() {
  const box = el("div", "lm-help"), ul = el("ul");
  box.id = "help"; box.hidden = !ST.helpOpen;
  for (const t of HELP) ul.appendChild(el("li", null, t));
  box.append(ul, guideLink("All figures and marks explained"));
  return box;
}

const tagWallet = (wallet, fig) => { fig.dataset.wallet = wallet; return fig; };

/* Связные кошельки под фигурой: направление формой. ◀ пришло (кошелёк получил токены от связного), ▶ ушло (кошелёк отправил связному),
   ◆ оба направления, ◇ контракт-хаб. Слева приходы, справа уходы, между ними разделитель; больше пяти — числами. */
const DOTS_MAX = 5;
function dotted(r, fig) {
  const lk = r.lk;
  if (!lk || !(lk.from + lk.to + lk.both + lk.hubs)) return fig;
  const total = lk.from + lk.to + lk.both;
  const wrap = el("div", "lm-bay-dw");
  wrap.appendChild(fig);
  const row = el("div", "lm-dots"); row.dataset.w = r.wallet; row.setAttribute("role", "button"); row.tabIndex = 0;
  row.title = (total ? "Linked wallets: " + total + ". ◀ received from: " + lk.from + ", ▶ sent to: " + lk.to + ", ◆ both ways: " + lk.both + "." : "No linked wallets.") +
    (lk.hubs ? " ◇ Received from a hub contract: " + lk.hubs + "." : "") + " Click to show the lines.";
  const group = (cls, n, glyphFirst) => {
    const g = el("span", "grp " + cls);
    if (total <= DOTS_MAX) for (let i = 0; i < n; i++) g.appendChild(el("i", "dot " + cls));
    else { const t = el("span", "num", String(n)); const d = el("i", "dot " + cls); if (glyphFirst) g.append(d, t); else g.append(t, d); }
    return g;
  };
  if (lk.from) row.appendChild(group("from", lk.from, true));
  if (lk.both) row.appendChild(group("both", lk.both, true));
  if (lk.from && lk.to) row.appendChild(el("span", "sep"));
  if (lk.to) row.appendChild(group("to", lk.to, false));
  if (lk.hubs) row.appendChild(el("i", "dot hub"));
  row.addEventListener("keydown", (e) => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); row.click(); } });
  wrap.appendChild(row);
  /* кошельки без фигуры на странице (например, посредник): список с копированием адреса, раскрывается кликом по точкам */
  if (r.lkw?.length) {
    const box = el("div", "lm-lkw"); box.hidden = true; box.dataset.w = r.wallet;
    const DIR = { from: "◀ received from", to: "▶ sent to", both: "◆ both ways" };
    for (const [w, dir, tok] of r.lkw) {
      const li = el("div", "lm-lkw-i"); li.dataset.peer = w;
      li.append(el("span", "d", DIR[dir] || dir), copyAddress(w), el("span", "t", fmtTok(tok)));
      const go = el("button", "go", "show"); go.type = "button"; go.title = "Scroll to this wallet's figure on the page";
      go.onclick = () => { if (!goToFigure(w)) { go.textContent = "no figure"; go.disabled = true; } };
      li.appendChild(go);
      box.appendChild(li);
    }
    wrap.appendChild(box);
    /* точек не больше пяти: каждая соответствует своему кошельку из списка (тот же порядок), клик по ней ведёт к его фигуре */
    if (total <= DOTS_MAX) row.querySelectorAll("i.dot:not(.hub)").forEach((d, i) => { if (r.lkw[i]) d.dataset.peer = r.lkw[i][0]; });
  }
  return wrap;
}

const unfoldRow = (f) => { f.closest(".lk-fold")?.classList.remove("lk-fold"); f.closest(".lk-hid")?.classList.remove("lk-hid"); };
/* нижний край прилипшей шапки списка: выше него фигуру не видно */
const stickyBottom = () => { const h = $(".lm-bay-head"); return h ? (parseFloat(getComputedStyle(h).top) || 0) + h.offsetHeight : 0; };

/* кошельки с фигурой в списке связей идут первыми; у кошелька без фигуры кнопки «show» нет (visibility, чтобы суммы остались на одной линии) */
function hideDeadShow(root) {
  const drawn = new Set([...root.querySelectorAll(".bay-fig[data-wallet]")].map((f) => f.dataset.wallet));
  for (const li of root.querySelectorAll(".lm-lkw-i")) {
    if (drawn.has(li.dataset.peer)) continue;
    li.querySelector("button.go").style.visibility = "hidden";
    li.parentElement.appendChild(li); // в конец списка, взаимный порядок сохраняется
  }
}

/* прокрутка к фигуре кошелька и краткая подсветка; false, если такой фигуры на странице нет */
function goToFigure(w) {
  const f = [...document.querySelectorAll(".bay-fig[data-wallet]")].find((x) => x.dataset.wallet === w);
  if (!f) return false;
  unfoldRow(f);
  const r = f.getBoundingClientRect();
  /* уже на экране (связанные ряды подтянуты друг к другу) — не уводим прокруткой выбранную фигуру */
  if (r.top < stickyBottom() || r.bottom > innerHeight) f.scrollIntoView({ block: "center", behavior: "smooth" });
  f.classList.add("lk-rel"); setTimeout(() => f.classList.remove("lk-rel"), 2500);
  return true;
}
/* Клик по точке связного кошелька ведёт к его фигуре. Слушатель на документе: фигуры вне основного списка (механические хищники и др.) в нём не лежат */
document.addEventListener("click", (e) => {
  const peer = e.target.closest?.("i.dot")?.dataset.peer;
  if (peer) setTimeout(() => goToFigure(peer), 600); // после переезда рядов
  /* вне основного списка стрелки не рисуются, но список кошельков открывается так же */
  const dots = e.target.closest?.(".lm-dots");
  if (dots && !dots.closest(".lm-bay-list")) { const box = dots.parentElement.querySelector(".lm-lkw"); if (box) box.hidden = !box.hidden; }
});
/* Связные кошельки: после клика по точкам под фигурой подсвечиваются те, с кем был обмен переводами вне пула, и рисуются стрелки
   от отправителя к получателю: синяя — приход к выбранной фигуре, серая — уход от неё. */
function wireLinks(list, links, rows) {
  const adj = new Map(), byPair = new Map();
  for (const [a, b, tok, n] of links) {
    (adj.get(a) ?? adj.set(a, new Set()).get(a)).add(b); (adj.get(b) ?? adj.set(b, new Set()).get(b)).add(a);
    byPair.set(a + ">" + b, { tok, n });
  }
  const NS = "http://www.w3.org/2000/svg";
  const svg = document.createElementNS(NS, "svg");
  svg.setAttribute("class", "lm-links"); list.appendChild(svg);
  const figs = new Map();
  list.querySelectorAll(".bay-fig[data-wallet]").forEach((f) => figs.set(f.dataset.wallet, f));
  const defs = () => {
    const d = document.createElementNS(NS, "defs");
    for (const [id, color] of [["ar-in", "#378ADD"], ["ar-out", "#888780"]]) {
      const m = document.createElementNS(NS, "marker");
      for (const [k, v] of Object.entries({ id, viewBox: "0 0 10 10", refX: "9", refY: "5", markerWidth: "8", markerHeight: "8", orient: "auto-start-reverse" })) m.setAttribute(k, v);
      const p = document.createElementNS(NS, "path"); p.setAttribute("d", "M0,0 L10,5 L0,10 z"); p.setAttribute("fill", color); m.appendChild(p); d.appendChild(m);
    }
    return d;
  };
  const clear = () => { svg.replaceChildren(); list.classList.remove("lk-dim"); list.querySelectorAll(".lk-self,.lk-rel,.hv-self,.hv-rel").forEach((f) => f.classList.remove("lk-self", "lk-rel", "hv-self", "hv-rel")); };
  const geom = (f, lr) => { const r = f.getBoundingClientRect(); return { x: r.left + r.width / 2 - lr.left, y: r.top + r.height / 2 - lr.top, rad: Math.min(r.width, r.height) / 2 + 4 }; };
  /* Отрезок от центра a к центру b, укороченный на радиусы фигур, со сдвигом вбок, чтобы встречные стрелки не сливались. */
  const seg = (a, b, shift) => {
    const dx = b.x - a.x, dy = b.y - a.y, len = Math.hypot(dx, dy) || 1, ux = dx / len, uy = dy / len, nx = -uy * shift, ny = ux * shift;
    return [a.x + ux * a.rad + nx, a.y + uy * a.rad + ny, b.x - ux * b.rad + nx, b.y - uy * b.rad + ny];
  };
  /* thin — линии при наведении: 1px и сумма перевода посередине; закреплённые кликом остаются толстыми и без подписей */
  const arrow = (a, b, color, marker, shift, thin, tok) => {
    const [x1, y1, x2, y2] = seg(a, b, shift);
    const ln = document.createElementNS(NS, "line");
    for (const [k, v] of Object.entries({ x1, y1, x2, y2, stroke: color, "stroke-width": thin ? 1 : 1.6, opacity: thin ? 0.8 : 0.9, "marker-end": "url(#" + marker + ")" })) ln.setAttribute(k, v);
    svg.appendChild(ln);
    if (thin && tok != null) {
      const t = document.createElementNS(NS, "text");
      for (const [k, v] of Object.entries({ x: (x1 + x2) / 2, y: (y1 + y2) / 2 - 3, "text-anchor": "middle", "class": "lk-amt", fill: color === "#378ADD" ? "#185FA5" : "#5F5E5A" })) t.setAttribute(k, v);
      t.textContent = fmtTok(tok); svg.appendChild(t);
    }
  };
  const mark = (w, thin) => {
    clear();
    const me = figs.get(w), rel = adj.get(w);
    if (!me || !rel) return;
    const [cSelf, cRel] = thin ? ["hv-self", "hv-rel"] : ["lk-self", "lk-rel"];
    me.classList.add(cSelf);
    if (thin) list.classList.add("lk-dim");
    const lr = list.getBoundingClientRect(), a = geom(me, lr);
    svg.setAttribute("width", lr.width); svg.setAttribute("height", lr.height);
    svg.appendChild(defs());
    for (const o of rel) {
      const f = figs.get(o); if (!f) continue;
      f.classList.add(cRel);
      const b = geom(f, lr), out = byPair.has(w + ">" + o), inn = byPair.has(o + ">" + w), both = out && inn;
      if (out) arrow(a, b, "#888780", "ar-out", both ? 3 : 0, thin, byPair.get(w + ">" + o).tok);
      if (inn) arrow(b, a, "#378ADD", "ar-in", both ? 3 : 0, thin, byPair.get(o + ">" + w).tok);
    }
  };
  const linkedFigs = (w) => [...(adj.get(w) ?? [])].map((o) => figs.get(o)).filter(Boolean);
  /* При закреплённых стрелках ряды без связанных фигур сворачиваются в полоски: связанные оказываются рядом, порядок по цене входа сохраняется. */
  const fold = (w) => {
    parkCards(); // открытая карточка стоит между рядами и разорвала бы полосу свёрнутых
    list.querySelectorAll(".lm-fold").forEach((b) => b.remove());
    list.querySelectorAll(".lk-fold").forEach((r) => r.classList.remove("lk-fold"));
    showAll();
    const me = figs.get(w), rel = linkedFigs(w);
    if (!me || !rel.length) return;
    const keep = new Set([me, ...rel].map((f) => f.closest(".lm-bay-row")));
    let run = [], n = 0;
    const flush = () => {
      if (!run.length) return;
      const rows = run, key = n++;
      run = [];
      if (ST.unfold.has(key)) return;
      rows.forEach((r) => r.classList.add("lk-fold"));
      const b = el("button", "lm-fold", "⋯ " + rows.length + (rows.length === 1 ? " row" : " rows") + " hidden · show"); b.type = "button";
      b.onclick = (e) => {
        e.stopPropagation(); ST.unfold.add(key); clear();
        morph(() => keepInPlace(figs.get(ST.pin), () => { rows.forEach((r) => r.classList.remove("lk-fold")); b.remove(); }), 260, () => draw(ST.pin));
      };
      list.insertBefore(b, rows[0]);
    };
    onlyLinked(new Set([me, ...rel]), keep);
    for (const c of [...list.children]) {
      if (c.classList.contains("lm-bay-row") && !c.classList.contains("lm-bay-head") && !keep.has(c)) run.push(c); else flush();
    }
    flush();
  };
  /* в оставшихся рядах видны только выбранная и связанные фигуры. Соседи скрыты, в ряду остаётся «+N hidden · show»: иначе сумму ряда
     примут за деньги одной оставшейся фигуры. Колонка «зашли и вышли» без связанных фигур на это время сужается. */
  const passOpen = list.classList.contains("pc-open");
  const showAll = () => {
    list.querySelectorAll(".lm-hid").forEach((b) => b.remove());
    list.querySelectorAll(".lk-hid").forEach((c) => c.classList.remove("lk-hid"));
    list.classList.toggle("pc-open", passOpen);
  };
  const onlyLinked = (show, keep) => {
    if (passOpen && ![...show].some((f) => f.closest(".lm-bay-pc"))) list.classList.remove("pc-open");
    [...list.querySelectorAll(":scope > .lm-bay-row:not(.lm-bay-head)")].forEach((row, i) => {
      const key = "row:" + i;
      if (!keep.has(row) || ST.unfold.has(key)) return;
      let n = 0;
      const hidden = [...row.querySelectorAll(".lm-bay-fish > *")].filter((c) => {
        const inside = [...(c.matches(".bay-fig") ? [c] : c.querySelectorAll(".bay-fig"))];
        if (inside.some((f) => show.has(f))) return false;
        if (c.offsetParent) n += inside.length;
        return true;
      });
      hidden.forEach((c) => c.classList.add("lk-hid"));
      const box = row.querySelector(":scope > .lm-bay-fish");
      if (!n || !box) return;
      const b = el("button", "lm-hid", "+" + n + " hidden · show"); b.type = "button";
      b.onclick = (e) => {
        e.stopPropagation(); ST.unfold.add(key); clear();
        morph(() => keepInPlace(figs.get(ST.pin), () => { hidden.forEach((c) => c.classList.remove("lk-hid")); b.remove(); }), 260, () => draw(ST.pin));
      };
      box.appendChild(b);
    });
  };
  /* карточка связей стоит отдельной полосой сразу под рядом выбранной фигуры: фигуры и плашки сделок не закрывает.
     Закрытая карточка возвращается к своей фигуре. */
  const parkCards = () => list.querySelectorAll(":scope > .lm-lkw").forEach((b) => { b.hidden = true; b.home.appendChild(b); });
  /* пока открыты связи, колонка сделок убрана: фигурам нужна ширина, иначе ряд встаёт столбиком и связанные ряды уезжают за экран */
  const trades = ["lm-tr-on", "lm-tr-only"].filter((c) => list.classList.contains(c));
  const tradeColumn = (show) => { for (const c of trades) list.classList.toggle(c, show); list.classList.toggle("lk-notr", !show && trades.length > 0); };
  const showList = () => {
    parkCards();
    let open = null;
    list.querySelectorAll(".lm-lkw").forEach((b) => { b.hidden = !ST.pin || b.dataset.w !== ST.pin; if (!b.hidden) open = b; });
    list.querySelectorAll(".bay-fig.lm-card").forEach((f) => f.classList.remove("lm-card"));
    const fig = figs.get(ST.pin);
    tradeColumn(!(open && fig));
    if (!open || !fig) return;
    fig.classList.add("lm-card"); hideBayHint(fig); fillCard(open, fig, ST.pin);
    open.home = open.parentElement;
    fig.closest(".lm-bay-row").after(open);
  };
  /* перестроить список так, чтобы опорный элемент остался на том же месте экрана */
  const keepInPlace = (anchor, fn) => {
    const top = anchor?.getBoundingClientRect().top;
    fn();
    if (anchor) scrollBy({ top: anchor.getBoundingClientRect().top - top, behavior: "instant" });
  };
  /* если выбранная и связанные фигуры помещаются на экран все разом — доводим прокрутку */
  const bringIntoView = (w) => {
    const card = list.querySelector(":scope > .lm-lkw"), me = figs.get(w);
    const span = (els) => { const r = els.filter(Boolean).map((f) => f.getBoundingClientRect()); return [Math.min(...r.map((x) => x.top)), Math.max(...r.map((x) => x.bottom))]; };
    if (!me) return;
    const lo = stickyBottom() + 8, hi = innerHeight - 8;
    let [top, bottom] = span([me, card, ...linkedFigs(w)]);
    if (bottom - top > hi - lo) [top, bottom] = span([me, card]); // все сразу не помещаются — хотя бы фигура и её карточка
    const d = top < lo ? top - lo : bottom > hi ? Math.min(bottom - hi, top - lo) : 0;
    if (d) scrollBy({ top: d, behavior: "instant" });
  };
  /* Переезд: fn меняет список сразу, а видимые части плавно едут с прежних мест на экране на новые. Без него свёрнутые ряды исчезают рывком
     и непонятно, что произошло. Новые части проявляются (полоски — с подсветкой, карточка раскрывается), стрелки рисуются в done, когда всё встало.
     При «уменьшить движение» всё переключается мгновенно. */
  const calm = matchMedia("(prefers-reduced-motion: reduce)");
  let anims = [];
  const parts = () => [...list.children].filter((c) => !c.matches("svg, .lm-bay-head, .lm-bay-ov") && c.offsetParent);
  const spot = (c, row) => { const r = c.getBoundingClientRect(), o = row.getBoundingClientRect(); return c.offsetParent ? { x: r.left - o.left, y: r.top - o.top } : null; };
  const spots = () => new Map(parts().flatMap((row) => [...row.querySelectorAll(".lm-bay-fish > *")].map((c) => [c, spot(c, row)])));
  const morph = (fn, ms, done) => {
    const old = calm.matches ? null : new Map(parts().map((c) => [c, c.getBoundingClientRect().top])), oldSpots = old && spots();
    anims.forEach((a) => a.cancel()); anims = [];
    fn();
    if (!old) return done();
    const settled = []; // done ждёт конца самого переезда, а не таймера: на тяжёлой странице анимация стартует позже, и стрелки вставали мимо фигур
    const run = (c, frames, opts, glow) => { const a = c.animate(frames, { fill: "backwards", ...opts }); anims.push(a); if (!glow) settled.push(a.finished); };
    const easing = "cubic-bezier(.2,.7,.2,1)";
    for (const [c, now] of spots()) {
      if (!now) continue;
      const was = oldSpots.get(c), top = c.getBoundingClientRect().top;
      if (top > innerHeight + 200 || top < -200) continue; // за экраном двигать незачем
      if (!was) run(c, [{ opacity: 0 }, { opacity: 1 }], { duration: ms });
      else if (Math.abs(was.x - now.x) > 1 || Math.abs(was.y - now.y) > 1) run(c, [{ translate: (was.x - now.x) + "px " + (was.y - now.y) + "px" }, { translate: "none" }], { duration: ms, easing });
    }
    for (const c of parts()) {
      const was = old.get(c);
      if (was !== undefined) {
        const d = Math.max(-innerHeight, Math.min(innerHeight, was - c.getBoundingClientRect().top)); // издалека — из-за края экрана, а не через всю страницу
        if (Math.abs(d) > 1) run(c, [{ transform: "translateY(" + d + "px)" }, { transform: "none" }], { duration: ms, easing });
      } else if (c.classList.contains("lm-lkw")) {
        run(c, [{ clipPath: "inset(0 0 100% 0)", opacity: 0 }, { clipPath: "inset(0 0 0 0)", opacity: 1 }], { duration: 220, delay: ms * 0.6 });
      } else if (c.classList.contains("lm-fold")) {
        const hi = "color-mix(in srgb, var(--accent) 18%, transparent)";
        run(c, [{ opacity: 0, background: hi }, { opacity: 1, background: hi, offset: 0.5 }, { opacity: 1, background: "transparent" }], { duration: ms + 500 }, true); // подсветка гаснет дольше, стрелки её не ждут
      } else run(c, [{ opacity: 0 }, { opacity: 1 }], { duration: ms });
    }
    Promise.all(settled).then(done, () => {}); // отменённый переезд ничего не рисует: это сделает следующий
  };
  const draw = (w) => {
    if (!w || ST.pin !== w) return;
    mark(w);
    if (!calm.matches) svg.animate([{ opacity: 0 }, { opacity: 1 }], { duration: 160 });
  };
  /* Клик по точкам закрепляет стрелки этой фигуры; повторный клик или клик по фону списка снимает. */
  list.addEventListener("click", (e) => {
    const dots = e.target.closest(".lm-dots");
    if (e.target.closest(".lm-lkw")) return;
    if (!dots && e.target.closest(".bay-fig")) return;
    pinTo(dots && ST.pin !== dots.dataset.w ? dots.dataset.w : null, dots?.dataset.w);
  });
  const pinTo = (pin, from) => {
    const anchor = figs.get(from ?? ST.pin);
    ST.pin = pin; ST.unfold = new Set();
    clear();
    morph(() => { keepInPlace(anchor, () => { fold(pin); showList(); }); if (pin) bringIntoView(pin); }, pin ? 320 : 220, () => draw(pin));
  };
  /* Мышью по фигуре со связями: один клик — окно сделок, двойной — стрелки. Есть ли второй клик, на первом не известно, поэтому окно
     открывается с паузой; у фигур без связей и на телефоне всё как было. Повторённый после паузы клик идёт с detail 0 и сюда не попадает. */
  let waiting = 0;
  const linked = (e) => { const f = e.target.closest?.(".bay-fig[data-wallet]"); return f && (adj.has(f.dataset.wallet) || f.closest(".lm-bay-dw")) ? f : null; }; /* связи есть у тех, под кем точки */
  let byMouse = false;
  list.addEventListener("pointerdown", (e) => { byMouse = e.pointerType === "mouse"; }, true);
  list.addEventListener("mousedown", (e) => { if (e.detail > 1 && linked(e)) e.preventDefault(); }); /* двойной клик не выделяет текст ряда */
  list.addEventListener("click", (e) => {
    const fig = byMouse && e.detail > 0 && linked(e);
    if (!fig) return;
    e.stopPropagation(); e.preventDefault();
    clearTimeout(waiting);
    if (e.detail === 1) { waiting = setTimeout(() => { if (fig.isConnected) fig.click(); }, 250); return; }
    if (e.detail !== 2) return;
    const w = fig.dataset.wallet;
    hideHover(); hideBayHint(fig);
    pinTo(ST.pin !== w ? w : null, w);
  }, true);
  /* Наведение мышью на фигуру рисует её связи тонкими линиями, остальные фигуры бледнеют. Закреплённые кликом стрелки важнее: пока они есть, наведение их не трогает. */
  let hov = null;
  list.addEventListener("pointerover", (e) => {
    if (e.pointerType !== "mouse" || ST.pin) return;
    const w = e.target.closest?.(".bay-fig[data-wallet]")?.dataset.wallet;
    if (!w || w === hov) return;
    hov = w; if (adj.has(w)) mark(w, true); else clear();
  });
  list.addEventListener("pointerout", (e) => {
    if (e.pointerType !== "mouse" || !hov || ST.pin) return;
    const to = e.relatedTarget?.closest?.(".bay-fig[data-wallet]");
    if (to && to.dataset.wallet === hov) return;
    hov = null; clear();
  });
  /* сворачиваем сразу, до возврата прокрутки в render(); стрелки — после раскладки */
  if (ST.pin) { fold(ST.pin); showList(); requestAnimationFrame(() => mark(ST.pin)); }
}

function render() {
  FMIN = ST.data.fishMinPct ?? 0.1;
  const d = ST.data, main = $("#main"), y0 = scrollY; /* перестройка схлопывает страницу и сбивает прокрутку: место возвращается в конце */
  tapOff(); hideHover();
  main.textContent = ""; bayN = 0; findReg = [];
  main.classList.toggle("lm-bar-on", !!ST.chartBar);
  main.classList.toggle("lm-only-mine", ST.onlyMine && !!ST.me?.wallets.some((w) => w.found && w.remaining > 0.001));
  figureActsMap.clear(); walletBaseHidden.clear();
  for (const x of d.passers?.[ST.hours] || []) figureActsMap.set(x.wallet, x.acts);
  for (const g of d.ghosts?.[ST.hours] || []) figureActsMap.set(g.wallet, g.acts ?? []);
  for (const r of d.rows) figureActsMap.set(r.wallet, r.acts);
  const hd = el("div", "lm-bay-hd");
  const info = ST.list.find((t) => t.key === ST.key), title = el("h2", null, "Bay " + d.symbol);
  hd.appendChild(info ? window.tokenId(info, title) : title);
  if (info) document.title = AT ? d.symbol + " " + stamp(AT) + " · Bay" : "Bay " + d.symbol + " — " + window.tokenChainName(info.chain);
  if (AT) pastBar();
  if (d.built) {
    const seg = el("div", "lm-bay-seg");
    seg.setAttribute("role", "group"); seg.setAttribute("aria-label", "Period");
    seg.title = "The period over which trades determine figure movement. Each token has its own";
    for (const [h, t] of PERIODS) {
      const b = el("button", null, t);
      b.type = "button"; b.setAttribute("aria-pressed", String(ST.hours === h));
      b.onclick = () => { if (ST.hours === h) return; ST.hours = h; ST.chartBar = null; saveHours(ST.key, h); render(); };
      seg.appendChild(b);
    }
    hd.appendChild(seg);
  }
  /* кнопка ценового графика */
  if (d.built) {
    const chartBtn = el("button", "lm-chart-btn lm-graph-btn");
    chartBtn.type = "button";
    chartBtn.setAttribute("aria-pressed", String(ST.chartOpen));
    chartBtn.setAttribute("aria-label", "Price chart");
    chartBtn.title = "Show / hide the price chart";
    chartBtn.innerHTML = '<svg width="16" height="16" viewBox="0 0 16 16" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><g class="up"><line x1="3" y1="1" x2="3" y2="3"/><rect x="1.5" y="3" width="3" height="5"/><line x1="3" y1="8" x2="3" y2="11"/></g><g class="dn"><line x1="8" y1="2" x2="8" y2="4"/><rect x="6.5" y="4" width="3" height="6"/><line x1="8" y1="10" x2="8" y2="13"/></g><g class="up"><line x1="13" y1="0.5" x2="13" y2="2.5"/><rect x="11.5" y="2.5" width="3" height="7"/><line x1="13" y1="9.5" x2="13" y2="12"/></g></svg>';
    chartBtn.onclick = async () => {
      ST.chartOpen = !ST.chartOpen;
      if (!ST.chartOpen) { ST.chartBar = null; render(); return; }
      if (chartKey !== ST.key) {
        chartBtn.disabled = true;
        try { chartCandles = await candlesOf(ST.key); chartKey = ST.key; }
        finally { chartBtn.disabled = false; }
      }
      render();
    };
    const helpBtn = el("button", "lm-chart-btn lm-help-btn", "?");
    helpBtn.type = "button"; helpBtn.title = "What the figures mean";
    helpBtn.setAttribute("aria-label", "Key to the symbols"); helpBtn.setAttribute("aria-controls", "help");
    const pressed = () => { helpBtn.setAttribute("aria-expanded", String(ST.helpOpen)); helpBtn.setAttribute("aria-pressed", String(ST.helpOpen)); };
    pressed();
    helpBtn.onclick = () => { ST.helpOpen = !ST.helpOpen; $("#help").hidden = !ST.helpOpen; pressed(); };
    const tools = el("span", "lm-hd-tools");
    /* комиссия хука: чип со ставкой, по клику раскрывается панель с пояснением; у токена без комиссии чипа нет */
    if (d.fee) {
      const fb = el("button", "lm-chart-btn lm-fee-btn", fmtFee(d.fee.rate));
      fb.type = "button"; fb.title = "Trading fee of this token";
      fb.setAttribute("aria-label", "Trading fee " + fmtFee(d.fee.rate)); fb.setAttribute("aria-controls", "fee");
      const fp = () => { fb.setAttribute("aria-expanded", String(ST.feeOpen)); fb.setAttribute("aria-pressed", String(ST.feeOpen)); };
      fp();
      fb.onclick = () => { ST.feeOpen = !ST.feeOpen; $("#fee").hidden = !ST.feeOpen; fp(); };
      tools.appendChild(fb);
    }
    tools.append(chartBtn, helpBtn);
    hd.appendChild(tools);
  }
  main.appendChild(hd);
  { const setH = () => main.style.setProperty("--hd-h", hd.offsetHeight + "px"); setH(); new ResizeObserver(setH).observe(hd); }
  if (d.built) main.appendChild(helpPanel());
  if (d.built && d.fee) main.appendChild(feePanel(d.fee));
  if (ST.chartOpen && chartCandles) {
    const panel = el("div", "lm-chart-panel");
    main.appendChild(panel);
    renderChart(panel, chartCandles, ST.hours);
  }
  if (!d.built) { main.appendChild(el("p", "err", "No data built: npm run build")); return; }
  const sup = d.supply, rate = d.price;
  const now = d.asOf;
  const act = activity(d.rows, ST.hours, now);
  /* период отсчитывается от времени сервера (asOf), а не от часов компьютера */
  const dataLine = el("div", "upd", dataText()); dataLine.id = "upd"; dataLine.setAttribute("role", "status");
  if (!AT) main.appendChild(dataLine);
  const allRows = d.rows.map((r) => ({ ...r, pct: r.remaining / sup * 100, peakPct: r.peak / sup * 100, e: r.entry > 0 ? r.entry : null }));
  /* контракты (хранилища запуска, пулы) и адреса с вашей меткой «Exchange or service» не трейдеры: фигурами не рисуются, в медианы и счётчики не входят, видны отдельной строкой */
  const isSvc = (r) => !isMine(r.wallet) && (r.svc || (ST.labels?.signedIn && shownLabel(ST.labels, r.wallet, ST.key)?.category === "service"));
  const svcRows = allRows.filter(isSvc).sort((a, b) => b.pct - a.pct);
  const enriched = allRows.filter((r) => !isSvc(r));
  const ws = enriched.filter((r) => r.pct >= 1 && r.e).sort((a, b) => b.e - a.e);
  /* extra — свой кошелёк меньше 0,1 %: рыбка или дрон, в медианы и счётчик «без цены входа» не входит */
  const fish = enriched.filter((r) => r.pct < 1 && (r.pct >= FMIN || r.extra) && r.e);
  const mechs = enriched.filter((r) => !r.e && (r.pct >= FMIN || r.extra || (r.peakPct >= 1 && r.buys === 0)));
  const unit = ST.unit, fmtE = (p) => (unit === "cap" ? fmtCap(p * sup) : price(p));
  /* Расстояние от рынка до цены входа: «+14», «−7», у самого рынка с десятой */
  const distTxt = (p) => {
    if (!(rate > 0) || !(p > 0)) return null;
    const x = (p / rate - 1) * 100, a = Math.abs(x) >= 10 ? Math.round(Math.abs(x)) : Math.round(Math.abs(x) * 10) / 10;
    return (a > 0 ? (x > 0 ? "+" : "−") : "") + a.toLocaleString("en-US", { maximumFractionDigits: 1 });
  };
  const entryCell = (e, prefix, note) => {
    const c = el("div", "lm-bay-c", (prefix || "") + fmtE(e));
    const dist = note ? null : distTxt(e);
    if (note) c.appendChild(el("small", null, note));
    else if (dist != null) { const sm = el("small", null, dist + " % "); sm.appendChild(el("span", "lm-bay-tm", "vs market")); c.appendChild(sm); }
    return c;
  };
  /* «В ряду»: кит и вся его стая в долларах по цене сейчас, под суммой токены. Раскладка — в подсказке. */
  const rowCell = (whale, flk) => {
    const wTok = whale ? whale.remaining : 0, fTok = flk.reduce((a, f) => a + f.remaining, 0), tok = wTok + fTok;
    const c = el("div", "lm-bay-c lm-bay-r");
    const money = rate > 0 ? fmtCap(tok * rate) : null;
    if (money != null) { c.appendChild(document.createTextNode(money)); c.appendChild(el("small", null, fmtTok(tok))); } else c.textContent = fmtTok(tok);
    c.title = "In row " + (money != null ? money + " at current price, " : "") + fmtTok(tok) + " tokens (" + pct2(tok / sup * 100) + " of supply)" +
      (whale ? ": whale " + fmtTok(wTok) + (flk.length ? " and flock (" + flk.length + ") " + fmtTok(fTok) : "") : "");
    return c;
  };
  const openOf = (r) => (r.priced > 0 && rate > 0 ? r.priced * rate - r.cost : null);

  hoverCtx = { now, fmtE };
  const since = now - ST.hours * 3_600_000;
  const tally = { buy: 0, sell: 0, move: 0, same: 0 };
  /* на кнопках фильтра киты и все остальные считаются порознь; dolphins и noPrice — из кого состоят остальные, для подсказки */
  const whales = { buy: 0, sell: 0, move: 0, same: 0 }, dolphins = { ...whales }, noPrice = { ...whales };
  const states = new Map();
  const classify = (r, kind) => {
    const st = stateOf(r, kind, act.get(r.wallet), since); states.set(r.wallet, st); tally[st]++;
    if (kind === "whale") whales[st]++; else if (kind === "mech") noPrice[st]++; else if (r.peakPct >= 1) dolphins[st]++;
  };
  for (const r of ws) classify(r, "whale");
  for (const r of fish) classify(r, "fish");
  for (const r of mechs) classify(r, "mech");
  /* ушедшие: продажи включаются кнопкой «Продают», переводы кнопкой «В движении»; в медианы, стаи «В ряду» и числа китов и средних не входят */
  const ghosts = (d.ghosts?.[ST.hours] || []).map((g) => ({ ...g, e: g.entry > 0 ? g.entry : null, pct: g.before / sup * 100 }));
  /* зашли и вышли внутри периода: четвёртая колонка лесенки (по умолчанию свёрнута), место по средней цене покупок за период, размер по наибольшему остатку */
  const passers = (d.passers?.[ST.hours] || []).map((x) => ({ wallet: x.wallet, pass: true, e: x.entry > 0 ? x.entry : null, entry: x.entry, before: x.peak, peak: x.peak, pct: x.peak / sup * 100, why: x.sold > 0 ? "sold" : "moved", full: x.left <= 0.5,
    at: x.leftAt, enteredAt: x.enteredAt, left: x.left, bought: x.bought, boughtUsd: x.boughtUsd, sold: x.sold, soldUsd: x.soldUsd, pl: x.pl, soldPx: x.sold > 0 && x.soldUsd > 0 ? x.soldUsd / x.sold : null,
    moved: x.moved, realized: x.realized, realizedPartial: x.realizedPartial, acts: x.acts, kind: x.entry > 0 ? "avg" : "none" }));
  const goneN = { buy: 0, sell: 0, move: 0, same: 0 };
  for (const g of ghosts) { const st = g.why === "sold" ? "sell" : "move"; states.set(g.wallet, st); tally[st]++; goneN[st]++; if (g.pct >= 1) whales[st]++; }
  const passN = { buy: 0, sell: 0, move: 0, same: 0 };
  for (const g of passers) { const st = g.why === "sold" ? "sell" : "move"; states.set(g.wallet, st); tally[st]++; passN[st]++; if (g.pct >= 1) whales[st]++; }
  /* результат продаж за период у тех, кто посчитан в «Продают»: прибыль одних и убыток других порознь */
  const exit = { up: 0, down: 0 };
  const addExit = (wallet, v) => { if (states.get(wallet) === "sell" && v) exit[v > 0 ? "up" : "down"] += Math.abs(v); };
  for (const r of [...ws, ...fish, ...mechs]) addExit(r.wallet, r.pl?.[ST.hours]);
  for (const g of [...ghosts, ...passers]) addExit(g.wallet, g.pl);
  /* скрытая фильтром фигура остаётся на месте: схема не сдвигается */
  /* скрыта ли фигура кошелька фильтром движения или выбранной свечой: кнопки «ещё N» считают только оставшиеся на экране */
  const offFlt = (r, pass) => (!pass && !ST.flt[states.get(r.wallet)]) || !activeInBar(r.wallet); /* pass: колонка «зашли и вышли» кнопками фильтра не скрывается */
  /* под своей рыбой — название кошелька из My wallets: обёртка общая, чтобы фильтр прятал и название */
  const named = (node, wallet) => {
    const name = isMine(wallet) && ST.mine.get(wallet);
    if (!name) return node;
    const box = el("div", "lm-mine-named"), cap = el("span", "lm-mine-name", name), fig = node.classList.contains("bay-fig") ? node : node.querySelector(".bay-fig");
    cap.title = name; cap.style.maxWidth = Math.max(parseFloat(fig?.style.width) || 0, 84) + "px";
    box.append(node, cap);
    return box;
  };
  const filtered = (inner, r, pass) => {
    const node = named(inner, r.wallet);
    const baseHidden = !pass && !ST.flt[states.get(r.wallet)];
    walletBaseHidden.set(r.wallet, baseHidden);
    node.dataset.fw = r.wallet;
    if (isMine(r.wallet)) node.classList.add("lm-mine-w");
    if (baseHidden || !activeInBar(r.wallet)) node.classList.add("lm-bay-still");
    /* рябь вокруг фигуры, пока кнопка фильтра её считает (bay.css, data-rip): цвет по направлению, размер круга от размера фигуры; у фигур «без изменений» ряби нет */
    const fig = node.classList.contains("bay-fig") ? node : node.querySelector(".bay-fig"), st = states.get(r.wallet);
    if (fig && st && st !== "same") { fig.dataset.rip = st; fig.style.setProperty("--rd", Math.round(Math.min(120, Math.max(30, Math.max(parseFloat(fig.style.width) || 0, parseFloat(fig.style.height) || 0) * 1.1))) + "px"); }
    return node;
  };

  main.appendChild(changesChip(d));
  { const bar = main.querySelector(".lm-chg-sticky"), setB = () => main.style.setProperty("--bar-h", bar.offsetHeight + "px"); setB(); new ResizeObserver(setB).observe(bar); }
  /* балансы своих кошельков известны только на сейчас; есть позиция или история — всё своё стоит в шапке таблицы, отдельной строки нет */
  const mineHead = !AT && !!ST.me?.total && ST.me.wallets.some((w) => w.found);
  if (!AT && !mineHead) main.appendChild(meBox());
  main.appendChild(findBox());
  const flts = el("div", "lm-bay-flt");
  for (const [k, label, icon, what] of FILTERS) {
    const b = el("button", "lm-bay-f" + (ST.flt[k] ? " on" : ""));
    b.type = "button"; b.setAttribute("aria-pressed", String(ST.flt[k])); const rest = tally[k] - whales[k];
    b.setAttribute("aria-label", label + ": whales " + whales[k] + ", fish " + rest);
    const sum = k === "sell" ? exit.up + exit.down : 0, exitTxt = sum >= 0.5 ? "Sales in the period: profit " + fmtMoney(exit.up) + ", loss " + fmtMoney(-exit.down) : "";
    if (exitTxt) b.setAttribute("aria-label", b.getAttribute("aria-label") + ". " + exitTxt);
    b.title = (exitTxt ? exitTxt + ". " : "") + label + " in " + hoursTxt(ST.hours) + ": " + what + ". Whales: " + whales[k] + ". Fish and dolphins: " + rest + (dolphins[k] ? " (dolphins: " + dolphins[k] + ")" : "") + (noPrice[k] ? ". Including without entry price: " + noPrice[k] : "") + (goneN[k] ? ". Of which departed: " + goneN[k] : "") + (passN[k] ? ". Entered and exited: " + passN[k] : "") + ". Click to " + (ST.flt[k] ? "hide" : "show");
    for (const [whale, n] of [[true, whales[k]], [false, rest]]) {
      if (!n) continue; // нуль не показывается: ни фигурки, ни цифры
      const g = el("span", "lm-bay-fa" + (whale ? "" : " fish")); g.innerHTML = countIcon(k, whale); // постоянная разметка, данных страницы в ней нет
      g.append(el("b", null, String(n)));
      b.append(g);
    }
    if (!tally[k]) { const ic = el("span", "lm-bay-fi"); ic.innerHTML = icon; b.append(ic); } // никого: общий значок позы
    if (sum >= 0.5) {
      const bar = el("span", "lm-bay-fpl");
      for (const [v, c] of [[exit.up, "pn-ru"], [exit.down, "pn-rd"]]) { if (!v) continue; const s = el("i", c); s.style.width = (v / sum * 100) + "%"; bar.appendChild(s); }
      b.appendChild(bar);
    }
    b.onclick = () => { ST.flt[k] = !ST.flt[k]; render(); };
    flts.appendChild(b);
  }
  main.appendChild(flts);
  { const setF = () => main.style.setProperty("--flt-h", flts.offsetHeight + "px"); setF(); new ResizeObserver(setF).observe(flts); }
  main.appendChild(circlesBar());
  main.appendChild(tradesBar());
  const figure = (r, o) => {
    const fig = bayFigure({
      whale: !!o.whale, pct: o.pct, mine: isMine(r.wallet), tip: mineTip(r.wallet) + o.tip, entry: o.entryForState ?? r.e, rate, index: bayN++, dolphin: !!o.dolphin, mech: o.mech, gone: !!o.gone,
      act: act.get(r.wallet)?.act ?? 0, dir: o.whale ? whaleDir(act.get(r.wallet)) : o.mech ? null : fishDir(act.get(r.wallet), o.dolphin), openHint: "Show trades?",
      onOpen: (opener) => { hideHover(); openWalletModal({ key: ST.key, address: r.wallet, opener, unit: ST.unit }); },
    });
    /* пузырь при наведении, как на сайте: «Вход, кап.» и «Остаток»; ≈ и пояснение, когда цена входа покрывает меньше половины остатка */
    const partial = r.e && entryNote(r);
    setHead(fig, { entry: r.e ? (partial ? "≈" : "") + fmtCap(r.e * sup) : null, left: r.remaining > 0 ? fmtTok(r.remaining) : "0" });
    const mark = o.gone ? null : r.marks?.[ST.hours];
    const notes = [mark && markText(mark), partial && "Entry price known only for " + nf(0).format((r.priced / r.remaining) * 100) + " % of balance"].filter(Boolean);
    if (notes.length) { baseExtra.set(fig, notes.join("\n")); setExtra(fig, null); }
    wireHover(r.wallet, fig);
    const tagged = tagWallet(r.wallet, fig);
    return dotted(r, mark ? markNew(tagged, r.wallet, mark) : tagged);
  };
  const ghostName = (g) => (g.pass ? "Entered and exited" : g.why === "relay" ? "Sold via an intermediary" : g.why === "moved" ? "Left by transfer" : g.full ? "Exited" : "Left the Bay, balance remains");
  const ghostEntryNote = (g) => g.pass ? (g.e ? "≈ Entry is the average purchase price in the period" : "No entry price: no priced purchases in the period")
    : g.kind === "exact" ? "Place: entry at the start of the period by LIFO"
    : g.kind === "partial" ? "≈ Entry at the start of the period only for the bought part of the position (" + nf(0).format(g.known * 100) + " %)"
    : g.kind === "avg" ? "≈ Entry is the average purchase price from saved operations, not LIFO" : "No entry price: no purchases in the saved operations";
  const ghostFigure = (g) => {
    const wasWhale = g.pct >= 1, approx = g.kind !== "exact" && g.e ? "≈" : "";
    const when = g.at != null ? " " + hoverAge(clock() - g.at) + " ago" : "";
    const tip = short(g.wallet) + " · " + ghostName(g) + when + (g.pass ? " · at peak " : " · at start of period ") + pct2(g.pct) + " of supply" + (g.e ? " · entry then " + approx + fmtE(g.e) : " · no entry price");
    const fig = bayFigure({
      whale: wasWhale, pct: g.pct, mine: isMine(g.wallet), tip: mineTip(g.wallet) + tip, entry: g.e, rate, index: bayN++, gone: true, act: 0, dir: null, openHint: "Show trades?",
      onOpen: (opener) => { hideHover(); openWalletModal({ key: ST.key, address: g.wallet, opener, unit: ST.unit }); },
    });
    fig.classList.add("lm-bay-ghost", "bay-gone");
    setHead(fig, { entry: g.e ? approx + fmtCap(g.e * sup) : null, left: g.left > 0.5 ? fmtTok(g.left) : "0" });
    baseExtra.set(fig, [
      ghostName(g) + when,
      g.pass ? "Entered " + hoverAge(clock() - g.enteredAt) + " ago" : null,
      (g.pass ? "Largest balance: " : "At start of period: ") + fmtTok(g.before) + " (" + pct2(g.pct) + " of supply)",
      g.pass && g.bought > 0 && "Bought " + fmtTok(g.bought) + (g.boughtUsd > 0 ? " for " + usdText(g.boughtUsd) : ""),
      g.sold > 0 && "Sold in the period: " + fmtTok(g.sold) + (g.soldPx ? " at an average of " + fmtE(g.soldPx) : ""),
      g.moved > 0 && "Transferred in the period: " + fmtTok(g.moved),
      g.relay && "Sold through " + g.relay.via.map((v) => short(v.wallet) + " " + fmtTok(v.sold) + " for " + usdText(v.usd) + ", " + (v.lagSec < 120 ? v.lagSec + " s" : Math.round(v.lagSec / 60) + " min") + " after the transfer").join("; "),
      g.movedTo?.length && "Sent to: " + g.movedTo.map(([a, t]) => short(a) + " (" + fmtTok(t) + ")").join(", "),
      Math.abs(g.realized) >= 0.5 && "Realized over all history " + fmtMoney(g.realized) + (g.realizedPartial ? " (incomplete: some sales have no entry price)" : ""),
      ghostEntryNote(g),
    ].filter(Boolean).join("\n"));
    setExtra(fig, null);
    wireHover(g.wallet, fig);
    const tagged = tagWallet(g.wallet, fig);
    const holder = el("div", "lm-bay-gh" + (wasWhale ? "" : " lm-bay-gh-s"));
    holder.appendChild(tagged);
    if (g.why === "moved") { const a = el("span", "lm-bay-gh-mv", "→"); a.setAttribute("aria-hidden", "true"); holder.appendChild(a); }
    else if (g.full) holder.insertAdjacentHTML("beforeend", '<svg class="bay-x" viewBox="0 0 10 10" preserveAspectRatio="none" aria-hidden="true"><line x1="0" y1="0" x2="10" y2="10"/><line x1="10" y1="0" x2="0" y2="10"/></svg>'); // постоянная разметка, данных страницы в ней нет
    return dotted(g, holder);
  };
  /* Ныряющий кит повёрнут (до 65°), а поворот на раскладку не влияет: добавляем запас по высоте, чтобы фигура не залезала на соседние строки */
  const pitchRoom = (box) => {
    const fig = box.classList.contains("bay-fig") ? box : box.querySelector(".bay-fig");
    const pitch = parseFloat(fig.style.getPropertyValue("--pitch"));
    if (!(pitch > 0)) return box;
    const w = parseFloat(fig.style.width), h = parseFloat(fig.style.height), a = pitch * Math.PI / 180;
    const room = Math.ceil((w * Math.sin(a) + h * Math.cos(a) - h) / 2) - 8;
    if (room > 0) fig.style.marginBlock = room + "px";
    return box;
  };
  const pnlFig = (fig, widthPx, rz, op) => {
    const sum = Math.abs(rz) + Math.abs(op || 0);
    if (!(sum >= 0.005)) return fig;
    const wrap = el("div", "lm-bay-wh"), b = el("div", "lm-bay-pnl"); b.style.width = widthPx + "px";
    for (const [v, c] of [[rz, rz >= 0 ? "pn-ru" : "pn-rd"], [op || 0, (op || 0) >= 0 ? "pn-ou" : "pn-od"]]) { if (Math.abs(v) < 0.005) continue; const s = el("i", c); s.style.width = (Math.abs(v) / sum * 100) + "%"; b.appendChild(s); }
    wrap.append(fig, b); return wrap;
  };
  const pnlTxt = (rz, op) => (Math.abs(rz) >= 0.005 || op != null ? " · total " + fmtMoney(rz + (op || 0)) + (Math.abs(rz) >= 0.005 ? ", sold " + fmtMoney(rz) : "") + (op != null ? ", open part " + fmtMoney(op) : "") : "");

  const flocks = ws.map(() => []), end = [];
  for (const f of fish) { const k = ws.findIndex((w) => w.e < f.e); (k === -1 ? end : flocks[k]).push(f); }
  const flocksG = ws.map(() => []), endG = [], noPriceG = [];
  for (const g of ghosts) { if (!g.e) { noPriceG.push(g); continue; } const k = ws.findIndex((w) => w.e < g.e); (k === -1 ? endG : flocksG[k]).push(g); }
  const flocksP = ws.map(() => []), endP = [], noPriceP = [];
  for (const g of passers) { if (!g.e) { noPriceP.push(g); continue; } const k = ws.findIndex((w) => w.e < g.e); (k === -1 ? endP : flocksP[k]).push(g); }
  /* в ряду показаны три самых крупных из ушедших (включая бывших китов и зашедших-вышедших); прочие за кнопкой */
  const GONE_SHOWN = 3;
  const goneInto = (box, gone, key) => {
    if (!gone.length) return;
    const sorted = gone.slice().sort((a, b) => b.pct - a.pct), gkey = key + ":g", open = ST.open.has(gkey);
    let others = 0;
    const first = sorted.filter(() => ++others <= GONE_SHOWN);
    /* ради одной спрятанной фигуры кнопка не нужна */
    const visible = open || sorted.length - first.length < 2 ? sorted : first;
    for (const g of sorted) findReg.push({ a: g.wallet, pct: g.pct, key: gkey, kind: g.pct >= 1 ? "whale" : "fish", type: g.pass ? "entered and exited during the period (share at peak)" : "departed during the period (share at start of period)" });
    for (const g of visible) { const fig = ghostFigure(g), rz = Math.abs(g.realized) >= 0.5 ? g.realized : null; const node = rz == null ? fig : pnlFig(fig, bayW(g.pct, g.pct >= 1), rz, 0); if (node !== fig) node.classList.add("lm-bay-ghostw"); box.appendChild(filtered(node, g)); }
    const restG = sorted.filter((g) => !visible.includes(g) && !offFlt(g));
    if (restG.length || (open && sorted.length > first.length + 1 && sorted.some((g) => !offFlt(g)))) {
      const more = el("button", "lm-bay-more", open ? "collapse departed" : restG.length + " more departed");
      more.onclick = () => { if (open) ST.open.delete(gkey); else ST.open.add(gkey); render(); };
      box.appendChild(more);
    }
  };

  const PASS_SHOWN = 3;
  const passCell = (list, key) => {
    const cell = el("div", "lm-bay-pc");
    if (!list.length) return cell;
    const sorted = list.slice().sort((a, b) => b.pct - a.pct);
    for (const g of sorted) findReg.push({ a: g.wallet, pct: g.pct, key, col: true, kind: g.pct >= 1 ? "whale" : "fish", type: "entered and exited during the period (share at peak)" });
    if (!ST.passOpen) {
      const onN = sorted.filter((g) => !offFlt(g, true)).length; if (!onN) return cell; /* все скрыты фильтром: счётчик не нужен */
      const chip = el("button", "lm-bay-pcn", String(onN)); chip.type = "button";
      chip.title = "Entered and exited within " + hoursTxt(ST.hours) + " in this row: " + onN + ". Click to open the column";
      chip.onclick = () => setPass(true); cell.appendChild(chip); return cell;
    }
    const open = ST.open.has(key), visible = open || sorted.length - PASS_SHOWN < 2 ? sorted : sorted.slice(0, PASS_SHOWN), box = el("div", "lm-bay-fish");
    for (const g of visible) { const fig = ghostFigure(g), rz = Math.abs(g.realized) >= 0.5 ? g.realized : null; const node = rz == null ? fig : pnlFig(fig, bayW(g.pct, g.pct >= 1), rz, 0); if (node !== fig) node.classList.add("lm-bay-ghostw"); box.appendChild(filtered(node, g, true)); }
    const restP = sorted.filter((g) => !visible.includes(g) && !offFlt(g, true));
    if (restP.length || (open && sorted.length > PASS_SHOWN + 1 && sorted.some((g) => !offFlt(g, true)))) {
      const more = el("button", "lm-bay-more", open ? "collapse" : restP.length + " more"); more.type = "button";
      more.onclick = () => { if (open) ST.open.delete(key); else ST.open.add(key); render(); };
      box.appendChild(more);
    }
    cell.appendChild(box); return cell;
  };

  const flock = (whale, list, key, gone = []) => {
    const box = el("div", "lm-bay-fish");
    /* отмеченные за период идут в стае первыми, чтобы не уйти в «ещё N»; дальше дельфины и по размеру */
    const sorted = list.slice().sort((a, b) => isMine(b.wallet) - isMine(a.wallet) || !!b.marks?.[ST.hours] - !!a.marks?.[ST.hours] || (b.peakPct >= 1) - (a.peakPct >= 1) || b.pct - a.pct);
    const open = ST.open.has(key);
    let budget = 2 * BAY_W;
    if (whale) {
      const rz = whale.realized, op = openOf(whale);
      const tip = short(whale.wallet) + " · " + pct2(whale.pct) + " of supply · entry " + fmtE(whale.e) + entryNote(whale) + pnlTxt(rz, op);
      findReg.push({ a: whale.wallet, pct: whale.pct, kind: "whale", type: "whale" });
      box.appendChild(filtered(pnlFig(pitchRoom(figure(whale, { whale: true, pct: whale.pct, tip })), bayW(whale.pct, true), rz, op), whale));
      budget -= bayW(whale.pct, true) + 6;
    }
    let shown = 0;
    for (const f of sorted) findReg.push({ a: f.wallet, pct: f.pct, key, kind: f.peakPct >= 1 ? "dolphin" : "fish", type: f.peakPct >= 1 ? "dolphin" : "fish" });
    for (const f of sorted) {
      const w = bayW(f.pct) + 6;
      if (!open && (budget -= w) < 0) break;
      shown++;
      const ex = f.peakPct >= 1;
      const rz = ex ? f.realized : null, op = ex ? openOf(f) : null;
      const tip = short(f.wallet) + " · " + pct2(f.pct) + " of supply · entry " + fmtE(f.e) + entryNote(f) + (ex ? " · was a whale (peak " + pct2(f.peakPct) + ")" + pnlTxt(rz, op) : "");
      const fig = figure(f, { pct: f.pct, tip, dolphin: ex });
      box.appendChild(filtered(rz != null ? pnlFig(fig, bayW(f.pct), rz, op) : fig, f));
    }
    smallTags(box);
    const restF = sorted.slice(shown).filter((f) => !offFlt(f));
    if (restF.length || (open && sorted.length > 1 && sorted.some((f) => !offFlt(f)))) {
      const hidden = restF.reduce((a, f) => a + f.pct, 0);
      const more = el("button", "lm-bay-more", open ? "collapse" : restF.length + " more · " + nf(1).format(hidden) + " %");
      more.onclick = () => { if (open) ST.open.delete(key); else ST.open.add(key); render(); };
      box.appendChild(more);
    }
    goneInto(box, gone, key);
    return box;
  };

  const med = (a) => (a.length ? (a.length % 2 ? a[a.length >> 1] : (a[(a.length >> 1) - 1] + a[a.length >> 1]) / 2) : null);
  const medianW = med(ws.map((r) => r.e).sort((a, b) => a - b));
  const medianM = med(fish.filter((r) => !r.extra).map((r) => r.e).sort((a, b) => a - b));
  ST.medNow = ws.length >= 3 ? { med: medianW, mid: medianM } : null; // последняя точка линий на графике
  const lines = [];
  if (rate > 0) lines.push({ p: rate, strict: false, cls: "mkt", text: fmtE(rate) + (AT ? " · Market at that moment" : " · Market now") });
  if (medianW != null) lines.push({ p: medianW, strict: true, cls: "med", text: fmtE(medianW) + " · Whale median" });
  if (medianM != null) lines.push({ p: medianM, strict: true, cls: "mid", text: fmtE(medianM) + " · Mid-size median" });
  for (const l of lines) { const i = ws.findIndex((r) => (l.strict ? r.e < l.p : r.e <= l.p)); l.at = i === -1 ? ws.length : i; }
  /* Стая первого кита под линией рынка может содержать вошедших выше рынка: их место над линией, отдельным рядом. */
  const mkLine = lines.find((l) => l.cls === "mkt");
  /* колонка «Сделки» слева: покупки и продажи своих кошельков лежат в ряду кита с ближайшей ценой входа */
  const trOn = ST.trMode !== "fig" && hasTrades();
  let trRows = ws.map(() => []), trEnd = [];
  if (trOn && ST.myTrades?.key === ST.key) {
    /* по кошелькам: что из покупок ещё на руках (LIFO) на показанный момент */
    const marked = ST.myTrades.wallets.flatMap(({ w, rows }) => withOpen(rows, now).filter(isTrade).map((x) => ({ ...x, wallet: w })));
    const placed = placeTrades(ws.map((w) => w.e), marked);
    trRows = placed.rows; trEnd = placed.end;
  } else if (trOn && ST.trLoading !== ST.key) loadMyTrades(ST.key);
  /* цена в таблице без «$» и «K»: единица видна в соседней колонке входа; миллионы помечены «M», чтобы не спутать с тысячами */
  const fmtShort = (p) => { if (unit !== "cap") return price(p).slice(1); const v = p * sup; return v >= 1e9 ? nf(2).format(v / 1e9) + "B" : v >= 1e6 ? nf(2).format(v / 1e6) + "M" : v >= 10 ? nf(2).format(v / 1e3) : "<0.01"; };
  const trFmt = { fmtUsd: fmtCap, fmtTok, fmtPx: fmtE, fmtPxShort: fmtShort, nameOf: (w) => ST.mine.get(w) || short(w) };
  const trCell = (items) => tradeCell(items, trFmt);
  Object.assign(hoverCtx, { fmtPxShort: fmtShort, fmtUsd: fmtCap }); /* плашки при наведении читаются так же, как колонка */
  let aboveMk = [], aboveG = [], aboveP = [];
  if (mkLine) {
    const srcG = mkLine.at < ws.length ? flocksG[mkLine.at] : endG;
    aboveG = srcG.filter((g) => g.e > rate);
    for (const g of aboveG) srcG.splice(srcG.indexOf(g), 1);
    const srcP = mkLine.at < ws.length ? flocksP[mkLine.at] : endP;
    aboveP = srcP.filter((g) => g.e > rate);
    for (const g of aboveP) srcP.splice(srcP.indexOf(g), 1);
    const src = mkLine.at < ws.length ? flocks[mkLine.at] : end;
    aboveMk = src.filter((f) => f.e > rate);
    for (const f of aboveMk) src.splice(src.indexOf(f), 1);
  }
  const lineRow = (l) => el("div", "line " + l.cls, l.text);
  const addLines = (i) => {
    for (const l of lines.filter((x) => x.at === i).sort((x, y) => y.p - x.p)) {
      if (l === mkLine && (aboveMk.length || aboveG.length || aboveP.length)) {
        const row = el("div", "lm-bay-row lm-bay-above");
        const c = entryCell(Math.max(...[...aboveMk, ...aboveG, ...aboveP].map((f) => f.e)), "up to ", "from the row below");
        c.title = "These wallets entered above the market but are in a whale's flock below the market line: their place is above the line";
        row.append(c, aboveMk.length ? rowCell(null, aboveMk) : el("div"), flock(null, aboveMk, "mk-hi", aboveG), passCell(aboveP, "p-mk-hi"));
        if (trOn) row.prepend(trCell(null));
        list.appendChild(row);
      }
      list.appendChild(lineRow(l));
    }
  };

  const list = el("div", "lm-bay-list" + (passers.length ? " has-pc" : "") + (ST.passOpen ? " pc-open" : "") + (trOn ? " lm-tr-on" : "") + (trOn && ST.trMode === "tr" ? " lm-tr-only" : ""));
  const head = el("div", "lm-bay-row lm-bay-head");
  const unitBtn = el("button", "lm-bay-unit", unit === "cap" ? "Entry, cap ⇄" : "Entry, price ⇄");
  unitBtn.type = "button"; unitBtn.title = unit === "cap" ? "Show entry as token price" : "Show entry as market cap";
  /* клик не должен дойти до списка: там он снимает закреплённые стрелки связей */
  unitBtn.onclick = (e) => { e.stopPropagation(); ST.unit = unit === "cap" ? "price" : "cap"; render(); };
  const unitCell = el("div"); unitCell.appendChild(unitBtn);
  const FISH = (rot) => '<svg width="24" height="17" viewBox="0 0 46 32" aria-hidden="true"><g transform="rotate(' + rot + ' 23 16)"><ellipse cx="26" cy="16" rx="17" ry="6.5" fill="currentColor"/><polygon points="12,16 1,9 1,23" fill="currentColor"/></g></svg>';
  const passTog = (cls) => {
    const b = el("button", "lm-bay-pt " + cls); b.type = "button"; b.setAttribute("aria-pressed", String(ST.passOpen));
    b.title = "Entered and exited within " + hoursTxt(ST.hours) + ": " + passers.length + ". Click to " + (ST.passOpen ? "collapse" : "open") + " the column"; b.setAttribute("aria-label", "Entered and exited during the period");
    b.innerHTML = FISH(-25) + FISH(25); // постоянная разметка значков, данных страницы в ней нет
    b.append(el("span", "a", ST.passOpen ? "◂" : "▸"), el("span", "n", String(passers.length)));
    b.onclick = () => setPass(!ST.passOpen); return b;
  };
  /* ссылка на разбор фигур стоит в шапке над самими фигурами: в панели кругов под ней для неё не хватало места, и она занимала целую строку */
  const tog3 = el("div", "lm-bay-fh"); tog3.appendChild(guideLink("How to read", "How to read the bay: what each figure and mark means")); if (passers.length) tog3.appendChild(passTog("lm-bay-pt-m"));
  head.append(unitCell, el("div", "lm-bay-r", rate > 0 ? "In row, $" : "In row"), tog3);
  if (mineHead) {
    /* своя полоса во всю ширину шапки: остаток под названиями колонок сделок, результат и кошельки; в режиме Figures она та же */
    const my = ST.myTrades?.key === ST.key && !ST.myTrades.failed ? ST.myTrades.list : null;
    const th = tradeHead([], trFmt), sum = positionSummary(ST.me.total, rate, my);
    th.appendChild(positionBlock(sum, { ...trFmt, fmtMoney, totals: sides([...trRows, trEnd].flat()), isOpen: ST.posOpen, onToggle: (on) => { ST.posOpen = on; } }));
    const mine = el("div", "lm-mine");
    mine.append(th, pnlCells(sum), walletsBox());
    head.classList.add("has-mine");
    if (trOn) head.prepend(el("div", "lm-mine-gap")); /* место колонки сделок в нижней строке шапки */
    head.prepend(mine);
  } else if (trOn) head.prepend(tradeHead([...trRows, trEnd].flat(), trFmt)); /* шапка колонки с итогом тех же сделок, что в рядах */
  if (passers.length) head.appendChild(passTog("lm-bay-pt-d"));
  list.appendChild(head);
  ws.forEach((w, i) => {
    addLines(i);
    const row = el("div", "lm-bay-row");
    row.dataset.p = w.e; // опора для пилюль сделок: цена входа кита и высота его ряда
    row.append(entryCell(w.e), rowCell(w, flocks[i]), flock(w, flocks[i], "w" + i, flocksG[i]), passCell(flocksP[i], "p" + i));
    if (trOn) row.prepend(trCell(trRows[i]));
    list.appendChild(row);
  });
  addLines(ws.length);
  if (end.length || endG.length || endP.length || trEnd.length) {
    const row = el("div", "lm-bay-row");
    row.append(el("div", "lm-bay-sub", ws.length ? "cheaper than the cheapest whale" : "no whales"), flock(null, end, "end", endG), passCell(endP, "p-end"));
    if (trOn) row.prepend(trCell(trEnd));
    list.appendChild(row);
  }
  if (noPriceG.length || noPriceP.length) {
    const row = el("div", "lm-bay-row");
    row.append(el("div", "lm-bay-sub", "departed, no entry price"), flock(null, [], "gone-np", noPriceG), passCell(noPriceP, "p-np"));
    if (trOn) row.prepend(trCell(null));
    list.appendChild(row);
  }
  if (!ws.length && !end.length && !ghosts.length && !passers.length) list.appendChild(el("div", "lm-bay-row")).appendChild(el("div", "muted", "No wallets from " + FM() + " % of supply with a known entry price."));
  main.appendChild(list);
  wireLinks(list, d.links || [], enriched);

  main.appendChild(el("p", "legend", "Below " + FM() + " % of supply not shown: wallets " + nf(0).format(d.hiddenN) + ", " + nf(1).format(d.hiddenPct) + " % of supply" + (d.burnedPct > 0.01 ? " · burned " + nf(1).format(d.burnedPct) + " %" : "")));

  /* создатель запуска: всегда строкой, даже если вышел и фигуры нет; найти его можно и поиском */
  if (d.dev?.wallet) {
    const v = d.dev, drawn = !!allRows.find((r) => r.wallet === v.wallet && !isSvc(r)), now = v.remaining / sup * 100, peak = v.peak / sup * 100;
    findReg.push({ a: v.wallet, pct: now, type: "token creator" });
    const box = el("div", "svc dev");
    box.appendChild(el("div", "svc-h", "Creator of the launch" + (drawn ? ": drawn in the Bay above." : ": no figure, he holds less than " + FM() + " % of supply now.")));
    const b = el("button", "svc-i"); b.type = "button"; b.title = v.wallet + " · click to open the wallet's trades";
    b.append(el("span", "svc-n", "Dev"), el("span", "svc-a", short(v.wallet)),
      el("span", "svc-a", v.known ? (now >= 0.005 ? "holds " + pct2(now) : "exited") + " · peak " + pct2(peak) + (v.realized != null && Math.abs(v.realized) >= 0.5 ? " · sold for " + fmtMoney(v.realized) : "") : "no trades in the data"),
      el("b", now >= 0.005 ? "dev-up" : "dev-down", pct2(now) + " of supply"));
    b.onclick = () => { hideHover(); openWalletModal({ key: ST.key, address: v.wallet, opener: b, unit: ST.unit }); };
    box.appendChild(b);
    main.appendChild(box);
  }

  /* контракты и сервисные адреса: отдельной строкой под лесенкой */
  if (svcRows.length) {
    const box = el("div", "svc");
    box.appendChild(el("div", "svc-h", "Held by contracts and services: " + svcRows.length + " · " + nf(1).format(svcRows.reduce((a, r) => a + r.pct, 0)) + " % of supply. Not traders: no figure, not counted in medians and in the whale count."));
    for (const r of svcRows) {
      const l = ST.labels?.signedIn ? shownLabel(ST.labels, r.wallet, ST.key) : null;
      findReg.push({ a: r.wallet, pct: r.pct, key: "svc", type: "contract or service" });
      const b = el("button", "svc-i"); b.type = "button"; b.title = r.wallet + " · click to copy";
      b.append(el("span", "svc-n", l ? l.name : r.svc ? "launch contract" : "service"), el("span", "svc-a", short(r.wallet)), el("b", null, pct2(r.pct) + " of supply"));
      b.onclick = () => navigator.clipboard?.writeText(r.wallet).catch(() => {});
      box.appendChild(b);
    }
    main.appendChild(box);
  }

  // механические хищники: цены входа нет, поэтому в лесенку не встают
  if (mechs.length) {
    const counted = mechs.filter((m) => !m.extra), held = counted.filter((m) => m.remaining >= 0.2 * m.peak).reduce((a, m) => a + m.pct, 0);
    const noun = counted.length === 1 ? "wallet" : "wallets";
    const jump = el("button", "lm-bay-nomech", "No entry price: " + counted.length + " " + noun + ", hold " + nf(1).format(held) + " % of supply ↓");
    jump.type = "button"; jump.onclick = () => $("#mech")?.scrollIntoView({ behavior: "smooth", block: "center" });
    main.appendChild(jump);
    const kindOf = mechKind;   // пороги видов — в figures/registry.js
    const NAME = { shark: "shark", barracuda: "barracuda", drone: "drone" };
    const box = el("div", "mech"); box.id = "mech";
    box.appendChild(el("div", "mech-h", "Mechanical predators: tokens obtained without a purchase on the pool (no entry price). Holders are sized by balance, those who exited by peak."));
    for (const [title, grp] of [["hold", mechs.filter((m) => m.remaining >= 0.2 * m.peak)], ["exited", mechs.filter((m) => m.remaining < 0.2 * m.peak)]]) {
      if (!grp.length) continue;
      const row = el("div", "lm-bay-row");
      const f = el("div", "lm-bay-fish");
      grp.sort((a, b) => isMine(b.wallet) - isMine(a.wallet) || (title === "exited" ? b.peakPct - a.peakPct : b.pct - a.pct));
      const mkey = "mech-" + title, mopen = ST.open.has(mkey);
      for (const m of grp) findReg.push({ a: m.wallet, pct: m.pct, key: mkey, kind: "mech-" + kindOf(title === "exited" ? m.peakPct : m.pct), type: "mechanical predator" });
      for (const m of mopen ? grp : grp.slice(0, 40)) {
        const gone = title === "exited", shown = gone ? m.peakPct : m.pct, mech = kindOf(shown);
        const tip = short(m.wallet) + " · " + NAME[mech] + " · " + (gone ? `exited: peak ${pct2(m.peakPct)}, now ${pct2(m.pct)}` : `holds ${pct2(m.pct)} (peak ${pct2(m.peakPct)})`) + (m.realized > 0.5 ? ", sold for " + fmtMoney(m.realized) : "");
        f.appendChild(filtered(figure(m, { pct: shown, tip, mech, gone, entryForState: null }), m));
      }
      smallTags(f);
      if (grp.length > 40) {
        const more = el("button", "lm-bay-more", mopen ? "collapse" : (grp.length - 40) + " more");
        more.onclick = () => { if (mopen) ST.open.delete(mkey); else ST.open.add(mkey); render(); };
        f.appendChild(more);
      }
      row.append(el("div", "lm-bay-sub", title), f);
      box.appendChild(row);
    }
    main.appendChild(box);
  }
  if (ST.circles) addCircles(main);
  addLabels(main);
  labelsChip(main);
  /* ваш средний вход: по всем своим кошелькам токена, у которых есть цена входа */
  const mineRows = enriched.filter((r) => isMine(r.wallet) && r.priced > 0), mineCost = mineRows.reduce((a, r) => a + r.cost, 0), minePriced = mineRows.reduce((a, r) => a + r.priced, 0);
  wallChip(main, { whales: ws, rate, mine: minePriced > 0 ? mineCost / minePriced : null, medianW, medianM, fmtE });
  hideDeadShow(main);
  scrollTo({ top: y0, behavior: "instant" });
  if (ST.findAddr) applyFind();
  /* «Только мои»: стаи, где свои кошельки спрятаны за «ещё N», раскрываются */
  if (ST.onlyMine && openMineFlocks()) render();
}

function circlesBar() {
  const bar = el("div", "lm-tc-bar"), btn = el("button", "chip", ST.circles ? "Circles: shown" : "Circles: hidden");
  btn.type = "button"; btn.setAttribute("aria-pressed", String(ST.circles));
  btn.title = "A circle by a figure is the wallet's result across all tokens in the database: the green part is the sum of gains, the red part the sum of losses";
  btn.onclick = () => { ST.circles = !ST.circles; localStorage.setItem("bay-circles", ST.circles ? "1" : "0"); render(); };
  bar.appendChild(btn);
  if (!ST.circles) return bar;
  for (const [cls, text] of [["", "2 tokens"], [" lm-tc-big", "3 or more"]]) { const item = el("span"); item.append(el("i", "lm-tc" + cls), text); bar.appendChild(item); }
  bar.appendChild(el("span", null, "no circle — too little data"));
  if (ST.labels?.signedIn && (ST.labels.own.length || ST.labels.shared.length)) { const item = el("span"); item.append(el("i", "lm-lb"), "colored square — wallet label"); bar.appendChild(item); }
  return bar;
}

/* Круги ставятся, когда все фигуры уже построены: сборка схемы читает размеры самих фигур, и обёртка ей не мешает */
function addCircles(box) {
  for (const fig of box.querySelectorAll(".bay-fig[data-wallet]")) {
    const x = ST.traders[fig.dataset.wallet];
    if (!x) continue;
    const text = "In database tokens: gains " + fmtMoney(x.plus) + " · losses " + fmtMoney(-x.minus) + " · in profit " + x.wins + " of " + x.n + (x.one ? " · decided by a single token" : "");
    baseExtra.set(fig, [baseExtra.get(fig), text].filter(Boolean).join("\n")); setExtra(fig, null);
    fig.setAttribute("aria-label", fig.getAttribute("aria-label") + " · " + text);
    const mark = el("i", "lm-tc" + (x.n >= 3 ? " lm-tc-big" : ""));
    mark.style.setProperty("--g", (x.plus / (x.plus + x.minus)) * 100 + "%"); mark.setAttribute("aria-hidden", "true");
    wrapOf(fig).append(mark);
  }
}

/* Плашка «Метки на схеме»: подписанные кошельки, которые есть на схеме за период. Строится после фигур: реестр findReg готов только тогда. */
function labelsChip(main) {
  const bar = main.querySelector(".lm-chg-bar"), box = main.querySelector(".lm-chg"), list = labeledWallets(findReg, ST.labels, ST.key);
  /* меток было → стало: по всем, кто держал токен на начало периода и держит сейчас (вышедших считаем в «было»); метки у каждого свои, поэтому считает страница */
  const hs = ST.data.holders, tagged = (ix) => new Set((ix ?? []).filter((i) => shownLabel(ST.labels, hs.w[i], ST.key)));
  const wasT = hs && ST.labels?.signedIn ? tagged(hs.was[ST.hours]) : new Set(), nowT = hs && ST.labels?.signedIn ? tagged(hs.now[ST.hours]) : new Set();
  const fresh = [...nowT].filter((i) => !wasT.has(i)).length, exited = [...wasT].filter((i) => !nowT.has(i)).length;
  const inA = new Set([...wasT, ...nowT].map((i) => hs.w[i])), passedN = list.filter((x) => !inA.has(x.hit.a)).length; // на схеме есть, но на начало и сейчас не держат: зашли и вышли за период
  if (!bar || (!list.length && !wasT.size && !nowT.size)) return;
  const counts = categoryCounts(list);
  if (ST.lblCat && !counts.some((c) => c[0] === ST.lblCat)) ST.lblCat = null;
  const chip = el("button", "lm-chip"), arr = el("span", "arr", ST.lblOpen ? "▴" : "▾");
  chip.type = "button"; chip.setAttribute("aria-expanded", String(ST.lblOpen)); arr.setAttribute("aria-hidden", "true");
  chip.title = "Labels in " + hoursTxt(ST.hours) + ": was " + wasT.size + ", now " + nowT.size + ", +" + fresh + " new, −" + exited + " exited" + (passedN ? ", another " + passedN + " entered and exited" : "") + (counts.length ? ". On the chart: " + categorySummary(counts) : ""); chip.setAttribute("aria-label", chip.title);
  chip.append(iconOf(IC_TAG), el("span", "v", wasT.size + " → " + nowT.size), arr);
  const panel = el("div", "lm-chg-panel"), msg = el("p", "lm-lbp-msg");
  panel.hidden = !ST.lblOpen;
  const cats = el("div", "lm-lbp-cats");
  for (const [k, n] of counts) {
    const b = el("button", "lm-lbp-cat", categoryName(k) + " " + n);
    b.type = "button"; b.setAttribute("aria-pressed", String(ST.lblCat === k));
    b.onclick = () => { ST.lblCat = ST.lblCat === k ? null : k; ST.lblAll = false; render(); };
    cats.appendChild(b);
  }
  panel.appendChild(cats);
  const rows = list.filter((x) => !ST.lblCat || x.label.category === ST.lblCat), LIMIT = 10, shown = ST.lblAll ? rows : rows.slice(0, LIMIT);
  for (const { hit, label } of shown) {
    const row = el("button", "lm-lbp-row"), sq = el("i", "lm-lb"), name = el("span", "n", label.name);
    row.type = "button"; sq.style.background = categoryColor(label.category); sq.style.position = "static";
    if (label.public) name.appendChild(el("span", "t", "shared"));
    row.append(sq, name, el("span", "p", pct2(hit.pct) + " of supply"), el("span", "s", categoryName(label.category) + " · " + short(hit.a) + " · " + hit.type.split(" (")[0]));
    row.title = label.note ? label.note.split("\n")[0].slice(0, 160) : "Show the figure on the chart";
    row.onclick = () => { if (!revealFigure(hit)) { const m = document.querySelector(".lm-lbp-msg"); if (m) m.textContent = "No figure on the chart: the wallet is not shown for this period."; } };
    panel.appendChild(row);
  }
  if (rows.length > LIMIT) {
    const more = el("button", "lm-lbp-more", ST.lblAll ? "collapse" : (rows.length - LIMIT) + " more");
    more.type = "button"; more.onclick = () => { ST.lblAll = !ST.lblAll; render(); };
    panel.appendChild(more);
  }
  panel.appendChild(msg);
  chip.onclick = () => { ST.lblOpen = !ST.lblOpen; panel.hidden = !ST.lblOpen; chip.setAttribute("aria-expanded", String(ST.lblOpen)); arr.textContent = ST.lblOpen ? "▴" : "▾"; };
  bar.querySelector(".lm-chip:not(.lm-wall)").after(chip);
  box.appendChild(panel);
}

/* Плашка «стена китов»: мини-лесенка из cryptan.club. Серая линия на каждого кита от 1 % of supply (сверху вошли дороже), жёлтая медиана китов,
   фиолетовая медиана средних, точка рынок, синяя линия ваш вход. Уровни словами — в подсказке; по нажатию она разворачивается в размер экрана
   с дополнительными цифрами (wallExpand). */
function wallChip(main, data) {
  const { whales, rate, mine, medianW, medianM, fmtE } = data;
  data = { ...data, pctFmt: pct2, fishMin: FM() };
  const bar = main.querySelector(".lm-chg-bar"), face = bar && wallFace({ whales, rate, mine, medianW, medianM, fmtE, pctFmt: pct2, fishMin: FM() });
  wallZoomOff(); /* плашка перерисовывается вместе со страницей: увеличенная копия строится заново из новой */
  if (!face) return;
  const chip = el("button", "lm-chip lm-wall");
  chip.type = "button"; chip.setAttribute("aria-expanded", String(ST.wallOpen));
  chip.title = face.text; chip.setAttribute("aria-label", face.text.replace(/\n/g, ". "));
  chip.append(...face.parts);
  chip.onclick = () => { ST.wallOpen = true; openWall(chip, data); };
  bar.prepend(chip); // зебра идёт первой, затем кошельки и метки
  if (ST.wallOpen) requestAnimationFrame(() => { if (ST.wallOpen && chip.isConnected) openWall(chip, data); });
}

/* увеличение по нажатию: само увеличение общее с Longs (wall-view.js), здесь — только состояние плашки Залива */
function openWall(chip, data) {
  const big = wallExpand(data, { onClose: () => { ST.wallOpen = false; chip.setAttribute("aria-expanded", "false"); chip.focus({ preventScroll: true }); } });
  if (big) chip.setAttribute("aria-expanded", "true");
}

/* общая обёртка фигуры для круга и метки: сама фигура со своими тусклостью, свечением и наклоном не меняется */
function wrapOf(fig) {
  const p = fig.parentElement;
  if (p?.classList.contains("lm-tc-w")) return p;
  const wrap = el("span", "lm-tc-w");
  fig.replaceWith(wrap); wrap.append(fig);
  return wrap;
}

/* Метки кошельков: своя важнее открытой; без входа меток нет */
function addLabels(box) {
  if (!ST.labels?.signedIn) return;
  for (const fig of box.querySelectorAll(".bay-fig[data-wallet]")) {
    const l = shownLabel(ST.labels, fig.dataset.wallet, ST.key);
    if (!l) continue;
    const text = "Label: " + l.name + " · " + categoryName(l.category) + (l.public ? " · shared" : "") + (l.note ? " · " + l.note.split("\n")[0].slice(0, 120) : "");
    baseExtra.set(fig, [text, baseExtra.get(fig)].filter(Boolean).join("\n")); setExtra(fig, null);
    fig.setAttribute("aria-label", text + " · " + fig.getAttribute("aria-label"));
    const wrap = wrapOf(fig), dot = el("i", "lm-lb");
    wrap.classList.add("lm-lb-w");
    dot.style.background = categoryColor(l.category); dot.setAttribute("aria-hidden", "true");
    wrap.append(dot);
    if (parseFloat(fig.style.width) >= 56 && !ST.mine.get(fig.dataset.wallet)) { const cap = el("span", "lm-lb-cap", l.name); cap.style.maxWidth = fig.style.width; wrap.append(cap); }
  }
}

function openMineFlocks() {
  let added = false;
  for (const r of findReg) if (r.key && isMine(r.a) && !ST.open.has(r.key)) { ST.open.add(r.key); added = true; }
  return added;
}

/* ── Своё в шапке таблицы: результат колонками и значок кошелька с долей эмиссии, под ним список кошельков и «Только мои» ── */
function pnlCells(sum) {
  const box = el("div", "lm-mine-pnl");
  for (const [name, v] of [["Realized", sum.realized], ["Unrealized", sum.open], ["Total PnL", sum.result]]) {
    const c = el("div");
    c.append(el("span", null, name), el("b", v == null ? null : v >= 0 ? "up" : "dn", v == null ? "—" : fmtMoney(v)));
    box.appendChild(c);
  }
  return box;
}

const WALLET_ICON = '<svg width="16" height="14" viewBox="0 0 16 14" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="1.4" stroke-linejoin="round"><path d="M1.5 3.5v8a1 1 0 0 0 1 1h11a1 1 0 0 0 1-1v-6a1 1 0 0 0-1-1h-11a1 1 0 0 1-1-1 1 1 0 0 1 1-1h10"/><circle cx="11.5" cy="8.5" r=".6" fill="currentColor"/></svg>';
function walletsBox() {
  const box = el("div", "lm-mine-wbox"), btn = el("button", "lm-mine-w" + (ST.onlyMine ? " on" : "")), pop = el("div", "lm-mine-pop"), msg = el("div", "lm-me-msg");
  msg.setAttribute("aria-live", "polite");
  const holding = ST.me.wallets.filter((w) => w.found && w.remaining > 0.001);
  btn.type = "button"; btn.title = "Your wallets and share of supply" + (ST.onlyMine ? " · only yours are on the chart" : "");
  btn.innerHTML = WALLET_ICON; // постоянная разметка значка, данных страницы в ней нет
  if (holding.length) btn.appendChild(el("span", null, pct2(ST.me.total.pct)));
  const show = (on) => { ST.walletsOpen = on; pop.hidden = !on; btn.setAttribute("aria-expanded", String(on)); };
  show(!!ST.walletsOpen);
  /* клики не должны дойти до списка: там они снимают закреплённые стрелки связей */
  btn.onclick = (e) => { e.stopPropagation(); show(pop.hidden); };
  pop.onclick = (e) => e.stopPropagation();
  for (const w of holding) {
    const b = el("button", "lm-me-w", ST.mine.get(w.wallet) || short(w.wallet));
    b.type = "button"; b.title = w.wallet + " · show on the chart";
    b.appendChild(el("small", null, w.pct >= 0.01 ? pct2(w.pct) : "<0,01 %"));
    b.onclick = () => {
      const hit = findReg.find((r) => r.a === w.wallet);
      if (hit && revealFigure(hit)) { msg.textContent = ""; show(false); return; }
      msg.textContent = (ST.mine.get(w.wallet) || short(w.wallet)) + ": under " + FM() + " % of supply, no figure on the chart. Opening the wallet's trades";
      openWalletModal({ key: ST.key, address: w.wallet, opener: b, unit: ST.unit });
    };
    pop.appendChild(b);
  }
  if (holding.length) {
    const only = el("button", "lm-me-w", "Only mine");
    only.type = "button"; only.title = "Only mine on the chart"; only.setAttribute("aria-pressed", String(ST.onlyMine));
    only.onclick = () => {
      ST.onlyMine = !ST.onlyMine; ST.walletsOpen = false; /* список закрываем: он лежит поверх фигур */
      history.replaceState(null, "", ROUTE.url(ST.key, ST.onlyMine));
      render();
    };
    pop.appendChild(only);
  }
  const edit = el("a", null, "My wallets: " + ST.mine.size);
  edit.href = "/me"; pop.append(edit, msg);
  box.append(btn, pop);
  return box;
}

/* ── Строка над таблицей, когда своего в ней показать нечего ── */
function meBox() {
  if (!ST.mine.size) {
    const p = el("div", "lm-me-add"), a = el("a", null, "Mark your wallets to see yourself in the Bay →");
    a.href = "/me"; p.appendChild(a);
    return p;
  }
  const box = el("div", "lm-me"), edit = el("a", null, "My wallets: " + ST.mine.size);
  edit.href = "/me";
  box.append(el("b", null, "You"), el("span", "m", ST.me ? "no " + ST.me.symbol + " balance on your wallets" : "none of your addresses on this network are in the list"), edit);
  return box;
}

init().catch((e) => { $("#main").innerHTML = `<p class="err">${e.message}</p>`; });
