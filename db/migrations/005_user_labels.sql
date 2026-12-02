-- Метки кошельков. Личные видит только автор; открытыми (public) их делает только администратор, видят их вошедшие.
-- Служебные метки системы (бот, служебный адрес…) живут отдельно, в wallet_labels: пользовательские с ними не смешиваются.
create table baleen.user_labels (
  id         bigserial primary key,
  user_id    uuid not null references baleen.users (id) on delete cascade,
  wallet     text not null check (wallet = lower(wallet) or wallet !~ '^0x'),   -- EVM в нижнем регистре, Solana как есть
  token_key  text,                                                              -- ключ токена; null — для всех токенов
  name       text not null check (length(name) between 1 and 40),
  category   text not null default 'other' check (category in ('mine', 'friend', 'team', 'bot', 'service', 'suspect', 'other')),
  note       text not null default '' check (length(note) <= 500),
  link       text not null default '' check (length(link) <= 300),
  public     boolean not null default false,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  check (not (public and category = 'mine'))                                    -- свой кошелёк открытым не бывает
);
-- одна метка автора на адрес и токен; открытая на адрес и токен — одна на всех
create unique index user_labels_own  on baleen.user_labels (user_id, wallet, coalesce(token_key, ''));
create unique index user_labels_open on baleen.user_labels (wallet, coalesce(token_key, '')) where public;
create index user_labels_wallet on baleen.user_labels (wallet);

alter table baleen.user_labels enable row level security;

-- читать через Supabase: свои метки и открытые; пишет сейчас воркер под ролью-владельцем, где правила проверяет код
do $$
begin
  if not exists (select 1 from pg_namespace where nspname = 'auth') then return; end if;
  grant select on baleen.user_labels to authenticated;
  create policy user_labels_read on baleen.user_labels for select to authenticated using (user_id = baleen.me() or public);
end $$;
