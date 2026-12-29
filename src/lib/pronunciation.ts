import { getStoredPreviewRole } from './api';
import {
  evaluatePronunciationStrict,
  stripNoiseTags,
  type WordPronunciationFeedback,
} from './pronunciationMatcher';

export type { WordPronunciationFeedback };

export interface PronunciationScoreResult {
  score: number;
  transcript: string;
  feedbackVi: string;
  words: WordPronunciationFeedback[];
  source?: 'local' | 'cache' | 'deep';
}

const PRON_FETCH_TIMEOUT_MS = 12000;

let serverPronCooldownUntil = 0;

export function isServerPronInCooldown(): boolean {
  return Date.now() < serverPronCooldownUntil;
}

/**
 * Local Mac mini M4 Whisper.cpp has zero API quota, so deep checks are unlimited.
 */
export function getRemainingDeepChecks(): number {
  return 999;
}

/**
 * Audio-blind text pattern caching is disabled so sloppy recordings never reuse
 * a previous high score solely because dictation produced the same text.
 */
export function lookupClientPatternCache(
  _targetText: string,
  _transcript: string
): PronunciationScoreResult | null {
  return null;
}

export function saveClientPatternCache(
  _targetText: string,
  _transcript: string,
  _result: PronunciationScoreResult
): void {
  // Intentionally disabled — always score the actual recorded audio
}

export function isMicrophoneRecordingSupported(): boolean {
  return (
    typeof window !== 'undefined' &&
    typeof navigator !== 'undefined' &&
    Boolean(navigator.mediaDevices?.getUserMedia) &&
    typeof MediaRecorder !== 'undefined'
  );
}

export function pickRecorderMimeType(): string {
  if (typeof MediaRecorder === 'undefined') return 'audio/webm';
  const candidates = [
    'audio/webm;codecs=opus',
    'audio/webm',
    'audio/mp4',
    'audio/ogg;codecs=opus',
    'audio/ogg',
  ];
  for (const mime of candidates) {
    if (MediaRecorder.isTypeSupported(mime)) {
      return mime;
    }
  }
  return '';
}

/**
 * Offline/Preview fallback phonetic pronunciation scorer using the shared strict
 * sequence-aligned matcher with conservative browser confidence weighting.
 */
export function evaluatePronunciationLocally(
  targetText: string,
  spokenTranscript: string,
  confidence = 0.78
): PronunciationScoreResult {
  const safeConfidence =
    typeof confidence === 'number' && Number.isFinite(confidence) && confidence > 0
      ? Math.min(0.95, Math.max(0.25, confidence))
      : 0.78;
  const evaluated = evaluatePronunciationStrict(
    targetText,
    stripNoiseTags(spokenTranscript),
    { defaultProbability: safeConfidence }
  );
  return {
    ...evaluated,
    source: 'local',
  };
}

/**
 * Fast client-side silence detector so silent recordings never hit the server.
 */
export async function isAudioLikelySilent(audioBlob: Blob): Promise<boolean> {
  if (typeof window === 'undefined') return false;
  const Ctor =
    window.AudioContext ||
    (window as unknown as { webkitAudioContext?: typeof AudioContext })
      .webkitAudioContext;
  if (!Ctor) return false;
  let ctx: AudioContext | null = null;
  try {
    ctx = new Ctor();
    const arrayBuffer = await audioBlob.arrayBuffer();
    const decoded = await ctx.decodeAudioData(arrayBuffer.slice(0));
    const channel = decoded.getChannelData(0);
    let sumSq = 0;
    const step = Math.max(1, Math.floor(channel.length / 4000));
    let count = 0;
    for (let i = 0; i < channel.length; i += step) {
      sumSq += channel[i] * channel[i];
      count += 1;
    }
    const rms = Math.sqrt(sumSq / Math.max(1, count));
    return rms < 0.004;
  } catch {
    return false;
  } finally {
    if (ctx) {
      ctx.close().catch(() => {
        // Ignore close errors
      });
    }
  }
}

function blobToBase64(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onloadend = () => {
      const result = typeof reader.result === 'string' ? reader.result : '';
      const commaIdx = result.indexOf(',');
      if (commaIdx === -1) {
        reject(new Error('Không thể đọc dữ liệu ghi âm.'));
        return;
      }
      resolve(result.slice(commaIdx + 1));
    };
    reader.onerror = () => reject(new Error('Lỗi đọc dữ liệu ghi âm.'));
    reader.readAsDataURL(blob);
  });
}

export async function scorePronunciationAudio(
  audioBlob: Blob,
  targetText: string,
  clientTranscript = ''
): Promise<PronunciationScoreResult> {
  const audioBase64 = await blobToBase64(audioBlob);
  const rawMime = (audioBlob.type || 'audio/webm').split(';')[0].trim();
  const mimeType = rawMime || 'audio/webm';

  const controller =
    typeof AbortController !== 'undefined' ? new AbortController() : null;
  const timeoutId = controller
    ? setTimeout(() => controller.abort(), PRON_FETCH_TIMEOUT_MS)
    : null;

  let response: Response;
  try {
    response = await fetch('/api/pronunciation-score', {
      method: 'POST',
      credentials: 'include',
      headers: {
        'Content-Type': 'application/json',
        'X-Preview-Role': getStoredPreviewRole(),
      },
      body: JSON.stringify({
        targetText,
        clientTranscript,
        mimeType,
        audioBase64,
      }),
      signal: controller?.signal,
    });
  } finally {
    if (timeoutId !== null) clearTimeout(timeoutId);
  }

  const data = (await response.json().catch(() => ({}))) as Partial<
    PronunciationScoreResult & { error?: string; retryAfterSec?: number }
  >;

  if (
    response.status === 429 ||
    response.status === 503 ||
    data.error === 'quota_exceeded'
  ) {
    const retrySec = Number(data.retryAfterSec) || 300;
    serverPronCooldownUntil =
      Date.now() + Math.max(60_000, Math.min(300_000, retrySec * 1000));
    throw new Error('QUOTA_EXCEEDED');
  }

  if (!response.ok) {
    throw new Error(
      data.error || 'Không thể chấm điểm phát âm lúc này. Vui lòng thử lại.'
    );
  }

  const result: PronunciationScoreResult = {
    score: Math.max(0, Math.min(100, Math.round(Number(data.score) || 0))),
    transcript: String(data.transcript || ''),
    feedbackVi:
      String(data.feedbackVi || '').trim() ||
      'Hãy nghe mẫu và thử đọc rõ từng âm nhé.',
    words: Array.isArray(data.words) ? data.words : [],
    source: data.source === 'cache' ? 'cache' : 'deep',
  };

  return result;
}

export function getPronunciationGrade(score: number): {
  label: string;
  tone: 'good' | 'fair' | 'retry';
} {
  if (score >= 85) return { label: 'Phát âm chuẩn', tone: 'good' };
  if (score >= 70) return { label: 'Khá rõ ràng', tone: 'good' };
  if (score >= 45) return { label: 'Gần đúng — luyện thêm chút', tone: 'fair' };
  return { label: 'Chưa rõ — nghe mẫu rồi thử lại', tone: 'retry' };
}
