// «Мои кошельки»: публичные адреса, которые пользователь отмечает как свои, чтобы видеть себя в Заливе.
// Подпись не нужна: адрес только подсвечивает фигуры и складывает позиции, прав на кошелёк он не даёт.
// Список вошедшего хранится в Postgres (baleen.user_wallets) за его кошельком входа и виден только ему;
// без входа страница держит список в браузере и спрашивает позиции по адресам из запроса (/api/mine).
import { readJson } from "./gate.mjs";
import { loadConfig, normAddr } from "./service.mjs";
import { sumResult } from "./return-pct.mjs";

export const MAX_WALLETS = 20;
const LABEL_MAX = 40;
const EVM = /^0x[0-9a-fA-F]{40}$/;
const SOLANA = /^[1-9A-HJ-NP-Za-km-z]{32,44}$/;

/** Адрес EVM (в нижнем регистре) или Solana (как есть); null — не адрес. */
export function parseWallet(s) {
  const a = String(s ?? "").trim();
  if (EVM.test(a)) return { wallet: a.toLowerCase(), chain: "evm" };
  if (SOLANA.test(a)) return { wallet: a, chain: "solana" };
  return null;
}

const cleanLabel = (s) => String(s ?? "").replace(/[\u0000-\u001f\u007f]/g, " ").replace(/\s+/g, " ").trim().slice(0, LABEL_MAX);

/** Список из запроса: [{wallet, label}] без повторов, не длиннее MAX_WALLETS. Неверные адреса — в errors. */
export function cleanList(input) {
  if (!Array.isArray(input)) throw Object.assign(new Error("a list of wallets expected"), { code: 400 });
  const out = [], seen = new Set(), errors = [];
  for (const x of input) {
    const raw = typeof x === "string" ? x : x?.wallet;
    const p = parseWallet(raw);
    if (!p) { errors.push(String(raw ?? "").slice(0, 60)); continue; }
    if (seen.has(p.wallet)) continue;
    seen.add(p.wallet);
    out.push({ wallet: p.wallet, label: cleanLabel(typeof x === "string" ? "" : x?.label) });
  }
  if (out.length > MAX_WALLETS) throw Object.assign(new Error(`no more than ${MAX_WALLETS} wallets`), { code: 400 });
  return { wallets: out, errors };
}

/** Списки в Postgres: владелец — пользователь с кошельком входа, строка в users заводится при первом сохранении. */
export function makeWalletBook(sql) {
  return {
    kind: "pg",
    async list(owner) {
      return [...await sql`select w.wallet, w.label from baleen.user_wallets w join baleen.users u on u.id = w.user_id
        where u.wallet = ${owner} order by w.position, w.created_at`];
    },
    async save(owner, wallets) {
      await sql.begin(async (tx) => {
        const [u] = await tx`insert into baleen.users (wallet, last_seen_at) values (${owner}, now())
          on conflict (wallet) do update set last_seen_at = now() returning id`;
        await tx`delete from baleen.user_wallets where user_id = ${u.id}`;
        if (wallets.length) {
          const rows = wallets.map((w, i) => ({ user_id: u.id, wallet: w.wallet, label: w.label, position: i }));
          await tx`insert into baleen.user_wallets ${tx(rows, "user_id", "wallet", "label", "position")}`;
        }
      });
    },
  };
}

/** Без Postgres (SQLite и тесты): списки в памяти процесса, до перезапуска. */
export function makeMemoryBook() {
  const m = new Map();
  return {
    kind: "memory",
    async list(owner) { return (m.get(owner) ?? []).map((w) => ({ ...w })); },
    async save(owner, wallets) { m.set(owner, wallets.map((w) => ({ ...w }))); },
  };
}

/**
 * /api/me/wallets: GET — список вошедшего, PUT — заменить целиком. Без входа 401: страница тогда хранит список в браузере.
 * session(req) — адрес вошедшего или null (src/gate.mjs).
 */
