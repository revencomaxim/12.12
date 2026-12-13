import test from 'node:test';
import assert from 'node:assert/strict';
import { formatHookBankScriptMeta, getHookAdaptUiCopy } from './hookBankUtils';

test('getHookAdaptUiCopy returns Voice DNA copy when toggle is ON', () => {
  const initial = getHookAdaptUiCopy(true, false);
  assert.equal(initial.ctaLabel, 'Adapt with Voice DNA');
  assert.equal(initial.loadingLabel, 'Adapting with Voice DNA...');
  assert.match(initial.helperSubtitle, /Creator Voice DNA/i);

  const regen = getHookAdaptUiCopy(true, true);
  assert.equal(regen.ctaLabel, 'Regenerate with Voice DNA');
  assert.equal(regen.loadingLabel, 'Adapting with Voice DNA...');
});

test('getHookAdaptUiCopy removes all Voice DNA wording from CTA and loading state when toggle is OFF', () => {
  const initial = getHookAdaptUiCopy(false, false);
  assert.equal(initial.ctaLabel, 'Generate Hooks');
  assert.equal(initial.loadingLabel, 'Generating Hooks...');
  assert.equal(/voice dna/i.test(initial.ctaLabel), false);
  assert.equal(/voice dna/i.test(initial.loadingLabel), false);
  assert.match(initial.helperSubtitle, /without Creator Voice DNA/i);

  const regen = getHookAdaptUiCopy(false, true);
  assert.equal(regen.ctaLabel, 'Regenerate Hooks');
  assert.equal(regen.loadingLabel, 'Generating Hooks...');
});

test('formatHookBankScriptMeta produces clean readable title and Episode Goal without bracketed template boilerplate', () => {
  const meta = formatHookBankScriptMeta({
    subject: 'One-light moody gym framing with negative fill',
    hookText: 'VISUAL: Locked 35mm doorway frame · ON-SCREEN: "ONE LIGHT"',
    styleLabel: 'Sharp Direct',
    category: 'Speed-Teach & Compressed Value',
  });

  assert.equal(meta.title, 'One-light moody gym framing with negative fill — Sharp Direct');
  assert.equal(meta.goal.includes('['), false);
  assert.equal(meta.goal.includes(']'), false);
  assert.equal(/Adapted from Vault Hook Bank/i.test(meta.goal), false);
  assert.match(meta.goal, /one-light moody gym framing/i);
});
