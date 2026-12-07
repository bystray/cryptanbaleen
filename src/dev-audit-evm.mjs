// Анализ создателя запуска в сетях EVM по публичному RPC: другие запуски того же создателя и движение его денег.
// Запуски: фабрика площадки пишет событие запуска, где в индексах стоят токен и создатель; оно находится в транзакции запуска этого токена,
// а все запуски того же создателя — одним запросом событий с его адресом.
// Деньги: только там, где узел хранит старое состояние (Elysium). Исходящие транзакции находятся делением диапазона блоков по nonce,
// первое пополнение — делением по балансу. Внутренние переводы контрактов без трассировки не видны: это отмечается в результате.
import { CHAINS } from "./resolver.mjs";
import { logs, abiString } from "./discover.mjs";
import { nullProgress } from "./jobs.mjs";

const TRANSFER = "0xddf252ad1be2c89b69c2b068fc378daa952ba7f163c4a11628f55a4df523b3ef", ZERO_TOPIC = "0x" + "0".repeat(64);
const ZERO = "0x" + "0".repeat(40);
const pad = (a) => "0x" + "0".repeat(24) + a.toLowerCase().slice(2);
const hex = (n) => "0x" + n.toString(16);
const lo = (a) => String(a || "").toLowerCase();
const wei = (h) => Number(BigInt(h || "0x0")) / 1e18;

export const EVM_DEV_LIMITS = {
  devTxs: 150,          // исходящих транзакций dev читаем не больше
  funderTxs: 120,       // исходящих транзакций первого спонсора
  serviceNonce: 3000,   // у отправителя больше исходящих — биржа, мост или раздатчик: общей связью не считается
  parallel: 6,          // одновременных запросов к узлу
};

/** Ограничитель одновременных запросов. */
function pool(n) {
  let active = 0;
  const queue = [];
  const next = () => { if (active >= n || !queue.length) return; active++; const [fn, ok, bad] = queue.shift(); fn().then(ok, bad).finally(() => { active--; next(); }); };
  return (fn) => new Promise((ok, bad) => { queue.push([fn, ok, bad]); next(); });
}

/**
 * Событие запуска площадки: в транзакции запуска токена событие (не Transfer), где в индексах стоят и токен, и создатель.
 * Robinhood: фабрика 0x7ed598… [sig, token, curve, creator]; Elysium: лаунчер 0x38d3ef3a… [sig, token, creator, …].
 * Возвращает { address, topic0, tokenAt, devAt } (номер в topics) или null.
 */
export async function launchEvent(c, { token, launchTx, dev }) {
  if (!launchTx) return null;
  const rc = await c.call("eth_getTransactionReceipt", [launchTx], 6);
  for (const l of rc?.logs ?? []) {
    if (l.topics[0] === TRANSFER || lo(l.address) === lo(token)) continue;
    const tokenAt = l.topics.indexOf(pad(token)), devAt = l.topics.indexOf(pad(dev));
    if (tokenAt > 0 && devAt > 0) return { address: lo(l.address), topic0: l.topics[0], tokenAt, devAt };
  }
  return null;
}

/** Все события запуска с этим создателем: { токен → [блок, транзакция] }. */
async function launchesBy(c, ev, who, head) {
  const topics = [ev.topic0];
  for (let i = 1; i <= ev.devAt; i++) topics.push(i === ev.devAt ? pad(who) : null);
  const out = new Map();
  for (const l of await logs(c, { address: ev.address, topics }, 0, head)) {
    const tok = "0x" + l.topics[ev.tokenAt].slice(26).toLowerCase();
    if (!out.has(tok)) out.set(tok, [parseInt(l.blockNumber, 16), l.transactionHash]);
  }
  return out;
}

/** Сведения GeckoTerminal о токенах пачками по 30: цена, оценка, ликвидность, объём за сутки. Нет ответа — пустая карта. */
export async function geckoTokens(network, addrs, fetchFn = fetch) {
  const out = new Map();
  for (let i = 0; i < addrs.length; i += 30) {
    const part = addrs.slice(i, i + 30);
    try {
      const r = await fetchFn(`https://api.geckoterminal.com/api/v2/networks/${network}/tokens/multi/${part.join(",")}`, { headers: { accept: "application/json" } });
      if (!r.ok) continue;
      for (const d of (await r.json()).data ?? []) {
        const a = d.attributes ?? {};
        out.set(network === "solana" ? a.address : lo(a.address), { symbol: a.symbol, name: a.name, priceUsd: +a.price_usd || null, fdvUsd: +a.fdv_usd || null,
          reserveUsd: +a.total_reserve_in_usd || 0, volume24h: +(a.volume_usd?.h24 ?? 0) || 0 });
      }
    } catch { /* сведения о цене — дополнение, без них список остаётся */ }
    if (i + 30 < addrs.length) await new Promise((r) => setTimeout(r, 2200)); // GeckoTerminal: около 30 запросов в минуту
  }
  return out;
}

