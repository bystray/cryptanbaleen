-- Один раз на сервере, под администратором базы Supabase (supabase_admin), до первой миграции:
--   docker exec -i supabase-db psql -U supabase_admin -d postgres -v pw="<пароль baleen_app>" < db/setup.sql
-- Роль baleen_app — владелец схемы baleen: под ней сайт пишет и читает расчёт (RLS владельца не ограничивает)
-- и применяет миграции (node scripts/pg.mjs migrate). Пароль хранится только в /etc/baleen/pg.env на сервере.
\set ON_ERROR_STOP on
create role baleen_app login password :'pw';
create schema baleen authorization baleen_app;
-- политики RLS вызывают auth.uid() из функций, которые выполняются от имени владельца
grant usage on schema auth to baleen_app;
grant execute on function auth.uid() to baleen_app;
-- без этого Postgres отдаёт double precision с 15 знаками и последние цифры теряются (пулер не передаёт параметры клиента);
-- после изменения перезапустить пулер: docker restart supabase-pooler
alter role baleen_app set extra_float_digits = 3;
