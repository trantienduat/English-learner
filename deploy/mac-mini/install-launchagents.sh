#!/usr/bin/env bash
set -euo pipefail

# Installs and starts low-RAM macOS LaunchAgents for 24/7 operation on Mac mini M4:
#   - com.lingostep.kokoro-tts  (127.0.0.1:8880 — ONNX INT8, lazy load + idle auto-unload)
#   - com.lingostep.whisper-stt (127.0.0.1:8881 — ggml-base.en-q5_1.bin, 4 threads)
#   - com.lingostep.web         (127.0.0.1:3000 — bundled server.mjs, max heap 96 MB)
#   - com.lingostep.backup      (daily at 03:00 — online SQLite backup)

REPO_ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/../.." && pwd)"
RUNTIME_ROOT="${LINGOSTEP_RUNTIME_DIR:-$REPO_ROOT}"
AGENTS_DIR="$HOME/Library/LaunchAgents"
LOG_DIR="$HOME/.local/state/lingostep/logs"
BREW_PREFIX="$(brew --prefix 2>/dev/null || echo /opt/homebrew)"
NODE_BIN="$(command -v node)"
WHISPER_BIN="$(command -v whisper-server || echo "$BREW_PREFIX/bin/whisper-server")"
UVICORN_BIN="$RUNTIME_ROOT/.venv-kokoro/bin/uvicorn"

mkdir -p "$AGENTS_DIR" "$LOG_DIR"

write_and_load() {
  local label="$1"
  local plist_path="$AGENTS_DIR/${label}.plist"
  cat > "$plist_path"
  launchctl bootout "gui/$(id -u)" "$plist_path" >/dev/null 2>&1 || true
  launchctl bootstrap "gui/$(id -u)" "$plist_path"
  echo "Loaded LaunchAgent: $label (runtime: $RUNTIME_ROOT)"
}

# 1. Kokoro-82M ONNX INT8 Local TTS (lazy load + 10-min idle auto-unload)
write_and_load "com.lingostep.kokoro-tts" <<EOF
<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0">
<dict>
  <key>Label</key><string>com.lingostep.kokoro-tts</string>
  <key>WorkingDirectory</key><string>${RUNTIME_ROOT}/deploy/mac-mini</string>
  <key>ProgramArguments</key>
  <array>
    <string>${UVICORN_BIN}</string>
    <string>kokoro_server:app</string>
    <string>--host</string><string>127.0.0.1</string>
    <string>--port</string><string>8880</string>
    <string>--workers</string><string>1</string>
    <string>--no-access-log</string>
  </array>
  <key>EnvironmentVariables</key>
  <dict>
    <key>PATH</key><string>${BREW_PREFIX}/bin:/usr/local/bin:/usr/bin:/bin</string>
    <key>KOKORO_MODEL_DIR</key><string>${RUNTIME_ROOT}/data/models</string>
    <key>KOKORO_IDLE_UNLOAD_SEC</key><string>600</string>
    <key>OMP_NUM_THREADS</key><string>4</string>
  </dict>
  <key>RunAtLoad</key><true/>
  <key>KeepAlive</key><true/>
  <key>StandardOutPath</key><string>${LOG_DIR}/kokoro.out.log</string>
  <key>StandardErrorPath</key><string>${LOG_DIR}/kokoro.err.log</string>
</dict>
</plist>
EOF

# 2. Whisper.cpp Quantized (q5_1) Local STT
write_and_load "com.lingostep.whisper-stt" <<EOF
<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0">
<dict>
  <key>Label</key><string>com.lingostep.whisper-stt</string>
  <key>WorkingDirectory</key><string>${RUNTIME_ROOT}</string>
  <key>ProgramArguments</key>
  <array>
    <string>${WHISPER_BIN}</string>
    <string>-m</string><string>${RUNTIME_ROOT}/data/models/ggml-base.en-q5_1.bin</string>
    <string>--host</string><string>127.0.0.1</string>
    <string>--port</string><string>8881</string>
    <string>-t</string><string>4</string>
  </array>
  <key>RunAtLoad</key><true/>
  <key>KeepAlive</key><true/>
  <key>StandardOutPath</key><string>${LOG_DIR}/whisper.out.log</string>
  <key>StandardErrorPath</key><string>${LOG_DIR}/whisper.err.log</string>
</dict>
</plist>
EOF

# 3. LingoStep Bundled Web + API Server (Node.js + SQLite, 96 MB V8 heap cap)
write_and_load "com.lingostep.web" <<EOF
<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0">
<dict>
  <key>Label</key><string>com.lingostep.web</string>
  <key>WorkingDirectory</key><string>${RUNTIME_ROOT}</string>
  <key>ProgramArguments</key>
  <array>
    <string>${NODE_BIN}</string>
    <string>--max-old-space-size=96</string>
    <string>${RUNTIME_ROOT}/dist-server/server.mjs</string>
  </array>
  <key>EnvironmentVariables</key>
  <dict>
    <key>PATH</key><string>${BREW_PREFIX}/bin:/usr/local/bin:/usr/bin:/bin</string>
    <key>NODE_ENV</key><string>production</string>
    <key>HOST</key><string>127.0.0.1</string>
    <key>PORT</key><string>3000</string>
  </dict>
  <key>RunAtLoad</key><true/>
  <key>KeepAlive</key><true/>
  <key>StandardOutPath</key><string>${LOG_DIR}/web.out.log</string>
  <key>StandardErrorPath</key><string>${LOG_DIR}/web.err.log</string>
</dict>
</plist>
EOF

# 4. Daily SQLite Backup at 03:00
write_and_load "com.lingostep.backup" <<EOF
<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0">
<dict>
  <key>Label</key><string>com.lingostep.backup</string>
  <key>ProgramArguments</key>
  <array>
    <string>/bin/bash</string>
    <string>${RUNTIME_ROOT}/deploy/mac-mini/backup-sqlite.sh</string>
  </array>
  <key>EnvironmentVariables</key>
  <dict>
    <key>PATH</key><string>${BREW_PREFIX}/bin:/usr/local/bin:/usr/bin:/bin</string>
    <key>LINGOSTEP_RUNTIME_DIR</key><string>${RUNTIME_ROOT}</string>
    <key>SQLITE_DB_PATH</key><string>${RUNTIME_ROOT}/data/lingostep.db</string>
  </dict>
  <key>StartCalendarInterval</key>
  <dict>
    <key>Hour</key><integer>3</integer>
    <key>Minute</key><integer>0</integer>
  </dict>
  <key>StandardOutPath</key><string>${LOG_DIR}/backup.out.log</string>
  <key>StandardErrorPath</key><string>${LOG_DIR}/backup.err.log</string>
</dict>
</plist>
EOF

echo ""
echo "All LingoStep LaunchAgents installed! Verify status:"
echo "  bash deploy/mac-mini/status.sh"
