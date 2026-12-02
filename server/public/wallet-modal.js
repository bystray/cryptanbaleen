/**
 * Окно «Сделки кошелька в токене» — по образцу окна основного проекта (assets/js/whale-trades-modal.js): плитки позиции и результата,
 * свечи токена со сделками кошелька (B — покупка, S — продажа, число — несколько сделок рядом, ромбы — переводы, жёлтый L — вход LIFO),
 * переключатель периода и таблица сделок. Данные — /api/trades (позиция и сделки кошелька, часовые свечи токена из потока).
 *
 * Под адресом — метка кошелька (/label-box.js) и значки других токенов базы, где у адреса есть история (/api/wallet-tokens, window.tokenIcon из token-id.js).
 *
 *   openWalletModal({ key, address, opener, unit })   unit: "cap" (капитализация) или "price"
 */

import { labelBox } from "/label-box.js";

const NS = "http://www.w3.org/2000/svg";
let asCapNow = () => true;
const HOUR = 3_600_000, DAY = 24 * HOUR;
const PERIODS = [
  { label: "1Д", span: DAY, step: HOUR }, { label: "1Н", span: 7 * DAY, step: HOUR }, { label: "2Н", span: 14 * DAY, step: HOUR },
  { label: "1М", span: 30 * DAY, step: 4 * HOUR }, { label: "3М", span: 90 * DAY, step: 12 * HOUR }, { label: "Всё", span: null, step: DAY },
];

const ru = (n, d = 0) => (n == null || !isFinite(n) ? "—" : Number(n).toLocaleString("ru-RU", { maximumFractionDigits: d }));
const usd = (v) => (v == null || !isFinite(v) ? "—" : (v < 0 ? "−" : "") + "$" + ru(Math.abs(v), Math.abs(v) < 10 ? 2 : 0));
const signedUsd = (v) => (v == null || !isFinite(v) ? "—" : (v >= 0 ? "+" : "−") + "$" + ru(Math.abs(v), Math.abs(v) < 10 ? 2 : 0));
const usdCents = (v) => (v == null || !isFinite(v) ? "—" : "$" + Number(v).toLocaleString("ru-RU", { minimumFractionDigits: 2, maximumFractionDigits: 2 }));
const px = (v) => (v == null || !isFinite(v) ? "—" : "$" + Number(v).toLocaleString("ru-RU", { maximumSignificantDigits: 4, maximumFractionDigits: 12 }));
const compact = (n) => {
  if (n == null || !isFinite(n)) return "—";
  const a = Math.abs(n);
  if (a >= 1e9) return ru(n / 1e9, 2) + " млрд";
  if (a >= 1e6) return ru(n / 1e6, 2) + " млн";
  if (a >= 1e3) return ru(n / 1e3, 1) + " тыс";
  return ru(n, a < 1 ? 4 : 0);
};
const capFmt = (v) => (v >= 1e6 ? "$" + ru(v / 1e6, 2) + " млн" : v >= 1e3 ? "$" + ru(v / 1e3, 1) + " тыс" : "$" + ru(v, 0));
const fmtDT = (ms) => new Date(ms).toLocaleString("ru-RU", { day: "2-digit", month: "2-digit", year: "2-digit", hour: "2-digit", minute: "2-digit" });
const fmtD = (ms) => new Date(ms).toLocaleDateString("ru-RU", { day: "2-digit", month: "2-digit" });
const shortAddr = (a) => a.slice(0, 6) + "…" + a.slice(-4);
const el = (tag, cls, text) => { const n = document.createElement(tag); if (cls) n.className = cls; if (text != null) n.textContent = text; return n; };
const sv = (tag, attrs) => { const n = document.createElementNS(NS, tag); for (const [k, v] of Object.entries(attrs || {})) n.setAttribute(k, v); return n; };

