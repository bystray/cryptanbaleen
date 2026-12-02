// Метки кошельков. Каждый вошедший ведёт личные метки и видит только их; открытой метку делает только администратор,
// видят открытые вошедшие. Метка: название (обязательно), категория, заметка, токен (или все токены) и ссылка-основание.
// Хранение: Postgres (baleen.user_labels), без него — память процесса. Владелец — кошелёк входа.
import { readJson } from "./gate.mjs";
import { parseWallet } from "./my-wallets.mjs";
import { shownLabel } from "../server/public/labels-core.js";

export const CATEGORIES = ["mine", "friend", "team", "bot", "service", "suspect", "profile", "other"];
export const MAX_LABELS = 20;
export const MAX_LABELS_ADMIN = 500;
const NAME_MAX = 40, NOTE_MAX = 500, LINK_MAX = 300;

const fail = (code, message) => Object.assign(new Error(message), { code });
const oneLine = (s) => String(s ?? "").replace(/[\u0000-\u001f\u007f]/g, " ").replace(/\s+/g, " ").trim();
const multiLine = (s) => String(s ?? "").replace(/\r\n?/g, "\n").replace(/[\u0000-\u0009\u000b-\u001f\u007f]/g, "").replace(/\n{3,}/g, "\n\n").trim();

/** Только https без логина и пароля; пустая ссылка допустима. */
export function cleanLink(s) {
  const v = String(s ?? "").trim();
  if (!v) return "";
  let u;
  try { u = new URL(v); } catch { throw fail(400, "ссылка должна быть адресом https://…"); }
  if (u.protocol !== "https:" || u.username || u.password) throw fail(400, "ссылка должна быть адресом https://… без логина и пароля");
  if (u.href.length > LINK_MAX) throw fail(400, `ссылка длиннее ${LINK_MAX} знаков`);
  return u.href;
}

/**
 * Метка из запроса → запись или ошибка с кодом. tokens — токены сайта (ключ → описание), admin — вошёл ли администратор.
 * Открытой метку делает только администратор; «Мой» открытым не бывает; «Подозрительный» открывается только со ссылкой-основанием.
 */
export function cleanLabel(input, { tokens, admin = false }) {
  const w = parseWallet(input?.wallet);
  if (!w) throw fail(400, "неверный адрес кошелька");
  const token = input?.token ? String(input.token) : null;
  if (token && !Object.hasOwn(tokens, token)) throw fail(400, "нет такого токена");
  const name = oneLine(input?.name);
  if (!name) throw fail(400, "введите название метки");
  if (name.length > NAME_MAX) throw fail(400, `название длиннее ${NAME_MAX} знаков`);
  const category = input?.category ? String(input.category) : "other";
  if (!CATEGORIES.includes(category)) throw fail(400, "неизвестная категория");
  const note = multiLine(input?.note);
  if (note.length > NOTE_MAX) throw fail(400, `заметка длиннее ${NOTE_MAX} знаков`);
  const link = cleanLink(input?.link);
  const open = input?.public === true;
  if (open && !admin) throw fail(403, "открывать метки для других может только администратор");
  if (open && category === "mine") throw fail(400, "свой кошелёк открытым не делается");
  if (open && category === "suspect" && !link) throw fail(400, "для открытой метки «Подозрительный» нужна ссылка-основание");
  if (open && category === "profile" && !link) throw fail(400, "для открытой метки «Профиль в соцсети» нужна ссылка на профиль");
  return { wallet: w.wallet, token, name, category, note, link, public: open };
}

const view = (r) => ({ wallet: r.wallet, token: r.token_key ?? r.token ?? null, name: r.name, category: r.category, note: r.note, link: r.link, public: !!r.public,
  updatedAt: r.updated_at instanceof Date ? r.updated_at.toISOString() : r.updated_at });

