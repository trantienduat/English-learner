import test from 'node:test';
import assert from 'node:assert/strict';
import {
  evaluatePronunciationLocally,
  getPronunciationGrade,
} from '../src/lib/pronunciation.ts';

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
