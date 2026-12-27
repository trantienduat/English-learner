import crypto from 'crypto';
import type { CookieOptions, NextFunction, Request, Response } from 'express';
import type { AppDatabase, DbSession } from './db.ts';
import { getEnvAllowedMembers, isAdminEmail } from './telemetry.ts';

export const SESSION_COOKIE_NAME = 'lingostep_session';
export const OAUTH_STATE_NONCE_COOKIE = 'oauth_state_nonce';
export type PreviewRole = 'admin' | 'member' | 'denied' | 'signed_out';
const SESSION_TTL_MS = 14 * 24 * 60 * 60 * 1000; // 14 days
const OAUTH_STATE_TTL_MS = 10 * 60 * 1000; // 10 minutes

export function resolvePreviewSandboxEnabled(
  explicitOption?: boolean,
  enableVite?: boolean
): boolean {
  // Hard security lock: never allow Preview Sandbox in production
  if (process.env.NODE_ENV === 'production') return false;
  if (typeof explicitOption === 'boolean') return explicitOption;
  const raw = (process.env.PREVIEW_SANDBOX || '').trim().toLowerCase();
  if (raw === 'false' || raw === '0') return false;
  if (raw === 'true' || raw === '1') return true;
  return enableVite !== false && !isGoogleOAuthConfigured();
}

export interface AuthenticatedUser {
  uid: string;
  email: string;
  displayName: string;
  photoURL: string;
  role: 'admin' | 'member';
  isAdmin: boolean;
  allowed: boolean;
}

export interface RequestWithAuth extends Request {
  authSession?: DbSession;
  authUser?: AuthenticatedUser;
}

export function getAppUrl(): string {
  const raw = (process.env.APP_URL || '').trim();
  if (raw) return raw.replace(/\/$/, '');
  return 'http://localhost:3000';
}

export function isGoogleOAuthConfigured(): boolean {
  return Boolean(
    (process.env.GOOGLE_CLIENT_ID || '').trim() &&
      (process.env.GOOGLE_CLIENT_SECRET || '').trim()
  );
}

function shouldUseSecureCrossSiteCookie(req: Request): boolean {
  const appUrl = getAppUrl();
  if (appUrl.startsWith('https://')) return true;
  if (req.secure) return true;
  const fwdProto = String(req.headers['x-forwarded-proto'] || '').toLowerCase();
  return fwdProto.includes('https');
}

export function buildCookieOptions(req: Request, maxAgeMs: number): CookieOptions {
  const isHttps = shouldUseSecureCrossSiteCookie(req);
  return {
    httpOnly: true,
    secure: isHttps,
    sameSite: isHttps ? 'none' : 'lax',
    path: '/',
    maxAge: maxAgeMs,
  };
}

export function clearCookieOptions(req: Request): CookieOptions {
  const isHttps = shouldUseSecureCrossSiteCookie(req);
  return {
    httpOnly: true,
    secure: isHttps,
    sameSite: isHttps ? 'none' : 'lax',
    path: '/',
  };
}

function sha256Hex(value: string): string {
  return crypto.createHash('sha256').update(value).digest('hex');
}

export function deriveUserUidFromGoogleSub(sub: string): string {
  const clean = sub.replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 64);
  if (clean.length >= 6) return `g_${clean}`;
  return `g_${sha256Hex(sub).slice(0, 24)}`;
}

// Single-use in-memory OAuth state store bound to browser nonce cookie
const pendingOAuthStates = new Map<
  string,
  { nonceHash: string; expiresAt: number }
>();

function pruneExpiredOAuthStates() {
  const now = Date.now();
  for (const [key, value] of pendingOAuthStates.entries()) {
    if (value.expiresAt <= now) {
      pendingOAuthStates.delete(key);
    }
  }
}

export function createGoogleOAuthAuthorizationUrl(
  req: Request,
  res: Response
): { ok: true; url: string } | { ok: false; status: number; error: string } {
  const clientId = (process.env.GOOGLE_CLIENT_ID || '').trim();
  const clientSecret = (process.env.GOOGLE_CLIENT_SECRET || '').trim();
  if (!clientId || !clientSecret) {
    return {
      ok: false,
      status: 500,
      error:
        'Máy chủ chưa cấu hình GOOGLE_CLIENT_ID và GOOGLE_CLIENT_SECRET. Vui lòng thiết lập trong biến môi trường (.env).',
    };
  }

  pruneExpiredOAuthStates();
  const state = crypto.randomBytes(24).toString('hex');
  const nonce = crypto.randomBytes(24).toString('hex');
  pendingOAuthStates.set(state, {
    nonceHash: sha256Hex(nonce),
    expiresAt: Date.now() + OAUTH_STATE_TTL_MS,
  });

  res.cookie(
    OAUTH_STATE_NONCE_COOKIE,
    nonce,
    buildCookieOptions(req, OAUTH_STATE_TTL_MS)
  );

  const redirectUri = `${getAppUrl()}/auth/callback`;
  const params = new URLSearchParams({
    client_id: clientId,
    redirect_uri: redirectUri,
    response_type: 'code',
    scope: 'openid email profile',
    state,
    prompt: 'select_account',
    access_type: 'online',
  });

  return {
    ok: true,
    url: `https://accounts.google.com/o/oauth2/v2/auth?${params.toString()}`,
  };
}

