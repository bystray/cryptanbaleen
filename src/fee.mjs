// Комиссия хука площадки запуска. Событие Swap показывает чистую цену до комиссии, а кошелёк платит или получает
// на долю f меньше: на покупке он платит на 1/(1−f) больше за токен, на продаже получает в (1−f) раз меньше.
// Для токена, где хук берёт комиссию токенами, и для токена, где он берёт ETH сверху, формулы одни и те же.
// Ставка постоянна у токена и мерится по продажам: ETH, дошедший до продавца, виден в любой сети Robinhood.

const TR = "0xddf252ad1be2c89b69c2b068fc378daa952ba7f163c4a11628f55a4df523b3ef";
const SWAP = "0x40e9cecb9f5f1f1c5b9c97dec2917b7ee92e57ba5563708daca94dd84ad7112f";
const ZERO = "0x" + "0".repeat(64);

/** Цена покупки с комиссией: ETH на токен делится на (1 − f). */
export const buyPriceWithFee = (px, f) => (f > 0 && f < 1 ? px / (1 - f) : px);
/** Цена продажи с комиссией: ETH на токен умножается на (1 − f). */
export const sellPriceWithFee = (px, f) => (f > 0 && f < 1 ? px * (1 - f) : px);

const hex = (n) => "0x" + n.toString(16);
const sword = (d, i) => BigInt.asIntN(256, BigInt("0x" + d.slice(2 + i * 64, 2 + (i + 1) * 64)));

/** Медиана; ставка допустима, если не меньше minN замеров и почти все лежат у медианы (выбросы отбрасываются). */
export function feeFromSamples(samples, { minN = 5, tol = 0.003 } = {}) {
  if (samples.length < minN) return null;
  const s = [...samples].sort((a, b) => a - b), med = s[s.length >> 1];
  const near = s.filter((x) => Math.abs(x - med) <= tol);
  if (near.length < Math.ceil(s.length * 0.7)) return null;
  return { rate: Math.max(0, +med.toFixed(4)), n: s.length };
}

/**
 * Замер ставки по продажам токена: из события Swap берётся ETH, который отдал пул, из выпуска обёрнутого ETH той же
 * транзакции — ETH, дошедший до продавца; комиссия = 1 − дошло / отдал. Окна разбросаны по истории пула.
 * Возвращает { rate, n } или null, если надёжных замеров не набралось (тогда ставка неизвестна, а не равна нулю).
 */
export async function measureSellFee(c, t, { head, windows = 7, perWindow = 3 } = {}) {
  if (!t.poolId || !t.manager) return null;
  const from = Math.max(t.startBlock, t.curveRange?.[1] ?? 0) + 1;
  if (!(head > from)) return null;
  const span = Math.max(1, Math.floor((head - from) / windows)), win = Math.min(150_000, Math.max(20_000, Math.floor(span / 4)));
  const samples = [];
  for (let i = 0; i < windows; i++) {
    const lo = from + i * span + Math.floor(span / 2) - Math.floor(win / 2);
    let logs;
    try { logs = await c.call("eth_getLogs", [{ fromBlock: hex(Math.max(from, lo)), toBlock: hex(lo + win), address: t.manager, topics: [SWAP, t.poolId] }], 6); }
    catch { continue; }
    const byTx = new Map();
    for (const l of logs) byTx.set(l.transactionHash, [...(byTx.get(l.transactionHash) ?? []), l]);
    let got = 0;
    for (const [h, ls] of byTx) {
      if (ls.length !== 1 || got >= perWindow) continue;
      const eth = sword(ls[0].data, 0), tok = sword(ls[0].data, 1);
      if (!(eth > 0n && tok < 0n)) continue; // продажа токена: ETH пришёл, токен ушёл
      const gross = Number(eth) / 1e18;
      const rc = await c.call("eth_getTransactionReceipt", [h], 6);
      const mints = rc.logs.filter((x) => x.topics[0] === TR && x.topics[1] === ZERO && x.address.toLowerCase() !== t.address.toLowerCase())
        .map((x) => Number(BigInt(x.data)) / 1e18).filter((m) => m > gross * 0.5 && m <= gross * 1.0000001);
      if (mints.length !== 1) continue;
      samples.push(1 - mints[0] / gross); got++;
    }
  }
  return feeFromSamples(samples);
}

/* событие хука площадки на Elysium: topic1 — пул, data = [это покупка за HYPE, −сумма покупателя, комиссия, доля площадки] */
export const HOOK_FEE = "0x15730ea868812d088dd2b9d6e2b8b49c155ac9c26e899e6041cd67fbfb9806b8";

/**
 * Замер ставки на Elysium: хук сам пишет комиссию каждой покупки, доля = комиссия / сумма покупателя. Выпуска обёрнутой монеты
 * там нет, поэтому measureSellFee не подходит. Из каждого окна берётся поровну: ставка запуска может отличаться от нынешней,
 * и окно с запуском (сделок в нём больше всего) не должно перевесить остальную историю.
 */
export async function measureHookFee(c, t, { head, windows = 12, perWindow = 5, win = 20_000 } = {}) {
  if (!t.poolId || !t.launchHook || !(head > t.startBlock)) return null;
  const span = Math.floor((head - t.startBlock) / windows), samples = [];
  for (let i = 0; i <= windows; i++) {
    const lo = Math.max(t.startBlock, Math.min(head - win, t.startBlock + i * span));
    let logs;
    /* узел отдаёт не больше 10 000 событий за запрос: в оживлённом окне оно сужается */
    for (const w of [win, win / 10]) {
      try { logs = await c.call("eth_getLogs", [{ fromBlock: hex(lo), toBlock: hex(Math.min(head, lo + w - 1)), address: t.launchHook, topics: [HOOK_FEE, t.poolId] }], 6); break; }
      catch { /* следующая ширина */ }
    }
    let got = 0;
    for (const l of logs ?? []) {
      if (got >= perWindow) break;
      const buy = sword(l.data, 0), paid = -sword(l.data, 1), fee = sword(l.data, 2);
      if (buy !== 1n || !(paid > 0n)) continue;
      samples.push(Number((fee * 1_000_000n) / paid) / 1e6); got++;
    }
  }
  return feeFromSamples(samples);
}
