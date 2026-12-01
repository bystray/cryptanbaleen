// «Результат в токенах базы»: как кошелёк сторговал во всех токенах, где у него есть итог. Из этого на фигурах Залива
// рисуется круг: зелёный и красный секторы — доли сумм плюсов и минусов.

/** Меньше полуцента — ни плюс, ни минус. */
export const ZERO_USD = 0.005;
/** Круг есть, если итог набрался хотя бы по стольким токенам и плюсы с минусами вместе не меньше этой суммы. */
export const MIN_TOKENS = 2;
export const MIN_TURNOVER_USD = 20;
/** С такой доли оборота на одном токене круг помечается: его цвет решает этот токен. */
export const ONE_TOKEN_SHARE = 0.8;

/** Итог позиции, как в плитке «Итого по токену»: продажи плюс открытая часть по цене сейчас, если известны цена и вход. */
export function totalOf(row, px) {
  const open = row.priced_amount > 0.001 && px > 0 && row.cost_usd > 0 ? row.priced_amount * px - row.cost_usd : 0;
  return row.realized_usd + open;
}

/** Итоги по токенам → {plus, minus, wins, n, one} или null, если судить не по чему. minus — положительное число. */
export function traderOf(totals) {
  const list = totals.filter((x) => Math.abs(x) >= ZERO_USD);
  if (list.length < MIN_TOKENS) return null;
  const plus = list.reduce((a, x) => a + Math.max(x, 0), 0), minus = list.reduce((a, x) => a - Math.min(x, 0), 0), turnover = plus + minus;
  if (turnover < MIN_TURNOVER_USD) return null;
  return { plus, minus, wins: list.filter((x) => x > 0).length, n: list.length, one: Math.max(...list.map(Math.abs)) / turnover >= ONE_TOKEN_SHARE };
}
