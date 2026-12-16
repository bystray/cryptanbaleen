/* Данные тепловой карты китов (главная страница /sea): по каждому построенному токену цена, капитализация, число китов,
   их доля эмиссии, медиана входа, реализованный и нереализованный P/L и их изменения за периоды. Киты и их вход считаются как в мониторе лонгов (readRows). */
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

/** Цена на прошлый момент по свечам [мс, o, h, l, c]: закрытие последней минутной свечи (если до неё не дальше часа), иначе часовой; null, если тогда цены не было. */
export function priceThen(at, minutes, hours) {
  const before = (list) => (list ?? []).filter((c) => c[0] <= at).at(-1);
  const m = before(minutes);
  if (m && at - m[0] < 3_600_000) return m[4];
  return before(hours)?.[4] ?? null;
}

/**
 * P/L нынешних китов (тот же круг, что в числе китов на плитке). realized — по всем их продажам, unrealized — остаток
 * с известным входом по нынешней цене минус уплаченное; null, если цены нет. change[часы] — на сколько каждая из этих
 * двух частей изменилась за период у тех же кошельков: оба конца считаются проигрышем сделок (positionsAt), чтобы разность не зависела
 * от способа расчёта; кошелёк, чьи сделки не достают до начала периода, в изменение не входит.
 * born — время первой свечи. Если тогда токена ещё не было, до запуска у китов ничего не было, и изменение за период —
 * это весь их нынешний P/L с пометкой young.
 */
export function whalePL(rows, supply, { svc = new Set(), dev = null, price = null, priceAt = () => null, born = null, now = Date.now(), hours = WHALE_HOURS } = {}) {
  const whales = rows.filter((r) => !DEAD.has(r.wallet) && !svc.has(r.wallet) && r.wallet !== dev && r.entry_usd > 0 && (r.remaining / supply) * 100 >= WHALE_PCT);
  const sum = (list, px) => list.reduce((s, p) => { s.realized += p.realized_usd; s.unrealized += p.priced_amount * px - p.cost_usd; return s; }, { realized: 0, unrealized: 0 });
  if (!(price > 0)) return { now: null, change: {} };
  const reach = whales.map((r) => ({ r, w: { balance: r.balance, trades: JSON.parse(r.trades || "[]"), ntr: r.ntr ?? 0 } }));
  const change = {};
  const t = sum(whales, price), total = { realized: Math.round(t.realized), unrealized: Math.round(t.unrealized) };
  for (const h of hours) {
    const since = now - h * 3_600_000, px = priceAt(since);
    const list = reach.filter(({ w }) => walletPeriod(w, since).before != null).map(({ r }) => ({ ...r }));
    if (!(px > 0) && born > since) { change[h] = { ...total, young: true }; continue; }
    if (!(px > 0) || !list.length) { change[h] = null; continue; }
    const a = sum(positionsAt({ rows: list, supply, at: since }), px), b = sum(positionsAt({ rows: list, supply, at: now }), price);
    change[h] = { realized: Math.round(b.realized - a.realized), unrealized: Math.round(b.unrealized - a.unrealized) };
  }
  return { now: total, change };
}

/** Окно ленты Ocean Pulse и пороги значимости событий. Окно своё, от переключателя карты не зависит: за час реализаций почти не бывает. */
export const PULSE = { hours: 24, realizedUsd: 1000, supplyPP: 0.5, unrealizedUsd: 2000, unrealizedShare: 0.1, max: 3 };
/* чем меньше, тем выше в ленте: сначала реализации, потом остатки, потом бумажное изменение */
const RANK = { profit: 0, loss: 0, accumulation: 1, distribution: 1, unrealized: 2 };

/**
 * Самое важное событие по токену за окно Pulse или null. Выборка — все, кто был китом на начало окна или является им сейчас,
 * поэтому продавший всё не пропадает; кошелёк, чьи сделки не достают до начала окна, не считается.
 * profit/loss — реализованное продажами за окно: прибыли и убытки кошельков складываются раздельно (other — вторая сторона).
 * accumulation/distribution — только подтверждённое: и чистые покупки минус продажи на пуле, и изменение остатка одного знака,
 * берётся меньшее из двух, поэтому переводы событием не становятся. unrealized — изменение бумажного результата (pl из whalePL).
 * value — доллары, для accumulation/distribution — п.п. эмиссии; usd — доллары для порядка в ленте.
 */
