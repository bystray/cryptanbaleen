// Настройки токена по одному адресу. Сети EVM (Robinhood Chain, Elysium) — всё из самой цепи; Solana — decimals и эмиссия из цепи,
// название и пулы из GeckoTerminal. Что найти или посчитать нельзя, объясняется ошибкой, а не подставляется наугад.
import { keccak256 } from "./evm-sig.mjs";
import { CURVE_BUY, CURVE_SELL, V4_SWAP } from "./price.mjs";
import { makeClient, CHAINS, EVM_CHAINS } from "./resolver.mjs";
import { RegistryError, ON_CURVE } from "./registry.mjs";
import { makeSolana } from "./solana-load.mjs";
import { USDC, WSOL } from "./solana-stream.mjs";

const SPAN = 10_000_000; // больше узлы Robinhood Chain и Elysium за один запрос не отдают
const topic = (s) => "0x" + keccak256(s).toString("hex");
const INITIALIZE = topic("Initialize(bytes32,address,address,uint24,int24,address,uint160,int24)");
const TRANSFER = topic("Transfer(address,address,uint256)");
const ZERO_TOPIC = "0x" + "0".repeat(64);
const pad = (a) => "0x" + "0".repeat(24) + a.slice(2);
const hex = (n) => "0x" + n.toString(16);
const block = (l) => parseInt(l.blockNumber, 16);
const EVM = /^0x[0-9a-fA-F]{40}$/, BASE58 = /^[1-9A-HJ-NP-Za-km-z]{32,44}$/;
const fail = (text) => { throw new RegistryError(text); };

/** Вид адреса: "robinhood" — любой адрес EVM (сеть уточняет evmChainOf), "solana" — Solana. */
export function chainOf(address) {
  if (EVM.test(address)) return "robinhood";
  if (BASE58.test(address)) return "solana";
  return fail("address not recognized: a Robinhood Chain or Elysium (0x…) or Solana token address is required");
}

/**
 * Сеть EVM, где по адресу есть контракт. want — сеть, выбранная администратором; без неё адрес с контрактом
 * в нескольких сетях считается неоднозначным (одинаковые адреса бывают у клонов фабрик).
 */
export async function evmChainOf(address, { want = null, clients = {} } = {}) {
  if (want) {
    if (!CHAINS[want]) fail("unknown network: " + want);
    return want;
  }
  const found = [];
  await Promise.all(EVM_CHAINS.map(async (chain) => {
    const c = clients[chain] ?? makeClient(chain);
    try { const code = await c.call("eth_getCode", [address.toLowerCase(), "latest"]); if (code && code !== "0x") found.push(chain); }
    catch { /* сеть не ответила: решает другая */ }
  }));
  if (found.length === 1) return found[0];
  if (!found.length) fail("no contract at this address on any EVM network: " + EVM_CHAINS.map((c) => CHAINS[c].name).join(", "));
  return fail("a contract with this address exists on several networks (" + found.map((c) => CHAINS[c].name).join(", ") + "): choose a network");
}

/** Название и символ страницы вставляют в разметку: лишние знаки убираются. */
export function cleanNames(symbol, name, address) {
  const s = String(symbol ?? "").normalize("NFKC").replace(/[^A-Za-z0-9$._\/-]/g, "").slice(0, 16).toUpperCase() || address.replace(/^0x/, "").slice(0, 6).toUpperCase();
  const n = String(name ?? "").normalize("NFKC").replace(/[^\p{L}\p{N} $._\/()+-]/gu, "").replace(/\s+/g, " ").trim().slice(0, 40) || s;
  return { symbol: s, name: n };
}

/** Ключ для адреса страницы из символа; занятый получает номер. */
export function freeKey(symbol, taken) {
  let base = symbol.toLowerCase().replace(/[^a-z0-9]/g, "").slice(0, 16);
  if (base.length < 2) base = "token" + base;
  for (let i = 1; ; i++) {
    const key = i === 1 ? base : base + i;
    if (!taken.has(key) && key !== "constructor" && key !== "prototype" && key !== "all") return key;
  }
}

/** Строка из ответа eth_call: обычная ABI-строка или старый bytes32. */
export function abiString(data) {
  const b = Buffer.from(String(data || "").slice(2), "hex");
  if (b.length === 32) return b.toString("utf8").replace(/\0+$/, "");
  if (b.length < 64) return "";
  const at = Number(BigInt("0x" + b.subarray(0, 32).toString("hex")));
  const len = Number(BigInt("0x" + b.subarray(at, at + 32).toString("hex")));
  return b.subarray(at + 32, at + 32 + len).toString("utf8");
}

