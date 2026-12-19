import fs from 'fs';
import os from 'os';
import path from 'path';

const DEFAULT_TELEMETRY_DIR =
  process.env.LINGOSTEP_DATA_DIR || path.join(os.tmpdir(), 'lingostep-cache');
const TELEMETRY_FILE = path.join(DEFAULT_TELEMETRY_DIR, 'telemetry.json');

const DEFAULT_ADMIN_EMAILS = [
  'trantienduat98@gmail.com',
  'trantienduat98extra@gmail.com',
];

export function getAdminEmails(): Set<string> {
  const emails = new Set<string>(DEFAULT_ADMIN_EMAILS);
  const fromEnv = (process.env.ADMIN_EMAIL || '')
    .split(/[\s,;]+/)
    .map((e) => e.trim().toLowerCase())
    .filter(Boolean);
  for (const e of fromEnv) {
    emails.add(e);
  }
  return emails;
}

export function getAdminEmail(): string {
  const fromEnv = (process.env.ADMIN_EMAIL || '').trim().toLowerCase();
  return fromEnv || DEFAULT_ADMIN_EMAILS[0];
}

export function isAdminEmail(email: string): boolean {
  return getAdminEmails().has(email.trim().toLowerCase());
}

export function getEnvAllowedMembers(): Set<string> {
  const raw = process.env.ALLOWED_MEMBERS || '';
  return new Set(
    raw
      .split(/[\s,;]+/)
      .map((e) => e.trim().toLowerCase())
      .filter(Boolean)
  );
}

// --- Persistent Telemetry Store ---
export interface TelemetryErrorRecord {
  id: string;
  ts: number;
  source: 'tts' | 'pronunciation' | 'client';
  message: string;
  context?: string;
}

export interface DailyBucket {
  day: string;
  sessions: number;
  lessonsCompleted: number;
  ttsTotal: number;
  ttsApiCalls: number;
  ttsFallbackCalls: number;
  pronLocal: number;
  pronCache: number;
  pronDeep: number;
  pronRateLimits: number;
  errors: number;
}

interface TelemetryPersistedState {
  startedAt: number;
  totals: {
    ttsMemHits: number;
    ttsDiskHits: number;
    ttsApiCalls: number;
    ttsFallbackCalls: number;
    ttsRateLimits: number;
    ttsErrors: number;
    ttsLatencySumMs: number;
    ttsLatencyCount: number;
    pronLocal: number;
    pronCache: number;
    pronDeep: number;
    pronQuotaHits: number;
    pronRateLimits: number;
    pronErrors: number;
    pronDeepLatencySumMs: number;
    pronDeepLatencyCount: number;
    pronTokensTotal: number;
    telemetryEventsTotal: number;
    lessonsCompleted: number;
    practiceActivities: number;
    friendActions: number;
    clientErrors: number;
  };
  levels: {
    A0: number;
    A1: number;
    A2: number;
  };
  sections: {
    learn: number;
    reading: number;
    grammar: number;
    groups: number;
  };
  daily: Record<string, DailyBucket>;
  recentErrors: TelemetryErrorRecord[];
}

const MAX_RECENT_ERRORS = 40;
const MAX_DAILY_BUCKETS = 14;
const SESSION_WINDOW_MS = 24 * 60 * 60 * 1000;

const bootTimeMs = Date.now();
const activeSessions = new Map<string, number>();

function getUtcDay(): string {
  return new Date().toISOString().slice(0, 10);
}

function createEmptyState(): TelemetryPersistedState {
  return {
    startedAt: Date.now(),
    totals: {
      ttsMemHits: 0,
      ttsDiskHits: 0,
      ttsApiCalls: 0,
      ttsFallbackCalls: 0,
      ttsRateLimits: 0,
      ttsErrors: 0,
      ttsLatencySumMs: 0,
      ttsLatencyCount: 0,
      pronLocal: 0,
      pronCache: 0,
      pronDeep: 0,
      pronQuotaHits: 0,
      pronRateLimits: 0,
      pronErrors: 0,
      pronDeepLatencySumMs: 0,
      pronDeepLatencyCount: 0,
      pronTokensTotal: 0,
      telemetryEventsTotal: 0,
      lessonsCompleted: 0,
      practiceActivities: 0,
      friendActions: 0,
      clientErrors: 0,
    },
    levels: { A0: 0, A1: 0, A2: 0 },
    sections: { learn: 0, reading: 0, grammar: 0, groups: 0 },
    daily: {},
    recentErrors: [],
  };
}

