import test from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import type { AddressInfo } from 'node:net';
import { createApp, TtsRateLimitError } from '../server/app.ts';
import {
  buildAdminTelemetrySnapshot,
  verifyFirebaseAdminBearer,
} from '../server/telemetry.ts';

async function startTestServer(
  options: Parameters<typeof createApp>[0]
): Promise<{ baseUrl: string; close: () => Promise<void> }> {
  const app = await createApp({
    enableVite: false,
    isolatedForTest: true,
    hasGeminiApiKey: () => true,
    ...options,
  });
  const server = http.createServer(app);
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  const addr = server.address() as AddressInfo;
  return {
    baseUrl: `http://127.0.0.1:${addr.port}`,
    close: () =>
      new Promise<void>((resolve, reject) =>
        server.close((err) => (err ? reject(err) : resolve()))
      ),
  };
}

function makeFakeWav(tag: string): Buffer {
  const header = Buffer.from(`RIFF....WAVE${tag}`);
  return Buffer.concat([header, Buffer.alloc(128, 1)]);
}

test('POST /api/tts validates input, serves WAV, caches in RAM, and honors cacheOnly prefetch', async () => {
  let synthCalls = 0;
  const srv = await startTestServer({
    ttsSynthesizer: async (text) => {
      synthCalls += 1;
      return makeFakeWav(text);
    },
  });

  try {
    // 1. Empty text -> 400
    const badRes = await fetch(`${srv.baseUrl}/api/tts`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ text: '   ' }),
    });
    assert.equal(badRes.status, 400);

    // 2. cacheOnly on cold text -> 204 (0 API calls!)
    const coldPrefetch = await fetch(`${srv.baseUrl}/api/tts`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ text: 'Hello teacher', cacheOnly: true }),
    });
    assert.equal(coldPrefetch.status, 204);
    assert.equal(synthCalls, 0);

    // 3. Normal request -> 200 audio/wav (1 API call)
    const first = await fetch(`${srv.baseUrl}/api/tts`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ text: 'Hello teacher' }),
    });
    assert.equal(first.status, 200);
    assert.equal(first.headers.get('content-type'), 'audio/wav');
    assert.equal(first.headers.get('x-tts-source'), 'api');
    assert.ok((await first.arrayBuffer()).byteLength > 64);
    assert.equal(synthCalls, 1);

    // 4. Repeat request -> 200 from mem_cache (still 1 API call)
    const second = await fetch(`${srv.baseUrl}/api/tts`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ text: 'Hello teacher' }),
    });
    assert.equal(second.status, 200);
    assert.equal(second.headers.get('x-tts-source'), 'mem_cache');
    assert.equal(synthCalls, 1);

    // 5. cacheOnly on warm text -> 200 from mem_cache!
    const warmPrefetch = await fetch(`${srv.baseUrl}/api/tts`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ text: 'Hello teacher', cacheOnly: true }),
    });
    assert.equal(warmPrefetch.status, 200);
    assert.equal(warmPrefetch.headers.get('x-tts-source'), 'mem_cache');
  } finally {
    await srv.close();
  }
});

