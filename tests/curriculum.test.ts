import test from 'node:test';
import assert from 'node:assert/strict';
import {
  LEVEL_INFO,
  UNITS,
  LESSONS,
  VOCABULARY,
  getLessonVocab,
  type LearningLevel,
} from '../src/data/curriculum.ts';
import {
  SPEAKING_SENTENCES,
  MINI_STORIES,
  GRAMMAR_TOPICS,
} from '../src/data/practiceData.ts';
import {
  CHANGELOG_RELEASES,
  LATEST_VERSION,
  getUnseenReleases,
  isVersionNewer,
} from '../src/data/changelog.ts';

const LEVELS: LearningLevel[] = ['A0', 'A1', 'A2'];

test('Curriculum covers all 3 levels (A0, A1, A2) with unique IDs and valid exercises', () => {
  assert.equal(LEVEL_INFO.length, 3);
  const unitIds = new Set<string>();
  const lessonIds = new Set<string>();
  const vocabIds = new Set<string>();

  for (const v of VOCABULARY) {
    assert.ok(v.id && v.term && v.meaning, `Invalid vocab item: ${v.id}`);
    assert.ok(!vocabIds.has(v.id), `Duplicate vocab ID: ${v.id}`);
    vocabIds.add(v.id);
  }

  for (const level of LEVELS) {
    const levelUnits = UNITS.filter((u) => u.level === level);
    assert.ok(levelUnits.length > 0, `Level ${level} must have at least 1 unit`);
    for (const u of levelUnits) {
      assert.ok(!unitIds.has(u.id), `Duplicate unit ID: ${u.id}`);
      unitIds.add(u.id);
    }

    const levelLessons = LESSONS.filter((l) => l.level === level);
    assert.ok(
      levelLessons.length > 0,
      `Level ${level} must have at least 1 lesson`
    );
    for (const lesson of levelLessons) {
      assert.ok(!lessonIds.has(lesson.id), `Duplicate lesson ID: ${lesson.id}`);
      lessonIds.add(lesson.id);
      assert.ok(
        unitIds.has(lesson.unitId) || UNITS.some((u) => u.id === lesson.unitId),
        `Lesson ${lesson.id} references unknown unit ${lesson.unitId}`
      );
      assert.ok(
        lesson.exercises.length > 0,
        `Lesson ${lesson.id} must have exercises`
      );
      const vocab = getLessonVocab(lesson);
      assert.ok(vocab.length > 0, `Lesson ${lesson.id} must map to vocab items`);

      for (const ex of lesson.exercises) {
        assert.ok(ex.promptVi.trim().length > 0, `Empty promptVi in ${lesson.id}`);
        assert.ok(ex.answer.trim().length > 0, `Empty answer in ${lesson.id}/${ex.id}`);
        if (ex.type === 'sentence-build') {
          assert.ok(
            Array.isArray(ex.tiles) && ex.tiles.length >= 2,
            `Missing tiles in sentence-build ${lesson.id}/${ex.id}`
          );
        } else {
          assert.ok(
            Array.isArray(ex.options) && ex.options.length >= 2,
            `Too few options in ${lesson.id}/${ex.id}`
          );
          assert.ok(
            ex.options.includes(ex.answer),
            `Answer "${ex.answer}" missing from options in ${lesson.id}/${ex.id}`
          );
        }
      }
    }
  }
});

test('Reading, Speaking, and Grammar content exists for every level (A0, A1, A2)', () => {
  for (const level of LEVELS) {
    const speaking = SPEAKING_SENTENCES.filter((s) => s.level === level);
    const stories = MINI_STORIES.filter((s) => s.level === level);
    const grammar = GRAMMAR_TOPICS.filter((g) => g.level === level);

    assert.ok(speaking.length > 0, `Missing speaking sentences for ${level}`);
    assert.ok(stories.length > 0, `Missing mini-stories for ${level}`);
    assert.ok(grammar.length > 0, `Missing grammar topics for ${level}`);

    for (const story of stories) {
      assert.ok(story.lines.length > 0, `Story ${story.id} has no lines`);
      for (const q of story.questions) {
        assert.ok(
          q.options.includes(q.answer),
          `Story question answer missing in ${story.id}`
        );
      }
    }

    for (const topic of grammar) {
      assert.ok(topic.formula.trim().length > 0, `Grammar ${topic.id} missing formula`);
      assert.ok(topic.questions.length > 0, `Grammar ${topic.id} missing questions`);
      for (const q of topic.questions) {
        assert.ok(
          q.options.includes(q.answer),
          `Grammar question answer missing in ${topic.id}`
        );
      }
    }
  }
});

test('Changelog releases are well-ordered and unseen detection works accurately', () => {
  assert.ok(CHANGELOG_RELEASES.length >= 2);
  assert.equal(LATEST_VERSION, CHANGELOG_RELEASES[0].version);

  for (let i = 0; i < CHANGELOG_RELEASES.length - 1; i++) {
    assert.ok(
      isVersionNewer(
        CHANGELOG_RELEASES[i].version,
        CHANGELOG_RELEASES[i + 1].version
      ),
      `Changelog must be sorted newest-first at index ${i}`
    );
  }

  assert.equal(getUnseenReleases(LATEST_VERSION).length, 0);
  assert.equal(getUnseenReleases(null).length, 1);
  assert.equal(getUnseenReleases('1.2.0').length, 2);
});
