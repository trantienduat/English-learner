export interface SpeechState {
  status: 'idle' | 'loading' | 'playing';
  activeText: string | null;
}

interface CachedAudio {
  blobUrl: string;
  arrayBuffer: ArrayBuffer;
}

const MAX_CLIENT_CACHE = 120;
const TTS_FETCH_TIMEOUT_MS = 4500;
const DEFAULT_COOLDOWN_MS = 5 * 60 * 1000;
const MAX_COOLDOWN_MS = 10 * 60 * 1000;

const audioCache = new Map<string, CachedAudio>();
const inFlightFetch = new Map<string, Promise<CachedAudio | null>>();

let sharedAudio: HTMLAudioElement | null = null;
let audioCtx: AudioContext | null = null;
let activeSourceNode: AudioBufferSourceNode | null = null;
let activeUtterance: SpeechSynthesisUtterance | null = null;
let utteranceWatchdog: ReturnType<typeof setTimeout> | null = null;
let playbackToken = 0;
let serverTtsCooldownUntil = 0;
let voicesWarmed = false;

let currentState: SpeechState = { status: 'idle', activeText: null };
const listeners = new Set<(state: SpeechState) => void>();

function emitState(next: SpeechState) {
  currentState = next;
  listeners.forEach((fn) => fn(currentState));
}

function clearWatchdog() {
  if (utteranceWatchdog !== null) {
    clearTimeout(utteranceWatchdog);
    utteranceWatchdog = null;
  }
}

function warmWebSpeechVoices() {
  if (
    voicesWarmed ||
    typeof window === 'undefined' ||
    !('speechSynthesis' in window)
  ) {
    return;
  }
  voicesWarmed = true;
  try {
    window.speechSynthesis.getVoices();
    if ('onvoiceschanged' in window.speechSynthesis) {
      window.speechSynthesis.addEventListener?.('voiceschanged', () => {
        window.speechSynthesis.getVoices();
      });
    }
  } catch {
    // Ignore voice warm-up errors
  }
}

warmWebSpeechVoices();

export function getSpeechState(): SpeechState {
  return currentState;
}

export function subscribeSpeechState(
  listener: (state: SpeechState) => void
): () => void {
  listeners.add(listener);
  listener(currentState);
  return () => {
    listeners.delete(listener);
  };
}

export function isSpeechSupported(): boolean {
  return typeof window !== 'undefined';
}

export function isServerTtsInCooldown(): boolean {
  return Date.now() < serverTtsCooldownUntil;
}

export function _resetSpeechStateForTest(): void {
  stopSpeech();
  audioCache.forEach((entry) => {
    try {
      URL.revokeObjectURL(entry.blobUrl);
    } catch {
      // Ignore revoke errors in test env
    }
  });
  audioCache.clear();
  inFlightFetch.clear();
  sharedAudio = null;
  audioCtx = null;
  serverTtsCooldownUntil = 0;
  voicesWarmed = false;
}

function getAudioContext(): AudioContext | null {
  if (typeof window === 'undefined') return null;
  if (audioCtx) return audioCtx;
  const Ctor =
    window.AudioContext ||
    (window as unknown as { webkitAudioContext?: typeof AudioContext })
      .webkitAudioContext;
  if (!Ctor) return null;
  try {
    audioCtx = new Ctor();
    return audioCtx;
  } catch {
    return null;
  }
}

function getSharedAudio(): HTMLAudioElement | null {
  if (typeof window === 'undefined' || typeof Audio === 'undefined') {
    return null;
  }
  if (!sharedAudio) {
    sharedAudio = new Audio();
    sharedAudio.preload = 'auto';
  }
  return sharedAudio;
}