let state: TelemetryPersistedState = createEmptyState();
let persistTimer: ReturnType<typeof setTimeout> | null = null;

function normalizeDailyBucket(
  day: string,
  raw?: Partial<DailyBucket>
): DailyBucket {
  return {
    day,
    sessions: Number(raw?.sessions) || 0,
    lessonsCompleted: Number(raw?.lessonsCompleted) || 0,
    ttsTotal: Number(raw?.ttsTotal) || 0,
    ttsApiCalls: Number(raw?.ttsApiCalls) || 0,
    ttsFallbackCalls: Number(raw?.ttsFallbackCalls) || 0,
    pronLocal: Number(raw?.pronLocal) || 0,
    pronCache: Number(raw?.pronCache) || 0,
    pronDeep: Number(raw?.pronDeep) || 0,
    pronRateLimits: Number(raw?.pronRateLimits) || 0,
    errors: Number(raw?.errors) || 0,
  };
}

function loadTelemetryFromDisk() {
  try {
    if (!fs.existsSync(TELEMETRY_FILE)) return;
    const raw = fs.readFileSync(TELEMETRY_FILE, 'utf8');
    const parsed = JSON.parse(raw) as Partial<TelemetryPersistedState>;
    const fresh = createEmptyState();
    const normalizedDaily: Record<string, DailyBucket> = {};
    if (parsed.daily && typeof parsed.daily === 'object') {
      for (const [k, v] of Object.entries(parsed.daily)) {
        normalizedDaily[k] = normalizeDailyBucket(k, v);
      }
    }
    state = {
      startedAt:
        typeof parsed.startedAt === 'number'
          ? parsed.startedAt
          : fresh.startedAt,
      totals: { ...fresh.totals, ...(parsed.totals || {}) },
      levels: { ...fresh.levels, ...(parsed.levels || {}) },
      sections: { ...fresh.sections, ...(parsed.sections || {}) },
      daily: normalizedDaily,
      recentErrors: Array.isArray(parsed.recentErrors)
        ? parsed.recentErrors.slice(0, MAX_RECENT_ERRORS)
        : [],
    };
  } catch {
    state = createEmptyState();
  }
}

function schedulePersist() {
  if (persistTimer) return;
  persistTimer = setTimeout(() => {
    persistTimer = null;
    try {
      fs.mkdirSync(DEFAULT_TELEMETRY_DIR, { recursive: true });
      fs.writeFile(TELEMETRY_FILE, JSON.stringify(state), () => {
        // Best-effort async persist
      });
    } catch {
      // Ignore write failures
    }
  }, 2000);
}

function getTodayBucket(): DailyBucket {
  const day = getUtcDay();
  if (!state.daily[day]) {
    state.daily[day] = normalizeDailyBucket(day);
    const keys = Object.keys(state.daily).sort();
    if (keys.length > MAX_DAILY_BUCKETS) {
      for (const oldKey of keys.slice(0, keys.length - MAX_DAILY_BUCKETS)) {
        delete state.daily[oldKey];
      }
    }
  }
  return state.daily[day];
}