export function verifyAndConsumeOAuthState(
  stateParam: string | undefined,
  nonceCookie: string | undefined
): boolean {
  pruneExpiredOAuthStates();
  if (!stateParam || !nonceCookie) return false;
  const record = pendingOAuthStates.get(stateParam);
  pendingOAuthStates.delete(stateParam);
  if (!record || record.expiresAt <= Date.now()) return false;

  const actualHash = Buffer.from(sha256Hex(nonceCookie), 'utf8');
  const expectedHash = Buffer.from(record.nonceHash, 'utf8');
  if (actualHash.length !== expectedHash.length) return false;
  return crypto.timingSafeEqual(actualHash, expectedHash);
}

export function isEmailAuthorized(db: AppDatabase, email: string): {
  allowed: boolean;
  isAdmin: boolean;
  role: 'admin' | 'member';
} {
  const clean = email.trim().toLowerCase();
  if (!clean) return { allowed: false, isAdmin: false, role: 'member' };
  if (isAdminEmail(clean)) {
    return { allowed: true, isAdmin: true, role: 'admin' };
  }
  if (getEnvAllowedMembers().has(clean) || db.isEmailInAllowlist(clean)) {
    return { allowed: true, isAdmin: false, role: 'member' };
  }
  return { allowed: false, isAdmin: false, role: 'member' };
}

export function renderOAuthCallbackHtml(
  success: boolean,
  message: string
): string {
  const payload = JSON.stringify({
    type: success ? 'OAUTH_AUTH_SUCCESS' : 'OAUTH_AUTH_ERROR',
    message,
  });
  const safeText = message
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;');

  return `<!DOCTYPE html>
<html lang="vi">
  <head>
    <meta charset="utf-8" />
    <meta name="viewport" content="width=device-width, initial-scale=1" />
    <title>LingoStep — Đăng nhập Google</title>
    <style>
      body { font-family: system-ui, -apple-system, sans-serif; display: flex; align-items: center; justify-content: center; min-height: 100vh; margin: 0; background: #f8fafc; color: #0f172a; }
      .card { background: #fff; border: 1px solid #e2e8f0; border-radius: 16px; padding: 28px 32px; max-width: 380px; text-align: center; box-shadow: 0 1px 3px rgba(15,23,42,.06); }
      h1 { font-size: 18px; margin: 0 0 8px; }
      p { font-size: 14px; color: #475569; margin: 0; line-height: 1.5; }
    </style>
  </head>
  <body>
    <div class="card">
      <h1>${success ? 'Đăng nhập thành công' : 'Không thể hoàn tất đăng nhập'}</h1>
      <p>${safeText}</p>
    </div>
    <script>
      (function () {
        var msg = ${payload};
        try {
          if (window.opener && !window.opener.closed) {
            window.opener.postMessage(msg, window.location.origin);
          }
        } catch (e) {}
        setTimeout(function () { window.close(); }, ${success ? 150 : 1800});
      })();
    </script>
  </body>
</html>`;
}

