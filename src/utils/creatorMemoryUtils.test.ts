import test from 'node:test';
import assert from 'node:assert/strict';
import {
  MAX_CREATOR_MEMORY_RULES,
  MAX_CREATOR_MEMORY_WORDS,
  countCreatorMemoryRules,
  countCreatorMemoryWords,
  createEmptyCreatorMemoryStore,
  encodeCreatorMemoryHeader,
  decodeCreatorMemoryHeader,
  extractBrightDataSignalsForMemory,
  formatCreatorMemoryPrefixBlock,
  mergeCreatorMemoryDeterministic,
  rulesAreConflicting,
  sanitizeCreatorMemoryStore,
  syncSettingsIntoCreatorMemory,
} from './creatorMemoryUtils.ts';

test('rulesAreConflicting detects opposing directives and conflicting prefixes', () => {
  assert.equal(
    rulesAreConflicting(
      { category: 'provenPatterns', text: 'Always use emojis in captions' },
      { category: 'avoidList', text: 'Never use emojis in captions' }
    ),
    true
  );
  assert.equal(
    rulesAreConflicting(
      { category: 'provenPatterns', text: 'Keep pacing fast and snappy' },
      { category: 'provenPatterns', text: 'Keep pacing slow and moody' }
    ),
    true
  );
  assert.equal(
    rulesAreConflicting(
      { category: 'activeContext', text: 'Camera Gear: Sony FX3 + 24mm f/1.4' },
      { category: 'activeContext', text: 'Camera Gear: iPhone 16 Pro + 35mm lens' }
    ),
    true
  );
  assert.equal(
    rulesAreConflicting(
      { category: 'provenPatterns', text: 'Open with a 2-second visual contrast hook' },
      { category: 'provenPatterns', text: 'End with a specific save-worthy checklist' }
    ),
    false
  );
});

test('mergeCreatorMemoryDeterministic replaces conflicting older rule with newer explicit rule', () => {
  const initial = sanitizeCreatorMemoryStore({
    provenPatterns: [
      {
        id: 'cm-old-emoji',
        category: 'provenPatterns',
        text: 'Always use emojis in captions for warmth',
        source: 'bright_data',
        pinned: false,
      },
      {
        id: 'cm-keep',
        category: 'provenPatterns',
        text: 'Open with a 2-second visual contrast cut',
        source: 'user',
        pinned: true,
      },
    ],
    avoidList: [],
    activeContext: [],
  });

  const merged = mergeCreatorMemoryDeterministic({
    currentMemory: initial,
    newSignals: [
      {
        category: 'avoidList',
        text: 'Never use emojis in captions',
        source: 'user',
        pinned: true,
      },
    ],
  });

  assert.equal(
    merged.provenPatterns.some((r) => r.text.toLowerCase().includes('emojis')),
    false,
    'Older conflicting emoji rule in provenPatterns should be removed'
  );
  assert.equal(
    merged.avoidList.some((r) => r.text === 'Never use emojis in captions'),
    true,
    'Newer explicit rule should be present in avoidList'
  );
  assert.equal(
    merged.provenPatterns.some((r) => r.text === 'Open with a 2-second visual contrast cut'),
    true,
    'Unrelated rule should remain intact'
  );
});

test('sanitizeCreatorMemoryStore strictly enforces 20-rule and 400-word caps while preserving pinned rules', () => {
  const manyProven = Array.from({ length: 18 }, (_, i) => ({
    id: `cm-p-${i}`,
    category: 'provenPatterns' as const,
    text: `Proven retention pattern number ${i + 1} with specific camera movement`,
    source: 'bright_data' as const,
    pinned: i < 3,
    priority: i < 3 ? 90 : 50,
  }));
  const manyAvoid = Array.from({ length: 10 }, (_, i) => ({
    id: `cm-a-${i}`,
    category: 'avoidList' as const,
    text: `Avoid generic intro pattern number ${i + 1} that loses viewers early`,
    source: 'user' as const,
    pinned: i === 0,
    priority: i === 0 ? 90 : 50,
  }));

  const store = sanitizeCreatorMemoryStore({
    provenPatterns: manyProven,
    avoidList: manyAvoid,
    activeContext: [],
  });

  assert.ok(countCreatorMemoryRules(store) <= MAX_CREATOR_MEMORY_RULES);
  assert.ok(countCreatorMemoryWords(store) <= MAX_CREATOR_MEMORY_WORDS);
  // Pinned items must survive pruning
  assert.equal(
    store.provenPatterns.some((r) => r.text.includes('number 1 ')),
    true
  );
  assert.equal(
    store.avoidList.some((r) => r.text.includes('number 1 ')),
    true
  );
});

