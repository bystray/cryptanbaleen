-- «Мои кошельки»: публичные адреса, которые пользователь отметил своими, чтобы видеть себя в Заливе.
-- Подписью не подтверждаются: только подсветка и сумма позиций, в тариф и доступ не засчитываются.
create table baleen.user_wallets (
  user_id    uuid not null references baleen.users (id) on delete cascade,
  wallet     text not null check (wallet = lower(wallet) or wallet !~ '^0x'),   -- EVM в нижнем регистре, Solana как есть
  label      text not null default '' check (length(label) <= 40),
  position   integer not null default 0,
  created_at timestamptz not null default now(),
  primary key (user_id, wallet)
);
create index user_wallets_wallet on baleen.user_wallets (wallet);

alter table baleen.user_wallets enable row level security;

-- список виден и меняется только владельцем (как user_tokens); пишет сейчас воркер под ролью-владельцем
do $$
begin
  if not exists (select 1 from pg_namespace where nspname = 'auth') then return; end if;
  grant select, insert, update, delete on baleen.user_wallets to authenticated;
  create policy user_wallets_self on baleen.user_wallets for all to authenticated
    using (user_id = baleen.me()) with check (user_id = baleen.me());
end $$;
