# postgres 4.2.0 (porsager/postgres)

Клиент Postgres без зависимостей, скопирован как есть из npm-пакета `postgres@4.2.0` (src/, без cf.js для Cloudflare).
Лежит в репозитории, потому что на сервере нет npm: код выкладывается через `git pull`.
Обновление: `npm pack postgres@<версия>`, заменить файлы src/*.js, поправить версию здесь и в src/pg-store.mjs.
