// «Стена китов»: сколько китов (от 1 % эмиссии, с ценой входа) вошли дороже рынка и дороже вашего входа и какую долю эмиссии они держат.
// Чистые вычисления для плашки Залива и мини-лесенки; без DOM, поэтому проверяются тестами.

/** Меньше китов — лесенка ничего не скажет, плашку не показываем. */
export const MIN_WHALES = 3;

const sum = (a) => a.reduce((s, w) => s + w.pct, 0);

/**
 * whales — [{ e (цена входа), pct (доля эмиссии, %) }]; rate — цена сейчас; mine — ваш средний вход или null;
 * medianW, medianM — медианы входов китов и средних. Возвращает null, если китов меньше MIN_WHALES.
 */
export function wallOf(whales, { rate = null, mine = null, medianW = null, medianM = null } = {}) {
  const ws = whales.filter((w) => w.e > 0);
  if (ws.length < MIN_WHALES) return null;
  const upper = (p) => (p > 0 ? ws.filter((w) => w.e > p) : null);
  const aboveRate = upper(rate), aboveMine = upper(mine);
  return {
    n: ws.length, share: sum(ws), rate, mine, medianW, medianM,
    above: aboveRate ? aboveRate.length : null, abovePct: aboveRate ? sum(aboveRate) : null,
    aboveMine: aboveMine ? aboveMine.length : null, aboveMinePct: aboveMine ? sum(aboveMine) : null,
  };
}

/** Цены входов китов (и ваша, если есть) по убыванию: на каждого кита одна линия, сверху вошедшие дороже. */
export function ladderRows(whales, mine = null) {
  const rows = whales.filter((w) => w.e > 0).map((w) => ({ p: w.e, me: false }));
  if (mine > 0) rows.push({ p: mine, me: true });
  return rows.sort((a, b) => b.p - a.p);
}

/** Видимость фразы «Exit liquidity is ready»: медиана средних (фиолетовая) не меньше двух медиан китов, а рынок выше фиолетовой —
    от 1,9 раза бледно (0,25), от 2,7 раза в полную силу (1); иначе фразы нет (0). Пороги — по отметкам пользователя на истории OffRouter. */
export const exitOpacity = (price, medianM, medianW) => {
  if (!(price > 0 && medianM > 0 && medianW > 0) || medianM < 2 * medianW) return 0;
  const k = price / medianM;
  return k >= 2.7 ? 1 : k >= 1.9 ? 0.25 : 0;
};

/** Во сколько раз рынок выше медианы средних («×1.2»). Только когда фиолетовая наверху стены (дороже неё вошли не больше
    трёх китов) и рынок выше неё; иначе null. */
export const marketTimes = (rate, medianM, whales) => {
  if (!(medianM > 0 && rate > medianM) || whales.filter((w) => w.e > medianM).length > 3) return null;
  const k = rate / medianM;
  return "×" + (k < 10 ? k.toFixed(1) : Math.round(k));
};

/** Номер места цены p среди линий: сколько линий дороже неё (ноль — выше всех). */
export const slotOf = (rows, p) => { const i = rows.findIndex((x) => x.p < p); return i < 0 ? rows.length : i; };

/** Номер кита на уровне цены p при счёте снизу вверх: сколько китов вошли дешевле. */
export const belowOf = (whales, p) => whales.filter((w) => w.e > 0 && w.e < p).length;

/** Подпись и подсказка: уровни по убыванию цены. levels — [{ key, label, price, note }]. */
export function levelsOf(w, fmt, fishMin = "0,05") {
  const out = [];
  if (w.medianW > 0) out.push({ key: "med", label: "Whale median", price: w.medianW, note: "from 1 % of supply: " + w.n });
  if (w.medianM > 0) out.push({ key: "mid", label: "Mid-size median", price: w.medianM, note: "from " + fishMin + " to 1 % of supply" });
  if (w.rate > 0) out.push({ key: "mkt", label: "Market now", price: w.rate, note: "entered higher: " + w.above + " of " + w.n });
  if (w.mine > 0) out.push({ key: "me", label: "Your entry", price: w.mine, note: "entered higher: " + w.aboveMine + " of " + w.n });
  return out.sort((a, b) => b.price - a.price).map((x) => ({ ...x, value: fmt(x.price) }));
}

