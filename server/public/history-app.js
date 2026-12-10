// Администратор: стена китов в прошлом. Токен, график с медианами и тот же элемент, что в Заливе, на выбранный момент.
import { wallFace } from "/wall-view.js";
import { loadLabels, shownLabel } from "/labels.js";
import { statesAt, wallInputs, bucketCandles } from "/history-core.js";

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
const S = { data: null, excluded: new Set(), scale: 60, cursor: 0, first: 0, last: 0, view: null };

const clampT = (t) => Math.min(S.last, Math.max(S.first, t));
const msg = (text) => { $("#msg").textContent = text; };

/** Свечи и медианы видимого куска; пересчитываются при смене масштаба и сдвиге окна. */
function buildView() {
  const { tf, span } = SCALES[S.scale], d = S.data;
  let a = S.first, b = S.last;
  if (span && S.last - S.first > span) {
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
  const cx = x(Math.floor(S.cursor / v.tf) * v.tf) + step / 2;
  g.strokeStyle = "#2f6bff"; g.lineWidth = 1; g.setLineDash([4, 3]); g.beginPath(); g.moveTo(cx, 0); g.lineTo(cx, h - 18); g.stroke(); g.setLineDash([]);
}

/** Полоса всей истории: где мы сейчас и что видно на графике. */
function drawOverview() {
  const { g, w, h } = canvasCtx($("#over")), d = S.data;
  const logs = d.hours.map((c) => Math.log(c[4])), lo = Math.min(...logs), hi = Math.max(...logs);
  const x = (t) => ((t - S.first) / (S.last - S.first || 1)) * (w - AXIS);
  g.strokeStyle = "#9aa3b2"; g.beginPath();
  d.hours.forEach((c, i) => g[i ? "lineTo" : "moveTo"](x(c[0]), h - 4 - ((logs[i] - lo) / (hi - lo || 1)) * (h - 8)));
  g.stroke();
  g.strokeStyle = "#2f6bff"; g.lineWidth = 1.5;
  g.strokeRect(Math.max(1, x(S.view.a)), 1, Math.max(3, Math.min(w - AXIS, x(S.view.b)) - Math.max(1, x(S.view.a))), h - 2);
}

/** Элемент на конец свечи под курсором. */
function drawWall() {
  const d = S.data, v = S.view, t = Math.floor(S.cursor / v.tf) * v.tf, end = Math.min(t + v.tf - 1, S.last);
  const latest = d.priceAt != null && end >= d.priceAt;
  const candle = v.candles.filter((c) => c[0] <= t).at(-1);
  const rate = latest ? d.price : candle?.[4];
  const w = wallInputs(statesAt(d, latest ? d.priceAt : end), { excluded: S.excluded, fishMin: d.fishMinPct });
  const fmtE = (p) => fmtCap(p * d.supply);
  const face = wallFace({ whales: w.whales, rate, mine: null, medianW: w.medianW, medianM: w.medianM, fmtE, pctFmt: pct2, fishMin: String(d.fishMinPct) });
  const box = $("#wall"), info = $("#levels");
  box.textContent = ""; info.textContent = "";
  $("#moment").textContent = latest ? "Now (" + when(d.priceAt) + "), same numbers as the Bay" : "As of " + when(end + 1);
  if (!face) { box.appendChild(el("span", "muted", "Fewer than three whales: the wall is not shown")); return; }
  box.append(...face.parts);
  info.appendChild(el("div", "t", face.title));
  for (const l of face.levels) {
    const row = el("div", "lv"), sw = el("i");
    sw.style.background = COLORS[l.key];
    row.append(sw, el("span", null, l.label), el("b", null, l.value), el("span", "muted", l.note));
    info.appendChild(row);
  }
  if (rate > 0 && w.medianW > 0) info.appendChild(el("div", "t", "Market vs whale median: " + (rate >= w.medianW ? "+" : "−") + nf(1).format(Math.abs(rate / w.medianW - 1) * 100) + " %"));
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

function pointer(canvas, handler) {
  const at = (e) => { const r = canvas.getBoundingClientRect(); handler(Math.min(0.999, Math.max(0, (e.clientX - r.left) / (r.width - AXIS)))); };
  canvas.addEventListener("pointerdown", (e) => { canvas.setPointerCapture(e.pointerId); at(e); });
  canvas.addEventListener("pointermove", (e) => { if (e.buttons) at(e); });
}
pointer($("#chart"), (f) => moveTo(S.view.a + f * (S.view.b - S.view.a)));
pointer($("#over"), (f) => { S.cursor = clampT(S.first + f * (S.last - S.first)); rebuild(); });
$("#slider").addEventListener("input", (e) => moveTo(+e.target.value));
$("#prev").onclick = () => moveTo(Math.floor(S.cursor / S.view.tf) * S.view.tf - S.view.tf);
$("#next").onclick = () => moveTo(Math.floor(S.cursor / S.view.tf) * S.view.tf + S.view.tf);
for (const b of document.querySelectorAll("#scales button")) b.onclick = () => { S.scale = +b.dataset.s; rebuild(); };
window.addEventListener("resize", () => { if (S.view) draw(); });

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
    S.excluded = new Set();
    if (labels.signedIn) d.wallets.forEach((a, i) => { if (shownLabel(labels, a, key)?.category === "service") S.excluded.add(i); });
    S.first = d.hours[0][0];
    S.last = Math.max(d.priceAt ?? 0, d.hours.at(-1)[0]);
    S.cursor = S.last;
    history.replaceState(null, "", "?t=" + encodeURIComponent(key));
    const notes = ["Past moments are rebuilt from wallet trades; the latest one is the stored positions. Check: " + d.check.matched + " of " + d.check.whales + " whales rebuilt exactly."];
    if (d.partial) notes.push(d.partial + " wallets have an incomplete trade history: early moments are less exact.");
    if (d.window) notes.push("This token was calculated over a limited window, not from launch.");
    notes.push("Minute candles older than a day are built from wallet trades and may miss some deals. Labels are today's.");
    $("#notes").textContent = notes.join(" ");
    $("#view").hidden = false; msg("");
    rebuild();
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
