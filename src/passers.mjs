// «Зашли и вышли за период»: на начало периода и сейчас меньше 0,05 % эмиссии, а внутри периода остаток до этого порога
// доходил. Ни фигурой Залива, ни «ушедшим» такой кошелёк не становится, хотя мог двигать цену.
import { FISH_MIN, walletPeriod } from "./changes.mjs";
import { actsOf } from "./candle.mjs";

const EPS = 0.001;

/** wallet = { balance, trades: [[секунды, код 1 покупка / 2 продажа / 3 приход / 4 уход, токены, цена]], ntr } → описание или null. */
export function passerOf(wallet, since, supply) {
  const { balance, trades } = wallet, limit = supply * FISH_MIN;
  if (balance >= limit || !trades.length || trades[trades.length - 1][0] * 1000 < since) return null;
  const { before } = walletPeriod(wallet, since);
  if (before == null || before >= limit) return null;
  let held = Math.max(before, 0), peak = held, enteredAt = null, leftAt = null, deals = 0, moved = 0;
  const side = { 1: { tokens: 0, usd: 0, priced: 0 }, 2: { tokens: 0, usd: 0, priced: 0 } };
  for (const [sec, code, tokens, px] of trades) {
    if (sec * 1000 < since) continue;
    const prev = held;
    held += code === 1 || code === 3 ? tokens : -tokens;
    if (held > peak) peak = held;
    if (prev < limit && held >= limit && enteredAt == null) enteredAt = sec * 1000;
    if (prev >= limit && held < limit) leftAt = sec * 1000;
    const s = side[code];
    if (!s) { moved += tokens; continue; }
    deals++; s.tokens += tokens;
    if (px > 0) { s.usd += tokens * px; s.priced += tokens; }
  }
  /* без единой сделки на пуле это пересылка, а не участие в торгах */
  if (peak < limit - EPS || enteredAt == null || !deals) return null;
  const buy = side[1], sell = side[2];
  return { peak, left: Math.max(balance, 0), enteredAt, leftAt, bought: buy.tokens, boughtUsd: buy.usd, sold: sell.tokens, soldUsd: sell.usd,
    entry: buy.priced > EPS ? buy.usd / buy.priced : null, moved, acts: actsOf(trades, since) };
}
