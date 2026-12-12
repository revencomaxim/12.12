import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildWorkspaceMentionCatalog,
  filterWorkspaceMentions,
  resolveMentionedWorkspaceContext,
} from './workspaceMentionsUtils';
import type { AiBoard, VaultItem } from '../types/aiBoard';
import type { BrainstormSession, IdeaNote, ScriptBlueprint } from '../types/script';
import type { CarouselDeck } from './carouselUtils';

const sampleScript: ScriptBlueprint = {
  id: 'sc-23',
  dayNumber: 23,
  seriesTotal: 30,
  title: 'Day 23/30: Unlock S-Log3 Dynamic Range',
  subtitle: 'Exposure workflow',
  category: 'Color Grading',
  targetLength: '35s',
  goal: 'Teach +1.7 stop overexposure rule',
  studioSetup: { framingAndLighting: 'Key light', bRollNeeded: 'Waveform monitor' },
  timeline: [
    {
      id: 'b1',
      timeSegment: '0:00-0:03',
      section: 'Hook',
      visualCue: 'Split screen gray vs graded',
      onScreenText: 'Stop underexposing S-Log3',
      spokenScript: 'Your Sony S-Log3 looks noisy because you meter at zero.',
    },
  ],
  caption: 'Meter +1.7 stops for clean shadows.',
  productionStage: 'scripted',
  createdAt: '2026-12-01T00:00:00.000Z',
  updatedAt: '2026-12-05T00:00:00.000Z',
};

const sampleScriptPosted: ScriptBlueprint = {
  ...sampleScript,
  id: 'sc-24',
  dayNumber: 24,
  title: 'Day 24/30: Analog Film Halation',
  productionStage: 'posted',
};

const sampleBrainstorm: BrainstormSession = {
  id: 'bs-1',
  rawThought: 'Why beginners ruin night footage with high ISO',
  niche: 'Filmmaking',
  questions: [],
  ideas: [
    {
      id: 'idea-1',
      title: 'Stop Cranking ISO in Dark Gyms',
      subtitle: 'Lighting over sensor noise',
      contrarianAngle: 'Small tube light beats a $4,000 camera',
      visualHookConcept: 'Turn off tube light mid-sentence',
      secretSauceTwist: 'Compare f/2.8 lit vs f/1.4 unlit',
      whyOriginal: 'Real gym cinematography workflow',
      nextDayBridge: 'Tomorrow: practical backlight tricks',
      targetLength: '30s',
    },
  ],
  updatedAt: '2026-12-05T00:00:00.000Z',
};

const sampleCarousel: CarouselDeck = {
  id: 'car-1',
  title: '5-Slide S-Log3 Exposure Cheat Sheet',
  subtitle: 'Save before your next shoot',
  formatLabel: 'Visual Breakdown',
  slides: [
    {
      id: 'sl-1',
      slideNumber: 1,
      role: 'Cover',
      headline: 'Meter +1.7 Stops',
      bodyCopy: 'Keep skin tones at 55 IRE',
      visualDirection: 'Waveform screenshot',
      layoutCue: 'Bold centered',
    },
  ],
  caption: 'Save this S-Log3 chart',
  productionStage: 'edited',
  createdAt: '2026-12-05T00:00:00.000Z',
  updatedAt: '2026-12-05T00:00:00.000Z',
};

const sampleNote: IdeaNote = {
  id: 'note-1',
  title: '2-Second Halation Glow Hook',
  content: 'Snap fingers -> instant Kodak 2383 grade shift',
  category: 'hook',
  status: 'inbox',
  pinned: true,
  remindAt: null,
  snoozeCount: 0,
  createdAt: '2026-12-05T00:00:00.000Z',
  updatedAt: '2026-12-05T00:00:00.000Z',
};

const sampleVault: VaultItem = {
  id: 'v-1',
  brandId: 'b-1',
  kind: 'hook',
  title: 'Before/After Color Grade Snap',
  platform: 'instagram',
  content: 'Show raw log footage for 0.8s then snap into graded look',
  whyItWorks: 'Immediate visual payoff',
  tags: ['color'],
  createdAt: '2026-12-05T00:00:00.000Z',
  updatedAt: '2026-12-05T00:00:00.000Z',
};

