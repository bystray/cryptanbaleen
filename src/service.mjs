// Сервисный слой: сборка и обновление позиций токена потоковым режимом, чтение для страницы.
import { readFileSync, mkdirSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { makeClient, CHAINS } from "./resolver.mjs";
import { ethUsdCoinbase } from "./price.mjs";
import { blockClock, linearRate, runStream, exportRows, newState, stateFromRows, MINUTE_KEEP_MS } from "./stream.mjs";
import { openStore, changedRows } from "./store.mjs";
import { openPgStore, dualStore } from "./pg-store.mjs";
import { nullProgress } from "./jobs.mjs";
import { refreshSolana } from "./solana-service.mjs";
export { solanaBusySec } from "./solana-service.mjs";
import { PERIOD_HOURS, DUST, FISH_MIN, walletPeriod, addToTotals, markOf, emptyChanges } from "./changes.mjs";
import { ghostOf, salesPnl } from "./ghosts.mjs";
import { relayedSales, RELAY_MIN } from "./relay.mjs";
import { candleDeals, actsOf, serviceKind } from "./candle.mjs";
import { buildBubbles, BUBBLE_KEEP_MAX } from "./bubbles.mjs";
import { totalOf, traderOf } from "./traders.mjs";
import { findDev, devKnown, launchRoles, EARLY_WINDOW_SEC } from "./launch.mjs";
import { tokenLeaders, crossLeaders, LEADERS_RULE } from "./leaders.mjs";
import { findGroups, groupMarks, groupsInCandle } from "./groups.mjs";
import { passerOf } from "./passers.mjs";
import { buildHistory, dealSeries, holderSeries, medianSeries, positionsAt } from "./wall-history.mjs";
import { makeQueue } from "./one-at-a-time.mjs";
import { onCurve } from "./solana-stream.mjs";
import { readRegistry, mergeTokens, setPool } from "./registry.mjs";
import { findLaunchPool, findLaunchHolders } from "./discover.mjs";
import { quoteTokenUsd } from "./quote-series.mjs";
import { measureSellFee, measureHookFee } from "./fee.mjs";
import { migrateTokenToFee } from "./fee-migrate.mjs";

/** Адреса EVM нечувствительны к регистру, адреса Solana чувствительны. */
export const normAddr = (a) => (String(a).startsWith("0x") ? String(a).toLowerCase() : String(a));

const root = (p) => fileURLToPath(new URL("../" + p, import.meta.url));
const ZERO = "0x0000000000000000000000000000000000000000";
const DEAD = new Set(["0x000000000000000000000000000000000000dead", "0x00000000000000000000000000000000000dead0"]);

export const REGISTRY_FILE = root("data/tokens-admin.json");
export const baseTokens = () => JSON.parse(readFileSync(root("config/tokens.json"), "utf8")).tokens;

export function loadConfig() {
  const cfg = JSON.parse(readFileSync(root("config/tokens.json"), "utf8"));
  cfg.tokens = mergeTokens(cfg.tokens, readRegistry(REGISTRY_FILE));
  /* PoolManager и хук площадки запуска по сетям EVM: Robinhood — верхние поля файла, остальные — раздел chains */
  cfg.nets = { robinhood: { manager: cfg.manager, launchHook: cfg.launchHook }, ...(cfg.chains ?? {}) };
  for (const [key, t] of Object.entries(cfg.tokens)) {
    t.key = key;
    t.token = t.address;
    const net = cfg.nets[t.chain ?? "robinhood"] ?? {};
    t.manager = net.manager;
    t.launchHook = net.launchHook;
    t.skip = new Set([ZERO, ...(t.manager ? [t.manager] : []), t.address, ...(t.curve ? [t.curve] : [])]);
  }
  return cfg;
}

/**
 * Хранилище по BALEEN_STORE: sqlite (по умолчанию) — только data/positions.sqlite; dual — пишет в обе базы, читает SQLite;
 * dual-pg — пишет в обе, читает Postgres; pg — только Postgres (BALEEN_PG_URL). Порядок переезда: sqlite → dual → dual-pg → pg.
 */
export function openDb(mode = process.env.BALEEN_STORE || "sqlite") {
  const lite = () => { mkdirSync(root("data"), { recursive: true }); return openStore(root("data/positions.sqlite")); };
  if (mode === "sqlite") return lite();
  if (mode === "pg") return openPgStore();
  if (mode === "dual" || mode === "dual-pg") return dualStore(lite(), openPgStore(), { read: mode === "dual-pg" ? "pg" : "sqlite" });
  throw new Error("BALEEN_STORE: expected sqlite, dual, dual-pg or pg, not " + mode);
}

const locks = new Map();

/**
 * Токен на кривой: если к блоку head он перешёл на пул, настройки дополняются до чтения этого участка, поэтому
 * свопы нового пула не пропускаются, а сделки кривой (она закрывается блоком создания пула) не задваиваются.
 */
export async function adoptLaunchPool(t, c, { head, from, log = () => {}, file = REGISTRY_FILE }) {
  const pool = await findLaunchPool(c, { manager: t.manager, launchHook: t.launchHook, token: t.address, curve: t.curve, supply: t.supply, decimals: t.decimals, from, to: head });
  if (!pool) return null;
  setPool(file, t.key, pool.poolId, pool.block);
  Object.assign(t, { poolId: pool.poolId.toLowerCase(), curveRange: [t.startBlock, pool.block] });
  log(JSON.stringify({ migrated: t.key, ...pool }));
  return pool;
}

/** Курс нативной монеты сети к доллару по часам (ETH для Robinhood, HYPE для Elysium); кэш — свой файл у каждой сети. */
export function quoteUsd(chain, t = null) {
  const net = CHAINS[chain];
  /* пул токена торгуется не к нативной монете, а к другому токену (t.quote): курс берётся из его пула к стейблу */
  if (t?.quote) return quoteTokenUsd({ network: net.gecko, geckoPool: t.quote.geckoPool, fromMs: Date.parse(net.rateFrom), cachePath: root(`data/q-${chain}-${t.quote.address.slice(2, 10)}-usd.json`) });
  return ethUsdCoinbase(Date.parse(net.rateFrom), Date.now(), root(chain === "robinhood" ? "data/eth-usd.json" : `data/${net.quote.toLowerCase()}-usd.json`), net.rateProduct);
}
/** Якоря времени блоков у каждой сети свои: номера блоков разных цепей не сравнимы. */
export const anchorsFile = (chain) => root(chain === "robinhood" ? "data/anchors.json" : `data/anchors-${chain}.json`);

/** Полная сборка (нет курсора) или инкрементальное обновление до головы цепи (или до блока upTo). */
/** Этапы расчёта Robinhood для журнала задач (src/jobs.mjs). */
export const ROBINHOOD_STEPS = [
  ["prepare", "Rates and block times"],
  ["blocks", "Reading blocks", "blocks"],
  ["save", "Saving to the database"],
];

/** Ставка комиссии токена: явная из настроек, сохранённый замер или новый замер (Robinhood — по продажам, Elysium — по событиям хука); иначе 0. */
const FEE_METERS = { robinhood: measureSellFee, elysium: measureHookFee };
export async function resolveFee(t, store, c, { head, chain, log = () => {}, retryMs = 3_600_000 } = {}) {
  if (typeof t.fee === "number") return t.fee;
  const saved = await store.getMeta(t.address, "fee");
  if (saved && typeof saved.rate === "number") return saved.rate;
  const measure = FEE_METERS[chain];
  if (!measure || !t.poolId) return 0;
  const tried = await store.getMeta(t.address, "feeTry");
  if (tried && Date.now() - tried < retryMs) return 0;
  try {
    const m = await measure(c, t, { head });
    if (m) { await store.setMeta(t.address, "fee", { ...m, at: Date.now() }); log(JSON.stringify({ fee: t.key, ...m })); return m.rate; }
  } catch (e) { log("fee: " + (e.message || e)); }
  await store.setMeta(t.address, "feeTry", Date.now());
  return 0;
}

export async function refreshToken(key, { store, log = () => {}, upTo = null, progress = nullProgress() } = {}) {
  const cfg = loadConfig();
  const t = cfg.tokens[key];
  if (!t) throw new Error("unknown token " + key);
  if (locks.get(key)) throw new Error("an update is already running");
  locks.set(key, true);
  try {
    const own = !store;
    store = store ?? openDb();
    if (t.chain === "solana") {
      const res = await refreshSolana(t, store, { log, progress });
      if (own) await store.close();
      return res;
    }
    const chain = t.chain ?? "robinhood", c = makeClient(chain);
    const t0 = Date.now();
    progress.plan(ROBINHOOD_STEPS);
    progress.start("prepare");
    const head = upTo ?? parseInt(await c.call("eth_blockNumber", []), 16) - 20; // upTo — остановиться на блоке, для сверок
    const series = await quoteUsd(chain, t);
    const rate = linearRate(series);
    const clock = await blockClock(c, { from: Math.max(1, t.startBlock - 100_000), to: head, step: 50_000, cachePath: anchorsFile(chain) });
    const cursor0 = await store.cursor(t.address);
    /* комиссия хука: явная t.fee, иначе замер по продажам (раз в час, пока не получится). Ставка в ценах уже посчитанных позиций — feeApplied;
       пока токен не перенесён на новую ставку (scripts/migrate-fee.mjs), новые сделки считаются по ней же, чтобы цены не смешивались */
    const measured = await resolveFee(t, store, c, { head, chain, log });
    let feeUsed = (await store.getMeta(t.address, "feeApplied")) ?? 0;
    /* токен посчитан без комиссии (был на кривой или ставку не удавалось замерить), а теперь ставка известна: позиции переносятся на неё по базе */
    if (cursor0 != null && measured > 0 && feeUsed === 0 && await migrateTokenToFee(store, t, { f: measured, cursor: cursor0, clockMs: clock, log })) feeUsed = measured;
    t.fee = cursor0 != null ? feeUsed : measured;
    const cursor = cursor0;
    /* создатель запуска ищется один раз и запоминается (в том числе «не найден»); ошибка сети не запоминается */
    if (!devKnown(await store.getMeta(t.address, "dev"))) { try { await store.setMeta(t.address, "dev", await findDev(c, t)); } catch (e) { log("dev: " + (e.message || e)); } }
    const stored = cursor ? await store.loadPositions(t.address) : [];
    const st = cursor ? stateFromRows(stored, cursor) : newState();
    st.last = (await store.getMeta(t.address, "last")) ?? undefined;
    for (const [h, o, hi, lo, c] of (await store.getMeta(t.address, "ohlc")) ?? []) st.ohlc.set(h, [o, hi, lo, c]);
    st.links = cursor ? await store.loadLinks(t.address) : new Map();
    for (const [a, v] of (await store.getMeta(t.address, "codes")) ?? []) st.codes.set(a, !!v);
    const from = cursor ? cursor + 1 : t.startBlock;
    progress.done("prepare");
    if (from > head) { progress.skip("blocks", "no new blocks"); progress.skip("save"); return { mode: "none", head, sec: 0, calls: 0 }; }
    if (!t.poolId) await adoptLaunchPool(t, c, { head, from: cursor ? Math.max(t.startBlock, cursor - 1000) : t.startBlock, log });
    /* служебные контракты запуска (резерв, хранилище позиции ликвидности) не участники торгов: ищутся один раз и запоминаются */
    const lockers = (await store.getMeta(t.address, "lockers")) ?? await findLaunchHolders(c, { manager: t.manager, launchHook: t.launchHook, token: t.address, curve: t.curve, from: t.startBlock, to: head });
    for (const a of lockers) t.skip.add(a);
    const minutes = await store.getMeta(t.address, "ohlc1m");
    for (const [m, o, hi, lo, c] of minutes ?? []) st.ohlc1m.set(m, [o, hi, lo, c]);
    if (cursor && !minutes) {
      // один раз: сделки за последние сутки с небольшим проигрываются в черновом состоянии, из него берутся только минутные свечи
      let lo = t.startBlock, hi = cursor;
      const since = clock(cursor) - MINUTE_KEEP_MS;
      while (hi - lo > 1) { const mid = (lo + hi) >> 1; if (clock(mid) < since) lo = mid; else hi = mid; }
      const draft = newState();
      draft.codes = st.codes;
      await runStream(c, t, draft, { from: hi, to: cursor, rate, clock });
      st.ohlc1m = draft.ohlc1m;
    }
    progress.start("blocks", { total: head - from + 1, note: `${from} → ${head}` });
    const stats = await runStream(c, t, st, { from, to: head, rate, clock, onWindow: ({ hi }) => {
      progress.checkpoint();
      progress.set("blocks", { done: hi - from + 1, note: `up to block ${hi} of ${head}` });
    } });
    progress.done("blocks");
    progress.start("save");
    const all = exportRows(st, t), rows = changedRows(all, stored); // пишутся только изменившиеся позиции
    const ethUsd = rate(Date.now() - 60_000);
    // позиции, отметка о прочитанном блоке и служебные данные пишутся вместе: иначе после обрыва пропущенный участок не дочитался бы
    await store.saveState(t, { rows, block: head, links: st.links, meta: {
      feeApplied: t.fee,
      codes: [...st.codes.entries()].map(([a, v]) => [a, v ? 1 : 0]),
      lockers,
      last: st.last,
      ohlc: [...st.ohlc.entries()].sort((a, b) => a[0] - b[0]).map(([h, c]) => [h, ...c]),
      ohlc1m: [...st.ohlc1m.entries()].map(([m, c]) => [m, ...c]),
      ethusd: ethUsd,
    } });
    const res = { mode: cursor ? "incremental" : "full", from, head, blocks: head - from + 1, sec: +((Date.now() - t0) / 1000).toFixed(1), calls: stats.calls, transfers: stats.transfers,
      swaps: stats.swaps, rows: all.length, written: rows.length, holders: all.filter((r) => r.remaining > 0.001).length };
    progress.done("save", "rows " + all.length + ", written " + rows.length);
    log(JSON.stringify(res));
    if (own) await store.close();
    return res;
  } finally {
    locks.delete(key);
  }
}

/** Данные для страницы: токен, курсор, цена и все позиции. */
export async function tokenView(key, store) {
  const cfg = loadConfig();
  const t = cfg.tokens[key];
  if (!t) return null;
  const cursor = await store.cursor(t.address);
  if (!cursor) return { key, symbol: t.symbol, name: t.name, address: t.address, supply: t.supply, built: false };
  const last = await store.getMeta(t.address, "last");
  let burned = 0;
  const rows = (await store.loadPositions(t.address)).filter((r) => { if (DEAD.has(r.wallet)) { burned += r.remaining; return false; } return true; }).map((r) => ({
    wallet: r.wallet, balance: r.balance, remaining: r.remaining, priced: r.priced_amount, unpriced: r.unpriced_amount, cost: r.cost_usd,
    entry: r.entry_usd, entryAt: r.entry_at, realized: r.realized_usd, lots: JSON.parse(r.lots).length, inherited: JSON.parse(r.lots).some((l) => l[3]),
    computedAt: r.computed_at,
  }));
  return { key, symbol: t.symbol, name: t.name, address: t.address, supply: t.supply, built: true, burned, cursor, price: last ? last.px : null, priceAt: last ? last.at : null,
    ethUsd: await store.getMeta(t.address, "ethusd"), updatedAt: await store.cursorAt(t.address), rows };
}

/** Время последнего прихода или ухода переводом (коды 3 и 4), мс; нужно фильтрам движения. */
function lastTransfer(json) {
  const list = JSON.parse(json || "[]");
  for (let i = list.length - 1; i >= 0; i--) if (list[i][1] === 3 || list[i][1] === 4) return list[i][0] * 1000;
  return null;
}

/** Комиссия токена для страницы: ставка, откуда она (задана или замерена) и учтена ли уже в ценах позиций; null, если комиссии нет. */
export async function feeInfo(t, store) {
  const set = typeof t.fee === "number", saved = set ? null : await store.getMeta(t.address, "fee");
  const rate = set ? t.fee : saved?.rate;
  if (!(rate > 0)) return null;
  /* Solana: ставка прочитана из настроек пула, а цены берутся из движения средств пула, где комиссия уже есть */
  const solana = t.chain === "solana";
  const applied = solana ? rate : (await store.getMeta(t.address, "feeApplied")) ?? 0;
  return { rate, source: set ? "set" : solana ? "pool" : "measured", n: saved?.n ?? null, applied: applied === rate };
}

/** Что нужно для восстановления прошлого: все кошельки токена, служебные адреса и признак программы. */
async function historyInputs(t, store) {
  const codes = new Map((await store.getMeta(t.address, "codes")) ?? []);
  const svc = new Set([...((await store.getMeta(t.address, "lockers")) ?? []), t.launchHook, t.manager, t.curve].filter(Boolean).map((a) => a.toLowerCase()));
  const rows = await store.loadPositions(t.address);
  return { rows, inputs: { rows, supply: t.supply, svc, skip: DEAD, isContract: t.chain === "solana" ? (a) => !onCurve(a) : (a) => !!codes.get(a), fishMin: FISH_MIN * 100 } };
}

/* Линии медиан на графике Залива. Расчёт проигрывает всю историю токена, поэтому ответ держится, пока данные не обновились
   (и не меньше минуты), а крупные токены считаются по одному, чтобы не переполнить память. */
const medianCache = new Map(), medianQueue = makeQueue();
export async function medianHistoryView(key, store, { tokens = loadConfig().tokens, now = Date.now() } = {}) {
  const t = tokens[key];
  if (!t) return null;
  if (!(await store.cursor(t.address))) return { key, points: [] };
  const stamp = String(await store.cursorAt(t.address)), hit = medianCache.get(key);
  if (hit && (hit.stamp === stamp || now - hit.at < 60_000)) return hit.value;
  const value = medianQueue.run(async () => {
    const { inputs } = await historyInputs(t, store);
    return { key, points: medianSeries(buildHistory(inputs).points, { fishMin: inputs.fishMin }) };
  });
  medianCache.set(key, { stamp, at: now, value });
  value.catch(() => medianCache.delete(key));
  return value;
}

/** История «стены китов» для администратора: свечи и ряды состояний кошельков. Служебные адреса — как в Заливе. */
export async function wallHistoryView(key, store, { tokens = loadConfig().tokens } = {}) {
  const t = tokens[key];
  if (!t) return null;
  const head = { key, symbol: t.symbol, name: t.name, chain: t.chain ?? "robinhood", supply: t.supply };
  if (!(await store.cursor(t.address))) return { ...head, built: false };
  const last = await store.getMeta(t.address, "last");
  const hours = (await store.getMeta(t.address, "ohlc")) ?? [];
  const { rows, inputs } = await historyInputs(t, store);
  const h = buildHistory({ ...inputs, hours, recent: (await store.getMeta(t.address, "ohlc1m")) ?? [], fee: t.chain === "solana" ? 0 : (await feeInfo(t, store))?.rate ?? 0 });
  return { ...head, built: true, fishMinPct: FISH_MIN * 100, price: last ? last.px : null, priceAt: last ? last.at : null,
    window: await store.getMeta(t.address, "window"), hours, ...h, deals: dealSeries({ rows, wallets: h.wallets, supply: t.supply, fishMin: FISH_MIN * 100 }), holders: holderSeries({ rows, supply: t.supply, skip: DEAD }) };
}

/** Цена на прошлый момент: закрытие последней минутной свечи (если до неё не дальше часа), иначе часовой. */
async function priceAt(t, store, at) {
  const before = (list) => (list ?? []).filter((c) => c[0] <= at).at(-1);
  const m = before(await store.getMeta(t.address, "ohlc1m"));
  if (m && at - m[0] < 3_600_000) return m[4];
  return before(await store.getMeta(t.address, "ohlc"))?.[4] ?? null;
}

/** Данные Залива: кошельки от 0,05 % эмиссии (по остатку или по пику), с недавними сделками. */
export async function bayView(key, store, mineAddrs = [], { now = Date.now(), at = null, tokens = loadConfig().tokens } = {}) {
  const t = tokens[key];
  if (!t) return null;
  const cursor = await store.cursor(t.address);
  if (!cursor) return { key, symbol: t.symbol, built: false };
  const last = await store.getMeta(t.address, "last");
  /* срез с запуска: «сейчас» для него — конец среза, иначе все периоды пустые */
  const win = await store.getMeta(t.address, "window"), slice = win?.first ? { days: win.first, since: win.since * 1000, until: win.until * 1000 } : null;
  if (slice) now = Math.min(now, slice.until);
  let burned = 0, hiddenPct = 0, hiddenN = 0;
  const rows = [];
  /* at — Залив на прошлый момент (для администратора): позиции восстановлены по сделкам не позже него */
  let all = await store.loadPositions(t.address);
  if (at != null) {
    const codes = new Map((await store.getMeta(t.address, "codes")) ?? []);
    all = positionsAt({ rows: all, supply: t.supply, at, isContract: t.chain === "solana" ? (a) => !onCurve(a) : (a) => !!codes.get(a) });
    now = at;
  }
  /* служебные адреса токена (хранилища запуска, хук площадки, менеджер пулов, кривая): не трейдеры, Залив показывает их отдельной строкой */
  const svc = new Set([...((await store.getMeta(t.address, "lockers")) ?? []), t.launchHook, t.manager, t.curve].filter(Boolean).map((a) => a.toLowerCase()));
  /* периоды отсчитываются от текущего времени: «15 мин» — это последние 15 минут, даже если в них не торговали.
     lastTradeAt нужен только для подписи «Last trade»; давность самих данных страница видит по updatedAt */
  let lastTradeAt = last && at == null ? last.at : 0;
  for (const r of all) { const a = JSON.parse(r.acts); if (a.length && a[a.length - 1][0] > lastTradeAt) lastTradeAt = a[a.length - 1][0]; }
  /* время блока может чуть опережать часы сервера: такая сделка не должна выпасть из периода */
  const asOf = Math.max(now, lastTradeAt);
  const changes = emptyChanges(), marks = new Map();
  /* кто держал токен на начало каждого периода и кто держит сейчас (остаток больше пыли, как в changes): адреса один раз, периоды — номерами.
     Нужен странице, чтобы посчитать «меток было → стало»: метки у каждого свои и сервер их не знает. */
  const holders = { w: [], was: Object.fromEntries(PERIOD_HOURS.map((h) => [h, []])), now: Object.fromEntries(PERIOD_HOURS.map((h) => [h, []])) };
  const mine = new Set(mineAddrs.slice(0, 20).map(normAddr));
  for (const r of all) {
    if (DEAD.has(r.wallet)) { burned += r.remaining; continue; }
    /* новые и вышедшие считаются по всем кошелькам, а не только по фигурам Залива; пулы и кривая в позиции не попадают */
    const w = { balance: r.balance, trades: JSON.parse(r.trades), ntr: r.ntr };
    let hi = -1;
    const slot = () => (hi >= 0 ? hi : (hi = holders.w.push(r.wallet) - 1));
    for (const h of PERIOD_HOURS) {
      const p = walletPeriod(w, asOf - h * 3_600_000);
      addToTotals(changes[h], p, r.balance, t.supply);
      if (p.before != null) {
        if (p.before > DUST) holders.was[h].push(slot());
        if (r.balance > DUST) holders.now[h].push(slot());
      }
      const m = markOf(p, r.balance, t.supply);
      if (m) (marks.get(r.wallet) ?? marks.set(r.wallet, {}).get(r.wallet))[h] = m;
    }
    const pct = (r.remaining / t.supply) * 100, peakPct = (Math.max(r.peak, r.remaining) / t.supply) * 100;
    /* свои кошельки с остатком рисуются всегда, как бы мал он ни был; extra — строка только ради этого (в счёт «скрытых» и медианы не входит) */
    const extra = pct < FISH_MIN * 100 && !(r.entry_usd == null && r.buys === 0 && peakPct >= 1) && r.remaining > 0.001 && mine.has(r.wallet);
    if (pct < FISH_MIN * 100 && !(r.entry_usd == null && r.buys === 0 && peakPct >= 1) && !extra) { if (r.remaining > 0.001) { hiddenPct += pct; hiddenN++; } continue; }
    rows.push({ extra, svc: svc.has(r.wallet), wallet: r.wallet, remaining: r.remaining, peak: Math.max(r.peak, r.remaining), buys: r.buys, entry: r.entry_usd, cost: r.cost_usd, priced: r.priced_amount,
      realized: r.realized_usd, entryAt: r.entry_at, acts: JSON.parse(r.acts), xferAt: lastTransfer(r.trades), marks: marks.get(r.wallet) ?? null, pl: salesPnl(w.trades, asOf, PERIOD_HOURS) });
  }
  /* ушедшие за каждый период: только те, кого сейчас нет на Заливе ни фигурой, ни среди механических хищников */
  const drawn = new Set(rows.map((r) => r.wallet));
  const ghosts = Object.fromEntries(PERIOD_HOURS.map((h) => [h, []]));
  for (const r of all) {
    if (DEAD.has(r.wallet) || drawn.has(r.wallet) || r.balance >= t.supply * FISH_MIN) continue;
    const w = { balance: r.balance, trades: JSON.parse(r.trades), ntr: r.ntr };
    for (const h of PERIOD_HOURS) {
      const g = ghostOf(w, asOf - h * 3_600_000, t.supply);
      /* все сделки ушедшего за период: по ним график находит его фигуру в свече */
      if (g) ghosts[h].push({ wallet: r.wallet, ...g, pl: salesPnl(w.trades, asOf, [h])[h] ?? null, acts: actsOf(w.trades, asOf - h * 3_600_000), realized: r.realized_usd, realizedPartial: r.realized_unknown > 0.001 });
    }
  }
  /* продажа через посредника: перевод на кошелёк, который сразу продал; такой выход считается продажей, а не переводом */
  {
    const peers = new Set();
    for (const list of Object.values(ghosts)) for (const g of list) for (const [peer] of g.moves) peers.add(peer);
    const peerRows = !peers.size ? new Map() : at != null ? new Map(all.map((r) => [r.wallet, r])) : await store.positionsOf(t.address, [...peers]), cache = new Map();
    const tradesOf = (w) => cache.get(w) ?? (cache.set(w, peerRows.get(w) ? JSON.parse(peerRows.get(w).trades) : null), cache.get(w));
    for (const list of Object.values(ghosts)) for (const g of list) {
      if (!g.moves.length) continue;
      const rl = relayedSales(g.moves, tradesOf);
      if (!rl.tokens) continue;
      g.relay = rl;
      if (g.why === "moved" && rl.tokens >= g.moved * RELAY_MIN) g.why = "relay";
    }
  }
  /* зашедшие и вышедшие внутри периода: их нет ни фигурой, ни среди ушедших */
  const passers = Object.fromEntries(PERIOD_HOURS.map((h) => [h, []]));
  for (const r of all) {
    if (DEAD.has(r.wallet) || serviceKind(r.wallet, t.launchHook) || drawn.has(r.wallet) || r.balance >= t.supply * FISH_MIN) continue;
    const w = { balance: r.balance, trades: JSON.parse(r.trades), ntr: r.ntr };
    for (const h of PERIOD_HOURS) {
      const x = passerOf(w, asOf - h * 3_600_000, t.supply);
      if (x) passers[h].push({ wallet: r.wallet, ...x, pl: salesPnl(w.trades, asOf, [h])[h] ?? null, realized: r.realized_usd, realizedPartial: r.realized_unknown > 0.001 });
    }
  }
  for (const list of Object.values(passers)) list.sort((a, b) => b.peak - a.peak);
  // связные кошельки по всему графу; контрагент с числом собственных связей больше HUB считается хабом (контракт запуска, раздача), а не кошельком
  const HUB = 20, outN = new Map(), inN = new Map();
  const allLinks = await store.loadLinks(t.address), bySrc = new Map();
  for (const k of allLinks.keys()) {
    const [s, d] = k.split("|");
    (bySrc.get(s) ?? bySrc.set(s, []).get(s)).push(k); // связи упорядочены по src, dst: порядок как у linksOf
    if (s === d) continue;
    (outN.get(s) ?? outN.set(s, new Set()).get(s)).add(d);
    (inN.get(d) ?? inN.set(d, new Set()).get(d)).add(s);
  }
  const degree = (w) => new Set([...(outN.get(w) ?? []), ...(inN.get(w) ?? [])]).size;
  const hubCache = new Map();
  const isHub = (w) => hubCache.get(w) ?? (hubCache.set(w, degree(w) > HUB), hubCache.get(w));
  const lkOf = (wallet) => {
    const o = outN.get(wallet) ?? new Set(), i = inN.get(wallet) ?? new Set();
    const lk = { from: 0, to: 0, both: 0, hubs: 0 };
    for (const x of new Set([...o, ...i])) {
      if (isHub(x)) { lk.hubs++; continue; }
      if (o.has(x) && i.has(x)) lk.both++; else if (i.has(x)) lk.from++; else lk.to++;
    }
    return lk;
  };
  for (const r of rows) r.lk = lkOf(r.wallet);
  /* у ушедших за период тоже есть связные кошельки: кому передал остаток, от кого получал */
  for (const list of Object.values(ghosts)) for (const g of list) g.lk = lkOf(g.wallet);
  const set = new Set([...rows.map((r) => r.wallet), ...Object.values(ghosts).flatMap((l) => l.map((g) => g.wallet))]);
  /* все связные кошельки списком [кошелёк, направление, токены]: у посредника, продавшего всё, фигуры нет, а если и есть, он может стоять в другом разделе страницы, где стрелка не рисуется */
  const lkwOf = (wallet) => {
    const o = outN.get(wallet) ?? new Set(), i = inN.get(wallet) ?? new Set(), out = [];
    for (const x of new Set([...o, ...i])) {
      if (isHub(x)) continue;
      const sent = o.has(x) ? allLinks.get(wallet + "|" + x)?.[0] ?? 0 : 0, got = i.has(x) ? allLinks.get(x + "|" + wallet)?.[0] ?? 0 : 0;
      out.push([x, o.has(x) && i.has(x) ? "both" : i.has(x) ? "from" : "to", sent + got]);
    }
    const rank = { from: 0, both: 1, to: 2 }; // порядок как у точек под фигурой: приходы, оба, уходы
    const order = (a, b) => rank[a[1]] - rank[b[1]] || b[2] - a[2];
    /* в список из шести сначала берутся кошельки с фигурой: к ним ведут стрелки и кнопка «show» */
    return out.sort((a, b) => set.has(b[0]) - set.has(a[0]) || order(a, b)).slice(0, 6).sort(order);
  };
  for (const r of rows) { const w = lkwOf(r.wallet); if (w.length) r.lkw = w; }
  for (const list of Object.values(ghosts)) for (const g of list) { const w = lkwOf(g.wallet); if (w.length) g.lkw = w; }
  const links = [];
  /* из уже прочитанных связей, без запроса на каждый кошелёк */
  for (const w of set) for (const k of bySrc.get(w) ?? []) {
    const d = k.slice(w.length + 1), [tokens, n] = allLinks.get(k);
    if (set.has(d)) links.push([w, d, tokens, n]);
  }
  /* создатель запуска: рисуется фигурой только пока держит от порога; строка «Creator» показывает его всегда, в том числе давно вышедшего */
  const devMeta = await store.getMeta(t.address, "dev"), devW = devMeta?.wallet ? String(devMeta.wallet).toLowerCase() : null, devPos = devW ? all.find((r) => r.wallet === devW) : null;
  const dev = devW ? { wallet: devW, remaining: devPos?.remaining ?? 0, peak: Math.max(devPos?.peak ?? 0, devPos?.remaining ?? 0), realized: devPos?.realized_usd ?? null, known: !!devPos } : null;
  const then = at != null ? await priceAt(t, store, at) : null;
  return { key, symbol: t.symbol, name: t.name, address: t.address, supply: t.supply, built: true, cursor, price: at != null ? then : last ? last.px : null, priceAt: at != null ? at : last ? last.at : null, at, slice,
    dev, asOf, lastTradeAt: lastTradeAt || null, changes, holders, passers, fishMinPct: FISH_MIN * 100, chain: t.chain ?? "robinhood", updatedAt: at ?? await store.cursorAt(t.address), burnedPct: (burned / t.supply) * 100, hiddenN, hiddenPct, rows, ghosts, links, fee: await feeInfo(t, store) };
}

/** Данные вкладки «Пузыри»: кластеры связанных кошельков токена с долей эмиссии и прибылью. */
export async function bubblesView(key, store, mineAddrs = []) {
  const cfg = loadConfig();
  const t = cfg.tokens[key];
  if (!t) return null;
  const cursor = await store.cursor(t.address);
  if (!cursor) return { key, symbol: t.symbol, built: false };
  const last = await store.getMeta(t.address, "last");
  const rows = (await store.loadPositions(t.address)), links = await store.loadLinks(t.address);
  /* до 100 адресов: свои кошельки и помеченные; больше в строку запроса не помещается разумно */
  const keep = new Set(mineAddrs.slice(0, BUBBLE_KEEP_MAX).map(normAddr));
  /* Dev и Early всегда попадают в ответ (pin), даже если их доля мала: клиент сам решает, показывать ли их */
  const skip = (w) => DEAD.has(w) || !!serviceKind(w, t.launchHook), dev = await store.getMeta(t.address, "dev");
  const pin = t.chain === "solana" ? new Map() : launchRoles(rows, dev, { skip });
  const { clusters, hubs, singlesTotal } = buildBubbles({ rows, links, supply: t.supply, px: last ? last.px : null, keep, pin, skip });
  return { key, symbol: t.symbol, name: t.name, address: t.address, supply: t.supply, built: true, cursor, price: last ? last.px : null, priceAt: last ? last.at : null,
    updatedAt: await store.cursorAt(t.address), hubs, singlesTotal, clusters,
    launch: t.chain === "solana" ? null : { dev: dev?.wallet ?? null, devBoughtPct: dev?.boughtPct ?? null, early: [...pin.values()].filter((r) => r === "early").length, windowSec: EARLY_WINDOW_SEC } };
}

/** Кластеры из двух и более кошельков для подсветки в Заливе: только состав, без цифр. Те же правила, что у «Пузырей». */
export async function bayClustersView(key, store) {
  const cfg = loadConfig();
  const t = cfg.tokens[key];
  if (!t) return null;
  const cursor = await store.cursor(t.address);
  if (!cursor) return { key, built: false, clusters: [] };
  const last = await store.getMeta(t.address, "last");
  const rows = await store.loadPositions(t.address), links = await store.loadLinks(t.address);
  const { clusters } = buildBubbles({ rows, links, supply: t.supply, px: last ? last.px : null,
    skip: (w) => DEAD.has(w) || !!serviceKind(w, t.launchHook) });
  return { key, built: true, clusters: clusters.filter((c) => c.size > 1).map((c) => ({ id: c.id, size: c.size, wallets: c.wallets.map((w) => w.wallet) })) };
}

/** Связные кошельки: прямые контрагенты по переводам вне пула, с их текущей позицией. */
async function linksFor(t, wallet, store) {
  const by = new Map();
  for (const e of await store.linksOf(t.address, wallet)) {
    const other = e.src === wallet ? e.dst : e.src;
    const x = by.get(other) ?? { wallet: other, sent: 0, sentN: 0, recv: 0, recvN: 0, first: e.first_sec, last: e.last_sec };
    if (e.src === wallet) { x.sent += e.tokens; x.sentN += e.n; } else { x.recv += e.tokens; x.recvN += e.n; }
    x.first = Math.min(x.first, e.first_sec); x.last = Math.max(x.last, e.last_sec);
    by.set(other, x);
  }
  const out = [], pos = await store.positionsOf(t.address, [...by.keys()]);
  for (const x of by.values()) {
    const p = pos.get(x.wallet);
    out.push({ ...x, first: x.first * 1000, last: x.last * 1000, remaining: p ? p.remaining : null, entry: p ? p.entry_usd : null, realized: p ? p.realized_usd : null });
  }
  return out.sort((a, b) => b.sent + b.recv - (a.sent + a.recv)).slice(0, 60);
}

/** Данные окна «Сделки кошелька»: позиция, сделки (последние 400) и часовые свечи токена. */
export async function tradesView(key, addr, store) {
  const cfg = loadConfig();
  const t = cfg.tokens[key];
  const r = await store.position(t.address, normAddr(addr));
  if (!r) return null;
  const last = await store.getMeta(t.address, "last");
  return {
    key, symbol: t.symbol, name: t.name, supply: t.supply, address: r.wallet, price: last ? last.px : null, priceAt: last ? last.at : null,
    position: { balance: r.balance, remaining: r.remaining, priced: r.priced_amount, unpriced: r.unpriced_amount, cost: r.cost_usd, entry: r.entry_usd, entryAt: r.entry_at, realized: r.realized_usd,
      lots: JSON.parse(r.lots).map(([amt, px, at, inh]) => ({ amt, px, at, inherited: !!inh })) },
    ntr: r.ntr,
    trades: JSON.parse(r.trades).map(([sec, code, tokens, px, peer]) => ({ t: sec * 1000, kind: ["", "buy", "sell", "in", "out"][code], tokens, px, peer })),
    links: await linksFor(t, r.wallet, store),
    candles: (await store.getMeta(t.address, "ohlc")) ?? [],
  };
}

const dealPositions = async (token, store) => (await store.loadPositions(token)).map((r) => ({ wallet: r.wallet, trades: JSON.parse(r.trades || "[]"), ntr: r.ntr }));
/* группы ищутся по всей истории и держатся до следующего расчёта токена */
const groupCache = new WeakMap();
async function tokenGroups(t, store, positions = null) {
  const token = t.address;
  const byToken = groupCache.get(store) ?? groupCache.set(store, new Map()).get(store), at = await store.cursorAt(token), cached = byToken.get(token);
  if (cached && cached.at === at) return cached.groups;
  const groups = findGroups((positions ?? await dealPositions(token, store)).filter((p) => !serviceKind(p.wallet, t.launchHook)));
  byToken.set(token, { at, groups });
  return groups;
}

/** Сделки всех кошельков за интервал одной свечи (не длиннее суток) или null. */
export async function candleDealsView(key, from, to, store) {
  const cfg = loadConfig();
  const t = cfg.tokens[key];
  /* самый длинный период графика — 14 дней, крайние свечи берутся целиком, поэтому с запасом в сутки */
  if (!t || !(from > 0) || !(to > from) || to - from > 15 * 86_400_000) return null;
  const positions = await dealPositions(t.address, store);
  const deals = candleDeals(positions, from, to, (wallet) => serviceKind(wallet, t.launchHook));
  const { summaries, of } = groupsInCandle(await tokenGroups(t, store, positions), from, to);
  for (const w of deals.wallets) if (of.has(w.wallet)) w.group = of.get(w.wallet);
  return { ...deals, groups: summaries };
}

export async function candlesView(key, store) {
  const cfg = loadConfig();
  const t = cfg.tokens[key];
  if (!t) return null;
  return { key, candles: (await store.getMeta(t.address, "ohlc")) ?? [], minutes: (await store.getMeta(t.address, "ohlc1m")) ?? [], groups: groupMarks(await tokenGroups(t, store)) };
}

export async function walletView(key, addr, store) {
  const cfg = loadConfig();
  const t = cfg.tokens[key];
  const r = await store.position(t.address, normAddr(addr));
  if (!r) return null;
  return { wallet: r.wallet, balance: r.balance, remaining: r.remaining, cost: r.cost_usd, entry: r.entry_usd, entryAt: r.entry_at, realized: r.realized_usd,
    unpriced: r.unpriced_amount, lots: JSON.parse(r.lots).map(([amt, px, at, inh]) => ({ amt, px, at, inherited: !!inh })) };
}

/**
 * В каких ещё токенах базы у этого адреса есть история: сначала открытые позиции (по стоимости), потом закрытые.
 * Адрес EVM сопоставляется между всеми сетями EVM, адрес Solana — только внутри Solana. Скрытые токены видны
 * только администратору (hidden), иначе значок выдал бы, что такой токен есть.
 */
export async function walletTokensView(key, addr, store, { hidden = false, tokens = loadConfig().tokens } = {}) {
  const own = tokens[key];
  if (!own) return null;
  const wallet = normAddr(addr), solana = (t) => t.chain === "solana";
  const found = await Promise.all(Object.entries(tokens)
    .filter(([k, t]) => k !== key && solana(t) === solana(own) && (t.public || hidden) && !t.launchDays)
    .map(async ([k, t]) => {
      const r = await store.position(t.address, wallet);
      if (!r) return null;
      const held = r.remaining > 0.001, px = held ? (await store.getMeta(t.address, "last"))?.px : null;
      return { key: k, symbol: t.symbol, name: t.name, chain: t.chain ?? "robinhood", held, value: px > 0 ? r.remaining * px : null, total: totalOf(r, px), buys: r.buys };
    }));
  const list = found.filter(Boolean).sort((a, b) => b.held - a.held || (b.value ?? 0) - (a.value ?? 0) || a.symbol.localeCompare(b.symbol));
  /* сводный результат по тем же правилам, что у круга на фигуре, вместе с текущим токеном */
  const mine = serviceKind(wallet, own.launchHook) ? null : await store.position(own.address, wallet);
  const trader = mine ? traderOf([totalOf(mine, (await store.getMeta(own.address, "last"))?.px), ...list.map((t) => t.total)]) : null;
  return { tokens: list, trader };
}

/** Сколько адресов за раз принимает запрос «кошельки в других токенах». */
export const OTHER_TOKENS_MAX = 200;

/**
 * Для вкладки «Пузыри»: список кошельков → их позиции в других токенах той же сети и общий итог (круг, как у фигур Залива).
 * Один запрос на пачку адресов; скрытые токены видит только администратор (hidden). Свой токен в список не входит.
 */
export async function walletsOtherTokensView(key, addrs, store, { hidden = false, tokens = loadConfig().tokens } = {}) {
  const own = tokens[key];
  if (!own) return null;
  const solana = (t) => t.chain === "solana";
  const wallets = [...new Set(addrs.slice(0, OTHER_TOKENS_MAX).map(normAddr))].filter((w) => w && !serviceKind(w, own.launchHook));
  const totals = new Map(wallets.map((w) => [w, []])), out = {};
  const ownRows = wallets.length ? await store.positionsOf(own.address, wallets) : new Map();
  const ownPx = (await store.getMeta(own.address, "last"))?.px;
  for (const [w, r] of ownRows) totals.get(w)?.push(totalOf(r, ownPx));
  for (const [k, t] of Object.entries(tokens)) {
    if (k === key || t.launchDays || solana(t) !== solana(own) || !(t.public || hidden) || !wallets.length) continue;
    const found = await store.positionsOf(t.address, wallets);
    if (!found.size) continue;
    const px = (await store.getMeta(t.address, "last"))?.px;
    for (const [w, r] of found) {
      const held = r.remaining > 0.001, total = totalOf(r, px);
      totals.get(w).push(total);
      (out[w] ??= []).push({ key: k, symbol: t.symbol, name: t.name, chain: t.chain ?? "robinhood", held, value: held && px > 0 ? r.remaining * px : null, total });
    }
  }
  for (const list of Object.values(out)) list.sort((a, b) => b.held - a.held || (b.value ?? 0) - (a.value ?? 0) || a.symbol.localeCompare(b.symbol));
  const traders = {};
  for (const [w, list] of totals) { const x = traderOf(list); if (x) traders[w] = x; }
  return { wallets: out, traders };
}

/**
 * Круги для фигур Залива: адрес → сводный результат в токенах базы. Считаются кошельки, которые могли попасть на схему
 * (остаток или пик от 0,1 % эмиссии); скрытые токены входят только для администратора (hidden).
 */
export async function bayTradersView(key, store, { hidden = false, tokens = loadConfig().tokens } = {}) {
  const own = tokens[key];
  if (!own) return null;
  const solana = (t) => t.chain === "solana", limit = own.supply * 0.00099;
  const rows = (await store.resultRows(own.address))
    .filter((r) => Math.max(r.peak, r.remaining, r.balance) >= limit && !DEAD.has(r.wallet) && !serviceKind(r.wallet, own.launchHook));
  const wallets = rows.map((r) => r.wallet), totals = new Map(wallets.map((w) => [w, []]));
  const counted = Object.entries(tokens).filter(([k, t]) => k === key || (solana(t) === solana(own) && (t.public || hidden) && !t.launchDays));
  const others = counted.filter(([k]) => k !== key).map(([, t]) => t.address);
  const found = new Map(); // токен → строки кошельков
  for (const r of await store.resultRowsOf(others, wallets)) (found.get(r.token) ?? found.set(r.token, []).get(r.token)).push(r);
  const prices = await store.metaOf(counted.map(([, t]) => t.address), "last");
  /* порядок сложения по токенам — как в каталоге */
  for (const [k, t] of counted) {
    const px = prices.get(t.address)?.px;
    for (const r of k === key ? rows : found.get(t.address) ?? []) totals.get(r.wallet).push(totalOf(r, px));
  }
  const traders = {};
  for (const [w, list] of totals) { const x = traderOf(list); if (x) traders[w] = x; }
  return { traders };
}

/**
 * Прибыльные кошельки: топ по каждому токену и общий список по сети (EVM вместе, Solana отдельно).
 * В общий список входят кошельки, прошедшие порог минимум в двух токенах сети. Скрытые токены видит только администратор (hidden).
 * Расчёт читает все позиции токенов, поэтому ответ держится в памяти LEADERS_TTL_MS отдельно для обычного и административного вида.
 */
export const LEADERS_TTL_MS = 5 * 60_000;
const leadersCache = new Map();
export async function leadersView(store, { hidden = false, tokens = loadConfig().tokens, rule = LEADERS_RULE, now = Date.now() } = {}) {
  const hit = leadersCache.get(hidden);
  if (hit && now - hit.at < LEADERS_TTL_MS) return hit.view;
  const nets = { evm: { tokens: [], by: {} }, solana: { tokens: [], by: {} } };
  for (const [key, t] of Object.entries(tokens)) {
    if (!(t.public || hidden) || t.launchDays) continue;
    const rows = await store.loadPositions(t.address);
    if (!rows.length) continue;
    const px = (await store.getMeta(t.address, "last"))?.px;
    const list = tokenLeaders(rows, px, { rule, skip: (w) => DEAD.has(w) || !!serviceKind(w, t.launchHook) });
    const net = nets[t.chain === "solana" ? "solana" : "evm"];
    net.by[key] = list;
    net.tokens.push({ key, symbol: t.symbol, name: t.name, chain: t.chain ?? "robinhood", passed: list.length, top: list.slice(0, rule.top) });
  }
  const view = { rule, at: new Date(now).toISOString() };
  for (const [name, net] of Object.entries(nets)) view[name] = { tokens: net.tokens, cross: crossLeaders(net.by, { rule }) };
  leadersCache.set(hidden, { at: now, view });
  return view;
}
