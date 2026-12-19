import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildPersonalizedSevenDayPlan,
  buildSevenDayPlanPreviewSummary,
  resolveSevenDayConceptsForNiche,
} from './onboardingSevenDayPlan';

test('resolveSevenDayConceptsForNiche matches known niches and gracefully handles custom niches', () => {
  const fitness = resolveSevenDayConceptsForNiche('Fitness & Nutrition');
  assert.equal(fitness.concepts.length, 4);
  assert.match(fitness.concepts[0].hookTitle, /cardio|weights/i);

  const custom = resolveSevenDayConceptsForNiche('Ceramics & Pottery');
  assert.equal(custom.nicheLabel, 'Ceramics & Pottery');
  assert.equal(custom.concepts.length, 4);
  assert.match(custom.concepts[0].hookTitle, /Ceramics & Pottery/);
});

test('buildSevenDayPlanPreviewSummary returns 3 concise preview beats for onboarding', () => {
  const preview = buildSevenDayPlanPreviewSummary('AI & Tech');
  assert.equal(preview.length, 3);
  assert.ok(preview[0].dayLabel.includes('Day 1'));
  assert.ok(preview[0].hookTitle.length > 10);
});

test('buildPersonalizedSevenDayPlan produces week tasks and a linked Day 1 shoot-ready script', () => {
  const result = buildPersonalizedSevenDayPlan({
    niche: 'Filmmaking & Video',
    baseDate: new Date(2026, 4, 11), // Monday May 11, 2026
    weeklyPostTarget: 4,
  });

  assert.equal(result.weekDays.length, 7);
  assert.equal(result.concepts.length, 4);

  const postTasks = result.tasks.filter((t) => t.category === 'post');
  assert.equal(postTasks.length, 4);

  const linkedTasks = result.tasks.filter((t) => t.linkToStarterScript);
  assert.equal(linkedTasks.length, 2, 'Day 1 Film & Post tasks should both link to starterScript');

  assert.ok(result.starterScript.id.startsWith('script-7day-'));
  assert.equal(result.starterScript.timeline.length, 3);
  assert.equal(result.starterScript.category, 'Filmmaking & Video');
  assert.ok(result.starterScript.timeline[0].spokenScript.length > 10);
});
