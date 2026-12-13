// Что кошелёк держит в сети: все токены, не только заведённые на сайте. Раздел Tokens на /admin/wallets, только администратору.
// Источник — Alchemy Portfolio API (tokens by address): остатки с названиями на Robinhood, Elysium и Solana, по 100 на страницу.
// Вместе с токенами приходит остаток монеты сети. Последний удачный ответ по кошельку хранится: при сбое видны прежние данные и текст ошибки.
import { readJson } from "./gate.mjs";
import { sameSite } from "./admin.mjs";
import { NATIVE, offsiteRows } from "../server/public/tokens-core.js";

const NETWORKS = { evm: ["robinhood-mainnet", "elysium-mainnet"], solana: ["solana-mainnet"] };
const CHAIN_OF = { "robinhood-mainnet": "robinhood", "elysium-mainnet": "elysium", "solana-mainnet": "solana" };
const COINS = { robinhood: ["ETH", "Ether"], elysium: ["HYPE", "HYPE"], solana: ["SOL", "Solana"] };
const COIN_DECIMALS = { robinhood: 18, elysium: 18, solana: 9 };
const MAX_PAGES = 150; // 15 000 токенов на кошелёк (около 40 с): у активных адресов тысячи раздач мусора, нужные токены не должны теряться за ними
const TRIES = 4;

const fail = (code, message) => Object.assign(new Error(message), { code });
const clean = (s, max) => String(s ?? "").replace(/[\u0000-\u001f\u007f\u202a-\u202e\u2066-\u2069]/g, "").trim().slice(0, max);

/** Целое в минимальных единицах («0x…» или десятичная строка) → десятичная строка количества; null, если не разобрать. */
export function amountOf(raw, decimals) {
  let v;
  try { v = BigInt(raw); } catch { return null; }
  if (decimals == null || decimals === "") return null;
  const d = Number(decimals);
  if (!Number.isInteger(d) || d < 0 || d > 36) return null;
  const s = v.toString().padStart(d + 1, "0"), head = s.slice(0, s.length - d), tail = s.slice(s.length - d).replace(/0+$/, "");
  return tail ? head + "." + tail : head;
}

/** Строки ответа Alchemy → токены кошелька: без нулей; монета сети — токеном «native», счета Solana одного токена складываются. */
export function parseTokens(rows) {
  const by = new Map();
  for (const r of rows) {
    const chain = CHAIN_OF[r.network];
    if (!chain) continue;
    const coin = !r.tokenAddress;
    let raw;
    try { raw = BigInt(r.tokenBalance); } catch { continue; }
    if (raw <= 0n) continue;
    const token = coin ? NATIVE : chain === "solana" ? r.tokenAddress : r.tokenAddress.toLowerCase(), key = chain + "|" + token;
    const m = coin ? { symbol: COINS[chain][0], name: COINS[chain][1], decimals: COIN_DECIMALS[chain] } : r.tokenMetadata ?? {};
    const prev = by.get(key);
    if (prev) { if (!coin) prev.raw += raw; continue; } // монета на кошельке одна: повтор на другой странице не складывается
    by.set(key, { chain, token, symbol: clean(m.symbol, 32), name: clean(m.name, 80), decimals: m.decimals ?? null, raw });
  }
  return [...by.values()].map(({ raw, decimals, ...t }) => ({ ...t, amount: amountOf(raw, decimals) }));
}

