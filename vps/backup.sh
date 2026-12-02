#!/bin/sh
set -eu
cd "$(dirname "$0")"
umask 077
STAMP="$(date -u +%Y%m%dT%H%M%SZ)"
TARGET="/opt/foru-team-hub/v2/backups/$STAMP"
mkdir -p "$TARGET"
docker compose exec -T db pg_dump -U foru_admin -d foru_team -Fc > "$TARGET/database.dump"
tar -czf "$TARGET/files.tgz" -C /opt/foru-team-hub/v2/data .
cp .env "$TARGET/runtime.env"
sha256sum "$TARGET/database.dump" "$TARGET/files.tgz" > "$TARGET/checksums.txt"
echo "Backup stored at $TARGET"
