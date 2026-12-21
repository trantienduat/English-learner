#!/usr/bin/env bash
set -euo pipefail

# Safe online SQLite backup (WAL-compatible) with 14-backup retention
REPO_ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/../.." && pwd)"
RUNTIME_ROOT="${LINGOSTEP_RUNTIME_DIR:-$REPO_ROOT}"
DB_PATH="${SQLITE_DB_PATH:-$RUNTIME_ROOT/data/lingostep.db}"

ICLOUD_DIR="$HOME/Library/Mobile Documents/com~apple~CloudDocs/LingoStep-Backups"
if [ -n "${BACKUP_DIR:-}" ]; then
  TARGET_DIR="$BACKUP_DIR"
elif [ -d "$HOME/Library/Mobile Documents/com~apple~CloudDocs" ]; then
  TARGET_DIR="$ICLOUD_DIR"
else
  TARGET_DIR="$RUNTIME_ROOT/data/backups"
fi

if [ ! -f "$DB_PATH" ]; then
  echo "Database not found yet at $DB_PATH — skipping backup."
  exit 0
fi

mkdir -p "$TARGET_DIR"
STAMP="$(date +%Y%m%d-%H%M%S)"
OUT_FILE="$TARGET_DIR/lingostep-${STAMP}.db"

sqlite3 "$DB_PATH" ".backup '$OUT_FILE'"
echo "SQLite backup created: $OUT_FILE"

# Space-safe retention: keep the 14 newest lingostep-*.db backups
backups=()
while IFS= read -r file; do
  [ -n "$file" ] && backups+=("$file")
done < <(find "$TARGET_DIR" -maxdepth 1 -type f -name 'lingostep-*.db' -print0 | xargs -0 ls -1t 2>/dev/null || true)

if [ "${#backups[@]}" -gt 14 ]; then
  for old_file in "${backups[@]:14}"; do
    rm -f -- "$old_file"
  done
fi
