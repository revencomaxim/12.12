import test from 'node:test';
import assert from 'node:assert/strict';
import {
  clearLinkedAssets,
  getLinkedAssets,
  isAssetLinked,
  linkAssetToAgent,
  toggleAssetLinkToAgent,
  unlinkAssetFromAgent,
} from './ecosystemBus.ts';
import {
  buildHydratedLinkedAssetsBlock,
  mergeHybridWorkspaceSearchResults,
  parseAtMentionTrigger,
  shouldIsolateBoardContextForLinkedAssets,
  stripAtMentionToken,
} from './rootNetworkUtils.ts';

test('ecosystemBus deduplicates by type + id, toggles cleanly, and clears', () => {
  clearLinkedAssets();
  assert.equal(getLinkedAssets().length, 0);

  linkAssetToAgent(
    {
      id: 'reel-abc',
      type: 'reel',
      title: 'Lighting Breakdown',
      shortcode: 'ABC123',
      subtitle: '@blake.ridder · 420K views',
    },
    { silent: true }
  );
  // Duplicate type + id should merge, not add a second chip
  linkAssetToAgent(
    {
      id: 'reel-abc',
      type: 'reel',
      title: 'Lighting Breakdown Updated',
      shortcode: 'ABC123',
    },
    { silent: true }
  );
  assert.equal(getLinkedAssets().length, 1);
  assert.equal(getLinkedAssets()[0].title, 'Lighting Breakdown Updated');
  assert.equal(isAssetLinked('reel', 'reel-abc'), true);

  // Same ID with a different type is distinct
  linkAssetToAgent(
    { id: 'reel-abc', type: 'script', title: 'Matching Script' },
    { silent: true }
  );
  assert.equal(getLinkedAssets().length, 2);

  // Toggle removes existing
  const toggled = toggleAssetLinkToAgent(
    { id: 'reel-abc', type: 'reel', title: 'Lighting Breakdown' },
    { silent: true }
  );
  assert.equal(toggled.linked, false);
  assert.equal(getLinkedAssets().length, 1);

  unlinkAssetFromAgent('script', 'reel-abc');
  assert.equal(getLinkedAssets().length, 0);
});

test('parseAtMentionTrigger detects @ queries cleanly and ignores email addresses', () => {
  const m1 = parseAtMentionTrigger('@blake', 6);
  assert.ok(m1?.active);
  assert.equal(m1?.query, 'blake');
  assert.equal(m1?.startIndex, 0);
  assert.equal(m1?.endIndex, 6);

  const m2 = parseAtMentionTrigger('Adapt @talking head into 30s', 19);
  assert.ok(m2?.active);
  assert.equal(m2?.query, 'talking head');
  assert.equal(m2?.startIndex, 6);

  // Email address must NOT trigger @ autocomplete
  const email = parseAtMentionTrigger('Send to maxim@revenco.film', 26);
  assert.equal(email, null);
});

test('stripAtMentionToken removes raw @query cleanly without leaving double spaces', () => {
  const r1 = stripAtMentionToken('Rewrite @blake with stronger hook', 8, 14);
  assert.equal(r1.nextText, 'Rewrite with stronger hook');

  const r2 = stripAtMentionToken('@talking ', 0, 8);
  assert.equal(r2.nextText, '');
});

test('mergeHybridWorkspaceSearchResults merges Supabase + local items, deduplicates, filters, and caps at 8', () => {
  const serverMatches = [
    {
      id: 'sc-1',
      type: 'reel' as const,
      title: 'Blake Hook Breakdown',
      subtitle: '@blake.ridder · 500K views',
      shortcode: 'sc-1',
      thumbnail_url: '/api/reels/sc-1/thumb',
    },
    {
      id: 'b-1',
      type: 'board_item' as const,
      title: 'Q2 Content Pillar Note',
      subtitle: 'Strategy Board',
    },
  ];
  const localMatches = [
    {
      id: 'sc-1',
      type: 'reel' as const,
      title: 'Blake Hook Breakdown',
      payload: { localNote: 'pinned' },
    },
    {
      id: 'tpl-1',
      type: 'template' as const,
      title: 'Talking Head Formula',
      subtitle: 'Script Template',
      payload: { body: 'HOOK -> BEAT 1 -> CTA' },
    },
    ...Array.from({ length: 10 }, (_, idx) => ({
      id: `s-${idx}`,
      type: 'script' as const,
      title: `Talking Script ${idx}`,
      subtitle: 'Script Studio',
    })),
  ];

  const allMerged = mergeHybridWorkspaceSearchResults({
    serverMatches,
    localMatches,
    query: '',
    typeFilter: 'all',
  });
  assert.equal(allMerged.length, 8);

  const blakeMerged = mergeHybridWorkspaceSearchResults({
    serverMatches,
    localMatches,
    query: 'blake',
    typeFilter: 'reel',
  });
  assert.equal(blakeMerged.length, 1);
  assert.equal(blakeMerged[0].thumbnail_url, '/api/reels/sc-1/thumb');
  assert.deepEqual(blakeMerged[0].payload, { localNote: 'pinned' });

  const boardOnly = mergeHybridWorkspaceSearchResults({
    serverMatches,
    localMatches,
    query: '',
    typeFilter: 'board',
  });
  assert.equal(boardOnly.length, 1);
  assert.equal(boardOnly[0].type, 'board_item');
});

test('Tier 2 linked asset hydration formats exact records and enforces zero unselected board pollution', () => {
  assert.equal(
    shouldIsolateBoardContextForLinkedAssets({
      linkedAssetCount: 2,
      manualBoardScope: null,
    }),
    true
  );
  assert.equal(
    shouldIsolateBoardContextForLinkedAssets({
      linkedAssetCount: 2,
      manualBoardScope: 'entire_board',
    }),
    false
  );

  const block = buildHydratedLinkedAssetsBlock([
    {
      asset: {
        id: 'SC99',
        type: 'reel',
        title: 'Why 1-Light Wins',
        subtitle: '@revenco.film · 310K views',
        shortcode: 'SC99',
      },
      hydratedContent: 'Transcript: Stop stacking three softboxes in a tiny room.',
    },
  ]);

  assert.ok(block.includes('TIER 2 — EXPLICITLY LINKED REFERENCE MATERIAL'));
  assert.ok(block.includes('Why 1-Light Wins'));
  assert.ok(block.includes('Stop stacking three softboxes'));
});
