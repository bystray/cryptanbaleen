// Доходность позиции своих кошельков в токене: (зафиксированная прибыль + открытая) / вложено. Без сети и базы.
// Вложено — покупки по цене пула из сохранённых операций ([сек, код, токены, цена]: 1 покупка), открытая — остаток с ценой входа
// по курсу сейчас минус его стоимость. Приход переводом без цены входа в расчёт не идёт, и результат тогда приблизительный.

/** Меньше этого вложено (в долларах) — процент не считается: шум, а не доходность. */
export const MIN_INVESTED_USD = 1;

const num = (x) => (Number.isFinite(Number(x)) ? Number(x) : 0);

/** Одна позиция → { invested, realized, open, approx }. px — курс токена сейчас или null. */
export function positionResult(r, px) {
  let trades = [];
  try { trades = typeof r.trades === "string" ? JSON.parse(r.trades || "[]") : r.trades ?? []; } catch { /* испорченная строка — без операций */ }
  let invested = 0, approx = num(r.ntr ?? trades.length) > trades.length || num(r.unpriced_amount) > 1e-9;
  for (const [, code, tokens, price] of trades) {
    if (code === 1 && price > 0) invested += tokens * price;
    else if (code === 3) approx = true;
  }
  const cost = num(r.cost_usd);
  if (invested < cost) { invested = cost; approx = true; } // операции усечены: вложено не меньше стоимости остатка
  const priced = num(r.priced_amount);
  const open = px > 0 && priced > 0 ? priced * px - cost : 0;
  if (!(px > 0) && num(r.remaining) > 0.001) approx = true;
  return { invested, realized: num(r.realized_usd), open, approx };
}

/** Позиции нескольких кошельков → { ret (проценты) | null, invested, realized, open, approx }. */
export function sumResult(rows, px) {
  const t = { invested: 0, realized: 0, open: 0, approx: false };
  for (const r of rows) {
    const x = positionResult(r, px);
    t.invested += x.invested; t.realized += x.realized; t.open += x.open; t.approx ||= x.approx;
  }
  return { ...t, ret: t.invested >= MIN_INVESTED_USD ? ((t.realized + t.open) / t.invested) * 100 : null };
}
