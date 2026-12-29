import { spawn } from 'child_process';
import crypto from 'crypto';
import fs from 'fs';
import os from 'os';
import path from 'path';
import {
  evaluatePronunciationStrict,
  type EvaluationOptions,
  type SpokenTokenWithConfidence,
  type WordPronunciationFeedback,
} from '../src/lib/pronunciationMatcher.ts';

export type { SpokenTokenWithConfidence, WordPronunciationFeedback };

export interface PronunciationEvaluation {
  score: number;
  transcript: string;
  feedbackVi: string;
  words: WordPronunciationFeedback[];
}

export interface WhisperTranscriptionResult {
  text: string;
  words?: SpokenTokenWithConfidence[];
  noSpeechProb?: number;
  avgLogprob?: number;
}

export function getLocalTtsBaseUrl(): string {
  return (process.env.LOCAL_TTS_URL || '').trim().replace(/\/$/, '');
}

export function getLocalWhisperBaseUrl(): string {
  return (process.env.LOCAL_WHISPER_URL || '').trim().replace(/\/$/, '');
}

/**
 * Deterministic sequence-aligned & acoustically weighted pronunciation evaluator
 * pairing local Whisper transcript/probabilities with Vietnamese coaching feedback.
 */
export function evaluateTranscriptAgainstTarget(
  targetText: string,
  spokenTranscript: string,
  options?: EvaluationOptions
): PronunciationEvaluation {
  return evaluatePronunciationStrict(targetText, spokenTranscript, options);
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

interface WhisperVerboseWord {
  word?: string;
  probability?: number;
}

interface WhisperVerboseSegment {
  text?: string;
  no_speech_prob?: number;
  avg_logprob?: number;
  words?: WhisperVerboseWord[];
}

interface WhisperVerboseResponse {
  text?: string;
  segments?: WhisperVerboseSegment[];
}

function mergeSegmentWords(rawWords: WhisperVerboseWord[]): SpokenTokenWithConfidence[] {
  const merged: Array<{ text: string; probs: number[] }> = [];
  for (const entry of rawWords) {
    const raw = typeof entry.word === 'string' ? entry.word : '';
    if (!raw) continue;
    const trimmed = raw.trim();
    if (!trimmed) continue;
    const prob =
      typeof entry.probability === 'number' && Number.isFinite(entry.probability)
        ? entry.probability
        : undefined;
    // Pure punctuation tokens attach nothing to spoken word list
    if (/^[.,!?;:"“”‘’()[\]{}-]+$/.test(trimmed)) {
      if (merged.length > 0 && (trimmed === '.' || trimmed === ':' || trimmed === '-')) {
        merged[merged.length - 1].text += trimmed;
      }
      continue;
    }
    const startsNewWord = /^\s/.test(raw) || merged.length === 0;
    if (startsNewWord) {
      merged.push({ text: trimmed, probs: prob !== undefined ? [prob] : [] });
    } else {
      const prev = merged[merged.length - 1];
      prev.text += trimmed;
      if (prob !== undefined) prev.probs.push(prob);
    }
  }
  return merged.map((m) => ({
    token: m.text,
    probability:
      m.probs.length > 0
        ? m.probs.reduce((a, b) => a + b, 0) / m.probs.length
        : undefined,
  }));
}

/**
 * Transcribes recorded learner audio using local whisper.cpp HTTP server (CoreML/Metal on Mac mini M4).
 * Requests verbose_json to preserve word-level acoustic probabilities and silence indicators.
 */
export async function transcribeWithLocalWhisperDetailed(
  audioBase64: string,
  mimeType: string,
  baseUrlOverride?: string
): Promise<WhisperTranscriptionResult> {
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
  form.append('response_format', 'verbose_json');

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
    const json = (await res.json()) as WhisperVerboseResponse;
    if (!Array.isArray(json.segments) || json.segments.length === 0) {
      return { text: String(json.text || '').trim() };
    }

    const validSegments = json.segments.filter((seg) => {
      const nsp = typeof seg.no_speech_prob === 'number' ? seg.no_speech_prob : 0;
      const alp = typeof seg.avg_logprob === 'number' ? seg.avg_logprob : 0;
      if (nsp > 0.80) return false;
      if (nsp > 0.65 && alp < -0.80) return false;
      return true;
    });

    if (validSegments.length === 0) {
      const worstNsp = Math.max(
        ...json.segments.map((s) =>
          typeof s.no_speech_prob === 'number' ? s.no_speech_prob : 0
        )
      );
      const worstAlp = Math.min(
        ...json.segments.map((s) =>
          typeof s.avg_logprob === 'number' ? s.avg_logprob : 0
        )
      );
      return {
        text: '',
        words: [],
        noSpeechProb: worstNsp,
        avgLogprob: worstAlp,
      };
    }

    const text = validSegments
      .map((s) => String(s.text || '').trim())
      .filter(Boolean)
      .join(' ')
      .trim();

    const collectedWords: WhisperVerboseWord[] = [];
    for (const seg of validSegments) {
      if (Array.isArray(seg.words)) {
        collectedWords.push(...seg.words);
      }
    }

    const mergedWords =
      collectedWords.length > 0 ? mergeSegmentWords(collectedWords) : undefined;
    const avgNoSpeech =
      validSegments.reduce(
        (acc, s) => acc + (typeof s.no_speech_prob === 'number' ? s.no_speech_prob : 0),
        0
      ) / validSegments.length;
    const avgLogprob =
      validSegments.reduce(
        (acc, s) => acc + (typeof s.avg_logprob === 'number' ? s.avg_logprob : 0),
        0
      ) / validSegments.length;

    return {
      text: text || String(json.text || '').trim(),
      words: mergedWords,
      noSpeechProb: avgNoSpeech,
      avgLogprob,
    };
  } finally {
    clearTimeout(timer);
  }
}

export async function transcribeWithLocalWhisper(
  audioBase64: string,
  mimeType: string,
  baseUrlOverride?: string
): Promise<string> {
  const result = await transcribeWithLocalWhisperDetailed(
    audioBase64,
    mimeType,
    baseUrlOverride
  );
  return result.text;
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
