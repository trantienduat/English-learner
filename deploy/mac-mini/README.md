# Triển khai LingoStep 24/7 (Low-RAM) trên Mac mini M4 (0đ Cloud)

Toàn bộ dữ liệu (SQLite), phát âm AI (**Kokoro-82M ONNX INT8** + auto-unload khi idle), chấm đọc AI (**whisper.cpp `ggml-base.en-q5_1`**) và đăng nhập nội bộ (Google OAuth + Allowlist) đều chạy ngay trên máy Mac mini M4 với mức RAM nền rất nhẹ (~150–250 MB khi rảnh).

## Kiến trúc tối ưu tài nguyên

| Thành phần | Công nghệ | Cổng | Cơ chế tiết kiệm RAM |
| :--- | :--- | :--- | :--- |
| Web + API | Node.js bundle (`dist-server/server.mjs`) + `node:sqlite` | `127.0.0.1:3000` | `--max-old-space-size=96`, cache RAM tối đa `16` buffer WAV |
| TTS Local | `kokoro-onnx` INT8 (`kokoro-v1.0.int8.onnx`) | `127.0.0.1:8880` | Không dùng PyTorch; lazy load + tự giải phóng RAM sau 10 phút idle + pre-warm 100% cache bài học ra SSD |
| STT Local | `whisper.cpp` (`ggml-base.en-q5_1.bin`) | `127.0.0.1:8881` | Model lượng tử hóa Q5_1 (~60 MB), giới hạn `-t 4` thread |
| Backup | `sqlite3 .backup` qua LaunchAgent | `03:00` hằng ngày | Giữ 14 bản backup mới nhất (tương thích WAL) |

## 1. Cấu hình Mac mini chạy 24/7

```bash
sudo pmset -a sleep 0 displaysleep 10 disksleep 0 autorestart 1 womp 1
```

## 2. Cài đặt, bật LaunchAgents & pre-warm cache TTS

```bash
bash deploy/mac-mini/setup-mac-mini.sh
bash deploy/mac-mini/install-launchagents.sh
npm run prewarm:tts
bash deploy/mac-mini/status.sh
```

> **Chạy trực tiếp trên ổ ngoài (`/Volumes/...`)**: macOS TCC yêu cầu cấp quyền **Full Disk Access** cho các binary do `launchd` khởi chạy để đọc/ghi dữ liệu trên ổ ngoài:
> 1. Mở `open "x-apple.systempreferences:com.apple.preference.security?Privacy_AllFiles"`
> 2. Nhấn **+** → **Cmd + Shift + G** và thêm đúng đường dẫn thật:
>    - `Python.app` (chạy `realpath /opt/homebrew/opt/python@3.12/Frameworks/Python.framework/Versions/3.12/Resources/Python.app`)
>    - `node` (chạy `realpath "$(command -v node)"`)
>    - `whisper-server` (chạy `realpath "$(command -v whisper-server)"`)
>    - `/bin/bash` và `/usr/bin/sqlite3`
> 3. Reload lại dịch vụ: `launchctl kickstart -k "gui/$(id -u)/com.lingostep.kokoro-tts"` (tương tự cho `whisper-stt` và `web`).
>
> *(Tuỳ chọn dự phòng nếu không muốn cấp Full Disk Access cho ổ ngoài: chạy `bash deploy/mac-mini/sync-runtime.sh` rồi `LINGOSTEP_RUNTIME_DIR="$HOME/.local/share/lingostep" bash deploy/mac-mini/install-launchagents.sh`.)*

## 3. Tạo Google OAuth Credentials (Miễn phí)

1. Vào [Google Cloud Console → APIs & Services → Credentials](https://console.cloud.google.com/apis/credentials).
2. Chọn **Create Credentials → OAuth client ID → Web application**.
3. Trong **Authorized redirect URIs**, thêm:
   - `https://<domain-cua-ban>/auth/callback` (bắt buộc để mở Micro trên trình duyệt)
   - `http://localhost:3000/auth/callback` (nếu test cục bộ)
4. Điền vào `.env` (file của runtime đang chạy):

```env
APP_URL="https://english.yourdomain.com"
HOST="127.0.0.1"
PORT="3000"
NODE_ENV="production"
GOOGLE_CLIENT_ID="xxx.apps.googleusercontent.com"
GOOGLE_CLIENT_SECRET="GOCSPX-xxx"
ADMIN_EMAIL="trantienduat98@gmail.com,trantienduat98extra@gmail.com"
```

5. Reload service web:

```bash
launchctl kickstart -k "gui/$(id -u)/com.lingostep.web"
```

## 4. Mở tên miền HTTPS công khai

### Cách A (0đ, không cần mua domain): Tailscale Funnel

```bash
tailscale funnel --bg --yes http://127.0.0.1:3000
tailscale funnel status
```

Hội bạn **không cần cài Tailscale**, mở thẳng URL `https://<mac-mini>.<tailnet>.ts.net` để học, đăng nhập Google và bật Micro.

### Cách B (tên miền riêng đã trỏ DNS): Cloudflare Tunnel

1. Vào [Cloudflare Zero Trust Dashboard](https://one.dash.cloudflare.com) → **Networks → Tunnels → Create a tunnel**.
2. Cài dịch vụ `cloudflared` (đã có sẵn `/opt/homebrew/bin/cloudflared`):
   ```bash
   sudo cloudflared service install <TUNNEL_TOKEN>
   ```
3. Thêm **Public Hostname**:
   - Subdomain + Domain: `english.yourdomain.com`
   - Service: `HTTP` → `127.0.0.1:3000`

Mở `https://english.yourdomain.com`, đăng nhập bằng email Admin và vào **Admin → Thành viên được phép** để thêm email hội bạn.

## 5. Kiểm tra & xem log

```bash
npm run mac:status
tail -f ~/Library/Logs/LingoStep/*.err.log
```
