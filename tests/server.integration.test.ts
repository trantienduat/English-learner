import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import type { AddressInfo } from 'node:net';
import { createApp, hashTextKey, sanitizeText } from '../server/app.ts';
import { createDatabase, type AppDatabase } from '../server/db.ts';
import {
  isAllowedRequestOrigin,
  resolvePreviewSandboxEnabled,
  SESSION_COOKIE_NAME,
} from '../server/auth.ts';

async function startTestServer(options?: {
  localTtsUrlOverride?: string;
  localWhisperUrlOverride?: string;
}): Promise<{
  baseUrl: string;
  db: AppDatabase;
  close: () => Promise<void>;
}> {
  const db = createDatabase(':memory:');
  const app = await createApp({
    enableVite: false,
    db,
    localTtsUrlOverride: options?.localTtsUrlOverride ?? '',
    localWhisperUrlOverride: options?.localWhisperUrlOverride ?? '',
  });
  const server = http.createServer(app);
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  const addr = server.address() as AddressInfo;
  return {
    baseUrl: `http://127.0.0.1:${addr.port}`,
    db,
    close: async () => {
      await new Promise<void>((resolve, reject) =>
        server.close((err) => (err ? reject(err) : resolve()))
      );
      db.close();
    },
  };
}

function makeFakeWav(tag: string): Buffer {
  const header = Buffer.from(`RIFF....WAVE${tag}`);
  return Buffer.concat([header, Buffer.alloc(160, 1)]);
}

function makeSessionCookie(
  db: AppDatabase,
  user: {
    uid: string;
    email: string;
    displayName: string;
    role: 'admin' | 'member';
  }
): string {
  const { rawToken } = db.createSession({
    uid: user.uid,
    email: user.email,
    displayName: user.displayName,
    photoURL: '',
    role: user.role,
    ttlMs: 3600_000,
  });
  return `${SESSION_COOKIE_NAME}=${rawToken}`;
}

test('Private allowlist & instant session revocation work end-to-end on SQLite', async () => {
  const srv = await startTestServer();
  try {
    // 1. Unauthenticated caller -> 401 on protected member & admin routes
    const unauthState = await fetch(`${srv.baseUrl}/api/me/state`);
    assert.equal(unauthState.status, 401);
    const unauthAdmin = await fetch(`${srv.baseUrl}/api/admin/members`);
    assert.equal(unauthAdmin.status, 401);

    // 2. Non-allowlisted signed-in user -> /api/auth/me says allowed:false, member APIs return 403
    const outsiderCookie = makeSessionCookie(srv.db, {
      uid: 'g_outsider_1',
      email: 'friend@gmail.com',
      displayName: 'Ban Moi',
      role: 'member',
    });

    const meDeniedRes = await fetch(`${srv.baseUrl}/api/auth/me`, {
      headers: { Cookie: outsiderCookie },
    });
    assert.equal(meDeniedRes.status, 200);
    const meDenied = (await meDeniedRes.json()) as {
      authenticated: boolean;
      user: { allowed: boolean; email: string };
    };
    assert.equal(meDenied.authenticated, true);
    assert.equal(meDenied.user.allowed, false);

    const stateDenied = await fetch(`${srv.baseUrl}/api/me/state`, {
      headers: { Cookie: outsiderCookie },
    });
    assert.equal(stateDenied.status, 403);
    const deniedBody = (await stateDenied.json()) as { error?: string };
    assert.ok(deniedBody.error?.includes('quản trị viên'));

    // 3. Admin adds friend@gmail.com -> user IMMEDIATELY gains access (200)
    const adminCookie = makeSessionCookie(srv.db, {
      uid: 'g_admin_1',
      email: 'trantienduat98@gmail.com',
      displayName: 'Admin',
      role: 'admin',
    });

    const addRes = await fetch(`${srv.baseUrl}/api/admin/members`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Cookie: adminCookie,
        Origin: srv.baseUrl,
      },
      body: JSON.stringify({
        emails: ['friend@gmail.com'],
        note: 'Nhom hoc A',
      }),
    });
    assert.equal(addRes.status, 201);

    const stateAllowed = await fetch(`${srv.baseUrl}/api/me/state`, {
      headers: { Cookie: outsiderCookie },
    });
    assert.equal(stateAllowed.status, 200);

    // 4. Non-admin member cannot call admin endpoints (403)
    const memberAdminAttempt = await fetch(`${srv.baseUrl}/api/admin/members`, {
      headers: { Cookie: outsiderCookie },
    });
    assert.equal(memberAdminAttempt.status, 403);

    // 5. Admin revokes friend@gmail.com -> sessions deleted immediately -> 401!
    const revokeRes = await fetch(
      `${srv.baseUrl}/api/admin/members/${encodeURIComponent('friend@gmail.com')}`,
      {
        method: 'DELETE',
        headers: { Cookie: adminCookie, Origin: srv.baseUrl },
      }
    );
    assert.equal(revokeRes.status, 200);

    const stateAfterRevoke = await fetch(`${srv.baseUrl}/api/me/state`, {
      headers: { Cookie: outsiderCookie },
    });
    assert.equal(stateAfterRevoke.status, 401);
  } finally {
    await srv.close();
  }
});

