// Прототип резолвера позиций (этап 0): LIFO-остаток кошелька проходом НАЗАД от текущего баланса.
// Только публичный JSON-RPC, без ключей. Сеть: Robinhood Chain. См. docs/PROJECT.md, раздел 4.

/**
 * Сети EVM. quote — нативная монета, к которой торгуются пулы; rateProduct — её свечи на Coinbase; rateFrom — начало ряда курса
 * (раньше этой даты токен не посчитать); gecko — сеть GeckoTerminal; curve: false — у площадки нет кривой запуска.
 * Узел можно заменить переменной BALEEN_RPC_<СЕТЬ>, например BALEEN_RPC_ELYSIUM.
 */
export const CHAINS = {
  robinhood: { rpc: "https://rpc.mainnet.chain.robinhood.com", maxSpan: 10_000_000, blockSec: 0.1, name: "Robinhood Chain", quote: "ETH",
    rateProduct: "ETH-USD", rateFrom: "2026-08-01", gecko: "robinhood" },
  /* L2 Kinetiq поверх HyperEVM, chain id 99901; узел отдаёт не больше 10 000 событий за запрос */
  elysium: { rpc: "https://rpc.elysium.kinetiq.xyz", maxSpan: 10_000_000, blockSec: 0.1, name: "Elysium", quote: "HYPE",
    rateProduct: "HYPE-USD", rateFrom: "2026-10-19", gecko: "elysium", curve: false },
};
export const EVM_CHAINS = Object.keys(CHAINS);

const TRANSFER = "0xddf252ad1be2c89b69c2b068fc378daa952ba7f163c4a11628f55a4df523b3ef";
const EPS = 0.001; // допуск пыли, как в wallet_lifo_compute (db/221)

const pad = (a) => "0x" + "0".repeat(24) + a.toLowerCase().slice(2);
const hex = (n) => "0x" + n.toString(16);

/** Пауза перед повтором: при 429 растёт вдвое от 2 с до минуты (или сколько просит сервер в Retry-After), иначе 1,5 с · номер попытки. */
export function retryDelay(error, attempt, retryAfterSec = null) {
  if (error?.message === "HTTP 429") {
    const asked = Number.isFinite(retryAfterSec) && retryAfterSec > 0 ? retryAfterSec * 1000 : 0;
    return Math.min(60_000, Math.max(asked, 2000 * 2 ** attempt));
  }
  return 1500 * (attempt + 1);
}

/* Общая пауза на узел: один 429 останавливает все запросы к нему (у каждого токена свой клиент, а узел ограничивает всех вместе),
   иначе соседние расчёты продолжают бить в закрытую дверь и продлевают отказ. */
const cooldown = new Map();

/**
 * Клиент JSON-RPC сети. 429 и 5xx повторяются: при 429 до шести попыток с паузой 2, 4, 8, 16, 32 с (всего до минуты),
 * остальные сбои — четыре попытки. opts.fetchFn и opts.sleep подменяются в тестах.
 */
export function makeClient(chain, { fetchFn = fetch, sleep = (ms) => new Promise((r) => setTimeout(r, ms)), now = () => Date.now() } = {}) {
  if (!CHAINS[chain]) throw new Error("unknown network " + chain);
  const url = process.env["BALEEN_RPC_" + chain.toUpperCase()] || CHAINS[chain].rpc;
  const stats = { calls: 0, limited: 0 };
  const blockTimes = new Map();
  async function call(method, params, tries = 4) {
    let limit = tries, retryAfter = null;
    for (let i = 0; i < limit; i++) {
      const wait = (cooldown.get(url) ?? 0) - now();
      if (wait > 0) await sleep(wait);
      stats.calls++;
      try {
        const r = await fetchFn(url, {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({ jsonrpc: "2.0", id: 1, method, params }),
        });
        if (r.status === 429) retryAfter = parseInt(r.headers?.get?.("retry-after"), 10);
        if (r.status === 429 || r.status >= 500) throw new Error("HTTP " + r.status);
        const j = await r.json();
        if (j.error) {
          const e = new Error(j.error.message);
          e.rpc = true;
          throw e;
        }
        return j.result;
      } catch (e) {
        if (e.rpc) throw e;
        if (e.message === "HTTP 429") limit = Math.max(limit, 6);
        if (i === limit - 1) throw e;
        const ms = retryDelay(e, i, retryAfter);
        if (e.message === "HTTP 429") { stats.limited++; cooldown.set(url, Math.max(cooldown.get(url) ?? 0, now() + ms)); }
        else await sleep(ms);
      }
    }
  }
  async function blockTime(n) {
    if (blockTimes.has(n)) return blockTimes.get(n);
    const b = await call("eth_getBlockByNumber", [hex(n), false]);
    const t = new Date(parseInt(b.timestamp, 16) * 1000);
    blockTimes.set(n, t);
    return t;
  }
  return { call, stats, blockTime };
}

async function balanceOf(c, token, wallet, decimals) {
  const r = await c.call("eth_call", [{ to: token, data: "0x70a08231" + pad(wallet).slice(2) }, "latest"]);
  return Number(BigInt(r)) / 10 ** decimals;
}

