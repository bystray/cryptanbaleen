// Избранные токены: звёздочка в выборе токена. Вошедшему список хранит сервер (baleen.user_favorites) за его кошельком входа,
// без входа страница держит его в браузере, как «Мои кошельки».
import { readJson } from "./gate.mjs";

export const MAX_FAVORITES = 100;
const KEY = /^[A-Za-z0-9._:-]{1,80}$/;

/** Ключи токенов без повторов и в прежнем порядке; неверные отбрасываются. */
export function cleanFavorites(input) {
  if (!Array.isArray(input)) throw Object.assign(new Error("a list of token keys expected"), { code: 400 });
  const out = [];
  for (const x of input) { const k = String(x ?? "").trim(); if (KEY.test(k) && !out.includes(k)) out.push(k); }
  if (out.length > MAX_FAVORITES) throw Object.assign(new Error(`no more than ${MAX_FAVORITES} favourites`), { code: 400 });
  return out;
}

/** Списки в Postgres; строка в users заводится при первом сохранении. */
export function makeFavoriteBook(sql) {
  return {
    kind: "pg",
    async list(owner) {
      return (await sql`select f.key from baleen.user_favorites f join baleen.users u on u.id = f.user_id
        where u.wallet = ${owner} order by f.position, f.created_at`).map((r) => r.key);
    },
    async save(owner, keys) {
      await sql.begin(async (tx) => {
        const [u] = await tx`insert into baleen.users (wallet, last_seen_at) values (${owner}, now())
          on conflict (wallet) do update set last_seen_at = now() returning id`;
        await tx`delete from baleen.user_favorites where user_id = ${u.id}`;
        if (keys.length) await tx`insert into baleen.user_favorites ${tx(keys.map((key, i) => ({ user_id: u.id, key, position: i })), "user_id", "key", "position")}`;
      });
    },
  };
}

/** Без Postgres: в памяти процесса, до перезапуска. */
export function makeMemoryFavoriteBook() {
  const m = new Map();
  return { kind: "memory", async list(owner) { return [...(m.get(owner) ?? [])]; }, async save(owner, keys) { m.set(owner, [...keys]); } };
}

/** /api/me/favorites: GET — ключи вошедшего, PUT — заменить целиком. Без входа 401: страница хранит избранное в браузере. */
export async function handleFavorites(req, res, u, { session, book }, json) {
  if (u.pathname !== "/api/me/favorites") return false;
  const owner = session(req);
  if (!owner) return json(res, 401, { error: "sign in with a wallet to store favourites on the server" }), true;
  try {
    if (req.method === "GET") return json(res, 200, { address: owner, keys: await book.list(owner) }), true;
    if (req.method === "PUT" || req.method === "POST") {
      const keys = cleanFavorites((await readJson(req, 16_384)).keys);
      await book.save(owner, keys);
      return json(res, 200, { address: owner, keys }), true;
    }
    return json(res, 405, { error: "GET or PUT required" }), true;
  } catch (e) {
    return json(res, e.code || 500, { error: String(e.message || e) }), true;
  }
}
