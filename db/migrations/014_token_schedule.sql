-- Расписание автообновления раздела Tokens: одна строка. every_hours = 0 — выключено.
create table baleen.token_schedule (
  id          boolean primary key default true check (id),
  every_hours int not null default 24 check (every_hours in (0, 6, 12, 24, 72, 168)),
  next_run    timestamptz,
  last_run    jsonb            -- {at, wallets, failed, checked, unanswered, error}
);

-- по умолчанию раз в день, ближайшие 04:00 UTC; время меняется в интерфейсе
insert into baleen.token_schedule (next_run) values (date_trunc('day', now()) + interval '1 day 4 hours');

alter table baleen.token_schedule enable row level security;
