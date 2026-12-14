// Хранилище расчёта в SQLite (node:sqlite). Postgres с тем же набором методов — src/pg-store.mjs.
// Методы чтения здесь синхронные, у Postgres — асинхронные; вызывающий код всегда пишет await.
import { DatabaseSync } from "node:sqlite";

/** Колонки позиции в виде записи: партии, действия и сделки — массивы, даты — строки ISO. */
export function positionRecord(p, block, at) {
  return {
    wallet: p.wallet, balance: p.balance, remaining: p.remaining, priced_amount: p.priced_amount, unpriced_amount: p.unpriced_amount, cost_usd: p.cost_usd,
    entry_usd: p.entry_usd, entry_at: p.entry_at ? p.entry_at.toISOString() : null, realized_usd: p.realized_usd, realized_unknown: p.realized_unknown ?? 0,
    peak: p.peak ?? 0, buys: p.buys ?? 0, acts: p.acts ?? [], trades: p.trades ?? [], ntr: p.ntr ?? 0, status: p.status,
    lots: p.lots.map((l) => [+l.amt.toPrecision(15), l.px ? +l.px.toPrecision(10) : null, l.at.toISOString(), l.inherited ? 1 : 0]),
    computed_block: block, computed_at: at,
  };
}

/**
 * Строки, которые отличаются от записанных в базе: при дочитке меняется горстка кошельков, остальные писать незачем.
 * rows — выгрузка exportRows, old — строки хранилища (loadPositions). Любое сомнение в равенстве — строка считается изменившейся.
 */
const SAME_COLS = ["balance", "remaining", "priced_amount", "unpriced_amount", "cost_usd", "entry_usd", "entry_at", "realized_usd", "realized_unknown", "peak", "buys", "ntr", "status"];
const SAME_JSON = ["acts", "trades", "lots"];
export function changedRows(rows, old) {
  const prev = new Map(old.map((r) => [r.wallet, r]));
  return rows.filter((p) => {
    const o = prev.get(p.wallet);
    if (!o) return true;
    const r = positionRecord(p, 0, "");
    if (SAME_COLS.some((c) => (r[c] ?? null) !== (o[c] ?? null))) return true;
    try { return SAME_JSON.some((c) => JSON.stringify(r[c]) !== JSON.stringify(JSON.parse(o[c] || "[]"))); } catch { return true; }
  });
}

/** Служебные значения токена, которые расчёт пишет вместе с позициями; пустые пропускаются. */
export const metaEntries = (meta) => Object.entries(meta ?? {}).filter(([, v]) => v !== undefined && v !== null);

