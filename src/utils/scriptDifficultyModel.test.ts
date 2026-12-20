import test from 'node:test';
import assert from 'node:assert/strict';
import {
  DEFAULT_DIFFICULTY_LEVEL,
  DIFFICULTY_LEVEL_OPTIONS,
  buildDifficultyPromptDirective,
  getDifficultyLevelOption,
  normalizeDifficultyLevelKey,
  resolveDifficultyLevelKey,
} from './scriptDifficultyModel.ts';

test('normalizeDifficultyLevelKey validates allowed complexity tiers and ignores unknown values', () => {
  assert.equal(normalizeDifficultyLevelKey('beginner'), 'beginner');
  assert.equal(normalizeDifficultyLevelKey(' INTERMEDIATE '), 'intermediate');
  assert.equal(normalizeDifficultyLevelKey('Advanced'), 'advanced');
  assert.equal(normalizeDifficultyLevelKey('expert'), undefined);
  assert.equal(normalizeDifficultyLevelKey(''), undefined);
  assert.equal(normalizeDifficultyLevelKey(null), undefined);
});

test('resolveDifficultyLevelKey defaults cleanly to intermediate when omitted', () => {
  assert.equal(resolveDifficultyLevelKey(undefined), DEFAULT_DIFFICULTY_LEVEL);
  assert.equal(resolveDifficultyLevelKey('unknown'), 'intermediate');
  assert.equal(resolveDifficultyLevelKey('beginner'), 'beginner');
  assert.equal(resolveDifficultyLevelKey('advanced'), 'advanced');
});

test('DIFFICULTY_LEVEL_OPTIONS exposes all three tiers with distinct concept and script directives', () => {
  assert.equal(DIFFICULTY_LEVEL_OPTIONS.length, 3);
  const beginnerScript = buildDifficultyPromptDirective('beginner', 'script');
  const intermediateScript = buildDifficultyPromptDirective('intermediate', 'script');
  const advancedScript = buildDifficultyPromptDirective('advanced', 'script');

  assert.match(beginnerScript, /BEGINNER/i);
  assert.match(beginnerScript, /zero technical jargon|minimal B-roll/i);
  assert.match(intermediateScript, /INTERMEDIATE/i);
  assert.match(advancedScript, /ADVANCED/i);
  assert.match(advancedScript, /layered retention loops|multi-angle/i);

  assert.notEqual(beginnerScript, intermediateScript);
  assert.notEqual(intermediateScript, advancedScript);

  const beginnerConcepts = buildDifficultyPromptDirective('beginner', 'concepts');
  const advancedConcepts = buildDifficultyPromptDirective('advanced', 'concepts');
  assert.match(beginnerConcepts, /BEGINNER/i);
  assert.match(advancedConcepts, /ADVANCED/i);
  assert.notEqual(beginnerConcepts, advancedConcepts);
});

test('getDifficultyLevelOption returns matching metadata for valid and fallback inputs', () => {
  assert.equal(getDifficultyLevelOption('advanced').label, 'Advanced');
  assert.equal(getDifficultyLevelOption('beginner').tagline, 'Simple & Fast to Film');
  assert.equal(getDifficultyLevelOption(undefined).key, 'intermediate');
});
