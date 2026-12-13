// Когда кошелёк впервые получил токен — по блокчейну (Alchemy), а не по тому, когда это заметил сайт.
const HOSTS = { robinhood: "robinhood-mainnet", elysium: "elysium-mainnet", solana: "solana-mainnet" };
const PAGES = 100; // страниц по 1000 переводов на сеть
const SOL_PAGES = 5; // страниц по 1000 подписей на токен-счёт
const TRIES = 4;

const wait = (ms) => new Promise((r) => setTimeout(r, ms));

export async function rpc(chain, method, params, { key, fetcher = fetch, sleep = wait }) {
  for (let i = 1; ; i++) {
    const res = await fetcher(`https://${HOSTS[chain]}.g.alchemy.com/v2/${key}`, { method: "POST", headers: { "content-type": "application/json" },
      body: JSON.stringify({ jsonrpc: "2.0", id: 1, method, params }), signal: AbortSignal.timeout(30_000) }).catch(() => null);
    const body = res ? await res.json().catch(() => null) : null;
    if (res?.ok && body && "result" in body) return body.result;
    const again = !res || res.status === 429 || res.status >= 500 || (res.ok && !body);
    if (!again || i >= TRIES) throw new Error("Alchemy " + method + " failed" + (res ? " (" + res.status + ")" : ""));
    await sleep(i * 1500);
  }
}

/** EVM: все входящие ERC-20 от старых к новым → Map адрес токена → { at, hash, from } первого получения. */
export async function receipts(wallet, chain, opts) {
  const out = new Map();
  let pageKey;
  for (let page = 0; page < PAGES; page++) {
    const r = await rpc(chain, "alchemy_getAssetTransfers", [{ fromBlock: "0x0", toAddress: wallet, category: ["erc20"], withMetadata: true, order: "asc", maxCount: "0x3e8", ...(pageKey ? { pageKey } : {}) }], opts);
    for (const t of r.transfers) {
      const token = t.rawContract?.address?.toLowerCase(), at = Date.parse(t.metadata?.blockTimestamp);
      if (token && at && !out.has(token)) out.set(token, { at, hash: t.hash, from: t.from?.toLowerCase() });
    }
    pageKey = r.pageKey;
    if (!pageKey) break;
  }
  return out;
}

/** Мс первого получения каждого токена. */
export const firstReceipts = async (wallet, chain, opts) => new Map([...await receipts(wallet, chain, opts)].map(([token, r]) => [token, r.at]));

/** Solana: самая старая операция на токен-счетах кошелька с этим минтом → { at, signature }; null — узнать не вышло. */
export async function solanaOldest(wallet, mint, opts) {
  const accounts = (await rpc("solana", "getTokenAccountsByOwner", [wallet, { mint }, { encoding: "jsonParsed" }], opts)).value;
  let oldest = null;
  for (const { pubkey } of accounts) {
    let before, last = null, signature = null;
    for (let page = 0; ; page++) {
      if (page >= SOL_PAGES) return null; // история длиннее предела: самой ранней даты не видно
      const sigs = await rpc("solana", "getSignaturesForAddress", [pubkey, { limit: 1000, ...(before ? { before } : {}) }], opts);
      if (sigs.length) { last = sigs.at(-1).blockTime ?? last; signature = before = sigs.at(-1).signature; }
      if (sigs.length < 1000) break;
    }
    if (last && (!oldest || last * 1000 < oldest.at)) oldest = { at: last * 1000, signature };
  }
  return oldest;
}

export const solanaFirst = async (wallet, mint, opts) => (await solanaOldest(wallet, mint, opts))?.at ?? null;

/** Из прежнего снимка переносится то, что не меняется: дата первого получения и отметка аирдропа (drop). */
export function keepDates(prev, tokens) {
  const old = new Map((prev?.tokens ?? []).map((t) => [t.chain + "|" + t.token, { ...(t.first ? { first: t.first } : {}), ...(t.drop === undefined ? {} : { drop: t.drop }) }]));
  return tokens.map((t) => ({ ...t, ...old.get(t.chain + "|" + t.token) }));
}

/**
 * Снимок EVM-кошелька с датами: история сети читается, только если у какого-то токена даты ещё нет.
 * Отказ истории снимок не портит: токены остаются без даты до следующего раза.
 */
export async function withFirstDates(wallet, tokens, prev, opts) {
  let out = keepDates(prev, tokens);
  if (!wallet.startsWith("0x")) return out;
  for (const chain of new Set(out.filter((t) => !t.first && t.token !== "native").map((t) => t.chain))) {
    let dates;
    try { dates = await firstReceipts(wallet, chain, opts); } catch { continue; }
    out = out.map((t) => (!t.first && t.chain === chain && dates.has(t.token) ? { ...t, first: dates.get(t.token) } : t));
  }
  return out;
}
