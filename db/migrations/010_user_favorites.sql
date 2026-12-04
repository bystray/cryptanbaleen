-- Избранные токены вошедшего (звёздочка в списке токенов): только ключи токенов сайта, порядок — как поставлены.
create table baleen.user_favorites (
  user_id    uuid not null references baleen.users (id) on delete cascade,
  token_key  text not null check (token_key ~ '^[A-Za-z0-9_-]{1,64}$'),
  position   integer not null default 0,
  created_at timestamptz not null default now(),
  primary key (user_id, token_key)
);

alter table baleen.user_favorites enable row level security;

-- список виден и меняется только владельцем (как user_wallets)
do $$
begin
  if not exists (select 1 from pg_namespace where nspname = 'auth') then return; end if;
  grant select, insert, update, delete on baleen.user_favorites to authenticated;
  create policy user_favorites_self on baleen.user_favorites for all to authenticated
    using (user_id = baleen.me()) with check (user_id = baleen.me());
end $$;
