export interface WordPronunciationFeedback {
  word: string;
  status: 'correct' | 'close' | 'missed';
  noteVi?: string;
}

export interface PronunciationScoreResult {
  score: number;
  transcript: string;
  feedbackVi: string;
  words: WordPronunciationFeedback[];
  source?: 'local' | 'cache' | 'deep';
}

const DAILY_QUOTA_KEY = 'lingostep_deep_score_quota_v1';
const CLIENT_PATTERN_CACHE_KEY = 'lingostep_pron_pattern_cache_v1';
const MAX_DAILY_DEEP_CHECKS = 10;
const MAX_CLIENT_PATTERNS = 80;
const PRON_FETCH_TIMEOUT_MS = 12000;

let serverPronCooldownUntil = 0;

export function isServerPronInCooldown(): boolean {
  return Date.now() < serverPronCooldownUntil;
}

function getTodayKey(): string {
  const d = new Date();
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

export function getRemainingDeepChecks(): number {
  try {
    const raw = window.localStorage.getItem(DAILY_QUOTA_KEY);
    if (!raw) return MAX_DAILY_DEEP_CHECKS;
    const parsed = JSON.parse(raw) as { day?: string; used?: number };
    if (parsed.day !== getTodayKey()) return MAX_DAILY_DEEP_CHECKS;
    return Math.max(0, MAX_DAILY_DEEP_CHECKS - (Number(parsed.used) || 0));
  } catch {
    return MAX_DAILY_DEEP_CHECKS;
  }
}

function consumeOneDeepCheck(): void {
  try {
    const today = getTodayKey();
    const raw = window.localStorage.getItem(DAILY_QUOTA_KEY);
    let used = 0;
    if (raw) {
      const parsed = JSON.parse(raw) as { day?: string; used?: number };
      if (parsed.day === today) {
        used = Number(parsed.used) || 0;
      }
    }
    window.localStorage.setItem(
      DAILY_QUOTA_KEY,
      JSON.stringify({ day: today, used: used + 1 })
    );
  } catch {
    // Ignore storage errors
  }
}

function normalizeForPattern(text: string): string {
  return text
    .toLowerCase()
    .replace(/[^a-z0-9'\s]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function loadClientPatternCache(): Record<string, PronunciationScoreResult> {
  try {
    const raw = window.localStorage.getItem(CLIENT_PATTERN_CACHE_KEY);
    if (!raw) return {};
    const parsed = JSON.parse(raw);
    return parsed && typeof parsed === 'object' ? parsed : {};
  } catch {
    return {};
  }
}

export function lookupClientPatternCache(
  targetText: string,
  transcript: string
): PronunciationScoreResult | null {
  const normTarget = normalizeForPattern(targetText);
  const normTrans = normalizeForPattern(transcript);
  if (!normTarget || normTrans.length < 2) return null;
  const cache = loadClientPatternCache();
  const hit = cache[`${normTarget}::${normTrans}`];
  return hit ? { ...hit, source: 'cache' } : null;
}

export function saveClientPatternCache(
  targetText: string,
  transcript: string,
  result: PronunciationScoreResult
): void {
  const normTarget = normalizeForPattern(targetText);
  const normTrans = normalizeForPattern(transcript);
  if (!normTarget || normTrans.length < 2) return;
  try {
    const cache = loadClientPatternCache();
    cache[`${normTarget}::${normTrans}`] = result;
    const keys = Object.keys(cache);
    if (keys.length > MAX_CLIENT_PATTERNS) {
      for (const oldKey of keys.slice(0, keys.length - MAX_CLIENT_PATTERNS)) {
        delete cache[oldKey];
      }
    }
    window.localStorage.setItem(CLIENT_PATTERN_CACHE_KEY, JSON.stringify(cache));
  } catch {
    // Ignore storage quota errors
  }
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

function cleanWordToken(word: string): string {
  return word.toLowerCase().replace(/[^a-z0-9']/g, '');
}

function phoneticSkeleton(word: string): string {
  return cleanWordToken(word)
    .replace(/ph/g, 'f')
    .replace(/ck/g, 'k')
    .replace(/c(?=[eiy])/g, 's')
    .replace(/c/g, 'k')
    .replace(/th/g, 't')
    .replace(/sh/g, 's')
    .replace(/z/g, 's')
    .replace(/([a-z])\1+/g, '$1');
}

function levenshtein(a: string, b: string): number {
  const m = a.length;
  const n = b.length;
  if (m === 0) return n;
  if (n === 0) return m;
  const dp: number[] = Array.from({ length: n + 1 }, (_, j) => j);
  for (let i = 1; i <= m; i++) {
    let prev = dp[0];
    dp[0] = i;
    for (let j = 1; j <= n; j++) {
      const temp = dp[j];
      const cost = a[i - 1] === b[j - 1] ? 0 : 1;
      dp[j] = Math.min(dp[j] + 1, dp[j - 1] + 1, prev + cost);
      prev = temp;
    }
  }
  return dp[n];
}

function buildWordTipVi(word: string): string {
  const clean = cleanWordToken(word);
  if (clean.includes('th')) {
    return 'Đặt nhẹ đầu lưỡi giữa hai răng khi đọc âm "th".';
  }
  if (/[stdkpg]$/.test(clean)) {
    return `Bật rõ âm cuối "${clean.slice(-1)}" ở cuối từ.`;
  }
  return 'Nghe chậm lại mẫu rồi đọc rõ từng âm tiết.';
}

/**
 * Zero-cost client-side phonetic pronunciation scorer using browser transcript + confidence.
 */
export function evaluatePronunciationLocally(
  targetText: string,
  spokenTranscript: string,
  confidence = 0.88
): PronunciationScoreResult {
  const displayTokens = targetText.trim().split(/\s+/).filter(Boolean);
  const spokenTokens = normalizeForPattern(spokenTranscript)
    .split(/\s+/)
    .filter(Boolean);

  if (spokenTokens.length === 0) {
    return {
      score: 0,
      transcript: '',
      feedbackVi: 'Chưa nghe rõ giọng đọc. Bạn hãy để micro gần hơn và đọc to rõ nhé.',
      words: displayTokens.map((w) => ({ word: w, status: 'missed' })),
      source: 'local',
    };
  }

  let totalWeight = 0;
  const wordResults: WordPronunciationFeedback[] = displayTokens.map((raw) => {
    const targetClean = cleanWordToken(raw);
    if (!targetClean) {
      totalWeight += 1;
      return { word: raw, status: 'correct' };
    }

    if (spokenTokens.includes(targetClean)) {
      totalWeight += 1;
      return { word: raw, status: 'correct' };
    }

    const targetPhon = phoneticSkeleton(targetClean);
    let bestClose = false;
    for (const sp of spokenTokens) {
      const spPhon = phoneticSkeleton(sp);
      const maxDist = targetClean.length <= 4 ? 1 : 2;
      if (
        spPhon === targetPhon ||
        levenshtein(targetClean, sp) <= maxDist ||
        levenshtein(targetPhon, spPhon) <= 1
      ) {
        bestClose = true;
        break;
      }
    }

    if (bestClose) {
      totalWeight += 0.65;
      return {
        word: raw,
        status: 'close',
        noteVi: buildWordTipVi(raw),
      };
    }

    return {
      word: raw,
      status: 'missed',
      noteVi: buildWordTipVi(raw),
    };
  });

  const baseRatio = totalWeight / Math.max(1, displayTokens.length);
  const confFactor = Math.min(1, Math.max(0.75, confidence || 0.88));
  const rawScore = Math.round(baseRatio * (88 + confFactor * 12));
  const score = Math.max(0, Math.min(100, rawScore));

  const weakWords = wordResults
    .filter((w) => w.status !== 'correct')
    .map((w) => w.word);

  let feedbackVi = '';
  if (score >= 90) {
    feedbackVi = 'Phát âm rất rõ ràng và tự nhiên! Giữ vững phong độ nhé.';
  } else if (score >= 70) {
    feedbackVi = weakWords.length
      ? `Đọc khá tốt rồi! Chú ý bật rõ hơn từ: ${weakWords.slice(0, 3).join(', ')}.`
      : 'Đọc khá rõ ràng! Nghe mẫu một lần nữa để trôi chảy hơn nhé.';
  } else {
    feedbackVi = weakWords.length
      ? `Hãy bấm "Nghe chậm" rồi luyện lại các từ: ${weakWords.slice(0, 3).join(', ')}.`
      : 'Chưa khớp lắm với câu mẫu. Bấm "Nghe chậm" rồi đọc theo từng cụm nhé.';
  }

  return {
    score,
    transcript: spokenTranscript.trim(),
    feedbackVi,
    words: wordResults,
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

  if (result.source === 'deep') {
    consumeOneDeepCheck();
  }
  if (clientTranscript) {
    saveClientPatternCache(targetText, clientTranscript, result);
  }
  if (result.transcript) {
    saveClientPatternCache(targetText, result.transcript, result);
  }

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