// Переводы кошелька в одном окне блоков, обе стороны. Возвращает логи как {block, tx, idx, delta}.
async function walletTransfers(c, token, wallet, from, to, decimals) {
  const w = pad(wallet);
  const [ins, outs] = await Promise.all([
    c.call("eth_getLogs", [{ address: token, fromBlock: hex(from), toBlock: hex(to), topics: [TRANSFER, null, w] }]),
    c.call("eth_getLogs", [{ address: token, fromBlock: hex(from), toBlock: hex(to), topics: [TRANSFER, w] }]),
  ]);
  if (ins.length >= 10000 || outs.length >= 10000) {
    const e = new Error("too_many_events");
    e.tooMany = true;
    throw e;
  }
  const rows = [];
  for (const [list, sign] of [[ins, 1], [outs, -1]]) {
    for (const l of list) {
      rows.push({
        block: parseInt(l.blockNumber, 16),
        tx: l.transactionHash,
        idx: parseInt(l.logIndex, 16),
        delta: (sign * Number(BigInt(l.data))) / 10 ** decimals,
        peer: "0x" + (sign > 0 ? l.topics[1] : l.topics[2]).slice(26),
      });
    }
  }
  return rows;
}

/**
 * LIFO-остаток кошелька проходом назад.
 *  need — сколько остатка ещё надо покрыть партиями; debt — продано позже, закроет более ранние покупки.
 * Возвращает партии остатка (от новых к старым), статус истории и счётчики расходов.
 */
export async function resolve(c, { chain, token, decimals = 18, wallet, minBlock = 0, anchor, full = false, startBalance, before }) {
  const { maxSpan } = CHAINS[chain];
  const headNow = anchor ?? parseInt(await c.call("eth_blockNumber", []), 16) - 20; // запас на реорганизацию
  // before = {block, idx}: состояние ДО этой позиции в журнале; баланс на тот момент приходит в startBalance
  const head = before ? before.block : headNow;
  const bal = startBalance ?? (await balanceOf(c, token, wallet, decimals));
  let need = bal;
  let debt = 0;
  const lots = [];
  const seen = []; // все значимые транзакции, пройденные назад (от новых к старым): вход для прямого проигрыша
  let windows = 0;
  let transfers = 0;
  let hi = head;
  let status = "incomplete";
  let span = 1_000_000; // первое окно узкое: чаще всего хватает свежего хвоста
  while (true) {
    const lo = Math.max(minBlock, hi - span + 1);
    windows++;
    const rows = await walletTransfers(c, token, wallet, lo, hi, decimals);
    transfers += rows.length;
    // нетто по транзакции: порядок внутри транзакции не важен для кошелька, важен порядок транзакций
    const byTx = new Map();
    for (const r of rows) {
      const k = r.tx;
      const e = byTx.get(k) ?? { block: r.block, idx: r.idx, tx: r.tx, net: 0, inFrom: new Map() };
      e.net += r.delta;
      e.idx = Math.max(e.idx, r.idx);
      if (r.delta > 0) {
        const p = e.inFrom.get(r.peer) ?? { amt: 0, idx: r.idx };
        p.amt += r.delta;
        p.idx = Math.min(p.idx, r.idx);
        e.inFrom.set(r.peer, p);
      }
      byTx.set(k, e);
    }
    const txs = [...byTx.values()].sort((a, b) => b.block - a.block || b.idx - a.idx);
    for (const t of txs) {
      if (before && (t.block > before.block || (t.block === before.block && t.idx >= before.idx))) continue;
      if (Math.abs(t.net) <= EPS) continue;
      seen.push(t);
      if (t.net < 0) {
        debt += -t.net;
      } else {
        const paid = Math.min(t.net, debt);
        debt -= paid;
        const left = t.net - paid;
        if (left > EPS && need > EPS) {
          const take = Math.min(left, need);
          lots.push({ block: t.block, tx: t.tx, amount: take });
          need -= take;
        }
      }
      if (!full && need <= EPS && debt <= EPS) break;
    }
    if (!full && need <= EPS && debt <= EPS) {
      status = "complete";
      break;
    }
    if (lo <= minBlock) {
      status = need > EPS ? "inconsistent" : "complete";
      break;
    }
    hi = lo - 1;
    span = Math.min(maxSpan, span * 4);
  }
  return { wallet, balance: bal, lots, txs: seen.reverse(), status, windows, transfers, shortfall: Math.max(0, need), anchor: headNow };
}

/**
 * Сумма нетто кошелька по транзакциям, начиная с позиции pos включительно, до головы.
 * Нужна, чтобы получить баланс в прошлом без архивного узла: баланс сейчас минус всё, что было с pos.
 */
export async function netSince(c, { chain, token, decimals = 18, wallet, pos, anchor }) {
  const { maxSpan } = CHAINS[chain];
  const head = anchor ?? parseInt(await c.call("eth_blockNumber", []), 16) - 20;
  const byTx = new Map();
  for (let lo = pos.block; lo <= head; lo += maxSpan) {
    const hi = Math.min(head, lo + maxSpan - 1);
    for (const r of await walletTransfers(c, token, wallet, lo, hi, decimals)) {
      const e = byTx.get(r.tx) ?? { block: r.block, idx: r.idx, net: 0 };
      e.net += r.delta;
      e.idx = Math.max(e.idx, r.idx);
      byTx.set(r.tx, e);
    }
  }
  let sum = 0;
  for (const e of byTx.values()) if (e.block > pos.block || (e.block === pos.block && e.idx >= pos.idx)) sum += e.net;
  return sum;
}

export { balanceOf };
