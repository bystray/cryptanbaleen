// Правила раздела Tokens без страницы: строки «токен → кто держит» из сохранённых остатков. Проверяются тестами.

export const NATIVE = "native"; // вместо адреса у монеты сети (ETH, HYPE, SOL): она не токен, её не проверяют и в мусор не относят

/**
 * Настоящие стейблкоины — по адресу, а не по тикеру: подделок с тем же названием много. Это деньги на кошельке:
 * их не считают раздачей и не прячут из белого списка и по капитализации. «USDC» на Elysium сюда не входит —
 * 18 знаков, рынка нет, роздан по 5 штук.
 */
export const STABLES = new Set([
  "solana|EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v", // USDC
  "solana|Es9vMFrzaCERmJfrF4H2FYD4KCoNkY11McCe8BenwNYB", // USDT
  "robinhood|0x5fc5360d0400a0fd4f2af552add042d716f1d168", // USDG
]);
const isStable = (row) => STABLES.has(row.chain + "|" + row.token);

const profKey = (l) => "p:" + l.profile.toLowerCase().replace(/\/$/, "");
const nameKey = (l) => l.name.trim().toLowerCase();

/**
 * Люди: метки с одной ссылкой на профиль — одна карточка. Метка без ссылки присоединяется к человеку с таким же именем (без учёта регистра),
 * у которого ссылка есть; метки без ссылки с одним именем тоже вместе. Остальные — карточка на адрес.
 */
export function groupPeople(labels) {
  const byName = new Map();
  for (const l of labels) if (l.profile && l.name && !byName.has(nameKey(l))) byName.set(nameKey(l), profKey(l));
  const map = new Map();
  for (const l of labels) {
    const name = l.name ? nameKey(l) : "";
    const key = l.profile ? profKey(l) : byName.get(name) ?? (name ? "n:" + name : "w:" + l.wallet);
    if (!map.has(key)) map.set(key, { key, labels: [] });
    map.get(key).labels.push(l);
  }
  return [...map.values()];
}

/** Люди без кошельков бирж и служб: в локерах и пулах тысячи чужих токенов, это не чьи-то остатки. */
export function withoutServices(people) {
  const service = new Set(people.flatMap((p) => p.labels.filter((l) => l.category === "service").map((l) => l.wallet)));
  return people.map((p) => ({ ...p, labels: p.labels.filter((l) => !service.has(l.wallet)) })).filter((p) => p.labels.length);
}

/** Люди вместе с «Me» — кошельками из My wallets; у помеченных эти адреса убраны, чтобы один кошелёк не стал двумя людьми. */
export function withMe(people, mine) {
  if (!mine.length) return people;
  const own = new Set(mine);
  const rest = people.map((p) => ({ ...p, labels: p.labels.filter((l) => !own.has(l.wallet)) })).filter((p) => p.labels.length);
  return [...rest, mePerson(mine)];
}
export const mePerson = (wallets) => ({ key: "me", labels: wallets.map((wallet) => ({ wallet, name: "Me", category: "" })) });

const LINK = /https?:|www\.|\.(com|io|xyz|org|net|app|fun|site|vip|cc|gg|me)\b|claim|visit|reward|airdrop|voucher|t\.me/i;
const ROUND = /^[1-9]\d?0*$/; // одна-две значащие цифры: 100, 2500, 1000000

/**
 * Раздачи и пыль по самим остаткам, без внешних запросов → Set «сеть|адрес». Считать по всем людям, не по отобранным:
 * одинаковое количество у разных людей; у всех держателей круглое целое от 100; ссылка или «claim» в названии.
 * Токены сайта и стейблкоины не скрываются.
 */