function setClientCache(key: string, entry: CachedAudio) {
  if (audioCache.has(key)) {
    audioCache.delete(key);
  }
  audioCache.set(key, entry);
  if (audioCache.size > MAX_CLIENT_CACHE) {
    const oldestKey = audioCache.keys().next().value;
    if (oldestKey !== undefined) {
      const oldest = audioCache.get(oldestKey);
      if (oldest) {
        try {
          URL.revokeObjectURL(oldest.blobUrl);
        } catch {
          // Ignore revoke errors
        }
      }
      audioCache.delete(oldestKey);
    }
  }
}

function normalizeText(text: string): string {
  return text.replace(/\s+/g, ' ').trim().slice(0, 320);
}

function enterServerTtsCooldown(retryAfterHeader: string | null) {
  let ms = DEFAULT_COOLDOWN_MS;
  if (retryAfterHeader) {
    const sec = Number.parseInt(retryAfterHeader, 10);
    if (Number.isFinite(sec) && sec > 0) {
      ms = Math.max(60_000, Math.min(MAX_COOLDOWN_MS, sec * 1000));
    }
  }
  serverTtsCooldownUntil = Date.now() + ms;
}

function fetchTtsAudio(
  cleanText: string,
  cacheOnly = false
): Promise<CachedAudio | null> {
  const cached = audioCache.get(cleanText);
  if (cached) return Promise.resolve(cached);

  const flightKey = `${cacheOnly ? 'c:' : 'f:'}${cleanText}`;
  const pending = inFlightFetch.get(flightKey);
  if (pending) return pending;

  const work = (async (): Promise<CachedAudio | null> => {
    const controller =
      typeof AbortController !== 'undefined' ? new AbortController() : null;
    const timeoutId = controller
      ? setTimeout(() => controller.abort(), TTS_FETCH_TIMEOUT_MS)
      : null;

    try {
      const response = await fetch('/api/tts', {
        method: 'POST',
        credentials: 'include',
        headers: {
          'Content-Type': 'application/json',
        },
        body: JSON.stringify(
          cacheOnly ? { text: cleanText, cacheOnly: true } : { text: cleanText }
        ),
        signal: controller?.signal,
      });

      if (response.status === 204) {
        // Cache-only prefetch miss (expected; zero server API cost)
        return null;
      }

      if (response.status === 429 || response.status === 503) {
        enterServerTtsCooldown(response.headers?.get?.('retry-after') ?? null);
        throw new Error(`TTS HTTP ${response.status}`);
      }

      if (!response.ok) {
        throw new Error(`TTS HTTP ${response.status}`);
      }

      const arrayBuffer = await response.arrayBuffer();
      if (arrayBuffer.byteLength < 64) {
        throw new Error('TTS returned empty audio');
      }

      const contentType =
        response.headers?.get?.('content-type')?.split(';')[0]?.trim() ||
        'audio/wav';
      const blob = new Blob([arrayBuffer], { type: contentType });
      const blobUrl = URL.createObjectURL(blob);
      const entry: CachedAudio = { blobUrl, arrayBuffer };
      setClientCache(cleanText, entry);
      return entry;
    } finally {
      if (timeoutId !== null) {
        clearTimeout(timeoutId);
      }
      inFlightFetch.delete(flightKey);
    }
  })();

  inFlightFetch.set(flightKey, work);
  return work;
}

/**
 * Warms client audio cache ONLY from phrases already cached on the server
 * (never triggers paid/rate-limited Gemini TTS API calls for unclicked phrases).
 */
export function prefetchEnglish(text: string): void {
  if (typeof window === 'undefined') return;
  const cleanText = normalizeText(text);
  if (!cleanText || audioCache.has(cleanText)) {
    return;
  }
  fetchTtsAudio(cleanText, true).catch(() => {
    // Silent best-effort cache-only prefetch
  });
}