/** Все события за диапазон: окнами, при переполнении окно делится пополам. */
export async function logs(c, filter, from, to) {
  const windows = [];
  for (let lo = from; lo <= to; lo += SPAN) windows.push([lo, Math.min(to, lo + SPAN - 1)]);
  const read = async (lo, hi) => {
    let r = null;
    try { r = await c.call("eth_getLogs", [{ ...filter, fromBlock: hex(lo), toBlock: hex(hi) }], 6); }
    catch (e) { if (!e.rpc || hi - lo < 500) throw e; }
    if (r && r.length < 10_000) return r;
    if (hi - lo < 1) return r ?? [];
    const mid = (lo + hi) >> 1;
    return [...await read(lo, mid), ...await read(mid + 1, hi)];
  };
  const out = new Array(windows.length);
  let i = 0;
  await Promise.all(Array.from({ length: 4 }, async () => { while (i < windows.length) { const k = i++; out[k] = await read(...windows[k]); } }));
  return out.flat();
}

/** Объём в ETH по пулам за последние сделки: окна от головы назад, пока не наберётся достаточно. */
async function poolVolumes(c, manager, ids, from, head) {
  const volume = new Map(ids.map((id) => [id, 0]));
  let hi = head, span = 500_000, seen = 0;
  while (hi >= from && seen < 400) {
    const lo = Math.max(from, hi - span + 1);
    for (const l of await logs(c, { address: manager, topics: [V4_SWAP, ids] }, lo, hi)) {
      const eth = BigInt.asIntN(256, BigInt("0x" + l.data.slice(2, 66)));
      volume.set(l.topics[1], (volume.get(l.topics[1]) ?? 0) + Math.abs(Number(eth) / 1e18));
      seen++;
    }
    hi = lo - 1;
    span = Math.min(SPAN, span * 2);
  }
  return volume;
}

/* хуки пула — третье слово данных события Initialize */
const hooksOf = (l) => "0x" + l.data.slice(2 + 2 * 64 + 24, 2 + 3 * 64).toLowerCase();
const isLaunchPool = (l, hook) => !!hook && hooksOf(l) === hook.toLowerCase();
const poolLogs = (c, manager, token, from, to) => logs(c, { address: manager, topics: [INITIALIZE, null, ZERO_TOPIC, pad(token)] }, from, to);
const balanceOf = async (c, token, holder) => BigInt(await c.call("eth_call", [{ to: token, data: "0x70a08231" + pad(holder).slice(2) }, "latest"]));

/**
 * Служебные контракты запуска: при создании пула площадка раздаёт токены (резерв, хранилище позиции ликвидности) контрактам,
 * которые сами не торгуют. Это получатели токена в транзакции создания пула с хуком площадки, у которых есть код (больше 200 байт).
 * Они не участники торгов: в Заливе показывать их как кошельки нельзя.
 */
export async function findLaunchHolders(c, { manager, launchHook, token, curve, from, to }) {
  if (!manager || !launchHook) return [];
  const none = new Set(["0x" + "0".repeat(40), manager, token, curve, launchHook].filter(Boolean).map((a) => a.toLowerCase()));
  const txs = new Set((await poolLogs(c, manager, token, from, to)).filter((l) => isLaunchPool(l, launchHook)).map((l) => l.transactionHash));
  const tos = new Set();
  for (const tx of txs) {
    const rc = await c.call("eth_getTransactionReceipt", [tx], 6);
    for (const l of rc?.logs ?? []) {
      if (l.address.toLowerCase() !== token.toLowerCase() || l.topics[0] !== TRANSFER || l.topics.length !== 3) continue;
      const a = "0x" + l.topics[2].slice(26).toLowerCase();
      if (!none.has(a)) tos.add(a);
    }
  }
  const out = [];
  for (const a of tos) { const code = await c.call("eth_getCode", [a, "latest"], 6); if ((code.length - 2) / 2 > 200) out.push(a); }
  return out;
}

/**
 * Пул, в который кривая перенесла ликвидность, или null. Нужны оба признака: у кривой не осталось токенов
 * (меньше миллионной эмиссии) и есть пул к ETH с хуком площадки. Посторонние пулы появляются и до перехода.
 */