test('POST /api/tts seamlessly serves real fallback MP3 when Gemini hits 429 and caches it', async () => {
  let geminiCalls = 0;
  let fallbackCalls = 0;
  const srv = await startTestServer({
    ttsSynthesizer: async () => {
      geminiCalls += 1;
      throw new TtsRateLimitError(300, '429 Rate limit exceeded');
    },
    fallbackTtsSynthesizer: async (text) => {
      fallbackCalls += 1;
      return Buffer.concat([Buffer.from(`ID3-MP3-${text}`), Buffer.alloc(128, 2)]);
    },
  });

  try {
    // 1. Gemini 429 -> seamlessly falls back to MP3 (200 audio/mpeg!)
    const r1 = await fetch(`${srv.baseUrl}/api/tts`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ text: 'Good morning' }),
    });
    assert.equal(r1.status, 200);
    assert.equal(r1.headers.get('content-type'), 'audio/mpeg');
    assert.equal(r1.headers.get('x-tts-source'), 'fallback_mp3');
    assert.equal(geminiCalls, 1);
    assert.equal(fallbackCalls, 1);

    // 2. Second uncached phrase skips Gemini during cooldown -> straight to fallback MP3!
    const r2 = await fetch(`${srv.baseUrl}/api/tts`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ text: 'How are you' }),
    });
    assert.equal(r2.status, 200);
    assert.equal(r2.headers.get('content-type'), 'audio/mpeg');
    assert.equal(geminiCalls, 1, 'Circuit breaker should skip Gemini during cooldown');
    assert.equal(fallbackCalls, 2);

    // 3. Repeat phrase served from RAM cache with 0 upstream calls!
    const r3 = await fetch(`${srv.baseUrl}/api/tts`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ text: 'Good morning' }),
    });
    assert.equal(r3.status, 200);
    assert.equal(r3.headers.get('x-tts-source'), 'mem_cache');
    assert.equal(fallbackCalls, 2);
  } finally {
    await srv.close();
  }
});

test('POST /api/tts opens fast 429 circuit breaker when fallback is unavailable while still serving cached audio', async () => {
  let synthCalls = 0;
  let shouldRateLimit = false;
  const srv = await startTestServer({
    ttsSynthesizer: async (text) => {
      synthCalls += 1;
      if (shouldRateLimit) {
        throw new TtsRateLimitError(300, '429 Rate limit exceeded');
      }
      return makeFakeWav(text);
    },
    fallbackTtsSynthesizer: null,
  });

  try {
    // Prime one cached phrase before rate limit
    const okRes = await fetch(`${srv.baseUrl}/api/tts`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ text: 'Cached phrase' }),
    });
    assert.equal(okRes.status, 200);
    assert.equal(synthCalls, 1);

    // Trigger upstream 429
    shouldRateLimit = true;
    const rl1 = await fetch(`${srv.baseUrl}/api/tts`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ text: 'Uncached phrase one' }),
    });
    assert.equal(rl1.status, 429);
    assert.ok(Number(rl1.headers.get('retry-after')) >= 60);
    assert.equal(synthCalls, 2);

    // Second uncached phrase MUST fail fast from circuit breaker WITHOUT calling upstream again
    const t0 = Date.now();
    const rl2 = await fetch(`${srv.baseUrl}/api/tts`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ text: 'Uncached phrase two' }),
    });
    const elapsed = Date.now() - t0;
    assert.equal(rl2.status, 429);
    assert.equal(synthCalls, 2, 'Circuit breaker should skip upstream call');
    assert.ok(elapsed < 200, `Expected fast fail <200ms, got ${elapsed}ms`);

    // Previously cached phrase MUST STILL return 200 audio/wav during cooldown!
    const stillCached = await fetch(`${srv.baseUrl}/api/tts`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ text: 'Cached phrase' }),
    });
    assert.equal(stillCached.status, 200);
    assert.equal(stillCached.headers.get('x-tts-source'), 'mem_cache');
  } finally {
    await srv.close();
  }
});

test('POST /api/pronunciation-score enforces input validation before calling Gemini', async () => {
  const srv = await startTestServer({});
  try {
    const missingText = await fetch(`${srv.baseUrl}/api/pronunciation-score`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ targetText: '', mimeType: 'audio/webm', audioBase64: 'a'.repeat(200) }),
    });
    assert.equal(missingText.status, 400);

    const badMime = await fetch(`${srv.baseUrl}/api/pronunciation-score`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        targetText: 'Hello',
        mimeType: 'application/x-executable',
        audioBase64: 'a'.repeat(200),
      }),
    });
    assert.equal(badMime.status, 400);

    const tooShort = await fetch(`${srv.baseUrl}/api/pronunciation-score`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        targetText: 'Hello',
        mimeType: 'audio/webm',
        audioBase64: 'tiny',
      }),
    });
    assert.equal(tooShort.status, 400);
  } finally {
    await srv.close();
  }
});

