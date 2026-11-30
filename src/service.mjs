// Сервисный слой: сборка и обновление позиций токена потоковым режимом, чтение для страницы.
import { readFileSync, mkdirSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { makeClient } from "./resolver.mjs";
import { ethUsdCoinbase } from "./price.mjs";
import { blockClock, linearRate, runStream, exportRows, newState, stateFromRows, MINUTE_KEEP_MS } from "./stream.mjs";
import { openStore } from "./store.mjs";
import { refreshSolana } from "./solana-service.mjs";
import { PERIOD_HOURS, walletPeriod, addToTotals, markOf, emptyChanges } from "./changes.mjs";
import { ghostOf } from "./ghosts.mjs";
import { candleDeals, actsOf, serviceKind } from "./candle.mjs";
import { findGroups, groupMarks, groupsInCandle } from "./groups.mjs";
import { passerOf } from "./passers.mjs";
import { readRegistry, mergeTokens, setPool } from "./registry.mjs";
import { findLaunchPool } from "./discover.mjs";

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
  for (const [key, t] of Object.entries(cfg.tokens)) {
    t.key = key;
    t.token = t.address;
    t.manager = cfg.manager;
    t.launchHook = cfg.launchHook;
    t.skip = new Set([ZERO, cfg.manager, t.address, ...(t.curve ? [t.curve] : [])]);
  }
  return cfg;
}

