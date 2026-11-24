// Позиция кошелька с ценой.
//  1. проход назад (resolver.mjs) находит окно транзакций, покрывающее остаток;
//  2. прямой LIFO-проигрыш окна с ценами из Swap;
//  3. приход переводом без свопа наследует вход отправителя (как боевая wallet_lifo_compute, линия db/277):
//     одна партия на min(перевод, остаток отправителя), цена = средневзвешенная по ВСЕМ оставшимся партиям
//     отправителя с ценой, время = самая старая из них. Состояние отправителя на момент перевода собирается
//     тем же способом, рекурсивно (баланс в прошлом = баланс сейчас минус переводы после момента).
import { resolve, netSince, balanceOf } from "./resolver.mjs";
import { swapFromReceipt, curveFromReceipt } from "./price.mjs";

const EPS = 0.001;
const ZERO = "0x0000000000000000000000000000000000000000";

export async function receipts(c, hashes, cache, conc = 8) {
  const todo = [...new Set(hashes)].filter((h) => !cache.has(h));
  let i = 0;
  await Promise.all(
    Array.from({ length: Math.min(conc, todo.length) }, async () => {
      while (i < todo.length) {
        const h = todo[i++];
        cache.set(h, await c.call("eth_getTransactionReceipt", [h]));
      }
    }),
  );
}

export function makeCtx(c, o) {
  return {
    c, ...o,
    maxDepth: o.maxDepth ?? 6,
    maxParents: o.maxParents ?? 80,
    stateCache: new Map(),
    balCache: new Map(),
    stats: { parents: 0, maxDepth: 0, tooBusy: 0, inconsistent: 0, skippedDepth: 0 },
  };
}

async function liveLots(ctx, txs, depth, visiting) {
  const { c, decimals, pool, series, cache } = ctx;
  await receipts(c, txs.map((t) => t.tx), cache);
  for (const t of txs) t.at = await c.blockTime(t.block);
  const lots = []; // {amt, px (USD или null), at, inherited}
  let realized = 0;
  let realizedUnknown = 0;
  const kinds = { buy: 0, sell: 0, in: 0, out: 0, inherited: 0 };
  for (const t of txs) {
    const rc = cache.get(t.tx);
    const sw = swapFromReceipt(rc, pool, decimals) ?? (ctx.curve ? curveFromReceipt(rc, ctx.curve, decimals) : null);
    const side = t.net > 0 ? "buy" : "sell";
    const px = sw && sw.side === side ? sw.quotePerToken * (await ctx.rate(t.block, t.at.getTime())) : null;
    if (px && sw.source === "curve") ctx.stats.curve = (ctx.stats.curve || 0) + 1;
    if (t.net > 0) {
      if (px) {
        kinds.buy++;
        lots.push({ amt: t.net, px, at: t.at });
        continue;
      }
      // приход без свопа: пробуем унаследовать вход отправителя
      let inherited = null;
      const senders = [...t.inFrom.entries()].filter(([a]) => a !== ZERO && a !== pool.manager && a !== ctx.wallet0).sort((a, b) => b[1].amt - a[1].amt);
      if (senders.length && depth < ctx.maxDepth) {
        const [sender, info] = senders[0];
        const st = await stateAt(ctx, sender, { block: t.block, idx: info.idx }, depth + 1, visiting);
        const priced = st ? st.filter((l) => l.px && l.amt > EPS) : [];
        const rem = priced.reduce((s, l) => s + l.amt, 0);
        if (rem > EPS) {
          const cost = priced.reduce((s, l) => s + l.amt * l.px, 0);
          inherited = { amt: Math.min(t.net, rem), px: cost / rem, at: priced[0].at, inherited: true };
        }
      } else if (senders.length) ctx.stats.skippedDepth++;
      if (inherited) {
        kinds.inherited++;
        ctx.inheritLog?.push({ tx: t.tx.slice(0, 12), net: Math.round(t.net), amt: Math.round(inherited.amt), px_e6: +(inherited.px * 1e6).toFixed(2), at: inherited.at.toISOString().slice(0, 16) });
        lots.push(inherited);
        if (t.net - inherited.amt > EPS) lots.push({ amt: t.net - inherited.amt, px: null, at: t.at });
      } else {
        kinds.in++;
        lots.push({ amt: t.net, px: null, at: t.at });
      }
    } else {
      const kind = px ? "sell" : "out";
      kinds[kind]++;
      let need = -t.net;
      while (need > EPS && lots.length) {
        const l = lots[lots.length - 1];
        const take = Math.min(need, l.amt);
        if (kind === "sell" && l.px) realized += take * (px - l.px);
        else if (kind === "sell") realizedUnknown += take;
        l.amt -= take;
        need -= take;
        if (l.amt <= EPS) lots.pop();
      }
    }
  }
  return { lots: lots.filter((l) => l.amt > EPS), realized, realizedUnknown, kinds };
}

