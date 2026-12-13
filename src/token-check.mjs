// Белый список раздела Tokens: есть ли у токена рынок (DexScreener) и память о проверенных, чтобы не спрашивать дважды.
const DEX = "https://api.dexscreener.com/tokens/v1";
export const MIN_LIQUIDITY = 1000; // долларов в лучшем пуле: ниже этого токен рынка не имеет
const BATCH = 30; // адресов в запросе и пар в ответе — не больше
const PAUSE = 250; // у DexScreener 300 запросов в минуту

const IMAGE = /^https:\/\/cdn\.dexscreener\.com\//; // другим адресам картинок в страницу хода нет
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
const idOf = (chain, address) => chain + "|" + (chain === "solana" ? address : address.toLowerCase());

/**
 * tokens — [{ chain, token }] → [{ chain, token, good, liquidity, price, image, cap }] только по тем, на кого получен ответ:
 * при отказе DexScreener токен остаётся непроверенным, а не попадает в мусор.
 */
export async function checkMarket(tokens, { fetcher = fetch, sleep = wait, min = MIN_LIQUIDITY } = {}) {
  const out = [];
  async function ask(chain, list) {
    const best = new Map(), images = new Map(), caps = new Map(); // лучший пул токена: ликвидность и цена в нём
    let left = list;
    while (left.length) {
      let res;
      for (let i = 1; i <= 4; i++) {
        res = await fetcher(`${DEX}/${chain}/${left.map((t) => t.token).join(",")}`, { signal: AbortSignal.timeout(20_000) }).catch(() => null);
        await sleep(PAUSE);
        if (res?.ok || (res && res.status !== 429 && res.status < 500)) break;
        if (i < 4) await sleep(i * 2000);
      }
      const pairs = res?.ok ? await res.json().catch(() => null) : null;
      if (!Array.isArray(pairs)) break; // оставшиеся без ответа
      const asked = new Map(left.map((t) => [idOf(chain, t.token), t])), found = new Set();
      for (const p of pairs) for (const side of [p.baseToken, p.quoteToken]) {
        const id = side?.address && idOf(chain, side.address);
        if (!asked.has(id)) continue;
        found.add(id);
        const base = side === p.baseToken, liq = Number(p.liquidity?.usd) || 0;
        // priceUsd — цена базового токена; у котируемого она выводится через priceNative
        const price = base ? Number(p.priceUsd) : Number(p.priceUsd) / Number(p.priceNative);
        if (!best.has(id) || liq > best.get(id).liq) best.set(id, { liq, price: price > 0 && Number.isFinite(price) ? price : null });
        if (base && IMAGE.test(p.info?.imageUrl ?? "")) images.set(id, p.info.imageUrl);
        // капитализацию DexScreener даёт только для базового токена пары; берём из самого большого такого пула
        const cap = base ? Number(p.marketCap ?? p.fdv) : 0;
        if (cap > 0 && Number.isFinite(cap) && !(caps.get(id)?.liq >= liq)) caps.set(id, { liq, cap });
      }
      // ответ обрезан по числу пар: спрашиваем тех, кто не поместился
      const rest = pairs.length >= BATCH && found.size ? left.filter((t) => !found.has(idOf(chain, t.token))) : [];
      for (const t of left) {
        const id = idOf(chain, t.token);
        const liq = best.get(id)?.liq ?? 0, good = liq >= min;
        // цену запоминаем любую: верить ли ей, решается при показе
        if (!rest.includes(t)) out.push({ chain, token: t.token, good, liquidity: Math.round(liq), price: best.get(id)?.price ?? null, image: images.get(id) ?? "", cap: caps.get(id)?.cap ?? null });
      }
      left = rest;
    }
  }
  for (const chain of ["robinhood", "solana", "elysium"]) {
    const list = tokens.filter((t) => t.chain === chain);
    for (let i = 0; i < list.length; i += BATCH) await ask(chain, list.slice(i, i + BATCH));
  }
  return out;
}

const COIN_PRICE = { robinhood: "ETH-USD", elysium: "HYPE-USD", solana: "SOL-USD" };

/** Цены монет сетей у Coinbase (без ключа) → записи для памяти проверенных; сеть без ответа пропускается, прежняя цена остаётся. */
export async function coinPrices(chains, { fetcher = fetch } = {}) {
  const out = [];
  for (const chain of chains) {
    try {
      const res = await fetcher(`https://api.coinbase.com/v2/prices/${COIN_PRICE[chain]}/spot`, { signal: AbortSignal.timeout(20_000) });
      const price = res.ok ? Number((await res.json()).data?.amount) : NaN;
      if (price > 0) out.push({ chain, token: "native", good: true, liquidity: 0, price, image: "" });
    } catch { /* сеть — в следующий раз */ }
  }
  return out;
}

const view = (good, manual, at, price = null, image = "", liquidity = null, cap = null) => ({ good, manual, at, price, image, liquidity, cap });

/** Память в Postgres: строка на токен. Отметку администратора проверка не перетирает. */
export function makeVerdictBook(sql) {
  const asView = (r) => view(r.good, r.manual, new Date(r.checked_at).getTime(), r.price, r.image, r.liquidity == null ? null : Number(r.liquidity), r.cap);
  return {
    async list() {
      const rows = await sql`select chain, token, good, manual, checked_at, price, image, liquidity, cap from baleen.token_verdicts`;
      return Object.fromEntries(rows.map((r) => [r.chain + "|" + r.token, asView(r)]));
    },
    async save(list) {
      const out = {};
      for (const t of list) {
        const [r] = await sql`insert into baleen.token_verdicts (chain, token, good, liquidity, price, image, cap) values (${t.chain}, ${t.token}, ${t.good}, ${t.liquidity}, ${t.price ?? null}, ${t.image ?? ""}, ${t.cap ?? null})
          on conflict (chain, token) do update set good = case when token_verdicts.manual then token_verdicts.good else excluded.good end,
            liquidity = excluded.liquidity, price = excluded.price, cap = excluded.cap, image = coalesce(nullif(excluded.image, ''), token_verdicts.image), checked_at = now() returning *`;
        out[t.chain + "|" + t.token] = asView(r);
      }
      return out;
    },
    async mark({ chain, token, good }) {
      const [r] = await sql`insert into baleen.token_verdicts (chain, token, good, manual) values (${chain}, ${token}, ${good}, true)
        on conflict (chain, token) do update set good = excluded.good, manual = true returning *`;
      return { [chain + "|" + token]: asView(r) };
    },
  };
}

/** Без Postgres: в памяти процесса. */
export function makeMemoryVerdictBook() {
  const by = new Map();
  return {
    async list() { return Object.fromEntries(by); },
    async save(list) {
      const out = {};
      for (const t of list) {
        const id = t.chain + "|" + t.token, old = by.get(id);
        by.set(id, (out[id] = view(old?.manual ? old.good : t.good, !!old?.manual, Date.now(), t.price ?? null, t.image || old?.image || "", t.liquidity ?? null, t.cap ?? null)));
      }
      return out;
    },
    async mark({ chain, token, good }) {
      const id = chain + "|" + token, old = by.get(id), v = view(good, true, old?.at ?? Date.now(), old?.price ?? null, old?.image ?? "", old?.liquidity ?? null, old?.cap ?? null);
      by.set(id, v);
      return { [id]: v };
    },
  };
}
