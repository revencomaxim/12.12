import test from 'node:test';
import assert from 'node:assert/strict';
import {
  computeGenerationProgressPct,
  computeGenerationStepIndex,
  computeGenerationStepIndexFromProgress,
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
    assert.equal(config.steps[0].minProgressPct, 0);
    for (let i = 1; i < config.steps.length; i += 1) {
      assert.ok(
        config.steps[i].startsAtMs > config.steps[i - 1].startsAtMs,
        `Steps for ${kind} must have strictly increasing startsAtMs`
      );
      assert.ok(
        config.steps[i].minProgressPct > config.steps[i - 1].minProgressPct,
        `Steps for ${kind} must have strictly increasing minProgressPct`
      );
    }
  }
});

test('computeGenerationStepIndexFromProgress maps smooth asymptotic progress across Steps 1..4', () => {
  const steps = GENERATION_FLOWS.brief_concepts.steps;
  assert.equal(computeGenerationStepIndexFromProgress(0, steps), 0);
  assert.equal(computeGenerationStepIndexFromProgress(17, steps), 0);
  assert.equal(computeGenerationStepIndexFromProgress(18, steps), 1);
  assert.equal(computeGenerationStepIndexFromProgress(47, steps), 1);
  assert.equal(computeGenerationStepIndexFromProgress(48, steps), 2);
  assert.equal(computeGenerationStepIndexFromProgress(77, steps), 2);
  assert.equal(computeGenerationStepIndexFromProgress(78, steps), 3);
  assert.equal(computeGenerationStepIndexFromProgress(93, steps), 3);
  // Long wait (> 22s) smoothly settles on final step
  assert.equal(computeGenerationStepIndexFromProgress(70, steps, 23_000), 3);

  // Elapsed-ms helper stays aligned
  assert.equal(computeGenerationStepIndex(-500, steps), 0);
  assert.equal(computeGenerationStepIndex(0, steps), 0);
  assert.equal(computeGenerationStepIndex(3000, steps), 1);
  assert.equal(computeGenerationStepIndex(10200, steps), 2);
  assert.equal(computeGenerationStepIndex(25500, steps), 3);
});

test('computeGenerationProgressPct follows smooth latency-calibrated asymptotic curve (tau=14s, <=25% at 3s, 65-75% at 18s, cap 93%, 100% only on completion)', () => {
  const tauMs = GENERATION_FLOWS.brief_concepts.estimatedTotalMs; // 14_000
  const p0 = computeGenerationProgressPct(0, tauMs);
  const p3 = computeGenerationProgressPct(3_000, tauMs);
  const p10 = computeGenerationProgressPct(10_000, tauMs);
  const p18 = computeGenerationProgressPct(18_000, tauMs);
  const p60 = computeGenerationProgressPct(60_000, tauMs);
  const p120 = computeGenerationProgressPct(120_000, tauMs);
  const pDone = computeGenerationProgressPct(5_000, tauMs, { completed: true });

  assert.equal(p0, 0);
  assert.ok(p3 > 0 && p3 <= 25, `At t=3s progress must be <= 25% (not front-loaded), got ${p3}%`);
  assert.ok(p18 >= 65 && p18 <= 75, `At t=18s progress must be 65-75%, got ${p18}%`);
  assert.ok(p3 > p0 && p10 > p3 && p18 > p10 && p60 >= p18, 'Progress must increase monotonically');
  assert.ok(p60 <= 93 && p120 <= 93, `In-flight progress must never exceed 93%, got ${p120}%`);
  assert.equal(pDone, 100, 'Progress must snap to 100% only when completed');
});

test('formatGenerationElapsed formats elapsed ms cleanly to 1 decimal second', () => {
  assert.equal(formatGenerationElapsed(0), '0.0s');
  assert.equal(formatGenerationElapsed(1460), '1.5s');
  assert.equal(formatGenerationElapsed(12340), '12.3s');
  assert.equal(formatGenerationElapsed(-100), '0.0s');
});

test('Sprint B — express_adapt uses realistic 26s curve and 28s calm long-wait threshold', () => {
  const cfg = getGenerationFlowConfig('express_adapt');
  assert.equal(cfg.estimatedTotalMs, 26_000);
  assert.equal(cfg.longWaitThresholdMs, 28_000);
  assert.equal(cfg.steps.length, 4);
  assert.equal(cfg.steps[3].longWaitDetail, 'Polishing beats & pacing check...');

  // Progress stays realistic across real LLM latency (never stuck early at 93% by 15s)
  const p5 = computeGenerationProgressPct(5_000, cfg.estimatedTotalMs);
  const p15 = computeGenerationProgressPct(15_000, cfg.estimatedTotalMs);
  const p28 = computeGenerationProgressPct(28_000, cfg.estimatedTotalMs);
  assert.ok(p5 >= 12 && p5 <= 22, `Expected 12-22% at 5s, got ${p5}%`);
  assert.ok(p15 >= 36 && p15 <= 48, `Expected 36-48% at 15s, got ${p15}%`);
  assert.ok(p28 >= 56 && p28 <= 68, `Expected 56-68% at 28s, got ${p28}%`);

  // Uses per-flow 28s long-wait threshold instead of global 22s
  assert.notEqual(
    computeGenerationStepIndexFromProgress(50, cfg.steps, 23_000, cfg.longWaitThresholdMs),
    3,
    'Should not jump prematurely to Step 4 at 23s when express_adapt threshold is 28s'
  );
  assert.equal(
    computeGenerationStepIndexFromProgress(50, cfg.steps, 29_000, cfg.longWaitThresholdMs),
    3,
    'Should advance cleanly to Step 4 past 28s'
  );
});
