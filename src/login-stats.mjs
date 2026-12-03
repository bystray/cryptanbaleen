// Статистика подключений: журнал успешных входов подписью (адрес, время, хватило ли остатка) и сводка для админки.
// В Postgres — baleen.logins; без него — в памяти процесса, до перезапуска.
const DAY = 86_400_000;
export const TOP_WALLETS = 100;
export const DAYS = 30;

const dayKey = (ms) => new Date(ms).toISOString().slice(0, 10);

/** Ряд по дням за последние DAYS суток (UTC), включая сегодня; дни без входов — нули. */
function fillDays(rows, now) {
  const by = new Map(rows.map((r) => [r.day, r]));
  const out = [];
  for (let i = DAYS - 1; i >= 0; i--) {
    const day = dayKey(now - i * DAY), r = by.get(day);
    out.push({ day, logins: r ? Number(r.logins) : 0, wallets: r ? Number(r.wallets) : 0 });
  }
  return out;
}

/** Журнал в Postgres. record пишет вход и заводит пользователя; stats — сводка. */
export function makeLoginLog(sql) {
  return {
    kind: "pg",
    async record({ wallet, allowed, balance = null }) {
      await sql.begin(async (tx) => {
        await tx`insert into baleen.logins (wallet, allowed, balance) values (${wallet}, ${!!allowed}, ${balance})`;
        await tx`insert into baleen.users (wallet, last_seen_at) values (${wallet}, now()) on conflict (wallet) do update set last_seen_at = now()`;
      });
    },
    async stats(now = Date.now()) {
      const [t] = await sql`
        with per as (select wallet, min(at) as first_at, max(at) as last_at, count(*) as n from baleen.logins group by wallet)
        select
          (select count(*)::int from baleen.logins) as logins,
          (select count(*)::int from per) as wallets,
          (select count(*)::int from baleen.logins where allowed) as allowed,
          (select count(*)::int from per where first_at > now() - interval '1 day') as new_1,
          (select count(*)::int from per where first_at > now() - interval '7 days') as new_7,
          (select count(*)::int from per where first_at > now() - interval '30 days') as new_30,
          (select count(*)::int from per where last_at > now() - interval '1 day') as act_1,
          (select count(*)::int from per where last_at > now() - interval '7 days') as act_7,
          (select count(*)::int from per where last_at > now() - interval '30 days') as act_30,
          (select min(at) from baleen.logins) as since`;
      const days = await sql`select to_char(at at time zone 'UTC', 'YYYY-MM-DD') as day, count(*)::int as logins, count(distinct wallet)::int as wallets
        from baleen.logins where at > now() - ${DAYS + 1} * interval '1 day' group by 1`;
      const top = await sql`select l.wallet, count(*)::int as logins, min(l.at) as first_at, max(l.at) as last_at,
          (array_agg(l.allowed order by l.at desc))[1] as allowed, (array_agg(l.balance order by l.at desc))[1] as balance,
          u.role, u.tier
        from baleen.logins l left join baleen.users u on u.wallet = l.wallet
        group by l.wallet, u.role, u.tier order by max(l.at) desc limit ${TOP_WALLETS}`;
      return shape(t, days, top, now);
    },
  };
}

/** Журнал в памяти: для запуска без Postgres и для тестов. */
export function makeMemoryLoginLog({ now = () => Date.now() } = {}) {
  const rows = [];
  return {
    kind: "memory",
    async record({ wallet, allowed, balance = null }) { rows.push({ wallet, at: now(), allowed: !!allowed, balance }); },
    async stats(at = now()) {
      const per = new Map();
      for (const r of rows) {
        const p = per.get(r.wallet) ?? { wallet: r.wallet, logins: 0, first_at: r.at, last_at: r.at, allowed: r.allowed, balance: r.balance };
        p.logins++; p.first_at = Math.min(p.first_at, r.at);
        if (r.at >= p.last_at) { p.last_at = r.at; p.allowed = r.allowed; p.balance = r.balance; }
        per.set(r.wallet, p);
      }
      const list = [...per.values()], cnt = (f, ms) => list.filter((p) => at - p[f] < ms).length;
      const byDay = new Map();
      for (const r of rows) {
        const d = byDay.get(dayKey(r.at)) ?? { day: dayKey(r.at), logins: 0, set: new Set() };
        d.logins++; d.set.add(r.wallet); byDay.set(d.day, d);
      }
      const t = { logins: rows.length, wallets: list.length, allowed: rows.filter((r) => r.allowed).length,
        new_1: cnt("first_at", DAY), new_7: cnt("first_at", 7 * DAY), new_30: cnt("first_at", 30 * DAY),
        act_1: cnt("last_at", DAY), act_7: cnt("last_at", 7 * DAY), act_30: cnt("last_at", 30 * DAY),
        since: rows.length ? new Date(Math.min(...rows.map((r) => r.at))) : null };
      const days = [...byDay.values()].map((d) => ({ day: d.day, logins: d.logins, wallets: d.set.size }));
      const top = list.sort((a, b) => b.last_at - a.last_at).slice(0, TOP_WALLETS)
        .map((p) => ({ ...p, first_at: new Date(p.first_at), last_at: new Date(p.last_at), role: null, tier: null }));
      return shape(t, days, top, at);
    },
  };
}

function shape(t, days, top, now) {
  const iso = (d) => (d ? new Date(d).toISOString() : null);
  return {
    since: iso(t.since),
    logins: t.logins, wallets: t.wallets,
    allowedShare: t.logins ? t.allowed / t.logins : null,
    newWallets: { day: t.new_1, week: t.new_7, month: t.new_30 },
    activeWallets: { day: t.act_1, week: t.act_7, month: t.act_30 },
    days: fillDays(days, now),
    top: top.map((r) => ({ wallet: r.wallet, logins: Number(r.logins), firstAt: iso(r.first_at), lastAt: iso(r.last_at),
      allowed: !!r.allowed, balance: r.balance ?? null, role: r.role ?? null, tier: r.tier ?? null })),
  };
}