test('Telemetry ingestion validates event allowlist and admin endpoints reject unauthenticated/forged tokens', async () => {
  const srv = await startTestServer({});
  try {
    // Valid anonymous telemetry event -> 202
    const goodEv = await fetch(`${srv.baseUrl}/api/telemetry/event`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        eventType: 'session_ping',
        sessionId: 'test_session_1234',
        level: 'A0',
      }),
    });
    assert.equal(goodEv.status, 202);

    // Invalid telemetry eventType -> 400
    const badEv = await fetch(`${srv.baseUrl}/api/telemetry/event`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ eventType: 'malicious_event' }),
    });
    assert.equal(badEv.status, 400);

    // Admin telemetry without auth -> 401
    const noAuth = await fetch(`${srv.baseUrl}/api/admin/telemetry`);
    assert.equal(noAuth.status, 401);

    // Admin clear-errors without auth -> 401
    const noAuthClear = await fetch(
      `${srv.baseUrl}/api/admin/telemetry/clear-errors`,
      { method: 'POST' }
    );
    assert.equal(noAuthClear.status, 401);

    // Forged JWT (unsigned/fake signature) -> 401
    const fakeHeader = Buffer.from(
      JSON.stringify({ alg: 'RS256', kid: 'nonexistent-kid' })
    ).toString('base64url');
    const fakePayload = Buffer.from(
      JSON.stringify({
        aud: 'secret-zucchini-b3x0l',
        iss: 'https://securetoken.google.com/secret-zucchini-b3x0l',
        sub: 'fake-uid',
        exp: Math.floor(Date.now() / 1000) + 3600,
        iat: Math.floor(Date.now() / 1000) - 10,
        email: 'trantienduat98@gmail.com',
        email_verified: true,
      })
    ).toString('base64url');
    const forgedToken = `${fakeHeader}.${fakePayload}.ZmFrZXNpZ25hdHVyZQ`;

    const forgedRes = await fetch(`${srv.baseUrl}/api/admin/telemetry`, {
      headers: { Authorization: `Bearer ${forgedToken}` },
    });
    assert.equal(forgedRes.status, 401);

    const directVerify = await verifyFirebaseAdminBearer(`Bearer ${forgedToken}`);
    assert.equal(directVerify.ok, false);
    assert.equal(directVerify.status, 401);

    // Snapshot structure, API usage breakdown & cooldown alerts check
    const snap = buildAdminTelemetrySnapshot({
      ttsDiskFileCount: 5,
      patternCacheSize: 2,
      ttsCooldownUntilMs: Date.now() + 60_000,
      pronCooldownUntilMs: Date.now() + 120_000,
      hasGeminiApiKey: true,
    });
    assert.equal(snap.tts.diskFileCount, 5);
    assert.equal(snap.pronunciation.patternCacheSize, 2);
    assert.equal(snap.apiUsage.hasGeminiApiKey, true);
    assert.equal(snap.apiUsage.services.length, 3);
    assert.deepEqual(
      snap.apiUsage.services.map((s) => s.id),
      ['gemini-tts', 'gemini-pronunciation', 'fallback-mp3']
    );
    assert.equal(snap.apiUsage.services[0].status, 'cooldown');
    assert.equal(snap.apiUsage.services[1].status, 'cooldown');
    assert.equal(snap.apiUsage.services[2].status, 'active');
    assert.ok(
      typeof snap.apiUsage.today.totalGeminiCalls === 'number' &&
        typeof snap.apiUsage.totals.totalServerRequests === 'number',
      'Expected numeric today & total API usage counters'
    );
    assert.ok(
      snap.alerts.some((a) => a.message.includes('Gemini TTS')),
      'Expected TTS cooldown info alert in admin snapshot'
    );
    assert.ok(
      snap.alerts.some((a) => a.message.includes('chấm phát âm')),
      'Expected pronunciation cooldown info alert in admin snapshot'
    );

    const noKeySnap = buildAdminTelemetrySnapshot({
      ttsDiskFileCount: 0,
      patternCacheSize: 0,
      hasGeminiApiKey: false,
    });
    assert.equal(noKeySnap.apiUsage.hasGeminiApiKey, false);
    assert.equal(noKeySnap.apiUsage.services[0].status, 'unconfigured');
    assert.equal(noKeySnap.apiUsage.services[1].status, 'unconfigured');
    assert.equal(noKeySnap.apiUsage.services[2].status, 'active');
    assert.ok(
      noKeySnap.alerts.some((a) => a.message.includes('GEMINI_API_KEY')),
      'Expected missing GEMINI_API_KEY info alert'
    );
  } finally {
    await srv.close();
  }
});

