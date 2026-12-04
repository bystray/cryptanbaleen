/* Продажа через посредника: кошелёк переводит токены на другой, а тот сразу продаёт их на пуле.
   Со стороны отправителя это перевод, а по сути выход продажей. Один шаг: посредник продаёт сам (дальше по цепочке не идём).
   Сделки кошелька: [секунды, код 1 покупка / 2 продажа / 3 приход / 4 уход, токены, цена, контрагент]. */
export const RELAY_WINDOW_SEC = 6 * 3600;   // продажа в течение 6 часов после перевода
export const RELAY_MIN = 0.5;               // доля переведённого, проданная посредником, чтобы считать выход продажей

/**
 * moves — уходы переводом отправителя за период: [[посредник, токены, секунды], ...].
 * tradesOf(посредник) — сделки посредника (массив) или null.
 * Возвращает { tokens, usd, via: [{ wallet, sent, sold, usd, lagSec }] } по тем посредникам, что продали.
 */
export function relayedSales(moves, tradesOf) {
  const by = new Map();
  for (const [peer, tokens, sec] of moves) {
    const x = by.get(peer) ?? { sent: 0, first: sec, last: sec };
    x.sent += tokens; x.first = Math.min(x.first, sec); x.last = Math.max(x.last, sec);
    by.set(peer, x);
  }
  const out = { tokens: 0, usd: 0, via: [] };
  for (const [peer, x] of by) {
    const trades = tradesOf(peer);
    if (!trades) continue;
    let sold = 0, usd = 0, firstSell = null;
    for (const [sec, code, tokens, px] of trades) {
      if (code !== 2 || sec < x.first || sec > x.last + RELAY_WINDOW_SEC) continue;
      sold += tokens; usd += tokens * (px || 0);
      if (firstSell == null || sec < firstSell) firstSell = sec;
    }
    if (!(sold > 0)) continue;
    const part = Math.min(1, x.sent / sold);   // посредник мог продать и своё: засчитываем не больше присланного
    const t = Math.min(sold, x.sent);
    out.tokens += t; out.usd += usd * part;
    out.via.push({ wallet: peer, sent: x.sent, sold: t, usd: usd * part, lagSec: firstSell - x.first });
  }
  out.via.sort((a, b) => b.sold - a.sold);
  return out;
}