test('CSRF Origin validation rejects cross-site mutations and OAuth callback rejects invalid state', async () => {
  const srv = await startTestServer();
  try {
    const adminCookie = makeSessionCookie(srv.db, {
      uid: 'g_admin_csrf',
      email: 'trantienduat98@gmail.com',
      displayName: 'Admin',
      role: 'admin',
    });

    // Cross-site Origin on POST mutation -> 403
    const crossSiteRes = await fetch(`${srv.baseUrl}/api/words`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Cookie: adminCookie,
        Origin: 'https://evil-site.example',
      },
      body: JSON.stringify({ term: 'hello', meaning: 'xin chao' }),
    });
    assert.equal(crossSiteRes.status, 403);

    // OAuth callback without valid state/cookie -> 400 HTML
    const badCallback = await fetch(
      `${srv.baseUrl}/auth/callback?code=fake&state=tampered`
    );
    assert.equal(badCallback.status, 400);
    const html = await badCallback.text();
    assert.ok(html.includes('OAUTH_AUTH_ERROR'));
  } finally {
    await srv.close();
  }
});

test('Full learning, vocabulary, study groups, and friends lifecycle persists in SQLite', async () => {
  const srv = await startTestServer();
  try {
    srv.db.addAllowedMember('alice@gmail.com', 'Alice', 'trantienduat98@gmail.com');
    srv.db.addAllowedMember('bob@gmail.com', 'Bob', 'trantienduat98@gmail.com');

    const aliceCookie = makeSessionCookie(srv.db, {
      uid: 'g_alice',
      email: 'alice@gmail.com',
      displayName: 'Alice',
      role: 'member',
    });
    const bobCookie = makeSessionCookie(srv.db, {
      uid: 'g_bob',
      email: 'bob@gmail.com',
      displayName: 'Bob',
      role: 'member',
    });

    // Initial state bootstrap creates profiles & friend codes
    const aliceInit = (await (
      await fetch(`${srv.baseUrl}/api/me/state`, {
        headers: { Cookie: aliceCookie },
      })
    ).json()) as { myFriendCode: string; profile: { xp: number } };
    const bobInit = (await (
      await fetch(`${srv.baseUrl}/api/me/state`, {
        headers: { Cookie: bobCookie },
      })
    ).json()) as { myFriendCode: string };

    assert.ok(aliceInit.myFriendCode.startsWith('FR'));
    assert.ok(bobInit.myFriendCode.startsWith('FR'));

    // Complete lesson -> XP + streak + attempt saved
    const completeRes = await fetch(`${srv.baseUrl}/api/me/lessons/complete`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Cookie: aliceCookie,
        Origin: srv.baseUrl,
      },
      body: JSON.stringify({ lessonId: 'u1_l1', score: 95, xpEarned: 50 }),
    });
    assert.equal(completeRes.status, 200);
    const completed = (await completeRes.json()) as {
      profile: { xp: number; streakDays: number; completedLessonIds: string[] };
    };
    assert.equal(completed.profile.xp, 50);
    assert.equal(completed.profile.streakDays, 1);
    assert.ok(completed.profile.completedLessonIds.includes('u1_l1'));

    // Vocabulary CRUD
    const wordCreateRes = await fetch(`${srv.baseUrl}/api/words`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Cookie: aliceCookie,
        Origin: srv.baseUrl,
      },
      body: JSON.stringify({
        term: 'coffee',
        ipa: '/ˈkɒfi/',
        meaning: 'cà phê',
        example: 'I drink coffee.',
        category: 'food',
      }),
    });
    assert.equal(wordCreateRes.status, 201);
    const createdWord = (await wordCreateRes.json()) as { word: { id: string } };

    const masteryRes = await fetch(
      `${srv.baseUrl}/api/words/${createdWord.word.id}/mastery`,
      {
        method: 'PATCH',
        headers: {
          'Content-Type': 'application/json',
          Cookie: aliceCookie,
          Origin: srv.baseUrl,
        },
        body: JSON.stringify({ masteryLevel: 2 }),
      }
    );
    assert.equal(masteryRes.status, 200);

    // Study group: Alice creates -> Bob joins -> Bob cheers Alice
    const groupRes = await fetch(`${srv.baseUrl}/api/groups`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Cookie: aliceCookie,
        Origin: srv.baseUrl,
      },
      body: JSON.stringify({ name: 'Nhom M4', weeklyGoalXp: 300 }),
    });
    assert.equal(groupRes.status, 201);
    const groupData = (await groupRes.json()) as { group: { groupId: string } };

    const joinRes = await fetch(`${srv.baseUrl}/api/groups/join`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Cookie: bobCookie,
        Origin: srv.baseUrl,
      },
      body: JSON.stringify({ code: groupData.group.groupId }),
    });
    assert.equal(joinRes.status, 200);

    const cheerRes = await fetch(
      `${srv.baseUrl}/api/groups/${groupData.group.groupId}/members/g_alice/cheer`,
      {
        method: 'POST',
        headers: { Cookie: bobCookie, Origin: srv.baseUrl },
      }
    );
    assert.equal(cheerRes.status, 200);

    const detailsRes = await fetch(
      `${srv.baseUrl}/api/groups/${groupData.group.groupId}`,
      { headers: { Cookie: aliceCookie } }
    );
    const details = (await detailsRes.json()) as {
      members: Array<{ uid: string; cheers: number; xp: number }>;
    };
    const aliceRow = details.members.find((m) => m.uid === 'g_alice');
    assert.equal(aliceRow?.cheers, 1);
    assert.equal(aliceRow?.xp, 50);

    // Friend request: Alice sends to Bob -> Bob accepts -> Alice appears on Bob's leaderboard
    const reqFriend = await fetch(`${srv.baseUrl}/api/friends/request`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Cookie: aliceCookie,
        Origin: srv.baseUrl,
      },
      body: JSON.stringify({ code: bobInit.myFriendCode }),
    });
    assert.equal(reqFriend.status, 200);
    const reqJson = (await reqFriend.json()) as {
      friendships: Array<{ pairId: string }>;
    };
    const pairId = reqJson.friendships[0].pairId;

    const acceptRes = await fetch(
      `${srv.baseUrl}/api/friends/${encodeURIComponent(pairId)}/accept`,
      {
        method: 'POST',
        headers: { Cookie: bobCookie, Origin: srv.baseUrl },
      }
    );
    assert.equal(acceptRes.status, 200);
    const accepted = (await acceptRes.json()) as {
      acceptedFriends: Array<{ uid: string; xp: number }>;
    };
    assert.equal(accepted.acceptedFriends.length, 1);
    assert.equal(accepted.acceptedFriends[0].uid, 'g_alice');
    assert.equal(accepted.acceptedFriends[0].xp, 50);
  } finally {
    await srv.close();
  }
});

