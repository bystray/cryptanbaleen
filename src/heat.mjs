/* Данные тепловой карты китов (главная страница /sea): по каждому построенному токену цена, капитализация, число китов,
   их доля эмиссии, медиана входа и изменение числа китов за 1 ч, 6 ч и неделю. Киты и их вход считаются как в мониторе лонгов (readRows). */
import { readRows, WHALE_PCT, median } from "./longs.mjs";
import { dayChange } from "./sea.mjs";
import { walletPeriod } from "./changes.mjs";
import { positionsAt } from "./wall-history.mjs";
import { modeOf } from "./tracking.mjs";

export const WHALE_HOURS = [1, 3, 6, 24, 168];
const DEAD = new Set(["0x000000000000000000000000000000000000dead", "0x00000000000000000000000000000000000dead0"]);

/** Кошельки, которые когда-либо держали от 1 % эмиссии: только они могли быть китами в любой из моментов. */
function candidates(rows, supply, { svc, dev }) {
  const limit = (supply * WHALE_PCT) / 100;
  return { limit, list: rows.filter((r) => !DEAD.has(r.wallet) && !svc.has(r.wallet) && r.wallet !== dev && (r.entry_usd > 0 || r.buys > 0) && Math.max(r.peak ?? 0, r.balance) >= limit) };
}

/**
 * Что изменилось у китов за каждый период. Кит — кошелёк от 1 % эмиссии по остатку; служебные адреса, создатель запуска
 * и механические держатели (без покупок на пуле) не считаются. Остаток на начало периода восстанавливается из сохранённых
 * сделок кошелька (walletPeriod), вход на тот момент — проигрышем сделок (positionsAt); если сделки до начала не достают,
 * кошелёк в период не попадает. Разбираются только кошельки, когда-либо державшие от 1 %, поэтому расчёт дешёвый.
 * Результат: { [часы]: [стали, перестали, изменение доли китов в п.п., медиана входа китов на начало, медиана на конец] };
 * медиана null, если у китов нет известного входа.
 */
export function whaleMoves(rows, supply, { svc = new Set(), dev = null, now = Date.now(), hours = WHALE_HOURS } = {}) {
  const { limit, list } = candidates(rows, supply, { svc, dev });
  const wallets = list.map((r) => ({ r, w: { balance: r.balance, trades: JSON.parse(r.trades || "[]"), ntr: r.ntr ?? 0 } }));
  const whaleEntries = (positions) => positions.filter((p) => p.balance >= limit && p.entry_usd > 0).map((p) => p.entry_usd);
  const rowsNow = list.map((r) => ({ ...r }));
  const medNow = median(whaleEntries(positionsAt({ rows: rowsNow, supply, at: now })));
  const out = {};
  for (const h of hours) {
    const since = now - h * 3_600_000;
    let joined = 0, left = 0, dShare = 0;
    for (const { r, w } of wallets) {
      const { before } = walletPeriod(w, since);
      if (before == null) continue;
      const was = before >= limit, has = w.balance >= limit;
      if (has && !was) joined++;
      else if (was && !has) left++;
      dShare += ((has ? w.balance : 0) - (was ? before : 0)) / supply * 100;
    }
    const medThen = median(whaleEntries(positionsAt({ rows: rowsNow, supply, at: since })));
    out[h] = [joined, left, Math.round(dShare * 1000) / 1000, medThen, medNow];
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
    /** по периодам в часах: [стали, перестали, изменение доли китов в п.п., медиана входа китов на начало, на конец] */
    moves,
    stale: row.stale,
  };
}

/**
 * Карта и счётчики. Токены без построенной истории и остановленные на карту не попадают; скрытые — только администратору (hidden).
 * Счётчики: all — все токены списка, tracking — под наблюдением (не остановлены), stopped — остановлены, onMap — на карте;
 * stopped в ответе — сами остановленные токены (для списка под картой).
 */
export async function heatView(store, tokens, { hidden = false, now = Date.now(), condition = "activity" } = {}) {
  const list = [], stopped = [];
  const meta = { all: 0, tracking: 0, stopped: 0, onMap: 0 };
  for (const t of Object.values(tokens)) {
    if (!t.public && !hidden) continue;
    meta.all++;
    if (modeOf(t) === "stopped") { meta.stopped++; stopped.push({ key: t.key, symbol: t.symbol, name: t.name, chain: t.chain ?? "robinhood" }); continue; }
    meta.tracking++;
    if ((await store.cursor(t.address)) == null) continue;
    const rows = await store.loadPositions(t.address);
    const row = await readRows(store, t, { now, condition, rows });
    const svc = new Set([...((await store.getMeta(t.address, "lockers")) ?? []), t.launchHook, t.manager, t.curve].filter(Boolean).map((a) => String(a).toLowerCase()));
    const devMeta = await store.getMeta(t.address, "dev"), dev = devMeta?.wallet ? String(devMeta.wallet).toLowerCase() : null;
    list.push(heatRow(row, dayChange(await store.getMeta(t.address, "ohlc")), whaleMoves(rows, t.supply, { svc, dev, now })));
  }
  meta.onMap = list.filter((r) => r.cap > 0).length;
  return { at: now, meta, hours: WHALE_HOURS, tokens: list, stopped };
}