export function stopSpeech(): void {
  playbackToken += 1;
  clearWatchdog();

  if (sharedAudio) {
    sharedAudio.onended = null;
    sharedAudio.onerror = null;
    try {
      sharedAudio.pause();
      sharedAudio.currentTime = 0;
    } catch {
      // Ignore pause errors
    }
  }

  if (activeSourceNode) {
    try {
      activeSourceNode.onended = null;
      activeSourceNode.stop();
      activeSourceNode.disconnect();
    } catch {
      // Ignore already stopped source
    }
    activeSourceNode = null;
  }

  if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
    try {
      if (window.speechSynthesis.speaking || window.speechSynthesis.pending) {
        window.speechSynthesis.cancel();
      }
    } catch {
      // Ignore synthesis cancel errors
    }
  }

  activeUtterance = null;
  emitState({ status: 'idle', activeText: null });
}

function pickLocalEnglishVoice(): SpeechSynthesisVoice | null {
  if (typeof window === 'undefined' || !('speechSynthesis' in window)) {
    return null;
  }
  const voices = window.speechSynthesis.getVoices();
  if (!voices.length) return null;

  // Prefer reliable local OS voices first; Chrome remote voices occasionally drop inside iframes
  return (
    voices.find((v) => v.localService && v.lang === 'en-US') ||
    voices.find((v) => v.localService && v.lang.startsWith('en-')) ||
    voices.find((v) => v.lang === 'en-US') ||
    voices.find((v) => v.lang.startsWith('en-')) ||
    null
  );
}

function speakWithWebSpeechFallback(
  cleanText: string,
  rate: number,
  token: number,
  onEnd?: () => void
): void {
  if (
    typeof window === 'undefined' ||
    !('speechSynthesis' in window) ||
    typeof SpeechSynthesisUtterance === 'undefined'
  ) {
    if (token === playbackToken) {
      emitState({ status: 'idle', activeText: null });
    }
    onEnd?.();
    return;
  }

  warmWebSpeechVoices();
  const synth = window.speechSynthesis;

  const runSpeak = () => {
    if (token !== playbackToken) return;
    try {
      if (synth.paused) {
        synth.resume();
      }
      const utterance = new SpeechSynthesisUtterance(cleanText);
      utterance.lang = 'en-US';
      utterance.rate = rate;
      utterance.pitch = 1;

      const voice = pickLocalEnglishVoice();
      if (voice) {
        utterance.voice = voice;
      }

      let finished = false;
      const finish = () => {
        if (finished) return;
        finished = true;
        clearWatchdog();
        if (activeUtterance === utterance) {
          activeUtterance = null;
        }
        if (token === playbackToken) {
          emitState({ status: 'idle', activeText: null });
        }
        onEnd?.();
      };

      activeUtterance = utterance;
      emitState({ status: 'playing', activeText: cleanText });

      utterance.onend = finish;
      utterance.onerror = finish;

      // Safety watchdog in case a browser swallows onend
      clearWatchdog();
      const maxWaitMs = Math.max(
        4500,
        Math.min(20000, Math.round((cleanText.length * 140) / Math.max(0.5, rate)))
      );
      utteranceWatchdog = setTimeout(finish, maxWaitMs);

      synth.speak(utterance);
    } catch {
      clearWatchdog();
      if (token === playbackToken) {
        emitState({ status: 'idle', activeText: null });
      }
      onEnd?.();
    }
  };

  if (synth.speaking || synth.pending) {
    synth.cancel();
    setTimeout(runSpeak, 40);
  } else {
    // Run synchronously inside the user's click gesture for guaranteed audio playback
    runSpeak();
  }
}

async function playViaAudioContext(
  arrayBuffer: ArrayBuffer,
  rate: number,
  token: number,
  cleanText: string,
  onEnd?: () => void
): Promise<boolean> {
  const ctx = getAudioContext();
  if (!ctx) return false;
  try {
    if (ctx.state === 'suspended') {
      await ctx.resume();
    }
    if (token !== playbackToken) return true;

    const decoded = await ctx.decodeAudioData(arrayBuffer.slice(0));
    if (token !== playbackToken) return true;

    const source = ctx.createBufferSource();
    source.buffer = decoded;
    source.playbackRate.value = rate;
    source.connect(ctx.destination);

    activeSourceNode = source;
    emitState({ status: 'playing', activeText: cleanText });

    source.onended = () => {
      if (activeSourceNode === source) {
        activeSourceNode = null;
      }
      if (token === playbackToken) {
        emitState({ status: 'idle', activeText: null });
      }
      onEnd?.();
    };

    source.start(0);
    return true;
  } catch {
    return false;
  }
}