test('Local Kokoro TTS & Whisper STT integrations work with caching and graceful offline fallback', async () => {
  let kokoroCalls = 0;
  let whisperCalls = 0;

  // Spin up lightweight mock local Kokoro + Whisper sidecars on loopback
  const kokoroMock = http.createServer((req, res) => {
    if (req.url === '/health') {
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ ok: true }));
      return;
    }
    if (req.url === '/tts' && req.method === 'POST') {
      kokoroCalls += 1;
      res.writeHead(200, { 'Content-Type': 'audio/wav' });
      res.end(makeFakeWav(`kokoro-${kokoroCalls}`));
      return;
    }
    res.writeHead(404).end();
  });

  const whisperMock = http.createServer((req, res) => {
    if (req.url === '/health') {
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ ok: true }));
      return;
    }
    if (req.url === '/inference' && req.method === 'POST') {
      whisperCalls += 1;
      // Drain body then return JSON transcript
      req.resume();
      req.on('end', () => {
        res.writeHead(200, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ text: 'Good morning teacher' }));
      });
      return;
    }
    res.writeHead(404).end();
  });

  await Promise.all([
    new Promise<void>((r) => kokoroMock.listen(0, '127.0.0.1', r)),
    new Promise<void>((r) => whisperMock.listen(0, '127.0.0.1', r)),
  ]);
  const kokoroUrl = `http://127.0.0.1:${(kokoroMock.address() as AddressInfo).port}`;
  const whisperUrl = `http://127.0.0.1:${(whisperMock.address() as AddressInfo).port}`;

  const srv = await startTestServer({
    localTtsUrlOverride: kokoroUrl,
    localWhisperUrlOverride: whisperUrl,
  });

  try {
    const adminCookie = makeSessionCookie(srv.db, {
      uid: 'g_admin_ai',
      email: 'trantienduat98@gmail.com',
      displayName: 'Admin',
      role: 'admin',
    });

    // 1. Health reports both local M4 AI sidecars active
    const health = (await (await fetch(`${srv.baseUrl}/api/health`)).json()) as {
      ok: boolean;
      localAi: { kokoroTts: string; whisperStt: string };
    };
    assert.equal(health.ok, true);
    assert.equal(health.localAi.kokoroTts, 'active');
    assert.equal(health.localAi.whisperStt, 'active');

    // 2. Cold cacheOnly TTS -> 204 (0 Kokoro calls)
    const uniquePhrase = `Self hosted M4 phrase ${Date.now()}`;
    const cold = await fetch(`${srv.baseUrl}/api/tts`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Cookie: adminCookie,
        Origin: srv.baseUrl,
      },
      body: JSON.stringify({ text: uniquePhrase, cacheOnly: true }),
    });
    assert.equal(cold.status, 204);
    assert.equal(kokoroCalls, 0);

    // 3. Real TTS call -> Kokoro WAV (1 call), repeat -> memory cache (still 1 call)
    const tts1 = await fetch(`${srv.baseUrl}/api/tts`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Cookie: adminCookie,
        Origin: srv.baseUrl,
      },
      body: JSON.stringify({ text: uniquePhrase }),
    });
    assert.equal(tts1.status, 200);
    assert.equal(tts1.headers.get('content-type'), 'audio/wav');
    assert.equal(tts1.headers.get('x-tts-source'), 'local-kokoro');
    assert.equal(kokoroCalls, 1);

    const tts2 = await fetch(`${srv.baseUrl}/api/tts`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Cookie: adminCookie,
        Origin: srv.baseUrl,
      },
      body: JSON.stringify({ text: uniquePhrase }),
    });
    assert.equal(tts2.status, 200);
    assert.equal(tts2.headers.get('x-tts-source'), 'memory-cache');
    assert.equal(kokoroCalls, 1);

    // 4. Local Whisper pronunciation scoring (WAV input bypasses ffmpeg cleanly)
    const fakeWavB64 = makeFakeWav('speech-sample').toString('base64');
    const pron1 = await fetch(`${srv.baseUrl}/api/pronunciation-score`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Cookie: adminCookie,
        Origin: srv.baseUrl,
      },
      body: JSON.stringify({
        targetText: 'Good morning teacher',
        clientTranscript: `good morning teacher ${Date.now()}`,
        mimeType: 'audio/wav',
        audioBase64: fakeWavB64,
      }),
    });
    assert.equal(pron1.status, 200);
    const pronJson = (await pron1.json()) as {
      score: number;
      transcript: string;
      source: string;
    };
    assert.equal(pronJson.score, 100);
    assert.equal(pronJson.transcript, 'Good morning teacher');
    assert.equal(pronJson.source, 'deep');
    assert.equal(whisperCalls, 1);

    // 5. Repeat identical target+transcript -> STILL calls Whisper (no stale audio-blind text cache)
    const pron2 = await fetch(`${srv.baseUrl}/api/pronunciation-score`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Cookie: adminCookie,
        Origin: srv.baseUrl,
      },
      body: JSON.stringify({
        targetText: 'Good morning teacher',
        clientTranscript: 'Good morning teacher',
        mimeType: 'audio/wav',
        audioBase64: fakeWavB64,
      }),
    });
    assert.equal(pron2.status, 200);
    const pron2Json = (await pron2.json()) as { source: string };
    assert.equal(pron2Json.source, 'deep');
    assert.equal(whisperCalls, 2);
  } finally {
    await srv.close();
    kokoroMock.close();
    whisperMock.close();
  }
});