function pushError(
  source: TelemetryErrorRecord['source'],
  message: string,
  context?: string
) {
  const cleanMsg = String(message || 'Unknown error')
    .replace(/[\u0000-\u001F\u007F]/g, ' ')
    .trim()
    .slice(0, 220);
  const cleanCtx = context
    ? String(context)
        .replace(/[\u0000-\u001F\u007F]/g, ' ')
        .trim()
        .slice(0, 100)
    : undefined;

  state.recentErrors.unshift({
    id: `${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
    ts: Date.now(),
    source,
    message: cleanMsg,
    context: cleanCtx,
  });
  if (state.recentErrors.length > MAX_RECENT_ERRORS) {
    state.recentErrors.length = MAX_RECENT_ERRORS;
  }
  getTodayBucket().errors += 1;
  schedulePersist();
}

loadTelemetryFromDisk();

export function recordTtsMetric(
  outcome: 'mem_cache' | 'disk_cache' | 'api' | 'fallback' | 'rate_limit' | 'error',
  latencyMs: number,
  errorMessage?: string
) {
  const bucket = getTodayBucket();
  bucket.ttsTotal += 1;
  if (outcome === 'mem_cache') {
    state.totals.ttsMemHits += 1;
  } else if (outcome === 'disk_cache') {
    state.totals.ttsDiskHits += 1;
  } else if (outcome === 'api') {
    state.totals.ttsApiCalls += 1;
    bucket.ttsApiCalls += 1;
    state.totals.ttsLatencySumMs += Math.max(0, Math.round(latencyMs));
    state.totals.ttsLatencyCount += 1;
  } else if (outcome === 'fallback') {
    state.totals.ttsFallbackCalls += 1;
    bucket.ttsFallbackCalls += 1;
  } else if (outcome === 'rate_limit') {
    state.totals.ttsRateLimits += 1;
  } else {
    state.totals.ttsErrors += 1;
    pushError('tts', errorMessage || 'Local TTS synthesis failed');
  }
  schedulePersist();
}

export function recordPronunciationServerMetric(
  outcome: 'cache' | 'deep' | 'quota' | 'rate_limit' | 'error',
  latencyMs: number,
  errorMessage?: string
) {
  const bucket = getTodayBucket();
  if (outcome === 'cache') {
    state.totals.pronCache += 1;
    bucket.pronCache += 1;
  } else if (outcome === 'deep') {
    state.totals.pronDeep += 1;
    bucket.pronDeep += 1;
    state.totals.pronDeepLatencySumMs += Math.max(0, Math.round(latencyMs));
    state.totals.pronDeepLatencyCount += 1;
  } else if (outcome === 'quota') {
    state.totals.pronQuotaHits += 1;
  } else if (outcome === 'rate_limit') {
    state.totals.pronRateLimits += 1;
    bucket.pronRateLimits += 1;
  } else {
    state.totals.pronErrors += 1;
    pushError('pronunciation', errorMessage || 'Local Whisper scoring failed');
  }
  schedulePersist();
}

const VALID_CLIENT_EVENTS = new Set([
  'session_ping',
  'nav_view',
  'lesson_complete',
  'practice_xp',
  'pronunciation_local',
  'pronunciation_client_cache',
  'friend_action',
  'client_error',
]);

export function recordClientTelemetryEvent(input: {
  eventType: string;
  sessionId?: string;
  level?: string;
  section?: string;
  detail?: string;
}): boolean {
  if (!VALID_CLIENT_EVENTS.has(input.eventType)) return false;

  const bucket = getTodayBucket();
  const now = Date.now();
  state.totals.telemetryEventsTotal += 1;

  if (input.sessionId && /^[a-zA-Z0-9_-]{6,64}$/.test(input.sessionId)) {
    const prev = activeSessions.get(input.sessionId);
    if (!prev || now - prev > SESSION_WINDOW_MS) {
      bucket.sessions += 1;
    }
    activeSessions.set(input.sessionId, now);
    if (activeSessions.size > 5000) {
      const cutoff = now - SESSION_WINDOW_MS;
      for (const [sid, ts] of activeSessions.entries()) {
        if (ts < cutoff) activeSessions.delete(sid);
      }
    }
  }

  if (input.level === 'A0' || input.level === 'A1' || input.level === 'A2') {
    if (
      input.eventType === 'lesson_complete' ||
      input.eventType === 'nav_view'
    ) {
      state.levels[input.level] += 1;
    }
  }

  if (
    input.eventType === 'nav_view' &&
    (input.section === 'learn' ||
      input.section === 'reading' ||
      input.section === 'grammar' ||
      input.section === 'groups')
  ) {
    state.sections[input.section] += 1;
  }

  if (input.eventType === 'lesson_complete') {
    state.totals.lessonsCompleted += 1;
    bucket.lessonsCompleted += 1;
  } else if (input.eventType === 'practice_xp') {
    state.totals.practiceActivities += 1;
  } else if (input.eventType === 'pronunciation_local') {
    state.totals.pronLocal += 1;
    bucket.pronLocal += 1;
  } else if (input.eventType === 'pronunciation_client_cache') {
    state.totals.pronCache += 1;
    bucket.pronCache += 1;
  } else if (input.eventType === 'friend_action') {
    state.totals.friendActions += 1;
  } else if (input.eventType === 'client_error') {
    state.totals.clientErrors += 1;
    pushError(
      'client',
      input.detail || 'Client runtime error',
      input.section || 'app'
    );
  }

  schedulePersist();
  return true;
}

export function clearTelemetryErrors(): void {
  state.recentErrors = [];
  schedulePersist();
}

export function buildAdminTelemetrySnapshot(extra: {
  ttsDiskFileCount: number;
  patternCacheSize: number;
  localTtsStatus: 'active' | 'offline' | 'unconfigured';
  localWhisperStatus: 'active' | 'offline' | 'unconfigured';
  sqliteStats: {
    usersCount: number;
    allowedCount: number;
    activeSessionsCount: number;
    fileSizeBytes: number;
  };
}) {
  const now = Date.now();
  const cutoff = now - SESSION_WINDOW_MS;
  let activeSessions24h = 0;
  for (const [sid, ts] of activeSessions.entries()) {
    if (ts >= cutoff) {
      activeSessions24h += 1;
    } else {
      activeSessions.delete(sid);
    }
  }

  const t = state.totals;
  const today = getTodayBucket();

  const ttsTotal =
    t.ttsMemHits +
    t.ttsDiskHits +
    t.ttsApiCalls +
    t.ttsFallbackCalls +
    t.ttsRateLimits +
    t.ttsErrors;
  const ttsCached = t.ttsMemHits + t.ttsDiskHits;
  const ttsCacheHitRate =
    ttsTotal > 0 ? Math.round((ttsCached / ttsTotal) * 100) : 0;
  const avgTtsApiMs =
    t.ttsLatencyCount > 0
      ? Math.round(t.ttsLatencySumMs / t.ttsLatencyCount)
      : 0;

  const pronTotal =
    t.pronLocal + t.pronCache + t.pronDeep + t.pronRateLimits + t.pronErrors;
  const pronSaved = t.pronLocal + t.pronCache;
  const pronSavingsRate =
    pronTotal > 0 ? Math.round((pronSaved / pronTotal) * 100) : 0;
  const avgPronDeepMs =
    t.pronDeepLatencyCount > 0
      ? Math.round(t.pronDeepLatencySumMs / t.pronDeepLatencyCount)
      : 0;

  const totalApiCalls = t.ttsApiCalls + t.pronDeep;
  const todayLocalAiCalls = today.ttsApiCalls + today.pronDeep;
  const totalServerRequests =
    ttsTotal +
    t.pronDeep +
    t.pronCache +
    t.pronQuotaHits +
    t.pronRateLimits +
    t.pronErrors +
    t.telemetryEventsTotal;
  const totalServerErrors = t.ttsErrors + t.pronErrors;
  const serverErrorRate =
    totalApiCalls + totalServerErrors > 0
      ? Number(
          (
            (totalServerErrors / (totalApiCalls + totalServerErrors)) *
            100
          ).toFixed(1)
        )
      : 0;

  const alerts: Array<{ severity: 'warn' | 'info'; message: string }> = [];
  if (extra.localTtsStatus === 'unconfigured') {
    alerts.push({
      severity: 'info',
      message:
        'Chưa gắn LOCAL_TTS_URL (Kokoro M4) — ứng dụng tự động dùng giọng đọc trình duyệt 0đ.',
    });
  } else if (extra.localTtsStatus === 'offline') {
    alerts.push({
      severity: 'warn',
      message:
        'Dịch vụ Kokoro TTS trên Mac mini chưa phản hồi — trình duyệt đang tự dùng giọng đọc dự phòng.',
    });
  }
  if (extra.localWhisperStatus === 'unconfigured') {
    alerts.push({
      severity: 'info',
      message:
        'Chưa gắn LOCAL_WHISPER_URL (whisper.cpp M4) — trình duyệt tự động chấm phát âm cục bộ 0đ.',
    });
  } else if (extra.localWhisperStatus === 'offline') {
    alerts.push({
      severity: 'warn',
      message:
        'Dịch vụ Whisper STT trên Mac mini chưa phản hồi — kiểm tra lại whisper-server.',
    });
  }
  if (serverErrorRate >= 5 && totalServerErrors >= 2) {
    alerts.push({
      severity: 'warn',
      message: `Tỷ lệ lỗi máy chủ đang ở mức ${serverErrorRate}% (${totalServerErrors} lỗi). Kiểm tra nhật ký lỗi bên dưới.`,
    });
  }
  if (t.clientErrors >= 3) {
    alerts.push({
      severity: 'warn',
      message: `Ghi nhận ${t.clientErrors} lỗi trên trình duyệt người dùng. Xem chi tiết ở mục Lỗi gần đây.`,
    });
  }

  const dailySeries = Object.values(state.daily)
    .sort((a, b) => b.day.localeCompare(a.day))
    .slice(0, 7);

  return {
    generatedAt: now,
    uptimeSeconds: Math.floor((now - bootTimeMs) / 1000),
    trackingSince: state.startedAt,
    activeSessions24h,
    sqlite: extra.sqliteStats,
    health: {
      totalApiCalls,
      totalServerErrors,
      clientErrors: t.clientErrors,
      serverErrorRate,
      avgTtsApiMs,
      avgPronDeepMs,
    },
    apiUsage: {
      today: {
        localTtsCalls: today.ttsApiCalls,
        localWhisperCalls: today.pronDeep,
        totalLocalAiCalls: todayLocalAiCalls,
        ttsTotal: today.ttsTotal,
      },
      totals: {
        localTtsCalls: t.ttsApiCalls,
        localWhisperCalls: t.pronDeep,
        totalLocalAiCalls: totalApiCalls,
        totalServerRequests,
      },
      services: [
        {
          id: 'sqlite-db',
          label: `SQLite Database (${extra.sqliteStats.usersCount} học viên · ${extra.sqliteStats.allowedCount} thành viên)`,
          endpoint: 'data/lingostep.db (WAL)',
          status: 'active' as const,
          callsToday: extra.sqliteStats.activeSessionsCount,
          callsTotal: extra.sqliteStats.usersCount,
          savedCount: Math.round(extra.sqliteStats.fileSizeBytes / 1024),
          avgLatencyMs: 0,
          errors: 0,
        },
        {
          id: 'local-kokoro-tts',
          label: 'Kokoro-82M TTS Local (Apple M4 · 0đ)',
          endpoint: '/api/tts',
          status: extra.localTtsStatus,
          callsToday: today.ttsApiCalls,
          callsTotal: t.ttsApiCalls,
          savedCount: ttsCached,
          avgLatencyMs: avgTtsApiMs,
          errors: t.ttsErrors,
        },
        {
          id: 'local-whisper-stt',
          label: 'Whisper.cpp STT Local (Apple M4 · 0đ)',
          endpoint: '/api/pronunciation-score',
          status: extra.localWhisperStatus,
          callsToday: today.pronDeep,
          callsTotal: t.pronDeep,
          savedCount: pronSaved,
          avgLatencyMs: avgPronDeepMs,
          errors: t.pronErrors,
        },
      ],
    },
    tts: {
      total: ttsTotal,
      memHits: t.ttsMemHits,
      diskHits: t.ttsDiskHits,
      apiCalls: t.ttsApiCalls,
      fallbackCalls: t.ttsFallbackCalls,
      rateLimits: t.ttsRateLimits,
      errors: t.ttsErrors,
      cacheHitRate: ttsCacheHitRate,
      diskFileCount: extra.ttsDiskFileCount,
    },
    pronunciation: {
      total: pronTotal,
      local: t.pronLocal,
      cache: t.pronCache,
      deep: t.pronDeep,
      quotaHits: t.pronQuotaHits,
      rateLimits: t.pronRateLimits,
      errors: t.pronErrors,
      savingsRate: pronSavingsRate,
      patternCacheSize: extra.patternCacheSize,
    },
    engagement: {
      lessonsCompleted: t.lessonsCompleted,
      practiceActivities: t.practiceActivities,
      friendActions: t.friendActions,
      levels: state.levels,
      sections: state.sections,
    },
    dailySeries,
    recentErrors: state.recentErrors,
    alerts,
  };
}
