-- Схема Baleen в Postgres (self-hosted Supabase). Одна схема baleen, владелец — роль воркера (db/setup.sql).
-- Храним только итог расчёта: позиции с открытыми партиями, курсоры, связи кошельков и служебные значения токена.
-- Полная история сделок не хранится: у позиции есть только сжатый список её сделок (trades) для графика и периодов.
-- Пишет один воркер (процесс сайта) под ролью-владельцем, RLS его не ограничивает. Политики ниже — для чтения
-- через Supabase (anon/authenticated), когда схема будет открыта API; сейчас её нет в PGRST_DB_SCHEMAS.

-- ── Продукт ────────────────────────────────────────────────────────────────

-- Тарифы: доступ и число своих токенов по остатку токена доступа (сейчас $SCORE, порог 1,8 млн).
create table baleen.tiers (
  id          text primary key check (id ~ '^[a-z0-9_]{2,20}$'),
  title       text not null,
  min_balance double precision not null default 0 check (min_balance >= 0),
  token_slots integer not null default 0 check (token_slots >= 0),   -- сколько своих токенов можно вести
  features    jsonb not null default '{}',                           -- закрытые разделы и т. п.
  position    integer not null default 0
);

-- Пользователь = кошелёк (вход подписью). auth_user_id появится, когда вход переедет в Supabase Auth.
create table baleen.users (
  id            uuid primary key default gen_random_uuid(),
  wallet        text not null unique check (wallet = lower(wallet) or wallet !~ '^0x'),
  auth_user_id  uuid unique,
  role          text not null default 'user' check (role in ('user', 'admin')),
  tier          text references baleen.tiers (id) on update cascade on delete set null,
  gate_balance  double precision,          -- последний проверенный остаток токена доступа
  checked_at    timestamptz,
  created_at    timestamptz not null default now(),
  last_seen_at  timestamptz
);

