import { spawn } from 'child_process';
import crypto from 'crypto';
import fs from 'fs';
import os from 'os';
import path from 'path';

export interface WordPronunciationFeedback {
  word: string;
  status: 'correct' | 'close' | 'missed';
  noteVi?: string;
}

export interface PronunciationEvaluation {
  score: number;
  transcript: string;
  feedbackVi: string;
  words: WordPronunciationFeedback[];
}

export function getLocalTtsBaseUrl(): string {
  return (process.env.LOCAL_TTS_URL || '').trim().replace(/\/$/, '');
}

export function getLocalWhisperBaseUrl(): string {
  return (process.env.LOCAL_WHISPER_URL || '').trim().replace(/\/$/, '');
}

function cleanWordToken(word: string): string {
  return word.toLowerCase().replace(/[^a-z0-9']/g, '');
}

function normalizeTextTokens(text: string): string[] {
  return text
    .toLowerCase()
    .replace(/[^a-z0-9'\s]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .split(/\s+/)
    .filter(Boolean);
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
  if (/^[rl]/.test(clean)) {
    return `Chú ý phân biệt rõ âm đầu "${clean[0]}" khi phát âm.`;
  }
  return 'Nghe chậm lại mẫu rồi đọc rõ từng âm tiết.';
}

/**
 * Deterministic phonetic pronunciation evaluator pairing local Whisper transcript
 * with word-level Vietnamese coaching feedback ($0, zero LLM tokens).
 */
export function evaluateTranscriptAgainstTarget(
  targetText: string,
  spokenTranscript: string
): PronunciationEvaluation {
  const displayTokens = targetText.trim().split(/\s+/).filter(Boolean);
  const cleanedTranscript = spokenTranscript
    .replace(/\[[^\]]*\]|\([^)]*\)/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  const spokenTokens = normalizeTextTokens(cleanedTranscript);

  if (spokenTokens.length === 0) {
    return {
      score: 0,
      transcript: '',
      feedbackVi:
        'Chưa nghe rõ giọng đọc. Bạn hãy để micro gần hơn và đọc to rõ nhé.',
      words: displayTokens.map((w) => ({ word: w, status: 'missed' })),
    };
  }

  let totalWeight = 0;
  const words: WordPronunciationFeedback[] = displayTokens.map((raw) => {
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
  const score = Math.max(0, Math.min(100, Math.round(baseRatio * 100)));

  const weakWords = words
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
    transcript: cleanedTranscript,
    feedbackVi,
    words,
  };
}

/**
 * Calls local Kokoro-82M TTS server running on Mac mini M4.
 * Supports both our bundled FastAPI endpoint (POST /tts) and OpenAI-compatible Kokoro-FastAPI (POST /v1/audio/speech).
 */
export async function synthesizeWithLocalKokoro(
  text: string,
  baseUrlOverride?: string
): Promise<{ buffer: Buffer; mimeType: 'audio/wav' | 'audio/mpeg' }> {
  const baseUrl = (baseUrlOverride ?? getLocalTtsBaseUrl()).replace(/\/$/, '');
  if (!baseUrl) {
    throw new Error('LOCAL_TTS_UNCONFIGURED');
  }

  const voice = (process.env.LOCAL_TTS_VOICE || 'af_heart').trim();
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 8000);

  try {
    let res = await fetch(`${baseUrl}/tts`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ text, voice, speed: 1.0 }),
      signal: controller.signal,
    });

    if (res.status === 404) {
      res = await fetch(`${baseUrl}/v1/audio/speech`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          model: 'kokoro',
          input: text,
          voice,
          response_format: 'wav',
          speed: 1.0,
        }),
        signal: controller.signal,
      });
    }

    if (!res.ok) {
      throw new Error(`Local Kokoro TTS HTTP ${res.status}`);
    }

    const arrayBuf = await res.arrayBuffer();
    const buf = Buffer.from(arrayBuf);
    if (buf.length < 64) {
      throw new Error('Local Kokoro TTS returned empty audio');
    }

    const ct = (res.headers.get('content-type') || 'audio/wav').toLowerCase();
    const mimeType = ct.includes('mpeg') || ct.includes('mp3') ? 'audio/mpeg' : 'audio/wav';
    return { buffer: buf, mimeType };
  } finally {
    clearTimeout(timer);
  }
}