test('POST /api/pronunciation-score opens fast 429 circuit breaker on upstream quota exhaustion', async () => {
  let scorerCalls = 0;
  const srv = await startTestServer({
    pronunciationScorer: async () => {
      scorerCalls += 1;
      throw new TtsRateLimitError(300, '429 Resource exhausted');
    },
  });

  try {
    const payload = JSON.stringify({
      targetText: 'Good morning teacher',
      mimeType: 'audio/webm',
      audioBase64: 'A'.repeat(240),
    });

    const r1 = await fetch(`${srv.baseUrl}/api/pronunciation-score`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: payload,
    });
    assert.equal(r1.status, 429);
    assert.ok(Number(r1.headers.get('retry-after')) >= 60);
    const body1 = (await r1.json()) as {
      error?: string;
      upstreamRateLimited?: boolean;
    };
    assert.equal(body1.error, 'quota_exceeded');
    assert.equal(body1.upstreamRateLimited, true);
    assert.equal(scorerCalls, 1);

    // Second request must fail fast via cooldown circuit breaker without invoking Gemini again
    const t0 = Date.now();
    const r2 = await fetch(`${srv.baseUrl}/api/pronunciation-score`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: payload,
    });
    const elapsed = Date.now() - t0;
    assert.equal(r2.status, 429);
    const body2 = (await r2.json()) as { upstreamRateLimited?: boolean };
    assert.equal(body2.upstreamRateLimited, true);
    assert.equal(scorerCalls, 1, 'Circuit breaker should skip upstream Gemini call');
    assert.ok(elapsed < 200, `Expected fast fail <200ms, got ${elapsed}ms`);
  } finally {
    await srv.close();
  }
});

test('App stays fully functional without GEMINI_API_KEY (health OK, TTS uses MP3 fallback, pronunciation returns clean 503)', async () => {
  let geminiCalls = 0;
  let fallbackCalls = 0;
  const srv = await startTestServer({
    hasGeminiApiKey: () => false,
    ttsSynthesizer: async () => {
      geminiCalls += 1;
      return makeFakeWav('should-not-run');
    },
    fallbackTtsSynthesizer: async (text) => {
      fallbackCalls += 1;
      return Buffer.concat([Buffer.from(`ID3-NOKEY-${text}`), Buffer.alloc(128, 3)]);
    },
  });

  try {
    const health = await fetch(`${srv.baseUrl}/api/health`);
    assert.equal(health.status, 200);
    const healthBody = (await health.json()) as { ok?: boolean };
    assert.equal(healthBody.ok, true);

    const ttsRes = await fetch(`${srv.baseUrl}/api/tts`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ text: 'Welcome to English class' }),
    });
    assert.equal(ttsRes.status, 200);
    assert.equal(ttsRes.headers.get('content-type'), 'audio/mpeg');
    assert.equal(ttsRes.headers.get('x-tts-source'), 'fallback_mp3');
    assert.equal(geminiCalls, 0);
    assert.equal(fallbackCalls, 1);

    const pronRes = await fetch(`${srv.baseUrl}/api/pronunciation-score`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        targetText: 'Welcome to English class',
        mimeType: 'audio/webm',
        audioBase64: 'B'.repeat(240),
      }),
    });
    assert.equal(pronRes.status, 503);
  } finally {
    await srv.close();
  }
});

