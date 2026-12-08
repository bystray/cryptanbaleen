// Анализ создателя запуска (вкладка Dev): судьба его доли, кому он передавал токены, его кластер и признаки, на которые стоит смотреть.
// Эта часть считается по уже сохранённым данным токена (позиции, операции, связи), без сети. Сетевые части — dev-audit-evm.mjs и
// dev-audit-solana.mjs. Всё здесь — наблюдения о переводах и сделках, а не вывод о владельце.
import { flowsOf } from "./bubbles.mjs";
import { positionResult } from "./return-pct.mjs";
import { relayedSales } from "./relay.mjs";
import { DUST } from "./changes.mjs";

/** Версия формата результата: страница показывает только понятные ей версии. */
export const DEV_AUDIT_VERSION = 1;

export const DEV_RULE = {
  soldMost: 0.5,        // dev продал (сам и через посредников) больше этой доли полученного
  spread: 3,            // раздал токены стольким кошелькам и больше
  spreadSold: 0.5,      // из розданного продано больше этой доли
  serial: 3,            // запусков у того же создателя (с этим токеном)
  deadPct: 0.6,         // доля прочих запусков без торгов или без остатка цены
  bridgedOut: 0.6,      // ушло через мосты от всего пришедшего
  maxRecipients: 40,    // получателей в ответе
  unlockSale: 3600,     // продажа не позже стольких секунд после возврата из блокировки — «продал после разблокировки»
  thinLiquidity: 0.01,  // ликвидность меньше этой доли оценки — оценка не настоящая
};

const parse = (s) => { try { return typeof s === "string" ? JSON.parse(s || "[]") : s ?? []; } catch { return []; } };
const num = (x) => (Number.isFinite(Number(x)) ? Number(x) : 0);

/** Куда ушла доля: из операций dev и связей токена (связи полнее, операции бывают усечены). */
export function shareOf({ dev, rows, links, supply, px, burnAddrs = new Set(), relayWindowRows = new Map() }) {
  const row = rows.find((r) => r.wallet === dev) ?? null;
  const trades = row ? parse(row.trades) : [];
  const f = flowsOf(trades);
  const res = row ? positionResult(row, px) : { invested: 0, realized: 0, open: 0, approx: false };
  /* переводы dev по связям: кому и сколько, в том числе на адрес сжигания */
  const out = [], inc = [];
  let burned = 0, sentLinks = 0, recvLinks = 0;
  for (const [k, [tokens, n, first, last]] of links) {
    const [s, d] = k.split("|");
    if (s === d) continue;
    if (s === dev) { if (burnAddrs.has(d)) burned += tokens; else out.push({ wallet: d, tokens, n, first, last }); sentLinks += tokens; }
    else if (d === dev) { inc.push({ wallet: s, tokens, n, first, last }); recvLinks += tokens; }
  }
  /* продажи через посредника: уход переводом, после которого получатель сам продал в пул */
  const moves = out.map((o) => [o.wallet, o.tokens, o.first ?? 0]);
  const tradesOf = (w) => (relayWindowRows.has(w) ? parse(relayWindowRows.get(w).trades) : null);
  const relay = relayedSales(moves, tradesOf);
  const sent = Math.max(f.sent, sentLinks), recv = Math.max(f.recv, recvLinks);
  const remaining = row ? num(row.remaining) : 0, balance = row ? num(row.balance) : 0;
  const got = f.bought + recv;
  const pct = (x) => (supply > 0 ? (x / supply) * 100 : 0);
  return {
    inData: !!row,
    balancePct: pct(balance), remainingPct: pct(remaining), peakPct: row ? pct(Math.max(num(row.peak), remaining)) : 0,
    boughtPct: pct(f.bought), soldPct: pct(f.sold), recvPct: pct(recv), sentPct: pct(sent - burned), burnedPct: pct(burned),
    relaySoldPct: pct(relay.tokens), relayUsd: relay.usd, relayVia: relay.via.slice(0, 10).map((v) => ({ wallet: v.wallet, soldPct: pct(v.sold), usd: v.usd, lagSec: v.lagSec })),
    soldShare: got > 0 ? Math.min(1, (f.sold + relay.tokens) / got) : 0,
    invested: res.invested, realized: res.realized, open: res.open, pnl: res.realized + res.open, approx: res.approx || (row ? num(row.ntr) > trades.length : false),
    firstBuy: f.firstBuy, lastSell: f.lastSell,
    senders: inc.sort((a, b) => b.tokens - a.tokens).slice(0, 10).map((x) => ({ wallet: x.wallet, pct: pct(x.tokens), n: x.n, first: x.first })),
    out,
  };
}