/** Запуск без торгов: на GeckoTerminal нет пула или ликвидности меньше $100. */
export const deadLaunch = (g) => !g || !(g.reserveUsd >= 100);

/**
 * Запуски создателя на той же площадке. tokens — известные сайту токены (адрес → ключ).
 * isCreator(адрес) — запускал ли адрес токены на этой площадке: нужно проверке «тот же спонсор у других создателей».
 */
export async function evmLaunches(c, { chain, token, dev, launchTx, head, tokens = new Map(), progress = nullProgress() }) {
  const ev = await launchEvent(c, { token, launchTx, dev });
  if (!ev) return { available: false, reason: "the launch transaction has no platform event with the token and its creator", isCreator: async () => false };
  progress.set("launches", { note: "launch events of the creator" });
  const mine = await launchesBy(c, ev, dev, head);
  if (!mine.has(lo(token))) mine.set(lo(token), [null, launchTx]);
  const addrs = [...mine.keys()];
  const info = await geckoTokens(CHAINS[chain].gecko, addrs);
  const list = [];
  for (const [tok, [b, tx]] of [...mine].sort((x, y) => (x[1][0] ?? 0) - (y[1][0] ?? 0))) {
    progress.checkpoint();
    const g = info.get(tok);
    let symbol = g?.symbol ?? null;
    if (!symbol) { try { symbol = abiString(await c.call("eth_call", [{ to: tok, data: "0x95d89b41" }, "latest"], 3)).slice(0, 24) || null; } catch { /* без символа */ } }
    const at = b != null ? (await c.blockTime(b)).getTime() : null;
    list.push({ token: tok, symbol, block: b, at, tx, self: tok === lo(token), key: tokens.get(tok) ?? null,
      fdvUsd: g?.fdvUsd ?? null, reserveUsd: g?.reserveUsd ?? null, volume24h: g?.volume24h ?? null, dead: deadLaunch(g) });
  }
  const cache = new Map();
  const isCreator = async (w) => { if (!cache.has(w)) cache.set(w, (await launchesBy(c, ev, w, head)).size > 0); return cache.get(w); };
  return { available: true, platform: ev.address, list, isCreator };
}

/** Узел хранит старое состояние? Без него исходящие и первое пополнение не найти. */
export async function hasArchive(c) {
  try { await c.call("eth_getBalance", [ZERO, "0x1"], 1); return true; } catch { return false; }
}

/** Блоки исходящих транзакций адреса: деление диапазона по nonce. Возвращает { total, blocks } (не больше cap транзакций). */
export async function outgoingBlocks(c, addr, head, cap, { progress = nullProgress() } = {}) {
  const run = pool(EVM_DEV_LIMITS.parallel);
  const nonce = (b) => run(async () => { progress.checkpoint(); return parseInt(await c.call("eth_getTransactionCount", [addr, hex(b)], 6), 16); });
  const total = await nonce(head);
  const blocks = [];
  async function split(a, b, na, nb) {
    if (na === nb || na >= cap) return;
    if (b - a === 1) { blocks.push(b); return; }
    const m = (a + b) >> 1, nm = await nonce(m);
    await Promise.all([split(a, m, na, nm), split(m, b, nm, nb)]);
  }
  await split(0, head, 0, total);
  return { total, blocks: blocks.sort((x, y) => x - y) };
}

/** Исходящие транзакции адреса с суммой в нативной монете. */
export async function outgoingTxs(c, addr, head, cap, opts = {}) {
  const { total, blocks } = await outgoingBlocks(c, addr, head, cap, opts);
  const run = pool(EVM_DEV_LIMITS.parallel), a = lo(addr);
  const txs = (await Promise.all(blocks.map((b) => run(async () => {
    const blk = await c.call("eth_getBlockByNumber", [hex(b), true], 6);
    return (blk?.transactions ?? []).filter((t) => lo(t.from) === a).map((t) => ({ block: b, at: parseInt(blk.timestamp, 16) * 1000, hash: t.hash, to: lo(t.to), value: wei(t.value), input: (t.input || "0x").slice(0, 10) }));
  })))).flat();
  return { total, truncated: total > cap, txs };
}

