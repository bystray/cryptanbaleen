// Ушедшие фигуры Залива: на начало периода кошелёк держал от 0,05 % эмиссии, сейчас меньше.
// Всё восстанавливается из сохранённых операций: [секунды, код 1 покупка / 2 продажа / 3 приход / 4 уход, токены, цена, контрагент].
import { DUST, FISH_MIN, walletPeriod } from "./changes.mjs";

const EPS = 0.001;
/* доля позиции из переводов меньше 0,1 % (пыль и остатки округления) не мешает считать цену входа точной */
const EXACT = 0.999;

/** Партии после операций ops по LIFO. px === null — партия из перевода: унаследованная цена в операциях не сохраняется.
 * onSale(секунды, результат) — прибыль или убыток продажи по партиям с известной ценой. */
function replay(ops, onSale) {
  const lots = [];
  for (const [sec, code, tokens, px] of ops) {
    if (code === 1 || code === 3) { lots.push({ amt: tokens, px: code === 1 ? px : null }); continue; }
    let need = tokens, pnl = null;
    while (need > EPS && lots.length) {
      const l = lots[lots.length - 1], take = Math.min(need, l.amt);
      l.amt -= take; need -= take;
      if (code === 2 && px > 0 && l.px > 0) pnl = (pnl ?? 0) + take * (px - l.px);
      if (l.amt <= EPS) lots.pop();
    }
    if (pnl != null) onSale?.(sec, pnl);
  }
  return lots;
}

/** Результат продаж по периодам: { часы: доллары }. Периода нет — продаж с известной ценой входа в нём не было.
 * Обрезанная история не мешает: LIFO расходует самые новые партии, а что было раньше сохранённых операций, в расчёт не входит. */
export function salesPnl(trades, asOf, periods) {
  const sales = [], out = {};
  replay(trades, (sec, pnl) => sales.push([sec * 1000, pnl]));
  for (const h of periods) {
    const inside = sales.filter(([t]) => t >= asOf - h * 3_600_000);
    if (inside.length) out[h] = inside.reduce((a, [, v]) => a + v, 0);
  }
  return out;
}

const weighted = (list) => {
  let amt = 0, cost = 0;
  for (const [tokens, px] of list) if (px > 0) { amt += tokens; cost += tokens * px; }
  return { amt, px: amt > EPS ? cost / amt : null };
};

/**
 * Цена входа на момент since (мс):
 * exact — вся позиция куплена, цена по LIFO та же, что дал бы основной расчёт на тот момент;
 * partial — часть пришла переводом, цена только по купленной части;
 * avg — по LIFO цены нет (позиция из переводов или сохранённых операций не хватает), средняя цена покупок из сохранённых операций;
 * none — покупок нет.
 */
export function entryAtStart({ trades, ntr }, since) {
  if (ntr <= trades.length) {
    const lots = replay(trades.filter((x) => x[0] * 1000 < since));
    const all = lots.reduce((a, l) => a + l.amt, 0), w = weighted(lots.map((l) => [l.amt, l.px]));
    if (w.px != null) return { entry: w.px, kind: w.amt >= all * EXACT ? "exact" : "partial", known: w.amt / all };
  }
  const buys = weighted(trades.filter((x) => x[1] === 1).map((x) => [x[2], x[3]]));
  return buys.px != null ? { entry: buys.px, kind: "avg", known: 0 } : { entry: null, kind: "none", known: 0 };
}

/**
 * Ушедшая фигура за период или null.
 * why — чего за период ушло больше: sold (продажи на пуле) или moved (переводы);
 * full — остатка почти нет; крест ставится только при full и why = sold.
 * at — когда остаток в последний раз опустился ниже порога Залива.
 */
export function ghostOf(wallet, since, supply) {
  const { balance, trades } = wallet, limit = supply * FISH_MIN;
  if (balance >= limit) return null;
  const p = walletPeriod(wallet, since);
  if (p.before == null || p.before < limit) return null;
  let sold = 0, moved = 0, at = null, after = balance;
  const sales = [], to = new Map(), moves = [];
  for (let i = trades.length - 1; i >= 0 && trades[i][0] * 1000 >= since; i--) {
    const [sec, code, tokens, px, peer] = trades[i];
    if (code === 2) { sold += tokens; sales.push([tokens, px]); }
    if (code === 4) { moved += tokens; if (peer) { to.set(peer, (to.get(peer) ?? 0) + tokens); if (moves.length < 50) moves.push([peer, tokens, sec]); } }
    const prev = after + (code === 2 || code === 4 ? tokens : -tokens);
    if (at == null && prev >= limit && after < limit) at = sec * 1000;
    after = prev;
  }
  const s = weighted(sales);
  return { before: p.before, left: balance, full: balance <= DUST, why: sold >= moved ? "sold" : "moved", sold, soldPx: s.px, moved, movedTo: [...to].sort((a, b) => b[1] - a[1]).slice(0, 3), moves, at, ...entryAtStart(wallet, since) };
}
