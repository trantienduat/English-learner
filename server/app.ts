import crypto from 'crypto';
import cookieParser from 'cookie-parser';
import express from 'express';
import type { Request, Response } from 'express';
import fs from 'fs';
import os from 'os';
import path from 'path';
import { fileURLToPath } from 'url';
import {
  clearCookieOptions,
  createAuthMiddleware,
  createGoogleOAuthAuthorizationUrl,
  handleGoogleOAuthCallback,
  isGoogleOAuthConfigured,
  resolvePreviewSandboxEnabled,
  SESSION_COOKIE_NAME,
  type RequestWithAuth,
} from './auth.ts';
import { createDatabase, type AppDatabase } from './db.ts';
import {
  evaluateTranscriptAgainstTarget,
  getLocalTtsBaseUrl,
  getLocalWhisperBaseUrl,
  probeServiceHealth,
  synthesizeWithLocalKokoro,
  transcribeWithLocalWhisper,
  type PronunciationEvaluation,
} from './localAi.ts';
import {
  buildAdminTelemetrySnapshot,
  clearTelemetryErrors,
  getAdminEmails,
  isAdminEmail,
  recordClientTelemetryEvent,
  recordPronunciationServerMetric,
  recordTtsMetric,
} from './telemetry.ts';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const APP_ROOT = path.resolve(__dirname, '..');

const CACHE_ROOT =
  process.env.TTS_CACHE_DIR ||
  path.join(process.env.LINGOSTEP_DATA_DIR || os.tmpdir(), 'lingostep-cache');
const TTS_DISK_DIR = path.join(CACHE_ROOT, 'tts');
const PATTERN_CACHE_FILE = path.join(CACHE_ROOT, 'pronunciation-patterns.json');

try {
  fs.mkdirSync(TTS_DISK_DIR, { recursive: true });
} catch {
  // Fallback to in-memory cache only if filesystem is read-only
}

const ALLOWED_AUDIO_MIMES = new Set([
  'audio/webm',
  'audio/ogg',
  'audio/mp4',
  'audio/mpeg',
  'audio/wav',
  'audio/x-wav',
  'audio/aac',
]);
const EMAIL_PATTERN = /^[a-z0-9._%+-]+@[a-z0-9.-]+\.[a-z]{2,}$/;
const MAX_AUDIO_BASE64_CHARS = 3_500_000;

function sanitizeAudioMime(raw: unknown): string | null {
  if (typeof raw !== 'string') return null;
  const base = raw.split(';')[0].trim().toLowerCase();
  if (!ALLOWED_AUDIO_MIMES.has(base)) return null;
  return base === 'audio/x-wav' ? 'audio/wav' : base;
}

export function sanitizeText(raw: unknown): string {
  if (typeof raw !== 'string') return '';
  return raw
    .replace(/[\u0000-\u001F\u007F]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 320);
}

