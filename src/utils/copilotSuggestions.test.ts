import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildAdaptiveCopilotSuggestions,
  buildAdaptiveQuickCommands,
  createFreshIdeaTabSnapshot,
  resolveCopilotSectionKey,
  type CopilotIdeaTabSnapshot,
} from './copilotSuggestions';
import {
  buildFullWorkspaceContextSnapshot,
  normalizeCopilotWorkspaceActions,
} from './aiBoardUtils';
import { createDefaultOtterCrewBrand, createStarterOtterCrewBoard } from '../data/aiBoardTemplates';

test('resolveCopilotSectionKey distinguishes every workspace tab and Strategy Boards / Script Studio sub-section', () => {
  const cases: Array<[string, string]> = [
    ['Today HQ', 'home'],
    ['Brainstorm · Raw Sparks', 'brainstorm'],
    ['Quick Notes', 'notes'],
    ['Script Studio · Editor (S-Log3 Reel)', 'script-editor'],
    ['Script Studio · Pipeline', 'script-pipeline'],
    ['Script Studio · Overview', 'script-overview'],
    ['Carousel Studio', 'carousel'],
    ['Storyboard Studio', 'storyboard'],
    ['Scene Director', 'scenes'],
    ['Director Tools', 'director'],
    ['Sound & Music Lab', 'sound'],
    ['Video & Script Analyzer', 'analyzer'],
    ['Library · Vault', 'library'],
    ['Strategy Boards · Active Board (Main)', 'canvas'],
    ['Strategy Boards · Boards (4)', 'boards'],
    ['Strategy Boards · All Boards (4)', 'boards'],
    ['Strategy Boards · Video Radar', 'videos'],
    ['Strategy Boards · Daily IG Pulse', 'ig-pulse'],
    ['Strategy Boards · Swipe Vault', 'vault'],
    ['Strategy Boards · Content Studio', 'studio'],
    ['Strategy Boards · Templates', 'templates'],
    ['Strategy Boards · Brands & Voice DNA', 'brands'],
    ['Strategy Boards · Prompts Library', 'prompts'],
    ['Strategy Boards · Recently Deleted', 'deleted'],
  ];

  for (const [label, expected] of cases) {
    assert.equal(resolveCopilotSectionKey(label), expected, `Expected "${label}" -> "${expected}"`);
  }
});

test('Copilot generates distinct contextual suggestions and quick commands across every sub-section', () => {
  const brandName = 'Revenco Film';
  const videoRadarCards = buildAdaptiveCopilotSuggestions('Strategy Boards · Video Radar', null, brandName);
  const vaultCards = buildAdaptiveCopilotSuggestions('Strategy Boards · Swipe Vault', null, brandName);
  const studioCards = buildAdaptiveCopilotSuggestions('Strategy Boards · Content Studio', null, brandName);
  const templateCards = buildAdaptiveCopilotSuggestions('Strategy Boards · Templates', null, brandName);
  const brandCards = buildAdaptiveCopilotSuggestions('Strategy Boards · Brands & Voice DNA', null, brandName);
  const scriptCards = buildAdaptiveCopilotSuggestions('Script Studio · Editor (S-Log3 Reel)', null, brandName);
  const notesCards = buildAdaptiveCopilotSuggestions('Quick Notes', null, brandName);
  const brainstormCards = buildAdaptiveCopilotSuggestions('Brainstorm', null, brandName);
  const homeCards = buildAdaptiveCopilotSuggestions('Today HQ', null, brandName);

  for (const list of [
    videoRadarCards,
    vaultCards,
    studioCards,
    templateCards,
    brandCards,
    scriptCards,
    notesCards,
    brainstormCards,
    homeCards,
  ]) {
    assert.ok(list.length >= 3);
  }

  assert.notEqual(videoRadarCards[0].title, vaultCards[0].title);
  assert.notEqual(vaultCards[0].title, studioCards[0].title);
  assert.notEqual(studioCards[0].title, templateCards[0].title);
  assert.notEqual(templateCards[0].title, brandCards[0].title);
  assert.notEqual(scriptCards[0].title, notesCards[0].title);
  assert.notEqual(brainstormCards[0].title, homeCards[0].title);

  const vaultCommands = buildAdaptiveQuickCommands('Strategy Boards · Swipe Vault', null, brandName);
  const boardsCommands = buildAdaptiveQuickCommands('Strategy Boards · All Boards', null, brandName);
  const studioCommands = buildAdaptiveQuickCommands('Strategy Boards · Content Studio', null, brandName);
  assert.ok(vaultCommands.some((c) => /vault/i.test(c.label) || /vault/i.test(c.prompt)));
  assert.ok(boardsCommands.some((c) => /board/i.test(c.label)));
  assert.ok(studioCommands.length >= 2);
});

