#!/bin/sh
# Ночная копия схемы baleen из Postgres (Supabase в Docker): /var/backups/baleen/baleen-<дата>.sql.gz, хранится 14 последних.
# Ставится вместе с deploy/baleen-pg-backup.{service,timer}. Восстановление (в пустую схему):
#   gunzip -c /var/backups/baleen/baleen-<дата>.sql.gz | docker exec -i supabase-db psql -U supabase_admin -d postgres
set -eu
DIR=/var/backups/baleen
KEEP=14
mkdir -p "$DIR"
chmod 700 "$DIR"
OUT="$DIR/baleen-$(date -u +%Y-%m-%d).sql.gz"
docker exec supabase-db pg_dump -U supabase_admin -d postgres --schema=baleen --no-owner --clean --if-exists | gzip -9 > "$OUT.tmp"
mv "$OUT.tmp" "$OUT"
ls -1t "$DIR"/baleen-*.sql.gz | tail -n +$((KEEP + 1)) | xargs -r rm -f
echo "копия $OUT $(stat -c %s "$OUT") байт"
