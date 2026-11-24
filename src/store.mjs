// Минимальное хранилище «второй базы» для среза: SQLite (node:sqlite). В проекте это будет отдельный Postgres.
import { DatabaseSync } from "node:sqlite";

export function openStore(path) {
  const db = new DatabaseSync(path);
  db.exec(`
    create table if not exists token_cursor (token text primary key, last_block integer not null, updated_at text not null);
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
  return {
    db,
    savePositions(token, rows, block) {
      db.exec("begin");
      for (const p of rows) {
        const lots = JSON.stringify(p.lots.map((l) => [+l.amt.toPrecision(15), l.px ? +l.px.toPrecision(10) : null, l.at.toISOString(), l.inherited ? 1 : 0]));
        put.run(token, p.wallet, p.balance, p.remaining, p.priced_amount, p.unpriced_amount, p.cost_usd, p.entry_usd,
          p.entry_at ? p.entry_at.toISOString() : null, p.realized_usd, p.realized_unknown ?? 0, p.peak ?? 0, p.buys ?? 0, JSON.stringify(p.acts ?? []), JSON.stringify(p.trades ?? []), p.ntr ?? 0, p.status, lots, block, new Date().toISOString());
      }
      db.prepare("insert or replace into token_cursor values (?,?,?)").run(token, block, new Date().toISOString());
      db.exec("commit");
    },
    loadPositions(token) {
      return db.prepare("select * from position where token = ?").all(token);
    },
    setMeta(token, k, v) { db.prepare("insert or replace into meta values (?,?,?)").run(token, k, JSON.stringify(v)); },
    getMeta(token, k) { const r = db.prepare("select v from meta where token = ? and k = ?").get(token, k); return r ? JSON.parse(r.v) : null; },
    cursor(token) {
      const r = db.prepare("select last_block from token_cursor where token = ?").get(token);
      return r ? r.last_block : null;
    },
  };
}
