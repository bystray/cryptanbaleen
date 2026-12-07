// Анализ создателя запуска в Solana. Нужен свой узел BALEEN_SOL_RPC с getTransactionsForAddress (Helius): сто полных транзакций
// за запрос и вся история адреса от старых к новым. Без него — только поиск создателя по официальному узлу, без запусков и денег.
// Создатель — плательщик первой транзакции токена (в ней выпускается mint). Запуски — транзакции создателя с initializeMint;
// деньги — изменения его баланса SOL: кто пополнил первым, кому уходило.
import { makeSolana, customRpc } from "./solana-load.mjs";
import { geckoTokens, deadLaunch } from "./dev-audit-evm.mjs";
import { nullProgress } from "./jobs.mjs";

export const SOL_DEV_LIMITS = {
  devPages: 20,       // страниц по 100 транзакций истории создателя
  funderPages: 3,     // страниц истории спонсора; заполнены все — похоже на сервис
  checkFunded: 15,    // скольких получателей спонсора проверять на собственные запуски
  minSol: 0.01,       // меньше — комиссии и пыль
};

const TX_OPTS = { maxSupportedTransactionVersion: 1, encoding: "jsonParsed" }; // как в solana-load: так узел уже отвечает
const keysOf = (tx) => tx.transaction.message.accountKeys.map((a) => a.pubkey ?? a);
const payerOf = (tx) => keysOf(tx)[0];

/** Все инструкции транзакции, внешние и вложенные. */
function instructions(tx) {
  const out = [...(tx.transaction.message.instructions ?? [])];
  for (const g of tx.meta?.innerInstructions ?? []) out.push(...(g.instructions ?? []));
  return out;
}
/** Новые mint в транзакции (initializeMint / initializeMint2 программ токенов). */
export function mintsCreated(tx) {
  return instructions(tx).filter((i) => /^spl-token/.test(i.program ?? "") && /^initializeMint/.test(i.parsed?.type ?? "")).map((i) => i.parsed.info.mint).filter(Boolean);
}
/** Изменения баланса SOL по счетам (в SOL), без счетов с нулевым изменением. */
export function solDeltas(tx) {
  const keys = keysOf(tx), m = new Map();
  for (let i = 0; i < keys.length; i++) { const d = (tx.meta.postBalances[i] - tx.meta.preBalances[i]) / 1e9; if (d) m.set(keys[i], d); }
  return m;
}

/** История адреса от старых к новым: до pages страниц по 100 полных транзакций. full — все страницы заполнены (история длиннее). */
export async function history(sol, address, pages, { progress = nullProgress(), sortOrder = "asc" } = {}) {
  const out = [];
  let token = null, n = 0;
  for (; n < pages; n++) {
    progress.checkpoint();
    const r = await sol.heavy("getTransactionsForAddress", [address, { limit: 100, transactionDetails: "full", ...TX_OPTS, sortOrder, filters: { status: "succeeded" }, ...(token ? { paginationToken: token } : {}) }]);
    out.push(...(r?.data ?? []));
    token = r?.paginationToken;
    if (!token || !r?.data?.length) return { txs: out, full: false };
  }
  return { txs: out, full: true };
}

/** Создатель токена: плательщик самой ранней транзакции по mint. */
export async function findSolanaDev(sol, mint) {
  if (sol.heavy) {
    const r = await sol.heavy("getTransactionsForAddress", [mint, { limit: 1, transactionDetails: "full", ...TX_OPTS, sortOrder: "asc" }]);
    const tx = r?.data?.[0];
    if (!tx) return { wallet: null };
    return { wallet: payerOf(tx), tx: tx.transaction.signatures[0], at: tx.blockTime * 1000, created: mintsCreated(tx).includes(mint) };
  }
  /* без своего узла: подписи по mint до самой ранней (у бурного токена это сотни страниц — ограничено) */
  let before, last = null;
  for (let i = 0; i < 60; i++) {
    const r = await sol.official("getSignaturesForAddress", [mint, { limit: 1000, ...(before ? { before } : {}) }]);
    if (!r.length) break;
    last = r[r.length - 1];
    if (r.length < 1000) break;
    before = last.signature;
    if (i === 59) return { wallet: null, reason: "history too long for the public node" };
  }
  if (!last) return { wallet: null };
  const tx = await sol.official("getTransaction", [last.signature, TX_OPTS]);
  return tx ? { wallet: payerOf(tx), tx: last.signature, at: tx.blockTime * 1000, created: mintsCreated(tx).includes(mint) } : { wallet: null };
}

