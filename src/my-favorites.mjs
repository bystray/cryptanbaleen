// Избранные токены (звёздочка в списке выбора токена). Вошедшему список хранит сервер (baleen.user_favorites) за его кошельком входа,
// тогда звёзды одинаковые на телефоне и компьютере; без входа страница держит их в браузере.
import { readJson } from "./gate.mjs";
import { sameSite } from "./admin.mjs";

export const MAX_FAVORITES = 50;
const KEY = /^[A-Za-z0-9_-]{1,64}$/;

/** Ключи из запроса без повторов и мусора; длиннее MAX_FAVORITES — ошибка 400. */
export function cleanKeys(input) {
  if (!Array.isArray(input)) throw Object.assign(new Error("a list of token keys expected"), { code: 400 });
  const out = [...new Set(input.map((k) => String(k ?? "").trim()).filter((k) => KEY.test(k)))];
  if (out.length > MAX_FAVORITES) throw Object.assign(new Error(`no more than ${MAX_FAVORITES} favorites`), { code: 400 });
  return out;
}

export function makeFavoriteBook(sql) {
  return {
    kind: "pg",
    async list(owner) {
      return (await sql`select f.token_key from baleen.user_favorites f join baleen.users u on u.id = f.user_id
        where u.wallet = ${owner} order by f.position, f.created_at`).map((r) => r.token_key);
    },
    async save(owner, keys) {
      await sql.begin(async (tx) => {
        const [u] = await tx`insert into baleen.users (wallet, last_seen_at) values (${owner}, now())
          on conflict (wallet) do update set last_seen_at = now() returning id`;
        await tx`delete from baleen.user_favorites where user_id = ${u.id}`;
        if (keys.length) await tx`insert into baleen.user_favorites ${tx(keys.map((k, i) => ({ user_id: u.id, token_key: k, position: i })), "user_id", "token_key", "position")}`;
      });
    },
  };
}

/** Без Postgres (тесты): в памяти процесса. */
export function makeMemoryFavorites() {
  const m = new Map();
  return { kind: "memory", async list(owner) { return [...(m.get(owner) ?? [])]; }, async save(owner, keys) { m.set(owner, [...keys]); } };
}

/** /api/me/favorites: GET — ключи вошедшего, PUT — заменить целиком. Без входа 401: страница тогда хранит звёзды в браузере. */
export async function handleMyFavorites(req, res, u, { session, book }, json) {
  if (u.pathname !== "/api/me/favorites") return false;
  const owner = session(req);
  if (!owner) return json(res, 401, { error: "sign in with a wallet to store favorites on the server" }), true;
  try {
    if (req.method === "GET") return json(res, 200, { address: owner, max: MAX_FAVORITES, keys: await book.list(owner) }), true;
    if (req.method === "PUT" || req.method === "POST") {
      if (!sameSite(req)) return json(res, 403, { error: "request not from this site" }), true;
      const keys = cleanKeys((await readJson(req, 8_192)).keys);
      await book.save(owner, keys);
      return json(res, 200, { address: owner, max: MAX_FAVORITES, keys }), true;
    }
    return json(res, 405, { error: "GET or PUT required" }), true;
  } catch (e) {
    return json(res, e.code || 500, { error: String(e.message || e) }), true;
  }
}
