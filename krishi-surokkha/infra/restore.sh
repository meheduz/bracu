#!/usr/bin/env bash
# Restore a backup made by backup.sh. DESTRUCTIVE: replaces the current database and media.
#   ./restore.sh /var/backups/krishi/20261203T021500Z
# Same environment settings as backup.sh. Asks for confirmation unless RESTORE_CONFIRM=yes.
set -euo pipefail
cd "$(dirname "$0")"
SRC=${1:?usage: restore.sh <backup folder>}
DC=(docker compose -p "${COMPOSE_PROJECT:-infra}" ${ENV_FILE:+--env-file "$ENV_FILE"})

(cd "$SRC" && (sha256sum -c SHA256SUMS 2>/dev/null || shasum -a 256 -c SHA256SUMS)) || { echo "checksum mismatch: backup is damaged" >&2; exit 1; }
if [[ "${RESTORE_CONFIRM:-}" != "yes" ]]; then
  read -r -p "Replace the live database and media with $SRC? Type RESTORE: " answer
  [[ "$answer" == "RESTORE" ]] || { echo "cancelled"; exit 1; }
fi

TMP=$(mktemp -d); trap 'rm -rf "$TMP"' EXIT
for f in krishi.dump media.tar.gz; do
  if [[ -f "$SRC/$f.gpg" ]]; then
    gpg --batch --yes --pinentry-mode loopback --passphrase-file "${BACKUP_PASSPHRASE_FILE:?encrypted backup: set BACKUP_PASSPHRASE_FILE}" -d -o "$TMP/$f" "$SRC/$f.gpg"
  else
    cp "$SRC/$f" "$TMP/$f"
  fi
done

echo "stopping api and worker"
"${DC[@]}" stop api worker
echo "restoring database"
# Drops and recreates only the app's schema, so on Supabase nothing outside it is touched.
"${DC[@]}" run --rm -T --no-deps --entrypoint bash api -c '
  set -euo pipefail
  url="${KS_DATABASE_URL/+psycopg/}"
  psql "$url" -v ON_ERROR_STOP=1 -q -c "DROP SCHEMA IF EXISTS \"$KS_DB_SCHEMA\" CASCADE;"
  # the dump recreates the schema itself (pg_dump -n writes CREATE SCHEMA)
  pg_restore -d "$url" --no-owner --no-privileges --exit-on-error' < "$TMP/krishi.dump"
echo "restoring media"
"${DC[@]}" run --rm -T --no-deps --entrypoint sh api -c "rm -rf /data/media/* && tar -C /data -xzf -" < "$TMP/media.tar.gz"
echo "starting api and worker (migrations run first)"
"${DC[@]}" up -d migrate api worker
echo "restore complete"
