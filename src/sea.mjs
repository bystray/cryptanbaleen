/* Сводка по токенам для морской карты: сеть, порядок добавления и числа китов, дельфинов, рыб, механических хищников и держателей.
   Считается по тем же правилам, что и Залив (bayView), но без строк и графика: карте нужны только числа. */
import { DUST, FISH_MIN } from "./changes.mjs";

const DEAD = new Set(["0x000000000000000000000000000000000000dead", "0x00000000000000000000000000000000000dead0"]);
const DAY_H = 24;

/** Изменение цены за сутки в процентах по часовым свечам [час, o, h, l, c]; null, если истории не хватает. */
export function dayChange(candles) {
  if (!Array.isArray(candles) || candles.length < 2) return null;
  const last = candles[candles.length - 1], close = last[4];
  let prev = null;
  for (let i = candles.length - 1; i >= 0; i--) if (candles[i][0] <= last[0] - DAY_H) { prev = candles[i][4]; break; }
  if (prev == null) prev = candles[0][1];
  return prev > 0 && close > 0 ? Math.round((close / prev - 1) * 1000) / 10 : null;
}

/** Числа одного токена по его позициям (строки store.loadPositions). */
export function tallyPositions(rows, supply) {
  const out = { holders: 0, whales: 0, dolphins: 0, fish: 0, mech: 0 };
  for (const r of rows) {
    if (DEAD.has(r.wallet)) continue;
    if (r.balance > DUST) out.holders++;
    const pct = (r.remaining / supply) * 100, peakPct = (Math.max(r.peak, r.remaining) / supply) * 100;
    const mech = r.entry_usd == null && r.buys === 0 && peakPct >= 1;
    if (pct < FISH_MIN * 100 && !mech) continue;
    if (r.remaining <= 0.001) continue;
    if (mech) out.mech++;
    else if (pct >= 1) out.whales++;
    else if (peakPct >= 1) out.dolphins++;
    else out.fish++;
  }
  return out;
}

/** Список токенов для карты в порядке добавления; hidden — показывать ли скрытые (только администратору). */
export async function seaView(store, tokens, { hidden = false } = {}) {
  const list = [];
  for (const t of Object.values(tokens)) {
    if (!t.public && !hidden) continue;
    const built = (await store.cursor(t.address)) != null;
    const item = { key: t.key, symbol: t.symbol, name: t.name, address: t.address, chain: t.chain ?? "robinhood", built };
    if (built) {
      Object.assign(item, tallyPositions(await store.loadPositions(t.address), t.supply));
      item.d24 = dayChange(await store.getMeta(t.address, "ohlc"));
    }
    list.push(item);
  }
  return list;
}
