// Обновление раздела Tokens целиком: остатки всех помеченных кошельков, рынок у новых токенов, свежие цены белого списка. По расписанию или кнопкой.
import { fetchHoldings, markedWallets, siteTokens } from "./onchain.mjs";
import { checkMarket, coinPrices } from "./token-check.mjs";
import { withFirstDates, solanaFirst } from "./first-seen.mjs";
import { evmDrops, solanaDrop } from "./airdrop.mjs";
import { groupPeople, withoutServices, withMe, tokenRows, junkTokens, candidates, viewRows, NATIVE, STABLES } from "../server/public/tokens-core.js";

export const EVERY = [0, 6, 12, 24, 72, 168]; // часов между запусками, 0 — выключено
const CHUNK = 150; // токенов за один шаг проверки: чтобы ход был виден и ответы сохранялись по пути

/** Следующий запуск: от прежнего срока шагами по every часов до первого в будущем. */
export function nextAfter(prev, every, now) {
  const step = every * 3600_000;
  return prev > now ? prev : prev + step * (Math.floor((now - prev) / step) + 1);
}

/**
 * labels, holdings, verdicts, schedule — книги; tokens() — токены сайта; key — ключ Alchemy;
 * own() — кошельки из My wallets всех администраторов: обновляются вместе с помеченными.
 * → { run(только) — запустить, если не идёт: всё или лишь названные кошельки из помеченных и своих; tick() — запустить по расписанию; state() — ход }.
 */
