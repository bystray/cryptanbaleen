/* Данные тепловой карты китов (главная страница /sea): по каждому построенному токену цена, капитализация, число китов,
   их доля эмиссии, медиана входа и изменение числа китов за 1 ч, 6 ч и неделю. Киты и их вход считаются как в мониторе лонгов (readRows). */
import { readRows, WHALE_PCT } from "./longs.mjs";
import { dayChange } from "./sea.mjs";
import { walletPeriod } from "./changes.mjs";
import { modeOf } from "./tracking.mjs";

export const WHALE_HOURS = [1, 3, 6, 24, 168];
const DEAD = new Set(["0x000000000000000000000000000000000000dead", "0x00000000000000000000000000000000000dead0"]);

/**
 * Кто стал китом и кто перестал им быть за каждый период. Кит — кошелёк от 1 % эмиссии по остатку; служебные адреса,
 * создатель запуска и механические держатели (без покупок на пуле) не считаются.
 * Остаток на начало периода восстанавливается из сохранённых сделок кошелька (walletPeriod); если они до начала не достают,
 * кошелёк в период не попадает. Сделки разбирались бы у всех кошельков, поэтому берутся только те, кто когда-либо держал от 1 %.
 * Результат: { [часы]: [стали, перестали] }.
 */
export function whaleMoves(rows, supply, { svc = new Set(), dev = null, now = Date.now(), hours = WHALE_HOURS } = {}) {
  const limit = (supply * WHALE_PCT) / 100, out = Object.fromEntries(hours.map((h) => [h, [0, 0]]));
  for (const r of rows) {
    if (DEAD.has(r.wallet) || svc.has(r.wallet) || r.wallet === dev) continue;
    if (!(r.entry_usd > 0) && r.buys === 0) continue;
    if (Math.max(r.peak ?? 0, r.balance) < limit) continue;
    const w = { balance: r.balance, trades: JSON.parse(r.trades || "[]"), ntr: r.ntr ?? 0 };
    for (const h of hours) {
      const { before } = walletPeriod(w, now - h * 3_600_000);
      if (before == null) continue;
      const was = before >= limit, has = w.balance >= limit;
      if (has && !was) out[h][0]++;
      else if (was && !has) out[h][1]++;
    }
  }
  return out;
}

/** Строка карты из строки монитора лонгов (longRow), суточного изменения цены в процентах и движений китов (whaleMoves). */
export function heatRow(row, d24, moves = {}) {
  const median = row.whales.median;
  return {
    key: row.key, symbol: row.symbol, name: row.name, chain: row.chain,
    price: row.price, cap: row.cap, d24,
    whales: row.whales.n, share: row.whales.pct,
    median: median > 0 ? median : null,
    /** [стали, перестали] по периодам в часах */
    moves,
    stale: row.stale,
  };
}

/**
 * Карта и счётчики. Токены без построенной истории и остановленные на карту не попадают; скрытые — только администратору (hidden).
 * Счётчики: all — все токены списка, tracking — под наблюдением (не остановлены), stopped — остановлены, onMap — на карте.
 */
export async function heatView(store, tokens, { hidden = false, now = Date.now(), condition = "activity" } = {}) {
  const list = [];
  const meta = { all: 0, tracking: 0, stopped: 0, onMap: 0 };
  for (const t of Object.values(tokens)) {
    if (!t.public && !hidden) continue;
    meta.all++;
    if (modeOf(t) === "stopped") { meta.stopped++; continue; }
    meta.tracking++;
    if ((await store.cursor(t.address)) == null) continue;
    const rows = await store.loadPositions(t.address);
    const row = await readRows(store, t, { now, condition, rows });
    const svc = new Set([...((await store.getMeta(t.address, "lockers")) ?? []), t.launchHook, t.manager, t.curve].filter(Boolean).map((a) => String(a).toLowerCase()));
    const devMeta = await store.getMeta(t.address, "dev"), dev = devMeta?.wallet ? String(devMeta.wallet).toLowerCase() : null;
    list.push(heatRow(row, dayChange(await store.getMeta(t.address, "ohlc")), whaleMoves(rows, t.supply, { svc, dev, now })));
  }
  meta.onMap = list.filter((r) => r.cap > 0).length;
  return { at: now, meta, hours: WHALE_HOURS, tokens: list };
}