export function whalePulse(rows, supply, { svc = new Set(), dev = null, price = null, pl = null, now = Date.now() } = {}) {
  if (!(price > 0)) return null;
  const since = now - PULSE.hours * 3_600_000;
  const { limit, list } = candidates(rows, supply, { svc, dev });
  const reach = [];
  let traded = 0, held = 0;
  for (const r of list) {
    const trades = JSON.parse(r.trades || "[]");
    const { before } = walletPeriod({ balance: r.balance, trades, ntr: r.ntr ?? 0 }, since);
    if (before == null || (before < limit && r.balance < limit)) continue;
    reach.push({ ...r });
    held += r.balance - before;
    for (const [sec, code, tokens] of trades) if (sec * 1000 >= since && (code === 1 || code === 2)) traded += code === 1 ? tokens : -tokens;
  }
  const was = new Map(positionsAt({ rows: reach, supply, at: since }).map((p) => [p.wallet, p.realized_usd]));
  let gain = 0, loss = 0;
  for (const p of positionsAt({ rows: reach, supply, at: now })) {
    const d = p.realized_usd - (was.get(p.wallet) ?? 0);
    if (d > 0) gain += d; else loss += d;
  }
  if (Math.max(gain, -loss) >= PULSE.realizedUsd) {
    const up = gain >= -loss, value = Math.round(up ? gain : loss), rest = Math.round(up ? loss : gain);
    return { type: up ? "profit" : "loss", value, other: rest || null, usd: Math.abs(value) };
  }
  const moved = traded > 0 && held > 0 ? Math.min(traded, held) : traded < 0 && held < 0 ? Math.max(traded, held) : 0;
  const pp = (moved / supply) * 100;
  if (Math.abs(pp) >= PULSE.supplyPP) return { type: pp > 0 ? "accumulation" : "distribution", value: Math.round(pp * 10) / 10, usd: Math.round(Math.abs(moved) * price) };
  const d = pl?.change?.[PULSE.hours]?.unrealized;
  if (d == null || Math.abs(d) < PULSE.unrealizedUsd) return null;
  /* доля — от нынешней стоимости позиций с известным входом у нынешних китов */
  const worth = rows.reduce((s, r) => (!DEAD.has(r.wallet) && !svc.has(r.wallet) && r.wallet !== dev && r.entry_usd > 0 && (r.remaining / supply) * 100 >= WHALE_PCT ? s + r.priced_amount * price : s), 0);
  return Math.abs(d) >= worth * PULSE.unrealizedShare ? { type: "unrealized", value: d, usd: Math.abs(d) } : null;
}

/**
 * Доказательство события ленты: кошельки, из которых сложилось число на карточке (выборки те же, что в whalePulse и whalePL).
 * На каждый: balance — остаток, share — % эмиссии, entry — вход, value — остаток по нынешней цене, realized — по всем продажам,
 * delta — вклад в число карточки: profit/loss — доллары реализации за окно, accumulation/distribution — п.п. эмиссии,
 * купленные минус проданные на пуле (held — изменение остатка, тоже п.п.), unrealized — изменение бумажного результата.
 * Порядок — по величине вклада. totals для накопления: карточка берёт меньшее из сделок и изменения остатка.
 */