function extensionForMime(mimeType: string): string {
  if (mimeType.includes('wav')) return '.wav';
  if (mimeType.includes('ogg')) return '.ogg';
  if (mimeType.includes('mp4') || mimeType.includes('aac')) return '.m4a';
  if (mimeType.includes('mpeg')) return '.mp3';
  return '.webm';
}

function convertAudioBufferToWav16k(
  audioBuffer: Buffer,
  mimeType: string
): Promise<Buffer> {
  if (mimeType === 'audio/wav') {
    return Promise.resolve(audioBuffer);
  }

  const id = crypto.randomBytes(8).toString('hex');
  const tmpDir = os.tmpdir();
  const inPath = path.join(tmpDir, `lingostep_in_${id}${extensionForMime(mimeType)}`);
  const outPath = path.join(tmpDir, `lingostep_out_${id}.wav`);

  fs.writeFileSync(inPath, audioBuffer);

  return new Promise<Buffer>((resolve, reject) => {
    const child = spawn(
      'ffmpeg',
      [
        '-y',
        '-hide_banner',
        '-loglevel',
        'error',
        '-i',
        inPath,
        '-ar',
        '16000',
        '-ac',
        '1',
        '-c:a',
        'pcm_s16le',
        outPath,
      ],
      { shell: false }
    );

    let stderr = '';
    const killTimer = setTimeout(() => {
      child.kill('SIGKILL');
    }, 8000);

    child.stderr?.on('data', (chunk) => {
      stderr += String(chunk).slice(0, 300);
    });

    child.on('error', (err) => {
      clearTimeout(killTimer);
      cleanupFiles(inPath, outPath);
      reject(new Error(`ffmpeg unavailable: ${err.message}`));
    });

    child.on('close', (code) => {
      clearTimeout(killTimer);
      try {
        if (code !== 0 || !fs.existsSync(outPath)) {
          reject(new Error(`ffmpeg exited ${code}: ${stderr.trim() || 'conversion failed'}`));
          return;
        }
        const wavBuf = fs.readFileSync(outPath);
        resolve(wavBuf);
      } finally {
        cleanupFiles(inPath, outPath);
      }
    });
  });
}

function cleanupFiles(...files: string[]) {
  for (const file of files) {
    try {
      if (fs.existsSync(file)) fs.unlinkSync(file);
    } catch {
      // Ignore temp cleanup errors
    }
  }
}

/**
 * Transcribes recorded learner audio using local whisper.cpp HTTP server (CoreML/Metal on Mac mini M4).
 */
export async function transcribeWithLocalWhisper(
  audioBase64: string,
  mimeType: string,
  baseUrlOverride?: string
): Promise<string> {
  const baseUrl = (baseUrlOverride ?? getLocalWhisperBaseUrl()).replace(/\/$/, '');
  if (!baseUrl) {
    throw new Error('LOCAL_WHISPER_UNCONFIGURED');
  }

  const rawBuffer = Buffer.from(audioBase64, 'base64');
  if (rawBuffer.length < 128) {
    throw new Error('Audio payload too small');
  }

  const wavBuffer = await convertAudioBufferToWav16k(rawBuffer, mimeType);
  const form = new FormData();
  const wavBytes = Uint8Array.from(wavBuffer);
  form.append('file', new Blob([wavBytes], { type: 'audio/wav' }), 'speech.wav');
  form.append('temperature', '0.0');
  form.append('response_format', 'json');

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 12000);
  try {
    const res = await fetch(`${baseUrl}/inference`, {
      method: 'POST',
      body: form,
      signal: controller.signal,
    });
    if (!res.ok) {
      throw new Error(`Local Whisper HTTP ${res.status}`);
    }
    const json = (await res.json()) as { text?: string };
    return String(json.text || '').trim();
  } finally {
    clearTimeout(timer);
  }
}

export async function probeServiceHealth(baseUrl: string): Promise<'active' | 'offline' | 'unconfigured'> {
  if (!baseUrl) return 'unconfigured';
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 1200);
  try {
    const res = await fetch(`${baseUrl}/health`, { signal: controller.signal });
    return res.ok ? 'active' : 'offline';
  } catch {
    return 'offline';
  } finally {
    clearTimeout(timer);
  }
}
