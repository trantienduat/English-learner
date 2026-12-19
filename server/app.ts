import crypto from 'crypto';
import express from 'express';
import type { Request, Response } from 'express';
import fs from 'fs';
import os from 'os';
import path from 'path';
import { fileURLToPath } from 'url';
import { GoogleGenAI } from '@google/genai';
import {
  buildAdminTelemetrySnapshot,
  clearTelemetryErrors,
  recordClientTelemetryEvent,
  recordPronunciationServerMetric,
  recordTtsMetric,
  verifyFirebaseAdminBearer,
} from './telemetry.ts';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const APP_ROOT = path.resolve(__dirname, '..');

// Writable runtime cache directory (safe even when /app is read-only in Cloud Run)
const CACHE_ROOT = path.join(os.tmpdir(), 'lingostep-cache');
const TTS_DISK_DIR = path.join(CACHE_ROOT, 'tts');
const PATTERN_CACHE_FILE = path.join(CACHE_ROOT, 'pronunciation-patterns.json');

try {
  fs.mkdirSync(TTS_DISK_DIR, { recursive: true });
} catch {
  // Fallback to in-memory only if filesystem is read-only
}

// Dedicated module-scope clients
const ai = new GoogleGenAI({
  apiKey: process.env.GEMINI_API_KEY,
  httpOptions: {
    headers: {
      'User-Agent': 'aistudio-build',
    },
  },
});

// Audio TTS requires v1beta
const audioAi = new GoogleGenAI({
  apiKey: process.env.GEMINI_API_KEY,
  apiVersion: 'v1beta',
  httpOptions: {
    headers: {
      'User-Agent': 'aistudio-build',
    },
  },
});

const ALLOWED_AUDIO_MIMES = new Set([
  'audio/webm',
  'audio/ogg',
  'audio/mp4',
  'audio/mpeg',
  'audio/wav',
  'audio/x-wav',
  'audio/aac',
]);

const MAX_AUDIO_BASE64_CHARS = 3_500_000; // ~2.5MB decoded audio

interface CachedPronunciationEval {
  score: number;
  transcript: string;
  feedbackVi: string;
  words: Array<{
    word: string;
    status: 'correct' | 'close' | 'missed';
    noteVi?: string;
  }>;
}

function sanitizeAudioMime(raw: unknown): string | null {
  if (typeof raw !== 'string') return null;
  const base = raw.split(';')[0].trim().toLowerCase();
  if (!ALLOWED_AUDIO_MIMES.has(base)) return null;
  return base === 'audio/x-wav' ? 'audio/wav' : base;
}

function sanitizeText(raw: unknown): string {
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

function hashTextKey(text: string): string {
  return crypto.createHash('sha256').update(text).digest('hex');
}

// --- Persistent + In-Memory TTS Cache (supports both Gemini WAV and fallback MP3) ---
interface CachedTtsAudio {
  buffer: Buffer;
  mimeType: 'audio/wav' | 'audio/mpeg';
}

const MAX_TTS_MEM_ENTRIES = 350;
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
    // Ignore disk read errors
  }
  return null;
}