export function pulseProof(type, rows, supply, { svc = new Set(), dev = null, price = null, priceAt = () => null, born = null, now = Date.now() } = {}) {
  const since = now - PULSE.hours * 3_600_000;
  const reached = (r) => walletPeriod({ balance: r.balance, trades: JSON.parse(r.trades || "[]"), ntr: r.ntr ?? 0 }, since).before;
  const line = (r, delta, extra) => ({
    wallet: r.wallet, balance: r.balance, share: (r.balance / supply) * 100, entry: r.entry_usd > 0 ? r.entry_usd : null,
    value: r.balance * price, realized: r.realized_usd ?? 0, delta, ...extra,
  });
  let out = [], totals = null;
  if (type === "unrealized") {
    const whales = rows.filter((r) => !DEAD.has(r.wallet) && !svc.has(r.wallet) && r.wallet !== dev && r.entry_usd > 0 && (r.remaining / supply) * 100 >= WHALE_PCT);
    const px = priceAt(since), young = !(px > 0) && born > since;
    const list = young ? whales : whales.filter((r) => reached(r) != null);
    const paper = (at, p) => new Map(positionsAt({ rows: list.map((r) => ({ ...r })), supply, at }).map((x) => [x.wallet, x.priced_amount * p - x.cost_usd]));
    const b = paper(now, price), a = young ? new Map() : paper(since, px);
    out = list.map((r) => line(r, (b.get(r.wallet) ?? 0) - (a.get(r.wallet) ?? 0)));
  } else {
    const { limit, list } = candidates(rows, supply, { svc, dev });
    const reach = [], before = new Map();
    for (const r of list) {
      const was = reached(r);
      if (was == null || (was < limit && r.balance < limit)) continue;
      before.set(r.wallet, was);
      reach.push({ ...r });
    }
    if (type === "profit" || type === "loss") {
      const was = new Map(positionsAt({ rows: reach, supply, at: since }).map((p) => [p.wallet, p.realized_usd]));
      const is = new Map(positionsAt({ rows: reach, supply, at: now }).map((p) => [p.wallet, p.realized_usd]));
      out = reach.map((r) => line(r, (is.get(r.wallet) ?? 0) - (was.get(r.wallet) ?? 0)));
    } else {
      totals = { traded: 0, held: 0 };
      out = reach.map((r) => {
        let traded = 0;
        for (const [sec, code, tokens] of JSON.parse(r.trades || "[]")) if (sec * 1000 >= since && (code === 1 || code === 2)) traded += code === 1 ? tokens : -tokens;
        const held = r.balance - before.get(r.wallet);
        totals.traded += (traded / supply) * 100;
        totals.held += (held / supply) * 100;
        return line(r, (traded / supply) * 100, { held: (held / supply) * 100 });
      });
    }
  }
  /* в списке только те, кто изменил число: меньше доллара или тысячной доли процента — не вклад */
  const least = type === "accumulation" || type === "distribution" ? 0.001 : 1;
  out = out.filter((w) => Math.abs(w.delta) >= least || Math.abs(w.held ?? 0) >= least).sort((x, y) => Math.abs(y.delta) - Math.abs(x.delta));
  return { wallets: out, totals };
}

/** Лента: не больше одного события на токен (items уже такие), по важности вида, затем по долларам. */
export function rankPulse(items) {
  return [...items].sort((a, b) => RANK[a.type] - RANK[b.type] || b.usd - a.usd).slice(0, PULSE.max);
}

/** Строка карты из строки монитора лонгов (longRow), суточного изменения цены в процентах и движений китов (whaleMoves). */
export function heatRow(row, d24, moves = {}, pl = null, born = null) {
  const median = row.whales.median;
  return {
    key: row.key, symbol: row.symbol, name: row.name, chain: row.chain,
    price: row.price, cap: row.cap, d24,
    whales: row.whales.n, share: row.whales.pct,
    median: median > 0 ? median : null,
    /** по периодам в часах: [стали, перестали, изменение доли китов в п.п., медиана входа китов на начало, на конец] */
    moves,
    /** P/L нынешних китов в долларах: { now: { realized, unrealized } | null, change: { [часы]: { realized, unrealized } | null } } */
    pl,
    /** время первой свечи, мс: по нему на плитке значок возраста у токена моложе периода */
    born,
    stale: row.stale,
  };
}

/**
 * Карта и счётчики. Токены без построенной истории и остановленные на карту не попадают; скрытые — только администратору (hidden).
 * Счётчики: all — все токены списка, tracking — под наблюдением (не остановлены), stopped — остановлены, onMap — на карте;
 * stopped в ответе — сами остановленные токены (для списка под картой).
 */
export async function heatView(store, tokens, { hidden = false, now = Date.now(), condition = "activity" } = {}) {
  const list = [], stopped = [], events = [];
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
    const ohlc = await store.getMeta(t.address, "ohlc"), ohlc1m = await store.getMeta(t.address, "ohlc1m");
    const born = ohlc?.[0]?.[0] ?? null;
    const pl = whalePL(rows, t.supply, { svc, dev, now, price: row.price, priceAt: (at) => priceThen(at, ohlc1m, ohlc), born });
    list.push(heatRow(row, dayChange(ohlc), whaleMoves(rows, t.supply, { svc, dev, now }), pl, born));
    /* по устаревшим данным событий не объявляем */
    const event = row.stale ? null : whalePulse(rows, t.supply, { svc, dev, now, price: row.price, pl });
    if (event) events.push({ key: row.key, symbol: row.symbol, chain: row.chain, ...event, proof: () => pulseProof(event.type, rows, t.supply, { svc, dev, now, price: row.price, born, priceAt: (at) => priceThen(at, ohlc1m, ohlc) }) });
  }
  meta.onMap = list.filter((r) => r.cap > 0).length;
  return { at: now, meta, hours: WHALE_HOURS, tokens: list, stopped, pulse: { hours: PULSE.hours, events: rankPulse(events).map(({ proof, ...e }) => ({ ...e, price: list.find((r) => r.key === e.key).price, ...proof() })) } };
}
