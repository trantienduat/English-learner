import type { AppUser } from './api';

const SESSION_KEY = 'lingostep_anon_sid_v1';
export const ADMIN_EMAIL_HINTS = [
  'trantienduat98@gmail.com',
  'trantienduat98extra@gmail.com',
] as const;

export type TelemetryEventType =
  | 'session_ping'
  | 'nav_view'
  | 'lesson_complete'
  | 'practice_xp'
  | 'pronunciation_local'
  | 'pronunciation_client_cache'
  | 'friend_action'
  | 'client_error';

function getSessionId(): string {
  if (typeof window === 'undefined') return 'ssr';
  try {
    const existing = window.sessionStorage.getItem(SESSION_KEY);
    if (existing) return existing;
    const generated = `s_${Date.now().toString(36)}_${Math.random()
      .toString(36)
      .slice(2, 9)}`;
    window.sessionStorage.setItem(SESSION_KEY, generated);
    return generated;
  } catch {
    return `s_${Date.now().toString(36)}`;
  }
}

export function isAdminAccount(user: AppUser | null): boolean {
  if (!user || !user.email) return false;
  if (user.isAdmin) return true;
  const email = user.email.trim().toLowerCase();
  return (ADMIN_EMAIL_HINTS as readonly string[]).includes(email);
}

export function trackTelemetry(
  eventType: TelemetryEventType,
  opts?: {
    level?: string;
    section?: string;
    detail?: string;
  }
): void {
  if (typeof window === 'undefined') return;
  try {
    const payload = JSON.stringify({
      eventType,
      sessionId: getSessionId(),
      level: opts?.level,
      section: opts?.section,
      detail: opts?.detail?.slice(0, 220),
    });

    fetch('/api/telemetry/event', {
      method: 'POST',
      credentials: 'include',
      headers: { 'Content-Type': 'application/json' },
      body: payload,
      keepalive: true,
    }).catch(() => {
      // Never block or crash user experience if telemetry fails
    });
  } catch {
    // Ignore serialization errors
  }
}

let errorListenersInstalled = false;
export function installGlobalErrorTelemetry(): void {
  if (typeof window === 'undefined' || errorListenersInstalled) return;
  errorListenersInstalled = true;

  window.addEventListener('error', (event) => {
    const msg = String(event.message || '');
    if (!msg || /websocket|hmr|resizeobserver/i.test(msg)) return;
    trackTelemetry('client_error', {
      section: 'window.error',
      detail: msg,
    });
  });

  window.addEventListener('unhandledrejection', (event) => {
    const reason =
      event.reason instanceof Error
        ? event.reason.message
        : String(event.reason || '');
    if (!reason || /websocket|hmr|popup-closed/i.test(reason)) return;
    trackTelemetry('client_error', {
      section: 'unhandledrejection',
      detail: reason,
    });
  });
}