test('sanitizeText and hashTextKey match TTS disk cache lookup deterministically', async () => {
  const clean = sanitizeText('  Hello,\n\t world!   ');
  assert.equal(clean, 'Hello, world!');
  const hash1 = hashTextKey(clean);
  const hash2 = hashTextKey('Hello, world!');
  assert.equal(hash1, hash2);
  assert.equal(hash1.length, 64);

  const prevCacheDir = process.env.TTS_CACHE_DIR;
  const prevMemEntries = process.env.TTS_MEM_CACHE_ENTRIES;
  const tmpCacheRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'lingostep-tts-test-'));
  const ttsDir = path.join(tmpCacheRoot, 'tts');
  fs.mkdirSync(ttsDir, { recursive: true });
  const fakeWav = makeFakeWav('DISKONLY');
  fs.writeFileSync(path.join(ttsDir, `${hash1}.wav`), fakeWav);

  process.env.TTS_CACHE_DIR = tmpCacheRoot;
  process.env.TTS_MEM_CACHE_ENTRIES = '0';

  try {
    // Re-import app module with query string to evaluate TTS_CACHE_DIR/TTS_MEM_CACHE_ENTRIES
    const mod = await import(`../server/app.ts?diskOnly=${Date.now()}`);
    const db = createDatabase(':memory:');
    const app = await mod.createApp({
      enableVite: false,
      db,
      localTtsUrlOverride: '',
      localWhisperUrlOverride: '',
    });
    const server = http.createServer(app);
    await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
    const addr = server.address() as AddressInfo;
    const baseUrl = `http://127.0.0.1:${addr.port}`;
    try {
      const cookie = makeSessionCookie(db, {
        uid: 'g_disk_test',
        email: 'trantienduat98@gmail.com',
        displayName: 'Admin',
        role: 'admin',
      });
      const res1 = await fetch(`${baseUrl}/api/tts`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Cookie: cookie,
          Origin: baseUrl,
        },
        body: JSON.stringify({ text: clean }),
      });
      assert.equal(res1.status, 200);
      assert.equal(res1.headers.get('x-tts-source'), 'disk-cache');

      // With TTS_MEM_CACHE_ENTRIES=0, second fetch still serves directly from disk-cache
      const res2 = await fetch(`${baseUrl}/api/tts`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Cookie: cookie,
          Origin: baseUrl,
        },
        body: JSON.stringify({ text: clean }),
      });
      assert.equal(res2.status, 200);
      assert.equal(res2.headers.get('x-tts-source'), 'disk-cache');
    } finally {
      await new Promise<void>((resolve, reject) =>
        server.close((err) => (err ? reject(err) : resolve()))
      );
      db.close();
    }
  } finally {
    if (prevCacheDir === undefined) delete process.env.TTS_CACHE_DIR;
    else process.env.TTS_CACHE_DIR = prevCacheDir;
    if (prevMemEntries === undefined) delete process.env.TTS_MEM_CACHE_ENTRIES;
    else process.env.TTS_MEM_CACHE_ENTRIES = prevMemEntries;
    fs.rmSync(tmpCacheRoot, { recursive: true, force: true });
  }
});