export function openDb() {
  mkdirSync(root("data"), { recursive: true });
  return openStore(root("data/positions.sqlite"));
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

/** Полная сборка (нет курсора) или инкрементальное обновление до головы цепи (или до блока upTo). */
export async function refreshToken(key, { store, log = () => {}, upTo = null } = {}) {
  const cfg = loadConfig();
  const t = cfg.tokens[key];
  if (!t) throw new Error("неизвестный токен " + key);
  if (locks.get(key)) throw new Error("обновление уже идёт");
  locks.set(key, true);
  try {
    const own = !store;
    store = store ?? openDb();
    if (t.chain === "solana") {
      const res = await refreshSolana(t, store, { log });
      if (own) store.db.close();
      return res;
    }
    const c = makeClient("robinhood");
    const t0 = Date.now();
    const head = upTo ?? parseInt(await c.call("eth_blockNumber", []), 16) - 20; // upTo — остановиться на блоке, для сверок
    const series = await ethUsdCoinbase(Date.parse("2026-08-01"), Date.now(), root("data/eth-usd.json"));
    const rate = linearRate(series);
    const clock = await blockClock(c, { from: t.startBlock - 100_000, to: head, step: 50_000, cachePath: root("data/anchors.json") });
    const cursor = store.cursor(t.address);
    const st = cursor ? stateFromRows(store.loadPositions(t.address), cursor) : newState();
    st.last = store.getMeta(t.address, "last") ?? undefined;
    for (const [h, o, hi, lo, c] of store.getMeta(t.address, "ohlc") ?? []) st.ohlc.set(h, [o, hi, lo, c]);
    st.links = cursor ? store.loadLinks(t.address) : new Map();
    for (const [a, v] of store.getMeta(t.address, "codes") ?? []) st.codes.set(a, !!v);
    const from = cursor ? cursor + 1 : t.startBlock;
    if (from > head) return { mode: "none", head, sec: 0, calls: 0 };
    if (!t.poolId) await adoptLaunchPool(t, c, { head, from: cursor ? Math.max(t.startBlock, cursor - 1000) : t.startBlock, log });
    const minutes = store.getMeta(t.address, "ohlc1m");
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
    const stats = await runStream(c, t, st, { from, to: head, rate, clock });
    const rows = exportRows(st, t);
    const ethUsd = rate(Date.now() - 60_000);
    // позиции, отметка о прочитанном блоке и служебные данные пишутся вместе: иначе после обрыва пропущенный участок не дочитался бы
    store.atomic(() => {
      store.savePositions(t.address, rows, head);
      store.saveLinks(t.address, st.links);
      store.setMeta(t.address, "codes", [...st.codes.entries()].map(([a, v]) => [a, v ? 1 : 0]));
      if (st.last) store.setMeta(t.address, "last", st.last);
      store.setMeta(t.address, "ohlc", [...st.ohlc.entries()].sort((a, b) => a[0] - b[0]).map(([h, c]) => [h, ...c]));
      store.setMeta(t.address, "ohlc1m", [...st.ohlc1m.entries()].map(([m, c]) => [m, ...c]));
      store.setMeta(t.address, "ethusd", ethUsd);
    });
    const res = { mode: cursor ? "incremental" : "full", from, head, blocks: head - from + 1, sec: +((Date.now() - t0) / 1000).toFixed(1), calls: stats.calls, transfers: stats.transfers,
      swaps: stats.swaps, rows: rows.length, holders: rows.filter((r) => r.remaining > 0.001).length };
    log(JSON.stringify(res));
    if (own) store.db.close();
    return res;
  } finally {
    locks.delete(key);
  }
}

/** Данные для страницы: токен, курсор, цена и все позиции. */
export function tokenView(key, store) {
  const cfg = loadConfig();
  const t = cfg.tokens[key];
  if (!t) return null;
  const cursor = store.cursor(t.address);
  if (!cursor) return { key, symbol: t.symbol, name: t.name, address: t.address, supply: t.supply, built: false };
  const last = store.getMeta(t.address, "last");
  let burned = 0;
  const rows = store.loadPositions(t.address).filter((r) => { if (DEAD.has(r.wallet)) { burned += r.remaining; return false; } return true; }).map((r) => ({
    wallet: r.wallet, balance: r.balance, remaining: r.remaining, priced: r.priced_amount, unpriced: r.unpriced_amount, cost: r.cost_usd,
    entry: r.entry_usd, entryAt: r.entry_at, realized: r.realized_usd, lots: JSON.parse(r.lots).length, inherited: JSON.parse(r.lots).some((l) => l[3]),
    computedAt: r.computed_at,
  }));
  return { key, symbol: t.symbol, name: t.name, address: t.address, supply: t.supply, built: true, burned, cursor, price: last ? last.px : null, priceAt: last ? last.at : null,
    ethUsd: store.getMeta(t.address, "ethusd"), updatedAt: rows[0]?.computedAt ?? null, rows };
}

/** Время последнего прихода или ухода переводом (коды 3 и 4), мс; нужно фильтрам движения. */
function lastTransfer(json) {
  const list = JSON.parse(json || "[]");
  for (let i = list.length - 1; i >= 0; i--) if (list[i][1] === 3 || list[i][1] === 4) return list[i][0] * 1000;
  return null;
}

/** Данные Залива: кошельки от 0,1 % эмиссии (по остатку или по пику), с недавними сделками. */
export function bayView(key, store) {
  const cfg = loadConfig();
  const t = cfg.tokens[key];
  if (!t) return null;
  const cursor = store.cursor(t.address);
  if (!cursor) return { key, symbol: t.symbol, built: false };
  const last = store.getMeta(t.address, "last");
  let burned = 0, hiddenPct = 0, hiddenN = 0;
  const rows = [];
  const all = store.loadPositions(t.address);
  /* периоды отсчитываются от последней сделки в данных (расписания обновления нет) */
  let asOf = last ? last.at : 0;
  for (const r of all) { const a = JSON.parse(r.acts); if (a.length && a[a.length - 1][0] > asOf) asOf = a[a.length - 1][0]; }
  if (!asOf) asOf = Date.now();
  const changes = emptyChanges(), marks = new Map();
  for (const r of all) {
    if (DEAD.has(r.wallet)) { burned += r.remaining; continue; }
    /* новые и вышедшие считаются по всем кошелькам, а не только по фигурам Залива; пулы и кривая в позиции не попадают */
    const w = { balance: r.balance, trades: JSON.parse(r.trades), ntr: r.ntr };
    for (const h of PERIOD_HOURS) {
      const p = walletPeriod(w, asOf - h * 3_600_000);
      addToTotals(changes[h], p, r.balance, t.supply);
      const m = markOf(p, r.balance, t.supply);
      if (m) (marks.get(r.wallet) ?? marks.set(r.wallet, {}).get(r.wallet))[h] = m;
    }
    const pct = (r.remaining / t.supply) * 100, peakPct = (Math.max(r.peak, r.remaining) / t.supply) * 100;
    if (pct < 0.1 && !(r.entry_usd == null && r.buys === 0 && peakPct >= 1)) { if (r.remaining > 0.001) { hiddenPct += pct; hiddenN++; } continue; }
    rows.push({ wallet: r.wallet, remaining: r.remaining, peak: Math.max(r.peak, r.remaining), buys: r.buys, entry: r.entry_usd, cost: r.cost_usd, priced: r.priced_amount,
      realized: r.realized_usd, entryAt: r.entry_at, acts: JSON.parse(r.acts), xferAt: lastTransfer(r.trades), marks: marks.get(r.wallet) ?? null });
  }
  /* ушедшие за каждый период: только те, кого сейчас нет на Заливе ни фигурой, ни среди механических хищников */
  const drawn = new Set(rows.map((r) => r.wallet));
  const ghosts = Object.fromEntries(PERIOD_HOURS.map((h) => [h, []]));
  for (const r of all) {
    if (DEAD.has(r.wallet) || drawn.has(r.wallet) || r.balance >= t.supply * 0.001) continue;
    const w = { balance: r.balance, trades: JSON.parse(r.trades), ntr: r.ntr };
    for (const h of PERIOD_HOURS) {
      const g = ghostOf(w, asOf - h * 3_600_000, t.supply);
      /* все сделки ушедшего за период: по ним график находит его фигуру в свече */
      if (g) ghosts[h].push({ wallet: r.wallet, ...g, acts: actsOf(w.trades, asOf - h * 3_600_000), realized: r.realized_usd, realizedPartial: r.realized_unknown > 0.001 });
    }
  }
  /* зашедшие и вышедшие внутри периода: их нет ни фигурой, ни среди ушедших */
  const passers = Object.fromEntries(PERIOD_HOURS.map((h) => [h, []]));
  for (const r of all) {
    if (DEAD.has(r.wallet) || serviceKind(r.wallet, t.launchHook) || drawn.has(r.wallet) || r.balance >= t.supply * 0.001) continue;
    const w = { balance: r.balance, trades: JSON.parse(r.trades), ntr: r.ntr };
    for (const h of PERIOD_HOURS) {
      const x = passerOf(w, asOf - h * 3_600_000, t.supply);
      if (x) passers[h].push({ wallet: r.wallet, ...x, realized: r.realized_usd, realizedPartial: r.realized_unknown > 0.001 });
    }
  }
  for (const list of Object.values(passers)) list.sort((a, b) => b.peak - a.peak);
  // связные кошельки по всему графу; контрагент с числом собственных связей больше HUB считается хабом (контракт запуска, раздача), а не кошельком
  const HUB = 20, outN = new Map(), inN = new Map();
  for (const k of store.loadLinks(t.address).keys()) {
    const [s, d] = k.split("|");
    if (s === d) continue;
    (outN.get(s) ?? outN.set(s, new Set()).get(s)).add(d);
    (inN.get(d) ?? inN.set(d, new Set()).get(d)).add(s);
  }
  const degree = (w) => new Set([...(outN.get(w) ?? []), ...(inN.get(w) ?? [])]).size;
  const hubCache = new Map();
  const isHub = (w) => hubCache.get(w) ?? (hubCache.set(w, degree(w) > HUB), hubCache.get(w));
  for (const r of rows) {
    const o = outN.get(r.wallet) ?? new Set(), i = inN.get(r.wallet) ?? new Set();
    const lk = { from: 0, to: 0, both: 0, hubs: 0 };
    for (const x of new Set([...o, ...i])) {
      if (isHub(x)) { lk.hubs++; continue; }
      if (o.has(x) && i.has(x)) lk.both++; else if (i.has(x)) lk.from++; else lk.to++;
    }
    r.lk = lk;
  }
  const set = new Set(rows.map((r) => r.wallet));
  const links = [];
  for (const w of set) for (const e of store.linksOf(t.address, w)) if (e.src === w && set.has(e.dst)) links.push([e.src, e.dst, e.tokens, e.n]);
  return { key, symbol: t.symbol, name: t.name, address: t.address, supply: t.supply, built: true, cursor, price: last ? last.px : null, priceAt: last ? last.at : null,
    asOf, changes, passers, chain: t.chain ?? "robinhood", updatedAt: store.cursorAt(t.address), burnedPct: (burned / t.supply) * 100, hiddenN, hiddenPct, rows, ghosts, links };
}

/** Связные кошельки: прямые контрагенты по переводам вне пула, с их текущей позицией. */
function linksFor(t, wallet, store) {
  const by = new Map();
  for (const e of store.linksOf(t.address, wallet)) {
    const other = e.src === wallet ? e.dst : e.src;
    const x = by.get(other) ?? { wallet: other, sent: 0, sentN: 0, recv: 0, recvN: 0, first: e.first_sec, last: e.last_sec };
    if (e.src === wallet) { x.sent += e.tokens; x.sentN += e.n; } else { x.recv += e.tokens; x.recvN += e.n; }
    x.first = Math.min(x.first, e.first_sec); x.last = Math.max(x.last, e.last_sec);
    by.set(other, x);
  }
  const out = [];
  for (const x of by.values()) {
    const p = store.db.prepare("select remaining, entry_usd, cost_usd, realized_usd from position where token = ? and wallet = ?").get(t.address, x.wallet);
    out.push({ ...x, first: x.first * 1000, last: x.last * 1000, remaining: p ? p.remaining : null, entry: p ? p.entry_usd : null, realized: p ? p.realized_usd : null });
  }
  return out.sort((a, b) => b.sent + b.recv - (a.sent + a.recv)).slice(0, 60);
}

/** Данные окна «Сделки кошелька»: позиция, сделки (последние 400) и часовые свечи токена. */
export function tradesView(key, addr, store) {
  const cfg = loadConfig();
  const t = cfg.tokens[key];
  const r = store.db.prepare("select * from position where token = ? and wallet = ?").get(t.address, normAddr(addr));
  if (!r) return null;
  const last = store.getMeta(t.address, "last");
  return {
    key, symbol: t.symbol, name: t.name, supply: t.supply, address: r.wallet, price: last ? last.px : null, priceAt: last ? last.at : null,
    position: { balance: r.balance, remaining: r.remaining, priced: r.priced_amount, unpriced: r.unpriced_amount, cost: r.cost_usd, entry: r.entry_usd, entryAt: r.entry_at, realized: r.realized_usd,
      lots: JSON.parse(r.lots).map(([amt, px, at, inh]) => ({ amt, px, at, inherited: !!inh })) },
    ntr: r.ntr,
    trades: JSON.parse(r.trades).map(([sec, code, tokens, px, peer]) => ({ t: sec * 1000, kind: ["", "buy", "sell", "in", "out"][code], tokens, px, peer })),
    links: linksFor(t, r.wallet, store),
    candles: store.getMeta(t.address, "ohlc") ?? [],
  };
}

const dealPositions = (token, store) => store.loadPositions(token).map((r) => ({ wallet: r.wallet, trades: JSON.parse(r.trades || "[]"), ntr: r.ntr }));
/* группы ищутся по всей истории и держатся до следующего расчёта токена */
const groupCache = new WeakMap();
function tokenGroups(t, store, positions = null) {
  const token = t.address;
  const byToken = groupCache.get(store) ?? groupCache.set(store, new Map()).get(store), at = store.cursorAt(token), cached = byToken.get(token);
  if (cached && cached.at === at) return cached.groups;
  const groups = findGroups((positions ?? dealPositions(token, store)).filter((p) => !serviceKind(p.wallet, t.launchHook)));
  byToken.set(token, { at, groups });
  return groups;
}

/** Сделки всех кошельков за интервал одной свечи (не длиннее суток) или null. */
export function candleDealsView(key, from, to, store) {
  const cfg = loadConfig();
  const t = cfg.tokens[key];
  if (!t || !(from > 0) || !(to > from) || to - from > 86_400_000) return null;
  const positions = dealPositions(t.address, store);
  const deals = candleDeals(positions, from, to, (wallet) => serviceKind(wallet, t.launchHook));
  const { summaries, of } = groupsInCandle(tokenGroups(t, store, positions), from, to);
  for (const w of deals.wallets) if (of.has(w.wallet)) w.group = of.get(w.wallet);
  return { ...deals, groups: summaries };
}

export function candlesView(key, store) {
  const cfg = loadConfig();
  const t = cfg.tokens[key];
  if (!t) return null;
  return { key, candles: store.getMeta(t.address, "ohlc") ?? [], minutes: store.getMeta(t.address, "ohlc1m") ?? [], groups: groupMarks(tokenGroups(t, store)) };
}

export function walletView(key, addr, store) {
  const cfg = loadConfig();
  const t = cfg.tokens[key];
  const r = store.db.prepare("select * from position where token = ? and wallet = ?").get(t.address, normAddr(addr));
  if (!r) return null;
  return { wallet: r.wallet, balance: r.balance, remaining: r.remaining, cost: r.cost_usd, entry: r.entry_usd, entryAt: r.entry_at, realized: r.realized_usd,
    unpriced: r.unpriced_amount, lots: JSON.parse(r.lots).map(([amt, px, at, inh]) => ({ amt, px, at, inherited: !!inh })) };
}
