// Перенос SQLite → Postgres и построчная сверка двух хранилищ (scripts/pg.mjs, тесты).
import { isDeepStrictEqual } from "node:util";

const JSON_COLS = ["acts", "trades", "lots"];

/** Адреса токенов, у которых в SQLite есть расчёт. */
export const sqliteTokens = (lite) => lite.db.prepare("select token from token_cursor order by token").all().map((r) => r.token);

/**
 * Копирует расчёт токенов из SQLite в Postgres как есть: строки позиций с их computed_block и computed_at, связи,
 * служебные значения и курсор. Каждый токен — одной транзакцией с заменой прежних строк, поэтому повтор безопасен.
 * tokens — описания из loadConfig() по адресу (нужны каталогу); токен без описания пропускается и попадает в skipped.
 */
export async function copySqliteToPg(lite, pg, tokens, { log = () => {} } = {}) {
  const byAddress = new Map(Object.values(tokens).map((t) => [t.address, t]));
  const copied = [], skipped = [];
  for (const address of sqliteTokens(lite)) {
    const t = byAddress.get(address);
    if (!t) { skipped.push(address); log(JSON.stringify({ skip: address, reason: "not in the token list" })); continue; }
    const positions = lite.loadPositions(address).map(({ token, ...r }) => {
      for (const c of JSON_COLS) r[c] = JSON.parse(r[c] || "[]");
      return r;
    });
    const links = lite.db.prepare("select src, dst, tokens, n, first_sec, last_sec from link where token = ?").all(address).map((r) => [r.src, r.dst, r.tokens, r.n, r.first_sec, r.last_sec]);
    const meta = lite.db.prepare("select k, v from meta where token = ?").all(address).map((r) => [r.k, JSON.parse(r.v)]);
    const c = lite.db.prepare("select last_block, updated_at from token_cursor where token = ?").get(address);
    await pg.writeState(t, { positions, links, meta, cursor: { block: c.last_block, at: c.updated_at }, replace: true, clearMeta: true });
    copied.push({ key: t.key, address, positions: positions.length, links: links.length, meta: meta.length, block: c.last_block });
    log(JSON.stringify(copied.at(-1)));
  }
  return { copied, skipped };
}

const metaKeys = async (store, token) => store.kind === "pg"
  ? (await store.sql`select k from baleen.token_meta where token = ${token} order by k`).map((r) => r.k)
  : store.db.prepare("select k from meta where token = ? order by k").all(token).map((r) => r.k);

/** Строка позиции для сравнения: JSON-колонки разобраны (текст jsonb и SQLite записан по-разному, значения те же). */
const norm = (r) => { const o = { ...r }; for (const c of JSON_COLS) o[c] = JSON.parse(o[c] || "[]"); return o; };

/**
 * Сверка двух хранилищ по токенам: курсор, позиции (каждая колонка, числа — точно), связи, служебные значения.
 * Возвращает { ok, tokens: [{ address, problems: [...] }] }; в problems не больше limit примеров на токен.
 */
export async function compareStores(a, b, addresses, { limit = 10 } = {}) {
  const out = [];
  for (const address of addresses) {
    const problems = [];
    const add = (p) => { if (problems.length < limit) problems.push(p); else problems.more = (problems.more ?? 0) + 1; };
    const [ca, cb] = [await a.cursor(address), await b.cursor(address)];
    if (ca !== cb) add({ what: "cursor", a: ca, b: cb });
    const [ta, tb] = [await a.cursorAt(address), await b.cursorAt(address)];
    if (ta !== tb) add({ what: "cursorAt", a: ta, b: tb });
    const pa = new Map((await a.loadPositions(address)).map((r) => [r.wallet, norm(r)]));
    const pb = new Map((await b.loadPositions(address)).map((r) => [r.wallet, norm(r)]));
    if (pa.size !== pb.size) add({ what: "positions", a: pa.size, b: pb.size });
    for (const [w, ra] of pa) {
      const rb = pb.get(w);
      if (!rb) { add({ what: "position missing in b", wallet: w }); continue; }
      for (const k of Object.keys(ra)) if (!isDeepStrictEqual(ra[k], rb[k])) add({ what: "position", wallet: w, column: k, a: ra[k], b: rb[k] });
    }
    for (const w of pb.keys()) if (!pa.has(w)) add({ what: "position missing in a", wallet: w });
    const [la, lb] = [await a.loadLinks(address), await b.loadLinks(address)];
    if (!isDeepStrictEqual([...la], [...lb])) add({ what: "links", a: la.size, b: lb.size });
    const [ka, kb] = [await metaKeys(a, address), await metaKeys(b, address)];
    if (!isDeepStrictEqual(ka, kb)) add({ what: "meta keys", a: ka, b: kb });
    for (const k of ka) if (!isDeepStrictEqual(await a.getMeta(address, k), await b.getMeta(address, k))) add({ what: "meta", key: k });
    out.push({ address, positions: pa.size, problems });
  }
  return { ok: out.every((t) => !t.problems.length), tokens: out };
}
