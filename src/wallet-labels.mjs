// Метки кошельков. Каждый вошедший ведёт личные метки и видит только их; открытой метку делает только администратор,
// видят открытые вошедшие. Метка: название (обязательно), категория, заметка, токен (или все токены) и ссылка-основание.
// Хранение: Postgres (baleen.user_labels), без него — память процесса. Владелец — кошелёк входа.
import { readJson } from "./gate.mjs";
import { parseWallet } from "./my-wallets.mjs";
import { shownLabel, categoryName } from "../server/public/labels-core.js";
import { sameSite } from "./admin.mjs";
import { totalOf } from "./traders.mjs";
import { closedSells, sumClosed } from "./winrate.mjs";

export const CATEGORIES = ["mine", "friend", "team", "watch", "bot", "service", "suspect", "profile", "other"];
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

/** Ссылка на профиль в соцсети (fomo.family и подобные): те же правила, что у ссылки-основания. */
export function cleanProfile(s) {
  try { return cleanLink(s); } catch { throw fail(400, "ссылка на профиль должна быть адресом https://…"); }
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
  const profile = cleanProfile(input?.profile);
  const open = input?.public === true;
  if (open && !admin) throw fail(403, "открывать метки для других может только администратор");
  if (open && category === "mine") throw fail(400, "свой кошелёк открытым не делается");
  if (open && category === "suspect" && !link) throw fail(400, "для открытой метки «Подозрительный» нужна ссылка-основание");
  if (open && category === "profile" && !link && !profile) throw fail(400, "для открытой метки «Профиль в соцсети» нужна ссылка на профиль");
  return { wallet: w.wallet, token, name, category, note, link, profile, public: open };
}

const iso = (v) => (v instanceof Date ? v.toISOString() : v);
const view = (r) => ({ wallet: r.wallet, token: r.token_key ?? r.token ?? null, name: r.name, category: r.category, note: r.note, link: r.link, profile: r.profile ?? "", public: !!r.public,
  updatedAt: iso(r.updated_at) });
/** Метка для раздела «Кошельки»: с номером, автором и датой добавления. */
const adminView = (r) => ({ id: Number(r.id), owner: r.owner ?? null, ...view(r), createdAt: iso(r.created_at) });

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
            ? await tx`update baleen.user_labels set name = ${label.name}, category = ${label.category}, note = ${label.note}, link = ${label.link}, profile = ${label.profile ?? ""},
                public = ${label.public}, updated_at = now() where id = ${same.id} returning *`
            : await tx`insert into baleen.user_labels (user_id, wallet, token_key, name, category, note, link, profile, public)
                values (${u.id}, ${label.wallet}, ${label.token}, ${label.name}, ${label.category}, ${label.note}, ${label.link}, ${label.profile ?? ""}, ${label.public}) returning *`;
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
    /** Раздел «Кошельки»: все метки всех авторов, новые сверху. */
    async all() {
      return (await sql`select l.*, u.wallet as owner from baleen.user_labels l left join baleen.users u on u.id = l.user_id order by l.created_at desc, l.id desc`).map(adminView);
    },
    async get(id) {
      const [r] = await sql`select l.*, u.wallet as owner from baleen.user_labels l left join baleen.users u on u.id = l.user_id where l.id = ${id}`;
      return r ? adminView(r) : null;
    },
    /** Правка администратором: название, категория, заметка, ссылка, открытость. Адрес и токен метки не меняются. */
    async update(id, label) {
      try {
        const [r] = await sql`update baleen.user_labels set name = ${label.name}, category = ${label.category}, note = ${label.note}, link = ${label.link},
          profile = ${label.profile ?? ""}, public = ${label.public}, updated_at = now() where id = ${id} returning id`;
        return r ? this.get(id) : null;
      } catch (e) {
        if (e.code === "23505") throw fail(409, "на этот адрес уже есть открытая метка: сначала её нужно снять");
        throw e;
      }
    },
    async removeId(id) {
      return (await sql`delete from baleen.user_labels where id = ${id} returning id`).length > 0;
    },
  };
}

