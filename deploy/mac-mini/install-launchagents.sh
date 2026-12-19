#!/usr/bin/env bash
set -euo pipefail

# Installs and starts macOS LaunchAgents for 24/7 operation on Mac mini M4:
#   - com.lingostep.kokoro-tts  (127.0.0.1:8880)
#   - com.lingostep.whisper-stt (127.0.0.1:8881)
#   - com.lingostep.web         (127.0.0.1:3000)
#   - com.lingostep.backup      (daily at 03:00)

REPO_ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/../.." && pwd)"
AGENTS_DIR="$HOME/Library/LaunchAgents"
LOG_DIR="$REPO_ROOT/data/logs"
BREW_PREFIX="$(brew --prefix 2>/dev/null || echo /opt/homebrew)"
NODE_BIN="$(command -v node)"
WHISPER_BIN="$(command -v whisper-server || echo "$BREW_PREFIX/bin/whisper-server")"
UVICORN_BIN="$REPO_ROOT/.venv-kokoro/bin/uvicorn"

mkdir -p "$AGENTS_DIR" "$LOG_DIR"

write_and_load() {
  local label="$1"
  local plist_path="$AGENTS_DIR/${label}.plist"
  cat > "$plist_path"
  launchctl bootout "gui/$(id -u)" "$plist_path" >/dev/null 2>&1 || true
  launchctl bootstrap "gui/$(id -u)" "$plist_path"
  echo "Loaded LaunchAgent: $label"
}

# 1. Kokoro-82M Local TTS
write_and_load "com.lingostep.kokoro-tts" <<EOF
<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0">
<dict>
  <key>Label</key><string>com.lingostep.kokoro-tts</string>
  <key>WorkingDirectory</key><string>${REPO_ROOT}/deploy/mac-mini</string>
  <key>ProgramArguments</key>
  <array>
    <string>${UVICORN_BIN}</string>
    <string>kokoro_server:app</string>
    <string>--host</string><string>127.0.0.1</string>
    <string>--port</string><string>8880</string>
  </array>
  <key>EnvironmentVariables</key>
  <dict>
    <key>PATH</key><string>${BREW_PREFIX}/bin:/usr/local/bin:/usr/bin:/bin</string>
    <key>PYTORCH_ENABLE_MPS_FALLBACK</key><string>1</string>
  </dict>
  <key>RunAtLoad</key><true/>
  <key>KeepAlive</key><true/>
  <key>StandardOutPath</key><string>${LOG_DIR}/kokoro.out.log</string>
  <key>StandardErrorPath</key><string>${LOG_DIR}/kokoro.err.log</string>
</dict>
</plist>
EOF

# 2. Whisper.cpp Local STT
write_and_load "com.lingostep.whisper-stt" <<EOF
<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0">
<dict>
  <key>Label</key><string>com.lingostep.whisper-stt</string>
  <key>WorkingDirectory</key><string>${REPO_ROOT}</string>
  <key>ProgramArguments</key>
  <array>
    <string>${WHISPER_BIN}</string>
    <string>-m</string><string>${REPO_ROOT}/data/models/ggml-base.en.bin</string>
    <string>--host</string><string>127.0.0.1</string>
    <string>--port</string><string>8881</string>
    <string>-l</string><string>en</string>
  </array>
  <key>RunAtLoad</key><true/>
  <key>KeepAlive</key><true/>
  <key>StandardOutPath</key><string>${LOG_DIR}/whisper.out.log</string>
  <key>StandardErrorPath</key><string>${LOG_DIR}/whisper.err.log</string>
</dict>
</plist>
EOF

# 3. LingoStep Web + API Server (Node.js + SQLite)
write_and_load "com.lingostep.web" <<EOF
<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0">
<dict>
  <key>Label</key><string>com.lingostep.web</string>
  <key>WorkingDirectory</key><string>${REPO_ROOT}</string>
  <key>ProgramArguments</key>
  <array>
    <string>${NODE_BIN}</string>
    <string>server.ts</string>
  </array>
  <key>EnvironmentVariables</key>
  <dict>
    <key>PATH</key><string>${BREW_PREFIX}/bin:/usr/local/bin:/usr/bin:/bin</string>
    <key>NODE_ENV</key><string>production</string>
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
    <string>${REPO_ROOT}/deploy/mac-mini/backup-sqlite.sh</string>
  </array>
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
echo "All LingoStep LaunchAgents installed! Verify health:"
echo "  curl -s http://127.0.0.1:3000/api/health | jq"