function ensureCss() {
  if (document.getElementById("wallet-modal-css")) return;
  const st = document.createElement("style");
  st.id = "wallet-modal-css";
  st.textContent = `
dialog.whale-modal { width: min(820px, calc(100vw - 24px)); max-height: calc(100vh - 24px); padding: 0; overflow: hidden; border: 1px solid var(--border); border-radius: 12px; background: var(--bg-surface, #fff); color: var(--text-primary, #15181d); box-shadow: 0 10px 40px rgba(0,0,0,.25); }
dialog.whale-modal::backdrop { background: rgba(0, 0, 0, .45); }
.whale-modal-inner { display: flex; flex-direction: column; max-height: calc(100vh - 24px); }
.whale-modal-head { display: flex; align-items: center; gap: 12px; padding: 12px 16px; border-bottom: 1px solid var(--border); }
.whale-modal-head h2 { margin: 0; font-size: 18px; }
.whale-modal-head .who { display: flex; flex-wrap: wrap; align-items: center; gap: 4px 8px; font-size: 14px; color: var(--text-muted); }
.whale-modal-head a { color: var(--accent); }
.whale-modal-others { display: flex; flex-wrap: wrap; align-items: center; gap: 4px; font-size: 12px; color: var(--text-muted); }
.whale-modal-others[hidden] { display: none; }
.whale-modal-others > span:first-child { margin-right: 6px; }
.whale-modal-others button { all: unset; cursor: pointer; box-sizing: border-box; display: inline-flex; align-items: center; justify-content: center; width: 36px; height: 36px; border-radius: 50%; }
.whale-modal-others button:hover { background: color-mix(in srgb, var(--accent) 12%, transparent); }
.whale-modal-others button:focus-visible { outline: 2px solid var(--accent); outline-offset: -2px; }
.whale-modal-others .tid-ic { width: 24px; height: 24px; color: var(--text-primary); }
.whale-modal-others .tid-ic .ph { font-size: 10px; }
.whale-modal-others .tid-ic { border-radius: 50%; }
.whale-modal-others > .sum { flex: 1 0 100%; }
/* ореол — знак итога по токену; яркость — держит или вышел; вышедший без итога серый */
.whale-modal-others button.win .tid-ic { box-shadow: 0 0 0 2px var(--bg-surface, #fff), 0 0 0 4.5px var(--buy, #1D9E75); }
.whale-modal-others button.loss .tid-ic { box-shadow: 0 0 0 2px var(--bg-surface, #fff), 0 0 0 4.5px var(--sell, #E24B4A); }
.whale-modal-others button.gone .tid-ic { opacity: .55; }
.whale-modal-others button.gone:not(.win, .loss) .tid-ic { opacity: .35; filter: grayscale(1); }
.whale-modal-body { overflow-y: auto; padding: 16px; display: grid; gap: 16px; }
.whale-modal-body > * { min-width: 0; }
.whale-modal-x { min-width: 44px; min-height: 44px; border: 0; background: transparent; color: inherit; font-size: 22px; cursor: pointer; border-radius: 10px; }
.whale-modal-addr { min-height: 44px; padding: 0 8px; border: 0; background: transparent; color: inherit; cursor: pointer; font-family: ui-monospace, Consolas, monospace; font-size: 12px; text-decoration: underline dotted; text-underline-offset: 3px; }
.whale-modal .tiles { display: grid; grid-template-columns: repeat(auto-fit, minmax(min(180px, 100%), 1fr)); gap: 12px; }
.whale-modal .stat-tile { border: 1px solid var(--border); border-radius: 12px; padding: 12px 14px; min-width: 0; overflow-wrap: anywhere; }
.whale-modal .stat-label { color: var(--text-muted); font-size: 14px; }
.whale-modal .stat-value { font-size: 24px; font-weight: 700; letter-spacing: -.02em; font-variant-numeric: tabular-nums; }
.whale-modal .stat-note { color: var(--text-muted); font-size: 12px; margin-top: 2px; }
.whale-modal .up { color: var(--buy, #1D9E75); } .whale-modal .down { color: var(--sell, #E24B4A); } .whale-modal td.tr-in { color: #378ADD; } .whale-modal td.tr-out { color: #888780; }
.whale-modal .chart-head { display: flex; flex-wrap: wrap; align-items: baseline; gap: 4px 12px; }
.whale-modal .chart-head h3 { margin: 0; font-size: 15px; } .whale-modal .muted { color: var(--text-muted); font-size: 12px; margin: 2px 0; }
.whale-modal .plot { position: relative; margin-top: 6px; }
.whale-modal .period-bar { display: inline-flex; gap: 2px; margin-top: 4px; }
.whale-modal .chart-link { all: unset; cursor: pointer; padding: 2px 8px; border-radius: 6px; font-size: 13px; color: var(--text-muted); }
.whale-modal .chart-link:hover { color: var(--accent); text-decoration: underline; }
.whale-modal .chart-link[aria-pressed="true"] { color: var(--text-primary); background: var(--surface-1, rgba(127,127,127,.12)); font-weight: 600; text-decoration: none; }
.whale-modal .legend { display: flex; flex-wrap: wrap; gap: 4px 16px; margin-top: 6px; font-size: 12px; color: var(--text-muted); }
.whale-modal .legend i { display: inline-block; width: 10px; height: 10px; border-radius: 50%; margin-right: 5px; vertical-align: -1px; }
.whale-modal .tip { position: absolute; z-index: 3; pointer-events: none; max-width: 300px; padding: 6px 9px; border-radius: 8px; border: 1px solid var(--border-strong, #c9cfd8); background: var(--bg-surface, #fff); box-shadow: 0 4px 14px rgba(20,30,60,.18); font-size: 12px; line-height: 1.35; white-space: pre-line; display: none; }
.whale-modal .trades-wrap { max-height: 320px; overflow: auto; border: 1px solid var(--border); border-radius: 10px; }
.whale-modal table { width: 100%; border-collapse: collapse; font-variant-numeric: tabular-nums; }
.whale-modal th, .whale-modal td { padding: 6px 10px; border-bottom: 1px solid var(--border); text-align: left; white-space: nowrap; font-size: 13px; }
.whale-modal th { position: sticky; top: 0; background: var(--bg-surface, #fff); color: var(--text-muted); font-size: 12px; }
.whale-modal td.num, .whale-modal th.num { text-align: right; }
.whale-modal .filters { display: flex; flex-wrap: wrap; gap: 6px; margin: 6px 0 2px; }
.whale-modal .chip { all: unset; cursor: pointer; padding: 2px 10px; border: 1px solid var(--border-strong, #c9cfd8); border-radius: 999px; font-size: 12px; color: var(--text-muted); }
.whale-modal .chip[aria-pressed="true"] { color: var(--text-primary); border-color: var(--accent); }
.whale-modal .cpy { all: unset; cursor: pointer; margin-left: 6px; padding: 0 3px; font-size: 12px; color: var(--text-muted); border-radius: 4px; }
.whale-modal .cpy:hover, .whale-modal .cpy:focus-visible { color: var(--accent); }
.whale-modal .cpy:focus-visible { outline: 2px solid var(--accent); }
.whale-modal .lnk { all: unset; cursor: pointer; color: var(--accent); font-family: ui-monospace, Consolas, monospace; font-size: 12px; text-decoration: underline dotted; }
.whale-modal .unit { all: unset; cursor: pointer; padding: 2px 10px; border: 1px solid var(--border-strong, #c9cfd8); border-radius: 999px; font-size: 12px; color: var(--text-primary); }
`;
  document.head.appendChild(st);
}

