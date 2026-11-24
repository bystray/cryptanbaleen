// Список держателей потоковым проходом по Transfer: журнал не хранится, только балансы и курсор блока.
const TRANSFER = "0xddf252ad1be2c89b69c2b068fc378daa952ba7f163c4a11628f55a4df523b3ef";
const ZERO = "0x0000000000000000000000000000000000000000";

/** Читает Transfer токена с блока from до to, окно дробится при 10 000 событий. Возвращает {balances: Map, logs, calls}. */
export async function scanBalances(c, { token, decimals = 18, from, to, balances = new Map() }) {
  let lo = from, span = 2_000_000, logs = 0;
  const calls0 = c.stats.calls;
  while (lo <= to) {
    const hi = Math.min(to, lo + span - 1);
    let res;
    try {
      res = await c.call("eth_getLogs", [{ address: token, fromBlock: "0x" + lo.toString(16), toBlock: "0x" + hi.toString(16), topics: [TRANSFER] }], 6);
    } catch (e) {
      if (e.rpc && span > 1000) { span = Math.floor(span / 2); continue; }
      throw e;
    }
    if (res.length >= 10000 && span > 1000) { span = Math.floor(span / 2); continue; }
    logs += res.length;
    for (const l of res) {
      const v = Number(BigInt(l.data)) / 10 ** decimals;
      const a = "0x" + l.topics[1].slice(26), b = "0x" + l.topics[2].slice(26);
      balances.set(a, (balances.get(a) || 0) - v);
      balances.set(b, (balances.get(b) || 0) + v);
    }
    lo = hi + 1;
    if (res.length < 3000) span = Math.min(10_000_000, span * 2);
  }
  return { balances, logs, calls: c.stats.calls - calls0 };
}

export function holdersFrom(balances, exclude = []) {
  const ex = new Set([ZERO, ...exclude.map((a) => a.toLowerCase())]);
  return [...balances.entries()].filter(([a, v]) => !ex.has(a) && v > 0.001).sort((x, y) => y[1] - x[1]);
}