export async function handleMyWallets(req, res, u, { session, book }, json) {
  if (u.pathname !== "/api/me/wallets") return false;
  const owner = session(req);
  if (!owner) return json(res, 401, { error: "sign in with a wallet to store the list on the server" }), true;
  try {
    if (req.method === "GET") return json(res, 200, { address: owner, max: MAX_WALLETS, wallets: await book.list(owner) }), true;
    if (req.method === "PUT" || req.method === "POST") {
      const body = await readJson(req, 16_384);
      const { wallets, errors } = cleanList(body.wallets);
      await book.save(owner, wallets);
      return json(res, 200, { address: owner, max: MAX_WALLETS, wallets, errors }), true;
    }
    return json(res, 405, { error: "GET or PUT required" }), true;
  } catch (e) {
    return json(res, e.code || 500, { error: String(e.message || e) }), true;
  }
}

/**
 * Позиции своих кошельков в токене и их сумма: остаток, доля эмиссии, средний вход по известной цене,
 * открытая и реализованная прибыль. Адреса, которых у токена нет, приходят с found: false.
 */
export async function mineView(key, addrs, store) {
  const t = loadConfig().tokens[key];
  if (!t) return null;
  const list = [...new Set(addrs.map(normAddr).filter((a) => parseWallet(a)))].slice(0, MAX_WALLETS);
  const last = await store.getMeta(t.address, "last");
  const px = last ? last.px : null;
  const pos = await store.positionsOf(t.address, list);
  const total = { wallets: 0, remaining: 0, priced: 0, cost: 0, realized: 0, open: null, entry: null, pct: 0 };
  const wallets = list.map((wallet) => {
    const r = pos.get(wallet);
    if (!r) return { wallet, found: false };
    const open = px > 0 && r.priced_amount > 0 ? r.priced_amount * px - r.cost_usd : null;
    if (r.remaining > 0.001) total.wallets++;
    total.remaining += r.remaining; total.priced += r.priced_amount; total.cost += r.cost_usd; total.realized += r.realized_usd;
    if (open != null) total.open = (total.open ?? 0) + open;
    return { wallet, found: true, remaining: r.remaining, pct: (r.remaining / t.supply) * 100, entry: r.entry_usd, priced: r.priced_amount, cost: r.cost_usd,
      realized: r.realized_usd, open, entryAt: r.entry_at };
  });
  total.pct = (total.remaining / t.supply) * 100;
  total.entry = total.priced > 0 ? total.cost / total.priced : null;
  return { key, symbol: t.symbol, chain: t.chain ?? "robinhood", supply: t.supply, price: px, built: (await store.cursor(t.address)) != null, wallets, total };
}

/**
 * Позиция своих кошельков по токенам сайта одним ответом: { tokens: { ключ: { remaining, pct, value } }, returns: { ключ: { ret, approx, held, usd } } } — tokens только с остатком,
 * returns (доходность в процентах от вложенного, src/return-pct.mjs; usd — результат в долларах: реализованная и открытая прибыль) и по закрытым позициям.
 * value — стоимость остатка по цене сейчас (null, если цены нет). Адрес EVM ищется в токенах EVM, адрес Solana — в токенах Solana.
 * Скрытые токены входят только для администратора (hidden). По этому порядку страницы расставляют кнопки токенов.
 */
export async function mineSummary(addrs, tokens, store, { hidden = false } = {}) {
  const list = [...new Set(addrs.map((a) => parseWallet(a)?.wallet).filter(Boolean))].slice(0, MAX_WALLETS), out = {}, returns = {};
  for (const [key, t] of Object.entries(tokens)) {
    if (!(t.public || hidden)) continue;
    const solana = t.chain === "solana", ws = list.filter((w) => w.startsWith("0x") !== solana);
    if (!ws.length) continue;
    let remaining = 0;
    const rows = [...(await store.positionsOf(t.address, ws)).values()];
    for (const r of rows) remaining += r.remaining;
    const px = (await store.getMeta(t.address, "last"))?.px;
    /* доходность считается и по закрытым позициям: результат у вышедшего из токена уже определён */
    if (rows.length) { const { ret, approx, realized, open } = sumResult(rows, px); if (ret != null) returns[key] = { ret, approx, held: remaining > 0.001, usd: realized + open }; }
    if (!(remaining > 0.001)) continue;
    out[key] = { remaining, pct: (remaining / t.supply) * 100, value: px > 0 ? remaining * px : null };
  }
  return { tokens: out, returns };
}