test('createFreshIdeaTabSnapshot creates non-destructive fresh idea tabs without deleting or duplicating Contextual Ideas', () => {
  const activeViewLabel = 'Strategy Boards · Swipe Vault';
  const brandName = 'Revenco Film';
  const contextualCards = buildAdaptiveCopilotSuggestions(activeViewLabel, null, brandName, null, 0);
  const contextualIds = new Set(contextualCards.map((c) => c.id));

  const existing: CopilotIdeaTabSnapshot[] = [];
  const fresh1 = createFreshIdeaTabSnapshot({
    existingTabs: existing,
    activeViewLabel,
    selectedContext: null,
    brandName,
    creatorProfile: null,
    contextualCards,
  });
  assert.equal(fresh1.label, 'Fresh #1');
  assert.equal(fresh1.variantSeed, 1);
  assert.equal(fresh1.sectionLabel, activeViewLabel);
  assert.ok(fresh1.cards.length >= 3);
  assert.ok(
    fresh1.cards.some((card) => !contextualIds.has(card.id)),
    'Fresh #1 should introduce fresh ideas beyond Contextual Ideas'
  );

  const fresh2 = createFreshIdeaTabSnapshot({
    existingTabs: [fresh1],
    activeViewLabel,
    selectedContext: null,
    brandName,
    creatorProfile: null,
    contextualCards,
  });
  assert.equal(fresh2.label, 'Fresh #2');
  assert.equal(fresh2.variantSeed, 2);
  assert.notEqual(
    fresh1.cards.map((c) => c.id).join(','),
    fresh2.cards.map((c) => c.id).join(',')
  );

  // Fresh #3 must NOT collapse onto seed 0 (Contextual Ideas)
  const fresh3 = createFreshIdeaTabSnapshot({
    existingTabs: [fresh1, fresh2],
    activeViewLabel,
    selectedContext: null,
    brandName,
    creatorProfile: null,
    contextualCards,
  });
  assert.equal(fresh3.label, 'Fresh #3');
  assert.ok(
    fresh3.cards.some((card) => !contextualIds.has(card.id)),
    'Fresh #3 should not collapse onto Contextual Ideas'
  );

  // Contextual Ideas remain untouched
  const contextualAfter = buildAdaptiveCopilotSuggestions(activeViewLabel, null, brandName, null, 0);
  assert.deepEqual(
    contextualAfter.map((c) => c.id),
    contextualCards.map((c) => c.id)
  );
});

test('normalizeCopilotWorkspaceActions preserves vaultKind, sub-section navigation, and all workspace controller action types', () => {
  const normalized = normalizeCopilotWorkspaceActions([
    {
      type: 'save_to_vault',
      title: 'S-Log3 Highlight Roll-Off Hook',
      content: 'Stop crushing your highlights on Sony S-Log3.',
      vaultKind: 'hook',
      whyItWorks: 'Direct technical pain point in 2 seconds',
      tags: ['slog3', 'color'],
    },
    {
      type: 'create_studio_post',
      title: 'S-Log3 Carousel + Reel Launch',
      content: 'Caption copy here',
      platform: 'instagram',
      studioChannels: ['instagram', 'youtube'],
      scheduledDateKey: '2026-12-08',
    },
    {
      type: 'create_board_template',
      title: 'Commercial Gear Teardown',
      content: '3-group teardown structure',
      groupTitle: 'Hook Angles',
    },
    {
      type: 'create_brand_profile',
      title: 'Revenco Commercial',
      creatorHandle: '@revenco.film',
      niche: 'Commercial Filmmaking',
      voiceSummary: 'Direct, visual-first cinematographer.',
    },
    {
      type: 'navigate_view',
      targetView: 'boards',
      targetSubSection: 'vault',
      title: 'Open Swipe Vault',
    },
  ]);

  assert.equal(normalized.length, 5);
  assert.equal(normalized[0].type, 'save_to_vault');
  assert.equal(normalized[0].vaultKind, 'hook');
  assert.equal(normalized[1].type, 'create_studio_post');
  assert.deepEqual(normalized[1].studioChannels, ['instagram', 'youtube']);
  assert.equal(normalized[1].scheduledDateKey, '2026-12-08');
  assert.equal(normalized[2].type, 'create_board_template');
  assert.equal(normalized[2].groupTitle, 'Hook Angles');
  assert.equal(normalized[3].type, 'create_brand_profile');
  assert.equal(normalized[3].voiceSummary, 'Direct, visual-first cinematographer.');
  assert.equal(normalized[4].type, 'navigate_view');
  assert.equal(normalized[4].targetSubSection, 'vault');
});

