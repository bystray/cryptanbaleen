// Хранилище расчёта в Postgres (self-hosted Supabase, схема baleen). Методы те же, что у src/store.mjs, но асинхронные;
// строки позиций отдаются в том же виде, что из SQLite (партии, действия и сделки — текст JSON, даты — строки ISO),
// поэтому страницы не знают, из какой базы читают. Клиент — vendor/postgres (postgres 4.2.0, без зависимостей).
//
// Подключение: BALEEN_PG_URL, например postgres://baleen_app.<tenant>:<пароль>@127.0.0.1:5432/postgres
// (пулер Supavisor в режиме сессии, слушает только 127.0.0.1). Схема создаётся migrate() из db/migrations/*.sql.
import { readdirSync, readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import postgres from "../vendor/postgres/index.js";
import { positionRecord, metaEntries } from "./store.mjs";
import { makePgJournal } from "./jobs.mjs";

const MIGRATIONS = fileURLToPath(new URL("../db/migrations/", import.meta.url));
/* bigint (номера блоков, секунды, count) — обычным числом: все значения меньше 2^53 */
const int8 = { to: 20, from: [20], serialize: (x) => String(x), parse: (x) => Number(x) };

const POSITION_COLS = ["token", "wallet", "balance", "remaining", "priced_amount", "unpriced_amount", "cost_usd", "entry_usd", "entry_at", "realized_usd",
  "realized_unknown", "peak", "buys", "acts", "trades", "ntr", "status", "lots", "computed_block", "computed_at"];
const JSON_COLS = new Set(["acts", "trades", "lots"]);
const LINK_COLS = ["token", "src", "dst", "tokens", "n", "first_sec", "last_sec"];
const iso = (d) => (d == null ? null : d instanceof Date ? d.toISOString() : String(d));
/* колонки JSON отдаются текстом, даты — строками ISO: как в SQLite */
const SELECT_POSITION = POSITION_COLS.map((c) => (JSON_COLS.has(c) ? `${c}::text as ${c}` : c)).join(", ");
const asRow = (r) => ({ ...r, entry_at: iso(r.entry_at), computed_at: iso(r.computed_at) });
const upsertSet = (cols, keys) => cols.filter((c) => !keys.includes(c)).map((c) => `${c} = excluded.${c}`).join(", ");

/** Строка каталога токенов из описания в config/tokens.json и data/tokens-admin.json. */
export function tokenRow(t) {
  const config = {};
  for (const k of ["poolId", "startBlock", "curve", "curveRange", "quotes", "historyDays", "launchDays"]) if (t[k] !== undefined) config[k] = t[k];
  return { address: t.address, key: t.key, chain: t.chain ?? "robinhood", symbol: t.symbol, name: t.name, decimals: t.decimals, supply: t.supply,
    public: t.public === true, source: t.added ? "admin" : "config", config };
}

export function openPgStore(url = process.env.BALEEN_PG_URL, { max = 4 } = {}) {
  if (!url) throw new Error("BALEEN_PG_URL is not set");
  const sql = postgres(url, { max, idle_timeout: 60, connect_timeout: 15, onnotice: () => {}, types: { int8 }, connection: { application_name: "baleen" } });

  async function putToken(tx, t) {
    const r = tokenRow(t);
    await tx`insert into baleen.tokens ${tx(r, "address", "key", "chain", "symbol", "name", "decimals", "supply", "public", "source", "config")}
      on conflict (address) do update set key = excluded.key, chain = excluded.chain, symbol = excluded.symbol, name = excluded.name, decimals = excluded.decimals,
        supply = excluded.supply, public = excluded.public, source = excluded.source, config = excluded.config, updated_at = now()`;
  }

  /**
   * Запись готовых строк одной транзакцией. positions — записи positionRecord (с computed_block и computed_at),
   * links — [[src, dst, tokens, n, first, last]], meta — [[k, v]], cursor — { block, at }. replace — стереть прежние позиции
   * и связи токена (полный пересчёт), clearMeta — ещё и служебные значения (перенос из SQLite делает точную копию).
   * Строки уходят одним параметром JSON и раскладываются json_populate_recordset: числа JS записаны кратчайшим
   * точным видом, поэтому double precision получает ровно те же значения.
   */
  async function writeState(t, { positions = [], links = [], meta = [], cursor = null, replace = false, clearMeta = false }) {
    await sql.begin(async (tx) => {
      await putToken(tx, t);
      if (replace) {
        await tx`delete from baleen.positions where token = ${t.address}`;
        await tx`delete from baleen.links where token = ${t.address}`;
        if (clearMeta) await tx`delete from baleen.token_meta where token = ${t.address}`;
      }
      if (positions.length) {
        const json = JSON.stringify(positions.map((r) => ({ ...r, token: t.address })));
        await tx.unsafe(`insert into baleen.positions (${POSITION_COLS}) select ${POSITION_COLS} from json_populate_recordset(null::baleen.positions, $1::text::json)
          on conflict (token, wallet) do update set ${upsertSet(POSITION_COLS, ["token", "wallet"])}`, [json]);
      }
      if (links.length) {
        const json = JSON.stringify(links.map(([src, dst, tokens, n, first_sec, last_sec]) => ({ token: t.address, src, dst, tokens, n, first_sec, last_sec })));
        await tx.unsafe(`insert into baleen.links (${LINK_COLS}) select ${LINK_COLS} from json_populate_recordset(null::baleen.links, $1::text::json)
          on conflict (token, src, dst) do update set ${upsertSet(LINK_COLS, ["token", "src", "dst"])}`, [json]);
      }
      if (meta.length) {
        await tx`insert into baleen.token_meta (token, k, v) select ${t.address}, key, value from jsonb_each(${JSON.stringify(Object.fromEntries(meta))}::text::jsonb)
          on conflict (token, k) do update set v = excluded.v`;
      }
      if (cursor) {
        await tx`insert into baleen.token_cursor (token, last_block, updated_at) values (${t.address}, ${cursor.block}, ${cursor.at})
          on conflict (token) do update set last_block = excluded.last_block, updated_at = excluded.updated_at`;
      }
    });
  }

  return {
    sql,
    kind: "pg",
    jobs: makePgJournal(sql), // журнал задач (src/jobs.mjs)
    writeState,
    /** То же, что saveState у SQLite: итог расчёта токена одной транзакцией. */
    async saveState(t, { rows, block, links, meta, replace = false, at = new Date().toISOString() }) {
      await writeState(t, {
        positions: rows.map((p) => positionRecord(p, block, at)),
        links: [...(links ?? new Map())].map(([k, v]) => [...k.split("|"), ...v]),
        meta: metaEntries(meta), cursor: { block, at }, replace,
      });
    },
    async loadPositions(token) {
      return (await sql.unsafe(`select ${SELECT_POSITION} from baleen.positions where token = $1 order by wallet collate "C"`, [token])).map(asRow);
    },
    async position(token, wallet) {
      const [r] = await sql.unsafe(`select ${SELECT_POSITION} from baleen.positions where token = $1 and wallet = $2`, [token, wallet]);
      return r ? asRow(r) : null;
    },
    async positionsOf(token, wallets) {
      const out = new Map();
      if (!wallets.length) return out;
      for (const r of await sql.unsafe(`select ${SELECT_POSITION} from baleen.positions where token = $1 and wallet = any($2::text[])`, [token, wallets])) out.set(r.wallet, asRow(r));
      return out;
    },
    async resultRows(token) {
      return [...await sql`select wallet, balance, remaining, peak, priced_amount, cost_usd, realized_usd from baleen.positions where token = ${token} order by wallet collate "C"`];
    },
    /* один запрос на все токены: по запросу на токен круги Залива ждали полсекунды */
    async resultRowsOf(tokens, wallets) {
      if (!tokens.length || !wallets.length) return [];
      return [...await sql.unsafe("select token, wallet, priced_amount, cost_usd, realized_usd from baleen.positions where token = any($1::text[]) and wallet = any($2::text[])", [tokens, wallets])];
    },
    async metaOf(tokens, k) {
      if (!tokens.length) return new Map();
      return new Map((await sql.unsafe("select token, v from baleen.token_meta where token = any($1::text[]) and k = $2", [tokens, k])).map((r) => [r.token, r.v]));
    },
    async holders(token) {
      const [r] = await sql`select count(*)::int as n from baleen.positions where token = ${token} and remaining > 0.001`;
      return r.n;
    },
    async loadLinks(token) {
      const m = new Map();
      for (const r of await sql`select * from baleen.links where token = ${token} order by src collate "C", dst collate "C"`) m.set(r.src + "|" + r.dst, [r.tokens, r.n, r.first_sec, r.last_sec]);
      return m;
    },
    async linksOf(token, wallet) {
      return [...await sql`select src, dst, tokens, n, first_sec, last_sec from baleen.links where token = ${token} and (src = ${wallet} or dst = ${wallet})
        order by src collate "C", dst collate "C"`];
    },
    async getMeta(token, k) {
      const [r] = await sql`select v from baleen.token_meta where token = ${token} and k = ${k}`;
      return r ? r.v : null;
    },
    async setMeta(token, k, v) {
      await sql`insert into baleen.token_meta (token, k, v) values (${token}, ${k}, ${JSON.stringify(v)}::text::jsonb) on conflict (token, k) do update set v = excluded.v`;
    },
    async cursorAt(token) {
      const [r] = await sql`select updated_at from baleen.token_cursor where token = ${token}`;
      return r ? r.updated_at.getTime() : null;
    },
    async cursor(token) {
      const [r] = await sql`select last_block from baleen.token_cursor where token = ${token}`;
      return r ? r.last_block : null;
    },
    /** Каталог токенов вслед за списком администратора (флаг «на главной», настройки пула). */
    async syncTokens(tokens) {
      await sql.begin(async (tx) => { for (const t of Object.values(tokens)) await putToken(tx, t); });
    },
    /** Применяет новые файлы db/migrations/*.sql по порядку имён, каждый в своей транзакции. */
    async migrate(dir = MIGRATIONS) {
      /* create schema if not exists требует права CREATE на базу даже для готовой схемы, а у baleen_app его нет (db/setup.sql) */
      if (!(await sql`select 1 from pg_namespace where nspname = 'baleen'`).length) await sql`create schema baleen`;
      await sql`create table if not exists baleen.schema_migrations (name text primary key, applied_at timestamptz not null default now())`;
      const done = new Set((await sql`select name from baleen.schema_migrations`).map((r) => r.name));
      const applied = [];
      for (const f of readdirSync(dir).filter((f) => f.endsWith(".sql")).sort()) {
        if (done.has(f)) continue;
        await sql.begin(async (tx) => {
          await tx.unsafe(readFileSync(dir + f, "utf8"));
          await tx`insert into baleen.schema_migrations (name) values (${f})`;
        });
        applied.push(f);
      }
      return applied;
    },
    /**
     * Настройки продукта из прежних файлов: доступ по токену (config/gate.json) — в settings и тариф holder,
     * администраторы (data/admin.json) — в users с ролью admin. Повторный запуск ничего не дублирует.
     */
    async importProduct({ gate, admins = [] }) {
      await sql.begin(async (tx) => {
        const { threshold, ...rest } = gate;
        await tx`insert into baleen.tiers (id, title, min_balance, token_slots, position) values
          ('guest', 'Guest', 0, 0, 0), ('holder', 'Holder', ${threshold}, 3, 1)
          on conflict (id) do update set min_balance = excluded.min_balance, token_slots = excluded.token_slots`;
        await tx`insert into baleen.settings (key, value) values ('gate', ${JSON.stringify(rest)}::text::jsonb) on conflict (key) do update set value = excluded.value, updated_at = now()`;
        for (const a of admins) {
          await tx`insert into baleen.users (wallet, role) values (${String(a).toLowerCase()}, 'admin') on conflict (wallet) do update set role = 'admin'`;
        }
      });
    },
    /** Настройки доступа в виде config/gate.json (порог — из тарифа holder) или null, если их ещё нет в базе. */
    async gateConfig() {
      const [s] = await sql`select value from baleen.settings where key = 'gate'`;
      const [tier] = await sql`select min_balance from baleen.tiers where id = 'holder'`;
      return s && tier ? { ...s.value, threshold: tier.min_balance } : null;
    },
    async close() { await sql.end({ timeout: 5 }); },
  };
}

/**
 * Двойная запись на время переезда: расчёт пишет в обе базы, страницы читают из read ("sqlite" или "pg").
 * Сначала пишется база, из которой читают; сбой второй записи не роняет расчёт, а запоминается, и следующая запись
 * этого токена во вторую базу идёт полной заменой — так она догоняет первую без отдельной починки.
 */
export function dualStore(lite, pg, { read = "sqlite", log = console.error } = {}) {
  const [first, second] = read === "pg" ? [pg, lite] : [lite, pg];
  const lag = new Map(); // адрес токена → текст последней ошибки записи во вторую базу
  const reads = Object.fromEntries(["loadPositions", "position", "positionsOf", "resultRows", "resultRowsOf", "metaOf", "holders", "loadLinks", "linksOf", "getMeta", "cursorAt", "cursor"]
    .map((m) => [m, (...a) => first[m](...a)]));
  return {
    ...reads,
    kind: "dual-" + read,
    lite, pg, lag,
    async saveState(t, s) {
      const state = { ...s, at: s.at ?? new Date().toISOString() };
      await first.saveState(t, state);
      try {
        await second.saveState(t, { ...state, replace: state.replace || lag.has(t.address) });
        lag.delete(t.address);
      } catch (e) {
        lag.set(t.address, String(e.message || e));
        log(JSON.stringify({ mirror: second === pg ? "pg" : "sqlite", token: t.address, error: lag.get(t.address) }));
      }
    },
    async setMeta(token, k, v) { await first.setMeta(token, k, v); try { await second.setMeta(token, k, v); } catch (e) { log(String(e.message || e)); } },
    async syncTokens(tokens) { try { await pg.syncTokens(tokens); } catch (e) { log(String(e.message || e)); } },
    gateConfig: read === "pg" ? () => pg.gateConfig() : undefined,
    jobs: pg.jobs,
    async close() { lite.close(); await pg.close(); },
  };
}