export async function handleGoogleOAuthCallback(
  db: AppDatabase,
  req: Request,
  res: Response
): Promise<void> {
  const oauthError = typeof req.query.error === 'string' ? req.query.error : '';
  const code = typeof req.query.code === 'string' ? req.query.code : '';
  const state = typeof req.query.state === 'string' ? req.query.state : '';
  const nonceCookie =
    typeof req.cookies?.[OAUTH_STATE_NONCE_COOKIE] === 'string'
      ? req.cookies[OAUTH_STATE_NONCE_COOKIE]
      : undefined;

  res.clearCookie(OAUTH_STATE_NONCE_COOKIE, clearCookieOptions(req));

  if (oauthError) {
    res
      .status(400)
      .type('html')
      .send(
        renderOAuthCallbackHtml(
          false,
          oauthError === 'access_denied'
            ? 'Bạn đã hủy đăng nhập Google.'
            : 'Google trả về lỗi xác thực. Vui lòng thử lại.'
        )
      );
    return;
  }

  if (!code || !verifyAndConsumeOAuthState(state, nonceCookie)) {
    res
      .status(400)
      .type('html')
      .send(
        renderOAuthCallbackHtml(
          false,
          'Phiên đăng nhập không hợp lệ hoặc đã hết hạn. Vui lòng thử lại.'
        )
      );
    return;
  }

  const clientId = (process.env.GOOGLE_CLIENT_ID || '').trim();
  const clientSecret = (process.env.GOOGLE_CLIENT_SECRET || '').trim();
  if (!clientId || !clientSecret) {
    res
      .status(500)
      .type('html')
      .send(
        renderOAuthCallbackHtml(
          false,
          'Máy chủ chưa cấu hình Google OAuth credentials.'
        )
      );
    return;
  }

  try {
    const redirectUri = `${getAppUrl()}/auth/callback`;
    const tokenRes = await fetch('https://oauth2.googleapis.com/token', {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({
        code,
        client_id: clientId,
        client_secret: clientSecret,
        redirect_uri: redirectUri,
        grant_type: 'authorization_code',
      }),
    });

    if (!tokenRes.ok) {
      res
        .status(400)
        .type('html')
        .send(
          renderOAuthCallbackHtml(
            false,
            'Không thể đổi mã xác thực với Google. Kiểm tra lại Redirect URI trong Google Cloud Console.'
          )
        );
      return;
    }

    const tokenJson = (await tokenRes.json()) as { access_token?: string };
    if (!tokenJson.access_token) {
      res
        .status(400)
        .type('html')
        .send(
          renderOAuthCallbackHtml(
            false,
            'Google không trả về access token hợp lệ.'
          )
        );
      return;
    }

    const userInfoRes = await fetch(
      'https://openidconnect.googleapis.com/v1/userinfo',
      {
        headers: { Authorization: `Bearer ${tokenJson.access_token}` },
      }
    );

    if (!userInfoRes.ok) {
      res
        .status(500)
        .type('html')
        .send(
          renderOAuthCallbackHtml(
            false,
            'Không thể lấy thông tin tài khoản Google.'
          )
        );
      return;
    }

    const userInfo = (await userInfoRes.json()) as {
      sub?: string;
      email?: string;
      email_verified?: boolean;
      name?: string;
      picture?: string;
    };

    const email = (userInfo.email || '').trim().toLowerCase();
    if (!userInfo.sub || !email || !userInfo.email_verified) {
      res
        .status(400)
        .type('html')
        .send(
          renderOAuthCallbackHtml(
            false,
            'Tài khoản Google chưa xác minh email hợp lệ.'
          )
        );
      return;
    }

    const uid = deriveUserUidFromGoogleSub(userInfo.sub);
    const displayName = (userInfo.name || email.split('@')[0] || 'Học viên')
      .trim()
      .slice(0, 100);
    const photoURL = (userInfo.picture || '').trim().slice(0, 500);
    const access = isEmailAuthorized(db, email);

    // Create SQLite session so AccessGate can show either the app (if allowlisted)
    // or the exact signed-in email on the "contact admin" screen (if not allowlisted yet)
    const { rawToken } = db.createSession({
      uid,
      email,
      displayName,
      photoURL,
      role: access.role,
      ttlMs: SESSION_TTL_MS,
    });

    if (access.allowed) {
      db.getOrCreateUserProfile({ uid, email, displayName, photoURL });
    }

    res.cookie(
      SESSION_COOKIE_NAME,
      rawToken,
      buildCookieOptions(req, SESSION_TTL_MS)
    );

    res
      .status(200)
      .type('html')
      .send(
        renderOAuthCallbackHtml(
          true,
          'Đang quay lại LingoStep... Cửa sổ này sẽ tự đóng.'
        )
      );
  } catch (err) {
    console.error('Google OAuth callback error:', err);
    res
      .status(500)
      .type('html')
      .send(
        renderOAuthCallbackHtml(
          false,
          'Đã xảy ra lỗi khi kết nối tới Google. Vui lòng thử lại.'
        )
      );
  }
}

export function isAllowedRequestOrigin(req: Request): boolean {
  const originHeader = req.headers.origin;
  if (!originHeader || typeof originHeader !== 'string') {
    // Allow non-browser tests or same-origin requests without Origin only if Sec-Fetch-Site isn't cross-site
    const fetchSite = String(req.headers['sec-fetch-site'] || '').toLowerCase();
    if (fetchSite === 'cross-site') return false;
    return true;
  }

  try {
    const reqOrigin = new URL(originHeader).origin;
    const allowedOrigins = new Set<string>();
    const envAppUrl = (process.env.APP_URL || '').trim();
    if (envAppUrl) {
      try {
        allowedOrigins.add(new URL(envAppUrl).origin);
      } catch {
        // Ignore placeholder APP_URL values such as "MY_APP_URL" in preview environments
      }
    }
    const host = req.headers.host;
    if (host) {
      const proto = shouldUseSecureCrossSiteCookie(req) ? 'https' : 'http';
      allowedOrigins.add(`${proto}://${host}`);
      allowedOrigins.add(`http://${host}`);
      allowedOrigins.add(`https://${host}`);
    }
    const fwdHostRaw = req.headers['x-forwarded-host'];
    const fwdHost = (Array.isArray(fwdHostRaw) ? fwdHostRaw[0] : fwdHostRaw || '')
      .split(',')[0]
      .trim();
    if (fwdHost) {
      allowedOrigins.add(`http://${fwdHost}`);
      allowedOrigins.add(`https://${fwdHost}`);
    }
    return allowedOrigins.has(reqOrigin);
  } catch {
    return false;
  }
}

