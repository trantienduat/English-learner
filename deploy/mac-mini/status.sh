#!/usr/bin/env bash
set -euo pipefail

REPO_ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/../.." && pwd)"
RUNTIME_ROOT="${LINGOSTEP_RUNTIME_DIR:-$REPO_ROOT}"

# Auto-detect internal SSD runtime mirror if installed there
if [ -z "${LINGOSTEP_RUNTIME_DIR:-}" ] && [ -f "$HOME/Library/LaunchAgents/com.lingostep.web.plist" ]; then
  if grep -q "$HOME/.local/share/lingostep" "$HOME/Library/LaunchAgents/com.lingostep.web.plist" 2>/dev/null; then
    RUNTIME_ROOT="$HOME/.local/share/lingostep"
  fi
fi

echo "=== LingoStep 24/7 Status (Mac mini M4) ==="
echo "Runtime root: $RUNTIME_ROOT"
echo ""

labels=(
  "com.lingostep.web"
  "com.lingostep.kokoro-tts"
  "com.lingostep.whisper-stt"
  "com.lingostep.backup"
)

total_rss_kb=0
printf "%-28s %-8s %-10s %s\n" "SERVICE" "PID" "RSS (MB)" "COMMAND"
for label in "${labels[@]}"; do
  line="$(launchctl list "$label" 2>/dev/null || true)"
  pid="$(printf '%s\n' "$line" | awk -F'= ' '/"PID"/{gsub(/;/,"",$2); print $2}')"
  if [ -n "$pid" ] && ps -p "$pid" >/dev/null 2>&1; then
    rss_kb="$(ps -o rss= -p "$pid" | tr -d ' ')"
    comm="$(ps -o comm= -p "$pid" | xargs basename)"
    total_rss_kb=$((total_rss_kb + rss_kb))
    rss_mb="$(awk -v k="$rss_kb" 'BEGIN { printf "%.1f", k/1024 }')"
    printf "%-28s %-8s %-10s %s\n" "$label" "$pid" "$rss_mb" "$comm"
  else
    status_code="$(printf '%s\n' "$line" | awk -F'= ' '/"LastExitStatus"/{gsub(/;/,"",$2); print $2}')"
    printf "%-28s %-8s %-10s %s\n" "$label" "-" "-" "not running (exit=${status_code:-n/a})"
  fi
done

total_rss_mb="$(awk -v k="$total_rss_kb" 'BEGIN { printf "%.1f", k/1024 }')"
echo "----------------------------------------------------------------"
echo "Total live RSS RAM: ${total_rss_mb} MB"
echo ""

TTS_DIR="$RUNTIME_ROOT/data/cache/tts"
if [ -d "$TTS_DIR" ]; then
  wav_count="$(find "$TTS_DIR" -maxdepth 1 -type f \( -name '*.wav' -o -name '*.mp3' \) | wc -l | tr -d ' ')"
  wav_size="$(du -sh "$TTS_DIR" 2>/dev/null | awk '{print $1}')"
  echo "TTS Disk Cache: ${wav_count} files (${wav_size:-0B}) at $TTS_DIR"
else
  echo "TTS Disk Cache: missing ($TTS_DIR)"
fi

echo ""
echo "Health (/api/health):"
health_json="$(curl -fsS http://127.0.0.1:3000/api/health 2>/dev/null || echo '{"ok":false}')"
echo "$health_json"

echo ""
echo "Kokoro ONNX (/health):"
curl -fsS http://127.0.0.1:8880/health 2>/dev/null || echo '{"ok":false}'
echo ""

if echo "$health_json" | grep -q '"oauthConfigured":false'; then
  echo ""
  echo "Reminder: Google OAuth is not configured yet (oauthConfigured=false)."
  echo "  Fill APP_URL, GOOGLE_CLIENT_ID, and GOOGLE_CLIENT_SECRET in:"
  echo "    $RUNTIME_ROOT/.env"
  echo "  Then reload web service:"
  echo "    launchctl kickstart -k gui/$(id -u)/com.lingostep.web"
fi