test('Preview sandbox auto-authenticates and switches roles via X-Preview-Role', async () => {
  const prevNodeEnv = process.env.NODE_ENV;
  delete process.env.NODE_ENV;
  const db = createDatabase(':memory:');
  const app = await createApp({
    enableVite: false,
    db,
    previewSandbox: true,
    localTtsUrlOverride: '',
    localWhisperUrlOverride: '',
  });
  const server = http.createServer(app);
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  const addr = server.address() as AddressInfo;
  const baseUrl = `http://127.0.0.1:${addr.port}`;

  try {
    // 1. Default (no header) -> preview_admin
    const adminMeRes = await fetch(`${baseUrl}/api/auth/me`);
    const adminMe = (await adminMeRes.json()) as {
      authenticated: boolean;
      previewMode: boolean;
      user: { uid: string; isAdmin: boolean; allowed: boolean };
    };
    assert.equal(adminMe.authenticated, true);
    assert.equal(adminMe.previewMode, true);
    assert.equal(adminMe.user.uid, 'preview_admin');
    assert.equal(adminMe.user.isAdmin, true);
    assert.equal(adminMe.user.allowed, true);

    // 2. X-Preview-Role: member -> allowed for learning, 403 on admin endpoint
    const memberState = await fetch(`${baseUrl}/api/me/state`, {
      headers: { 'X-Preview-Role': 'member' },
    });
    assert.equal(memberState.status, 200);
    const memberAdmin = await fetch(`${baseUrl}/api/admin/members`, {
      headers: { 'X-Preview-Role': 'member' },
    });
    assert.equal(memberAdmin.status, 403);

    // 3. X-Preview-Role: denied -> allowed:false & 403 on member state
    const deniedMe = (await (
      await fetch(`${baseUrl}/api/auth/me`, {
        headers: { 'X-Preview-Role': 'denied' },
      })
    ).json()) as { authenticated: boolean; user: { allowed: boolean } };
    assert.equal(deniedMe.authenticated, true);
    assert.equal(deniedMe.user.allowed, false);
    const deniedState = await fetch(`${baseUrl}/api/me/state`, {
      headers: { 'X-Preview-Role': 'denied' },
    });
    assert.equal(deniedState.status, 403);

    // 4. X-Preview-Role: signed_out -> unauthenticated & 401 on member state
    const signedOutMe = (await (
      await fetch(`${baseUrl}/api/auth/me`, {
        headers: { 'X-Preview-Role': 'signed_out' },
      })
    ).json()) as { authenticated: boolean; previewMode: boolean; user: null };
    assert.equal(signedOutMe.authenticated, false);
    assert.equal(signedOutMe.previewMode, true);
    assert.equal(signedOutMe.user, null);
    const signedOutState = await fetch(`${baseUrl}/api/me/state`, {
      headers: { 'X-Preview-Role': 'signed_out' },
    });
    assert.equal(signedOutState.status, 401);
  } finally {
    await new Promise<void>((resolve, reject) =>
      server.close((err) => (err ? reject(err) : resolve()))
    );
    db.close();
    if (prevNodeEnv === undefined) delete process.env.NODE_ENV;
    else process.env.NODE_ENV = prevNodeEnv;
  }
});