export function junkTokens(people, wallets, sites = {}) {
  const found = new Map();
  for (const p of people) for (const l of p.labels) for (const t of wallets[l.wallet]?.tokens ?? []) {
    if (t.token === NATIVE) continue;
    const id = t.chain + "|" + t.token;
    let r = found.get(id);
    if (!r) found.set(id, (r = { text: (t.symbol ?? "") + " " + (t.name ?? ""), by: new Map(), same: false, round: true }));
    const amount = t.amount == null ? null : String(t.amount);
    r.round &&= amount != null && Number(amount) >= 100 && ROUND.test(amount);
    if (amount == null) continue;
    const who = r.by.get(amount);
    if (who === undefined) r.by.set(amount, p.key);
    else if (who !== p.key) r.same = true;
  }
  return new Set([...found].filter(([id, r]) => !sites[id] && !STABLES.has(id) && (r.same || r.round || LINK.test(r.text))).map(([id]) => id));
}

/**
 * people — [{ key, labels: [{ wallet, name, category }] }] после фильтров; wallets — { адрес: { tokens } };
 * sites — { «сеть|адрес»: { key, supply } } токенов сайта. filter: chain, two (держат двое и больше), q.
 * → [{ chain, token, symbol, people, amount, pct, site, holders: [{ name, category, wallet, amount, pct }] }],
 * сначала те, что держат больше людей, затем по доле эмиссии и по тикеру.
 */
export function tokenRows(people, wallets, sites = {}, { chain = "", two = false, q = "" } = {}) {
  const rows = new Map();
  for (const p of people) {
    const seen = new Set();
    for (const l of p.labels) {
      if (seen.has(l.wallet)) continue; // две метки одного человека на один адрес (на разные токены) — один кошелёк
      seen.add(l.wallet);
      for (const t of wallets[l.wallet]?.tokens ?? []) {
        if (chain && t.chain !== chain) continue;
        const id = t.chain + "|" + t.token, site = sites[id];
        let r = rows.get(id);
        if (!r) rows.set(id, (r = { chain: t.chain, token: t.token, symbol: t.symbol, name: t.name, site: site?.key ?? null, supply: site?.supply ?? null, keys: new Set(), holders: [], seen: new Set(), since: new Map() }));
        if (r.seen.has(l.wallet)) continue; // один адрес у двух людей не складывается дважды
        r.seen.add(l.wallet);
        r.keys.add(p.key);
        // когда человек впервые получил токен: самая ранняя дата по его кошелькам, null — по какому-то из них неизвестна
        const was = r.since.get(p.key);
        r.since.set(p.key, was === undefined ? t.first ?? null : was == null || !t.first ? null : Math.min(was, t.first));
        const amount = t.amount == null ? null : Number(t.amount);
        r.holders.push({ name: l.name, category: l.category, wallet: l.wallet, amount, pct: pct(amount, r.supply), first: t.first ?? null, ...(t.drop ? { drop: true } : {}) });
      }
    }
  }
  const needle = q.trim().toLowerCase();
  return [...rows.values()]
    .filter((r) => (!two || r.keys.size >= 2) && (!needle || [r.symbol, r.name, r.token].some((s) => (s ?? "").toLowerCase().includes(needle))))
    .map(({ keys, seen, since, supply, holders, ...r }) => {
      const known = holders.filter((h) => h.amount != null), amount = known.length ? known.reduce((a, h) => a + h.amount, 0) : null;
      // аирдроп — когда так пришло всем держателям
      return { ...r, ...(holders.every((h) => h.drop) ? { drop: true } : {}), people: keys.size, arrivals: [...since.values()], amount, pct: pct(amount, supply), holders: holders.sort((a, b) => (b.amount ?? -1) - (a.amount ?? -1)) };
    })
    .sort((a, b) => b.people - a.people || (b.pct ?? -1) - (a.pct ?? -1) || (a.symbol || "￿").localeCompare(b.symbol || "￿"));
}

export const RECHECK_MS = 30 * 24 * 3600 * 1000; // белый список пополняется раз в месяц

/** Когда последний раз проверяли рынок; 0 — ни разу. */
export const lastCheck = (verdicts) => Object.values(verdicts).reduce((m, v) => (!v.manual && v.at > m ? v.at : m), 0);

