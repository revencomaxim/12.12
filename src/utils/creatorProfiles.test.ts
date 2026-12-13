import test from 'node:test';
import assert from 'node:assert/strict';
import {
  createProfileRecord,
  deleteProfileRecord,
  duplicateProfileRecord,
  extractDmPersonalizationSlice,
  getActiveCreatorProfile,
  getDefaultCtaItem,
  hydratePersonalization,
  hydrateProfileCollection,
  mapGearFormatToProductionFormat,
  mapIgListFormatToCaptionStyle,
  renameProfileRecord,
  sanitizeTabooWords,
  switchActiveProfile,
} from './creatorProfiles.ts';
import { DEFAULT_CREATOR_PERSONALIZATION } from '../types/creatorPersonalization.ts';

test('legacy single-profile migration preserves existing Brand DNA, helper name, voice, and cameraGear with zero data loss', () => {
  const collection = hydrateProfileCollection(null, {
    creatorProfile: {
      instagramHandle: '@revencofilms',
      niche: 'Filmmaking & Color',
      personalHelperName: 'Poppy',
      brandIdentity: {
        brandName: 'Revenco Film Lab',
        positioning: 'Solo cinema techniques in 40 seconds.',
        visualVibe: 'Warm tungsten rim light',
        targetAudience: 'Solo creators',
        coreOffers: 'Color LUT Pack',
        toneOfVoice: 'Direct, zero fluff',
      },
    },
    cameraGear: 'Sony FX3 · 24mm f/1.4 GM',
  });

  assert.equal(collection.profiles.length, 1);
  const p1 = getActiveCreatorProfile(collection);
  assert.ok(p1);
  assert.equal(p1.name, 'Revenco Film Lab');
  assert.equal(p1.instagramHandle, '@revencofilms');
  assert.equal(p1.personalHelperName, 'Poppy');
  assert.equal(p1.brandIdentity.positioning, 'Solo cinema techniques in 40 seconds.');
  assert.equal(p1.personalization.gearFormat.cameraBody, 'Sony FX3 · 24mm f/1.4 GM');
  assert.equal(p1.personalization.visualKit.watermarkHandle, '@revencofilms');
  assert.equal(p1.personalization.identityVoice.contentOutputLanguage, 'English');
});

test('multi-profile create, switch, duplicate, rename, and non-empty delete guard work without clobbering', () => {
  const initial = hydrateProfileCollection(null, {
    creatorProfile: {
      instagramHandle: '@alpha',
      brandIdentity: {
        brandName: 'Alpha Brand',
        positioning: 'Alpha pos',
        visualVibe: '',
        targetAudience: '',
        coreOffers: '',
        toneOfVoice: '',
      },
    },
  });

  // Cannot delete last remaining profile
  const failDelete = deleteProfileRecord(initial, initial.activeProfileId);
  assert.equal(failDelete.deleted, false);
  assert.equal(failDelete.collection.profiles.length, 1);

  // Create second profile
  const { collection: withTwo, created: beta } = createProfileRecord(initial, 'Beta Fitness', {
    niche: 'Hypertrophy & Mobility',
    instagramHandle: 'betafit',
  });
  assert.equal(withTwo.profiles.length, 2);
  assert.equal(withTwo.activeProfileId, beta.id);
  assert.equal(beta.instagramHandle, '@betafit');

  // Original Alpha remained untouched
  const alphaBack = withTwo.profiles.find((p) => p.name === 'Alpha Brand');
  assert.ok(alphaBack);
  assert.equal(alphaBack.brandIdentity.positioning, 'Alpha pos');

  // Switch back to Alpha and duplicate it
  const switched = switchActiveProfile(withTwo, alphaBack.id);
  assert.equal(switched.activeProfileId, alphaBack.id);

  const { collection: withThree, created: dup } = duplicateProfileRecord(
    switched,
    alphaBack.id,
    'Alpha German'
  );
  assert.ok(dup);
  assert.equal(withThree.profiles.length, 3);
  assert.equal(dup.brandIdentity.positioning, 'Alpha pos');

  // Rename duplicated profile
  const renamed = renameProfileRecord(withThree, dup.id, 'Alpha DE');
  assert.equal(renamed.profiles.find((p) => p.id === dup.id)?.name, 'Alpha DE');

  // Delete duplicated profile cleanly
  const afterDel = deleteProfileRecord(renamed, dup.id);
  assert.equal(afterDel.deleted, true);
  assert.equal(afterDel.collection.profiles.length, 2);
  assert.ok(afterDel.collection.profiles.some((p) => p.id === afterDel.collection.activeProfileId));
});