/** Стопка партий кошелька ДО позиции pos {block, idx}. null — состояние собрать не удалось. */
async function stateAt(ctx, wallet, pos, depth, visiting) {
  const { c, chain, token, decimals, minBlock } = ctx;
  const key = `${wallet}|${pos.block}|${pos.idx}`;
  if (ctx.stateCache.has(key)) return ctx.stateCache.get(key);
  if (visiting.has(key) || ctx.stats.parents >= ctx.maxParents) return null;
  visiting.add(key);
  ctx.stats.parents++;
  ctx.stats.maxDepth = Math.max(ctx.stats.maxDepth, depth);
  let out = null;
  try {
    if (!ctx.balCache.has(wallet)) ctx.balCache.set(wallet, await balanceOf(c, token, wallet, decimals));
    const after = await netSince(c, { chain, token, decimals, wallet, pos, anchor: ctx.anchor });
    const balT = ctx.balCache.get(wallet) - after;
    if (balT < -0.01) {
      ctx.stats.inconsistent++;
    } else if (balT <= EPS) {
      out = [];
    } else {
      const r = await resolve(c, { chain, token, decimals, wallet, minBlock, anchor: ctx.anchor, startBalance: balT, before: pos });
      const { lots } = await liveLots({ ...ctx, wallet0: wallet }, r.txs, depth, visiting);
      out = lots;
    }
  } catch (e) {
    if (e.tooMany) ctx.stats.tooBusy++;
    else throw e;
  }
  visiting.delete(key);
  ctx.stateCache.set(key, out);
  return out;
}

export async function position(ctx, { wallet, full = false }) {
  const { c, chain, token, decimals, minBlock } = ctx;
  const x = await resolve(c, { chain, token, decimals, wallet, minBlock, full, anchor: ctx.anchor });
  const r = await liveLots({ ...ctx, wallet0: wallet }, x.txs, 0, new Set());
  const live = r.lots;
  const rem = live.reduce((s, l) => s + l.amt, 0);
  const priced = live.filter((l) => l.px);
  const pricedAmt = priced.reduce((s, l) => s + l.amt, 0);
  const cost = priced.reduce((s, l) => s + l.amt * l.px, 0);
  return {
    wallet,
    status: x.status,
    balance: x.balance,
    remaining: rem,
    priced_amount: pricedAmt,
    unpriced_amount: rem - pricedAmt,
    cost_usd: cost,
    entry_usd: pricedAmt > EPS ? cost / pricedAmt : null,
    entry_at: priced.length ? priced[0].at : live.length ? live[0].at : null,
    realized_usd: r.realized,
    realized_unknown_tokens: r.realizedUnknown,
    lots: live.map((l) => ({ amt: l.amt, px: l.px, at: l.at, inherited: !!l.inherited })),
    kinds: r.kinds,
    windows: x.windows,
    transfers: x.transfers,
    txs: x.txs.length,
  };
}
