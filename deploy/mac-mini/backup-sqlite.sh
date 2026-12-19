#!/usr/bin/env bash
set -euo pipefail

# Safe online SQLite backup (WAL-compatible) with 14-day retention
REPO_ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/../.." && pwd)"
DB_PATH="${SQLITE_DB_PATH:-$REPO_ROOT/data/lingostep.db}"

ICLOUD_DIR="$HOME/Library/Mobile Documents/com~apple~CloudDocs/LingoStep-Backups"
if [ -n "${BACKUP_DIR:-}" ]; then
  TARGET_DIR="$BACKUP_DIR"
elif [ -d "$HOME/Library/Mobile Documents/com~apple~CloudDocs" ]; then
  TARGET_DIR="$ICLOUD_DIR"
else
  TARGET_DIR="$REPO_ROOT/data/backups"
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

# Keep last 14 backups
ls -1t "$TARGET_DIR"/lingostep-*.db 2>/dev/null | tail -n +15 | xargs -r rm -f