const sampleBoard: AiBoard = {
  id: 'board-1',
  title: '30-Day Color Board',
  description: 'Color grading strategy board',
  brandId: 'b-1',
  createdAt: '2026-12-01T00:00:00.000Z',
  updatedAt: '2026-12-05T00:00:00.000Z',
  groups: [
    {
      id: 'g-1',
      title: 'Inspiration',
      x: 0,
      y: 0,
      width: 300,
      height: 300,
      accentColor: '#F28C28',
      createdAt: '2026-12-01T00:00:00.000Z',
    },
  ],
  nodes: [
    {
      id: 'n-1',
      kind: 'note',
      title: 'Camera Settings Memo',
      content: 'Base ISO 800 / 12800 on FX3',
      x: 10,
      y: 10,
      width: 240,
      height: 160,
      zIndex: 1,
      accentColor: '#F28C28',
      createdAt: '2026-12-05T00:00:00.000Z',
      updatedAt: '2026-12-05T00:00:00.000Z',
    },
  ],
  edges: [],
  viewport: { x: 0, y: 0, zoom: 1 },
};

test('buildWorkspaceMentionCatalog indexes all 6 workspace sections with sub-types', () => {
  const catalog = buildWorkspaceMentionCatalog({
    board: sampleBoard,
    scripts: [sampleScript, sampleScriptPosted],
    brainstormSessions: [sampleBrainstorm],
    carouselDecks: [sampleCarousel],
    ideaNotes: [sampleNote],
    vaultItems: [sampleVault],
  });

  assert.equal(catalog.filter((i) => i.category === 'scripts').length, 2);
  assert.equal(catalog.filter((i) => i.category === 'brainstorms').length, 2); // 1 session + 1 idea angle
  assert.equal(catalog.filter((i) => i.category === 'carousels').length, 1);
  assert.equal(catalog.filter((i) => i.category === 'notes').length, 1);
  assert.equal(catalog.filter((i) => i.category === 'vault').length, 1);
  assert.equal(catalog.filter((i) => i.category === 'board').length, 2); // 1 group + 1 card
});

test('filterWorkspaceMentions supports root categories -> drill-down sub-type filter -> cross-category search', () => {
  const catalog = buildWorkspaceMentionCatalog({
    board: sampleBoard,
    scripts: [sampleScript, sampleScriptPosted],
    brainstormSessions: [sampleBrainstorm],
    carouselDecks: [sampleCarousel],
    ideaNotes: [sampleNote],
    vaultItems: [sampleVault],
  });

  // 1. Root view shows all 6 categorized sections first
  const root = filterWorkspaceMentions({
    catalog,
    query: '',
    activeCategory: null,
    activeSubType: null,
  });
  assert.equal(root.mode, 'categories');
  assert.equal(root.categoryRows.length, 6);
  assert.equal(root.categoryRows.find((r) => r.meta.id === 'scripts')?.count, 2);

  // 2. Drill into Scripts -> sub-types include Scripted & Posted
  const scriptsAll = filterWorkspaceMentions({
    catalog,
    query: '',
    activeCategory: 'scripts',
    activeSubType: null,
  });
  assert.equal(scriptsAll.mode, 'items');
  assert.equal(scriptsAll.subTypes.length, 2);
  assert.equal(scriptsAll.items.length, 2);

  // Filter scripts to only 'posted' stage
  const scriptsPosted = filterWorkspaceMentions({
    catalog,
    query: '',
    activeCategory: 'scripts',
    activeSubType: 'posted',
  });
  assert.equal(scriptsPosted.items.length, 1);
  assert.equal(scriptsPosted.items[0].id, 'script:sc-24');

  // 3. Cross-category search finds matching scripts, carousels, and sections
  const search = filterWorkspaceMentions({
    catalog,
    query: 's-log3',
    activeCategory: null,
    activeSubType: null,
  });
  assert.equal(search.mode, 'search');
  assert.ok(search.items.some((i) => i.category === 'scripts'));
  assert.ok(search.items.some((i) => i.category === 'carousels'));
});

