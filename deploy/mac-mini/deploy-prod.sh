#!/usr/bin/env bash
set -euo pipefail

# Safe 1-command production deploy on Mac mini M4:
#   1. Require clean working tree & switch to 'main'
#   2. Back up live SQLite DB before changing anything
#   3. Fetch & merge SOURCE_REF (default: origin/dev)
#   4. Verify src/data/, run lint + tests + Vite build + server bundle
#      (auto-rolls back via git reset --hard if anything fails)
#   5. Pre-warm any newly added curriculum TTS phrases & unload Kokoro ONNX
#   6. Push verified 'main' back to origin & reload com.lingostep.web

REPO_ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/../.." && pwd)"
cd "$REPO_ROOT"

SOURCE_REF="${1:-origin/dev}"

if ! git diff --quiet || ! git diff --cached --quiet; then
  echo "Error: working tree has uncommitted changes. Commit or stash them before deploying."
  exit 1
fi

git checkout main
PREV_SHA="$(git rev-parse HEAD)"

echo "==> [1/6] Backing up live SQLite database..."
bash deploy/mac-mini/backup-sqlite.sh

echo "==> [2/6] Fetching origin and merging $SOURCE_REF into main..."
git fetch origin
if ! git merge --no-edit "$SOURCE_REF"; then
  echo "Merge conflict detected! Aborting merge and keeping previous production build."
  git merge --abort || true
  exit 1
fi

rollback_on_error() {
  echo ""
  echo "Deploy verification failed! Rolling back main to $PREV_SHA..."
  git reset --hard "$PREV_SHA"
  exit 1
}

echo "==> [3/6] Checking required curriculum files..."
if [ ! -f src/data/curriculum.ts ] || [ ! -f src/data/practiceData.ts ]; then
  echo "Error: missing src/data/curriculum.ts or src/data/practiceData.ts!"
  rollback_on_error
fi

echo "==> [4/6] Installing deps, running tests, and building production bundles..."
NODE_ENV=development npm install || rollback_on_error
NODE_ENV=development npm run verify || rollback_on_error
NODE_ENV=production npm run build || rollback_on_error
npm run build:server || rollback_on_error

echo "==> [5/6] Pre-warming any new TTS cache phrases..."
npm run prewarm:tts || echo "Warning: TTS pre-warm had a non-zero exit (continuing deploy)."

echo "==> [6/6] Pushing verified main & reloading com.lingostep.web..."
git push origin main
launchctl kickstart -k "gui/$(id -u)/com.lingostep.web"
sleep 1
bash deploy/mac-mini/status.sh
