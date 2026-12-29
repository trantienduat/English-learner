import test from 'node:test';
import assert from 'node:assert/strict';
import {
  evaluatePronunciationLocally,
  getPronunciationGrade,
} from '../src/lib/pronunciation.ts';
import { evaluateTranscriptAgainstTarget } from '../server/localAi.ts';

test('evaluatePronunciationLocally gives >=95 for exact match regardless of case/punctuation', () => {
  const res = evaluatePronunciationLocally(
    'Good morning! How are you?',
    'good morning how are you',
    0.95
  );
  assert.equal(res.source, 'local');
  assert.ok(res.score >= 95, `Expected >=95, got ${res.score}`);
  assert.equal(res.words.length, 5);
  assert.ok(res.words.every((w) => w.status === 'correct'));
});

test('evaluatePronunciationLocally returns 0 for silent/empty transcript with helpful Vietnamese tip', () => {
  const res = evaluatePronunciationLocally('Thank you very much', '', 0);
  assert.equal(res.score, 0);
  assert.equal(res.source, 'local');
  assert.equal(res.words.length, 4);
  assert.ok(res.words.every((w) => w.status === 'missed'));
  assert.ok(res.feedbackVi.length > 10);
});

test('evaluatePronunciationLocally flags close words and missed words accurately', () => {
  const res = evaluatePronunciationLocally(
    'I would like some coffee',
    'I wood like',
    0.85
  );
  assert.equal(res.words.length, 5);
  assert.equal(res.words[0].status, 'correct');
  assert.equal(res.words[2].status, 'correct');
  assert.equal(res.words[3].status, 'missed');
  assert.equal(res.words[4].status, 'missed');
  assert.ok(res.score > 20 && res.score < 85, `Unexpected mid score: ${res.score}`);
});

test('getPronunciationGrade maps score tiers consistently', () => {
  assert.equal(getPronunciationGrade(92).tone, 'good');
  assert.equal(getPronunciationGrade(75).tone, 'good');
  assert.equal(getPronunciationGrade(55).tone, 'fair');
  assert.equal(getPronunciationGrade(30).tone, 'retry');
});

test('Unrelated words score 0 and missed instead of generous close scores', () => {
  const cases: Array<[string, string]> = [
    ['Name', 'same'],
    ['Cat', 'bat'],
    ['Three', 'the'],
    ['Hello', 'help'],
  ];
  for (const [target, spoken] of cases) {
    const clientRes = evaluatePronunciationLocally(target, spoken, 0.9);
    const serverRes = evaluateTranscriptAgainstTarget(target, spoken);
    assert.equal(clientRes.score, 0, `Client ${target} vs ${spoken} got ${clientRes.score}`);
    assert.equal(clientRes.words[0].status, 'missed', `Client ${target} vs ${spoken} status`);
    assert.equal(serverRes.score, 0, `Server ${target} vs ${spoken} got ${serverRes.score}`);
    assert.equal(serverRes.words[0].status, 'missed', `Server ${target} vs ${spoken} status`);
  }

  const nonsense = evaluatePronunciationLocally(
    'Hello, nice to meet you.',
    'con meo an ca the a',
    0.9
  );
  assert.ok(nonsense.score < 20, `Expected <20 for nonsense, got ${nonsense.score}`);
});

test('Single token cannot match multiple words and extra unrelated words are penalized', () => {
  const reused = evaluatePronunciationLocally(
    'I am Anna and I live in Hanoi',
    'a',
    0.9
  );
  assert.ok(reused.score < 15, `Expected <15 for single 'a', got ${reused.score}`);

  const extra = evaluatePronunciationLocally(
    'Hello',
    'hello one two three four five',
    0.95
  );
  assert.ok(extra.score < 55, `Expected <55 with 5 extra words, got ${extra.score}`);
});

test('Genuine near-misses, number normalization, and homophones work accurately', () => {
  const thRes = evaluatePronunciationLocally('Three', 'tree', 0.9);
  assert.equal(thRes.words[0].status, 'close');
  assert.ok(thRes.score >= 45 && thRes.score <= 68, `Expected 45..68 for three vs tree, got ${thRes.score}`);
  assert.ok((thRes.words[0].noteVi || '').toLowerCase().includes('th'));

  const edRes = evaluatePronunciationLocally('Visited', 'visit', 0.9);
  assert.equal(edRes.words[0].status, 'close');

  const timeRes = evaluateTranscriptAgainstTarget(
    'I wake up at six thirty.',
    'I wake up at 6.30.'
  );
  assert.ok(timeRes.score >= 92, `Expected >=92 for six thirty vs 6.30, got ${timeRes.score}`);
  assert.ok(timeRes.words.every((w) => w.status === 'correct'));

  const homRes = evaluatePronunciationLocally('Two', 'to', 0.95);
  assert.ok(homRes.score >= 90, `Expected >=90 for two vs to, got ${homRes.score}`);
  assert.equal(homRes.words[0].status, 'correct');
});

test('Whisper acoustic probability downgrades mumbled words and rejects silence hallucinations', () => {
  const lowProb = evaluateTranscriptAgainstTarget('Hello', 'Hello', {
    words: [{ token: 'Hello', probability: 0.30 }],
  });
  assert.equal(lowProb.words[0].status, 'close');
  assert.ok(lowProb.score < 70, `Expected <70 for low prob word, got ${lowProb.score}`);

  const hallucination = evaluateTranscriptAgainstTarget('Thank you', 'Thank you.', {
    noSpeechProb: 0.82,
    avgLogprob: -1.2,
  });
  assert.equal(hallucination.score, 0);
  assert.ok(hallucination.words.every((w) => w.status === 'missed'));
});