/**
 * Блокировки: переводы dev контрактам (блокировка, вестинг, поток) и возвраты от них. Продажа dev вскоре после возврата —
 * «продал после разблокировки». contracts — адреса с кодом среди получателей dev (проверяет вызывающий).
 */
export function locksOf({ dev, links, rows, contracts, supply, rule = DEV_RULE }) {
  const pct = (x) => (supply > 0 ? (x / supply) * 100 : 0);
  const row = rows.find((r) => r.wallet === dev);
  const sells = row ? parse(row.trades).filter((t) => t[1] === 2) : [];
  const list = [];
  for (const ct of contracts) {
    const lk = links.get(dev + "|" + ct), back = links.get(ct + "|" + dev);
    if (!lk) continue;
    const item = { contract: ct, lockedPct: pct(lk[0]), lockedAt: lk[2] ?? null, returnedPct: back ? pct(back[0]) : 0, returnedAt: back ? back[2] ?? null : null, soldAfterPct: 0, lagSec: null };
    if (back) {
      const from = back[2] ?? 0, to = (back[3] ?? from) + rule.unlockSale;
      const after = sells.filter((t) => t[0] >= from && t[0] <= to);
      item.soldAfterPct = pct(after.reduce((s, t) => s + num(t[2]), 0));
      if (after.length) item.lagSec = after[0][0] - from;
    }
    list.push(item);
  }
  list.sort((a, b) => b.lockedPct - a.lockedPct);
  return { list, lockedPct: list.reduce((s, x) => s + x.lockedPct, 0), returnedPct: list.reduce((s, x) => s + x.returnedPct, 0), soldAfterUnlockPct: list.reduce((s, x) => s + x.soldAfterPct, 0) };
}

/** Получатели токенов dev: что с ними стало (держат, продали, передали дальше) и их результат. */
export function recipientsOf({ out, rows, links, supply, px, skip = () => false, rule = DEV_RULE }) {
  const byWallet = new Map(rows.map((r) => [r.wallet, r]));
  const onward = new Map(); // кошелёк → сколько разных адресов он сам снабжал токенами
  for (const k of links.keys()) {
    const [s, d] = k.split("|");
    if (s !== d) (onward.get(s) ?? onward.set(s, new Set()).get(s)).add(d);
  }
  const pct = (x) => (supply > 0 ? (x / supply) * 100 : 0);
  const list = out.filter((o) => !skip(o.wallet)).map((o) => {
    const r = byWallet.get(o.wallet), f = r ? flowsOf(parse(r.trades)) : { bought: 0, sold: 0, recv: 0, sent: 0 };
    const res = r ? positionResult(r, px) : { invested: 0, realized: 0, open: 0, approx: true };
    const remaining = r ? num(r.remaining) : 0;
    const fate = remaining > DUST && remaining >= o.tokens * 0.5 ? "holds" : f.sold >= o.tokens * 0.5 ? "sold" : f.sent >= o.tokens * 0.5 ? "passed" : remaining > DUST ? "holds" : "sold";
    return { wallet: o.wallet, gotPct: pct(o.tokens), n: o.n, first: o.first, holdsPct: pct(remaining), soldPct: pct(f.sold), passedPct: pct(f.sent), boughtPct: pct(f.bought),
      onward: onward.get(o.wallet)?.size ?? 0, fate, pnl: res.realized + res.open, approx: res.approx };
  }).sort((a, b) => b.gotPct - a.gotPct);
  const total = list.reduce((s, x) => s + x.gotPct, 0), sold = list.filter((x) => x.fate === "sold").reduce((s, x) => s + x.gotPct, 0);
  return { count: list.length, gotPct: total, soldShare: total > 0 ? sold / total : 0, holdsPct: list.reduce((s, x) => s + x.holdsPct, 0),
    pnl: list.reduce((s, x) => s + x.pnl, 0), list: list.slice(0, rule.maxRecipients) };
}

