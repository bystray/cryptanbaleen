// Стейблкоины на кошельках для кнопки Cash в ряду позиций. Только остаток: цены входа и результата у денег нет.
// Читаются прямо из сети публичными узлами, только по адресам из STABLES. Пока только администратору.
import { CHAINS } from "./resolver.mjs";
import { STABLES } from "../server/public/tokens-core.js";

export const SOLANA_RPC = "https://api.mainnet-beta.solana.com"; // publicnode поиск счетов по владельцу без ключа не отдаёт
const SYMBOLS = { EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v: "USDC", Es9vMFrzaCERmJfrF4H2FYD4KCoNkY11McCe8BenwNYB: "USDT", "0x5fc5360d0400a0fd4f2af552add042d716f1d168": "USDG" };
const DECIMALS = { "0x5fc5360d0400a0fd4f2af552add042d716f1d168": 6 };
const NETWORK = { robinhood: "Robinhood", solana: "Solana" };
const MAX_WALLETS = 20, TTL_MS = 60_000, CACHE_MAX = 200, TRIES = 3;

const COINS = [...STABLES].map((id) => { const [chain, token] = id.split("|"); return { chain, token, symbol: SYMBOLS[token] }; });
const sum = (list, field) => list.reduce((n, x) => n + x[field], 0);
const isSolana = (w) => /^[1-9A-HJ-NP-Za-km-z]{32,44}$/.test(w);
const isEvm = (w) => /^0x[0-9a-fA-F]{40}$/.test(w);

async function rpc(url, method, params, { fetcher, sleep }) {
  for (let i = 1; ; i++) {
    const res = await fetcher(url, { method: "POST", headers: { "content-type": "application/json" }, signal: AbortSignal.timeout(10_000),
      body: JSON.stringify({ jsonrpc: "2.0", id: 1, method, params }) }).catch(() => null);
    if (res?.ok) {
      const j = await res.json();
      if (j.error || j.result === undefined) throw new Error(j.error?.message ?? "empty answer");
      return j.result;
    }
    if (i >= TRIES || (res && res.status !== 429 && res.status < 500)) throw new Error("the node did not answer");
    await sleep(i * 1000);
  }
}

async function balanceOf(wallet, coin, io) {
  if (coin.chain === "solana") {
    const r = await rpc(SOLANA_RPC, "getTokenAccountsByOwner", [wallet, { mint: coin.token }, { encoding: "jsonParsed" }], io);
    return r.value.reduce((sum, a) => sum + Number(a.account.data.parsed.info.tokenAmount.uiAmountString), 0);
  }
  const data = "0x70a08231" + wallet.slice(2).toLowerCase().padStart(64, "0");
  const hex = await rpc(CHAINS[coin.chain].rpc, "eth_call", [{ to: coin.token, data }, "latest"], io);
  return Number(BigInt(hex)) / 10 ** DECIMALS[coin.token];
}

/**
 * → { read(wallets) → { wallets: [{ wallet, total, items: [{ chain, symbol, amount }] }], total, failed: [название сети] } } —
 * кошельки от большего остатка к меньшему, пустых нет. Стейблкоин считается за доллар.
 * Ответ узла по кошельку держится минуту. Сеть без ответа попадает в failed: сумма тогда неполная.
 */
export function makeCashReader({ fetcher = fetch, sleep = (ms) => new Promise((r) => setTimeout(r, ms)), now = Date.now } = {}) {
  const cache = new Map();
  async function one(wallet, coin) {
    const key = wallet + "|" + coin.token, hit = cache.get(key);
    if (hit && now() - hit.at < TTL_MS) return hit.amount;
    const amount = await balanceOf(wallet, coin, { fetcher, sleep });
    if (cache.size >= CACHE_MAX) cache.clear();
    cache.set(key, { at: now(), amount });
    return amount;
  }
  return {
    async read(wallets) {
      const list = [...new Set(wallets.filter((w) => isEvm(w) || isSolana(w)))].slice(0, MAX_WALLETS);
      const out = [], failed = new Set();
      for (const wallet of list) {
        const items = [];
        for (const coin of COINS) {
          if ((coin.chain === "solana") === isEvm(wallet)) continue;
          try {
            const amount = await one(wallet, coin);
            if (amount >= 0.01) items.push({ chain: NETWORK[coin.chain], symbol: coin.symbol, amount });
          } catch { failed.add(NETWORK[coin.chain]); }
        }
        items.sort((a, b) => b.amount - a.amount);
        if (items.length) out.push({ wallet, total: sum(items, "amount"), items });
      }
      out.sort((a, b) => b.total - a.total);
      return { wallets: out, total: sum(out, "total"), failed: [...failed] };
    },
  };
}

/** GET /api/admin/cash?addrs=адрес,адрес — только администратору. */
export async function handleCash(req, res, u, { session, isAdmin, reader }, json) {
  if (u.pathname !== "/api/admin/cash") return false;
  if (req.method !== "GET") return json(res, 405, { error: "GET required" }), true;
  if (!session(req)) return json(res, 401, { error: "sign in with the admin wallet" }), true;
  if (!isAdmin(req)) return json(res, 403, { error: "admin only" }), true;
  json(res, 200, await reader.read((u.searchParams.get("addrs") || "").split(",").filter(Boolean)));
  return true;
}