export async function findLaunchPool(c, { manager, launchHook, token, curve, supply, decimals, from, to }) {
  if ((await balanceOf(c, token, curve)) > BigInt(Math.round(supply / 1e6)) * 10n ** BigInt(decimals)) return null;
  const pool = (await poolLogs(c, manager, token, from, to)).find((l) => isLaunchPool(l, launchHook));
  return pool ? { poolId: pool.topics[1], block: block(pool) } : null;
}

/** Пулы токена с хуком площадки, где котировка не нативная монета, а другой токен (currency0 не нулевой). */
const quotePools = async (c, manager, token, hook, from, to) =>
  hook ? (await logs(c, { address: manager, topics: [INITIALIZE, null, null, pad(token)] }, from, to)).filter((l) => l.topics[2] !== ZERO_TOPIC && isLaunchPool(l, hook)) : [];

/** Пул токена-котировки к стейблу на GeckoTerminal: самый ликвидный, по нему считается курс котировки к доллару. */
async function stablePool(network, quote, fetchFn, wait = 8000) {
  let j = null;
  for (let i = 0; i < 4; i++) {
    const r = await fetchFn(`https://api.geckoterminal.com/api/v2/networks/${network}/tokens/${quote}/pools?page=1`, { headers: { accept: "application/json" } });
    j = await r.json().catch(() => null);
    if (r.ok && !j?.status?.error_code) break;
    if (i === 3) fail("GeckoTerminal is not responding (HTTP " + r.status + "), try again in a minute");
    await new Promise((done) => setTimeout(done, wait * (i + 1))); // бесплатный доступ ограничен числом запросов в минуту
  }
  const list = (j?.data ?? []).filter((p) => /(USDC|USDT|USDG)/i.test(p.attributes.name));
  list.sort((a, b) => Number(b.attributes.reserve_in_usd) - Number(a.attributes.reserve_in_usd));
  return list[0]?.attributes.address ?? null;
}