/** Без Postgres (SQLite и тесты): метки в памяти процесса, до перезапуска. */
export function makeMemoryLabelBook() {
  const byOwner = new Map(), at = () => new Date().toISOString();
  let seq = 0;
  const find = (id) => { for (const [o, m] of byOwner) for (const [k, l] of m) if (l.id === id) return { o, m, k, l }; return null; };
  const strip = ({ id, createdAt, ...l }) => l;
  const key = (l) => l.wallet + "|" + (l.token ?? "");
  const mapOf = (owner) => byOwner.get(owner) ?? byOwner.set(owner, new Map()).get(owner);
  return {
    kind: "memory",
    async list(owner) {
      const shared = [];
      for (const [o, m] of byOwner) if (o !== owner) for (const l of m.values()) if (l.public) shared.push(l);
      return { own: [...mapOf(owner).values()].map(strip).reverse(), shared: shared.map(strip) };
    },
    async save(owner, label, { max }) {
      const m = mapOf(owner), k = key(label);
      if (!m.has(k) && m.size >= max) throw fail(400, `не больше ${max} меток`);
      if (label.public) for (const [o, mm] of byOwner) for (const l of mm.values()) if (l.public && key(l) === k && !(o === owner && m.has(k))) throw fail(409, "на этот адрес уже есть открытая метка: сначала её нужно снять");
      const prev = m.get(k), saved = { ...label, updatedAt: at(), id: prev?.id ?? ++seq, createdAt: prev?.createdAt ?? at() };
      m.delete(k); m.set(k, saved);
      return strip(saved);
    },
    async remove(owner, wallet, token) { return mapOf(owner).delete(wallet + "|" + (token ?? "")); },
    async removeOpen(wallet, token) {
      const k = wallet + "|" + (token ?? "");
      for (const m of byOwner.values()) if (m.get(k)?.public) return m.delete(k);
      return false;
    },
    async all() {
      const out = [];
      for (const [o, m] of byOwner) for (const l of m.values()) out.push({ id: l.id, owner: o, ...strip(l), createdAt: l.createdAt });
      return out.sort((a, b) => b.id - a.id);
    },
    async get(id) { return (await this.all()).find((l) => l.id === id) ?? null; },
    async update(id, label) {
      const f = find(id);
      if (!f) return null;
      if (label.public) for (const mm of byOwner.values()) for (const l of mm.values()) if (l.public && l.id !== id && key(l) === f.k) throw fail(409, "на этот адрес уже есть открытая метка: сначала её нужно снять");
      f.m.set(f.k, { ...f.l, ...label, wallet: f.l.wallet, token: f.l.token, updatedAt: at() });
      return this.get(id);
    },
    async removeId(id) { const f = find(id); return f ? f.m.delete(f.k) : false; },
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

export const BULK_MAX = 200;

/**
 * Что держат кошельки: { адрес: { chains: [сети с позициями], seen: [токены с позицией], tokens: [{ key, symbol, chain, remaining, pct, value }],
 * positions: [{ key, symbol, chain, held, pct, value, total }], win: { wins, losses, approx }, last: { at, key, side } | null } }.
 * tokens — только с остатком, от крупной доли к мелкой; positions — все токены с позицией: сначала держащие, у каждого итог
 * (продажи плюс открытая часть по цене сейчас; null, если не посчитать); win — закрытые продажи по всем токенам (winrate.mjs);
 * last — последняя покупка или продажа по всем токенам (at в мс).
 * Адрес EVM ищется в токенах EVM, адрес Solana — в токенах Solana, скрытые токены тоже (раздел только для администратора).
 */
export async function walletHoldings(wallets, tokens, store) {
  const list = [...new Set(wallets)], out = Object.fromEntries(list.map((w) => [w, { chains: [], tokens: [], seen: [], positions: [], win: { wins: 0, losses: 0, approx: false }, last: null }])), closed = new Map(list.map((w) => [w, []]));
  for (const [key, t] of Object.entries(tokens)) {
    const chain = t.chain ?? "robinhood", solana = chain === "solana", ws = list.filter((w) => w.startsWith("0x") !== solana);
    if (!ws.length) continue;
    const rows = await store.positionsOf(t.address, ws);
    if (!rows.size) continue;
    const px = (await store.getMeta(t.address, "last"))?.px;
    for (const [w, r] of rows) {
      const h = out[w];
      if (!h.chains.includes(chain)) h.chains.push(chain);
      h.seen.push(key);
      const held = r.remaining > 0.001, pct = t.supply ? (r.remaining / t.supply) * 100 : null, value = px > 0 ? r.remaining * px : null;
      if (held) h.tokens.push({ key, symbol: t.symbol, chain, remaining: r.remaining, pct, value });
      const total = totalOf(r, held ? px : null);
      h.positions.push({ key, symbol: t.symbol, chain, held, pct: held ? pct : null, value: held ? value : null, total: Number.isFinite(total) ? total : null });
      let trades = [];
      try { trades = JSON.parse(r.trades || "[]"); } catch { /* испорченная строка — без последней сделки */ }
      closed.get(w).push(closedSells(trades, r.ntr ?? trades.length));
      for (let i = trades.length - 1; i >= 0; i--) {
        const [sec, code] = trades[i];
        if (code !== 1 && code !== 2) continue;
        if (!h.last || sec * 1000 > h.last.at) h.last = { at: sec * 1000, key, side: code === 1 ? "buy" : "sell" };
        break;
      }
    }
  }
  for (const [w, h] of Object.entries(out)) {
    h.tokens.sort((a, b) => (b.pct ?? 0) - (a.pct ?? 0));
    h.positions.sort((a, b) => b.held - a.held || (b.pct ?? 0) - (a.pct ?? 0) || Math.abs(b.total ?? 0) - Math.abs(a.total ?? 0));
    h.win = sumClosed(closed.get(w));
  }
  return out;
}
const short = (w) => w.slice(0, 6) + "…" + w.slice(-4);

/**
 * Список адресов для раздела «Кошельки»: по строке на кошелёк, «адрес [название]»; адреса можно разделять и запятыми.
 * → { items: [{ wallet, name }], errors: [{ line, text, error }] }. Повтор адреса в списке берётся один раз.
 */
export function parseBulk(text) {
  const items = [], errors = [], seen = new Set();
  const lines = String(text ?? "").split(/\r?\n/);
  lines.forEach((raw, i) => {
    const line = raw.trim();
    if (!line) return;
    /* «адрес, адрес, адрес» без названий — несколько кошельков в строке */
    const parts = /^[^\s,;]+([,;]\s*[^\s,;]+)+[,;]?$/.test(line) ? line.split(/[,;]/).map((x) => x.trim()).filter(Boolean).map((a) => [a, ""]) : [[line.split(/[\s,;]+/)[0], line.replace(/^[^\s,;]+[\s,;]*/, "")]];
    for (const [addr, rest] of parts) {
      const w = parseWallet(addr);
      if (!w) { errors.push({ line: i + 1, text: addr.slice(0, 60), error: "неверный адрес" }); continue; }
      if (seen.has(w.wallet)) continue;
      seen.add(w.wallet);
      items.push({ wallet: w.wallet, name: oneLine(rest) });
    }
  });
  if (items.length > BULK_MAX) throw fail(400, `за раз не больше ${BULK_MAX} адресов`);
  return { items, errors };
}

/**
 * Добавление списком от имени администратора. Метка того же автора на тот же адрес и токен обновляется: меняются
 * категория (и название, если оно дано), заметка и прочее сохраняются. Без названия — «Категория 0x1234…abcd».
 * → { added, updated, errors }.
 */
export async function addBulk(book, owner, { text, category, token, note, profile, isPublic }, { tokens }) {
  const { items, errors } = parseBulk(text);
  if (!items.length && !errors.length) throw fail(400, "вставьте хотя бы один адрес");
  const own = (await book.list(owner)).own;
  let added = 0, updated = 0;
  for (const { wallet, name } of items) {
    const t = token ? String(token) : null;
    const prev = own.find((l) => l.wallet === wallet && (l.token ?? null) === t);
    try {
      const label = cleanLabel({
        wallet, token: t, category, public: isPublic === true,
        name: name || prev?.name || (categoryName(category).split(" ")[0] + " " + short(wallet)),
        note: prev && !note ? prev.note : note, link: prev?.link ?? "", profile: profile || prev?.profile || "",
      }, { tokens, admin: true });
      await book.save(owner, label, { max: MAX_LABELS_ADMIN });
      prev ? updated++ : added++;
    } catch (e) {
      errors.push({ text: short(wallet), error: String(e.message || e) });
    }
  }
  return { added, updated, errors };
}

/**
 * /api/admin/wallets — раздел «Кошельки»: все метки всех авторов в одном месте.
 * GET — список; POST { action: "add" | "edit" | "remove", … } — добавить списком, поправить или удалить метку по номеру.
 * Только администратору; изменения — только со своих страниц (JSON и Origin того же узла).
 */
export async function handleAdminWallets(req, res, u, { session, isAdmin, book, tokens, store = null }, json) {
  if (u.pathname !== "/api/admin/wallets") return false;
  const me = session(req);
  if (!me) return json(res, 401, { error: "войдите кошельком администратора" }), true;
  if (!isAdmin(req)) return json(res, 403, { error: "кошелёк " + me + " не администратор" }), true;
  try {
    const all = tokens();
    const tokenList = Object.entries(all).map(([key, t]) => ({ key, symbol: t.symbol, chain: t.chain ?? "robinhood", public: !!t.public }));
    if (req.method === "GET") {
      const labels = await book.all();
      const holdings = store ? await walletHoldings(labels.map((l) => l.wallet), all, store) : {};
      return json(res, 200, { address: me, labels, holdings, tokens: tokenList, max: MAX_LABELS_ADMIN, bulkMax: BULK_MAX }), true;
    }
    if (req.method !== "POST") return json(res, 405, { error: "нужен GET или POST" }), true;
    if (!sameSite(req)) return json(res, 403, { error: "запрос не с этого сайта" }), true;
    const body = await readJson(req, 65_536);
    if (body.action === "add") {
      const r = await addBulk(book, me, { text: body.text, category: body.category, token: body.token, note: body.note, profile: body.profile, isPublic: body.public }, { tokens: all });
      return json(res, 200, { ...r, labels: await book.all() }), true;
    }
    const id = Number(body.id);
    if (!Number.isSafeInteger(id) || id <= 0) throw fail(400, "нет номера метки");
    if (body.action === "edit") {
      const cur = await book.get(id);
      if (!cur) throw fail(404, "такой метки нет");
      const pick = (k) => (Object.hasOwn(body, k) ? body[k] : cur[k]);
      const label = cleanLabel({ wallet: cur.wallet, token: cur.token, name: pick("name"), category: pick("category"), note: pick("note"), link: pick("link"), profile: pick("profile"), public: pick("public") === true },
        { tokens: { ...all, ...(cur.token ? { [cur.token]: {} } : {}) }, admin: true }); // метка удалённого токена остаётся правимой
      return json(res, 200, { label: await book.update(id, label), labels: await book.all() }), true;
    }
    if (body.action === "remove") {
      if (!(await book.removeId(id))) throw fail(404, "такой метки нет");
      return json(res, 200, { removed: true, labels: await book.all() }), true;
    }
    throw fail(400, "неизвестное действие");
  } catch (e) {
    return json(res, e.code >= 400 && e.code < 600 ? e.code : 500, { error: String(e.message || e) }), true;
  }
}
