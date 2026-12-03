-- Журнал входов: одна строка на успешный вход подписью (адрес и время, больше ничего). Статистика подключений в админке.
-- allowed — хватило ли остатка токена доступа на момент входа; balance — этот остаток (null, если RPC не ответил).
create table baleen.logins (
  id      bigserial primary key,
  wallet  text not null check (wallet = lower(wallet) or wallet !~ '^0x'),
  at      timestamptz not null default now(),
  allowed boolean not null default false,
  balance double precision
);
create index logins_at on baleen.logins (at);
create index logins_wallet_at on baleen.logins (wallet, at);

-- читает и пишет только сервер под ролью-владельцем; пользователям базы журнал не виден
alter table baleen.logins enable row level security;