const SCALE = { "": 1, K: 1e3, M: 1e6, B: 1e9 };

/** «$437.77 K» на части: знак, цифры, единица и само значение. */
const amountOf = (text) => {
  const m = /^(\$?)\s*([\d.,]+)\s*([KMB]?)$/.exec(String(text).trim());
  return m && { d: m[1], num: m[2], u: m[3], v: Number(m[2].replace(/,/g, "")) * SCALE[m[3]] };
};

/**
 * Цифры плашки в одной общей единице (самой мелкой из рынка, вашего входа и медианы китов): единица пишется один раз.
 * delta — медиана средних минус медиана китов со знаком «+» или «−».
 */
const unitOf = (w, fmt) => {
  const main = { mkt: w.rate, me: w.mine, med: w.medianW };
  const got = Object.entries(main).filter(([, p]) => p > 0).map(([k, p]) => [k, amountOf(fmt(p)), p]);
  const known = got.map((x) => x[1]).filter(Boolean);
  const base = known.length ? known.reduce((a, x) => (SCALE[x.u] < SCALE[a] ? x.u : a), "B") : "";
  const show = (a) => {
    if (a.u === base) return a.num;
    const v = a.v / SCALE[base], digits = v >= 1000 ? 0 : 2;
    return v.toLocaleString("en-US", { minimumFractionDigits: digits, maximumFractionDigits: digits });
  };
  return { got, show, unit: [known[0]?.d, base].filter(Boolean).join(" ") };
};

export function faceNumbers(w, fmt) {
  const { got, show, unit } = unitOf(w, fmt);
  const out = { unit, mkt: null, me: null, med: null, delta: null };
  for (const [k, a, p] of got) out[k] = a ? show(a) : String(fmt(p));
  const diff = w.medianW > 0 && w.medianM > 0 ? w.medianM - w.medianW : null, a = diff == null ? null : amountOf(fmt(Math.abs(diff)));
  if (a) { const text = show(a); out.delta = (/[1-9]/.test(text) ? (diff > 0 ? "+" : "−") : "") + text; }
  return out;
}

/** Цифры развёрнутой стены в той же единице, что на плашке, плюс медиана средних и входы самого дорогого и самого дешёвого кита. */
export function expandedNumbers(w, whales, fmt) {
  const { show } = unitOf(w, fmt), es = whales.filter((x) => x.e > 0).map((x) => x.e);
  const one = (p) => { if (!(p > 0)) return null; const a = amountOf(fmt(p)); return a ? show(a) : String(fmt(p)); };
  return { ...faceNumbers(w, fmt), mid: one(w.medianM), top: one(Math.max(...es)), bottom: one(Math.min(...es)) };
}

/** Расставить цифры по высоте: желаемые верхние края по порядку сверху вниз, шаг не меньше gap, всё между 0 и max. */
export function spread(tops, gap, max) {
  const out = [...tops];
  for (let i = 0; i < out.length; i++) out[i] = Math.max(out[i], i ? out[i - 1] + gap : 0);
  for (let i = out.length - 1; i >= 0; i--) out[i] = Math.min(out[i], i < out.length - 1 ? out[i + 1] - gap : max);
  return out;
}

/** Заголовок одной строкой: «Выше рынка 12 из 25 китов · 18,4 % эмиссии». */
export function wallTitle(w, pctFmt) {
  if (w.above == null) return "Whales from 1 % of supply: " + w.n + " · " + pctFmt(w.share) + " of supply";
  return "Above market: " + w.above + " of " + w.n + " whales · " + pctFmt(w.abovePct) + " of supply" + (w.aboveMine != null ? "; above your entry: " + w.aboveMine + " · " + pctFmt(w.aboveMinePct) : "");
}
