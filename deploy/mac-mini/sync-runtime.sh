#!/usr/bin/env bash
set -euo pipefail

# Mirrors built LingoStep runtime files into $HOME/.local/share/lingostep
# (useful if macOS TCC blocks launchd from accessing an external /Volumes drive).
# Preserves any existing SQLite database (data/lingostep.db*) at destination.

REPO_ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/../.." && pwd)"
TARGET_DIR="${LINGOSTEP_RUNTIME_DIR:-$HOME/.local/share/lingostep}"

mkdir -p "$TARGET_DIR/data/models" "$TARGET_DIR/data/cache/tts" "$TARGET_DIR/deploy/mac-mini"

echo "==> Syncing runtime files to $TARGET_DIR ..."
rsync -a --delete "$REPO_ROOT/dist/" "$TARGET_DIR/dist/"
rsync -a --delete "$REPO_ROOT/dist-server/" "$TARGET_DIR/dist-server/"
rsync -a --delete "$REPO_ROOT/node_modules/" "$TARGET_DIR/node_modules/"
rsync -a --delete "$REPO_ROOT/deploy/mac-mini/" "$TARGET_DIR/deploy/mac-mini/"
rsync -a "$REPO_ROOT/package.json" "$TARGET_DIR/package.json"

if [ -f "$REPO_ROOT/.env" ] && [ ! -f "$TARGET_DIR/.env" ]; then
  cp "$REPO_ROOT/.env" "$TARGET_DIR/.env"
  chmod 600 "$TARGET_DIR/.env"
fi

if [ -d "$REPO_ROOT/data/models" ]; then
  rsync -a "$REPO_ROOT/data/models/" "$TARGET_DIR/data/models/"
fi
if [ -d "$REPO_ROOT/data/cache" ]; then
  rsync -a "$REPO_ROOT/data/cache/" "$TARGET_DIR/data/cache/"
fi

# Create Python venv directly inside TARGET_DIR so shebangs stay valid
if [ ! -d "$TARGET_DIR/.venv-kokoro" ]; then
  uv venv --python 3.12 "$TARGET_DIR/.venv-kokoro"
fi
uv pip install --python "$TARGET_DIR/.venv-kokoro/bin/python" \
  "kokoro-onnx>=0.4.0" soundfile numpy fastapi uvicorn pydantic

echo "==> Runtime sync complete!"
echo "Install LaunchAgents pointing here with:"
echo "  LINGOSTEP_RUNTIME_DIR=\"$TARGET_DIR\" bash deploy/mac-mini/install-launchagents.sh"
