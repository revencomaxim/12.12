import test from 'node:test';
import assert from 'node:assert/strict';
import {
  BUILT_IN_STYLE_PROFILES,
  CANDID_STORYTELLING_STYLE_DNA,
  DEFAULT_STYLE_DNA,
} from '../data/referenceScripts';
import {
  ensureBuiltInStyleProfiles,
  filterCustomStyleProfiles,
  isBuiltInStyleId,
  normalizeActiveStyleId,
} from './styleDnaUtils';
import type { StyleDNA } from '../types/script';

test('CANDID_STORYTELLING_STYLE_DNA encodes high-contrast moody aesthetic, quick rhythmic cuts, minimalist location framing, and 6-beat structure without creator names or gym brands', () => {
  assert.equal(CANDID_STORYTELLING_STYLE_DNA.id, 'candid-storytelling-style');
  assert.equal(CANDID_STORYTELLING_STYLE_DNA.name, 'Candid Storytelling Style');
  assert.equal(CANDID_STORYTELLING_STYLE_DNA.beatStructure.length, 6);
  assert.ok(CANDID_STORYTELLING_STYLE_DNA.signaturePhrases.length >= 4);
  assert.match(
    CANDID_STORYTELLING_STYLE_DNA.visualSignature,
    /high-contrast|matte charcoal|silhouette|monochrome/i
  );
  assert.match(CANDID_STORYTELLING_STYLE_DNA.pacingFormula, /quick rhythmic/i);
  assert.match(
    CANDID_STORYTELLING_STYLE_DNA.defaultFraming,
    /minimalist location-based|locked-off|off-axis|active distraction/i
  );
  const serialized = JSON.stringify(CANDID_STORYTELLING_STYLE_DNA);
  assert.equal(/basic[\s-]?fit|mcfit/i.test(serialized), false);
  assert.equal(/bennett|looper/i.test(serialized), false);
});

test('ensureBuiltInStyleProfiles upgrades legacy storage with Candid Storytelling Style and migrates older preset IDs cleanly', () => {
  const customStyle: StyleDNA = {
    ...DEFAULT_STYLE_DNA,
    id: 'custom-user-style-1',
    name: 'Custom Travel Doc Style',
    sourceLabel: 'Imported Google Doc',
  };
  const legacyNamedPreset: StyleDNA = {
    ...CANDID_STORYTELLING_STYLE_DNA,
    id: 'bennett-looper-style',
    name: 'Legacy Preset',
  };

  const hydrated = ensureBuiltInStyleProfiles([
    DEFAULT_STYLE_DNA,
    legacyNamedPreset,
    customStyle,
    customStyle,
  ]);

  assert.equal(hydrated.length, BUILT_IN_STYLE_PROFILES.length + 1);
  assert.equal(hydrated[0].id, DEFAULT_STYLE_DNA.id);
  assert.equal(hydrated[1].id, CANDID_STORYTELLING_STYLE_DNA.id);
  assert.equal(hydrated[2].id, customStyle.id);
  assert.equal(normalizeActiveStyleId('bennett-looper-style'), CANDID_STORYTELLING_STYLE_DNA.id);
});

test('isBuiltInStyleId and filterCustomStyleProfiles prevent built-in presets from being uploaded as custom cloud docs', () => {
  assert.equal(isBuiltInStyleId(DEFAULT_STYLE_DNA.id), true);
  assert.equal(isBuiltInStyleId(CANDID_STORYTELLING_STYLE_DNA.id), true);
  assert.equal(isBuiltInStyleId('bennett-looper-style'), true);
  assert.equal(isBuiltInStyleId('custom-style-abc'), false);

  const customStyle: StyleDNA = {
    ...DEFAULT_STYLE_DNA,
    id: 'custom-style-abc',
    name: 'My Custom Style',
  };

  const filtered = filterCustomStyleProfiles([
    DEFAULT_STYLE_DNA,
    CANDID_STORYTELLING_STYLE_DNA,
    customStyle,
  ]);
  assert.deepEqual(
    filtered.map((s) => s.id),
    ['custom-style-abc']
  );
});