test('resolvePreviewSandboxEnabled is strictly locked OFF in production', () => {
  const prevNodeEnv = process.env.NODE_ENV;
  const prevFlag = process.env.PREVIEW_SANDBOX;
  try {
    process.env.NODE_ENV = 'production';
    process.env.PREVIEW_SANDBOX = 'true';
    assert.equal(resolvePreviewSandboxEnabled(true, true), false);
    assert.equal(resolvePreviewSandboxEnabled(undefined, true), false);
  } finally {
    if (prevNodeEnv === undefined) delete process.env.NODE_ENV;
    else process.env.NODE_ENV = prevNodeEnv;
    if (prevFlag === undefined) delete process.env.PREVIEW_SANDBOX;
    else process.env.PREVIEW_SANDBOX = prevFlag;
  }
});

test('isAllowedRequestOrigin tolerates placeholder APP_URL and forwarded hosts', () => {
  const prevAppUrl = process.env.APP_URL;
  try {
    process.env.APP_URL = 'MY_APP_URL';
    const allowedLocal = isAllowedRequestOrigin({
      headers: {
        origin: 'http://localhost:3000',
        host: 'localhost:3000',
      },
      secure: false,
    } as unknown as Parameters<typeof isAllowedRequestOrigin>[0]);
    assert.equal(allowedLocal, true);

    const allowedFwd = isAllowedRequestOrigin({
      headers: {
        origin: 'https://preview.run.app',
        host: '127.0.0.1:3000',
        'x-forwarded-host': 'preview.run.app, internal',
      },
      secure: true,
    } as unknown as Parameters<typeof isAllowedRequestOrigin>[0]);
    assert.equal(allowedFwd, true);

    const deniedCross = isAllowedRequestOrigin({
      headers: {
        origin: 'https://evil.example',
        host: 'localhost:3000',
      },
      secure: false,
    } as unknown as Parameters<typeof isAllowedRequestOrigin>[0]);
    assert.equal(deniedCross, false);
  } finally {
    if (prevAppUrl === undefined) delete process.env.APP_URL;
    else process.env.APP_URL = prevAppUrl;
  }
});

