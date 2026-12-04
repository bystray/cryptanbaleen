// Роли запуска токена: «Dev» — создатель запуска, «Early» — купили или получили токены в первую минуту торгов.
// Dev определяется по сети один раз (отправитель транзакции создания), Early — из сохранённых операций, без сети.
// Это наблюдение, а не вывод о владельце: адрес создания может оказаться и посредником.

export const EARLY_WINDOW_SEC = 60;
export const DEV_WINDOW_BLOCKS = 500_000, DEV_VERSION = 2;
/** Запись «создатель» годится, если найдена или поиск шёл по окну (версия DEV_VERSION). */
export const devKnown = (d) => !!d && (d.wallet != null || d.v === DEV_VERSION);
const TRANSFER = "0xddf252ad1be2c89b69c2b068fc378daa952ba7f163c4a11628f55a4df523b3ef", ZERO_TOPIC = "0x" + "0".repeat(64);
const hex = (n) => "0x" + n.toString(16);
const parse = (s) => { try { return typeof s === "string" ? JSON.parse(s || "[]") : s ?? []; } catch { return []; } };

/**
 * Создатель запуска: отправитель транзакции, в которой выпущен токен (первое событие Transfer от нуля в окне DEV_WINDOW_BLOCKS после startBlock:
 * у токенов, добавленных вручную, startBlock округлён и стоит раньше выпуска).
 * boughtPct — сколько эмиссии он получил в этой же транзакции (первая покупка). Возвращает { wallet, tx, block, boughtPct, v } или { wallet: null, v },
 * если в окне выпуска нет. v — версия поиска: запись без v (поиск ровно в startBlock) считается устаревшей и ищется заново.
 * Ошибки сети пробрасываются: тогда повторить в другой раз.
 */
export async function findDev(c, t) {
  const mints = await c.call("eth_getLogs", [{ address: t.address, topics: [TRANSFER, ZERO_TOPIC], fromBlock: hex(t.startBlock), toBlock: hex(t.startBlock + DEV_WINDOW_BLOCKS) }], 6);
  const first = mints.reduce((a, l) => (!a || parseInt(l.blockNumber, 16) < parseInt(a.blockNumber, 16) ? l : a), null);
  const tx = first && await c.call("eth_getTransactionByHash", [first.transactionHash], 6);
  if (!tx?.from) return { wallet: null, v: DEV_VERSION };
  const wallet = tx.from.toLowerCase();
  const rc = await c.call("eth_getTransactionReceipt", [tx.hash], 6);
  let got = 0n;
  for (const l of rc?.logs ?? []) {
    if (l.address.toLowerCase() !== t.address.toLowerCase() || l.topics[0] !== TRANSFER || l.topics.length !== 3) continue;
    if ("0x" + l.topics[2].slice(26).toLowerCase() === wallet) got += BigInt(l.data);
  }
  const boughtPct = t.supply > 0 ? (Number(got / 10n ** BigInt(Math.max(0, (t.decimals ?? 18) - 6))) / 1e6 / t.supply) * 100 : 0;
  return { wallet, tx: tx.hash, block: parseInt(first.blockNumber, 16), boughtPct, v: DEV_VERSION };
}

/**
 * Early: кошельки, чья первая покупка в пуле или первый приход переводом пришлись не позже чем через window секунд после первой покупки токена.
 * Операции в строках — [сек, код, токены, цена]: 1 покупка, 3 приход. skip(wallet) — служебные адреса.
 */
export function earlyOf(rows, { window = EARLY_WINDOW_SEC, skip = () => false } = {}) {
  let t0 = Infinity;
  const first = new Map();
  for (const r of rows) {
    if (skip(r.wallet)) continue;
    for (const [sec, code] of parse(r.trades)) {
      if (code !== 1 && code !== 3) continue;
      if (code === 1 && sec < t0) t0 = sec;
      if (!first.has(r.wallet) || sec < first.get(r.wallet)) first.set(r.wallet, sec);
    }
  }
  return new Set(t0 === Infinity ? [] : [...first].filter(([, s]) => s <= t0 + window).map(([w]) => w));
}

/** Кошелёк → "dev" | "early". Dev сильнее Early: один адрес не получает двух ролей. */
export function launchRoles(rows, dev, opts = {}) {
  const roles = new Map();
  for (const w of earlyOf(rows, opts)) roles.set(w, "early");
  if (dev?.wallet && rows.some((r) => r.wallet === dev.wallet) && !opts.skip?.(dev.wallet)) roles.set(dev.wallet, "dev");
  return roles;
}
