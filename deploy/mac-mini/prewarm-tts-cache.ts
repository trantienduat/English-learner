import 'dotenv/config';
import fs from 'fs';
import path from 'path';
import { hashTextKey, sanitizeText } from '../../server/app.ts';
import {
  ALPHABET,
  LESSONS,
  MINIMAL_PAIRS,
  VOCABULARY,
} from '../../src/data/curriculum.ts';
import {
  GRAMMAR_TOPICS,
  MINI_STORIES,
  SPEAKING_SENTENCES,
} from '../../src/data/practiceData.ts';

function collectCurriculumPhrases(): string[] {
  const unique = new Set<string>();
  const add = (raw?: string) => {
    const clean = sanitizeText(raw);
    if (clean) unique.add(clean);
  };

  for (const v of VOCABULARY) {
    add(v.term);
    add(v.example);
  }
  for (const lesson of LESSONS) {
    for (const ex of lesson.exercises) {
      if (ex.audioText) add(ex.audioText);
    }
  }
  for (const a of ALPHABET) {
    add(a.word);
  }
  for (const m of MINIMAL_PAIRS) {
    add(m.wordA);
    add(m.wordB);
    add(m.exampleA);
    add(m.exampleB);
  }
  for (const s of SPEAKING_SENTENCES) {
    add(s.english);
  }
  for (const story of MINI_STORIES) {
    for (const line of story.lines) {
      add(line.en);
    }
  }
  for (const topic of GRAMMAR_TOPICS) {
    for (const ex of topic.examples) {
      add(ex.en);
    }
  }

  return Array.from(unique);
}

function calculateWavCacheBytes(ttsDir: string): number {
  try {
    let total = 0;
    for (const name of fs.readdirSync(ttsDir)) {
      if (!name.endsWith('.wav') && !name.endsWith('.mp3')) continue;
      const stat = fs.statSync(path.join(ttsDir, name));
      total += stat.size;
    }
    return total;
  } catch {
    return 0;
  }
}

async function main() {
  const cacheRoot =
    process.env.TTS_CACHE_DIR || path.resolve(process.cwd(), 'data/cache');
  const ttsDir = path.join(cacheRoot, 'tts');
  fs.mkdirSync(ttsDir, { recursive: true });

  const ttsBaseUrl = (process.env.LOCAL_TTS_URL || 'http://127.0.0.1:8880')
    .trim()
    .replace(/\/$/, '');
  const phrases = collectCurriculumPhrases();

  console.log(
    `Pre-warming ${phrases.length} unique curriculum phrases -> ${ttsDir}`
  );

  let generated = 0;
  let skipped = 0;
  let failed = 0;

  for (let i = 0; i < phrases.length; i += 1) {
    const text = phrases[i];
    const hash = hashTextKey(text);
    const wavPath = path.join(ttsDir, `${hash}.wav`);

    if (fs.existsSync(wavPath)) {
      try {
        if (fs.statSync(wavPath).size > 64) {
          skipped += 1;
          continue;
        }
      } catch {
        // Re-generate unreadable file
      }
    }

    try {
      const res = await fetch(`${ttsBaseUrl}/tts`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ text }),
        signal: AbortSignal.timeout(30_000),
      });
      if (!res.ok) {
        throw new Error(`HTTP ${res.status}`);
      }
      const buf = Buffer.from(await res.arrayBuffer());
      if (buf.length <= 64) {
        throw new Error(`WAV too small (${buf.length} bytes)`);
      }
      const tmpPath = `${wavPath}.tmp`;
      fs.writeFileSync(tmpPath, buf);
      fs.renameSync(tmpPath, wavPath);
      generated += 1;

      if (generated % 25 === 0 || i === phrases.length - 1) {
        console.log(
          `Progress: ${i + 1}/${phrases.length} (generated=${generated}, skipped=${skipped}, failed=${failed})`
        );
      }
    } catch (err) {
      failed += 1;
      const msg = err instanceof Error ? err.message : String(err);
      console.error(`Failed [${i + 1}/${phrases.length}] "${text}": ${msg}`);
    }
  }

  // Reclaim Kokoro ONNX model RAM immediately after pre-warming
  try {
    await fetch(`${ttsBaseUrl}/unload`, {
      method: 'POST',
      signal: AbortSignal.timeout(5_000),
    });
    console.log('Requested Kokoro ONNX model unload to free RAM.');
  } catch {
    console.warn('Note: could not call /unload on local TTS server.');
  }

  const totalMb = (calculateWavCacheBytes(ttsDir) / (1024 * 1024)).toFixed(2);
  console.log(
    `Pre-warm complete: total=${phrases.length}, generated=${generated}, skipped=${skipped}, failed=${failed}, disk=${totalMb} MB`
  );

  if (failed > 0) {
    process.exitCode = 1;
  }
}

main().catch((err) => {
  console.error('Pre-warm failed:', err);
  process.exit(1);
});
