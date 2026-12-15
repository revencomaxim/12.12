import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  applyPreferenceProposalsToSnapshot,
  detectDurablePreferenceProposals,
  extractAndStripPreferenceProposalBlock,
  isAffirmativePreferenceConfirmation,
  normalizePreferenceProposal,
  removePreferenceFromSnapshot,
  type ProfileBrainPreferencesSnapshot,
} from '../../server/brainPreferences.ts';
import {
  buildBrainContext,
  compileBrainPromptBlock,
} from '../../server/creatorBrain.ts';
import {
  createProfileRecord,
  hydrateCreatorProfileRecord,
  hydrateProfileCollection,
  switchActiveProfile,
  updateProfileInCollection,
} from './creatorProfiles.ts';
import { createEmptyCreatorMemoryStore } from './creatorMemoryUtils.ts';

function makeEmptySnapshot(): ProfileBrainPreferencesSnapshot {
  return {
    tabooWords: [],
    dislikedFormats: [],
    dislikedStyles: [],
    dislikedArchetypes: [],
    creatorMemoryRules: [],
    creatorMemory: createEmptyCreatorMemoryStore(),
  };
}

describe('Set 4: Conversational Creator Brain Learning (Confirm-to-Save)', () => {
  it('normalizes canonical Set 1 dislikes and falls back to memory_rule for unmapped styles', () => {
    const fmt = normalizePreferenceProposal({
      category: 'disliked_format',
      value: 'talking_head',
    });
    assert.ok(fmt);
    assert.equal(fmt.category, 'disliked_format');
    assert.equal(fmt.value, 'talking_head');
    assert.equal(fmt.displayLabel, 'Talking Head');

    const style = normalizePreferenceProposal({
      category: 'disliked_style',
      value: 'fast_cut_retention',
    });
    assert.ok(style);
    assert.equal(style.category, 'disliked_style');
    assert.equal(style.value, 'fast_cut_retention');
    assert.equal(style.displayLabel, 'Fast-Cut Retention Edit');

    const arch = normalizePreferenceProposal({
      category: 'disliked_archetype',
      value: 'myth_busting',
    });
    assert.ok(arch);
    assert.equal(arch.category, 'disliked_archetype');
    assert.equal(arch.value, 'myth_busting');
    assert.equal(arch.displayLabel, 'Myth-Busting / Hot Take');

    const unmapped = normalizePreferenceProposal({
      category: 'disliked_style',
      value: 'hyper-caffeinated neon captions',
    });
    assert.ok(unmapped);
    assert.equal(unmapped.category, 'memory_rule');
    assert.match(unmapped.value, /Avoid editing style: hyper-caffeinated neon captions/i);
  });

  it('detects durable preferences & dislikes while ignoring one-off edits, diagnostic queries, and already-saved items', () => {
    // Anti-spam: one-off local edits must NOT trigger proposals
    assert.deepEqual(detectDurablePreferenceProposals('Make sentence 2 shorter please'), []);
    assert.deepEqual(detectDurablePreferenceProposals('Change this topic to coffee'), []);
    assert.deepEqual(detectDurablePreferenceProposals('What are my saved taboo words?'), []);

    // Durable preferences detected cleanly
    const multi = detectDurablePreferenceProposals(
      "Never use the word 'hustle'. I also hate myth-busting hooks and I don't like fast-cut edits."
    );
    assert.equal(multi.length, 3);
    assert.ok(multi.some((p) => p.category === 'taboo_word' && p.value.toLowerCase() === 'hustle'));
    assert.ok(multi.some((p) => p.category === 'disliked_style' && p.value === 'fast_cut_retention'));
    assert.ok(multi.some((p) => p.category === 'disliked_archetype' && p.value === 'myth_busting'));

    // Already-saved items are skipped
    const filtered = detectDurablePreferenceProposals(
      "Never use the word 'hustle' and I hate talking head scripts.",
      { tabooWords: ['hustle'], dislikedFormats: ['talking_head'] }
    );
    assert.deepEqual(filtered, []);
  });

  it('strips hidden proposal blocks cleanly with zero JSON or taxonomy ID leakage in prose', () => {
    const raw = `Got it — I'll skip fast-cut edits and never use "hustle". Want me to save those to your Creator Brain?

<brain_preference_proposals>[{"category":"disliked_style","value":"fast_cut_retention","displayLabel":"Fast-Cut Retention Edit"},{"category":"taboo_word","value":"hustle","displayLabel":"Avoid word: hustle"}]</brain_preference_proposals>`;

    const { cleanText, proposals } = extractAndStripPreferenceProposalBlock(raw);
    assert.ok(!cleanText.includes('<brain_preference_proposals>'));
    assert.ok(!cleanText.includes('fast_cut_retention'));
    assert.ok(!cleanText.includes('[{'));
    assert.equal(proposals.length, 2);
    assert.equal(proposals[0].category, 'disliked_style');
    assert.equal(proposals[1].category, 'taboo_word');
  });

  it('recognizes explicit affirmative confirmation and rejects negatives', () => {
    const pending = [
      { id: 'pref_1', category: 'taboo_word', value: 'hustle', displayLabel: 'Avoid word: "hustle"' },
    ];
    assert.equal(isAffirmativePreferenceConfirmation('Yes, save it', pending), true);
    assert.equal(isAffirmativePreferenceConfirmation('save to brain', pending), true);
    assert.equal(isAffirmativePreferenceConfirmation('Sure, please save that to my brain!', pending), true);
    assert.equal(isAffirmativePreferenceConfirmation('No thanks, skip it', pending), false);
    assert.equal(isAffirmativePreferenceConfirmation("Don't save it", pending), false);
    assert.equal(isAffirmativePreferenceConfirmation('Yes, save it', []), false);
  });

  it('commits up to 5 proposals with dedupe and removes individual preferences cleanly on Undo/Delete', () => {
    const base = makeEmptySnapshot();
    const { savedCount, appliedProposals, updatedPreferences } = applyPreferenceProposalsToSnapshot(
      base,
      [
        { category: 'taboo_word', value: 'hustle', displayLabel: 'Avoid word: "hustle"' },
        { category: 'taboo_word', value: 'HUSTLE', displayLabel: 'Duplicate' },
        { category: 'disliked_format', value: 'talking_head', displayLabel: 'Talking Head' },
        { category: 'disliked_style', value: 'fast_cut_retention', displayLabel: 'Fast-Cut Retention Edit' },
        { category: 'disliked_archetype', value: 'myth_busting', displayLabel: 'Myth-Busting / Hot Take' },
        { category: 'memory_rule', value: 'Always open with calm ambient sound', displayLabel: 'Always open with calm ambient sound' },
      ]
    );
    assert.equal(savedCount, 5);
    assert.equal(appliedProposals.length, 5);
    assert.deepEqual(updatedPreferences.tabooWords, ['hustle']);
    assert.deepEqual(updatedPreferences.dislikedFormats, ['talking_head']);
    assert.deepEqual(updatedPreferences.dislikedStyles, ['fast_cut_retention']);
    assert.deepEqual(updatedPreferences.dislikedArchetypes, ['myth_busting']);
    assert.ok(updatedPreferences.creatorMemoryRules.includes('Always open with calm ambient sound'));

    const afterRemoveStyle = removePreferenceFromSnapshot(
      updatedPreferences,
      'disliked_style',
      'fast_cut_retention'
    );
    assert.deepEqual(afterRemoveStyle.dislikedStyles, []);
    assert.deepEqual(afterRemoveStyle.dislikedFormats, ['talking_head']);

    const afterRemoveTaboo = removePreferenceFromSnapshot(afterRemoveStyle, 'taboo_word', 'hustle');
    assert.deepEqual(afterRemoveTaboo.tabooWords, []);
  });

  it('compiles LEARNED CREATOR DISLIKES in creatorBrain and honors single-generation manual taxonomy override', async () => {
    const ctx = await buildBrainContext({
      userId: '',
      profileId: 'prof-test-dislikes',
      taskType: 'script_studio',
      creatorDna: {
        brandName: 'Alex Studio',
        primaryNiche: 'Coffee Brewing',
        audience: 'Home baristas',
        toneOfVoice: 'Calm editorial',
        contentOutputLanguage: 'English',
        wpm: 145,
        tabooWords: ['hustle'],
        dislikedFormats: ['talking_head'],
        dislikedStyles: ['fast_cut_retention'],
        dislikedArchetypes: ['myth_busting'],
      },
      taxonomySelection: {
        formatId: 'talking_head',
      },
    });

    const promptBlock = compileBrainPromptBlock(ctx);
    assert.match(promptBlock, /LEARNED CREATOR DISLIKES \(AVOID UNLESS EXPLICITLY OVERRIDDEN\):/);
    assert.match(promptBlock, /Avoid these video formats: Talking Head/);
    assert.match(promptBlock, /Avoid these editing styles: Fast-Cut Retention Edit/);
    assert.match(promptBlock, /Avoid these content archetypes: Myth-Busting \/ Hot Take/);
    assert.match(promptBlock, /SINGLE-GENERATION OVERRIDE ACTIVE:.*Talking Head/);
  });

  it('strictly isolates learned dislikes across Creator Profiles on switch', () => {
    const initial = hydrateProfileCollection(null, { creatorProfile: null, activeBrand: null });
    const profileAId = initial.activeProfileId;

    const withAUpdated = updateProfileInCollection(initial, profileAId, (rec) => ({
      ...rec,
      dislikedFormats: ['talking_head'],
      dislikedStyles: ['fast_cut_retention'],
      personalization: {
        ...rec.personalization,
        identityVoice: {
          ...rec.personalization.identityVoice,
          tabooWords: ['hustle'],
        },
        aiWorkspace: {
          ...rec.personalization.aiWorkspace,
          dislikedFormats: ['talking_head'],
          dislikedStyles: ['fast_cut_retention'],
        },
      },
    }));

    const { collection: twoProfiles, created: profileB } = createProfileRecord(
      withAUpdated,
      'Second Channel',
      { niche: 'Fitness' }
    );

    const switchedToB = switchActiveProfile(twoProfiles, profileB.id);
    const activeB = switchedToB.profiles.find((p) => p.id === switchedToB.activeProfileId)!;
    const hydratedB = hydrateCreatorProfileRecord(activeB, 2);
    assert.deepEqual(hydratedB.personalization.identityVoice.tabooWords, []);
    assert.deepEqual(hydratedB.personalization.aiWorkspace.dislikedFormats || [], []);
    assert.deepEqual(hydratedB.personalization.aiWorkspace.dislikedStyles || [], []);

    const switchedBackA = switchActiveProfile(switchedToB, profileAId);
    const activeA = switchedBackA.profiles.find((p) => p.id === switchedBackA.activeProfileId)!;
    const hydratedA = hydrateCreatorProfileRecord(activeA, 1);
    assert.deepEqual(hydratedA.personalization.identityVoice.tabooWords, ['hustle']);
    assert.deepEqual(hydratedA.personalization.aiWorkspace.dislikedFormats, ['talking_head']);
    assert.deepEqual(hydratedA.personalization.aiWorkspace.dislikedStyles, ['fast_cut_retention']);
  });
});
