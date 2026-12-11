// Администратор: стена китов в прошлом. Токен, график с медианами и тот же элемент, что в Заливе, на выбранный момент.
import { wallFace } from "/wall-view.js";
import { loadLabels, shownLabel, categoryName, categoryColor } from "/labels.js";
import { statesAt, wallInputs, bucketCandles, holdersAt, encodeMarks, decodeMarks, walletTimeline, walletAt, tradeCounts, calmBelow } from "/history-core.js";

const $ = (s) => document.querySelector(s);
const el = (tag, cls, text) => { const e = document.createElement(tag); if (cls) e.className = cls; if (text != null) e.textContent = text; return e; };
const nf = (d) => new Intl.NumberFormat("en-US", { maximumFractionDigits: d, minimumFractionDigits: d });
const pct2 = (v) => nf(2).format(v) + " %";
const fmtCap = (v) => {
  for (const [base, word] of [[1e9, "B"], [1e6, "M"], [1e3, "K"]]) if (v >= base) return "$" + nf(2).format(v / base) + " " + word;
  return "$" + Math.round(v);
};
const when = (ms) => new Date(ms).toLocaleString("en-US", { month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit" });

const HOUR = 3_600_000, MIN = 60_000;
/* масштаб: длина свечи и сколько времени помещается на графике (час — вся история) */
const SCALES = { 60: { tf: HOUR, span: null }, 15: { tf: 15 * MIN, span: 24 * HOUR }, 5: { tf: 5 * MIN, span: 10 * HOUR }, 1: { tf: MIN, span: 2 * HOUR } };
const COLORS = { med: "#F2B705", mid: "#8B5CF6", mkt: "#378ADD", me: "#378ADD" };
const KINDS = { b: { name: "Buy", color: "#1D9E75" }, s: { name: "Sell", color: "#E24B4A" } };
const S = { data: null, excluded: new Set(), scale: 60, cursor: 0, first: 0, last: 0, view: null, mode: "", marks: [], offer: [], at: 0, labels: null, open: null, range: null, tagged: [], lanes: [], calm: { quiet: [], quietMarks: [], hours: [], marks: [] }, showCalm: true };

const clampT = (t) => Math.min(S.last, Math.max(S.first, t));
const msg = (text) => { $("#msg").textContent = text; };

const MAX_CANDLES = 3000, MIN_RANGE = HOUR / 2;
/** Самые мелкие свечи, при которых на куске их не больше нескольких сотен. */
const scaleFor = (length) => [1, 5, 15].find((m) => length / (m * MIN) <= 600) ?? 60;

/** Свечи и медианы видимого куска; пересчитываются при смене масштаба и сдвиге окна. */
function buildView() {
  const { span } = SCALES[S.scale], d = S.data;
  let { tf } = SCALES[S.scale];
  let a = S.first, b = S.last;
  if (S.range) {
    /* выбранный кусок: курсор вышел за край — кусок той же длины переезжает за ним */
    const length = S.range.b - S.range.a;
    if (S.cursor < S.range.a || S.cursor > S.range.b) {
      /* сдвиг ровно настолько, чтобы курсор остался внутри: стрелками кусок листается по свече */
      const from = Math.min(Math.max(S.cursor < S.range.a ? S.cursor : S.cursor - length, S.first), S.last - length);
      S.range = { a: from, b: from + length };
    }
    ({ a, b } = S.range);
    /* на длинном куске мелкие свечи укрупняются: больше этого числа график и медианы не тянут */
    while ((b - a) / tf > MAX_CANDLES && tf < HOUR) tf = tf === MIN ? 5 * MIN : tf === 5 * MIN ? 15 * MIN : HOUR;
  } else if (span && S.last - S.first > span) {
    a = Math.min(Math.max(S.cursor - span / 2, S.first), S.last - span);
    b = a + span;
  }
  const candles = bucketCandles(S.scale === 60 ? d.hours : d.minutes, tf, a, b);
  const lines = candles.map((c) => {
    const w = wallInputs(statesAt(d, c[0] + tf - 1), { excluded: S.excluded, fishMin: d.fishMinPct });
    return { med: w.whales.length >= 3 ? w.medianW : null, mid: w.whales.length >= 3 ? w.medianM : null };
  });
  S.view = { tf, a: Math.floor(a / tf) * tf, b: Math.floor(b / tf) * tf + tf, candles, lines };
}

function canvasCtx(c) {
  const r = window.devicePixelRatio || 1, w = c.clientWidth, h = c.clientHeight;
  c.width = Math.round(w * r); c.height = Math.round(h * r);
  const g = c.getContext("2d");
  g.setTransform(r, 0, 0, r, 0, 0); g.clearRect(0, 0, w, h);
  return { g, w, h };
}

const AXIS = 74;
function drawChart() {
  const { g, w, h } = canvasCtx($("#chart")), v = S.view;
  if (!v.candles.length) return;
  const values = v.candles.flatMap((c) => [c[2], c[3]]).concat(v.lines.flatMap((l) => [l.med, l.mid])).filter((x) => x > 0);
  /* шкала логарифмическая: цена токена за историю меняется в десятки раз */
  const lo = Math.log(Math.min(...values)), hi = Math.log(Math.max(...values)), pad = (hi - lo) * 0.05 || 0.05;
  const plot = w - AXIS, x = (t) => ((t - v.a) / (v.b - v.a)) * plot, y = (p) => h - 18 - ((Math.log(p) - lo + pad) / (hi - lo + 2 * pad)) * (h - 26);
  g.font = "11px 'JetBrains Mono', monospace"; g.fillStyle = "#6a7280"; g.strokeStyle = "#eceff3"; g.lineWidth = 1;
  for (let i = 0; i <= 4; i++) {
    const p = Math.exp(lo + ((hi - lo) * i) / 4), py = Math.round(y(p)) + 0.5;
    g.beginPath(); g.moveTo(0, py); g.lineTo(plot, py); g.stroke();
    g.fillText(fmtCap(p * S.data.supply), plot + 6, py + 4);
  }
  g.textAlign = "left"; g.fillText(when(v.a), 0, h - 4);
  g.textAlign = "right"; g.fillText(when(v.b), plot, h - 4); g.textAlign = "left";
  const step = (v.tf / (v.b - v.a)) * plot;
  if (step >= 3) {
    for (const [t, o, ch, cl, c] of v.candles) {
      const cx = x(t) + step / 2, color = c >= o ? "#1D9E75" : "#E24B4A";
      g.strokeStyle = color; g.fillStyle = color;
      g.beginPath(); g.moveTo(cx, y(ch)); g.lineTo(cx, y(cl)); g.stroke();
      g.fillRect(cx - step * 0.35, Math.min(y(o), y(c)), Math.max(1, step * 0.7), Math.max(1, Math.abs(y(o) - y(c))));
    }
  } else {
    g.strokeStyle = "#15181d"; g.lineWidth = 1.2; g.beginPath();
    v.candles.forEach((c, i) => g[i ? "lineTo" : "moveTo"](x(c[0]) + step / 2, y(c[4])));
    g.stroke();
  }
  for (const [key, color] of [["mid", COLORS.mid], ["med", "#c99700"]]) {
    g.strokeStyle = color; g.lineWidth = 1.6; g.beginPath();
    let on = false;
    v.candles.forEach((c, i) => {
      const p = v.lines[i][key];
      if (!(p > 0)) { on = false; return; }
      const px = x(c[0]), py = y(p);
      if (on) { g.lineTo(px, py); g.lineTo(px + step, py); } else { g.moveTo(px, py); g.lineTo(px + step, py); on = true; }
    });
    g.stroke();
  }
  drawCalm(g, x, plot, h);
  const cx = x(Math.floor(S.cursor / v.tf) * v.tf) + step / 2;
  for (const m of S.offer) {
    const mark = markPlace(m, x, y, step);
    if (!mark) continue;
    g.fillStyle = "#fff"; g.strokeStyle = m.v === "n" ? "#9aa3b2" : KINDS[m.k].color; g.lineWidth = 2;
    triangle(g, mark, 1.25); g.fill(); g.stroke();
  }
  for (const m of S.marks) {
    const mark = markPlace(m, x, y, step);
    if (!mark) continue;
    g.fillStyle = KINDS[m.k].color; g.strokeStyle = "#fff"; g.lineWidth = 1.5;
    triangle(g, mark, 1); g.stroke(); g.fill();
  }
  g.strokeStyle = "#2f6bff"; g.lineWidth = 1; g.setLineDash([4, 3]); g.beginPath(); g.moveTo(cx, 0); g.lineTo(cx, h); g.stroke(); g.setLineDash([]);
}

/* ── «Штиль»: полоска внизу графика там, где сделок мало (серая), поверх неё — где цена ещё и под китами; ромб — начало ── */
const CALM_KINDS = [
  { name: "Calm", color: "#8a949c", hours: "quiet", marks: "quietMarks" },
  { name: "Calm below whales", color: "#0f8b8d", hours: "hours", marks: "marks" },
];
function diamond(g, x, y, r) { g.beginPath(); g.moveTo(x, y - r); g.lineTo(x + r, y); g.lineTo(x, y + r); g.lineTo(x - r, y); g.closePath(); g.fill(); }
function drawCalm(g, x, plot, h) {
  if (!S.showCalm) return;
  const v = S.view, base = h - 22;
  CALM_KINDS.forEach((k, row) => {
    g.fillStyle = k.color;
    for (const t of S.calm[k.hours]) {
      const a = Math.max(v.a, t - HOUR), b = Math.min(v.b, t);
      if (b > a) g.fillRect(x(a), base, Math.max(1, x(b) - x(a)), 4);
    }
    /* ромб «под китами» ниже серого, чтобы начало в один и тот же час было видно обоими */
    for (const t of S.calm[k.marks]) if (t - HOUR >= v.a && t - HOUR < v.b) diamond(g, Math.min(plot - 6, Math.max(6, x(t - HOUR))), base - (row ? 8 : 18), row ? 6 : 4);
  });
}
/** Название признака в этот момент или пусто */
function calmAt(ms) {
  const k = CALM_KINDS.findLast((k) => S.calm[k.hours].some((t) => ms >= t - 1 && ms < t + HOUR - 1));
  return k?.name ?? "";
}
function drawCalmList() {
  const box = $("#calm");
  box.textContent = "";
  box.hidden = !S.showCalm;
  if (!S.showCalm) return;
  for (const k of CALM_KINDS) {
    const row = box.appendChild(el("div"));
    const head = row.appendChild(el("span", "muted", "◆ " + k.name + ": " + (S.calm[k.marks].length || "none yet")));
    head.style.color = k.color;
    for (const t of S.calm[k.marks]) {
      const b = el("button", null, new Date(t).toLocaleDateString("en-US", { month: "2-digit", day: "2-digit" }));
      b.type = "button";
      const week = later({ t }, 168);
      b.appendChild(el("span", "muted", week === "—" ? " · 7 d not passed" : " · 7 d " + week));
      b.onclick = () => moveTo(t - 1);
      row.appendChild(b);
    }
  }
  box.appendChild(el("p", "muted", "Calm: whale and mid-size trades over 24 h are at most half of usual. Below whales: also at least 85 % of whales entered above the price. For watching only: not proven, tokens that die show both."));
}

/** Где рисовать метку: свеча, на конец которой она поставлена; вне видимого куска — null. */
function markPlace(m, x, y, step) {
  const t = m.t - 1, candle = t >= S.view.a && t < S.view.b ? candleAt(t) : null;
  return candle ? { x: x(candle[0]) + step / 2, y: y(candle[4]), d: m.k === "b" ? 1 : -1 } : null;
}
/** Треугольник под свечой (Buy, остриём вверх) или над ней (Sell). */
function triangle(g, { x, y, d }, size) {
  g.beginPath(); g.moveTo(x, y + 4 * d); g.lineTo(x - 7 * size, y + (4 + 13 * size) * d); g.lineTo(x + 7 * size, y + (4 + 13 * size) * d); g.closePath();
}

/* ── Подписанные кошельки: полосы «вошёл — вышел — держит» раскрываются плашкой меток; шкала времени и линия курсора те же, что у графика ── */
const shortAddr = (a) => a.slice(0, 6) + "…" + a.slice(-4);
const day = (ms) => new Date(ms).toLocaleDateString("en-US", { month: "2-digit", day: "2-digit" });
function buildTagged() {
  const d = S.data;
  S.tagged = !S.labels?.signedIn ? [] : d.holders.w.flatMap((wallet, i) => {
    const label = shownLabel(S.labels, wallet, d.key);
    if (!label) return [];
    const tl = walletTimeline(d, i, S.last);
    return tl.spans.length ? [{ wallet, name: label.name || shortAddr(wallet), category: label.category, color: categoryColor(label.category), ...tl }] : [];
  });
  /* держащие сверху по доле, вышедшие ниже — недавние первыми */
  S.tagged.sort((a, b) => b.held - a.held || (a.held ? (b.now ?? 0) - (a.now ?? 0) : b.spans.at(-1).to - a.spans.at(-1).to));
}
/** Строки полос строятся один раз на токен; положение полос и состояние под курсором обновляет drawLanes. */
function buildLanes() {
  const box = $("#lanelist");
  box.textContent = "";
  $("#lanecount").textContent = "Labeled wallets: " + S.tagged.length + " · holding now " + S.tagged.filter((w) => w.held).length + " · a thicker bar means a larger share";
  S.lanes = S.tagged.map((w) => {
    const row = el("div", "lane"), head = el("div", "head"), mark = el("i"), status = el("b"), track = el("div", "track");
    mark.style.background = w.color;
    head.append(mark, el("span", "n", w.name), el("span", "muted", categoryName(w.category) + " · " + shortAddr(w.wallet)), status);
    const bars = w.segments.map((s) => {
      const bar = el("i");
      /* толщина растёт с долей; у мелких остатков долей нет */
      bar.style.height = (s.pct == null ? 3 : Math.min(16, 4 + s.pct * 3)) + "px";
      bar.style.background = w.color;
      track.appendChild(bar);
      return { bar, a: s.a, b: s.b };
    });
    const parts = w.spans.map((s) => (s.from ? "entered " + day(s.from) : "held from the start of data") + (s.to ? " → exited " + day(s.to) : " → still holds"));
    row.append(head, track, el("div", "muted", parts.join(", ") + (w.peak != null ? " · peak " + pct2(w.peak) : "")));
    box.appendChild(row);
    return { w, status, bars };
  });
  if (S.lanes.length) box.appendChild(el("div", "cur"));
}
/** Полосы показывают тот же отрезок, что и график, а линия курсора стоит в том же месте; справа — состояние на этот момент. */
function drawLanes(ms, latest) {
  if ($("#lanes").hidden || !S.lanes.length) return;
  const v = S.view, plot = $("#chart").clientWidth - AXIS, box = $("#lanelist");
  const x = (t) => (Math.min(v.b, Math.max(v.a, t)) - v.a) / (v.b - v.a) * plot;
  box.style.setProperty("--plot", plot + "px");
  box.querySelector(".cur").style.left = x(Math.floor(S.cursor / v.tf) * v.tf + v.tf / 2) + "px";
  for (const { w, status, bars } of S.lanes) {
    for (const { bar, a, b } of bars) {
      const from = x(a ?? S.first), width = x(b) - from;
      bar.hidden = b <= v.a || (a ?? S.first) >= v.b;
      bar.style.left = Math.min(from, plot - 2) + "px"; bar.style.width = Math.max(2, width) + "px";
    }
    const now = walletAt(w, ms, latest);
    status.textContent = now.state === "holds" ? "Holds" + (now.pct != null ? " " + pct2(now.pct) : "") : now.state === "before" ? "Not in yet" : "Exited " + day(now.at);
    status.className = now.state === "holds" ? "on" : "muted";
  }
}

/** Полоса всей истории: где мы сейчас и что видно на графике. */
function drawOverview() {
  const { g, w, h } = canvasCtx($("#over")), d = S.data;
  const logs = d.hours.map((c) => Math.log(c[4])), lo = Math.min(...logs), hi = Math.max(...logs);
  const x = (t) => ((t - S.first) / (S.last - S.first || 1)) * (w - AXIS);
  g.strokeStyle = "#9aa3b2"; g.beginPath();
  d.hours.forEach((c, i) => g[i ? "lineTo" : "moveTo"](x(c[0]), h - 4 - ((logs[i] - lo) / (hi - lo || 1)) * (h - 8)));
  g.stroke();
  const left = Math.max(1, x(S.view.a)), width = Math.max(3, Math.min(w - AXIS, x(S.view.b)) - left);
  g.strokeStyle = "#2f6bff"; g.lineWidth = 1.5;
  if (S.range) { g.fillStyle = "rgba(47,107,255,.12)"; g.fillRect(left, 1, width, h - 2); }
  g.strokeRect(left, 1, width, h - 2);
  /* ручки на краях выбранного куска */
  if (S.range) { g.fillStyle = "#2f6bff"; for (const px of [left, left + width]) g.fillRect(px - 3, h / 2 - 10, 6, 20); }
  $("#allhistory").hidden = !S.range;
  $("#range").textContent = S.range ? when(S.range.a) + " — " + when(S.range.b) + (S.view.tf !== SCALES[S.scale].tf ? " · candles " + S.view.tf / MIN + " min (range is too long for shorter ones)" : "") : "Drag on the strip below to show a part of the history";
}

/** Последняя свеча видимого куска не позже t. */
const candleAt = (t) => {
  const list = S.view.candles;
  let lo = 0, hi = list.length;
  while (lo < hi) { const m = (lo + hi) >> 1; if (list[m][0] <= t) lo = m + 1; else hi = m; }
  return list[lo - 1] ?? null;
};
const fmtE = (p) => fmtCap(p * S.data.supply);
const vsMedian = (rate, medianW) => (rate > 0 && medianW > 0 ? (rate >= medianW ? "+" : "−") + nf(1).format(Math.abs(rate / medianW - 1) * 100) + " %" : null);

/** Элемент на конец свечи под курсором. */
function drawWall() {
  const d = S.data, v = S.view, t = Math.floor(S.cursor / v.tf) * v.tf, end = Math.min(t + v.tf - 1, S.last);
  const latest = d.priceAt != null && end >= d.priceAt;
  const candle = candleAt(t);
  const rate = latest ? d.price : candle?.[4];
  const w = wallInputs(statesAt(d, latest ? d.priceAt : end), { excluded: S.excluded, fishMin: d.fishMinPct });
  const face = wallFace({ whales: w.whales, rate, mine: null, medianW: w.medianW, medianM: w.medianM, fmtE, pctFmt: pct2, fishMin: String(d.fishMinPct) });
  const box = $("#wall"), info = $("#levels");
  box.textContent = ""; info.textContent = "";
  drawChips(latest ? d.priceAt : end);
  drawLanes(latest ? d.priceAt : end, latest);
  drawBay(latest ? null : end);
  $("#moment").textContent = (latest ? "Now (" + when(d.priceAt) + "), same numbers as the Bay" : "As of " + when(end + 1)) + (S.showCalm && calmAt(latest ? d.priceAt : end) ? " · ◆ " + calmAt(latest ? d.priceAt : end) : "");
  drawLevelsChip(face);
  if (!face) { box.appendChild(el("span", "muted", "Fewer than three whales: the wall is not shown")); return; }
  box.append(...face.parts);
  info.appendChild(el("div", "t", face.title));
  for (const l of face.levels) {
    const row = el("div", "lv"), sw = el("i");
    sw.style.background = COLORS[l.key];
    row.append(sw, el("span", null, l.label), el("b", null, l.value), el("span", "muted", l.note));
    info.appendChild(row);
  }
  const vs = vsMedian(rate, w.medianW);
  if (vs) info.appendChild(el("div", "t", "Market vs whale median: " + vs));
}

/* ── Киты выше рынка и медианы: на плашке — «сколько из скольких вошли выше» и рынок против медианы, строки — по щелчку ── */
const LEVELS_ICON = '<svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M4 6h16"/><path d="M4 12h16"/><path d="M4 18h10"/></svg>';
function drawLevelsChip(face) {
  const chip = $("#chip-levels"), open = S.open === "levels", lines = el("span", "lines"), w = face?.w;
  chip.innerHTML = LEVELS_ICON;
  const vs = w ? vsMedian(w.rate, w.medianW) : null, above = w?.above != null ? w.above + "/" + w.n : "—";
  lines.appendChild(el("b", null, above));
  if (vs) lines.appendChild(el("b", vs.startsWith("+") ? "up" : "down", vs));
  chip.append(lines, el("span", "arr", open ? "▴" : "▾"));
  chip.title = face ? face.title + (vs ? ". Market vs whale median: " + vs : "") : "Fewer than three whales";
  chip.setAttribute("aria-label", chip.title); chip.setAttribute("aria-expanded", String(open));
}

/* ── Плашки на момент под курсором: кошельки с балансом и подписанные среди них; по щелчку — из чего число состоит ── */
const ICONS = {
  wallets: '<svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M17 8V5a1 1 0 0 0-1-1H6a2 2 0 0 0 0 4h12a1 1 0 0 1 1 1v3m0 4v3a1 1 0 0 1-1 1H6a2 2 0 0 1-2-2V6"/><path d="M20 12v4h-4a2 2 0 0 1 0-4h4"/></svg>',
  labels: '<svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M7.5 7.5h.01"/><path d="M3 6v5.172a2 2 0 0 0 .586 1.414l7.71 7.71a2.41 2.41 0 0 0 3.408 0l5.592-5.592a2.41 2.41 0 0 0 0-3.408l-7.71-7.71A2 2 0 0 0 11.172 3H6a3 3 0 0 0-3 3z"/></svg>',
};
/* ── Залив на выбранный момент: сама страница Залива в рамке, поэтому всё новое в Заливе появляется и здесь ── */
const BAY_ICON = '<svg width="24" height="17" viewBox="0 0 46 32" aria-hidden="true" fill="currentColor"><ellipse cx="26" cy="16" rx="17" ry="8"/><polygon points="12,16 1,8 1,24"/></svg>';
let bayShown = null, bayTimer = 0;
/** at — мс прошлого момента или null (сейчас). Рамка грузится один раз на токен, дальше моменту меняют сообщением. */
function drawBay(at) {
  const chip = $("#chip-bay"), open = S.open === "bay", box = $("#bayframe"), key = S.data.key;
  chip.innerHTML = BAY_ICON;
  chip.append(el("b", null, "Bay"), el("span", "arr", open ? "▴" : "▾"));
  chip.title = "The Bay at the moment under the cursor"; chip.setAttribute("aria-expanded", String(open));
  box.hidden = !open;
  clearTimeout(bayTimer);
  if (!open) return;
  if (bayShown?.key !== key) {
    box.src = "/bay/" + encodeURIComponent(key) + "?embed=1" + (at ? "&at=" + at : "");
    bayShown = { key, at };
  } else if (bayShown.at !== at) {
    /* пока курсор тащат, сервер не пересчитывает каждый шаг */
    bayTimer = setTimeout(() => { bayShown.at = at; box.contentWindow.postMessage({ bayAt: at }, location.origin); }, 500);
  }
}
/* страница в рамке могла загрузиться позже, чем переставили курсор */
$("#bayframe").addEventListener("load", () => { if (bayShown) setTimeout(() => $("#bayframe").contentWindow.postMessage({ bayAt: bayShown.at }, location.origin), 1500); });

function drawChips(ms) {
  const d = S.data, groups = holdersAt(d, ms), count = [0, 0, 0, 0];
  let labeled = 0;
  groups.forEach((g, i) => {
    if (!g) return;
    count[g]++;
    const label = S.labels?.signedIn ? shownLabel(S.labels, d.holders.w[i], d.key) : null;
    if (label) labeled++;
  });
  const rows = {
    wallets: [["Whales", "from 1 %", count[3]], ["Mid-size", d.fishMinPct + "–1 %", count[2]], ["Small", "under " + d.fishMinPct + " %", count[1]]],
  };
  const total = { wallets: count[1] + count[2] + count[3], labels: labeled }, title = { wallets: "Wallets with a balance", labels: "Labeled wallets with a balance" };
  for (const key of ["wallets", "labels"]) {
    const chip = $("#chip-" + key), open = S.open === key;
    chip.innerHTML = ICONS[key];
    chip.append(el("b", null, String(total[key])), el("span", "arr", open ? "▴" : "▾"));
    chip.title = title[key] + ": " + total[key];
    chip.setAttribute("aria-label", chip.title); chip.setAttribute("aria-expanded", String(open));
  }
  const panel = $("#chip-panel");
  const hour = tradeCounts(d.deals ?? [], ms, HOUR, S.excluded);
  drawTradeChip(hour);
  /* метки раскрываются полосами «вошёл — вышел», а не строками в общей панели; без подписанных кошельков — строка в панели */
  const lanes = S.open === "labels" && S.tagged.length > 0;
  $("#lanes").hidden = !lanes;
  panel.hidden = !S.open || S.open === "levels" || S.open === "bay" || lanes; panel.textContent = "";
  $("#levels").hidden = S.open !== "levels";
  if (!S.open || S.open === "levels" || S.open === "bay" || lanes) return;
  if (S.open === "labels") { panel.appendChild(el("div", "muted", "No labeled wallets")); return; }
  if (S.open === "trades") { listTrades(panel, hour, tradeCounts(d.deals ?? [], ms, 3 * HOUR, S.excluded), ms); return; }
  for (const [name, range, n] of rows[S.open]) {
    const line = el("div", "row"), left = el("span", null, name);
    if (range) left.appendChild(el("span", "muted", " " + range));
    line.append(left, el("b", null, String(n)));
    panel.appendChild(line);
  }
}

/* ── Сделки китов и средних до момента под курсором: на плашке — за час, по щелчку — за час и за три ── */
const TRADERS = [[3, "Whales", "#F2B705"], [2, "Mid-size", COLORS.mid]];
const TRADE_ICON = '<svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="m16 3 4 4-4 4"/><path d="M20 7H4"/><path d="m8 21-4-4 4-4"/><path d="M4 17h16"/></svg>';
function drawTradeChip(hour) {
  const chip = $("#chip-trades"), open = S.open === "trades", lines = el("span", "lines");
  chip.innerHTML = TRADE_ICON;
  for (const [g, , color] of TRADERS) {
    const line = el("b"), dash = el("i");
    dash.style.background = color;
    line.append(dash, String(hour[g].n));
    lines.appendChild(line);
  }
  chip.append(lines, el("span", "span", "1h"), el("span", "arr", open ? "▴" : "▾"));
  chip.title = "Trades in the last hour: whales " + hour[3].n + ", mid-size " + hour[2].n;
  chip.setAttribute("aria-label", chip.title); chip.setAttribute("aria-expanded", String(open));
}
function listTrades(panel, hour, three, ms) {
  panel.classList.add("wide");
  panel.appendChild(el("div", "muted", "Trades before " + when(ms)));
  const table = el("table"), head = table.insertRow();
  for (const text of ["", "1 hour", "3 hours"]) head.appendChild(el("th", "muted", text));
  for (const [g, name, color] of TRADERS) {
    const row = table.insertRow(), first = row.insertCell(), dash = el("i");
    dash.style.background = color;
    first.append(dash, name, el("div", "muted", g === 3 ? "from 1 %" : S.data.fishMinPct + "–1 %"));
    for (const c of [hour[g], three[g]]) {
      const cell = row.insertCell(), split = el("div");
      split.append(el("span", "up", "▲ " + c.buy), " ", el("span", "down", "▼ " + c.sell));
      cell.append(el("b", null, String(c.n)), split, el("div", "muted", c.wallets + (c.wallets === 1 ? " wallet" : " wallets")));
    }
  }
  panel.appendChild(table);
}


/* ── Метки: сохраняются в браузере и в адресе страницы, ссылкой их можно передать ── */
const storeKey = (key) => "baleen-history-marks:" + key;
const offerKey = (key) => "baleen-history-offer:" + key;
const pageUrl = () => location.origin + location.pathname + "?t=" + encodeURIComponent(S.data.key)
  + (S.marks.length ? "&m=" + encodeMarks(S.marks) : "") + (S.offer.length ? "&p=" + encodeMarks(S.offer) : "");
function saveMarks() {
  S.marks.sort((a, b) => a.t - b.t);
  history.replaceState(null, "", pageUrl());
  try {
    localStorage.setItem(storeKey(S.data.key), encodeMarks(S.marks));
    localStorage.setItem(offerKey(S.data.key), encodeMarks(S.offer));
  } catch { /* без запоминания */ }
  $("#link").textContent = "";
}
/** Момент, на который элемент показывает стену под курсором, мс (целые секунды). */
const momentOf = (t) => Math.floor(Math.min(Math.floor(t / S.view.tf) * S.view.tf + S.view.tf, S.last) / 1000) * 1000;
/** Своя метка убирается вместе с согласием на предложенную в той же точке. */
function removeMark(m) {
  S.marks.splice(S.marks.indexOf(m), 1);
  for (const p of S.offer) if (p.v === "y" && same(p, m)) p.v = "";
  saveMarks(); draw(); drawMarks();
}
/** Предложенная точка убирается совсем; принятая её копия в своих метках остаётся. */
function removeOffer(p) {
  S.offer.splice(S.offer.indexOf(p), 1);
  S.at = Math.max(0, Math.min(S.at, S.offer.length - 1));
  saveMarks(); draw(); drawMarks();
}
/** Клик в режиме Delete: ближайший к месту клика треугольник. Своя метка нарисована поверх предложенной и уходит первой. */
function removeNear() {
  const v = S.view, reach = Math.max(v.tf, ((v.b - v.a) / ($("#chart").clientWidth - AXIS)) * 10);
  const distance = (m) => Math.abs(Math.floor((m.t - 1) / v.tf) * v.tf + v.tf / 2 - S.cursor);
  const nearest = (list) => list.filter((m) => distance(m) <= reach).sort((a, b) => distance(a) - distance(b))[0];
  const own = nearest(S.marks), offered = nearest(S.offer);
  if (own && (!offered || distance(own) <= distance(offered))) removeMark(own);
  else if (offered) removeOffer(offered);
}
/** Клик в режиме Buy или Sell: метка на свече под курсором ставится; повторный клик той же кнопкой снимает. */
function toggleMark() {
  const t = Math.floor(S.cursor / S.view.tf) * S.view.tf;
  const same = S.marks.findIndex((m) => m.k === S.mode && m.t > t && m.t <= t + S.view.tf);
  if (same >= 0) S.marks.splice(same, 1); else S.marks.push({ t: momentOf(S.cursor), k: S.mode, n: "" });
  saveMarks(); draw(); drawMarks();
}
function drawMarks() {
  const d = S.data, box = $("#marks");
  box.textContent = "";
  $("#count").textContent = "Points: " + S.marks.length;
  for (const m of S.marks) {
    const row = el("div", "mk"), go = el("button", "go", (m.k === "b" ? "▲ " : "▼ ") + KINDS[m.k].name + " · " + when(m.t));
    go.type = "button"; go.style.color = KINDS[m.k].color; go.onclick = () => moveTo(m.t - 1);
    const note = el("input"); note.type = "text"; note.value = m.n; note.maxLength = 120; note.placeholder = "Why? (optional)"; note.setAttribute("aria-label", "Note");
    note.onchange = () => { m.n = note.value.trim(); saveMarks(); };
    const del = el("button", null, "✕"); del.type = "button"; del.setAttribute("aria-label", "Delete point");
    del.onclick = () => removeMark(m);
    row.append(go, el("span", "muted", pointInfo(m)), note, del);
    box.appendChild(row);
  }
  drawOffer();
}
const same = (a, b) => a.t === b.t && a.k === b.k;
/** Цена в точке и её отклонение от медианы китов в тот момент. */
function pointInfo(m) {
  const d = S.data, latest = d.priceAt != null && m.t >= d.priceAt - 999, rate = latest ? d.price : priceBefore(m.t);
  const w = wallInputs(statesAt(d, latest ? d.priceAt : m.t), { excluded: S.excluded, fishMin: d.fishMinPct });
  const vs = w.whales.length >= 3 ? vsMedian(rate, w.medianW) : null;
  return (rate > 0 ? fmtE(rate) : "") + (vs ? " · " + vs + " to median" : "");
}
/** Что стало с ценой через столько часов после точки; ещё не наступило — тире. */
function later(m, hours) {
  const t = m.t + hours * HOUR, from = priceBefore(m.t), to = t <= S.last ? priceBefore(t) : null;
  return from > 0 && to > 0 ? (to >= from ? "+" : "−") + nf(0).format(Math.abs(to / from - 1) * 100) + " %" : "—";
}

/* ── Предложенные точки (параметр p): отдельный слой, свои метки не трогает; ответ y/n возвращается той же ссылкой ── */
function drawOffer() {
  const box = $("#offers");
  box.textContent = "";
  $("#offer").hidden = !S.offer.length;
  const n = (v) => S.offer.filter((p) => p.v === v).length;
  $("#offercount").textContent = "Suggested: " + S.offer.length + " · accepted " + n("y") + " · rejected " + n("n");
  S.offer.forEach((p, i) => {
    const row = el("div", "mk"), go = el("button", "go", (p.k === "b" ? "△ " : "▽ ") + KINDS[p.k].name + " · " + when(p.t));
    go.type = "button"; go.style.color = KINDS[p.k].color; go.onclick = () => showOffer(i);
    const info = el("span", "muted", pointInfo(p) + " · after 24 h " + later(p, 24) + " · after 7 d " + later(p, 168));
    const answer = el("span", "group");
    for (const [v, label] of [["y", "Accept"], ["n", "Reject"]]) {
      const b = el("button", null, label); b.type = "button"; b.setAttribute("aria-pressed", String(p.v === v));
      b.onclick = () => judge(p, v);
      answer.appendChild(b);
    }
    const del = el("button", null, "✕"); del.type = "button"; del.setAttribute("aria-label", "Delete suggested point");
    del.onclick = () => removeOffer(p);
    answer.appendChild(del);
    row.append(go, info, answer);
    if (p.n) row.appendChild(el("p", "why", p.n));
    if (i === S.at) row.classList.add("on");
    box.appendChild(row);
  });
}
function showOffer(i) {
  S.at = (i + S.offer.length) % S.offer.length;
  moveTo(S.offer[S.at].t - 1);
  drawOffer();
}
/** Принятая точка копируется в свои метки; снятое согласие убирает копию, если к ней нет заметки. */
function judge(p, v) {
  const was = p.v;
  p.v = was === v ? "" : v;
  const mine = S.marks.findIndex((m) => same(m, p));
  if (p.v === "y" && mine < 0) S.marks.push({ t: p.t, k: p.k, n: "" });
  else if (was === "y" && p.v !== "y" && mine >= 0 && !S.marks[mine].n) S.marks.splice(mine, 1);
  S.at = S.offer.indexOf(p);
  saveMarks(); draw(); drawMarks();
}
/** Цена на момент метки: на границе часа — закрытие часовой свечи, как на элементе; внутри часа — последней минутной. */
function priceBefore(t) {
  const lastBefore = (list) => {
    let lo = 0, hi = list.length;
    while (lo < hi) { const m = (lo + hi) >> 1; if (list[m][0] < t) lo = m + 1; else hi = m; }
    return list[lo - 1]?.[4];
  };
  return (t % HOUR ? lastBefore(S.data.minutes) : null) ?? lastBefore(S.data.hours);
}

function draw() {
  drawChart(); drawOverview(); drawWall();
  const s = $("#slider");
  s.min = S.view.a; s.max = Math.min(S.view.b - S.view.tf, S.last); s.step = S.view.tf; s.value = Math.floor(S.cursor / S.view.tf) * S.view.tf;
  for (const b of document.querySelectorAll("#scales button")) b.setAttribute("aria-pressed", String(+b.dataset.s === S.scale));
}

const rebuild = () => { buildView(); draw(); };
/** Курсор в пределах окна только перерисовывается; вышел за край — окно переезжает за ним. */
function moveTo(t) {
  S.cursor = clampT(t);
  if (S.cursor < S.view.a || S.cursor >= S.view.b) rebuild(); else draw();
}

function pointer(canvas, handler, tap) {
  const at = (e) => { const r = canvas.getBoundingClientRect(); handler(Math.min(0.999, Math.max(0, (e.clientX - r.left) / (r.width - AXIS)))); };
  /* клик без протяжки: протяжка только двигает момент и меток не ставит */
  let from = null;
  canvas.addEventListener("pointerdown", (e) => { canvas.setPointerCapture(e.pointerId); from = [e.clientX, e.clientY]; at(e); });
  canvas.addEventListener("pointermove", (e) => { if (e.buttons) { at(e); if (from && Math.hypot(e.clientX - from[0], e.clientY - from[1]) > 6) from = null; } });
  canvas.addEventListener("pointerup", () => { if (from && tap) tap(); from = null; });
}
pointer($("#chart"), (f) => moveTo(S.view.a + f * (S.view.b - S.view.a)), () => { if (S.mode === "x") removeNear(); else if (S.mode) toggleMark(); });
/* по полосам кошельков курсор переносится так же, как по графику: клик или протяжка; движение мыши без нажатия его не трогает */
let laneAt = null;
function moveByLane(e) {
  const track = e.target.closest(".track");
  if (!track || (e.type === "pointermove" && !e.buttons)) return;
  const f = Math.min(0.999, Math.max(0, (e.clientX - track.getBoundingClientRect().left) / ($("#chart").clientWidth - AXIS)));
  const first = laneAt === null;
  laneAt = f;
  if (first) requestAnimationFrame(() => { moveTo(S.view.a + laneAt * (S.view.b - S.view.a)); laneAt = null; });
}
$("#lanelist").addEventListener("pointerdown", moveByLane);
$("#lanelist").addEventListener("pointermove", moveByLane);
/* Полоса всей истории: протяжка по пустому месту выделяет кусок, края меняют его длину, середина сдвигает;
   клик без протяжки только переносит момент. */
let drag = null, queued = false;
const overAt = (e) => {
  const r = $("#over").getBoundingClientRect(), plot = r.width - AXIS, px = e.clientX - r.left;
  return { px, t: clampT(S.first + (px / plot) * (S.last - S.first)), x: (t) => ((t - S.first) / (S.last - S.first || 1)) * plot };
};
/** Перерисовка не чаще кадра: на длинной истории она не мгновенная. */
const schedule = () => { if (queued) return; queued = true; requestAnimationFrame(() => { queued = false; rebuild(); }); };
function select(a, b) {
  const shortest = Math.min(MIN_RANGE, S.last - S.first);
  if (b - a < shortest) { b = Math.min(S.last, a + shortest); a = b - shortest; }
  S.range = a <= S.first && b >= S.last ? null : { a, b };
  S.scale = S.range ? scaleFor(b - a) : 60;
  S.cursor = Math.min(b, Math.max(a, S.cursor));
}
$("#over").addEventListener("pointerdown", (e) => {
  $("#over").setPointerCapture(e.pointerId);
  const { px, t, x } = overAt(e), r = S.range, near = 10;
  const mode = r && Math.abs(px - x(r.a)) <= near ? "a" : r && Math.abs(px - x(r.b)) <= near ? "b" : r && t > r.a && t < r.b ? "move" : "new";
  drag = { mode, px, t, from: r?.a, length: r ? r.b - r.a : 0, moved: false };
});
$("#over").addEventListener("pointermove", (e) => {
  if (!drag) return;
  const { px, t } = overAt(e);
  if (!drag.moved && Math.abs(px - drag.px) < 5) return;
  drag.moved = true;
  if (drag.mode === "a") select(Math.min(t, S.range.b - MIN_RANGE), S.range.b);
  else if (drag.mode === "b") select(S.range.a, Math.max(t, S.range.a + MIN_RANGE));
  else if (drag.mode === "move") {
    const a = Math.min(Math.max(drag.from + t - drag.t, S.first), S.last - drag.length);
    S.range = { a, b: a + drag.length };
    S.cursor = Math.min(S.range.b, Math.max(a, S.cursor));
  } else select(Math.min(drag.t, t), Math.max(drag.t, t));
  schedule();
});
$("#over").addEventListener("pointerup", () => {
  if (drag && !drag.moved) { S.cursor = drag.t; rebuild(); }
  drag = null;
});
$("#over").addEventListener("pointercancel", () => { drag = null; });
$("#allhistory").onclick = () => { S.range = null; S.scale = 60; rebuild(); };
for (const key of ["wallets", "labels", "trades", "levels", "bay"]) $("#chip-" + key).onclick = () => { S.open = S.open === key ? null : key; drawWall(); };
$("#calmon").onclick = (e) => {
  S.showCalm = !S.showCalm;
  e.currentTarget.setAttribute("aria-pressed", String(S.showCalm));
  if (S.view) { draw(); drawCalmList(); }
};
$("#slider").addEventListener("input", (e) => moveTo(+e.target.value));
$("#prev").onclick = () => moveTo(Math.floor(S.cursor / S.view.tf) * S.view.tf - S.view.tf);
$("#next").onclick = () => moveTo(Math.floor(S.cursor / S.view.tf) * S.view.tf + S.view.tf);
for (const b of document.querySelectorAll("#scales button")) b.onclick = () => { S.scale = +b.dataset.s; rebuild(); };
window.addEventListener("resize", () => { if (S.view) draw(); });
for (const b of document.querySelectorAll("#modes button")) b.onclick = () => {
  S.mode = b.dataset.m;
  for (const x of document.querySelectorAll("#modes button")) x.setAttribute("aria-pressed", String(x === b));
};
$("#copy").onclick = async () => {
  const url = pageUrl();
  $("#link").textContent = url;
  try { await navigator.clipboard.writeText(url); $("#copy").textContent = "Copied"; setTimeout(() => { $("#copy").textContent = "Copy link"; }, 1500); }
  catch { /* буфер недоступен: ссылка показана строкой ниже */ }
};
$("#clear").onclick = () => {
  if (!S.marks.length || !confirm("Delete all your points on this token?")) return;
  S.marks = [];
  for (const p of S.offer) if (p.v === "y") p.v = "";
  saveMarks(); draw(); drawMarks();
};
$("#prevpoint").onclick = () => showOffer(S.at - 1);
$("#nextpoint").onclick = () => showOffer(S.at + 1);
$("#hideoffer").onclick = () => { S.offer = []; saveMarks(); draw(); drawMarks(); };

async function api(url) {
  const r = await fetch(url), j = await r.json().catch(() => ({}));
  if (!r.ok) throw Object.assign(new Error(j.error || r.statusText), { status: r.status });
  return j;
}

async function load(key) {
  msg("Loading…"); $("#view").hidden = true;
  try {
    const [d, labels] = await Promise.all([api("/api/admin/history?key=" + encodeURIComponent(key)), loadLabels()]);
    if (!d.built || !d.hours.length) { msg("No data for this token yet."); return; }
    S.data = d;
    S.labels = labels;
    S.excluded = new Set();
    if (labels.signedIn) d.wallets.forEach((a, i) => { if (shownLabel(labels, a, key)?.category === "service") S.excluded.add(i); });
    S.first = d.hours[0][0];
    S.last = Math.max(d.priceAt ?? 0, d.hours.at(-1)[0]);
    S.cursor = S.last;
    S.range = null;
    /* метки из ссылки главнее сохранённых в браузере, и только для своего токена; ссылка с одними
       предложенными точками (p без m) свои метки не заменяет */
    const own = new URLSearchParams(location.search).get("t") === key;
    const fromUrl = (name) => (own ? new RegExp("[?&]" + name + "=([^&]*)").exec(location.search)?.[1] : null);
    const stored = (name) => { try { return localStorage.getItem(name) || ""; } catch { return ""; } };
    S.marks = decodeMarks(fromUrl("m") ?? stored(storeKey(key)));
    /* ответы на те же предложенные точки, данные раньше, не теряются при повторном открытии ссылки */
    const before = decodeMarks(stored(offerKey(key)));
    S.offer = decodeMarks(fromUrl("p") ?? stored(offerKey(key))).map((p) => ({ ...p, v: p.v || before.find((b) => same(b, p))?.v || "" }));
    S.at = 0;
    if (fromUrl("p") && S.offer.length) S.cursor = clampT(S.offer[0].t - 1);
    saveMarks();
    buildTagged();
    buildLanes();
    S.calm = calmBelow(d, S.excluded);
    const notes = ["Past moments are rebuilt from wallet trades; the latest one is the stored positions. Check: " + d.check.matched + " of " + d.check.whales + " whales rebuilt exactly."];
    if (d.partial) notes.push(d.partial + " wallets have an incomplete trade history: early moments are less exact.");
    if (d.window) notes.push("This token was calculated over a limited window, not from launch.");
    notes.push("Minute candles older than a day are built from wallet trades and may miss some deals. Labels are today's.");
    $("#notes").textContent = notes.join(" ");
    $("#view").hidden = false; msg("");
    rebuild(); drawMarks(); drawCalmList();
  } catch (e) {
    msg(e.status === 401 || e.status === 403 ? "Sign in with the admin wallet on the “Tokens” page." : "Failed to load: " + e.message);
  }
}

(async () => {
  try {
    const list = (await api("/api/tokens")).filter((t) => t.built), sel = $("#token");
    for (const t of list) { const o = el("option", null, t.symbol); o.value = t.key; sel.appendChild(o); }
    const want = new URLSearchParams(location.search).get("t");
    if (list.some((t) => t.key === want)) sel.value = want;
    sel.onchange = () => load(sel.value);
    if (list.length) await load(sel.value); else msg("No tokens.");
  } catch (e) { msg("Failed to load: " + e.message); }
})();