/** Что спрашивать у DexScreener: не токен сайта, не раздача, и ещё не проверяли или без рынка больше месяца. */
export function candidates(rows, verdicts, junk, now = Date.now()) {
  return rows.filter((r) => {
    const id = r.chain + "|" + r.token, v = verdicts[id];
    return !r.site && r.token !== NATIVE && !junk.has(id) && (!v || (!v.manual && !v.good && now - v.at >= RECHECK_MS));
  }).map((r) => ({ chain: r.chain, token: r.token }));
}

export const DAY_MS = 24 * 3600 * 1000;

/** added — у скольких человек токен появился не раньше from, at — когда пришёл последний из всех (null — дат нет). */
export function freshness(row, from) {
  const dates = row.arrivals.filter((a) => a != null);
  return { added: dates.filter((a) => a >= from).length, at: dates.length ? Math.max(...dates) : null };
}

export const SMALL_POOL = 1000; // долларов: в пуле меньше цена часто сильно завышена

/** Цене токена нельзя верить на слово: пул мал, а сам токен не сайта и не добавлен в список руками. */
export function smallPool(row, verdicts) {
  const v = verdicts[row.chain + "|" + row.token];
  return !row.site && row.token !== NATIVE && !(v?.manual && v.good) && v?.liquidity != null && v.liquidity < SMALL_POOL;
}

/** Стоимость остатка всех держателей в долларах; из малого пула — не больше, чем в нём лежит. null — неизвестна. */
export function rowValue(row, verdicts) {
  const v = verdicts[row.chain + "|" + row.token];
  if (!(v?.price > 0) || row.amount == null) return null;
  const value = row.amount * v.price;
  if (!smallPool(row, verdicts)) return value;
  return v.liquidity > 0 ? Math.min(value, v.liquidity) : null;
}

/** Аирдроп, который не добавляли в белый список руками. */
export function isAirdrop(row, verdicts) {
  const v = verdicts[row.chain + "|" + row.token];
  return !!row.drop && !row.site && !isStable(row) && !(v?.manual && v.good);
}

/**
 * Строки вида. view: good — белый список (токены сайта и стейблкоины в нём всегда) и свежие без пула у трёх и более людей;
 * all — всё, с hide без раздач. Аирдропов в белом списке нет. from > 0 — только появившиеся с этого времени, новые сверху.
 * min > 0 — без токенов дешевле порога и без цены; токены сайта, монеты сети, стейблкоины и добавленные руками без цены остаются.
 * max > 0 — только с капитализацией не выше порога; с неизвестной скрываются все. Стейблкоинов этот порог не касается.
 */
export function viewRows(rows, { view, verdicts, junk, hide, from = 0, min = 0, max = 0, now = Date.now() }) {
  const out = rows.filter((r) => {
    const id = r.chain + "|" + r.token, v = verdicts[id];
    if (from && !freshness(r, from).added) return false;
    if (min) {
      const value = rowValue(r, verdicts);
      if (value == null ? !(r.site || r.token === NATIVE || isStable(r) || (v?.manual && v.good)) : value < min) return false;
    }
    if (max && !isStable(r) && !(v?.cap > 0 && v.cap <= max)) return false;
    const dropped = isAirdrop(r, verdicts);
    if (view !== "good") return !hide || !(junk.has(id) || dropped);
    return !!r.site || r.token === NATIVE || isStable(r) || (!dropped && (!!v?.good || (!v?.manual && !junk.has(id) && r.people >= 3 && freshness(r, now - 30 * DAY_MS).added > 0)));
  });
  return from ? out.sort((a, b) => freshness(b, from).at - freshness(a, from).at || b.people - a.people) : out;
}

/** Сколько всего в деньгах по отобранным строкам; unpriced — сколько строк без цены и в сумму не вошли. */
export function totalValue(rows, verdicts) {
  let sum = 0, unpriced = 0;
  for (const r of rows) { const v = rowValue(r, verdicts); if (v == null) unpriced++; else sum += v; }
  return { sum, unpriced };
}