/** Метки в Postgres. Владелец — пользователь с кошельком входа, строка в users заводится при первом сохранении. */
export function makeLabelBook(sql) {
  return {
    kind: "pg",
    async list(owner) {
      const own = await sql`select l.* from baleen.user_labels l join baleen.users u on u.id = l.user_id where u.wallet = ${owner} order by l.updated_at desc`;
      const shared = await sql`select l.* from baleen.user_labels l left join baleen.users u on u.id = l.user_id
        where l.public and u.wallet is distinct from ${owner} order by l.updated_at desc`;
      return { own: own.map(view), shared: shared.map(view) };
    },
    async save(owner, label, { max }) {
      try {
        return await sql.begin(async (tx) => {
          const [u] = await tx`insert into baleen.users (wallet, last_seen_at) values (${owner}, now()) on conflict (wallet) do update set last_seen_at = now() returning id`;
          const [same] = await tx`select id from baleen.user_labels where user_id = ${u.id} and wallet = ${label.wallet} and coalesce(token_key, '') = ${label.token ?? ""}`;
          if (!same && (await tx`select count(*)::int n from baleen.user_labels where user_id = ${u.id}`)[0].n >= max) throw fail(400, `не больше ${max} меток`);
          const [r] = same
            ? await tx`update baleen.user_labels set name = ${label.name}, category = ${label.category}, note = ${label.note}, link = ${label.link}, public = ${label.public}, updated_at = now() where id = ${same.id} returning *`
            : await tx`insert into baleen.user_labels (user_id, wallet, token_key, name, category, note, link, public)
                values (${u.id}, ${label.wallet}, ${label.token}, ${label.name}, ${label.category}, ${label.note}, ${label.link}, ${label.public}) returning *`;
          return view(r);
        });
      } catch (e) {
        if (e.code === "23505") throw fail(409, "на этот адрес уже есть открытая метка: сначала её нужно снять");
        throw e;
      }
    },
    async remove(owner, wallet, token) {
      const r = await sql`delete from baleen.user_labels l using baleen.users u where u.id = l.user_id and u.wallet = ${owner} and l.wallet = ${wallet} and coalesce(l.token_key, '') = ${token ?? ""} returning l.id`;
      return r.length > 0;
    },
    /** Открытую метку на адрес и токен снимает любой администратор, чья бы она ни была. */
    async removeOpen(wallet, token) {
      const r = await sql`delete from baleen.user_labels where public and wallet = ${wallet} and coalesce(token_key, '') = ${token ?? ""} returning id`;
      return r.length > 0;
    },
  };
}

/** Без Postgres (SQLite и тесты): метки в памяти процесса, до перезапуска. */
export function makeMemoryLabelBook() {
  const byOwner = new Map(), at = () => new Date().toISOString();
  const key = (l) => l.wallet + "|" + (l.token ?? "");
  const mapOf = (owner) => byOwner.get(owner) ?? byOwner.set(owner, new Map()).get(owner);
  return {
    kind: "memory",
    async list(owner) {
      const shared = [];
      for (const [o, m] of byOwner) if (o !== owner) for (const l of m.values()) if (l.public) shared.push({ ...l });
      return { own: [...mapOf(owner).values()].map((l) => ({ ...l })).reverse(), shared };
    },
    async save(owner, label, { max }) {
      const m = mapOf(owner), k = key(label);
      if (!m.has(k) && m.size >= max) throw fail(400, `не больше ${max} меток`);
      if (label.public) for (const [o, mm] of byOwner) for (const l of mm.values()) if (l.public && key(l) === k && !(o === owner && m.has(k))) throw fail(409, "на этот адрес уже есть открытая метка: сначала её нужно снять");
      const saved = { ...label, updatedAt: at() };
      m.delete(k); m.set(k, saved);
      return { ...saved };
    },
    async remove(owner, wallet, token) { return mapOf(owner).delete(wallet + "|" + (token ?? "")); },
    async removeOpen(wallet, token) {
      const k = wallet + "|" + (token ?? "");
      for (const m of byOwner.values()) if (m.get(k)?.public) return m.delete(k);
      return false;
    },
  };
}

