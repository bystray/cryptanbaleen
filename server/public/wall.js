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

/** Номер места цены p среди линий: сколько линий дороже неё (ноль — выше всех). */
export const slotOf = (rows, p) => { const i = rows.findIndex((x) => x.p < p); return i < 0 ? rows.length : i; };

/** Подпись и подсказка: уровни по убыванию цены. levels — [{ key, label, price, note }]. */
export function levelsOf(w, fmt, fishMin = "0,05") {
  const out = [];
  if (w.medianW > 0) out.push({ key: "med", label: "Медиана китов", price: w.medianW, note: "от 1 % эмиссии: " + w.n });
  if (w.medianM > 0) out.push({ key: "mid", label: "Медиана средних", price: w.medianM, note: "от " + fishMin + " до 1 % эмиссии" });
  if (w.rate > 0) out.push({ key: "mkt", label: "Рынок сейчас", price: w.rate, note: "дороже вошли " + w.above + " из " + w.n });
  if (w.mine > 0) out.push({ key: "me", label: "Ваш вход", price: w.mine, note: "дороже вошли " + w.aboveMine + " из " + w.n });
  return out.sort((a, b) => b.price - a.price).map((x) => ({ ...x, value: fmt(x.price) }));
}

/** Заголовок одной строкой: «Выше рынка 12 из 25 китов · 18,4 % эмиссии». */
export function wallTitle(w, pctFmt) {
  if (w.above == null) return "Китов от 1 % эмиссии: " + w.n + " · " + pctFmt(w.share) + " эмиссии";
  return "Выше рынка " + w.above + " из " + w.n + " китов · " + pctFmt(w.abovePct) + " эмиссии" + (w.aboveMine != null ? "; выше вашего входа " + w.aboveMine + " · " + pctFmt(w.aboveMinePct) : "");
}