/** Стейблкоины и обёртки монет сетей: это деньги на кошельке, а не позиция. */
const CASH = /^(USDC|USDT|USDT0|USD₮0|USDG|USDE|USDH|USDHL|DAI|PYUSD|WETH|WHYPE|WSOL)$/i;
export const OFFSITE_MIN = 20; // долларов: дешевле — пыль, такую долю не показываем и человека по ней не считаем

/**
 * Позиции смотримого человека в токенах, которых нет на сайте (ряд «Not on site»). labels — метки, которые видит вошедший;
 * viewed — кошельки смотримого. Правила белого списка те же, что в разделе Tokens.
 * → [{ chain, token, symbol, name, amount, value, cap, people: [{ name, viewed, amount, value, first }] }],
 * по капитализации от меньшей к большей; с неизвестной (cap: null) — в конце, между равными сначала дороже у смотримого.
 */
export function offsiteRows(labels, wallets, sites, verdicts, viewed, { min = OFFSITE_MIN, now = Date.now() } = {}) {
  const people = withoutServices(groupPeople(labels)), of = new Map();
  for (const p of people) for (const l of p.labels) if (!of.has(l.wallet)) of.set(l.wallet, { key: p.key, name: p.labels[0].name });
  const own = new Set(viewed);
  const rows = viewRows(tokenRows(people, wallets, sites), { view: "good", verdicts, junk: junkTokens(people, wallets, sites), hide: true, now });
  const out = [];
  for (const r of rows) {
    if (r.site || r.token === NATIVE || CASH.test(r.symbol ?? "")) continue;
    const by = new Map();
    for (const h of r.holders) {
      const who = of.get(h.wallet);
      let x = by.get(who.key);
      if (!x) by.set(who.key, (x = { name: who.name, viewed: false, amount: 0, first: null }));
      x.viewed ||= own.has(h.wallet);
      x.amount += h.amount ?? 0;
      if (h.first && (!x.first || h.first < x.first)) x.first = h.first;
    }
    const value = (amount) => rowValue({ ...r, amount }, verdicts);
    const mine = r.holders.filter((h) => own.has(h.wallet)).reduce((a, h) => a + (h.amount ?? 0), 0), worth = value(mine);
    if (!(worth >= min)) continue;
    const holders = [...by.values()].map((x) => ({ ...x, value: value(x.amount) })).filter((x) => x.value >= min).sort((a, b) => b.value - a.value);
    out.push({ chain: r.chain, token: r.token, symbol: r.symbol, name: r.name, amount: mine, value: worth, cap: verdicts[r.chain + "|" + r.token]?.cap || null, people: holders });
  }
  return out.sort((a, b) => (a.cap ?? Infinity) - (b.cap ?? Infinity) || b.value - a.value);
}

const pct = (amount, supply) => (amount != null && supply > 0 ? (amount / supply) * 100 : null);

/** 1234567 → «1.23M», 1264 → «1,264», 0.000012 → «0.000012»; неизвестное — «?». */
export function fmtAmount(v) {
  if (v == null || !Number.isFinite(v)) return "?";
  for (const [k, s] of [[1e12, "T"], [1e9, "B"], [1e6, "M"], [1e4, "K"]]) if (v >= k) return (v / (s === "K" ? 1e3 : k)).toLocaleString("en-US", { maximumFractionDigits: s === "K" ? 1 : 2 }) + s;
  return v >= 1 ? v.toLocaleString("en-US", { maximumFractionDigits: 2 }) : v.toLocaleString("en-US", { maximumSignificantDigits: 3 });
}

/** Стоимость в таблице: меньше цента — «<$0.01» (длинные нули не помещаются в колонку), меньше доллара — с центами. */
export function fmtUsd(v) {
  if (v < 0.01) return "<$0.01";
  return "$" + (v < 1 ? v.toFixed(2) : fmtAmount(v));
}

export function fmtPct(p) {
  if (p == null) return "—";
  if (p >= 1) return p.toFixed(1) + "%";
  return p >= 0.001 ? p.toFixed(3) + "%" : "<0.001%";
}