-- Токены: каталог. public — показан на главной (решение администратора); source — откуда взялся.
create table baleen.tokens (
  address    text primary key,              -- EVM в нижнем регистре, Solana как есть
  key        text not null unique,
  chain      text not null check (chain in ('robinhood', 'solana')),
  symbol     text not null,
  name       text not null,
  decimals   integer not null,
  supply     double precision not null,
  public     boolean not null default false,
  source     text not null default 'admin' check (source in ('config', 'admin', 'user')),
  added_by   uuid references baleen.users (id) on delete set null,
  config     jsonb not null default '{}',   -- poolId, startBlock, curve, curveRange, quotes…
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

-- Свои токены пользователя (слоты по тарифу). paused — остаток упал ниже порога, обновление остановлено.
create table baleen.user_tokens (
  user_id    uuid not null references baleen.users (id) on delete cascade,
  token      text not null references baleen.tokens (address) on delete cascade,
  status     text not null default 'active' check (status in ('active', 'paused')),
  created_at timestamptz not null default now(),
  primary key (user_id, token)
);
create index user_tokens_token on baleen.user_tokens (token);

-- Настройки сайта: доступ по токену (бывший config/gate.json) и прочее. Меняет только администратор.
create table baleen.settings (
  key        text primary key,
  value      jsonb not null,
  updated_at timestamptz not null default now(),
  updated_by uuid references baleen.users (id) on delete set null
);

-- ── Рыночные данные (пишет воркер) ─────────────────────────────────────────

-- До какого блока (слота Solana) токен посчитан; запись идёт одной транзакцией с позициями.
create table baleen.token_cursor (
  token      text primary key references baleen.tokens (address) on delete cascade,
  last_block bigint not null,
  updated_at timestamptz not null
);

-- Позиция кошелька: итог LIFO и открытые партии (lots), сжатые действия (acts) и сделки (trades) для графика.
create table baleen.positions (
  token            text not null references baleen.tokens (address) on delete cascade,
  wallet           text not null,
  balance          double precision not null,
  remaining        double precision not null,
  priced_amount    double precision not null,
  unpriced_amount  double precision not null,
  cost_usd         double precision not null,
  entry_usd        double precision,
  entry_at         timestamptz,
  realized_usd     double precision not null,
  realized_unknown double precision not null default 0,
  peak             double precision not null default 0,
  buys             integer not null default 0,
  acts             jsonb not null default '[]',
  trades           jsonb not null default '[]',
  ntr              integer not null default 0,
  status           text not null,
  lots             jsonb not null,
  computed_block   bigint not null,
  computed_at      timestamptz not null,
  primary key (token, wallet)
);
create index positions_holders on baleen.positions (token, remaining desc);
create index positions_wallet on baleen.positions (wallet);

-- Связи: переводы между кошельками вне пула, свёрнутые в пару (сколько, сколько раз, первый и последний).
create table baleen.links (
  token     text not null references baleen.tokens (address) on delete cascade,
  src       text not null,
  dst       text not null,
  tokens    double precision not null,
  n         integer not null,
  first_sec bigint not null,
  last_sec  bigint not null,
  primary key (token, src, dst)
);
create index links_dst on baleen.links (token, dst);

-- Служебные значения токена: последняя цена, свечи (часовые и минутные), площадки, сверка с цепью…
create table baleen.token_meta (
  token text not null references baleen.tokens (address) on delete cascade,
  k     text not null,
  v     jsonb not null,
  primary key (token, k)
);

-- Метки кошельков: классификация (служебный, бот, группа…) и Smart Score. Заготовка, пока не заполняется.
create table baleen.wallet_labels (
  wallet     text not null,
  label      text not null,
  token      text references baleen.tokens (address) on delete cascade,  -- null — метка по всем токенам
  score      double precision,
  details    jsonb not null default '{}',
  updated_at timestamptz not null default now(),
  primary key (wallet, label)
);
create index wallet_labels_token on baleen.wallet_labels (token);

-- ── Доступ ─────────────────────────────────────────────────────────────────

alter table baleen.tiers         enable row level security;
alter table baleen.users         enable row level security;
alter table baleen.tokens        enable row level security;
alter table baleen.user_tokens   enable row level security;
alter table baleen.settings      enable row level security;
alter table baleen.token_cursor  enable row level security;
alter table baleen.positions     enable row level security;
alter table baleen.links         enable row level security;
alter table baleen.token_meta    enable row level security;
alter table baleen.wallet_labels enable row level security;

-- Политики опираются на auth.uid() и роли anon/authenticated, которые есть только в Supabase.
-- В обычном Postgres (тесты) RLS включён без политик: читать может только владелец, то есть воркер.
do $$
begin
  if not exists (select 1 from pg_namespace where nspname = 'auth') then return; end if;

  create function baleen.me() returns uuid language sql stable security definer set search_path = '' as
    'select id from baleen.users where auth_user_id = auth.uid()';
  create function baleen.is_admin() returns boolean language sql stable security definer set search_path = '' as
    'select exists (select 1 from baleen.users where auth_user_id = auth.uid() and role = ''admin'')';
  -- рыночные данные токена: публичный — всем, свой — владельцу, любой — администратору
  create function baleen.can_read(t text) returns boolean language sql stable security definer set search_path = '' as $f$
    select exists (select 1 from baleen.tokens where address = t and public)
        or exists (select 1 from baleen.user_tokens ut join baleen.users u on u.id = ut.user_id where ut.token = t and u.auth_user_id = auth.uid())
        or baleen.is_admin() $f$;

  grant usage on schema baleen to anon, authenticated;
  grant select on all tables in schema baleen to anon, authenticated;
  grant insert, delete on baleen.user_tokens to authenticated;
  grant insert, update, delete on baleen.settings, baleen.tiers to authenticated;

  create policy tiers_read on baleen.tiers for select using (true);
  create policy tiers_admin on baleen.tiers for all to authenticated using (baleen.is_admin()) with check (baleen.is_admin());
  create policy users_self on baleen.users for select to authenticated using (auth_user_id = auth.uid() or baleen.is_admin());
  create policy tokens_read on baleen.tokens for select using (baleen.can_read(address));
  create policy user_tokens_self on baleen.user_tokens for select to authenticated using (user_id = baleen.me() or baleen.is_admin());
  create policy user_tokens_add on baleen.user_tokens for insert to authenticated with check (user_id = baleen.me());
  create policy user_tokens_drop on baleen.user_tokens for delete to authenticated using (user_id = baleen.me());
  create policy settings_admin on baleen.settings for all to authenticated using (baleen.is_admin()) with check (baleen.is_admin());
  create policy cursor_read on baleen.token_cursor for select using (baleen.can_read(token));
  create policy positions_read on baleen.positions for select using (baleen.can_read(token));
  create policy links_read on baleen.links for select using (baleen.can_read(token));
  create policy meta_read on baleen.token_meta for select using (baleen.can_read(token));
  create policy labels_read on baleen.wallet_labels for select using (token is null or baleen.can_read(token));
end $$;
