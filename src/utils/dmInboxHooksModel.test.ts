import test from 'node:test';
import assert from 'node:assert/strict';
import type { ScriptBlueprint } from '../types/script';
import type { DmInboxItem } from '../components/InstagramDmInboxView';
import {
  buildConceptFromReusableHook,
  buildDmGrowthCommandPresets,
  buildReusableHooksAndIdeas,
  computeDmInboxSummaryMetrics,
  DM_REPLY_AUTOMATION_TEMPLATES,
  filterDmInboxItems,
  filterReusableHooks,
} from './dmInboxHooksModel';

function makeDmItem(overrides: Partial<DmInboxItem> & { id: string }): DmInboxItem {
  return {
    user_id: 'u1',
    igsid: 'ig1',
    mid: 'm1',
    media_type: 'ig_reel',
    source_url: 'https://instagram.com/reel/abc',
    sender_note: null,
    command_mode: 'default',
    status: 'ready',
    error_message: null,
    blueprint_summary_json: {
      formatDetected: 'talking_head',
      hookMechanic: 'Contrarian opener',
      pacingNotes: 'Fast 2s cuts',
      lightingAndFraming: 'Soft key',
      whyItWorked: 'Strong retention loop',
    },
    tailored_concepts_json: [],
    bot_reply_preview: null,
    is_simulated: false,
    archived: false,
    created_at: '2026-12-18T12:00:00.000Z',
    ...overrides,
  };
}

function makeWinningScript(id: string, title: string, hook: string): ScriptBlueprint {
  return {
    id,
    dayNumber: 1,
    seriesTotal: 1,
    title,
    subtitle: '',
    category: 'Growth',
    targetLength: '40s',
    goal: 'Reach',
    productionFormat: 'talking_head',
    studioSetup: { framingAndLighting: 'Soft key', bRollNeeded: 'None' },
    timeline: [
      {
        id: `${id}-b1`,
        timeSegment: '0-3s',
        section: 'Hook',
        visualCue: 'Direct camera',
        onScreenText: '',
        spokenScript: hook,
      },
    ],
    caption: '',
    createdAt: '2026-12-18T10:00:00.000Z',
    updatedAt: '2026-12-18T10:00:00.000Z',
    performanceLog: {
      outcome: 'banger',
      views: 52000,
      saves: 1400,
      lesson: 'Sharp opener doubled watch time',
      loggedAt: '2026-12-18T11:00:00.000Z',
    },
  };
}

test('buildReusableHooksAndIdeas unifies winning scripts, DM patterns, DM hooks, and vault hooks without duplicates', () => {
  const dm = makeDmItem({
    id: 'dm1',
    command_mode: 'hook',
    extracted_hook_template_json: {
      template: 'Stop doing [MISTAKE] if you want [RESULT].',
      category: 'Mistake-Fix & Negative Frame',
      formats: ['talking_head'],
      psychologyTag: 'Loss Aversion',
    },
    adapted_hooks_json: [
      'Stop cutting your hooks at 4 seconds if you want saves.',
      'Stop cutting your hooks at 4 seconds if you want saves.', // duplicate filtered out
    ],
  });

  const unified = buildReusableHooksAndIdeas({
    dmItems: [dm],
    scripts: [makeWinningScript('s1', 'Breakout Opener', 'Unpopular opinion: batch filming kills energy.')],
    customVaultHooks: [
      {
        id: 'c1',
        category: 'Curiosity Gap & Open Loop',
        template: 'Watch what changes when you flip your first 3 seconds.',
        formats: ['talking_head'],
        psychologyTag: 'Open Loop',
        isCustom: true,
      },
    ],
  });

  assert.equal(unified.length, 4);
  assert.equal(unified[0].source, 'winning_script');
  assert.equal(unified[0].metricLabel, '52K views · 1.4K saves');
  assert.equal(unified[1].source, 'dm_pattern');
  assert.equal(unified[2].source, 'dm_hook');
  assert.equal(unified[3].source, 'custom');
});

test('filterDmInboxItems and filterReusableHooks search accurately and float pinned hooks first', () => {
  const items = [
    makeDmItem({ id: 'a', command_mode: 'hook', sender_note: 'great fitness hook' }),
    makeDmItem({ id: 'b', command_mode: 'lighting', sender_note: 'moody window setup' }),
  ];

  assert.equal(filterDmInboxItems(items, { modeFilter: 'hook' }).length, 1);
  assert.equal(filterDmInboxItems(items, { query: 'moody' })[0].id, 'b');

  const hooks = buildReusableHooksAndIdeas({
    dmItems: items,
    scripts: [makeWinningScript('s1', 'Top Winner', 'I tested 10 lighting angles last week.')],
  });
  const hookList = [
    ...hooks,
    {
      id: 'extra-1',
      text: 'Pinned favorite hook line for Reels.',
      title: 'Fav',
      source: 'custom' as const,
      sourceLabel: 'Saved Custom',
      category: 'Test',
      productionFormat: 'talking_head' as const,
    },
  ];
  const filtered = filterReusableHooks(hookList, { pinnedIds: ['extra-1'], sourceFilter: 'all' });
  assert.equal(filtered[0].id, 'extra-1');
  assert.equal(filterReusableHooks(hookList, { sourceFilter: 'winning' }).length, 1);
  assert.equal(filterReusableHooks(hookList, { query: 'favorite' })[0].id, 'extra-1');
});

test('buildConceptFromReusableHook, summary metrics, and DM growth presets return complete data', () => {
  const concept = buildConceptFromReusableHook({
    id: 'h1',
    text: 'Never open a Reel with hey guys.',
    title: 'Cut filler intros',
    source: 'dm_hook',
    sourceLabel: 'DM Adapted',
    category: 'Hook Mode',
    productionFormat: 'talking_head',
  });
  assert.equal(concept.hook, 'Never open a Reel with hey guys.');
  assert.equal(concept.beats.length, 4);

  const metrics = computeDmInboxSummaryMetrics({
    dmItems: [makeDmItem({ id: 'd1' }), makeDmItem({ id: 'd2', status: 'processing' })],
    reusableHooks: [
      {
        id: 'w1',
        text: 'Winner hook text',
        title: 'Winner',
        source: 'winning_script',
        sourceLabel: 'Breakout Hook',
        category: 'Contrarian Take',
        productionFormat: 'talking_head',
      },
    ],
    pinnedIds: ['w1'],
  });
  assert.equal(metrics.totalDmItems, 2);
  assert.equal(metrics.readyDmCount, 1);
  assert.equal(metrics.processingDmCount, 1);
  assert.equal(metrics.winningHooksCount, 1);
  assert.equal(metrics.pinnedCount, 1);

  assert.equal(buildDmGrowthCommandPresets('youtumaxapp').length, 4);
  assert.ok(DM_REPLY_AUTOMATION_TEMPLATES.length >= 4);
});
