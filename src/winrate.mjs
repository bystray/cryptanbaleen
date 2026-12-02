// Винрейт кошелька по закрытым сделкам: каждая продажа закрывает купленные лоты по LIFO, как в расчёте позиции
// (stream.mjs, consume). Продажа с прибылью — выигрыш, с убытком — проигрыш. Считается по сохранённым операциям
// ([сек, код, токены, цена, пара]: 1 покупка, 2 продажа, 3 приход переводом, 4 уход переводом), без пересчёта истории.

/** Меньше полуцента — ни выигрыш, ни проигрыш (как ZERO_USD у круга). */
export const FLAT_USD = 0.005;
/** Судить о винрейте можно, когда закрыто хотя бы столько продаж. */
export const MIN_CLOSED = 3;

/**
 * Операции одной позиции → { wins, losses, approx }. approx — результат неполный: операций было больше, чем хранится
 * (последние 400), часть проданного пришла переводом без цены входа или лотов не хватило. Такие продажи без цены входа
 * в счёт не идут.
 */
export function closedSells(trades, ntr = trades.length) {
  const lots = [];
  let wins = 0, losses = 0, approx = ntr > trades.length;
  for (const [, code, tokens, px] of trades) {
    if (code === 1) { lots.push({ amt: tokens, px }); continue; }
    if (code === 3) { lots.push({ amt: tokens, px: null }); continue; }
    if (code !== 2 && code !== 4) continue;
    let need = tokens, pnl = 0, priced = 0;
    const tol = tokens * 1e-6; // операции хранятся с десятью значащими цифрами
    while (need > tol && lots.length) {
      const l = lots[lots.length - 1], take = Math.min(need, l.amt);
      if (code === 2 && px && l.px) { pnl += take * (px - l.px); priced += take; }
      l.amt -= take; need -= take;
      if (l.amt <= tol) lots.pop();
    }
    if (code === 4) continue; // уход переводом — не сделка
    if (need > tol || priced < tokens - tol) approx = true;
    if (priced <= 0) continue;
    if (pnl > FLAT_USD) wins++; else if (pnl < -FLAT_USD) losses++;
  }
  return { wins, losses, approx };
}

/** Сумма по позициям кошелька в нескольких токенах. */
export function sumClosed(list) {
  return list.reduce((a, x) => ({ wins: a.wins + x.wins, losses: a.losses + x.losses, approx: a.approx || x.approx }), { wins: 0, losses: 0, approx: false });
}
