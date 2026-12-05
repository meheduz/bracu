#!/usr/bin/env bash
# Nightly backup: database (pg_dump custom format) + uploaded media, with checksums and retention.
# Run from cron on the server, e.g.  15 2 * * *  /opt/krishi/infra/backup.sh >> /var/log/krishi-backup.log 2>&1
# Settings (environment): BACKUP_DIR (default /var/backups/krishi), KEEP_DAYS (default 14),
#   COMPOSE_PROJECT (default infra), BACKUP_PASSPHRASE_FILE (optional: encrypt with gpg, AES-256).
# Copy BACKUP_DIR off the server as well (rsync/rclone); a backup on the same disk is not a backup.
set -euo pipefail
cd "$(dirname "$0")"
BACKUP_DIR=${BACKUP_DIR:-/var/backups/krishi}
KEEP_DAYS=${KEEP_DAYS:-14}
DC=(docker compose -p "${COMPOSE_PROJECT:-infra}" ${ENV_FILE:+--env-file "$ENV_FILE"})
STAMP=$(date -u +%Y%m%dT%H%M%SZ)
OUT="$BACKUP_DIR/$STAMP"
mkdir -p "$OUT"
chmod 700 "$BACKUP_DIR" "$OUT"

echo "[$STAMP] dumping database"
# Runs pg_dump in a one-off api container, which has the database URL and a matching client, whether the database
# is Supabase or the local db container. Only the app's schema is dumped.
"${DC[@]}" run --rm -T --no-deps --entrypoint bash api -c \
  'pg_dump "${KS_DATABASE_URL/+psycopg/}" -n "$KS_DB_SCHEMA" -Fc --no-owner --no-privileges' > "$OUT/krishi.dump"
echo "[$STAMP] archiving media"
"${DC[@]}" exec -T api tar -C /data -czf - media > "$OUT/media.tar.gz"

if [[ -n "${BACKUP_PASSPHRASE_FILE:-}" ]]; then
  for f in krishi.dump media.tar.gz; do
    gpg --batch --yes --pinentry-mode loopback --passphrase-file "$BACKUP_PASSPHRASE_FILE" --symmetric --cipher-algo AES256 -o "$OUT/$f.gpg" "$OUT/$f"
    rm "$OUT/$f"
  done
fi
(cd "$OUT" && sha256sum ./* > SHA256SUMS 2>/dev/null || shasum -a 256 ./* > SHA256SUMS)
[[ $(stat -c %s "$OUT"/krishi.dump* 2>/dev/null || stat -f %z "$OUT"/krishi.dump*) -gt 1000 ]] || { echo "database dump is suspiciously small" >&2; exit 1; }

find "$BACKUP_DIR" -mindepth 1 -maxdepth 1 -type d -mtime +"$KEEP_DAYS" -exec rm -rf {} +
echo "[$STAMP] done: $OUT"