test('personalization normalization enforces bounds, activePlatforms non-empty, font ID fallback, and taboo dedupe', () => {
  const normalized = hydratePersonalization({
    identityVoice: {
      tabooWords: ['  Crush it ', 'CRUSH IT', 'hack', '', 'Hack', 'unlock'],
      savedCtas: [
        { id: 'c1', label: 'Lead Magnet', text: 'Comment GUIDE for the PDF', type: 'dm_keyword', isDefault: true },
        { id: 'c2', label: 'Subscribe', text: 'Follow for weekly breakdowns', type: 'follow', isDefault: true },
      ],
      contentOutputLanguage: 'German',
    },
    gearFormat: {
      speakingPaceWpm: 180,
      defaultRuntimeSec: 50,
      editingSoftware: 'Premiere Pro',
      defaultAudioFormat: 'm4a',
      primaryFormat: 'vo_broll',
    },
    visualKit: {
      primaryAccentHex: '22d3ee',
      secondaryAccentHex: 'invalid-hex',
      fontPairingId: 'nonexistent-font-id',
      defaultAspectRatio: '3:4',
      defaultSlideCount: 9,
      scrimIntensity: 'deep',
    },
    channelsRhythm: {
      activePlatforms: [], // must fall back to non-empty default
      weeklyPostingGoal: 99,
      defaultPostingTime: '9:5',
      igListFormat: 'steps',
    },
  });

  assert.deepEqual(normalized.identityVoice.tabooWords, ['Crush it', 'hack', 'unlock']);
  assert.equal(normalized.identityVoice.contentOutputLanguage, 'German');
  assert.equal(getDefaultCtaItem({ ...DEFAULT_CREATOR_PERSONALIZATION, identityVoice: normalized.identityVoice })?.id, 'c1');

  assert.equal(normalized.gearFormat.speakingPaceWpm, 175);
  assert.equal(normalized.gearFormat.defaultRuntimeSec, 45);
  assert.equal(normalized.gearFormat.editingSoftware, 'Premiere Pro');
  assert.equal(normalized.gearFormat.defaultAudioFormat, 'm4a');
  assert.equal(mapGearFormatToProductionFormat(normalized.gearFormat.primaryFormat), 'voiceover_broll');

  assert.equal(normalized.visualKit.primaryAccentHex, '#22D3EE');
  assert.equal(
    normalized.visualKit.secondaryAccentHex,
    DEFAULT_CREATOR_PERSONALIZATION.visualKit.secondaryAccentHex
  );
  assert.equal(
    normalized.visualKit.fontPairingId,
    DEFAULT_CREATOR_PERSONALIZATION.visualKit.fontPairingId
  );
  assert.equal(normalized.visualKit.defaultAspectRatio, '3:4');
  assert.equal(normalized.visualKit.defaultSlideCount, 10);

  assert.ok(normalized.channelsRhythm.activePlatforms.length > 0);
  assert.equal(normalized.channelsRhythm.weeklyPostingGoal, 14);
  assert.equal(normalized.channelsRhythm.defaultPostingTime, '09:05');
  assert.equal(mapIgListFormatToCaptionStyle(normalized.channelsRhythm.igListFormat), 'numbered');

  const dmSlice = extractDmPersonalizationSlice(normalized);
  assert.equal(dmSlice.contentOutputLanguage, 'German');
  assert.equal(dmSlice.defaultCta, 'Comment GUIDE for the PDF');
});

test('sanitizeTabooWords deduplicates case-insensitively and caps cleanly', () => {
  const res = sanitizeTabooWords(['Synergy', 'synergy', 'SYNERGY', 'hustle', '   ']);
  assert.deepEqual(res, ['Synergy', 'hustle']);
});
