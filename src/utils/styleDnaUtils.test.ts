import test from 'node:test';
import assert from 'node:assert/strict';
import {
  BUILT_IN_STYLE_PROFILES,
  DEFAULT_STYLE_DNA,
} from '../data/referenceScripts';
import {
  ensureBuiltInStyleProfiles,
  filterCustomStyleProfiles,
  isBuiltInStyleId,
  isLegacyRemovedStyleProfile,
  normalizeActiveStyleId,
} from './styleDnaUtils';
import type { StyleDNA } from '../types/script';

test('BUILT_IN_STYLE_PROFILES keeps only the universal Creator Core base blueprint and excludes Candid Storytelling Style', () => {
  assert.equal(BUILT_IN_STYLE_PROFILES.length, 1);
  assert.equal(BUILT_IN_STYLE_PROFILES[0].id, DEFAULT_STYLE_DNA.id);
  assert.equal(
    BUILT_IN_STYLE_PROFILES.some(
      (p) => p.id === 'candid-storytelling-style' || /candid storytelling/i.test(p.name)
    ),
    false
  );
});

test('ensureBuiltInStyleProfiles strips legacy Candid Storytelling Style from cached storage while preserving user custom styles', () => {
  const customStyle: StyleDNA = {
    ...DEFAULT_STYLE_DNA,
    id: 'custom-user-style-1',
    name: 'Fast 3-Step Tutorial',
    sourceLabel: 'Custom Blueprint · Fast 3-Step Tutorial',
  };
  const legacyCandidPreset: StyleDNA = {
    ...DEFAULT_STYLE_DNA,
    id: 'candid-storytelling-style',
    name: 'Candid Storytelling Style',
    sourceLabel: 'Self-Documentary Storytelling Blueprint · Active Distraction & Observer Framing',
  };
  const legacyCloudCopy: StyleDNA = {
    ...DEFAULT_STYLE_DNA,
    id: 'cloud-copy-999',
    name: 'Candid Storytelling Style',
    sourceLabel: 'Self-Documentary Storytelling Blueprint',
  };
  const legacyNamedPreset: StyleDNA = {
    ...DEFAULT_STYLE_DNA,
    id: 'bennett-looper-style',
    name: 'Legacy Preset',
  };

  const hydrated = ensureBuiltInStyleProfiles([
    DEFAULT_STYLE_DNA,
    legacyCandidPreset,
    legacyCloudCopy,
    legacyNamedPreset,
    customStyle,
    customStyle,
  ]);

  assert.equal(hydrated.length, 2);
  assert.equal(hydrated[0].id, DEFAULT_STYLE_DNA.id);
  assert.equal(hydrated[1].id, customStyle.id);
  assert.equal(normalizeActiveStyleId('candid-storytelling-style'), DEFAULT_STYLE_DNA.id);
  assert.equal(normalizeActiveStyleId('bennett-looper-style'), DEFAULT_STYLE_DNA.id);
  assert.equal(normalizeActiveStyleId(customStyle.id), customStyle.id);
});

test('isBuiltInStyleId, isLegacyRemovedStyleProfile, and filterCustomStyleProfiles keep base and removed presets out of custom cloud styles', () => {
  assert.equal(isBuiltInStyleId(DEFAULT_STYLE_DNA.id), true);
  assert.equal(isBuiltInStyleId('candid-storytelling-style'), false);
  assert.equal(isBuiltInStyleId('custom-style-abc'), false);

  const removedById: StyleDNA = {
    ...DEFAULT_STYLE_DNA,
    id: 'candid-storytelling-style',
    name: 'Any Name',
  };
  const customStyle: StyleDNA = {
    ...DEFAULT_STYLE_DNA,
    id: 'custom-style-abc',
    name: 'My Custom Style',
  };

  assert.equal(isLegacyRemovedStyleProfile(removedById), true);
  assert.equal(isLegacyRemovedStyleProfile(customStyle), false);

  const filtered = filterCustomStyleProfiles([
    DEFAULT_STYLE_DNA,
    removedById,
    customStyle,
  ]);
  assert.deepEqual(
    filtered.map((s) => s.id),
    ['custom-style-abc']
  );
});