export function makeTokenJob({ labels, holdings, verdicts, schedule, tokens, key, own = async () => [], fetcher, sleep, now = Date.now, log = console.error }) {
  let state = { running: false, stage: "", done: 0, total: 0 }, current = null;

  /** Solana: дата — отдельный запрос на токен, поэтому только для белого списка; узнаётся один раз. */
  async function solanaDates(marked, sites) {
    const listed = await verdicts.list(), stored = await holdings.list(marked.filter((w) => !w.startsWith("0x")));
    const need = (t) => t.chain === "solana" && t.token !== NATIVE && !t.first && (sites["solana|" + t.token] || listed["solana|" + t.token]?.good);
    state = { running: true, stage: "dates", done: 0, total: Object.values(stored).reduce((n, s) => n + s.tokens.filter(need).length, 0) };
    for (const [w, snap] of Object.entries(stored)) {
      const found = new Map();
      for (const t of snap.tokens.filter(need)) {
        try { const at = await solanaFirst(w, t.token, { key, fetcher, sleep }); if (at) found.set(t.token, at); } catch {} // без даты до следующего раза
        state.done++;
      }
      if (found.size) await holdings.dates(w, snap.tokens.map((t) => (found.has(t.token) ? { ...t, first: found.get(t.token) } : t)));
    }
  }

  /** Спросить DexScreener порциями и запомнить ответы → сколько токенов ответило. */
  async function market(stage, list, out) {
    let answers = 0;
    state = { running: true, stage, done: 0, total: list.length };
    for (let i = 0; i < list.length; i += CHUNK) {
      const part = list.slice(i, i + CHUNK), answered = await checkMarket(part, { fetcher, sleep });
      await verdicts.save(answered);
      answers += answered.length; out.unanswered += part.length - answered.length;
      state.done += part.length;
    }
    return answers;
  }

  /** Отметить аирдропы среди того, что видно в White list (остальное там и так скрыто): каждый токен кошелька проверяется один раз. */
  async function airdrops(wallets, people, sites, junk) {
    const listed = await verdicts.list(), stored = await holdings.list(wallets);
    const everyone = await holdings.list(people.flatMap((p) => p.labels.map((l) => l.wallet)));
    const white = new Set(viewRows(tokenRows(people, everyone, sites), { view: "good", verdicts: listed, junk, now: now() }).map((r) => r.chain + "|" + r.token));
    const need = (t) => { const id = t.chain + "|" + t.token; return t.token !== NATIVE && t.drop === undefined && !sites[id] && !STABLES.has(id) && white.has(id) && !listed[id]?.manual; };
    state = { running: true, stage: "drops", done: 0, total: Object.values(stored).reduce((n, s) => n + s.tokens.filter(need).length, 0) };
    for (const [w, snap] of Object.entries(stored)) {
      const todo = snap.tokens.filter(need), found = new Map();
      if (!todo.length) continue;
      const save = () => holdings.dates(w, snap.tokens.map((t) => (found.has(t.chain + "|" + t.token) ? { ...t, drop: found.get(t.chain + "|" + t.token) } : t)));
      let unsaved = 0;
      const own = [w, ...people.filter((p) => p.labels.some((l) => l.wallet === w)).flatMap((p) => p.labels.map((l) => l.wallet))];
      for (const chain of new Set(todo.map((t) => t.chain))) {
        const list = todo.filter((t) => t.chain === chain);
        const step = async (part, seen) => {
          for (const [token, drop] of part) found.set(chain + "|" + token, drop);
          state.done += seen; unsaved += part.size;
          if (unsaved >= CHUNK) { await save(); unsaved = 0; } // перезапуск службы не теряет проверенное
        };
        try {
          if (chain !== "solana") await evmDrops(w, chain, list.map((t) => t.token), own, { key, fetcher, sleep, step });
          else for (const t of list) {
            const drop = await solanaDrop(w, t.token, own, { key, fetcher, sleep }).catch(() => null);
            await step(new Map(drop == null ? [] : [[t.token, drop]]), 1);
          }
        } catch {} // без отметки до следующего раза
      }
      if (found.size) await save();
    }
  }

  async function work(only) {
    const out = { at: null, of: 0, wallets: 0, failed: 0, checked: 0, unanswered: 0, error: null };
    try {
      const all = await labels.all(), mine = [...new Set((await own()).map((w) => w.wallet))];
      const marked = [...new Set([...markedWallets(all), ...mine])];
      const picked = only ? marked.filter((w) => only.includes(w)) : marked; // посторонние адреса не запрашиваются
      out.of = marked.length;
      state = { running: true, stage: "wallets", done: 0, total: picked.length };
      for (const w of picked) {
        try {
          const snap = await fetchHoldings(w, { key, fetcher, sleep }), prev = (await holdings.list([w]))[w];
          await holdings.save(w, { ...snap, tokens: await withFirstDates(w, snap.tokens, prev, { key, fetcher, sleep }) });
          out.wallets++;
        }
        catch (e) { out.failed++; await holdings.failed(w, String(e.message || e).replaceAll(key, "…").slice(0, 200)); }
        state.done++;
      }
      const stored = await holdings.list(marked), people = withMe(withoutServices(groupPeople(all)), mine), sites = siteTokens(tokens());
      // раздачи видны только по всем кошелькам, а рынок и цены спрашиваем лишь у токенов обновляемых
      const held = new Set(picked.flatMap((w) => (stored[w]?.tokens ?? []).map((t) => t.chain + "|" + t.token)));
      const junk = junkTokens(people, stored, sites);
      const rows = tokenRows(people, stored, sites).filter((r) => held.has(r.chain + "|" + r.token)), todo = candidates(rows, await verdicts.list(), junk, now());
      out.checked = await market("market", todo, out);
      // цены меняются каждый день: обновляем у всех, у кого есть пул, и у белого списка; лишившийся пула из списка выпадает
      const listed = await verdicts.list(), fresh = new Set(todo.map((t) => t.chain + "|" + t.token));
      await market("prices", rows.filter((r) => r.token !== NATIVE && !fresh.has(r.chain + "|" + r.token) && (r.site || listed[r.chain + "|" + r.token]?.good || listed[r.chain + "|" + r.token]?.liquidity > 0))
        .map((r) => ({ chain: r.chain, token: r.token })), out);
      const chains = [...new Set(rows.filter((r) => r.token === NATIVE).map((r) => r.chain))], coins = await coinPrices(chains, { fetcher });
      await verdicts.save(coins);
      out.unanswered += chains.length - coins.length;
      await solanaDates(picked, sites);
      await airdrops(picked, people, sites, junk);
    } catch (e) {
      out.error = String(e.message || e).slice(0, 200);
      log("обновление Tokens:", out.error);
    }
    out.at = now();
    await schedule.finished(out).catch((e) => log("обновление Tokens, запись итога:", e.message));
  }

  function run(only) {
    if (!key || current) return false;
    state = { running: true, stage: "wallets", done: 0, total: 0 };
    current = work(only).finally(() => { current = null; state = { running: false, stage: "", done: 0, total: 0 }; });
    return true;
  }

  return {
    run,
    async tick() {
      const s = await schedule.get();
      if (!key || current || !s.every || !s.nextRun || s.nextRun > now()) return false;
      await schedule.set({ every: s.every, nextRun: nextAfter(s.nextRun, s.every, now()) });
      return run();
    },
    state: () => ({ ...state }),
    wait: () => current ?? Promise.resolve(),
  };
}

export function makeScheduleBook(sql) {
  return {
    async get() {
      const [r] = await sql`select * from baleen.token_schedule`;
      return { every: r?.every_hours ?? 0, nextRun: r?.next_run ? new Date(r.next_run).getTime() : null, last: r?.last_run ?? null };
    },
    async set({ every, nextRun }) {
      const at = nextRun ? new Date(nextRun) : null;
      await sql`insert into baleen.token_schedule (every_hours, next_run) values (${every}, ${at})
        on conflict (id) do update set every_hours = excluded.every_hours, next_run = excluded.next_run`;
    },
    async finished(last) { await sql`update baleen.token_schedule set last_run = ${sql.json(last)}`; },
  };
}

/** Без Postgres: в памяти процесса, расписание выключено. */
export function makeMemoryScheduleBook() {
  let s = { every: 0, nextRun: null, last: null };
  return {
    async get() { return { ...s }; },
    async set({ every, nextRun }) { s = { ...s, every, nextRun: nextRun || null }; },
    async finished(last) { s = { ...s, last }; },
  };
}