export function openStore(path) {
  const db = new DatabaseSync(path);
  db.exec(`
    create table if not exists token_cursor (token text primary key, last_block integer not null, updated_at text not null);
    create table if not exists link (token text not null, src text not null, dst text not null, tokens real not null, n integer not null, first_sec integer not null, last_sec integer not null, primary key (token, src, dst));
    create index if not exists link_dst on link (token, dst);
    create table if not exists meta (token text not null, k text not null, v text not null, primary key (token, k));
    create table if not exists position (
      token text not null, wallet text not null,
      balance real not null, remaining real not null, priced_amount real not null, unpriced_amount real not null,
      cost_usd real not null, entry_usd real, entry_at text, realized_usd real not null, realized_unknown real not null default 0,
      peak real not null default 0, buys integer not null default 0, acts text not null default '[]', trades text not null default '[]', ntr integer not null default 0,
      status text not null, lots text not null, computed_block integer not null, computed_at text not null,
      primary key (token, wallet));
  `);
  const put = db.prepare("insert or replace into position values (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)");
  /* Всё внутри fn записывается целиком или не записывается вовсе. Вложенные вызовы входят во внешнюю транзакцию.
     fn только синхронная: соединение общее, ожидание внутри транзакции впустило бы в неё чужие записи. */
  let depth = 0;
  const atomic = (fn) => {
    if (depth) return fn();
    db.exec("begin");
    depth++;
    try {
      const out = fn();
      db.exec("commit");
      return out;
    } catch (e) {
      db.exec("rollback");
      throw e;
    } finally {
      depth--;
    }
  };
  return {
    db,
    atomic,
    savePositions(token, rows, block, at = new Date().toISOString()) {
      atomic(() => {
        for (const p of rows) {
          const r = positionRecord(p, block, at);
          put.run(token, r.wallet, r.balance, r.remaining, r.priced_amount, r.unpriced_amount, r.cost_usd, r.entry_usd, r.entry_at, r.realized_usd, r.realized_unknown,
            r.peak, r.buys, JSON.stringify(r.acts), JSON.stringify(r.trades), r.ntr, r.status, JSON.stringify(r.lots), block, at);
        }
        db.prepare("insert or replace into token_cursor values (?,?,?)").run(token, block, at);
      });
    },
    /**
     * Итог расчёта токена одной записью: позиции, курсор, связи и служебные значения. replace — сначала стереть
     * прежние позиции и связи (полный пересчёт). t — описание токена (здесь нужен только адрес).
     */
    saveState(t, { rows, block, links, meta, replace = false, at = new Date().toISOString() }) {
      atomic(() => {
        if (replace) { db.prepare("delete from position where token = ?").run(t.address); db.prepare("delete from link where token = ?").run(t.address); }
        this.savePositions(t.address, rows, block, at);
        this.saveLinks(t.address, links);
        for (const [k, v] of metaEntries(meta)) this.setMeta(t.address, k, v);
      });
    },
    loadPositions(token) {
      return db.prepare("select * from position where token = ? order by wallet").all(token);
    },
    position(token, wallet) {
      return db.prepare("select * from position where token = ? and wallet = ?").get(token, wallet) ?? null;
    },
    /** Позиции нескольких кошельков: адрес → строка. */
    positionsOf(token, wallets) {
      const q = db.prepare("select * from position where token = ? and wallet = ?"), out = new Map();
      for (const w of wallets) { const r = q.get(token, w); if (r) out.set(w, r); }
      return out;
    },
    /** Только то, из чего складывается итог кошелька (totalOf) и его порог: без сделок и партий, они тяжёлые. */
    resultRows(token) {
      return db.prepare("select wallet, balance, remaining, peak, priced_amount, cost_usd, realized_usd from position where token = ? order by wallet").all(token);
    },
    /** То же по нескольким токенам сразу: строки с колонкой token. */
    resultRowsOf(tokens, wallets) {
      const q = db.prepare("select token, wallet, priced_amount, cost_usd, realized_usd from position where token = ? and wallet = ?"), out = [];
      for (const t of tokens) for (const w of wallets) { const r = q.get(t, w); if (r) out.push(r); }
      return out;
    },
    /** Одно служебное значение у нескольких токенов: токен → значение; у кого его нет, того нет и в ответе. */
    metaOf(tokens, k) {
      const out = new Map();
      for (const t of tokens) { const v = this.getMeta(t, k); if (v != null) out.set(t, v); }
      return out;
    },
    holders(token) {
      return db.prepare("select count(*) n from position where token = ? and remaining > 0.001").get(token).n;
    },
    close() { db.close(); },
    saveLinks(token, links) {
      const put = db.prepare("insert or replace into link values (?,?,?,?,?,?,?)");
      atomic(() => {
        for (const [k, [tok, n, first, last]] of links) { const [s, d] = k.split("|"); put.run(token, s, d, tok, n, first, last); }
      });
    },
    loadLinks(token) {
      const m = new Map();
      for (const r of db.prepare("select * from link where token = ? order by src, dst").all(token)) m.set(r.src + "|" + r.dst, [r.tokens, r.n, r.first_sec, r.last_sec]);
      return m;
    },
    linksOf(token, wallet) {
      return db.prepare("select src, dst, tokens, n, first_sec, last_sec from link where token = ? and (src = ? or dst = ?) order by src, dst").all(token, wallet, wallet);
    },
    setMeta(token, k, v) { db.prepare("insert or replace into meta values (?,?,?)").run(token, k, JSON.stringify(v)); },
    getMeta(token, k) { const r = db.prepare("select v from meta where token = ? and k = ?").get(token, k); return r ? JSON.parse(r.v) : null; },
    /** Когда последний раз успешно записан расчёт токена, мс. */
    cursorAt(token) {
      const r = db.prepare("select updated_at from token_cursor where token = ?").get(token);
      return r ? Date.parse(r.updated_at) : null;
    },
    cursor(token) {
      const r = db.prepare("select last_block from token_cursor where token = ?").get(token);
      return r ? r.last_block : null;
    },
  };
}
