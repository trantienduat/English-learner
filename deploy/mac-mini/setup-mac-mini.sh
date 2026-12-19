#!/usr/bin/env bash
set -euo pipefail

# One-command setup for LingoStep on Mac mini M4 (macOS Apple Silicon)
REPO_ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/../.." && pwd)"
cd "$REPO_ROOT"

echo "==> [1/5] Checking Homebrew & installing system packages..."
if ! command -v brew >/dev/null 2>&1; then
  echo "Homebrew not found. Install it first from https://brew.sh"
  exit 1
fi

brew install node ffmpeg espeak-ng whisper-cpp cloudflared python@3.12

echo "==> [2/5] Downloading Whisper base.en model (ggml-base.en.bin)..."
mkdir -p "$REPO_ROOT/data/models" "$REPO_ROOT/data/cache" "$REPO_ROOT/data/logs"
WHISPER_MODEL="$REPO_ROOT/data/models/ggml-base.en.bin"
if [ ! -f "$WHISPER_MODEL" ]; then
  curl -fL \
    "https://huggingface.co/ggerganov/whisper.cpp/resolve/main/ggml-base.en.bin" \
    -o "$WHISPER_MODEL"
else
  echo "    Whisper model already exists: $WHISPER_MODEL"
fi

echo "==> [3/5] Setting up Python venv for Kokoro-82M TTS..."
PY_BIN="$(brew --prefix python@3.12)/bin/python3.12"
if [ ! -x "$PY_BIN" ]; then
  PY_BIN="$(command -v python3)"
fi

VENV_DIR="$REPO_ROOT/.venv-kokoro"
if [ ! -d "$VENV_DIR" ]; then
  "$PY_BIN" -m venv "$VENV_DIR"
fi
"$VENV_DIR/bin/pip" install --upgrade pip
"$VENV_DIR/bin/pip" install "kokoro>=0.9.4" "misaki[en]" soundfile fastapi uvicorn pydantic

echo "==> [4/5] Installing Node.js dependencies & building LingoStep..."
npm ci
npm run build

echo "==> [5/5] Preparing .env file..."
if [ ! -f "$REPO_ROOT/.env" ]; then
  cp "$REPO_ROOT/.env.example" "$REPO_ROOT/.env"
  echo "    Created $REPO_ROOT/.env — fill in APP_URL, GOOGLE_CLIENT_ID, and GOOGLE_CLIENT_SECRET!"
else
  echo "    Existing .env preserved."
fi

echo ""
echo "Setup complete!"
echo "Next steps:"
echo "  1. Edit $REPO_ROOT/.env (set APP_URL, GOOGLE_CLIENT_ID, GOOGLE_CLIENT_SECRET, NODE_ENV=production)"
echo "  2. Run: bash deploy/mac-mini/install-launchagents.sh"
echo "  3. Connect Cloudflare Tunnel to http://127.0.0.1:3000"