function normalizePatternSegment(text: string): string {
  return text
    .toLowerCase()
    .replace(/[^a-z0-9'\s]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

export function hashTextKey(text: string): string {
  return crypto.createHash('sha256').update(text).digest('hex');
}

// --- Persistent + In-Memory TTS Cache ---
interface CachedTtsAudio {
  buffer: Buffer;
  mimeType: 'audio/wav' | 'audio/mpeg';
}

const parsedMemEntries = Number(process.env.TTS_MEM_CACHE_ENTRIES ?? 16);
const MAX_TTS_MEM_ENTRIES = Number.isFinite(parsedMemEntries)
  ? Math.max(0, Math.min(128, Math.floor(parsedMemEntries)))
  : 16;
const ttsCache = new Map<string, CachedTtsAudio>();
const inFlightTts = new Map<string, Promise<CachedTtsAudio>>();

function readTtsDiskCache(text: string): CachedTtsAudio | null {
  try {
    const hash = hashTextKey(text);
    const wavPath = path.join(TTS_DISK_DIR, `${hash}.wav`);
    if (fs.existsSync(wavPath)) {
      const buf = fs.readFileSync(wavPath);
      if (buf.length > 64) return { buffer: buf, mimeType: 'audio/wav' };
    }
    const mp3Path = path.join(TTS_DISK_DIR, `${hash}.mp3`);
    if (fs.existsSync(mp3Path)) {
      const buf = fs.readFileSync(mp3Path);
      if (buf.length > 64) return { buffer: buf, mimeType: 'audio/mpeg' };
    }
  } catch {
    // Ignore disk cache read errors
  }
  return null;
}

function writeTtsDiskCache(text: string, audio: CachedTtsAudio): void {
  try {
    fs.mkdirSync(TTS_DISK_DIR, { recursive: true });
    const ext = audio.mimeType === 'audio/mpeg' ? 'mp3' : 'wav';
    const filePath = path.join(TTS_DISK_DIR, `${hashTextKey(text)}.${ext}`);
    fs.writeFile(filePath, audio.buffer, () => {
      // Async best-effort persist
    });
  } catch {
    // Ignore disk cache write errors
  }
}

function setTtsMemCache(text: string, audio: CachedTtsAudio): void {
  if (MAX_TTS_MEM_ENTRIES <= 0) return;
  if (ttsCache.has(text)) {
    ttsCache.delete(text);
  }
  ttsCache.set(text, audio);
  if (ttsCache.size > MAX_TTS_MEM_ENTRIES) {
    const oldestKey = ttsCache.keys().next().value;
    if (oldestKey !== undefined) {
      ttsCache.delete(oldestKey);
    }
  }
}

function countTtsDiskFiles(): number {
  try {
    return fs
      .readdirSync(TTS_DISK_DIR)
      .filter((f) => f.endsWith('.wav') || f.endsWith('.mp3')).length;
  } catch {
    return 0;
  }
}

// --- Pronunciation Pattern Cache ---
const MAX_PATTERN_CACHE_ENTRIES = 500;
const pronPatternCache = new Map<string, PronunciationEvaluation>();
let patternPersistTimer: ReturnType<typeof setTimeout> | null = null;

function loadPatternCacheFromDisk() {
  try {
    if (!fs.existsSync(PATTERN_CACHE_FILE)) return;
    const raw = fs.readFileSync(PATTERN_CACHE_FILE, 'utf8');
    const parsed = JSON.parse(raw) as Record<string, PronunciationEvaluation>;
    for (const [k, v] of Object.entries(parsed)) {
      if (v && typeof v.score === 'number' && Array.isArray(v.words)) {
        pronPatternCache.set(k, v);
      }
    }
  } catch {
    // Ignore corrupt cache file
  }
}

function schedulePatternCachePersist() {
  if (patternPersistTimer) return;
  patternPersistTimer = setTimeout(() => {
    patternPersistTimer = null;
    try {
      fs.mkdirSync(CACHE_ROOT, { recursive: true });
      const obj: Record<string, PronunciationEvaluation> = {};
      for (const [k, v] of pronPatternCache.entries()) {
        obj[k] = v;
      }
      fs.writeFile(PATTERN_CACHE_FILE, JSON.stringify(obj), () => {
        // Best-effort persist
      });
    } catch {
      // Ignore write failures
    }
  }, 1500);
}

function setPronPatternCache(
  targetText: string,
  transcript: string,
  result: PronunciationEvaluation
) {
  const normTarget = normalizePatternSegment(targetText);
  const normTrans = normalizePatternSegment(transcript);
  if (!normTarget || normTrans.length < 2) return;
  const key = `${normTarget}::${normTrans}`;
  if (pronPatternCache.has(key)) pronPatternCache.delete(key);
  pronPatternCache.set(key, result);
  if (pronPatternCache.size > MAX_PATTERN_CACHE_ENTRIES) {
    const oldest = pronPatternCache.keys().next().value;
    if (oldest !== undefined) pronPatternCache.delete(oldest);
  }
  schedulePatternCachePersist();
}

function lookupPronPatternCache(
  targetText: string,
  transcript: string
): PronunciationEvaluation | null {
  const normTarget = normalizePatternSegment(targetText);
  const normTrans = normalizePatternSegment(transcript);
  if (!normTarget || normTrans.length < 2) return null;
  return pronPatternCache.get(`${normTarget}::${normTrans}`) ?? null;
}

loadPatternCacheFromDisk();

export interface CreateAppOptions {
  enableVite?: boolean;
  dbPath?: string;
  db?: AppDatabase;
  localTtsUrlOverride?: string;
  localWhisperUrlOverride?: string;
  previewSandbox?: boolean;
}

export async function createApp(options: CreateAppOptions = {}) {
  const app = express();
  const previewSandbox = resolvePreviewSandboxEnabled(
    options.previewSandbox,
    options.enableVite
  );
  const db =
    options.db ||
    (options.dbPath
      ? createDatabase(options.dbPath)
      : previewSandbox
        ? createDatabase(
            process.env.PREVIEW_DB_PATH ||
              path.resolve(process.cwd(), 'data', 'preview.db')
          )
        : createDatabase());
  const auth = createAuthMiddleware(db, { previewSandbox });

  // Attach db instance for testing & lifecycle hooks
  app.locals.db = db;

  app.set('trust proxy', 1);
  app.use(cookieParser());
  app.use(express.json({ limit: '5mb' }));

  // --- Public Health Check ---
  app.get('/api/health', async (_req: Request, res: Response) => {
    const [ttsStatus, whisperStatus] = await Promise.all([
      probeServiceHealth(options.localTtsUrlOverride ?? getLocalTtsBaseUrl()),
      probeServiceHealth(
        options.localWhisperUrlOverride ?? getLocalWhisperBaseUrl()
      ),
    ]);
    res.json({
      ok: true,
      mode: 'self-hosted-sqlite',
      previewMode: previewSandbox,
      oauthConfigured: isGoogleOAuthConfigured(),
      sqlite: db.getHealthStats(),
      localAi: {
        kokoroTts: ttsStatus,
        whisperStt: whisperStatus,
      },
    });
  });

  // --- Self-Managed Google OAuth 2.0 Routes ---
  app.get('/api/auth/url', (req: Request, res: Response) => {
    const result = createGoogleOAuthAuthorizationUrl(req, res);
    if (!result.ok) {
      res.status(result.status).json({ error: result.error });
      return;
    }
    res.json({ url: result.url });
  });

  app.get('/auth/callback', (req: Request, res: Response) => {
    void handleGoogleOAuthCallback(db, req, res);
  });
  app.get('/auth/callback/', (req: Request, res: Response) => {
    void handleGoogleOAuthCallback(db, req, res);
  });

  app.get('/api/auth/me', (req: RequestWithAuth, res: Response) => {
    const user = auth.resolveSession(req);
    if (!user) {
      res.json({
        authenticated: false,
        oauthConfigured: isGoogleOAuthConfigured(),
        previewMode: previewSandbox,
        user: null,
      });
      return;
    }
    res.json({
      authenticated: true,
      oauthConfigured: isGoogleOAuthConfigured(),
      previewMode: previewSandbox,
      user: {
        uid: user.uid,
        email: user.email,
        displayName: user.displayName,
        photoURL: user.photoURL,
        role: user.role,
        isAdmin: user.isAdmin,
        allowed: user.allowed,
      },
    });
  });

  app.post(
    '/api/auth/logout',
    auth.requireOriginForMutation,
    (req: Request, res: Response) => {
      const rawToken =
        typeof req.cookies?.[SESSION_COOKIE_NAME] === 'string'
          ? req.cookies[SESSION_COOKIE_NAME]
          : '';
      if (rawToken) {
        db.deleteSessionByRawToken(rawToken);
      }
      res.clearCookie(SESSION_COOKIE_NAME, clearCookieOptions(req));
      res.json({ ok: true });
    }
  );

  // Enforce Origin header validation on all cookie-authenticated mutations below
  app.use('/api', auth.requireOriginForMutation);

  // --- Member Learning State & Profile APIs ---
  app.get('/api/me/state', auth.requireMember, (req: RequestWithAuth, res: Response) => {
    const u = req.authUser!;
    const fullState = db.getFullLearnerState({
      uid: u.uid,
      email: u.email,
      displayName: u.displayName,
      photoURL: u.photoURL,
    });
    res.json(fullState);
  });

  app.patch(
    '/api/me/preferences',
    auth.requireMember,
    (req: RequestWithAuth, res: Response) => {
      const u = req.authUser!;
      db.getOrCreateUserProfile(u);
      const updated = db.updateUserPreferences(u.uid, {
        dailyGoalMinutes: req.body?.dailyGoalMinutes,
        speechRate: req.body?.speechRate,
        selectedLevel: req.body?.selectedLevel,
      });
      if (!updated) {
        res.status(404).json({ error: 'Không tìm thấy hồ sơ học viên.' });
        return;
      }
      res.json({ profile: updated });
    }
  );

  app.post(
    '/api/me/lessons/complete',
    auth.requireMember,
    (req: RequestWithAuth, res: Response) => {
      const u = req.authUser!;
      db.getOrCreateUserProfile(u);
      const lessonId = String(req.body?.lessonId || '').trim();
      if (!lessonId) {
        res.status(400).json({ error: 'Thiếu lessonId.' });
        return;
      }
      const result = db.completeLesson(u.uid, {
        lessonId,
        score: Number(req.body?.score || 0),
        xpEarned: Number(req.body?.xpEarned || 0),
      });
      if (!result) {
        res.status(404).json({ error: 'Không tìm thấy hồ sơ học viên.' });
        return;
      }
      res.json(result);
    }
  );

  app.post(
    '/api/me/practice-xp',
    auth.requireMember,
    (req: RequestWithAuth, res: Response) => {
      const u = req.authUser!;
      db.getOrCreateUserProfile(u);
      const updated = db.awardPracticeXp(u.uid, {
        xpGain: Number(req.body?.xpGain || 0),
        activityKey:
          typeof req.body?.activityKey === 'string'
            ? req.body.activityKey
            : undefined,
      });
      if (!updated) {
        res.status(404).json({ error: 'Không tìm thấy hồ sơ học viên.' });
        return;
      }
      res.json({ profile: updated });
    }
  );

  app.post(
    '/api/me/mastered-words',
    auth.requireMember,
    (req: RequestWithAuth, res: Response) => {
      const u = req.authUser!;
      db.getOrCreateUserProfile(u);
      const wordId = String(req.body?.wordId || '').trim();
      if (!wordId) {
        res.status(400).json({ error: 'Thiếu wordId.' });
        return;
      }
      const updated = db.markWordMastered(u.uid, {
        wordId,
        awardXp: req.body?.awardXp !== false,
      });
      if (!updated) {
        res.status(404).json({ error: 'Không tìm thấy hồ sơ học viên.' });
        return;
      }
      res.json({ profile: updated });
    }
  );

  // --- Saved Vocabulary Notebook APIs ---
  app.post('/api/words', auth.requireMember, (req: RequestWithAuth, res: Response) => {
    const u = req.authUser!;
    const entry = db.upsertSavedWord(u.uid, {
      id: typeof req.body?.id === 'string' ? req.body.id : undefined,
      term: String(req.body?.term || ''),
      ipa: String(req.body?.ipa || ''),
      meaning: String(req.body?.meaning || ''),
      example: String(req.body?.example || ''),
      category: String(req.body?.category || 'custom'),
      masteryLevel:
        req.body?.masteryLevel !== undefined
          ? Number(req.body.masteryLevel)
          : 0,
    });
    if (!entry) {
      res.status(400).json({ error: 'Cần nhập đầy đủ từ vựng và nghĩa tiếng Việt.' });
      return;
    }
    res.status(201).json({ word: entry });
  });

  app.put(
    '/api/words/:wordId',
    auth.requireMember,
    (req: RequestWithAuth, res: Response) => {
      const u = req.authUser!;
      const ok = db.updateSavedWord(u.uid, String(req.params.wordId || ''), {
        term: String(req.body?.term || ''),
        ipa: String(req.body?.ipa || ''),
        meaning: String(req.body?.meaning || ''),
        example: String(req.body?.example || ''),
        category: String(req.body?.category || 'custom'),
      });
      if (!ok) {
        res.status(404).json({ error: 'Không tìm thấy từ vựng cần cập nhật.' });
        return;
      }
      res.json({ ok: true });
    }
  );

  app.patch(
    '/api/words/:wordId/mastery',
    auth.requireMember,
    (req: RequestWithAuth, res: Response) => {
      const u = req.authUser!;
      const ok = db.updateSavedWordMastery(
        u.uid,
        String(req.params.wordId || ''),
        Number(req.body?.masteryLevel || 0)
      );
      if (!ok) {
        res.status(404).json({ error: 'Không tìm thấy từ vựng.' });
        return;
      }
      res.json({ ok: true });
    }
  );

  app.delete(
    '/api/words/:wordId',
    auth.requireMember,
    (req: RequestWithAuth, res: Response) => {
      const u = req.authUser!;
      db.deleteSavedWord(u.uid, String(req.params.wordId || ''));
      res.json({ ok: true });
    }
  );

  // --- Study Groups APIs ---
  app.post('/api/groups', auth.requireMember, (req: RequestWithAuth, res: Response) => {
    const u = req.authUser!;
    db.getOrCreateUserProfile(u);
    const result = db.createStudyGroup(u.uid, {
      name: String(req.body?.name || ''),
      weeklyGoalXp: Number(req.body?.weeklyGoalXp || 200),
    });
    if (!result.ok) {
      res.status(400).json({ error: result.error });
      return;
    }
    res.status(201).json(result);
  });

  app.post(
    '/api/groups/join',
    auth.requireMember,
    (req: RequestWithAuth, res: Response) => {
      const u = req.authUser!;
      db.getOrCreateUserProfile(u);
      const result = db.joinStudyGroup(u.uid, String(req.body?.code || ''));
      if (!result.ok) {
        res.status(400).json({ error: result.error });
        return;
      }
      res.json(result);
    }
  );

  app.get(
    '/api/groups/:groupId',
    auth.requireMember,
    (req: RequestWithAuth, res: Response) => {
      const u = req.authUser!;
      const details = db.getGroupDetails(u.uid, String(req.params.groupId || ''));
      if (!details) {
        res.status(404).json({ error: 'Không tìm thấy nhóm hoặc bạn không thuộc nhóm này.' });
        return;
      }
      res.json(details);
    }
  );

  app.delete(
    '/api/groups/:groupId/leave',
    auth.requireMember,
    (req: RequestWithAuth, res: Response) => {
      const u = req.authUser!;
      db.leaveStudyGroup(u.uid, String(req.params.groupId || ''));
      res.json({ ok: true });
    }
  );

  app.post(
    '/api/groups/:groupId/members/:memberUid/cheer',
    auth.requireMember,
    (req: RequestWithAuth, res: Response) => {
      const u = req.authUser!;
      const ok = db.cheerGroupMember(
        u.uid,
        String(req.params.groupId || ''),
        String(req.params.memberUid || '')
      );
      if (!ok) {
        res.status(400).json({ error: 'Không thể gửi cổ vũ lúc này.' });
        return;
      }
      res.json({ ok: true });
    }
  );

  // --- Peer-to-Peer Friends APIs ---
  app.post(
    '/api/friends/request',
    auth.requireMember,
    (req: RequestWithAuth, res: Response) => {
      const u = req.authUser!;
      db.getOrCreateUserProfile(u);
      const result = db.sendFriendRequest(u.uid, String(req.body?.code || ''));
      if (!result.ok) {
        res.status(400).json({ error: result.error });
        return;
      }
      res.json(result);
    }
  );

  app.post(
    '/api/friends/:pairId/accept',
    auth.requireMember,
    (req: RequestWithAuth, res: Response) => {
      const u = req.authUser!;
      const stats = db.acceptFriendRequest(u.uid, String(req.params.pairId || ''));
      res.json(stats);
    }
  );

  app.delete(
    '/api/friends/:pairId',
    auth.requireMember,
    (req: RequestWithAuth, res: Response) => {
      const u = req.authUser!;
      const stats = db.removeFriendship(u.uid, String(req.params.pairId || ''));
      res.json(stats);
    }
  );

  app.get(
    '/api/friends/stats',
    auth.requireMember,
    (req: RequestWithAuth, res: Response) => {
      const u = req.authUser!;
      res.json(db.getFriendStats(u.uid));
    }
  );

  // --- Local M4 AI: Kokoro TTS + Persistent Cache ---
  app.post('/api/tts', auth.requireMember, async (req: RequestWithAuth, res: Response) => {
    const startMs = Date.now();
    const text = sanitizeText(req.body?.text);
    const cacheOnly = Boolean(req.body?.cacheOnly);
    if (!text) {
      res.status(400).json({ error: 'Missing text for speech synthesis.' });
      return;
    }

    // 1. RAM cache
    const memCached = ttsCache.get(text);
    if (memCached) {
      recordTtsMetric('mem_cache', Date.now() - startMs);
      res.setHeader('Content-Type', memCached.mimeType);
      res.setHeader('Cache-Control', 'public, max-age=86400');
      res.setHeader('X-TTS-Source', 'memory-cache');
      res.send(memCached.buffer);
      return;
    }

    // 2. Persistent disk cache
    const diskCached = readTtsDiskCache(text);
    if (diskCached) {
      setTtsMemCache(text, diskCached);
      recordTtsMetric('disk_cache', Date.now() - startMs);
      res.setHeader('Content-Type', diskCached.mimeType);
      res.setHeader('Cache-Control', 'public, max-age=86400');
      res.setHeader('X-TTS-Source', 'disk-cache');
      res.send(diskCached.buffer);
      return;
    }

    if (cacheOnly) {
      res.status(204).end();
      return;
    }

    // 3. Local Kokoro-82M TTS on Mac mini M4
    const localTtsBase = options.localTtsUrlOverride ?? getLocalTtsBaseUrl();
    if (!localTtsBase) {
      recordTtsMetric('fallback', Date.now() - startMs);
      res.setHeader('Retry-After', '120');
      res.status(503).json({ error: 'Local TTS chưa được cấu hình.' });
      return;
    }

    try {
      let pending = inFlightTts.get(text);
      if (!pending) {
        pending = synthesizeWithLocalKokoro(text, localTtsBase).then((audio) => {
          setTtsMemCache(text, audio);
          writeTtsDiskCache(text, audio);
          return audio;
        });
        inFlightTts.set(text, pending);
        pending
          .finally(() => {
            inFlightTts.delete(text);
          })
          .catch(() => {
            // Handled by caller
          });
      }

      const audio = await pending;
      recordTtsMetric('api', Date.now() - startMs);
      res.setHeader('Content-Type', audio.mimeType);
      res.setHeader('Cache-Control', 'public, max-age=86400');
      res.setHeader('X-TTS-Source', 'local-kokoro');
      res.send(audio.buffer);
    } catch (error) {
      const msg = error instanceof Error ? error.message : String(error);
      recordTtsMetric('error', Date.now() - startMs, msg);
      res.setHeader('Retry-After', '60');
      res.status(503).json({
        error: 'Dịch vụ Kokoro TTS nội bộ tạm bận. Đang chuyển giọng đọc trình duyệt.',
      });
    }
  });

  // --- Local M4 AI: Whisper.cpp Pronunciation Scoring ---
  app.post(
    '/api/pronunciation-score',
    auth.requireMember,
    async (req: RequestWithAuth, res: Response) => {
      const startMs = Date.now();
      const targetText = sanitizeText(req.body?.targetText);
      const clientTranscript = sanitizeText(req.body?.clientTranscript);
      const mimeType = sanitizeAudioMime(req.body?.mimeType);
      const audioBase64 =
        typeof req.body?.audioBase64 === 'string'
          ? req.body.audioBase64.trim()
          : '';

      if (!targetText) {
        res.status(400).json({ error: 'Thiếu câu mẫu cần chấm điểm.' });
        return;
      }
      if (!mimeType || !audioBase64 || audioBase64.length < 100) {
        res.status(400).json({ error: 'Dữ liệu ghi âm không hợp lệ hoặc quá ngắn.' });
        return;
      }
      if (audioBase64.length > MAX_AUDIO_BASE64_CHARS) {
        res.status(413).json({
          error: 'Đoạn ghi âm quá dài (tối đa khoảng 15 giây). Hãy thử nói ngắn gọn hơn.',
        });
        return;
      }

      // 1. Pattern cache hit ($0, 0ms)
      if (clientTranscript) {
        const patternHit = lookupPronPatternCache(targetText, clientTranscript);
        if (patternHit) {
          recordPronunciationServerMetric('cache', Date.now() - startMs);
          res.json({ ...patternHit, source: 'cache' });
          return;
        }
      }

      // 2. Local Whisper.cpp server on Mac mini M4
      const localWhisperBase =
        options.localWhisperUrlOverride ?? getLocalWhisperBaseUrl();
      if (!localWhisperBase) {
        res.status(503).json({
          error: 'quota_exceeded',
          retryAfterSec: 180,
          message:
            'Chưa cấu hình Whisper nội bộ — trình duyệt sẽ chấm điểm phát âm trực tiếp.',
        });
        return;
      }

      try {
        const transcript = await transcribeWithLocalWhisper(
          audioBase64,
          mimeType,
          localWhisperBase
        );
        const evaluation = evaluateTranscriptAgainstTarget(
          targetText,
          transcript
        );

        if (clientTranscript) {
          setPronPatternCache(targetText, clientTranscript, evaluation);
        }
        if (evaluation.transcript) {
          setPronPatternCache(targetText, evaluation.transcript, evaluation);
        }

        recordPronunciationServerMetric('deep', Date.now() - startMs);
        res.json({ ...evaluation, source: 'deep' });
      } catch (error) {
        const msg = error instanceof Error ? error.message : String(error);
        recordPronunciationServerMetric('error', Date.now() - startMs, msg);
        res.status(503).json({
          error: 'quota_exceeded',
          retryAfterSec: 60,
          message: 'Dịch vụ Whisper nội bộ tạm bận. Đang chuyển về chấm cục bộ.',
        });
      }
    }
  );

  // --- Member Telemetry Events ---
  app.post(
    '/api/telemetry/event',
    auth.requireMember,
    (req: RequestWithAuth, res: Response) => {
      const eventType = String(req.body?.eventType || '');
      const ok = recordClientTelemetryEvent({
        eventType,
        sessionId:
          typeof req.body?.sessionId === 'string'
            ? req.body.sessionId
            : undefined,
        level:
          typeof req.body?.level === 'string' ? req.body.level : undefined,
        section:
          typeof req.body?.section === 'string' ? req.body.section : undefined,
        detail:
          typeof req.body?.detail === 'string' ? req.body.detail : undefined,
      });
      res.status(ok ? 204 : 400).end();
    }
  );

  // --- Admin: Member Allowlist Management (SQLite) ---
  app.get(
    '/api/admin/members',
    auth.requireAdmin,
    (_req: RequestWithAuth, res: Response) => {
      res.json({
        admins: Array.from(getAdminEmails()),
        members: db.listAllowedMembers(),
      });
    }
  );

  app.post(
    '/api/admin/members',
    auth.requireAdmin,
    (req: RequestWithAuth, res: Response) => {
      const adminEmail = req.authUser!.email;
      const rawEmails: unknown[] = Array.isArray(req.body?.emails)
        ? req.body.emails
        : typeof req.body?.email === 'string'
        ? [req.body.email]
        : [];
      const note = typeof req.body?.note === 'string' ? req.body.note : '';

      const uniqueEmails = Array.from(
        new Set(
          rawEmails
            .map((e) => String(e || '').trim().toLowerCase())
            .filter(Boolean)
        )
      ).slice(0, 25);

      if (uniqueEmails.length === 0) {
        res.status(400).json({ error: 'Vui lòng nhập ít nhất một email Google.' });
        return;
      }

      const invalid = uniqueEmails.filter(
        (e) => e.length < 5 || e.length > 128 || !EMAIL_PATTERN.test(e)
      );
      if (invalid.length > 0) {
        res
          .status(400)
          .json({ error: `Email không hợp lệ: ${invalid.slice(0, 3).join(', ')}` });
        return;
      }

      let addedCount = 0;
      for (const email of uniqueEmails) {
        if (isAdminEmail(email)) continue;
        db.addAllowedMember(email, note, adminEmail);
        addedCount += 1;
      }

      res.status(201).json({
        ok: true,
        addedCount,
        members: db.listAllowedMembers(),
      });
    }
  );

  app.delete(
    '/api/admin/members/:email',
    auth.requireAdmin,
    (req: RequestWithAuth, res: Response) => {
      const email = decodeURIComponent(String(req.params.email || ''))
        .trim()
        .toLowerCase();
      if (!email) {
        res.status(400).json({ error: 'Thiếu email cần thu hồi.' });
        return;
      }
      if (isAdminEmail(email)) {
        res
          .status(400)
          .json({ error: 'Không thể thu hồi quyền của quản trị viên mặc định.' });
        return;
      }
      db.removeAllowedMember(email);
      res.json({ ok: true, members: db.listAllowedMembers() });
    }
  );

  // --- Admin: System Telemetry ---
  app.get(
    '/api/admin/telemetry',
    auth.requireAdmin,
    async (_req: RequestWithAuth, res: Response) => {
      const [localTtsStatus, localWhisperStatus] = await Promise.all([
        probeServiceHealth(options.localTtsUrlOverride ?? getLocalTtsBaseUrl()),
        probeServiceHealth(
          options.localWhisperUrlOverride ?? getLocalWhisperBaseUrl()
        ),
      ]);
      res.json(
        buildAdminTelemetrySnapshot({
          ttsDiskFileCount: countTtsDiskFiles(),
          patternCacheSize: pronPatternCache.size,
          localTtsStatus,
          localWhisperStatus,
          sqliteStats: db.getHealthStats(),
        })
      );
    }
  );

  app.post(
    '/api/admin/telemetry/clear-errors',
    auth.requireAdmin,
    (_req: RequestWithAuth, res: Response) => {
      clearTelemetryErrors();
      res.json({ ok: true });
    }
  );

  // --- Vite Dev / Production Static Serving ---
  if (options.enableVite !== false) {
    const isProd = process.env.NODE_ENV === 'production';
    if (!isProd) {
      const { createServer: createViteServer } = await import('vite');
      const vite = await createViteServer({
        server: { middlewareMode: true },
        appType: 'spa',
      });
      app.use(vite.middlewares);
    } else {
      const distPath = path.join(APP_ROOT, 'dist');
      app.use(
        '/assets',
        express.static(path.join(distPath, 'assets'), {
          maxAge: '7d',
          immutable: true,
        })
      );
      app.use(express.static(distPath, { maxAge: '1h' }));
      app.get('*', (_req, res) => {
        res.setHeader('Cache-Control', 'no-cache');
        res.sendFile(path.join(distPath, 'index.html'));
      });
    }
  }

  return app;
}
