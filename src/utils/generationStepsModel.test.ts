import test from 'node:test';
import assert from 'node:assert/strict';
import {
  computeGenerationProgressPct,
  computeGenerationStepIndex,
  formatGenerationElapsed,
  GENERATION_FLOWS,
  getGenerationFlowConfig,
  type GenerationFlowKind,
} from './generationStepsModel.ts';

test('getGenerationFlowConfig returns valid multi-step flows for scripts and hooks', () => {
  const kinds: GenerationFlowKind[] = ['brief_concepts', 'full_script', 'viral_hooks'];
  for (const kind of kinds) {
    const config = getGenerationFlowConfig(kind);
    assert.equal(config.kind, kind);
    assert.ok(config.steps.length >= 3, `Expected at least 3 steps for ${kind}`);
    assert.equal(config.steps[0].startsAtMs, 0);
    for (let i = 1; i < config.steps.length; i += 1) {
      assert.ok(
        config.steps[i].startsAtMs > config.steps[i - 1].startsAtMs,
        `Steps for ${kind} must have strictly increasing startsAtMs`
      );
    }
  }
});

test('computeGenerationStepIndex advances accurately across step thresholds', () => {
  const steps = GENERATION_FLOWS.full_script.steps;
  assert.equal(computeGenerationStepIndex(-500, steps), 0);
  assert.equal(computeGenerationStepIndex(0, steps), 0);
  assert.equal(computeGenerationStepIndex(2599, steps), 0);
  assert.equal(computeGenerationStepIndex(2600, steps), 1);
  assert.equal(computeGenerationStepIndex(6000, steps), 2);
  assert.equal(computeGenerationStepIndex(9200, steps), 3);
  assert.equal(computeGenerationStepIndex(60000, steps), steps.length - 1);
});

test('computeGenerationProgressPct grows monotonically and caps below 100% while in flight', () => {
  const total = 10000;
  const p0 = computeGenerationProgressPct(0, total);
  const p2 = computeGenerationProgressPct(2500, total);
  const p5 = computeGenerationProgressPct(5000, total);
  const p10 = computeGenerationProgressPct(10000, total);
  const p60 = computeGenerationProgressPct(60000, total);

  assert.equal(p0, 8);
  assert.ok(p2 > p0 && p5 > p2 && p10 > p5, 'Progress must increase monotonically');
  assert.ok(p10 >= 75 && p10 <= 90, `Expected ~80% at estimated total, got ${p10}`);
  assert.ok(p60 <= 94, `Expected progress cap <= 94%, got ${p60}`);
});

test('formatGenerationElapsed formats elapsed ms cleanly to 1 decimal second', () => {
  assert.equal(formatGenerationElapsed(0), '0.0s');
  assert.equal(formatGenerationElapsed(1460), '1.5s');
  assert.equal(formatGenerationElapsed(12340), '12.3s');
  assert.equal(formatGenerationElapsed(-100), '0.0s');
});