export async function discoverEvm(address, { chain = "robinhood", manager, launchHook, client = makeClient(chain), fetchFn = fetch }) {
  const c = client, token = address.toLowerCase(), notes = [], net = CHAINS[chain], Q = net.quote;
  if (!manager) fail("no PoolManager set for network " + net.name + " (config/tokens.json)");
  const call = (data) => c.call("eth_call", [{ to: token, data }, "latest"]);
  const code = await c.call("eth_getCode", [token, "latest"]);
  if (!code || code === "0x") fail("no contract at this address on " + net.name);
  let name, symbol, decimals, supply;
  try {
    [name, symbol] = [abiString(await call("0x06fdde03")), abiString(await call("0x95d89b41"))];
    decimals = Number(BigInt(await call("0x313ce567")));
    supply = Number(BigInt(await call("0x18160ddd"))) / 10 ** decimals;
  } catch { fail("this is not an ERC-20 token: the contract does not return decimals and supply"); }
  const head = parseInt(await c.call("eth_blockNumber", []), 16) - 20;

  const pools = await poolLogs(c, manager, token, 0, head);
  /* пул запуска может торговаться не к нативной монете, а к токену (у Elysium — к обёрнутой акции): тогда пул к нативной — посторонний */
  const foreign = net.curve === false && !pools.some((l) => isLaunchPool(l, launchHook)) ? await quotePools(c, manager, token, launchHook, 0, head) : [];
  /* токен выпускается раньше своего первого пула; без пулов — читается вся история */
  const firsts = [...pools, ...foreign].map(block);
  const mints = await logs(c, { address: token, topics: [TRANSFER, ZERO_TOPIC] }, 0, firsts.length ? Math.min(...firsts) : head);
  if (!mints.length) fail("token mint not found: the start of history cannot be determined");
  const startBlock = block(mints[0]);
  const born = await c.call("eth_getBlockByNumber", [hex(startBlock), false]);
  if (!foreign.length && parseInt(born.timestamp, 16) * 1000 < Date.parse(net.rateFrom)) fail("token was minted before " + net.rateFrom.split("-").reverse().join(".") + ": there is no rate for that time for " + Q);

  const common = { chain, ...cleanNames(symbol, name, token), address: token, decimals, supply: Math.round(supply) };
  if (foreign.length) {
    const pool = foreign[0], quote = "0x" + pool.topics[2].slice(26).toLowerCase();
    let qName, qDec;
    try { qName = abiString(await c.call("eth_call", [{ to: quote, data: "0x95d89b41" }, "latest"])).replace(/[^A-Za-z0-9$._-]/g, "").slice(0, 16) || quote.slice(2, 8); qDec = Number(BigInt(await c.call("eth_call", [{ to: quote, data: "0x313ce567" }, "latest"]))); }
    catch { fail("the token's pool is quoted in " + quote + ", which is not an ERC-20 token"); }
    if (qDec !== 18) fail("the token's pool is quoted in " + qName + " with " + qDec + " decimals: only 18 is supported");
    const geckoPool = await stablePool(net.gecko, quote, fetchFn);
    if (!geckoPool) fail("the token's pool is quoted in " + qName + ", and no pool of " + qName + " against a stablecoin was found to get its rate in dollars");
    return { token: { ...common, poolId: pool.topics[1], startBlock, quote: { name: qName, address: quote, geckoPool } },
      notes: ["pool against " + qName + " (not " + Q + "): the price is counted through " + qName + " and its rate in dollars" + (pools.length ? "; pools against " + Q + " are not counted: " + pools.length : "")] };
  }
  /* у площадки сети нет кривой запуска: только пулы v4 к нативной монете */
  const curves = net.curve !== false;
  /* кривая запуска получает весь первый выпуск и сообщает о сделках своими событиями */
  const holder = "0x" + mints[0].topics[2].slice(26);
  const trades = (to) => logs(c, { address: holder, topics: [[CURVE_BUY, CURVE_SELL]] }, startBlock, to);
  const launch = pools.find((l) => isLaunchPool(l, launchHook));
  const held = launch || !curves ? 0n : await balanceOf(c, token, holder);
  const stillHolds = held > BigInt(Math.round(supply / 1e6)) * 10n ** BigInt(decimals);

  /* пока кривая держит токены и торгует, пулы к ETH, даже если они есть, посторонние */
  let onCurve = null;
  if (stillHolds) {
    const curve = await trades(head);
    if (curve.length) onCurve = curve;
  }
  if (onCurve) {
    notes.push(ON_CURVE + ": trades on it " + onCurve.length + ". Price and trades come only from the curve; the calculation will notice the move to a pool itself");
    if (pools.length) notes.push("unrelated pools against " + Q + " are not counted: " + pools.length);
    return { token: { ...common, startBlock, curve: holder }, notes };
  }
  if (!pools.length) fail(curves ? "the token has neither a Uniswap v4 pool against " + Q + " nor an active curve of a known kind: other pools and venues are not supported"
    : "the token has no Uniswap v4 pool against " + Q + ": pools against other coins are not supported");

  let poolId;
  if (launch) {
    poolId = launch.topics[1];
    if (pools.length > 1) notes.push("pools against " + Q + ": " + pools.length + ", picked the pool created by the venue" + (curves ? " on the move from the curve" : " at launch"));
  } else {
    const ids = pools.map((l) => l.topics[1]);
    poolId = ids[0];
    if (ids.length > 1) {
      const volume = await poolVolumes(c, manager, ids, Math.min(...pools.map(block)), head);
      const total = [...volume.values()].reduce((a, v) => a + v, 0);
      if (!(total > 0)) fail("there were no trades in the token's pools");
      poolId = ids.reduce((best, id) => (volume.get(id) > volume.get(best) ? id : best));
      const rest = 1 - volume.get(poolId) / total;
      notes.push("pools against " + Q + ": " + ids.length + ", picked the most traded" + (rest > 0.005 ? "; the rest account for " + Math.max(1, Math.round(rest * 100)) + " % of recent volume, those trades have no price" : ""));
    }
  }

  const result = { ...common, poolId, startBlock };
  /* торги на кривой заканчиваются переносом ликвидности в выбранный пул */
  const migrated = block(pools.find((l) => l.topics[1] === poolId));
  if (!curves) return { token: result, notes };
  const curve = await trades(migrated);
  if (curve.length) {
    /* у пула площадки кривая закрывается блоком его создания: так же, как при переходе во время расчёта */
    Object.assign(result, { curve: holder, curveRange: [startBlock, launch ? migrated : Math.max(...curve.map(block))] });
    notes.push("launch curve found, trades on it: " + curve.length);
  } else notes.push("no launch curve of a known kind found: if there was one, purchases on it will have no entry price");
  return { token: result, notes };
}