export function createAuthMiddleware(
  db: AppDatabase,
  opts: { previewSandbox?: boolean } = {}
) {
  const previewSandbox = Boolean(opts.previewSandbox);

  function resolveSession(req: RequestWithAuth): AuthenticatedUser | null {
    const rawToken =
      typeof req.cookies?.[SESSION_COOKIE_NAME] === 'string'
        ? req.cookies[SESSION_COOKIE_NAME]
        : '';
    if (rawToken) {
      const session = db.getSessionByRawToken(rawToken);
      if (session) {
        const access = isEmailAuthorized(db, session.email);
        req.authSession = session;
        const authUser: AuthenticatedUser = {
          uid: session.uid,
          email: session.email,
          displayName: session.displayName,
          photoURL: session.photoURL,
          role: access.role,
          isAdmin: access.isAdmin,
          allowed: access.allowed,
        };
        req.authUser = authUser;
        return authUser;
      }
    }

    if (previewSandbox) {
      const hdr = String(req.headers['x-preview-role'] || '')
        .trim()
        .toLowerCase();
      const roleChoice: PreviewRole =
        hdr === 'member' || hdr === 'denied' || hdr === 'signed_out' || hdr === 'admin'
          ? hdr
          : 'admin';

      if (roleChoice === 'signed_out') return null;

      if (roleChoice === 'denied') {
        const deniedUser: AuthenticatedUser = {
          uid: 'preview_denied',
          email: 'preview.guest@lingostep.local',
          displayName: 'Khách Preview',
          photoURL: '',
          role: 'member',
          isAdmin: false,
          allowed: false,
        };
        req.authUser = deniedUser;
        return deniedUser;
      }

      if (roleChoice === 'member') {
        const memberUser: AuthenticatedUser = {
          uid: 'preview_member',
          email: 'preview.member@lingostep.local',
          displayName: 'Học viên Preview',
          photoURL: '',
          role: 'member',
          isAdmin: false,
          allowed: true,
        };
        db.getOrCreateUserProfile(memberUser);
        req.authUser = memberUser;
        return memberUser;
      }

      const adminUser: AuthenticatedUser = {
        uid: 'preview_admin',
        email: 'preview.admin@lingostep.local',
        displayName: 'Admin Preview',
        photoURL: '',
        role: 'admin',
        isAdmin: true,
        allowed: true,
      };
      db.getOrCreateUserProfile(adminUser);
      req.authUser = adminUser;
      return adminUser;
    }

    return null;
  }

  function requireOriginForMutation(
    req: Request,
    res: Response,
    next: NextFunction
  ) {
    if (
      req.method === 'POST' ||
      req.method === 'PUT' ||
      req.method === 'PATCH' ||
      req.method === 'DELETE'
    ) {
      if (!isAllowedRequestOrigin(req)) {
        res.status(403).json({ error: 'Yêu cầu bị từ chối vì nguồn gốc không hợp lệ.' });
        return;
      }
    }
    next();
  }

  function requireMember(
    req: RequestWithAuth,
    res: Response,
    next: NextFunction
  ) {
    const user = resolveSession(req);
    if (!user) {
      res.status(401).json({ error: 'Vui lòng đăng nhập để sử dụng ứng dụng.' });
      return;
    }
    if (!user.allowed) {
      res.status(403).json({
        error:
          'Tài khoản chưa được cấp quyền truy cập. Vui lòng liên hệ quản trị viên.',
      });
      return;
    }
    next();
  }

  function requireAdmin(
    req: RequestWithAuth,
    res: Response,
    next: NextFunction
  ) {
    const user = resolveSession(req);
    if (!user) {
      res.status(401).json({ error: 'Vui lòng đăng nhập bằng tài khoản quản trị.' });
      return;
    }
    if (!user.isAdmin) {
      res
        .status(403)
        .json({ error: 'Chỉ tài khoản quản trị mới có quyền truy cập.' });
      return;
    }
    next();
  }

  return {
    resolveSession,
    requireOriginForMutation,
    requireMember,
    requireAdmin,
  };
}