test('formatCreatorMemoryPrefixBlock is deterministic and omits timestamps/IDs for prefix caching', () => {
  const storeA = sanitizeCreatorMemoryStore({
    provenPatterns: [
      {
        id: 'cm-random-1',
        category: 'provenPatterns',
        text: 'Open with a 2-second visual contrast hook',
        source: 'user',
        pinned: true,
        updatedAtIso: '2026-01-01T00:00:00.000Z',
      },
    ],
    avoidList: [
      {
        id: 'cm-random-2',
        category: 'avoidList',
        text: 'Never use corporate buzzwords',
        source: 'user',
        pinned: false,
        updatedAtIso: '2026-01-01T00:00:00.000Z',
      },
    ],
    activeContext: [
      {
        id: 'cm-random-3',
        category: 'activeContext',
        text: 'Camera Gear: Sony FX3 + 24mm f/1.4',
        source: 'settings',
        pinned: true,
        updatedAtIso: '2026-01-01T00:00:00.000Z',
      },
    ],
    updatedAtIso: '2026-01-01T00:00:00.000Z',
  });

  const storeB = sanitizeCreatorMemoryStore({
    ...storeA,
    updatedAtIso: '2026-12-31T23:59:59.000Z',
    provenPatterns: storeA.provenPatterns.map((r) => ({
      ...r,
      updatedAtIso: '2026-12-31T23:59:59.000Z',
    })),
  });

  const blockA = formatCreatorMemoryPrefixBlock(storeA);
  const blockB = formatCreatorMemoryPrefixBlock(storeB);

  assert.equal(blockA, blockB, 'Prefix block must not change when timestamps change');
  assert.ok(blockA.includes('CREATOR BRAIN MEMORY'));
  assert.ok(blockA.includes('- Open with a 2-second visual contrast hook'));
  assert.ok(blockA.includes('- Never use corporate buzzwords'));
  assert.ok(blockA.includes('- Camera Gear: Sony FX3 + 24mm f/1.4'));
  assert.equal(blockA.includes('2026-01-01'), false);
  assert.equal(blockA.includes('2026-12-31'), false);
});

test('syncSettingsIntoCreatorMemory and encode/decode header round-trip cleanly', () => {
  const empty = createEmptyCreatorMemoryStore();
  const synced = syncSettingsIntoCreatorMemory({
    currentMemory: empty,
    cameraGear: 'Sony A7SIII + 35mm GM',
    creatorProfile: {
      niche: 'Cinematic Storytelling',
      niches: ['Cinematic Storytelling', 'Color Grading'],
      targetFollowersMilestone: '100K Followers',
      aiContext: {
        primaryGoalLabel: 'Grow high-retention reels',
      },
    } as any,
  });

  assert.equal(synced.activeContext.length, 3);
  const encoded = encodeCreatorMemoryHeader(synced);
  assert.ok(encoded.length > 0);
  const decoded = decodeCreatorMemoryHeader(encoded);
  assert.ok(decoded);
  assert.equal(decoded?.activeContext.length, 3);

  const pulseSignals = extractBrightDataSignalsForMemory({
    snapshot: {
      recentPosts: [
        { shortcode: 'A', hook: 'Fast 1.5s B-roll opener in dark gym lighting', viewCount: 120000 },
        { shortcode: 'B', hook: 'Slow talking head intro with zero movement', viewCount: 8000 },
      ],
    } as any,
    analysis: {
      weeklyPatterns: ['Keep cuts under 1.8 seconds in the first 6 seconds'],
    } as any,
  });
  assert.equal(pulseSignals.length, 3);
});
