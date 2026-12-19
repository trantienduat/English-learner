# Triển khai LingoStep 100% Tự Chủ trên Mac mini M4 (0đ Cloud)

Toàn bộ dữ liệu (SQLite), phát âm AI (Kokoro-82M), chấm đọc AI (whisper.cpp) và đăng nhập nội bộ (Google OAuth + Allowlist) đều chạy ngay trên máy Mac mini M4 của bạn.

## 1. Cấu hình Mac mini chạy ổn định 24/7

Mở Terminal trên Mac mini M4 và chạy:

```bash
sudo pmset -a sleep 0 displaysleep 10 disksleep 0 autorestart 1 womp 1
```

## 2. Cài đặt toàn bộ dịch vụ bằng 1 lệnh

```bash
git clone <repo-cua-ban> lingostep
cd lingostep
bash deploy/mac-mini/setup-mac-mini.sh
```

## 3. Tạo Google OAuth Credentials (Miễn phí)

1. Vào [Google Cloud Console → APIs & Services → Credentials](https://console.cloud.google.com/apis/credentials).
2. Chọn **Create Credentials → OAuth client ID → Web application**.
3. Trong mục **Authorized redirect URIs**, thêm:
   - `https://<domain-cua-ban>/auth/callback` (ví dụ `https://english.yourdomain.com/auth/callback`)
   - `http://localhost:3000/auth/callback` (nếu muốn test cục bộ)
4. Copy **Client ID** và **Client Secret** vào file `.env`:

```env
APP_URL="https://english.yourdomain.com"
NODE_ENV="production"
PORT="3000"
GOOGLE_CLIENT_ID="xxx.apps.googleusercontent.com"
GOOGLE_CLIENT_SECRET="GOCSPX-xxx"
ADMIN_EMAIL="trantienduat98@gmail.com,trantienduat98extra@gmail.com"
SQLITE_DB_PATH="./data/lingostep.db"
TTS_CACHE_DIR="./data/cache"
LINGOSTEP_DATA_DIR="./data"
LOCAL_TTS_URL="http://127.0.0.1:8880"
LOCAL_WHISPER_URL="http://127.0.0.1:8881"
```

## 4. Bật tự chạy nền 24/7 bằng LaunchAgents

```bash
bash deploy/mac-mini/install-launchagents.sh
```

Kiểm tra tất cả dịch vụ đã xanh:

```bash
curl -s http://127.0.0.1:3000/api/health
```

Kết quả mong đợi có `"kokoroTts": "active"` và `"whisperStt": "active"`.

## 5. Mở tên miền HTTPS bằng Cloudflare Tunnel (Không cần mở port router)

1. Vào [Cloudflare Zero Trust Dashboard](https://one.dash.cloudflare.com) → **Networks → Tunnels → Create a tunnel**.
2. Cài dịch vụ `cloudflared` trên Mac mini theo token Cloudflare cấp:
   ```bash
   sudo cloudflared service install <TUNNEL_TOKEN>
   ```
3. Thêm **Public Hostname**:
   - Subdomain + Domain: `english.yourdomain.com`
   - Service: `HTTP` → `127.0.0.1:3000`

Xong! Mở `https://english.yourdomain.com`, đăng nhập bằng email Admin của bạn và vào mục **Admin → Thành viên được phép** để thêm email các thành viên trong nhóm.