async function getJson(path) { const r = await fetch(path); const j = await r.json(); if (!r.ok) throw new Error(j.error || r.status); return j; }

/** Укрупнение часовых свечей до шага периода. candles: [[ms, o, h, l, c]]. */
function rebin(candles, step) {
  if (step <= HOUR) return candles;
  const out = [];
  for (const c of candles) {
    const t = Math.floor(c[0] / step) * step, last = out[out.length - 1];
    if (last && last[0] === t) { last[2] = Math.max(last[2], c[2]); last[3] = Math.min(last[3], c[3]); last[4] = c[4]; } else out.push([t, c[1], c[2], c[3], c[4]]);
  }
  return out;
}

function niceTicks(hi, n = 4) {
  const raw = hi / n, mag = Math.pow(10, Math.floor(Math.log10(raw || 1))), f = raw / mag;
  const step = (f <= 1 ? 1 : f <= 2 ? 2 : f <= 5 ? 5 : 10) * mag;
  const out = [];
  for (let v = 0; v <= hi * 1.001; v += step) out.push(v);
  return out;
}

/* Адрес в таблицах — кнопка, открывающая другой кошелёк, её текст не выделить: рядом отдельная кнопка «копировать» */
function copyBtn(address) {
  const b = el("button", "cpy", "⧉"); b.type = "button"; b.title = "Скопировать адрес " + address; b.setAttribute("aria-label", "Скопировать адрес");
  b.onclick = async () => {
    try { await navigator.clipboard.writeText(address); b.textContent = "✓"; } catch { b.textContent = "✗"; }
    setTimeout(() => { b.textContent = "⧉"; }, 1200);
  };
  return b;
}

