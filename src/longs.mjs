/* Монитор лонгов: по каждому токену — вход китов (кошельки от 1 % эмиссии, средний вход LIFO), медиана их входов,
   цена сейчас и позиция своих кошельков. Считается по тем же позициям, что Залив; расчёт один — LIFO. */
import { parseWallet, MAX_WALLETS } from "./my-wallets.mjs";
import { FISH_MIN } from "./changes.mjs";
import { modeOf, intervalOf } from "./tracking.mjs";

const DEAD = new Set(["0x000000000000000000000000000000000000dead", "0x00000000000000000000000000000000000dead0"]);
export const WHALE_PCT = 1;
export const STALE_MS = 24 * 3_600_000;
const DUST_TOKENS = 0.001;

/** Медиана чисел; null для пустого списка. */
export function median(list) {
  if (!list.length) return null;
  const a = [...list].sort((x, y) => x - y), m = a.length >> 1;
  return a.length % 2 ? a[m] : (a[m - 1] + a[m]) / 2;
}

/**
 * Строка монитора по одному токену. rows — store.loadPositions, mineRows — позиции своих кошельков.
 * Китом считается кошелёк от 1 % эмиссии по остатку, у которого есть известный вход; служебные адреса, создатель запуска
 * и механические держатели (без покупок на пуле) в киты не входят. Положение цены — к медиане входов китов.
 */
export function longRow(t, { rows, mineRows = [], price = null, priceAt = null, updatedAt = null, svc = new Set(), dev = null, now = Date.now(), staleMs = STALE_MS }) {
  const whales = [];
  for (const r of rows) {
    if (DEAD.has(r.wallet) || svc.has(r.wallet) || r.wallet === dev) continue;
    if (!(r.remaining > DUST_TOKENS) || (r.remaining / t.supply) * 100 < WHALE_PCT) continue;
    if (!(r.entry_usd > 0)) continue;
    whales.push({ wallet: r.wallet, pct: (r.remaining / t.supply) * 100, entry: r.entry_usd });
  }
  const entries = whales.map((w) => w.entry).sort((a, b) => a - b), med = median(entries);
  /* средние (от 0,05 % до 1 % эмиссии): их медиана — вторая линия лесенки, как в Заливе */
  const mids = [];
  for (const r of rows) {
    if (DEAD.has(r.wallet) || svc.has(r.wallet) || r.wallet === dev || !(r.entry_usd > 0) || !(r.remaining > DUST_TOKENS)) continue;
    const p = (r.remaining / t.supply) * 100;
    if (p >= FISH_MIN * 100 && p < WHALE_PCT) mids.push(r.entry_usd);
  }
  let me = null;
  if (mineRows.length) {
    let remaining = 0, priced = 0, cost = 0, realized = 0, open = null;
    for (const r of mineRows) {
      remaining += r.remaining; priced += r.priced_amount; cost += r.cost_usd; realized += r.realized_usd;
      if (price > 0 && r.priced_amount > 0) open = (open ?? 0) + r.priced_amount * price - r.cost_usd;
    }
    me = { held: remaining > DUST_TOKENS, remaining, pct: (remaining / t.supply) * 100, entry: priced > 0 ? cost / priced : null, open, realized };
  }
  return {
    key: t.key, symbol: t.symbol, name: t.name, chain: t.chain ?? "robinhood",
    price, priceAt, updatedAt, stale: updatedAt == null || now - updatedAt > staleMs,
    cap: price > 0 ? price * t.supply : null,
    supply: t.supply,
    whales: { n: whales.length, pct: whales.reduce((s, w) => s + w.pct, 0), entries, median: med, medianM: median(mids), list: whales.map((w) => ({ e: w.entry, pct: w.pct })) },
    toMedian: price > 0 && med > 0 ? price / med - 1 : null,
    me,
  };
}

/** Строка одного построенного токена из базы; mine — адреса своих кошельков. */
export async function readRows(store, t, { mine = [], now = Date.now(), condition = "activity", rows = null } = {}) {
  const last = await store.getMeta(t.address, "last");
  const svc = new Set([...((await store.getMeta(t.address, "lockers")) ?? []), t.launchHook, t.manager, t.curve].filter(Boolean).map((a) => String(a).toLowerCase()));
  const devMeta = await store.getMeta(t.address, "dev"), dev = devMeta?.wallet ? String(devMeta.wallet).toLowerCase() : null;
  const solana = t.chain === "solana", ws = mine.filter((w) => w.startsWith("0x") !== solana);
  const mineRows = ws.length ? [...(await store.positionsOf(t.address, ws)).values()] : [];
  const row = longRow(t, { rows: rows ?? await store.loadPositions(t.address), mineRows, price: last ? last.px : null, priceAt: last ? last.at : null,
    updatedAt: await store.cursorAt(t.address), svc, dev, now });
  /* замедленный токен не уходит в Stale между своими обновлениями */
  const { ms } = intervalOf(t, { candles: await store.getMeta(t.address, "ohlc"), updatedAt: row.updatedAt, row, condition, now });
  if (ms && row.updatedAt != null) row.stale = now - row.updatedAt > STALE_MS + ms;
  return row;
}

/** Монитор по всем построенным токенам, кроме остановленных; скрытые — только для администратора (hidden). addrs — свои кошельки из запроса. */
export async function longsView(store, tokens, { hidden = false, addrs = [], now = Date.now(), condition = "activity" } = {}) {
  const mine = [...new Set(addrs.map((a) => parseWallet(a)?.wallet).filter(Boolean))].slice(0, MAX_WALLETS);
  const out = [];
  for (const t of Object.values(tokens)) {
    if (!t.public && !hidden) continue;
    if (modeOf(t) === "stopped" || (await store.cursor(t.address)) == null) continue;
    out.push(await readRows(store, t, { mine, now, condition }));
  }
  return out;
}