/** Первое пополнение: самый ранний блок с ненулевым балансом и прямой перевод в нём (иначе — внутренний перевод контракта). */
export async function firstFunding(c, addr, head) {
  const bal = async (b) => BigInt(await c.call("eth_getBalance", [addr, hex(b)], 6));
  if ((await bal(head)) === 0n && parseInt(await c.call("eth_getTransactionCount", [addr, hex(head)], 6), 16) === 0) return null;
  let a = 0, b = head;
  while (b - a > 1) { const m = (a + b) >> 1; if ((await bal(m)) > 0n) b = m; else a = m; }
  const blk = await c.call("eth_getBlockByNumber", [hex(b), true], 6);
  const t = (blk?.transactions ?? []).find((x) => lo(x.to) === lo(addr) && BigInt(x.value || "0x0") > 0n);
  const at = parseInt(blk.timestamp, 16) * 1000;
  if (t) return { wallet: lo(t.from), value: wei(t.value), at, tx: t.hash, block: b, direct: true, type: parseInt(t.type || "0x0", 16) };
  /* пришло изнутри контракта: видна только транзакция блока, которая к нему обращалась; отправитель неизвестен */
  return { wallet: null, value: null, at, tx: null, block: b, direct: false };
}

/* системные транзакции Arbitrum Orbit (0x64–0x6a): деньги пришли мостом с родительской сети, отправитель — адрес со сдвигом L1→L2 */
const BRIDGE_TX_TYPES = new Set([0x64, 0x65, 0x66, 0x68, 0x69, 0x6a]);
const L2_ALIAS = BigInt("0x1111000000000000000000000000000000001111");
export const l1Address = (a) => "0x" + ((BigInt(a) - L2_ALIAS + (1n << 160n)) % (1n << 160n)).toString(16).padStart(40, "0");

const isContract = async (c, a) => { try { const code = await c.call("eth_getCode", [a, "latest"], 4); return !!code && code !== "0x"; } catch { return null; } };

/** Деньги создателя: первое пополнение, его спонсор (сервис или кошелёк, кого ещё он снабжал), куда уходили деньги. */
export async function evmMoney(c, { chain, dev, head, isCreator = async () => false, progress = nullProgress() }) {
  if (!(await hasArchive(c))) return { available: false, reason: `the ${CHAINS[chain].name} public node keeps no historical state; a data source for funds is not connected` };
  const L = EVM_DEV_LIMITS, quote = CHAINS[chain].quote;
  progress.set("money", { note: "first funding" });
  const funding = await firstFunding(c, dev, head);
  progress.set("money", { note: "outgoing transactions of the creator" });
  const out = await outgoingTxs(c, dev, head, L.devTxs, { progress });
  const byTo = new Map();
  for (const t of out.txs) {
    if (!(t.value > 0) || !t.to) continue;
    const x = byTo.get(t.to) ?? { to: t.to, value: 0, n: 0, first: t.at, last: t.at };
    x.value += t.value; x.n++; x.first = Math.min(x.first, t.at); x.last = Math.max(x.last, t.at);
    byTo.set(t.to, x);
  }
  const outflows = [...byTo.values()].sort((a, b) => b.value - a.value).slice(0, 15);
  for (const o of outflows) o.contract = await isContract(c, o.to);
  let funder = null;
  if (funding) {
    funder = { ...funding, kind: funding.direct ? "wallet" : "contract", sharedDevs: 0, shared: [] };
    if (BRIDGE_TX_TYPES.has(funding.type)) { funder.kind = "bridge"; funder.l1 = l1Address(funding.wallet); }
    else if (funding.wallet) {
      if (await isContract(c, funding.wallet)) funder.kind = "contract";
      else {
        const n = parseInt(await c.call("eth_getTransactionCount", [funding.wallet, hex(head)], 6), 16);
        funder.nonce = n;
        if (n > L.serviceNonce) funder.kind = "service";
        else {
          progress.set("money", { note: "other wallets funded by the same sender" });
          const ft = await outgoingTxs(c, funding.wallet, head, L.funderTxs, { progress });
          const got = new Set(ft.txs.filter((t) => t.value > 0 && t.to && t.to !== lo(dev)).map((t) => t.to));
          funder.funded = got.size;
          /* получатели спонсора, которые сами запускали токены на этой площадке (проверяется не больше 20) */
          for (const w of [...got].slice(0, 20)) { progress.checkpoint(); if (await isCreator(w)) funder.shared.push(w); }
          funder.sharedDevs = funder.shared.length;
          funder.truncated = ft.truncated;
        }
      }
    }
  }
  return { available: true, quote, source: "rpc", funder, outflows, outTotal: out.txs.reduce((s, t) => s + (t.value || 0), 0), txs: out.total, truncated: out.truncated,
    inTotal: null, bridgedOut: 0, limits: ["internal transfers from contracts are not visible without a tracing node", "bridges are not recognised by name: outflows to contracts are listed as contracts"] };
}