/**
 * /api/me/labels: GET — свои метки и открытые чужие (вошедшему), PUT или POST — сохранить одну метку, DELETE — удалить.
 * session(req) — адрес вошедшего или null, isAdmin(req) — вошёл ли администратор, tokens() — токены сайта.
 * Без входа 401: открытые метки видят только вошедшие.
 */
export async function handleLabels(req, res, u, { session, isAdmin, book, tokens }, json) {
  if (u.pathname !== "/api/me/labels") return false;
  const owner = session(req);
  if (!owner) return json(res, 401, { error: "войдите кошельком, чтобы пользоваться метками" }), true;
  const admin = isAdmin(req), max = admin ? MAX_LABELS_ADMIN : MAX_LABELS;
  try {
    if (req.method === "GET") return json(res, 200, { address: owner, admin, max, ...(await book.list(owner)) }), true;
    if (req.method === "PUT" || req.method === "POST") {
      const label = cleanLabel(await readJson(req, 4096), { tokens: tokens(), admin });
      return json(res, 200, { label: await book.save(owner, label, { max }) }), true;
    }
    if (req.method === "DELETE") {
      const body = await readJson(req, 1024), w = parseWallet(body.wallet), token = body.token ? String(body.token) : null;
      if (!w) throw fail(400, "неверный адрес кошелька");
      if (body.public === true && !admin) throw fail(403, "снимать открытые метки может только администратор");
      const removed = body.public === true ? await book.removeOpen(w.wallet, token) : await book.remove(owner, w.wallet, token);
      return json(res, removed ? 200 : 404, removed ? { removed: true } : { error: "такой метки нет" }), true;
    }
    return json(res, 405, { error: "нужен GET, PUT или DELETE" }), true;
  } catch (e) {
    return json(res, e.code >= 400 && e.code < 600 ? e.code : 500, { error: String(e.message || e) }), true;
  }
}

/**
 * Сколько помеченных кошельков в каждом токене: { counts: { ключ токена: { holding: [названия], exited: [названия] } } }.
 * holding — остаток есть сейчас, exited — позиция была, но остатка нет. Метки те же, что на схеме: своя важнее открытой,
 * метка на токен важнее метки на все токены. Адрес EVM ищется в токенах EVM, адрес Solana — в токенах Solana.
 * Токены без помеченных кошельков в ответ не попадают. Скрытые токены считаются только для администратора (hidden).
 */
export async function labelCountsView(labels, tokens, store, { hidden = false } = {}) {
  const wallets = [...new Set([...labels.own, ...labels.shared].map((l) => l.wallet))], counts = {};
  for (const [key, t] of Object.entries(tokens)) {
    if (!(t.public || hidden)) continue;
    const solana = t.chain === "solana", list = wallets.filter((w) => w.startsWith("0x") !== solana);
    if (!list.length) continue;
    const holding = [], exited = [];
    for (const [w, r] of await store.positionsOf(t.address, list)) {
      const l = shownLabel(labels, w, key);
      if (l) (r.remaining > 0.001 ? holding : exited).push(l.name);
    }
    if (holding.length || exited.length) counts[key] = { holding: holding.sort(), exited: exited.sort() };
  }
  return { counts };
}

/** /api/me/label-counts: числа для кнопок токенов, только вошедшему (как и сами метки). */
export async function handleLabelCounts(req, res, u, { session, isAdmin, book, tokens, store }, json) {
  if (u.pathname !== "/api/me/label-counts") return false;
  const owner = session(req);
  if (!owner) return json(res, 401, { error: "войдите кошельком, чтобы пользоваться метками" }), true;
  if (req.method !== "GET") return json(res, 405, { error: "нужен GET" }), true;
  try {
    return json(res, 200, await labelCountsView(await book.list(owner), tokens(), store, { hidden: isAdmin(req) })), true;
  } catch (e) {
    return json(res, 500, { error: String(e.message || e) }), true;
  }
}