function writeTtsDiskCache(text: string, audio: CachedTtsAudio): void {
  try {
    fs.mkdirSync(TTS_DISK_DIR, { recursive: true });
    const ext = audio.mimeType === 'audio/mpeg' ? 'mp3' : 'wav';
    const filePath = path.join(TTS_DISK_DIR, `${hashTextKey(text)}.${ext}`);
    fs.writeFile(filePath, audio.buffer, () => {
      // Best-effort async persist
    });
  } catch {
    // Ignore disk write errors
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

export class TtsRateLimitError extends Error {
  retryAfterSec: number;
  constructor(retryAfterSec: number, message = 'TTS rate limit exceeded') {
    super(message);
    this.name = 'TtsRateLimitError';
    this.retryAfterSec = retryAfterSec;
  }
}

function extractRateLimitRetrySec(err: unknown): number | null {
  if (err instanceof TtsRateLimitError) {
    return err.retryAfterSec;
  }
  const obj = err as {
    status?: number;
    statusCode?: number;
    headers?: { get?: (k: string) => string | null } | Record<string, string>;
    message?: string;
  } | null;
  const status = obj?.status ?? obj?.statusCode;
  const msg = String(obj?.message || '');
  if (status !== 429 && !/\b429\b|rate limit|too_many_requests/i.test(msg)) {
    return null;
  }

  let retrySec = 300;
  try {
    const hdr = obj?.headers;
    const rawRetry =
      hdr && typeof (hdr as { get?: unknown }).get === 'function'
        ? (hdr as { get: (k: string) => string | null }).get('retry-after')
        : hdr && typeof hdr === 'object'
        ? (hdr as Record<string, string>)['retry-after']
        : null;
    if (rawRetry) {
      const parsed = Number.parseInt(rawRetry, 10);
      if (Number.isFinite(parsed) && parsed > 0) {
        retrySec = parsed;
      }
    }
  } catch {
    // Use default retry window
  }
  return Math.max(60, Math.min(1800, retrySec));
}

async function defaultSynthesizeTtsApi(text: string): Promise<Buffer> {
  const interaction = await audioAi.interactions.create(
    {
      model: 'gemini-3.8-flash-lite-tts',
      input: [
        {
          type: 'text',
          text,
          annotations: [
            {
              type: 'speech_metadata',
              style:
                'Clear, friendly American English teacher pronouncing distinctly for beginner learners',
            },
          ],
        },
      ],
      response_format: { type: 'audio' },
      generation_config: {
        speech_config: [
          {
            language: 'en-US',
            voice: 'Kore',
          },
        ],
      },
      store: false,
    },
    { maxRetries: 0, timeout: 6000 }
  );

  const audio = interaction.output_audio;
  if (!audio?.data) {
    throw new Error('TTS model returned no audio data');
  }
  return Buffer.from(audio.data, 'base64');
}

function splitTextForTtsChunks(text: string, maxLen = 175): string[] {
  if (text.length <= maxLen) return [text];
  const chunks: string[] = [];
  let remaining = text.trim();
  while (remaining.length > maxLen) {
    const slice = remaining.slice(0, maxLen);
    let breakIdx = Math.max(
      slice.lastIndexOf('. '),
      slice.lastIndexOf('! '),
      slice.lastIndexOf('? '),
      slice.lastIndexOf(', '),
      slice.lastIndexOf('; ')
    );
    if (breakIdx < 40) {
      breakIdx = slice.lastIndexOf(' ');
    }
    if (breakIdx < 20) {
      breakIdx = maxLen;
    } else {
      breakIdx += 1;
    }
    const piece = remaining.slice(0, breakIdx).trim();
    if (piece) chunks.push(piece);
    remaining = remaining.slice(breakIdx).trim();
  }
  if (remaining) chunks.push(remaining);
  return chunks;
}

async function fetchGoogleTranslateMp3Chunk(chunk: string): Promise<Buffer> {
  const endpoints = [
    `https://translate.googleapis.com/translate_tts?ie=UTF-8&client=gtx&tl=en-US&q=${encodeURIComponent(chunk)}`,
    `https://translate.google.com/translate_tts?ie=UTF-8&client=tw-ob&tl=en&q=${encodeURIComponent(chunk)}`,
  ];

  let lastErr: Error | null = null;
  for (const url of endpoints) {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 5000);
    try {
      const resp = await fetch(url, {
        headers: {
          'User-Agent':
            'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36',
          Accept: 'audio/mpeg, audio/*;q=0.9',
        },
        signal: controller.signal,
      });
      if (!resp.ok) {
        lastErr = new Error(`Fallback TTS HTTP ${resp.status}`);
        continue;
      }
      const arr = await resp.arrayBuffer();
      if (arr.byteLength < 64) {
        lastErr = new Error('Fallback TTS returned empty audio');
        continue;
      }
      return Buffer.from(arr);
    } catch (err) {
      lastErr = err instanceof Error ? err : new Error('Fallback TTS failed');
    } finally {
      clearTimeout(timer);
    }
  }
  throw lastErr || new Error('Fallback TTS unavailable');
}

async function defaultFallbackSynthesizeMp3(text: string): Promise<Buffer> {
  const chunks = splitTextForTtsChunks(text, 175);
  const buffers: Buffer[] = [];
  for (const chunk of chunks) {
    buffers.push(await fetchGoogleTranslateMp3Chunk(chunk));
  }
  return Buffer.concat(buffers);
}

// --- Persistent Pronunciation Error-Pattern Cache (targetText + transcript) ---
const MAX_PATTERN_CACHE = 600;
const patternCache = new Map<string, CachedPronunciationEval>();
let patternPersistTimer: ReturnType<typeof setTimeout> | null = null;

function loadPatternCacheFromDisk() {
  try {
    if (!fs.existsSync(PATTERN_CACHE_FILE)) return;
    const raw = fs.readFileSync(PATTERN_CACHE_FILE, 'utf8');
    const entries = JSON.parse(raw) as Array<[string, CachedPronunciationEval]>;
    if (Array.isArray(entries)) {
      for (const [k, v] of entries.slice(-MAX_PATTERN_CACHE)) {
        if (typeof k === 'string' && v && typeof v.score === 'number') {
          patternCache.set(k, v);
        }
      }
    }
  } catch {
    // Ignore corrupt/missing cache
  }
}

function schedulePatternCachePersist() {
  if (patternPersistTimer) return;
  patternPersistTimer = setTimeout(() => {
    patternPersistTimer = null;
    try {
      fs.mkdirSync(CACHE_ROOT, { recursive: true });
      const serialized = JSON.stringify(Array.from(patternCache.entries()));
      fs.writeFile(PATTERN_CACHE_FILE, serialized, () => {
        // Best-effort persist
      });
    } catch {
      // Ignore write errors
    }
  }, 1500);
}

function setPatternCache(key: string, value: CachedPronunciationEval) {
  if (patternCache.has(key)) patternCache.delete(key);
  patternCache.set(key, value);
  if (patternCache.size > MAX_PATTERN_CACHE) {
    const oldest = patternCache.keys().next().value;
    if (oldest !== undefined) patternCache.delete(oldest);
  }
  schedulePatternCachePersist();
}

loadPatternCacheFromDisk();

// --- Gentle Daily Deep-Check Guard per IP (only counts uncached Gemini calls) ---
const MAX_DEEP_CHECKS_PER_IP_DAY = 35;
const ipDailyCounters = new Map<string, { day: string; count: number }>();

function getUtcDayKey(): string {
  return new Date().toISOString().slice(0, 10);
}

function checkAndIncrementDeepQuota(ipKey: string): boolean {
  const today = getUtcDayKey();
  const prev = ipDailyCounters.get(ipKey);
  if (!prev || prev.day !== today) {
    ipDailyCounters.set(ipKey, { day: today, count: 1 });
    if (ipDailyCounters.size > 2000) {
      ipDailyCounters.clear();
    }
    return true;
  }
  if (prev.count >= MAX_DEEP_CHECKS_PER_IP_DAY) {
    return false;
  }
  prev.count += 1;
  return true;
}

// --- Lightweight Telemetry Event Rate Guard per IP (prevent log flooding) ---
const telemetryIpWindow = new Map<string, { minute: number; count: number }>();
function allowTelemetryEvent(ipKey: string): boolean {
  const minute = Math.floor(Date.now() / 60000);
  const prev = telemetryIpWindow.get(ipKey);
  if (!prev || prev.minute !== minute) {
    telemetryIpWindow.set(ipKey, { minute, count: 1 });
    if (telemetryIpWindow.size > 2000) telemetryIpWindow.clear();
    return true;
  }
  if (prev.count >= 120) return false;
  prev.count += 1;
  return true;
}

export interface CreateAppOptions {
  enableVite?: boolean;
  isolatedForTest?: boolean;
  ttsSynthesizer?: (text: string) => Promise<Buffer>;
  fallbackTtsSynthesizer?: ((text: string) => Promise<Buffer>) | null;
  pronunciationScorer?: (params: {
    targetText: string;
    mimeType: string;
    audioBase64: string;
  }) => Promise<{ evaluation: CachedPronunciationEval; tokensUsed?: number }>;
  hasGeminiApiKey?: () => boolean;
}

export async function createApp(options: CreateAppOptions = {}) {
  const app = express();
  app.set('trust proxy', 1);

  const isolated = Boolean(options.isolatedForTest);
  const localTtsCache = isolated ? new Map<string, CachedTtsAudio>() : ttsCache;
  const localInFlight = isolated
    ? new Map<string, Promise<CachedTtsAudio>>()
    : inFlightTts;
  const synthFn = options.ttsSynthesizer ?? defaultSynthesizeTtsApi;
  const fallbackSynthFn =
    options.fallbackTtsSynthesizer === undefined
      ? defaultFallbackSynthesizeMp3
      : options.fallbackTtsSynthesizer;
  const hasApiKey =
    options.hasGeminiApiKey ?? (() => Boolean(process.env.GEMINI_API_KEY));

  let ttsCooldownUntilMs = 0;
  let pronCooldownUntilMs = 0;

  function setLocalTtsMemCache(key: string, value: CachedTtsAudio) {
    if (localTtsCache.has(key)) localTtsCache.delete(key);
    localTtsCache.set(key, value);
    if (localTtsCache.size > MAX_TTS_MEM_ENTRIES) {
      const oldestKey = localTtsCache.keys().next().value;
      if (oldestKey !== undefined) localTtsCache.delete(oldestKey);
    }
  }

  async function synthesizeForApp(
    text: string,
    cacheOnly: boolean
  ): Promise<
    | {
        hit: true;
        audio: CachedTtsAudio;
        source: 'mem_cache' | 'disk_cache' | 'api' | 'fallback_mp3';
      }
    | { hit: false; reason: 'cache_miss' }
  > {
    const memHit = localTtsCache.get(text);
    if (memHit) {
      setLocalTtsMemCache(text, memHit);
      return { hit: true, audio: memHit, source: 'mem_cache' };
    }

    if (!isolated) {
      const diskHit = readTtsDiskCache(text);
      if (diskHit) {
        setLocalTtsMemCache(text, diskHit);
        return { hit: true, audio: diskHit, source: 'disk_cache' };
      }
    }

    if (cacheOnly) {
      return { hit: false, reason: 'cache_miss' };
    }

    const existing = localInFlight.get(text);
    if (existing) {
      return { hit: true, audio: await existing, source: 'mem_cache' };
    }

    let resolvedSource: 'api' | 'fallback_mp3' = 'api';

    const work = (async (): Promise<CachedTtsAudio> => {
      const now = Date.now();
      let primaryErr: unknown = null;

      // Tier 2: Try Gemini TTS if configured & not in 429 cooldown
      if (hasApiKey() && now >= ttsCooldownUntilMs) {
        try {
          const wavBuffer = await synthFn(text);
          const entry: CachedTtsAudio = {
            buffer: wavBuffer,
            mimeType: 'audio/wav',
          };
          resolvedSource = 'api';
          setLocalTtsMemCache(text, entry);
          if (!isolated) writeTtsDiskCache(text, entry);
          return entry;
        } catch (err) {
          primaryErr = err;
          const retryAfterSec = extractRateLimitRetrySec(err);
          if (retryAfterSec !== null) {
            ttsCooldownUntilMs = Math.max(
              ttsCooldownUntilMs,
              Date.now() + retryAfterSec * 1000
            );
          } else {
            console.error(
              '[/api/tts] primary Gemini error, switching to fallback:',
              err instanceof Error ? err.message : err
            );
          }
        }
      } else if (now < ttsCooldownUntilMs) {
        primaryErr = new TtsRateLimitError(
          Math.max(1, Math.ceil((ttsCooldownUntilMs - now) / 1000)),
          'Gemini TTS rate-limit cooldown active'
        );
      }

      // Tier 3: Real-audio server MP3 fallback (works in ALL browsers & sandboxed iframes, 0 API cost)
      if (fallbackSynthFn) {
        const mp3Buffer = await fallbackSynthFn(text);
        const entry: CachedTtsAudio = {
          buffer: mp3Buffer,
          mimeType: 'audio/mpeg',
        };
        resolvedSource = 'fallback_mp3';
        setLocalTtsMemCache(text, entry);
        if (!isolated) writeTtsDiskCache(text, entry);
        return entry;
      }

      if (primaryErr) throw primaryErr;
      throw new Error('TTS service is not configured.');
    })();

    localInFlight.set(text, work);
    try {
      const audio = await work;
      return { hit: true, audio, source: resolvedSource };
    } finally {
      localInFlight.delete(text);
    }
  }

  app.get('/api/health', (_req: Request, res: Response) => {
    res.status(200).json({ ok: true });
  });

  app.post(
    '/api/tts',
    express.json({ limit: '32kb' }),
    async (req: Request, res: Response) => {
      const text = sanitizeText(req.body?.text);
      const cacheOnly = req.body?.cacheOnly === true;
      if (!text) {
        res.status(400).json({ error: 'Missing text to synthesize.' });
        return;
      }

      const started = Date.now();
      try {
        // Check cache first (0ms, zero upstream calls)
        const cachedCheck = await synthesizeForApp(text, true);
        if (cachedCheck.hit) {
          recordTtsMetric(
            cachedCheck.source === 'disk_cache' ? 'disk_cache' : 'mem_cache',
            Date.now() - started
          );
          res.setHeader('Content-Type', cachedCheck.audio.mimeType);
          res.setHeader('X-TTS-Source', cachedCheck.source);
          res.setHeader('Cache-Control', 'public, max-age=86400');
          res.setHeader(
            'Content-Length',
            String(cachedCheck.audio.buffer.length)
          );
          res.status(200).send(cachedCheck.audio.buffer);
          return;
        }

        if (cacheOnly) {
          res.status(204).end();
          return;
        }

        const result = await synthesizeForApp(text, false);
        if (!result.hit) {
          res.status(204).end();
          return;
        }

        recordTtsMetric(
          result.source === 'fallback_mp3' ? 'fallback' : result.source,
          Date.now() - started
        );
        res.setHeader('Content-Type', result.audio.mimeType);
        res.setHeader('X-TTS-Source', result.source);
        res.setHeader('Cache-Control', 'public, max-age=86400');
        res.setHeader('Content-Length', String(result.audio.buffer.length));
        res.status(200).send(result.audio.buffer);
      } catch (err) {
        const retryAfterSec = extractRateLimitRetrySec(err);
        if (retryAfterSec !== null) {
          ttsCooldownUntilMs = Math.max(
            ttsCooldownUntilMs,
            Date.now() + retryAfterSec * 1000
          );
          recordTtsMetric('rate_limit', Date.now() - started);
          res.setHeader('Retry-After', String(retryAfterSec));
          res.status(429).json({
            error: 'tts_rate_limited',
            retryAfterSec,
          });
          return;
        }

        const message = err instanceof Error ? err.message : 'TTS failed';
        recordTtsMetric('error', Date.now() - started, message);
        console.error('[/api/tts] synthesis error:', message);
        res.status(502).json({
          error: 'Failed to synthesize audio right now.',
        });
      }
    }
  );

  app.post(
    '/api/pronunciation-score',
    express.json({ limit: '4mb' }),
    async (req: Request, res: Response) => {
      const started = Date.now();
      const targetText = sanitizeText(req.body?.targetText);
      const clientTranscript = sanitizeText(req.body?.clientTranscript);
      const mimeType = sanitizeAudioMime(req.body?.mimeType);
      const audioBase64 =
        typeof req.body?.audioBase64 === 'string'
          ? req.body.audioBase64.trim()
          : '';

      if (!targetText) {
        res.status(400).json({ error: 'Thiếu câu tiếng Anh mẫu.' });
        return;
      }

      // 1. Check error-pattern cache first (0 API cost, 1ms response!)
      const normTarget = normalizePatternSegment(targetText);
      const normClientTranscript = normalizePatternSegment(clientTranscript);
      if (normTarget && normClientTranscript.length >= 2) {
        const patternKey = `${normTarget}::${normClientTranscript}`;
        const cached = patternCache.get(patternKey);
        if (cached) {
          setPatternCache(patternKey, cached);
          recordPronunciationServerMetric('cache', Date.now() - started);
          res.status(200).json({ ...cached, source: 'cache' });
          return;
        }
      }

      if (!mimeType) {
        res.status(400).json({ error: 'Định dạng âm thanh không được hỗ trợ.' });
        return;
      }
      if (
        audioBase64.length < 100 ||
        audioBase64.length > MAX_AUDIO_BASE64_CHARS
      ) {
        res.status(400).json({
          error: 'Bản ghi âm quá ngắn hoặc quá dài. Hãy đọc trong 1–12 giây nhé.',
        });
        return;
      }

      if (!hasApiKey()) {
        recordPronunciationServerMetric('rate_limit', 0);
        res.status(503).json({
          error: 'Dịch vụ chấm phát âm AI chưa sẵn sàng.',
        });
        return;
      }

      const now = Date.now();
      if (now < pronCooldownUntilMs) {
        const retryAfterSec = Math.max(
          1,
          Math.ceil((pronCooldownUntilMs - now) / 1000)
        );
        recordPronunciationServerMetric('rate_limit', now - started);
        res.setHeader('Retry-After', String(retryAfterSec));
        res.status(429).json({
          error: 'quota_exceeded',
          upstreamRateLimited: true,
          retryAfterSec,
        });
        return;
      }

      const clientIp = req.ip || req.socket.remoteAddress || 'unknown';
      if (!checkAndIncrementDeepQuota(clientIp)) {
        recordPronunciationServerMetric('quota', Date.now() - started);
        res.status(429).json({
          error: 'quota_exceeded',
        });
        return;
      }

      try {
        let evaluation: CachedPronunciationEval;
        let tokensUsed = 0;

        if (options.pronunciationScorer) {
          const customRes = await options.pronunciationScorer({
            targetText,
            mimeType,
            audioBase64,
          });
          evaluation = customRes.evaluation;
          tokensUsed = customRes.tokensUsed || 0;
        } else {
          const interaction = await ai.interactions.create(
            {
              model: 'gemini-helium',
              system_instruction:
                'You are a friendly, encouraging English pronunciation coach for Vietnamese beginners (A0–A2). Listen carefully to the learner audio and compare it against the target English text. Score honestly from 0 to 100 (0 if silence/unintelligible, 40–69 if understandable with pronunciation errors, 70–84 if good with minor issues, 85–100 if clear and accurate). Give short, actionable Vietnamese feedback (max 2 sentences) mentioning specific ending sounds, vowels, or stress to improve.',
              input: [
                {
                  type: 'audio',
                  mime_type: mimeType,
                  data: audioBase64,
                },
                {
                  type: 'text',
                  text: `Target English text: "${targetText}". Evaluate each word of the target text in order, transcribe what you actually heard, assign a 0-100 pronunciation score, and write brief Vietnamese coaching feedback.`,
                },
              ],
              generation_config: {
                thinking_level: 'minimal',
              },
              response_format: {
                type: 'text',
                mime_type: 'application/json',
                schema: {
                  type: 'object',
                  properties: {
                    score: {
                      type: 'integer',
                      description: 'Overall pronunciation score from 0 to 100.',
                    },
                    transcript: {
                      type: 'string',
                      description:
                        'Exact English words heard from the audio, or empty string if silent.',
                    },
                    feedbackVi: {
                      type: 'string',
                      description:
                        'Encouraging 1-2 sentence Vietnamese feedback on pronunciation, stress, or ending sounds.',
                    },
                    words: {
                      type: 'array',
                      description:
                        'Word-by-word evaluation matching each word in the target English text in order.',
                      items: {
                        type: 'object',
                        properties: {
                          word: { type: 'string' },
                          status: {
                            type: 'string',
                            enum: ['correct', 'close', 'missed'],
                          },
                          noteVi: {
                            type: 'string',
                            description:
                              'Optional short Vietnamese pronunciation tip for close/missed words.',
                          },
                        },
                        required: ['word', 'status'],
                      },
                    },
                  },
                  required: ['score', 'transcript', 'feedbackVi', 'words'],
                },
              },
              store: false,
            },
            { maxRetries: 0, timeout: 10000 }
          );

          const usage = (
            interaction as unknown as {
              usage?: {
                total_tokens?: number;
                total_input_tokens?: number;
                total_output_tokens?: number;
              };
            }
          ).usage;
          if (usage) {
            tokensUsed =
              Number(usage.total_tokens) ||
              (Number(usage.total_input_tokens) || 0) +
                (Number(usage.total_output_tokens) || 0);
          }

          const rawJson = interaction.output_text?.trim();
          if (!rawJson) {
            throw new Error('Model returned empty pronunciation evaluation');
          }

          const parsed = JSON.parse(rawJson) as {
            score?: number;
            transcript?: string;
            feedbackVi?: string;
            words?: Array<{ word?: string; status?: string; noteVi?: string }>;
          };

          evaluation = {
            score: Math.max(
              0,
              Math.min(100, Math.round(Number(parsed.score) || 0))
            ),
            transcript: String(parsed.transcript || '').slice(0, 300),
            feedbackVi:
              String(parsed.feedbackVi || '').trim().slice(0, 400) ||
              'Hãy nghe mẫu chậm và thử đọc lại rõ âm cuối nhé!',
            words: Array.isArray(parsed.words)
              ? parsed.words.slice(0, 40).map((w) => ({
                  word: String(w.word || '').slice(0, 40),
                  status:
                    w.status === 'correct' ||
                    w.status === 'close' ||
                    w.status === 'missed'
                      ? w.status
                      : 'close',
                  noteVi: w.noteVi ? String(w.noteVi).slice(0, 120) : undefined,
                }))
              : [],
          };
        }

        // Store reusable error pattern for future zero-cost hits
        if (normTarget && normClientTranscript.length >= 2) {
          setPatternCache(`${normTarget}::${normClientTranscript}`, evaluation);
        }
        const normModelTranscript = normalizePatternSegment(
          evaluation.transcript
        );
        if (normTarget && normModelTranscript.length >= 2) {
          setPatternCache(`${normTarget}::${normModelTranscript}`, evaluation);
        }

        recordPronunciationServerMetric(
          'deep',
          Date.now() - started,
          undefined,
          tokensUsed
        );
        res.status(200).json({ ...evaluation, source: 'deep' });
      } catch (err) {
        const retryAfterSec = extractRateLimitRetrySec(err);
        if (retryAfterSec !== null) {
          pronCooldownUntilMs = Math.max(
            pronCooldownUntilMs,
            Date.now() + retryAfterSec * 1000
          );
          recordPronunciationServerMetric('rate_limit', Date.now() - started);
          res.setHeader('Retry-After', String(retryAfterSec));
          res.status(429).json({
            error: 'quota_exceeded',
            upstreamRateLimited: true,
            retryAfterSec,
          });
          return;
        }

        const message =
          err instanceof Error ? err.message : 'Pronunciation scoring failed';
        recordPronunciationServerMetric('error', Date.now() - started, message);
        console.error('[/api/pronunciation-score] error:', message);
        res.status(502).json({
          error: 'Không thể chấm điểm phát âm lúc này. Vui lòng thử lại nhé.',
        });
      }
    }
  );

  // Anonymous client telemetry ingestion (strictly validated & rate-limited, zero PII)
  app.post(
    '/api/telemetry/event',
    express.json({ limit: '8kb' }),
    (req: Request, res: Response) => {
      const clientIp = req.ip || req.socket.remoteAddress || 'unknown';
      if (!allowTelemetryEvent(clientIp)) {
        res.status(429).json({ ok: false });
        return;
      }

      const eventType =
        typeof req.body?.eventType === 'string' ? req.body.eventType.trim() : '';
      const sessionId =
        typeof req.body?.sessionId === 'string'
          ? req.body.sessionId.trim().slice(0, 64)
          : undefined;
      const level =
        typeof req.body?.level === 'string' ? req.body.level.trim() : undefined;
      const section =
        typeof req.body?.section === 'string'
          ? req.body.section.trim()
          : undefined;
      const detail =
        typeof req.body?.detail === 'string'
          ? req.body.detail.trim().slice(0, 220)
          : undefined;

      const accepted = recordClientTelemetryEvent({
        eventType,
        sessionId,
        level,
        section,
        detail,
      });

      res.status(accepted ? 202 : 400).json({ ok: accepted });
    }
  );

  // Protected Admin-Only Telemetry Dashboard API (cryptographically verified Firebase Admin Bearer token)
  app.get('/api/admin/telemetry', async (req: Request, res: Response) => {
    const authResult = await verifyFirebaseAdminBearer(
      req.headers.authorization
    );
    if (!authResult.ok) {
      res.status(authResult.status).json({ error: authResult.reason });
      return;
    }

    res.setHeader('Cache-Control', 'no-store');
    res.status(200).json(
      buildAdminTelemetrySnapshot({
        ttsDiskFileCount: countTtsDiskFiles(),
        patternCacheSize: patternCache.size,
        ttsCooldownUntilMs,
        pronCooldownUntilMs,
        hasGeminiApiKey: hasApiKey(),
      })
    );
  });

  app.post(
    '/api/admin/telemetry/clear-errors',
    async (req: Request, res: Response) => {
      const authResult = await verifyFirebaseAdminBearer(
        req.headers.authorization
      );
      if (!authResult.ok) {
        res.status(authResult.status).json({ error: authResult.reason });
        return;
      }
      clearTelemetryErrors();
      res.status(200).json({ ok: true });
    }
  );

  const enableVite = options.enableVite ?? true;
  const isProd =
    process.env.NODE_ENV === 'production' ||
    process.env.npm_lifecycle_event === 'start';

  if (enableVite) {
    if (!isProd) {
      const { createServer: createViteServer } = await import('vite');
      const vite = await createViteServer({
        server: { middlewareMode: true },
        appType: 'spa',
      });
      app.use(vite.middlewares);
    } else {
      const distDir = path.resolve(APP_ROOT, 'dist');
      app.use(express.static(distDir));
      app.get('*', (_req: Request, res: Response) => {
        res.sendFile(path.join(distDir, 'index.html'));
      });
    }
  }

  return app;
}
