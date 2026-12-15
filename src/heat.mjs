/* Данные тепловой карты китов (главная страница /sea): по каждому построенному токену цена, капитализация, суточное изменение,
   число китов, их доля эмиссии и медиана их входа. Киты и их вход считаются как в мониторе лонгов (readRows), одним расчётом. */
import { readRows } from "./longs.mjs";
import { dayChange } from "./sea.mjs";
import { modeOf } from "./tracking.mjs";

/** Строка карты из строки монитора лонгов (longRow) и суточного изменения цены в процентах. */
export function heatRow(row, d24) {
  const median = row.whales.median;
  return {
    key: row.key, symbol: row.symbol, name: row.name, chain: row.chain,
    price: row.price, cap: row.cap, d24,
    whales: row.whales.n, share: row.whales.pct,
    median: median > 0 ? median : null,
    /** медиана входа китов относительно рынка: плюс — киты в минусе (вход выше цены), минус — в плюсе */
    rel: median > 0 && row.price > 0 ? median / row.price - 1 : null,
    stale: row.stale,
  };
}

/**
 * Карта и счётчики. Токены без построенной истории и остановленные на карту не попадают; скрытые — только администратору (hidden).
 * Счётчики: all — все токены списка, tracking — под наблюдением (не остановлены), stopped — остановлены, onMap — на карте.
 */
export async function heatView(store, tokens, { hidden = false, now = Date.now(), condition = "activity" } = {}) {
  const tokens_ = [];
  const meta = { all: 0, tracking: 0, stopped: 0, onMap: 0 };
  for (const t of Object.values(tokens)) {
    if (!t.public && !hidden) continue;
    meta.all++;
    if (modeOf(t) === "stopped") { meta.stopped++; continue; }
    meta.tracking++;
    if ((await store.cursor(t.address)) == null) continue;
    const row = await readRows(store, t, { now, condition });
    tokens_.push(heatRow(row, dayChange(await store.getMeta(t.address, "ohlc"))));
  }
  meta.onMap = tokens_.filter((r) => r.cap > 0).length;
  return { at: now, meta, tokens: tokens_ };
}
