-- Журнал задач: каждый расчёт токена и поиск настроек — строка в jobs, его этапы с ходом — строки в job_steps.
-- Пишет только процесс сайта (роль-владелец схемы). Задача переживает перезапуск сервиса: при старте идущие задачи
-- без свежего пульса помечаются прерванными и ставятся заново (resumed_from), расчёт продолжается с места остановки
-- по своим кэшам и курсорам. Как crypton.job_runs в cryptanclub, но этапы — отдельной таблицей.

create table baleen.jobs (
  id            bigserial primary key,
  kind          text not null check (kind in ('build', 'refresh', 'discover')),  -- первый расчёт, дочитка, поиск настроек
  token_key     text,                     -- ключ токена (нет у поиска настроек до его конца)
  address       text,                     -- адрес токена
  status        text not null default 'running'
                check (status in ('queued', 'running', 'done', 'failed', 'cancelled', 'interrupted')),
  source        text not null default 'admin' check (source in ('admin', 'timer', 'adder', 'resume', 'cli')),
  requested_by  text,                     -- кошелёк администратора
  created_at    timestamptz not null default now(),
  started_at    timestamptz,
  finished_at   timestamptz,
  heartbeat_at  timestamptz,              -- процесс жив: обновляется раз в 10 секунд
  stage         text,                     -- ключ текущего этапа
  cancel_requested_at timestamptz,        -- кнопка «Снять»: задача остановится на ближайшей отметке хода
  resumed_from  bigint references baleen.jobs (id) on delete set null,
  attempt       integer not null default 1,
  result        jsonb,
  error         text
);
create index jobs_recent on baleen.jobs (created_at desc);
create index jobs_token on baleen.jobs (token_key, created_at desc);
create index jobs_active on baleen.jobs (status) where status in ('queued', 'running');

create table baleen.job_steps (
  job_id      bigint not null references baleen.jobs (id) on delete cascade,
  seq         integer not null,
  key         text not null,
  label       text not null,
  status      text not null default 'pending' check (status in ('pending', 'running', 'done', 'failed', 'skipped')),
  done        double precision,
  total       double precision,
  unit        text,                       -- «подписей», «транзакций», «блоков»
  note        text,
  started_at  timestamptz,
  finished_at timestamptz,
  updated_at  timestamptz,
  primary key (job_id, key)
);

alter table baleen.jobs enable row level security;
alter table baleen.job_steps enable row level security;