async function playCachedEntry(
  entry: CachedAudio,
  rate: number,
  token: number,
  cleanText: string,
  onEnd?: () => void
): Promise<void> {
  if (token !== playbackToken) return;

  const audio = getSharedAudio();
  if (audio) {
    try {
      audio.onended = null;
      audio.onerror = null;
      audio.pause();
      audio.src = entry.blobUrl;
      audio.currentTime = 0;
      audio.playbackRate = rate;

      const pitchAudio = audio as HTMLAudioElement & {
        preservesPitch?: boolean;
        webkitPreservesPitch?: boolean;
      };
      if ('preservesPitch' in pitchAudio) {
        pitchAudio.preservesPitch = true;
      }
      if ('webkitPreservesPitch' in pitchAudio) {
        pitchAudio.webkitPreservesPitch = true;
      }

      const finish = () => {
        if (token === playbackToken) {
          emitState({ status: 'idle', activeText: null });
        }
        onEnd?.();
      };

      audio.onended = finish;
      audio.onerror = async () => {
        const ok = await playViaAudioContext(
          entry.arrayBuffer,
          rate,
          token,
          cleanText,
          onEnd
        );
        if (!ok) {
          speakWithWebSpeechFallback(cleanText, rate, token, onEnd);
        }
      };

      emitState({ status: 'playing', activeText: cleanText });
      await audio.play();
      return;
    } catch {
      const ok = await playViaAudioContext(
        entry.arrayBuffer,
        rate,
        token,
        cleanText,
        onEnd
      );
      if (ok) return;
    }
  }

  speakWithWebSpeechFallback(cleanText, rate, token, onEnd);
}

export function speakEnglish(
  text: string,
  rate = 0.9,
  onEnd?: () => void
): void {
  const cleanText = normalizeText(text);
  if (!cleanText || typeof window === 'undefined') {
    onEnd?.();
    return;
  }

  stopSpeech();
  const token = playbackToken;
  const clampedRate = Math.min(1.5, Math.max(0.5, rate));

  // Synchronously resume AudioContext inside user gesture to prevent iframe/Safari autoplay blocks
  const ctx = getAudioContext();
  if (ctx && ctx.state === 'suspended') {
    ctx.resume().catch(() => {
      // May still require direct click if triggered from auto-play effect
    });
  }

  // 1. Instant client memory cache hit (Gemini WAV already loaded)
  const cached = audioCache.get(cleanText);
  if (cached) {
    playCachedEntry(cached, clampedRate, token, cleanText, onEnd).catch(() => {
      speakWithWebSpeechFallback(cleanText, clampedRate, token, onEnd);
    });
    return;
  }

  // 2. If server TTS is in rate-limit cooldown, speak synchronously via browser voice (0ms lag, stays in click gesture!)
  if (Date.now() < serverTtsCooldownUntil) {
    speakWithWebSpeechFallback(cleanText, clampedRate, token, onEnd);
    return;
  }

  // 3. Request server TTS (cached RAM/disk or Gemini AI) with fast 4.5s timeout + immediate fallback
  emitState({ status: 'loading', activeText: cleanText });
  fetchTtsAudio(cleanText, false)
    .then((entry) => {
      if (token !== playbackToken) return;
      if (!entry) {
        speakWithWebSpeechFallback(cleanText, clampedRate, token, onEnd);
        return;
      }
      return playCachedEntry(entry, clampedRate, token, cleanText, onEnd);
    })
    .catch(() => {
      if (token !== playbackToken) return;
      speakWithWebSpeechFallback(cleanText, clampedRate, token, onEnd);
    });
}