test('resolveMentionedWorkspaceContext extracts full context for explicitly @mentioned workspace items', () => {
  const catalog = buildWorkspaceMentionCatalog({
    board: sampleBoard,
    scripts: [sampleScript],
    brainstormSessions: [sampleBrainstorm],
    carouselDecks: [sampleCarousel],
    ideaNotes: [sampleNote],
    vaultItems: [sampleVault],
  });

  const scriptItem = catalog.find((i) => i.id === 'script:sc-23')!;
  const noteItem = catalog.find((i) => i.id === 'note:note-1')!;
  const prompt = `Remix @${scriptItem.insertToken} using the opening from @${noteItem.insertToken}`;

  const resolved = resolveMentionedWorkspaceContext(prompt, catalog);
  assert.equal(resolved.matchedItems.length, 2);
  assert.match(resolved.contextBlock, /Your Sony S-Log3 looks noisy/);
  assert.match(resolved.contextBlock, /Snap fingers -> instant Kodak 2383/);
});

test('buildWorkspaceMentionCatalog indexes visual-blueprint cards as @Blueprint without base64 images', () => {
  const boardWithBlueprint: AiBoard = {
    ...sampleBoard,
    nodes: [
      ...sampleBoard.nodes,
      {
        id: 'n-bp-1',
        kind: 'visual-blueprint',
        title: 'Night Street B-Roll Reel',
        content: '5 cuts · 1.8s ASL',
        x: 320,
        y: 40,
        width: 380,
        height: 360,
        zIndex: 2,
        accentColor: '#2BB3C0',
        visualBlueprintData: {
          sourceAnalysisId: 'vid-1',
          importedAtIso: '2026-12-07T00:00:00.000Z',
          videoTitle: 'Night Street B-Roll Reel',
          blueprintSummary: {
            totalDurationSec: 9.0,
            totalCuts: 5,
            averageShotLengthSec: 1.8,
            hookCutsFirst3Sec: 2,
            pacingStyle: 'Snappy Neon Edit',
            colorAndMoodOverview: 'Teal & tungsten practical glow',
            audioStrategy: 'Sub-bass riser into hard cut',
          },
          scenes: [
            {
              sceneNumber: 1,
              startSec: 0,
              endSec: 1.5,
              durationSec: 1.5,
              keyframeSec: 0.6,
              shotSize: 'Close-Up',
              cameraAngle: 'Low Angle',
              lensAndDepth: '24mm f/1.4',
              cameraMovement: 'Whip-Pan',
              lightingAndFraming: 'Neon key light',
              actionAndSubject: 'Camera whips past rainy storefront',
              onScreenText: 'WATCH THIS',
              cutAndAudioTrigger: 'Whoosh SFX',
              soloCreatorTip: 'Use mini gimbal in lock mode',
              setupGroup: 'Handheld / Gimbal',
              thumbnailDataUrl: 'data:image/jpeg;base64,FAKE_THUMB_DATA',
              yourRecreation: 'Whip past coffee shop window on ZV-E1',
            },
          ],
        },
        createdAt: '2026-12-06T00:00:00.000Z',
        updatedAt: '2026-12-06T00:00:00.000Z',
      },
    ],
  };

  const catalog = buildWorkspaceMentionCatalog({ board: boardWithBlueprint });
  const bpMention = catalog.find((item) => item.subType === 'visual-blueprint');
  assert.ok(bpMention);
  assert.equal(bpMention.insertToken, 'Blueprint: Night Street B-Roll Reel');
  assert.equal(bpMention.contextText.includes('FAKE_THUMB_DATA'), false);
  assert.equal(bpMention.contextText.includes('data:image'), false);

  const resolved = resolveMentionedWorkspaceContext(
    `Adapt @${bpMention.insertToken} for my mirrorless setup`,
    catalog
  );
  assert.equal(resolved.matchedItems.length, 1);
  assert.match(resolved.contextBlock, /Whip past coffee shop window/);
  assert.equal(resolved.contextBlock.includes('FAKE_THUMB_DATA'), false);
});