/** Самый крупный контрагент по SOL в транзакции: для прихода — кто больше всех отдал, для ухода — кто больше всех получил. */
function counterparty(deltas, self, sign) {
  let best = null;
  for (const [k, d] of deltas) if (k !== self && Math.sign(d) === sign && (!best || Math.abs(d) > Math.abs(best[1]))) best = [k, d];
  return best?.[0] ?? null;
}

/** Запуски и деньги создателя по его истории. */
export async function solanaDevAudit({ mint, dev, tokens = new Map(), progress = nullProgress(), log = () => {}, sol = makeSolana() }) {
  const L = SOL_DEV_LIMITS;
  if (!sol.heavy) {
    const why = "own Solana node (BALEEN_SOL_RPC) is not set: launches and funds need full address history";
    return { launches: { available: false, reason: why }, money: { available: false, reason: why } };
  }
  progress.set("launches", { note: "creator history" });
  const h = await history(sol, dev, L.devPages, { progress });
  /* запуски: транзакции, подписанные создателем, где выпущен новый mint */
  const launched = [];
  for (const tx of h.txs) {
    const signers = tx.transaction.message.accountKeys.filter((a) => a.signer).map((a) => a.pubkey);
    if (!signers.includes(dev)) continue;
    for (const m of mintsCreated(tx)) launched.push({ token: m, at: tx.blockTime * 1000, tx: tx.transaction.signatures[0] });
  }
  if (!launched.some((l) => l.token === mint)) launched.push({ token: mint, at: null, tx: null }); // свой токен мог выпустить другой подписант той же транзакции
  const info = await geckoTokens("solana", [...new Set(launched.map((l) => l.token))]);
  const list = launched.map((l) => {
    const g = info.get(l.token);
    return { ...l, symbol: g?.symbol ?? null, self: l.token === mint, key: tokens.get(l.token) ?? null, fdvUsd: g?.fdvUsd ?? null, reserveUsd: g?.reserveUsd ?? null, volume24h: g?.volume24h ?? null, dead: deadLaunch(g) };
  });
  /* деньги: изменения SOL создателя */
  progress.set("money", { note: "creator funds" });
  let funding = null, inTotal = 0, outTotal = 0;
  const outs = new Map(), ins = new Map();
  for (const tx of h.txs) {
    const d = solDeltas(tx), mine = d.get(dev) ?? 0;
    if (Math.abs(mine) < L.minSol) continue;
    const at = tx.blockTime * 1000, sig = tx.transaction.signatures[0];
    if (mine > 0) {
      const from = counterparty(d, dev, -1);
      inTotal += mine;
      if (!funding) funding = { wallet: from, value: mine, at, tx: sig, direct: true };
      if (from) { const x = ins.get(from) ?? { from, value: 0, n: 0 }; x.value += mine; x.n++; ins.set(from, x); }
    } else {
      const to = counterparty(d, dev, 1);
      outTotal -= mine;
      if (to) { const x = outs.get(to) ?? { to, value: 0, n: 0, first: at, last: at }; x.value -= mine; x.n++; x.last = at; outs.set(to, x); }
    }
  }
  let funder = null;
  if (funding?.wallet) {
    progress.set("money", { note: "other wallets funded by the same sender" });
    const fh = await history(sol, funding.wallet, L.funderPages, { progress, sortOrder: "desc" });
    funder = { ...funding, kind: fh.full ? "service" : "wallet", sharedDevs: 0, shared: [] };
    if (!fh.full) {
      const got = new Set();
      for (const tx of fh.txs) { const d = solDeltas(tx); if ((d.get(funding.wallet) ?? 0) < -L.minSol) { const to = counterparty(d, funding.wallet, 1); if (to && to !== dev) got.add(to); } }
      funder.funded = got.size;
      for (const w of [...got].slice(0, L.checkFunded)) {
        const wh = await history(sol, w, 1, { progress });
        if (wh.txs.some((tx) => tx.transaction.message.accountKeys.some((a) => a.signer && a.pubkey === w) && mintsCreated(tx).length)) funder.shared.push(w);
      }
      funder.sharedDevs = funder.shared.length;
    }
  }
  log(JSON.stringify({ sol_dev: dev, txs: h.txs.length, launches: list.length, ...sol.stats }));
  return {
    launches: { available: true, list, truncated: h.full },
    money: { available: true, quote: "SOL", source: "helius", funder, outflows: [...outs.values()].sort((a, b) => b.value - a.value).slice(0, 15),
      inflows: [...ins.values()].sort((a, b) => b.value - a.value).slice(0, 10), inTotal, outTotal, bridgedOut: 0, txs: h.txs.length, truncated: h.full,
      limits: ["the history is read up to " + L.devPages * 100 + " transactions", "exchanges and bridges are not recognised by name"] },
  };
}

export { customRpc };
