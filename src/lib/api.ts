export interface AppUser {
  uid: string;
  email: string;
  displayName: string;
  photoURL: string;
  role: 'admin' | 'member';
  isAdmin: boolean;
  allowed: boolean;
}

export type PreviewRole = 'admin' | 'member' | 'denied' | 'signed_out';

export interface AuthMeResponse {
  authenticated: boolean;
  oauthConfigured: boolean;
  previewMode?: boolean;
  user: AppUser | null;
}

const PREVIEW_ROLE_STORAGE_KEY = 'lingostep_preview_role_v1';

export function getStoredPreviewRole(): PreviewRole {
  if (typeof window === 'undefined') return 'admin';
  try {
    const raw = window.localStorage.getItem(PREVIEW_ROLE_STORAGE_KEY);
    if (
      raw === 'admin' ||
      raw === 'member' ||
      raw === 'denied' ||
      raw === 'signed_out'
    ) {
      return raw;
    }
  } catch {
    // Ignore storage errors inside restricted iframes
  }
  return 'admin';
}

export function setStoredPreviewRole(role: PreviewRole): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(PREVIEW_ROLE_STORAGE_KEY, role);
  } catch {
    // Ignore storage errors inside restricted iframes
  }
}

export class ApiError extends Error {
  status: number;
  constructor(message: string, status: number) {
    super(message);
    this.name = 'ApiError';
    this.status = status;
  }
}

export async function apiRequest<T>(
  path: string,
  init: RequestInit = {}
): Promise<T> {
  const headers = new Headers(init.headers);
  if (init.body && !headers.has('Content-Type')) {
    headers.set('Content-Type', 'application/json');
  }
  if (typeof window !== 'undefined' && !headers.has('X-Preview-Role')) {
    headers.set('X-Preview-Role', getStoredPreviewRole());
  }

  const res = await fetch(path, {
    ...init,
    headers,
    credentials: 'include',
  });

  if (res.status === 204) {
    return undefined as T;
  }

  const data = (await res.json().catch(() => ({}))) as { error?: string };
  if (!res.ok) {
    throw new ApiError(
      data.error || `Yêu cầu thất bại (HTTP ${res.status}).`,
      res.status
    );
  }
  return data as T;
}

/**
 * Initiates self-managed Google OAuth 2.0 popup login flow.
 * Compatible with standalone Cloudflare Tunnel HTTPS domains, localhost, and cross-origin preview iframes.
 */
export async function openGoogleOAuthPopup(): Promise<{ ok: boolean; error?: string }> {
  const res = await fetch('/api/auth/url', { credentials: 'include' });
  const data = (await res.json().catch(() => ({}))) as {
    url?: string;
    error?: string;
  };
  if (!res.ok || !data.url) {
    return {
      ok: false,
      error:
        data.error ||
        'Không thể khởi tạo phiên đăng nhập Google. Vui lòng thử lại.',
    };
  }

  const width = 520;
  const height = 660;
  const left = Math.max(0, Math.round(window.screenX + (window.outerWidth - width) / 2));
  const top = Math.max(0, Math.round(window.screenY + (window.outerHeight - height) / 2));

  const popup = window.open(
    data.url,
    'lingostep_google_oauth',
    `width=${width},height=${height},left=${left},top=${top},scrollbars=yes,resizable=yes`
  );

  if (!popup) {
    return {
      ok: false,
      error:
        'Trình duyệt đã chặn cửa sổ đăng nhập (pop-up). Vui lòng cho phép pop-up cho trang này rồi thử lại.',
    };
  }

  return new Promise<{ ok: boolean; error?: string }>((resolve) => {
    let settled = false;

    const cleanup = () => {
      window.removeEventListener('message', onMessage);
      window.clearInterval(pollTimer);
      window.clearTimeout(timeoutTimer);
    };

    const finish = (result: { ok: boolean; error?: string }) => {
      if (settled) return;
      settled = true;
      cleanup();
      resolve(result);
    };

    const onMessage = (event: MessageEvent) => {
      if (event.origin !== window.location.origin) return;
      if (event.source !== popup) return;
      const payload = event.data as { type?: string; message?: string } | null;
      if (!payload || typeof payload !== 'object') return;
      if (payload.type === 'OAUTH_AUTH_SUCCESS') {
        finish({ ok: true });
      } else if (payload.type === 'OAUTH_AUTH_ERROR') {
        finish({
          ok: false,
          error: payload.message || 'Đăng nhập Google không thành công.',
        });
      }
    };

    window.addEventListener('message', onMessage);

    // Fallback polling in case Google COOP headers sever window.opener
    const pollTimer = window.setInterval(() => {
      if (popup.closed) {
        finish({ ok: true });
      }
    }, 400);

    const timeoutTimer = window.setTimeout(() => {
      finish({
        ok: false,
        error: 'Quá thời gian chờ đăng nhập. Vui lòng thử lại.',
      });
    }, 3 * 60 * 1000);
  });
}
