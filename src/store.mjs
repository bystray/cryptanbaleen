// Минимальное хранилище «второй базы» для среза: SQLite (node:sqlite). В проекте это будет отдельный Postgres.
import { DatabaseSync } from "node:sqlite";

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
    savePositions(token, rows, block) {
      atomic(() => {
        for (const p of rows) {
          const lots = JSON.stringify(p.lots.map((l) => [+l.amt.toPrecision(15), l.px ? +l.px.toPrecision(10) : null, l.at.toISOString(), l.inherited ? 1 : 0]));
          put.run(token, p.wallet, p.balance, p.remaining, p.priced_amount, p.unpriced_amount, p.cost_usd, p.entry_usd,
            p.entry_at ? p.entry_at.toISOString() : null, p.realized_usd, p.realized_unknown ?? 0, p.peak ?? 0, p.buys ?? 0, JSON.stringify(p.acts ?? []), JSON.stringify(p.trades ?? []), p.ntr ?? 0, p.status, lots, block, new Date().toISOString());
        }
        db.prepare("insert or replace into token_cursor values (?,?,?)").run(token, block, new Date().toISOString());
      });
    },
    loadPositions(token) {
      return db.prepare("select * from position where token = ?").all(token);
    },
    saveLinks(token, links) {
      const put = db.prepare("insert or replace into link values (?,?,?,?,?,?,?)");
      atomic(() => {
        for (const [k, [tok, n, first, last]] of links) { const [s, d] = k.split("|"); put.run(token, s, d, tok, n, first, last); }
      });
    },
    loadLinks(token) {
      const m = new Map();
      for (const r of db.prepare("select * from link where token = ?").all(token)) m.set(r.src + "|" + r.dst, [r.tokens, r.n, r.first_sec, r.last_sec]);
      return m;
    },
    linksOf(token, wallet) {
      return db.prepare("select src, dst, tokens, n, first_sec, last_sec from link where token = ? and (src = ? or dst = ?)").all(token, wallet, wallet);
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