/** Все токены одного кошелька. Отказ «слишком часто» и сбой сервера повторяются с паузой; ключ в текст ошибки не попадает. */
export async function fetchHoldings(wallet, { key, fetcher = fetch, sleep = (ms) => new Promise((r) => setTimeout(r, ms)) }) {
  const url = `https://api.g.alchemy.com/data/v1/${key}/assets/tokens/by-address`;
  const networks = NETWORKS[wallet.startsWith("0x") ? "evm" : "solana"], rows = [];
  let pageKey;
  for (let page = 0; page < MAX_PAGES; page++) {
    let body;
    for (let i = 1; ; i++) {
      let res = null;
      try {
        res = await fetcher(url, { method: "POST", headers: { "content-type": "application/json" }, signal: AbortSignal.timeout(30_000),
          body: JSON.stringify({ addresses: [{ address: wallet, networks }], withMetadata: true, withPrices: false, includeNativeTokens: true, ...(pageKey ? { pageKey } : {}) }) });
      } catch { /* сеть или время ожидания — повторить */ }
      if (res?.ok) { body = await res.json(); break; }
      const again = !res || res.status === 429 || res.status >= 500;
      if (!again || i >= TRIES) throw fail(502, res ? "Alchemy answered " + res.status : "Alchemy did not answer");
      await sleep(Number(res?.headers?.get("retry-after")) * 1000 || i * 1500);
    }
    const data = body.data ?? body, err = data.error ?? body.error;
    if (err || !Array.isArray(data.tokens)) throw fail(502, "Alchemy returned an error" + (err?.message ? ": " + clean(err.message, 120) : ""));
    /* ошибка по отдельной сети внутри ответа: неполный список не должен заменить прежний */
    const bad = data.tokens.find((t) => t.error);
    if (bad) throw fail(502, "Alchemy failed on " + (CHAIN_OF[bad.network] ?? "a network") + ": " + clean(bad.error?.message ?? bad.error, 120));
    rows.push(...data.tokens);
    pageKey = data.pageKey;
    if (!pageKey) return { tokens: parseTokens(rows), truncated: false };
  }
  return { tokens: parseTokens(rows), truncated: true };
}

/** Снимки в Postgres: строка на кошелёк. */
export function makeHoldingBook(sql) {
  const view = (r) => ({ at: r.fetched_at ? new Date(r.fetched_at).getTime() : null, tokens: r.tokens ?? [], truncated: !!r.truncated, error: r.error || null });
  return {
    async list(wallets) {
      if (!wallets.length) return {};
      const rows = await sql`select * from baleen.wallet_holdings where wallet in ${sql(wallets)}`;
      return Object.fromEntries(rows.map((r) => [r.wallet, view(r)]));
    },
    async save(wallet, { tokens, truncated }) {
      const [r] = await sql`insert into baleen.wallet_holdings (wallet, tokens, truncated, fetched_at, error) values (${wallet}, ${sql.json(tokens)}, ${truncated}, now(), '')
        on conflict (wallet) do update set tokens = excluded.tokens, truncated = excluded.truncated, fetched_at = now(), error = '' returning *`;
      return view(r);
    },
    /** Дописать даты в уже сохранённые токены: время снимка не меняется. */
    async dates(wallet, tokens) { await sql`update baleen.wallet_holdings set tokens = ${sql.json(tokens)} where wallet = ${wallet}`; },
    async failed(wallet, error) {
      const [r] = await sql`insert into baleen.wallet_holdings (wallet, error) values (${wallet}, ${error})
        on conflict (wallet) do update set error = excluded.error returning *`;
      return view(r);
    },
  };
}

/** Без Postgres: в памяти процесса. */
export function makeMemoryHoldingBook() {
  const by = new Map();
  return {
    async list(wallets) { return Object.fromEntries(wallets.filter((w) => by.has(w)).map((w) => [w, by.get(w)])); },
    async save(wallet, { tokens, truncated }) { const v = { at: Date.now(), tokens, truncated, error: null }; by.set(wallet, v); return v; },
    async dates(wallet, tokens) { if (by.has(wallet)) by.set(wallet, { ...by.get(wallet), tokens }); },
    async failed(wallet, error) { const v = { at: null, tokens: [], truncated: false, ...by.get(wallet), error }; by.set(wallet, v); return v; },
  };
}

/** { chain, token } из запроса: знакомая сеть и адрес её вида; иначе null. */
function tokenRef(t) {
  const chain = t?.chain, a = String(t?.token ?? "");
  if (chain === "solana") return /^[1-9A-HJ-NP-Za-km-z]{32,44}$/.test(a) ? { chain, token: a } : null;
  return (chain === "robinhood" || chain === "elysium") && /^0x[0-9a-fA-F]{40}$/.test(a) ? { chain, token: a.toLowerCase() } : null;
}

/** Токены сайта по сети и адресу: по ним строка получает ссылку на Залив и долю эмиссии. */
export function siteTokens(tokens, { slices = false } = {}) {
  const out = {};
  for (const [key, t] of Object.entries(tokens)) {
    if (t.launchDays && !slices) continue;
    const chain = t.chain ?? "robinhood", address = chain === "solana" ? t.address : t.address.toLowerCase();
    out[chain + "|" + address] = { key, symbol: t.symbol, supply: t.supply ?? null };
  }
  return out;
}