export async function openWalletModal({ key, address, opener, unit = "cap", trail = [] }) {
  ensureCss();
  const dlg = el("dialog", "whale-modal");
  const inner = el("div", "whale-modal-inner");
  dlg.appendChild(inner);
  dlg.setAttribute("aria-label", "Сделки кошелька");
  const head = el("div", "whale-modal-head");
  const titleBox = el("div"); titleBox.style.cssText = "flex:1;min-width:0";
  const h2 = el("h2", null, "… · сделки кошелька");
  const who = el("div", "who");
  const addrBtn = el("button", "whale-modal-addr", shortAddr(address)); addrBtn.type = "button"; addrBtn.title = address + " — нажмите, чтобы скопировать";
  addrBtn.onclick = async () => { try { await navigator.clipboard.writeText(address); addrBtn.textContent = "Скопировано"; } catch { addrBtn.textContent = "Не вышло"; } setTimeout(() => { addrBtn.textContent = shortAddr(address); }, 1500); };
  const card = el("a", null, "Открыть позиции токена"); card.href = `/?t=${key}&w=${address}`;
  const unitBtn = el("button", "unit", "");
  if (trail.length) {
    // шаг назад: другой кошелёк того же токена или тот же кошелёк в другом токене
    const prev = trail[trail.length - 1], sameToken = prev.key === key;
    const back = el("button", "unit", "← " + (sameToken ? shortAddr(prev.address) : prev.symbol)); back.type = "button"; back.title = sameToken ? "Вернуться к предыдущему кошельку" : "Вернуться к предыдущему токену";
    back.onclick = () => { dlg.close(); openWalletModal({ key: prev.key, address: prev.address, opener, unit: asCapNow() ? "cap" : "price", trail: trail.slice(0, -1) }); };
    who.append(back);
  }
  who.append(addrBtn, card, unitBtn);
  const others = el("div", "whale-modal-others"); others.hidden = true;
  const labelHost = el("div"); labelHost.style.marginTop = "6px";
  titleBox.append(h2, who, others, labelHost);
  const x = el("button", "whale-modal-x", "×"); x.type = "button"; x.setAttribute("aria-label", "Закрыть"); x.onclick = () => dlg.close();
  head.append(titleBox, x);
  const body = el("div", "whale-modal-body");
  inner.append(head, body);
  dlg.addEventListener("click", (e) => { if (e.target === dlg) dlg.close(); });
  dlg.addEventListener("close", () => { dlg.remove(); if (opener && opener.isConnected) opener.focus(); });
  body.appendChild(el("p", "muted", "Загружаем сделки…"));
  document.body.appendChild(dlg);
  dlg.showModal();

  const showOthers = (list, trader, symbol) => {
    if (!list.length) return;
    others.append(el("span", null, "Ещё в токенах:"));
    for (const t of list) {
      const sign = Math.abs(t.total) >= 0.005 ? (t.total > 0 ? "win" : "loss") : ""; // меньше полуцента — ни плюс, ни минус
      const text = t.symbol + " · " + (t.held ? "держит" + (t.value != null ? " на " + usd(t.value) : "") : "вышел") +
        (sign ? " · итого " + signedUsd(t.total) : "") + (t.buys ? "" : " · без покупок");
      const b = el("button", (t.held ? "" : "gone ") + sign); b.type = "button"; b.title = text; b.setAttribute("aria-label", text + ". Открыть сделки");
      b.append(window.tokenIcon(t));
      b.onclick = () => { dlg.close(); openWalletModal({ key: t.key, address, opener, unit: asCapNow() ? "cap" : "price", trail: [...trail, { key, address, symbol }] }); };
      others.append(b);
    }
    if (trader) others.append(el("span", "sum", "В токенах базы вместе с этим: плюсы " + signedUsd(trader.plus) + " · минусы " + signedUsd(-trader.minus) + " · в плюсе " + trader.wins + " из " + trader.n + (trader.one ? " · решает один токен" : "")));
    others.hidden = false;
  };

  let d;
  try { d = await getJson(`/api/trades?key=${key}&addr=${address}`); } catch (e) { body.replaceChildren(el("p", "muted", "Не удалось загрузить: " + e.message)); return; }
  if (!dlg.isConnected) return;
  h2.textContent = d.symbol + " · сделки кошелька";
  labelHost.append(labelBox(address, key, d.symbol));
  // строка необязательная: окно её не ждёт, а при ошибке она просто не появляется
  getJson(`/api/wallet-tokens?key=${key}&addr=${address}`).then((x) => showOthers(x.tokens, x.trader, d.symbol), () => {});
  const sup = d.supply, price = d.price, pos = d.position;
  let asCap = unit === "cap";
  asCapNow = () => asCap;
  const quote = (v) => (asCap ? capFmt(v * sup) : px(v));
  const syncUnit = () => { unitBtn.textContent = asCap ? "Кап." : "Цена"; unitBtn.title = "Показывать капитализацию или цену"; };

  // плитки
  body.replaceChildren();
  const tiles = el("div", "tiles");
  const tile = (label) => { const t = el("div", "stat-tile"), v = el("div", "stat-value", "…"), n = el("div", "stat-note", ""); t.append(el("div", "stat-label", label), v, n); tiles.appendChild(t); return { v, n }; };
  const posT = tile("Открытая позиция"), resT = tile("Зафиксированный результат"), totT = tile("Итого по токену"), trT = tile("Переводы");
  body.appendChild(tiles);
  const rem = pos.remaining, hasPos = rem > 0.001;
  let entry = null;
  const posNote = () => {
    if (!hasPos) return "вышел из токена";
    return ru(rem / sup * 100, 3) + " % эмиссии · " + (price > 0 ? usd(rem * price) + " по цене сейчас" : "цены сейчас нет") + (pos.entry > 0 ? " · вход " + quote(pos.entry) + (asCap ? " (кап.)" : "") : "") +
      (pos.unpriced > 0.001 * Math.max(1, rem) ? " · ещё " + compact(pos.unpriced) + " без цены входа (пришли переводом)" : "");
  };
  posT.v.textContent = hasPos ? compact(rem) + " " + d.symbol : "0";
  const real = pos.realized;
  resT.v.textContent = signedUsd(real); resT.v.classList.add(real > 0 ? "up" : real < 0 ? "down" : "none");
  resT.n.textContent = "LIFO: продажа закрывает последнюю партию первой";
  const cost = pos.cost, hasOpen = pos.priced > 0.001 && price > 0 && cost > 0, open = hasOpen ? pos.priced * price - cost : 0, total = real + open;
  totT.v.textContent = signedUsd(total); totT.v.classList.add(total > 0 ? "up" : total < 0 ? "down" : "none");
  totT.n.textContent = (total > 0 ? "в плюсе" : total < 0 ? "в минусе" : "в нуле") + " · зафиксировано " + signedUsd(real) +
    (hasOpen ? ", открытая часть " + signedUsd(open) + " (" + (open >= 0 ? "+" : "−") + ru(Math.abs(open / cost) * 100, 1) + " % к стоимости остатка)" : hasPos ? ", открытая часть не оценена: нет цены сейчас или цены входа" : "");
  if (hasPos && pos.entry > 0 && pos.entryAt) entry = { t: Date.parse(pos.entryAt), y: pos.entry };

  // график
  const chartWrap = el("div");
  const ch = el("div", "chart-head"); ch.append(el("h3", null, "График кошелька"));
  const show = { buy: true, sell: true, in: true, out: true };
  const filters = el("div", "filters");
  chartWrap.append(ch, el("p", "muted", "Свечи токена и сделки этого адреса с пулом. B — покупка, S — продажа, число — несколько сделок рядом. Жёлтый L — вход LIFO открытой позиции."));
  const plot = el("div", "plot"), tip = el("div", "tip"); plot.appendChild(tip);
  const bar = el("div", "period-bar");
  const legend = el("div", "legend");
  chartWrap.append(plot, bar, legend);
  body.appendChild(chartWrap);
  const linkBox = el("div"); body.appendChild(linkBox);
  const tradesBox = el("div"); body.appendChild(tradesBox);

  const allTrades = d.trades.filter((t) => t.kind);
  // плитка «Переводы»: приходы и уходы вне пула
  const sum = (k) => allTrades.filter((t) => t.kind === k).reduce((a, t) => a + t.tokens, 0), cnt = (k) => allTrades.filter((t) => t.kind === k).length;
  trT.v.textContent = "↓ " + cnt("in") + " · ↑ " + cnt("out");
  trT.n.textContent = cnt("in") + cnt("out") ? "пришло " + compact(sum("in")) + ", ушло " + compact(sum("out")) + " " + d.symbol + " (не сделки: цены нет)" : "переводов нет";
  const KINDS = [["buy", "Покупки"], ["sell", "Продажи"], ["in", "Приходы"], ["out", "Уходы"]];
  for (const [k, label] of KINDS) {
    const n = cnt(k); if (!n) continue;
    const b = el("button", "chip", label + " " + n); b.type = "button"; b.setAttribute("aria-pressed", "true");
    b.onclick = () => { show[k] = !show[k]; b.setAttribute("aria-pressed", String(show[k])); draw(); renderTrades(); };
    filters.appendChild(b);
  }
  chartWrap.insertBefore(filters, plot);
  const candlesAll = d.candles;
  const endTs = Math.max(candlesAll.length ? candlesAll[candlesAll.length - 1][0] + HOUR : 0, ...allTrades.map((t) => t.t));
  let period = PERIODS[2];

  const draw = () => {
    plot.querySelectorAll("svg, p").forEach((n) => n.remove());
    const from = period.span ? endTs - period.span : 0;
    const pts = rebin(candlesAll.filter((c) => c[0] >= from), period.step);
    if (!pts.length) { plot.appendChild(el("p", "muted", "Нет свечей за выбранный период")); return; }
    const trades = allTrades.filter((t) => t.t >= from && show[t.kind]);
    const W = plot.clientWidth || 700, H = 320, narrow = W < 460, m = { t: 14, r: 16, b: 36, l: narrow ? 56 : 74 };
    const css = getComputedStyle(dlg), col = (n, f) => css.getPropertyValue(n).trim() || f;
    const grid = col("--border", "#e3e6eb"), ink = col("--text-muted", "#6a7280"), surface = col("--bg-surface", "#fff"), buy = col("--buy", "#1D9E75"), sell = col("--sell", "#E24B4A");
    const x0 = pts[0][0], x1 = Math.max(pts[pts.length - 1][0] + period.step, ...trades.map((t) => t.t));
    const closeAt = (t) => { let c = pts[0]; for (const p of pts) { if (p[0] <= t) c = p; else break; } return c[4]; };
    const ys = [...pts.map((p) => p[2]), ...trades.map((t) => t.px || 0), entry ? entry.y : 0];
    const hi = Math.max(...ys) * 1.08 || 1;
    const X = (t) => m.l + ((t - x0) / (x1 - x0 || 1)) * (W - m.r - m.l), Y = (v) => m.t + (H - m.t - m.b) - (Math.min(v, hi) / hi) * (H - m.t - m.b);
    const factor = asCap ? sup : 1, axis = (v) => (asCap ? capFmt(v * sup) : px(v));
    const svg = sv("svg", { viewBox: `0 0 ${W} ${H}`, width: "100%", height: H, role: "img" });
    plot.insertBefore(svg, tip);
    for (const v of niceTicks(hi * factor, 4).map((v) => v / factor)) {
      svg.appendChild(sv("line", { x1: m.l, y1: Y(v), x2: W - m.r, y2: Y(v), stroke: grid }));
      const lab = sv("text", { x: m.l - 8, y: Y(v) + 4, "text-anchor": "end", fill: ink, "font-size": 11 }); lab.textContent = axis(v); svg.appendChild(lab);
    }
    for (let i = 0; i <= 4; i++) { const t = x0 + ((x1 - x0) * i) / 4, lab = sv("text", { x: X(t), y: H - 12, "text-anchor": i === 0 ? "start" : i === 4 ? "end" : "middle", fill: ink, "font-size": 11 }); lab.textContent = fmtD(t); svg.appendChild(lab); }
    const cw = Math.max(1.5, Math.min(10, ((W - m.l - m.r) / pts.length) * 0.6));
    for (const [t, o, h, l, c] of pts) {
      const up = c >= o, color = up ? buy : sell, cx = X(t + period.step / 2);
      svg.appendChild(sv("line", { x1: cx, x2: cx, y1: Y(h), y2: Y(l), stroke: color, "stroke-width": 1 }));
      svg.appendChild(sv("rect", { x: cx - cw / 2, y: Math.min(Y(o), Y(c)), width: cw, height: Math.max(1, Math.abs(Y(o) - Y(c))), fill: color }));
    }
    // метки сделок: кластеры по близости на экране
    const marks = trades.map((t) => ({ t, x: X(t.t), y: Y(t.px || closeAt(t.t)) }));
    const clusters = [];
    for (const p of marks) {
      const tr = (k) => k === "in" || k === "out";
      const home = clusters.find((c) => (tr(c.m[0].t.kind) || tr(p.t.kind) ? c.m[0].t.kind === p.t.kind : true) && Math.hypot(c.x - p.x, c.y - p.y) < 12);
      if (home) home.m.push(p); else clusters.push({ x: p.x, y: p.y, m: [p] });
    }
    const showTip = (e, lines) => { tip.textContent = lines.join("\n"); tip.style.display = "block"; const r = plot.getBoundingClientRect(); tip.style.left = Math.min(W - 310, Math.max(0, e.clientX - r.left + 12)) + "px"; tip.style.top = Math.max(0, e.clientY - r.top + 12) + "px"; };
    const line = (t) => fmtDT(t.t) + " · " + ({ buy: "покупка ", sell: "продажа ", in: "приход переводом ", out: "уход переводом " }[t.kind]) + ru(Math.round(t.tokens)) + " " + d.symbol + (t.px ? " · " + quote(t.px) + " · " + usdCents(t.tokens * t.px) : " · цены нет, значок на свече часа") + (t.peer ? (t.kind === "in" ? " · от " : " · на ") + shortAddr(t.peer) : "");
    for (const c of clusters) {
      const k = c.m[0].t.kind, g = sv("g", { cursor: "default" });
      if (k === "in" || k === "out") {
        const color = k === "in" ? "#378ADD" : "#888780";
        g.appendChild(sv("rect", { x: c.x - 6, y: c.y - 6, width: 12, height: 12, transform: `rotate(45 ${c.x} ${c.y})`, fill: surface, stroke: color, "stroke-width": 1.5 }));
        const tx = sv("text", { x: c.x, y: c.y + 3.5, "text-anchor": "middle", "font-size": 9, fill: color, "font-weight": 700 }); tx.textContent = c.m.length > 1 ? c.m.length : k === "in" ? "↓" : "↑"; g.appendChild(tx);
      } else {
        const net = c.m.reduce((a, p) => a + p.t.tokens * (p.t.kind === "buy" ? 1 : -1), 0), color = net >= 0 ? buy : sell;
        g.appendChild(sv("circle", { cx: c.x, cy: c.y, r: 8, fill: color, stroke: surface, "stroke-width": 1.5 }));
        const tx = sv("text", { x: c.x, y: c.y + 3.5, "text-anchor": "middle", "font-size": 10, fill: "#fff", "font-weight": 700 }); tx.textContent = c.m.length > 1 ? c.m.length : net >= 0 ? "B" : "S"; g.appendChild(tx);
      }
      g.addEventListener("pointermove", (e) => showTip(e, c.m.slice(0, 6).map((p) => line(p.t)).concat(c.m.length > 6 ? ["… ещё " + (c.m.length - 6)] : [])));
      g.addEventListener("pointerleave", () => { tip.style.display = "none"; });
      svg.appendChild(g);
    }
    if (entry && entry.t >= x0 - period.step) {
      const ex = Math.min(W - m.r - 9, Math.max(m.l + 9, X(entry.t))), ey = Y(entry.y), g = sv("g", { cursor: "default" });
      g.appendChild(sv("line", { x1: ex, x2: W - m.r, y1: ey, y2: ey, stroke: "#e6b400", "stroke-dasharray": "4 3", "stroke-width": 1 }));
      g.appendChild(sv("circle", { cx: ex, cy: ey, r: 9, fill: "#e6b400", stroke: surface, "stroke-width": 1.5 }));
      const tx = sv("text", { x: ex, y: ey + 4, "text-anchor": "middle", "font-size": 11, fill: "#222", "font-weight": 700 }); tx.textContent = "L"; g.appendChild(tx);
      g.addEventListener("pointermove", (e) => showTip(e, ["вход LIFO " + quote(entry.y), fmtDT(entry.t)]));
      g.addEventListener("pointerleave", () => { tip.style.display = "none"; });
      svg.appendChild(g);
    }
    legend.replaceChildren();
    const item = (color, text) => { const s = el("span"); const i = el("i"); i.style.background = color; s.append(i, text); legend.appendChild(s); };
    if (trades.some((t) => t.kind === "buy")) item(buy, "B — покупка кошелька");
    if (trades.some((t) => t.kind === "sell")) item(sell, "S — продажа; число — несколько сделок рядом");
    if (trades.some((t) => t.kind === "in")) item("#378ADD", "↓ — приход переводом (цены нет)");
    if (trades.some((t) => t.kind === "out")) item("#888780", "↑ — уход переводом (не продажа)");
    if (entry) item("#e6b400", "L — вход LIFO открытой позиции");
  };
  for (const p of PERIODS) {
    const b = el("button", "chart-link", p.label); b.type = "button"; b.setAttribute("aria-pressed", String(p === period));
    b.onclick = () => { period = p; for (const o of bar.children) o.setAttribute("aria-pressed", String(o === b)); draw(); };
    bar.appendChild(b);
  }

  // таблица сделок
  const KIND = { buy: "Покупка", sell: "Продажа", in: "⇣ Приход переводом", out: "⇡ Уход переводом" }, CLS = { buy: "up", sell: "down", in: "tr-in", out: "tr-out" };
  const renderTrades = () => {
    tradesBox.replaceChildren();
    if (!allTrades.length) { tradesBox.appendChild(el("p", "muted", "Записей по этому кошельку в журнале нет.")); return; }
    const wrap = el("div", "trades-wrap"), table = el("table"), hr = el("tr");
    ["Время", "Операция", "Контрагент", "Количество", asCap ? "Капитализация" : "Цена", "Сумма"].forEach((l, i) => hr.appendChild(Object.assign(el("th", i >= 3 ? "num" : null, l))));
    table.appendChild(el("thead")).appendChild(hr);
    const tb = el("tbody");
    const shownRows = allTrades.filter((t) => show[t.kind]);
    for (const r of shownRows.slice().reverse().slice(0, 300)) {
      const tr = el("tr"), op = el("td", CLS[r.kind], KIND[r.kind]);
      if (r.kind === "in") op.title = "Токены пришли переводом с другого адреса: это не покупка, цены нет"; else if (r.kind === "out") op.title = "Токены ушли переводом на другой адрес: это не продажа, цены нет";
      const cp = el("td");
      if (r.peer) { const a = el("button", "lnk", (r.kind === "in" ? "от " : "на ") + shortAddr(r.peer)); a.type = "button"; a.title = r.peer; a.onclick = () => openOther(r.peer); cp.append(a, copyBtn(r.peer)); }
      else cp.appendChild(el("span", "muted", r.kind === "buy" || r.kind === "sell" ? "пул" : "—"));
      tr.append(el("td", null, fmtDT(r.t)), op, cp, el("td", "num", compact(r.tokens)), el("td", "num", r.px ? quote(r.px) : "—"), el("td", "num", r.px ? usdCents(r.tokens * r.px) : "—"));
      tb.appendChild(tr);
    }
    table.appendChild(tb); wrap.appendChild(table); tradesBox.appendChild(wrap);
    tradesBox.appendChild(el("p", "muted", "Приход и уход переводом сделками не считаются. " + (asCap ? "Капитализация = цена сделки × эмиссия токена." : "Цена показана как записана в журнале.") +
      (d.ntr > allTrades.length ? ` Хранятся последние ${ru(allTrades.length)} из ${ru(d.ntr)} операций.` : allTrades.length > 300 ? ` Показаны последние 300 из ${ru(allTrades.length)}.` : "")));
  };
  const openOther = (addr) => { dlg.close(); openWalletModal({ key, address: addr, opener, unit: asCap ? "cap" : "price", trail: [...trail, { key, address }] }); };
  const renderLinks = () => {
    linkBox.replaceChildren();
    const L = d.links || [];
    const h = el("div", "chart-head"); h.append(el("h3", null, "Связные кошельки"));
    linkBox.append(h, el("p", "muted", "Кошельки, с которыми этот адрес обменивался токеном переводами вне пула: от кого пришло и кому ушло. Сделки на пуле связями не считаются."));
    if (!L.length) { linkBox.appendChild(el("p", "muted", "Переводов с другими кошельками нет.")); return; }
    const wrap = el("div", "trades-wrap"), table = el("table"), hr = el("tr");
    ["Кошелёк", "Получил от него", "Отправил ему", "Держит сейчас", asCap ? "Вход, кап." : "Вход", "Результат", "Период"].forEach((l, i) => hr.appendChild(el("th", i >= 1 && i <= 5 ? "num" : null, l)));
    table.appendChild(el("thead")).appendChild(hr);
    const tb = el("tbody");
    for (const x of L) {
      const tr = el("tr"), who = el("td"), a = el("button", "lnk", shortAddr(x.wallet)); a.type = "button"; a.title = x.wallet; a.onclick = () => openOther(x.wallet); who.append(a, copyBtn(x.wallet));
      const dir = x.recv > 0 && x.sent > 0 ? "↔" : x.recv > 0 ? "↓" : "↑";
      tr.append(who, el("td", "num", x.recv > 0 ? compact(x.recv) + " (" + x.recvN + ")" : "—"), el("td", "num", x.sent > 0 ? compact(x.sent) + " (" + x.sentN + ")" : "—"),
        el("td", "num", x.remaining != null && x.remaining > 0.001 ? compact(x.remaining) + " · " + ru(x.remaining / sup * 100, 2) + " %" : "—"),
        el("td", "num", x.entry > 0 ? quote(x.entry) : "—"), el("td", "num " + (x.realized > 0.005 ? "up" : x.realized < -0.005 ? "down" : ""), x.realized != null && Math.abs(x.realized) >= 0.005 ? signedUsd(x.realized) : "—"),
        el("td", null, dir + " " + fmtD(x.first) + (x.last - x.first > DAY ? " – " + fmtD(x.last) : "")));
      tb.appendChild(tr);
    }
    table.appendChild(tb); wrap.appendChild(table); linkBox.appendChild(wrap);
  };
  const refresh = () => { syncUnit(); posT.n.textContent = posNote(); draw(); renderLinks(); renderTrades(); };
  unitBtn.onclick = () => { asCap = !asCap; refresh(); };
  refresh();
  window.addEventListener("resize", () => { if (dlg.isConnected) draw(); });
}
