// Белый список раздела Tokens: есть ли у токена рынок (DexScreener) и память о проверенных, чтобы не спрашивать дважды.
const DEX = "https://api.dexscreener.com/tokens/v1";
export const MIN_LIQUIDITY = 1000; // долларов в лучшем пуле: ниже этого токен рынка не имеет
const BATCH = 30; // адресов в запросе и пар в ответе — не больше
const PAUSE = 250; // у DexScreener 300 запросов в минуту

const wait = (ms) => new Promise((r) => setTimeout(r, ms));
const idOf = (chain, address) => chain + "|" + (chain === "solana" ? address : address.toLowerCase());

/**
 * tokens — [{ chain, token }] → [{ chain, token, good, liquidity }] только по тем, на кого получен ответ:
 * при отказе DexScreener токен остаётся непроверенным, а не попадает в мусор.
 */
export async function checkMarket(tokens, { fetcher = fetch, sleep = wait, min = MIN_LIQUIDITY } = {}) {
  const out = [];
  async function ask(chain, list) {
    const best = new Map();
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
        best.set(id, Math.max(best.get(id) ?? 0, Number(p.liquidity?.usd) || 0));
      }
      // ответ обрезан по числу пар: спрашиваем тех, кто не поместился
      const rest = pairs.length >= BATCH && found.size ? left.filter((t) => !found.has(idOf(chain, t.token))) : [];
      for (const t of left) {
        const id = idOf(chain, t.token);
        if (!rest.includes(t)) out.push({ chain, token: t.token, good: (best.get(id) ?? 0) >= min, liquidity: Math.round(best.get(id) ?? 0) });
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

const view = (good, manual, at) => ({ good, manual, at });

/** Память в Postgres: строка на токен. Отметку администратора проверка не перетирает. */
export function makeVerdictBook(sql) {
  const asView = (r) => view(r.good, r.manual, new Date(r.checked_at).getTime());
  return {
    async list() {
      const rows = await sql`select chain, token, good, manual, checked_at from baleen.token_verdicts`;
      return Object.fromEntries(rows.map((r) => [r.chain + "|" + r.token, asView(r)]));
    },
    async save(list) {
      const out = {};
      for (const t of list) {
        const [r] = await sql`insert into baleen.token_verdicts (chain, token, good, liquidity) values (${t.chain}, ${t.token}, ${t.good}, ${t.liquidity})
          on conflict (chain, token) do update set good = case when token_verdicts.manual then token_verdicts.good else excluded.good end,
            liquidity = excluded.liquidity, checked_at = now() returning *`;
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
        by.set(id, (out[id] = view(old?.manual ? old.good : t.good, !!old?.manual, Date.now())));
      }
      return out;
    },
    async mark({ chain, token, good }) {
      const id = chain + "|" + token, v = view(good, true, by.get(id)?.at ?? Date.now());
      by.set(id, v);
      return { [id]: v };
    },
  };
}
