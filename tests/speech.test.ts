import test from 'node:test';
import assert from 'node:assert/strict';
import {
  _resetSpeechStateForTest,
  getSpeechState,
  isServerTtsInCooldown,
  prefetchEnglish,
  speakEnglish,
  stopSpeech,
} from '../src/lib/speech.ts';

class MockUtterance {
  text: string;
  lang = '';
  rate = 1;
  pitch = 1;
  voice: unknown = null;
  onend: (() => void) | null = null;
  onerror: (() => void) | null = null;
  constructor(text: string) {
    this.text = text;
  }
}

interface MockEnv {
  spoken: MockUtterance[];
  audioPlays: string[];
  fetchCalls: Array<{ url: string; body: Record<string, unknown> }>;
  restore: () => void;
}

function setupBrowserAudioMocks(
  fetchImpl: (url: string, body: Record<string, unknown>) => Promise<Response>
): MockEnv {
  const spoken: MockUtterance[] = [];
  const audioPlays: string[] = [];
  const fetchCalls: Array<{ url: string; body: Record<string, unknown> }> = [];

  const prevWindow = (globalThis as Record<string, unknown>).window;
  const prevAudio = (globalThis as Record<string, unknown>).Audio;
  const prevUtterance = (globalThis as Record<string, unknown>)
    .SpeechSynthesisUtterance;
  const prevFetch = globalThis.fetch;
  const prevCreateObjectURL = URL.createObjectURL;
  const prevRevokeObjectURL = URL.revokeObjectURL;

  const mockSynth = {
    speaking: false,
    pending: false,
    paused: false,
    getVoices: () => [{ lang: 'en-US', localService: true, name: 'Mock US' }],
    cancel: () => {
      mockSynth.speaking = false;
      mockSynth.pending = false;
    },
    resume: () => {
      mockSynth.paused = false;
    },
    speak: (u: MockUtterance) => {
      spoken.push(u);
      mockSynth.speaking = true;
      queueMicrotask(() => {
        mockSynth.speaking = false;
        u.onend?.();
      });
    },
  };

  class MockAudio {
    preload = '';
    src = '';
    currentTime = 0;
    playbackRate = 1;
    preservesPitch = true;
    onended: (() => void) | null = null;
    onerror: (() => void) | null = null;
    pause() {}
    async play() {
      audioPlays.push(this.src);
      queueMicrotask(() => {
        this.onended?.();
      });
    }
  }

  (globalThis as Record<string, unknown>).window = {
    speechSynthesis: mockSynth,
    setTimeout,
    clearTimeout,
  };
  (globalThis as Record<string, unknown>).Audio = MockAudio;
  (globalThis as Record<string, unknown>).SpeechSynthesisUtterance =
    MockUtterance;
  URL.createObjectURL = () => `blob:mock-${audioPlays.length + 1}`;
  URL.revokeObjectURL = () => {};
  globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = String(input);
    const body = init?.body ? JSON.parse(String(init.body)) : {};
    fetchCalls.push({ url, body });
    return fetchImpl(url, body);
  }) as typeof fetch;

  _resetSpeechStateForTest();

  return {
    spoken,
    audioPlays,
    fetchCalls,
    restore: () => {
      _resetSpeechStateForTest();
      (globalThis as Record<string, unknown>).window = prevWindow;
      (globalThis as Record<string, unknown>).Audio = prevAudio;
      (globalThis as Record<string, unknown>).SpeechSynthesisUtterance =
        prevUtterance;
      globalThis.fetch = prevFetch;
      URL.createObjectURL = prevCreateObjectURL;
      URL.revokeObjectURL = prevRevokeObjectURL;
    },
  };
}

function makeFakeWavBuffer(): ArrayBuffer {
  const bytes = new Uint8Array(128);
  bytes.set([0x52, 0x49, 0x46, 0x46], 0); // RIFF
  return bytes.buffer;
}

test('speakEnglish plays Gemini WAV and caches it so second click makes zero network calls', async () => {
  const env = setupBrowserAudioMocks(async () => {
    return new Response(makeFakeWavBuffer(), {
      status: 200,
      headers: { 'Content-Type': 'audio/wav' },
    });
  });

  try {
    await new Promise<void>((resolve) => speakEnglish('Good morning', 0.9, resolve));
    assert.equal(env.fetchCalls.length, 1);
    assert.equal(env.audioPlays.length, 1);
    assert.equal(env.spoken.length, 0);

    // Second click must play directly from client cache
    await new Promise<void>((resolve) => speakEnglish('Good morning', 0.9, resolve));
    assert.equal(env.fetchCalls.length, 1);
    assert.equal(env.audioPlays.length, 2);
    assert.equal(getSpeechState().status, 'idle');
  } finally {
    env.restore();
  }
});

test('speakEnglish falls back immediately on HTTP 429 and enters cooldown for instant synchronous playback', async () => {
  const env = setupBrowserAudioMocks(async () => {
    return new Response(JSON.stringify({ error: 'tts_rate_limited' }), {
      status: 429,
      headers: {
        'Content-Type': 'application/json',
        'Retry-After': '300',
      },
    });
  });

  try {
    await new Promise<void>((resolve) => speakEnglish('Hello world', 0.9, resolve));
    assert.equal(env.fetchCalls.length, 1);
    assert.equal(env.spoken.length, 1);
    assert.equal(env.spoken[0].text, 'Hello world');
    assert.equal(isServerTtsInCooldown(), true);

    // Next click during cooldown MUST speak synchronously via Web Speech with 0 fetch calls
    await new Promise<void>((resolve) => speakEnglish('Nice to meet you', 0.85, resolve));
    assert.equal(env.fetchCalls.length, 1, 'Should not hit /api/tts during cooldown');
    assert.equal(env.spoken.length, 2);
    assert.equal(env.spoken[1].text, 'Nice to meet you');
    assert.equal(getSpeechState().status, 'idle');
  } finally {
    env.restore();
  }
});

test('speakEnglish falls back cleanly on network/502 error and never stays stuck in loading', async () => {
  const env = setupBrowserAudioMocks(async () => {
    return new Response(JSON.stringify({ error: 'upstream fail' }), {
      status: 502,
      headers: { 'Content-Type': 'application/json' },
    });
  });

  try {
    await new Promise<void>((resolve) => speakEnglish('Thank you', 0.9, resolve));
    assert.equal(env.spoken.length, 1);
    assert.equal(env.spoken[0].text, 'Thank you');
    assert.equal(getSpeechState().status, 'idle');
  } finally {
    stopSpeech();
    env.restore();
  }
});

test('prefetchEnglish sends cacheOnly: true so it never burns server TTS quota', async () => {
  const env = setupBrowserAudioMocks(async () => {
    return new Response(null, { status: 204 });
  });

  try {
    prefetchEnglish('Where is the station?');
    await new Promise((r) => setTimeout(r, 20));
    assert.equal(env.fetchCalls.length, 1);
    assert.equal(env.fetchCalls[0].body.cacheOnly, true);
    assert.equal(env.fetchCalls[0].body.text, 'Where is the station?');
  } finally {
    env.restore();
  }
});