/** Кошельки с меткой, кроме бирж и служб (локеры, пулы): там тысячи чужих токенов. */
export function markedWallets(labels) {
  const service = new Set(labels.filter((l) => l.category === "service").map((l) => l.wallet));
  return [...new Set(labels.map((l) => l.wallet))].filter((w) => !service.has(w));
}

/** Из сохранённого, без запросов в сеть. Люди — по тем меткам, что видит вошедший: те же, чьими глазами он может смотреть. */
async function offsiteView(viewed, me, { labels, holdings, verdicts, tokens }) {
  const { own, shared } = await labels.list(me), mine = [...own, ...shared];
  const stored = await holdings.list(markedWallets(mine)), marks = await verdicts.list();
  /* срезы с запуска на сайте тоже есть: хоть в ряду позиций их нет, «вне сайта» им не место */
  const rows = offsiteRows(mine, stored, siteTokens(tokens(), { slices: true }), marks, viewed);
  const times = viewed.map((w) => stored[w]?.at).filter(Boolean);
  return { at: times.length ? Math.min(...times) : null, loaded: times.length, wallets: viewed.length,
    tokens: rows.map((r) => ({ ...r, image: marks[r.chain + "|" + r.token]?.image ?? "" })) };
}

/**
 * /api/admin/holdings: GET — остатки, токены сайта, вердикты, расписание и ход обновления (?status=1 — только два последних).
 * GET ?offsite=адрес,адрес — позиции этих кошельков вне сайта для ряда «Not on site» в режиме «смотреть как».
 * POST { run: true } — обновить всё сейчас (с wallets: [адреса] — только эти), { schedule: { every, nextRun } } — расписание, { mark: { chain, token, good } } —
 * решение администратора. Только администратору. key — ключ Alchemy, без него обновление отвечает 503.
 * own(адрес вошедшего) — его кошельки из My wallets: приходят в mine и видны только ему.
 */
export async function handleHoldings(req, res, u, { session, isAdmin, labels, holdings, verdicts, schedule, job, tokens, key, every, own = async () => [] }, json) {
  if (u.pathname !== "/api/admin/holdings") return false;
  const me = session(req);
  if (!me) return json(res, 401, { error: "sign in with the admin wallet" }), true;
  if (!isAdmin(req)) return json(res, 403, { error: "wallet " + me + " is not an admin" }), true;
  try {
    if (req.method === "GET") {
      const offsite = u.searchParams.get("offsite");
      if (offsite) return json(res, 200, await offsiteView(offsite.split(",").slice(0, 20), me, { labels, holdings, verdicts, tokens })), true;
      const status = { job: job.state(), schedule: await schedule.get() };
      if (u.searchParams.get("status")) return json(res, 200, status), true;
      const mine = (await own(me)).map((w) => w.wallet);
      return json(res, 200, { ...status, configured: !!key, mine, wallets: await holdings.list([...new Set([...markedWallets(await labels.all()), ...mine])]), sites: siteTokens(tokens()), verdicts: await verdicts.list() }), true;
    }
    if (req.method !== "POST") return json(res, 405, { error: "GET or POST required" }), true;
    if (!sameSite(req)) return json(res, 403, { error: "request not from this site" }), true;
    const body = await readJson(req, 65_536);
    if (body.run) {
      if (!key) throw fail(503, "the Alchemy key is not set on the server");
      const only = body.wallets;
      if (only !== undefined && !(Array.isArray(only) && only.length && only.every((w) => typeof w === "string"))) throw fail(400, "a list of wallets expected");
      job.run(only);
      return json(res, 200, { job: job.state() }), true;
    }
    if (body.schedule) {
      const hours = body.schedule.every, at = hours ? body.schedule.nextRun : null;
      if (!every.includes(hours) || (hours && !(at > Date.now() - 3600_000 && at < Date.now() + 8 * 86400_000))) throw fail(400, "unknown period or time of the next update");
      await schedule.set({ every: hours, nextRun: at });
      return json(res, 200, { schedule: await schedule.get() }), true;
    }
    if (body.mark) {
      const t = tokenRef(body.mark);
      if (!t || typeof body.mark.good !== "boolean") throw fail(400, "a token and good: true or false expected");
      return json(res, 200, { verdicts: await verdicts.mark({ ...t, good: body.mark.good }) }), true;
    }
    throw fail(400, "run, schedule or mark expected");
  } catch (e) {
    return json(res, e.code >= 400 && e.code < 600 ? e.code : 500, { error: String(e.message || e) }), true;
  }
}
