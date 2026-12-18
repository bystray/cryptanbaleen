// Кто торговал в интервале свечи. Берутся все кошельки с позицией, а не только фигуры Залива.
// Операции кошелька: [секунды, код 1 покупка / 2 продажа / 3 приход / 4 уход, токены, цена, контрагент].

const side = () => ({ tokens: 0, usd: 0, wallets: 0, n: 0 });
const amount = () => ({ tokens: 0, usd: 0 });

const BURN = new Set(["0x0000000000000000000000000000000000000000", "0x000000000000000000000000000000000000dead", "0x00000000000000000000000000000000000dead0", "1nc1nerator11111111111111111111111111111111"]);
/** Служебный адрес — не участник торгов: "burn" адрес сжигания, "hook" контракт площадки в пуле; иначе null. */
export const serviceKind = (wallet, launchHook) => (BURN.has(wallet) ? "burn" : launchHook && wallet === launchHook.toLowerCase() ? "hook" : null);

/** positions = [{ wallet, trades: [...], ntr }]; интервал [from, to) в мс. Служебные адреса в покупатели и продавцы не входят. */
export function candleDeals(positions, from, to, serviceOf = () => null) {
  /* burn — купленное сразу на адрес сжигания; hook — полученное и проданное контрактом площадки */
  const totals = { buy: side(), sell: side(), burn: amount(), hook: { buy: amount(), sell: amount() } }, wallets = [];
  let partial = 0;
  for (const p of positions) {
    /* сохранены только последние операции: если самая старая позже начала свечи, часть сделок могла не попасть */
    if (p.ntr > p.trades.length && p.trades.length && p.trades[0][0] * 1000 > from) partial++;
    const w = { wallet: p.wallet, buy: 0, buyUsd: 0, buyN: 0, sell: 0, sellUsd: 0, sellN: 0 };
    for (const [sec, code, tokens, px] of p.trades) {
      const ms = sec * 1000;
      if (ms < from || ms >= to || (code !== 1 && code !== 2)) continue;
      const k = code === 1 ? "buy" : "sell";
      w[k] += tokens; w[k + "Usd"] += tokens * (px || 0); w[k + "N"]++;
    }
    if (!w.buy && !w.sell) continue;
    const service = serviceOf(p.wallet);
    if (service) w.service = service;
    for (const k of ["buy", "sell"]) {
      if (!w[k]) continue;
      const into = service === "burn" ? totals.burn : service === "hook" ? totals.hook[k] : totals[k];
      into.tokens += w[k]; into.usd += w[k + "Usd"];
      if (!service) { into.wallets++; into.n += w[k + "N"]; }
    }
    wallets.push(w);
  }
  wallets.sort((a, b) => b.buyUsd + b.sellUsd - (a.buyUsd + a.sellUsd) || b.buy + b.sell - (a.buy + a.sell));
  return { totals, wallets, partial };
}

/** Действия [мс, +1 покупка / −1 продажа] из операций, начиная с since. */
export const actsOf = (trades, since) => trades.filter(([sec, code]) => (code === 1 || code === 2) && sec * 1000 >= since).map(([sec, code]) => [sec * 1000, code === 1 ? 1 : -1]);
