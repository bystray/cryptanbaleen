/* Режимы отслеживания токенов. normal — обновляется как обычно; rare — раз в RARE_MS; stopped — не обновляется
   и не показывается в Longs, расчёт в базе остаётся. Режим выбирает только администратор (/admin/tracking).
   Правила «умирающий» и «тяжёлый» ничего не переключают сами: они только помечают токен. */
import { readRows } from "./longs.mjs";
import { maxTx } from "./estimate.mjs";
import { parseWallet, MAX_WALLETS } from "./my-wallets.mjs";

export const MODES = ["normal", "rare", "stopped"];
export const RARE_MS = 3 * 24 * 3_600_000;
export const DYING_WHALES = [4, 9];
/* SCORE нужен для доступа к сервису: в правила не входит и режим у него не меняется */
export const ALWAYS_TRACKED = new Set(["0xf37f0568898475dbc21d3f3fd60e396f4548fe98"]);

/** Нельзя переводить: SCORE и токен, по остатку которого сейчас открыт вход. */
export const isLocked = (t, gateToken = null) => {
  const a = t.address.toLowerCase();
  return ALWAYS_TRACKED.has(a) || (!!gateToken && a === gateToken.toLowerCase());
};

export const modeOf = (t, gateToken = null) => (!isLocked(t, gateToken) && MODES.includes(t.tracking) ? t.tracking : "normal");

/** Пора ли обновлять по расписанию. */
export function due(t, updatedAt, { gateToken = null, now = Date.now() } = {}) {
  const mode = modeOf(t, gateToken);
  if (mode === "stopped") return false;
  return mode !== "rare" || updatedAt == null || now - updatedAt >= RARE_MS;
}

/** Условия «умирающего» по строке монитора: китов 4–9 и цена не выше входа самого дешёвого кита. */
export function dyingRule(row) {
  const n = row.whales.n, first = row.whales.entries[0] ?? null;
  const count = n >= DYING_WHALES[0] && n <= DYING_WHALES[1];
  const below = row.price > 0 && first != null ? row.price <= first : null;
  return { count, below, met: count && below === true };
}

/** Строки вкладки Tracking по всем токенам, включая скрытые, остановленные и ещё не посчитанные. */
export async function trackingView(store, tokens, { plans = {}, gateToken = null, limit = maxTx(), addrs = [] } = {}) {
  const mine = [...new Set(addrs.map((a) => parseWallet(a)?.wallet).filter(Boolean))].slice(0, MAX_WALLETS), out = [];
  for (const [key, t] of Object.entries(tokens)) {
    const built = (await store.cursor(t.address)) != null, locked = isLocked(t, gateToken), slice = t.launchDays ?? null;
    const row = built ? await readRows(store, t, { mine }) : null;
    /* объём известен только из оценки при добавлении токена Solana; у остальных он не замерялся */
    const tx = plans[key]?.est?.total ?? null;
    const judged = !locked && !slice;
    const first = row?.whales.entries[0] ?? null;
    out.push({ key, symbol: t.symbol, name: t.name, chain: t.chain ?? "robinhood", public: t.public, built, locked, slice,
      mode: modeOf(t, gateToken), updatedAt: row?.updatedAt ?? null, whales: row?.whales.n ?? null,
      cap: row?.cap ?? null, firstCap: first != null ? first * t.supply : null,
      /* то же, из чего Longs строит стену китов */
      wall: row ? { list: row.whales.list, price: row.price, median: row.whales.median, medianM: row.whales.medianM, supply: t.supply, mine: row.me?.held ? row.me.entry : null } : null,
      dying: judged && row ? dyingRule(row) : null,
      heavy: { tx, limit, met: judged && tx != null ? tx > limit : null } });
  }
  return out;
}