/**
 * Признаки: каждый со своим основанием. Вывод «стоит насторожиться» — только когда сходятся признаки из двух и более разных групп
 * (доля, раздача, запуски, деньги): одиночный признак бывает и у честного запуска.
 */
export function flagsOf({ share, recipients, launches, money, fees = null, rule = DEV_RULE }) {
  const flags = [];
  const add = (group, level, text) => flags.push({ group, level, text });
  if (share?.inData && share.soldShare > rule.soldMost) add("share", "warn", `sold ${Math.round(share.soldShare * 100)}% of the tokens it got` + (share.relaySoldPct > 0 ? " (part through wallets that sold right after receiving)" : ""));
  if (share?.burnedPct > 0) add("share", "info", `burned ${share.burnedPct.toFixed(2)}% of supply`);
  if (share?.locks?.soldAfterUnlockPct > 0) add("share", "warn", `sold ${share.locks.soldAfterUnlockPct.toFixed(2)}% of supply within an hour of taking it back from a lock`);
  else if (share?.locks?.lockedPct > 0) add("share", "info", `locked ${share.locks.lockedPct.toFixed(2)}% of supply in a contract` + (share.locks.returnedPct > 0 ? `, ${share.locks.returnedPct.toFixed(2)}% taken back` : ""));
  if (recipients && recipients.count >= rule.spread && recipients.soldShare > rule.spreadSold) add("spread", "warn", `passed tokens to ${recipients.count} wallets, ${Math.round(recipients.soldShare * 100)}% of that was sold`);
  else if (recipients && recipients.count >= rule.spread) add("spread", "info", `passed tokens to ${recipients.count} wallets`);
  const other = launches?.list?.filter((l) => !l.self) ?? [];
  if (launches?.list && launches.list.length >= rule.serial) {
    const dead = other.filter((l) => l.dead).length, wallets = new Set(launches.list.map((l) => l.wallet).filter(Boolean)).size;
    add("launches", "warn", `serial creator: ${launches.list.length} launches` + (wallets > 1 ? ` from ${wallets} linked wallets` : "") + (other.length ? `, ${dead} of the other ${other.length} have no trading left` : ""));
  }
  const self = launches?.list?.find((l) => l.self);
  if (self?.thinLiquidity) add("market", "info", "liquidity is below 1% of the valuation: the valuation is not backed by the pool");
  if (fees?.total > 0) {
    const q = fees.quote ?? "";
    const kept = !share?.inData || share.soldShare <= rule.soldMost;
    add("fees", "info", `collected ${fees.total.toFixed(fees.total >= 10 ? 1 : 3)} ${q} in creator fees` + (kept ? ": earns on fees rather than on selling its share" : ""));
  }
  if (money?.funder?.sharedDevs > 0) add("money", "warn", `the first funder also funded ${money.funder.sharedDevs} other creator wallet(s)`);
  if (money?.inTotal > 0 && money.bridgedOut / money.inTotal > rule.bridgedOut) add("money", "warn", `${Math.round((money.bridgedOut / money.inTotal) * 100)}% of incoming funds left through bridges`);
  const groups = new Set(flags.filter((f) => f.level === "warn").map((f) => f.group));
  return { flags, caution: groups.size >= 2, groups: [...groups] };
}