async function geckoTerminal(path) {
  let r;
  for (let i = 0; ; i++) {
    r = await fetch("https://api.geckoterminal.com/api/v2/networks/solana/" + path, { headers: { accept: "application/json" } });
    if (r.status !== 429 || i === 3) break; // бесплатный доступ ограничен числом запросов в минуту
    await new Promise((done) => setTimeout(done, 8000 * (i + 1)));
  }
  if (r.status === 404) return null;
  if (!r.ok) fail("GeckoTerminal is not responding (HTTP " + r.status + "), try again in a minute");
  return r.json();
}

const mintOf = (ref) => String(ref?.data?.id ?? "").replace(/^solana_/, "");
const poolsOf = (j) => (j?.data ?? []).map((p) => ({ address: p.attributes.address, base: mintOf(p.relationships.base_token), quote: mintOf(p.relationships.quote_token),
  liquidity: Number(p.attributes.reserve_in_usd) || 0, created: Date.parse(p.attributes.pool_created_at) || Date.now() }));

/** Пул, по которому считать курс котировки: самый ликвидный из появившихся раньше пулов токена, иначе самый старый. */
export function ratePool(pools, mint, since) {
  const fit = pools.filter((p) => p.base === mint && (p.quote === WSOL || p.quote === USDC));
  if (!fit.length) return null;
  const early = fit.filter((p) => p.created <= since);
  return early.length ? early.reduce((a, b) => (b.liquidity > a.liquidity ? b : a)) : fit.reduce((a, b) => (b.created < a.created ? b : a));
}

export async function discoverSolana(address, { gecko = geckoTerminal, rpc = null } = {}) {
  const ask = rpc ?? ((method, params) => makeSolana().official(method, params, 4));
  const info = (await ask("getAccountInfo", [address, { encoding: "jsonParsed" }]))?.value;
  const parsed = info?.data?.parsed;
  if (parsed?.type !== "mint") fail("no token at this address on Solana");
  const decimals = parsed.info.decimals;
  const supply = Math.round(Number(BigInt(parsed.info.supply)) / 10 ** decimals);

  const meta = (await gecko("tokens/" + address))?.data?.attributes;
  const onChain = (parsed.info.extensions ?? []).find((e) => e.extension === "tokenMetadata")?.state;
  const pools = poolsOf(await gecko("tokens/" + address + "/pools?page=1"));
  if (!pools.length) fail("GeckoTerminal knows no pools of this token: there is nothing to compute a price from");
  const since = Math.min(...pools.map((p) => p.created)), notes = ["pools on GeckoTerminal: " + pools.length];

  const quotes = {};
  const others = [...new Set(pools.map((p) => (p.base === address ? p.quote : p.base)))].filter((m) => m !== WSOL && m !== USDC);
  for (const mint of others) {
    const list = poolsOf(await gecko("tokens/" + mint + "/pools?page=1"));
    const best = ratePool(list, mint, since);
    if (!best) { notes.push("quote " + mint.slice(0, 4) + "… does not trade against SOL or USDC: trades in a pair with it will have no price"); continue; }
    const q = (await gecko("tokens/" + mint))?.data?.attributes;
    quotes[mint] = { name: cleanNames(q?.symbol, q?.name, mint).name, geckoPool: best.address };
    notes.push("the " + quotes[mint].name + " rate is taken from pool " + best.address.slice(0, 4) + "…");
    /* свечи GeckoTerminal отдаются за последние 1000 часов */
    if (Date.now() - since > 990 * 3_600_000) notes.push("token is older than 41 days: the " + quotes[mint].name + " rate may not cover the start of history");
  }
  if (others.length && !Object.keys(quotes).length && !pools.some((p) => [p.base, p.quote].some((m) => m === WSOL || m === USDC))) fail("the token has no pair whose price can be converted to dollars");

  return { token: { chain: "solana", ...cleanNames(meta?.symbol ?? onChain?.symbol, meta?.name ?? onChain?.name, address), address, decimals, supply, ...(Object.keys(quotes).length ? { quotes } : {}) }, notes };
}

/** { token (без ключа), notes } по адресу в любой из двух сетей. */
/** Старое имя: поиск в Robinhood Chain. */
export const discoverRobinhood = (address, opts) => discoverEvm(address, { ...opts, chain: "robinhood" });

/** { token (без ключа), notes } по адресу. nets — { сеть: { manager, launchHook } }; chain — сеть, выбранная администратором. */
export async function discover(address, { nets, chain = null }) {
  if (chainOf(address) === "solana") return discoverSolana(address);
  const evm = await evmChainOf(address, { want: chain && chain !== "auto" ? chain : null });
  return discoverEvm(address, { chain: evm, ...(nets[evm] ?? {}) });
}
