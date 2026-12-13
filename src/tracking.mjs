/* Отслеживание токенов. Режим: normal или stopped (не обновляется и не показывается в Longs, расчёт остаётся) —
   выбирает администратор. Интервал обновления задаёт общее условие (activity, whales или silence), пока у токена
   не выбран свой; у SCORE интервал всегда свой. Правила «умирающий» и «тяжёлый» сами режим не переключают. */
import { readRows } from "./longs.mjs";
import { maxTx } from "./estimate.mjs";
import { parseWallet, MAX_WALLETS } from "./my-wallets.mjs";

const HOUR = 3_600_000, DAY = 24 * HOUR, WEEK = 7 * DAY;
export const MODES = ["normal", "stopped"];
export const CONDITIONS = ["activity", "whales", "silence"];
/* свой интервал токена; 0 — как обычно */
export const OWN = { "10min": 0, hour: HOUR, day: DAY, "3days": 3 * DAY };
export const DEFAULT_OWN = "day";
export const DYING_WHALES = [4, 9];
export const ACTIVE_HOURS = { normal: 48, hourly: 12 };
export const SILENT_HOURS = { normal: 2, hourly: 24 };
/* таймер приходит раз в 10 минут: без запаса «раз в час» превращалось бы в «раз в 70 минут» */
const SLACK = 5 * 60_000;
/* SCORE нужен для доступа к сервису: его не останавливают и общее условие на него не действует */
export const ALWAYS_TRACKED = new Set(["0xf37f0568898475dbc21d3f3fd60e396f4548fe98"]);

/** Нельзя останавливать: SCORE и токен, по остатку которого сейчас открыт вход. */
export const isLocked = (t, gateToken = null) => {
  const a = t.address.toLowerCase();
  return ALWAYS_TRACKED.has(a) || (!!gateToken && a === gateToken.toLowerCase());
};

export const modeOf = (t, gateToken = null) => (!isLocked(t, gateToken) && t.tracking === "stopped" ? "stopped" : "normal");

const chosen = (t) => (Object.hasOwn(OWN, t.interval ?? "") ? t.interval : null);
/** Свой интервал токена или null, если действует общее условие; у SCORE и токена входа он есть всегда. */
export const ownOf = (t, gateToken = null) => chosen(t) ?? (isLocked(t, gateToken) ? DEFAULT_OWN : null);

/** По часовым свечам [начало часа, мс, …] на момент ref: часов со сделками за неделю, часов тишины, моложе ли недели. */
export function activity(candles, ref) {
  if (!candles?.length) return { hours: null, silentH: null, young: true };
  let hours = 0;
  for (const c of candles) if (c[0] > ref - WEEK && c[0] <= ref) hours++;
  return { hours, silentH: Math.max(0, Math.floor((ref - candles[candles.length - 1][0]) / HOUR)), young: candles[0][0] > ref - WEEK };
}

/** Условия «умирающего» по строке монитора: китов 4–9 и цена не выше входа самого дешёвого кита. */
export function dyingRule(row) {
  const n = row.whales.n, first = row.whales.entries[0] ?? null;
  const count = n >= DYING_WHALES[0] && n <= DYING_WHALES[1];
  const below = row.price > 0 && first != null ? row.price <= first : null;
  return { count, below, met: count && below === true };
}

/** Интервал в мс сверх обычного расписания (0 — как обычно). Считается на момент последнего обновления, а не на сейчас. */
export function intervalOf(t, { candles = null, updatedAt = null, row = null, condition = "activity", gateToken = null, now = Date.now() } = {}) {
  const a = activity(candles, updatedAt ?? now);
  const own = ownOf(t, gateToken);
  let ms = 0;
  if (own) ms = OWN[own];
  else if (condition === "whales") ms = row && dyingRule(row).met ? 3 * DAY : 0;
  else if (condition === "silence") ms = a.silentH == null || a.silentH < SILENT_HOURS.normal ? 0 : a.silentH < SILENT_HOURS.hourly ? HOUR : DAY;
  /* токен моложе недели ещё не набрал часов: по активности его не замедляем */
  else ms = a.young || a.hours >= ACTIVE_HOURS.normal ? 0 : a.hours >= ACTIVE_HOURS.hourly ? HOUR : DAY;
  return { ms, hours: a.hours, silentH: a.silentH, own };
}

/** То же по базе. */
export async function intervalFor(store, t, { condition = "activity", gateToken = null } = {}) {
  return intervalOf(t, { candles: await store.getMeta(t.address, "ohlc"), updatedAt: await store.cursorAt(t.address),
    row: condition === "whales" ? await readRows(store, t) : null, condition, gateToken });
}

/** Пора ли обновлять по расписанию. */
export function due(ms, mode, updatedAt, now = Date.now()) {
  if (mode === "stopped") return false;
  return !ms || updatedAt == null || now - updatedAt >= ms - SLACK;
}

/** Строки вкладки Tracking по всем токенам, включая скрытые, остановленные и ещё не посчитанные. held — ключи частого цикла. */
export async function trackingView(store, tokens, { plans = {}, gateToken = null, limit = maxTx(), addrs = [], condition = "activity", held = [] } = {}) {
  const mine = [...new Set(addrs.map((a) => parseWallet(a)?.wallet).filter(Boolean))].slice(0, MAX_WALLETS), out = [];
  for (const [key, t] of Object.entries(tokens)) {
    const built = (await store.cursor(t.address)) != null, locked = isLocked(t, gateToken), slice = t.launchDays ?? null;
    const row = built ? await readRows(store, t, { mine, condition }) : null;
    const every = built ? intervalOf(t, { candles: await store.getMeta(t.address, "ohlc"), updatedAt: row.updatedAt, row, condition, gateToken }) : null;
    /* объём известен только из оценки при добавлении токена Solana; у остальных он не замерялся */
    const tx = plans[key]?.est?.total ?? null;
    const judged = !locked && !slice;
    out.push({ key, symbol: t.symbol, name: t.name, chain: t.chain ?? "robinhood", public: t.public, built, locked, slice,
      mode: modeOf(t, gateToken), updatedAt: row?.updatedAt ?? null, whales: row?.whales.n ?? null,
      intervalMs: every?.ms ?? null, hours: every?.hours ?? null, silentH: every?.silentH ?? null,
      own: ownOf(t, gateToken), held: held.includes(key),
      /* что дало бы условие — для пункта «Auto» */
      autoMs: built && !locked ? intervalOf({ ...t, interval: undefined }, { candles: await store.getMeta(t.address, "ohlc"), updatedAt: row.updatedAt, row, condition, gateToken }).ms : null,
      /* то же, из чего Longs строит стену китов */
      wall: row ? { list: row.whales.list, price: row.price, median: row.whales.median, medianM: row.whales.medianM, supply: t.supply, mine: row.me?.held ? row.me.entry : null } : null,
      dying: judged && row ? dyingRule(row) : null,
      heavy: { tx, limit, met: judged && tx != null ? tx > limit : null } });
  }
  return out;
}