test('Whisper verbose_json rejects noise hallucinations and downgrades low-probability words', async () => {
  let mode: 'low_prob' | 'hallucination' = 'low_prob';
  const whisperMock = http.createServer((_req, res) => {
    res.setHeader('Content-Type', 'application/json');
    if (mode === 'low_prob') {
      res.end(
        JSON.stringify({
          text: ' Hello',
          segments: [
            {
              text: ' Hello',
              no_speech_prob: 0.05,
              avg_logprob: -0.35,
              words: [{ word: ' Hello', probability: 0.32 }],
            },
          ],
        })
      );
      return;
    }
    res.end(
      JSON.stringify({
        text: ' Thank you.',
        segments: [
          {
            text: ' Thank you.',
            no_speech_prob: 0.86,
            avg_logprob: -1.15,
            words: [
              { word: ' Thank', probability: 0.2 },
              { word: ' you.', probability: 0.2 },
            ],
          },
        ],
      })
    );
  });
  await new Promise<void>((resolve) =>
    whisperMock.listen(0, '127.0.0.1', resolve)
  );
  const wAddr = whisperMock.address() as AddressInfo;
  const srv = await startTestServer({
    localWhisperUrlOverride: `http://127.0.0.1:${wAddr.port}`,
  });

  try {
    const adminCookie = makeSessionCookie(srv.db, {
      uid: 'g_admin_verbose',
      email: 'trantienduat98@gmail.com',
      displayName: 'Admin',
      role: 'admin',
    });
    const fakeWavB64 = makeFakeWav('verbose-sample').toString('base64');

    const resLow = await fetch(`${srv.baseUrl}/api/pronunciation-score`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Cookie: adminCookie,
        Origin: srv.baseUrl,
      },
      body: JSON.stringify({
        targetText: 'Hello',
        mimeType: 'audio/wav',
        audioBase64: fakeWavB64,
      }),
    });
    assert.equal(resLow.status, 200);
    const lowJson = (await resLow.json()) as {
      score: number;
      words: Array<{ status: string }>;
    };
    assert.equal(lowJson.words[0].status, 'close');
    assert.ok(lowJson.score < 70, `Expected <70 for low prob, got ${lowJson.score}`);

    mode = 'hallucination';
    const resNoise = await fetch(`${srv.baseUrl}/api/pronunciation-score`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Cookie: adminCookie,
        Origin: srv.baseUrl,
      },
      body: JSON.stringify({
        targetText: 'Thank you',
        mimeType: 'audio/wav',
        audioBase64: fakeWavB64,
      }),
    });
    assert.equal(resNoise.status, 200);
    const noiseJson = (await resNoise.json()) as {
      score: number;
      transcript: string;
    };
    assert.equal(noiseJson.score, 0);
    assert.equal(noiseJson.transcript, '');
  } finally {
    await srv.close();
    whisperMock.close();
  }
});