test('buildFullWorkspaceContextSnapshot embeds Video Radar, IG Pulse Reels views, active script beats, and Brainstorm sessions', () => {
  const brand = createDefaultOtterCrewBrand();
  const board = createStarterOtterCrewBoard();

  const snapshot = buildFullWorkspaceContextSnapshot({
    boards: [board],
    activeBoardId: board.id,
    brands: [brand],
    activeBrandId: brand.id,
    vaultItems: [],
    ideaNotes: [
      {
        id: 'note-1',
        title: 'S-Log3 Highlight Trick',
        content: 'Expose +1.7 stops on Sony FX3 for cleaner shadows.',
        category: 'gear-edit',
      },
    ],
    carouselDecks: [],
    scripts: [
      {
        id: 'script-1',
        title: 'Day 23 S-Log3 Dynamic Range',
        subtitle: 'Sony FX3 Exposure',
        goal: 'Teach clean shadow retention in S-Log3',
        targetLength: '35s',
        productionStage: 'draft',
        timeline: [
          {
            id: 'b1',
            timeSegment: '0:00-0:04',
            section: 'Hook',
            spokenScript: 'Stop exposing S-Log3 at 0.0 MM.',
            visualCue: 'Split-screen gray log vs crisp grade',
            onScreenText: 'STOP EXPOSING AT 0.0',
          },
        ],
      } as any,
    ],
    activeScriptId: 'script-1',
    scoutedVideos: [
      {
        platform: 'instagram',
        title: 'Day 23: Unlock all your S-Log3 dynamic range',
        creatorHandle: '@revenco.film',
        openingHook: 'Why your S-Log3 looks noisy in shadows',
      },
    ],
    igPulseSnapshot: {
      username: 'revenco.film',
      followersCount: 173,
      totalViews: 2185,
      totalLikes: 66,
      avgEngagementRate: 3.1,
      recentPosts: [
        {
          shortcode: 'DgZYCi-oFwn',
          title: 'Day 23: Unlock all your S-Log3 dynamic range',
          viewCount: 2185,
          likeCount: 66,
          isVideo: true,
        },
      ],
    },
    brainstormSessions: [
      {
        rawThought: 'Compare 8-bit Rec.709 vs 10-bit S-Log3 in harsh sunlight',
        ideas: [{ title: 'Harsh Sun Exposure Torture Test', contrarianAngle: 'Stop shooting at noon without ND.' }],
      },
    ],
  });

  assert.match(snapshot, /CURRENTLY OPEN SCRIPT IN SCRIPT STUDIO: "Day 23 S-Log3 Dynamic Range"/);
  assert.match(snapshot, /Stop exposing S-Log3 at 0\.0 MM/);
  assert.match(snapshot, /VIDEO RADAR · SCOUTED REFERENCES/);
  assert.match(snapshot, /DAILY INSTAGRAM PULSE \(@revenco\.film/);
  assert.match(snapshot, /2,185 verified views/);
  assert.match(snapshot, /Compare 8-bit Rec\.709 vs 10-bit S-Log3/);
});

test('Discovery mode isolates suggestions, fresh tabs, and quick commands from personal handles and brand names', () => {
  const discoveryCards = buildAdaptiveCopilotSuggestions(
    'Strategy Boards · Active Board (Main)',
    { kind: 'board-card', id: 'c1', title: 'My Private Gear Card' },
    'Revenco Film',
    { instagramHandle: 'revenco.films', niche: 'Solo Commercial Cinematography' } as any,
    0,
    true
  );
  const discoveryCommands = buildAdaptiveQuickCommands(
    'Strategy Boards · Active Board (Main)',
    { kind: 'board-card', id: 'c1', title: 'My Private Gear Card' },
    'Revenco Film',
    true
  );
  const discoveryFresh = createFreshIdeaTabSnapshot({
    existingTabs: [],
    activeViewLabel: 'Strategy Boards · Active Board (Main)',
    selectedContext: null,
    brandName: 'Revenco Film',
    creatorProfile: { instagramHandle: 'revenco.films', niche: 'Solo Commercial Cinematography' } as any,
    contextualCards: discoveryCards,
    isDiscoveryMode: true,
  });

  const combinedText = JSON.stringify({
    discoveryCards,
    discoveryCommands,
    discoveryFresh,
  });

  assert.equal(/revenco|my private gear card|solo commercial cinematography/i.test(combinedText), false);
  assert.ok(discoveryCards.length === 6);
  assert.ok(discoveryCommands.length >= 3);
  assert.equal(discoveryFresh.sectionLabel, 'Discovery · Unbiased');
});
