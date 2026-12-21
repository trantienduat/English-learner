#!/usr/bin/env bash
set -euo pipefail

# One-command low-RAM 24/7 setup for LingoStep on Mac mini M4 (Apple Silicon)
REPO_ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/../.." && pwd)"
cd "$REPO_ROOT"

echo "==> [1/5] Checking Homebrew & installing missing system packages..."
if ! command -v brew >/dev/null 2>&1; then
  echo "Homebrew not found. Install it first from https://brew.sh"
  exit 1
fi

MISSING_PKGS=()
command -v node >/dev/null 2>&1 || MISSING_PKGS+=("node")
command -v ffmpeg >/dev/null 2>&1 || MISSING_PKGS+=("ffmpeg")
command -v whisper-server >/dev/null 2>&1 || MISSING_PKGS+=("whisper-cpp")
command -v cloudflared >/dev/null 2>&1 || MISSING_PKGS+=("cloudflared")
command -v uv >/dev/null 2>&1 || MISSING_PKGS+=("uv")

if [ "${#MISSING_PKGS[@]}" -gt 0 ]; then
  echo "    Installing: ${MISSING_PKGS[*]}"
  brew install "${MISSING_PKGS[@]}"
else
  echo "    All required system packages already installed."
fi

echo "==> [2/5] Downloading quantized Whisper (q5_1) & Kokoro ONNX INT8 models..."
mkdir -p "$REPO_ROOT/data/models" "$REPO_ROOT/data/cache/tts" "$HOME/.local/state/lingostep/logs"

WHISPER_MODEL="$REPO_ROOT/data/models/ggml-base.en-q5_1.bin"
if [ ! -f "$WHISPER_MODEL" ]; then
  curl -fL \
    "https://huggingface.co/ggerganov/whisper.cpp/resolve/main/ggml-base.en-q5_1.bin" \
    -o "$WHISPER_MODEL"
else
  echo "    Whisper model already exists: $WHISPER_MODEL"
fi

KOKORO_MODEL="$REPO_ROOT/data/models/kokoro-v1.0.int8.onnx"
if [ ! -f "$KOKORO_MODEL" ]; then
  curl -fL \
    "https://github.com/thewh1teagle/kokoro-onnx/releases/download/model-files-v1.0/kokoro-v1.0.int8.onnx" \
    -o "$KOKORO_MODEL"
else
  echo "    Kokoro ONNX model already exists: $KOKORO_MODEL"
fi

KOKORO_VOICES="$REPO_ROOT/data/models/voices-v1.0.bin"
if [ ! -f "$KOKORO_VOICES" ]; then
  curl -fL \
    "https://github.com/thewh1teagle/kokoro-onnx/releases/download/model-files-v1.0/voices-v1.0.bin" \
    -o "$KOKORO_VOICES"
else
  echo "    Kokoro voices file already exists: $KOKORO_VOICES"
fi

echo "==> [3/5] Setting up Python venv (uv) for kokoro-onnx (zero PyTorch)..."
VENV_DIR="$REPO_ROOT/.venv-kokoro"
if [ ! -d "$VENV_DIR" ]; then
  uv venv --python 3.12 "$VENV_DIR"
fi
uv pip install --python "$VENV_DIR/bin/python" \
  "kokoro-onnx>=0.4.0" soundfile numpy fastapi uvicorn pydantic

echo "==> [4/5] Installing Node.js dependencies & building LingoStep..."
if [ -f "$REPO_ROOT/package-lock.json" ]; then
  npm ci
else
  npm install
fi
npm run build
npm run build:server

echo "==> [5/5] Preparing .env file..."
if [ ! -f "$REPO_ROOT/.env" ]; then
  cat > "$REPO_ROOT/.env" <<'EOF'
# --- App & Self-Hosted URL ---
APP_URL="http://localhost:3000"
HOST="127.0.0.1"
PORT="3000"
NODE_ENV="production"

# --- Self-Managed Google OAuth 2.0 (fill in before public launch) ---
GOOGLE_CLIENT_ID=""
GOOGLE_CLIENT_SECRET=""

# --- Private Group Access Control ---
ADMIN_EMAIL="trantienduat98@gmail.com,trantienduat98extra@gmail.com"
ALLOWED_MEMBERS=""

# --- Embedded SQLite Database & Persistent Disk Cache ---
SQLITE_DB_PATH="./data/lingostep.db"
TTS_CACHE_DIR="./data/cache"
LINGOSTEP_DATA_DIR="./data"
TTS_MEM_CACHE_ENTRIES="16"

# --- Local AI Sidecars on Mac mini M4 ($0, 100% offline-capable) ---
LOCAL_TTS_URL="http://127.0.0.1:8880"
LOCAL_TTS_VOICE="af_heart"
KOKORO_IDLE_UNLOAD_SEC="600"
LOCAL_WHISPER_URL="http://127.0.0.1:8881"
EOF
  chmod 600 "$REPO_ROOT/.env"
  echo "    Created $REPO_ROOT/.env (chmod 600)"
else
  echo "    Existing .env preserved."
fi

echo ""
echo "Setup complete!"
echo "Next steps:"
echo "  1. Run: bash deploy/mac-mini/install-launchagents.sh"
echo "  2. Run: npm run prewarm:tts"
echo "  3. Fill APP_URL, GOOGLE_CLIENT_ID, and GOOGLE_CLIENT_SECRET in .env"
echo "  4. Connect Cloudflare Tunnel to http://127.0.0.1:3000"
