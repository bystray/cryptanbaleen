-- Анализ создателя запуска (вкладка Dev): отдельный вид задачи в журнале, запускает только администратор.
alter table baleen.jobs drop constraint if exists jobs_kind_check;
alter table baleen.jobs add constraint jobs_kind_check check (kind in ('build', 'refresh', 'discover', 'dev'));
