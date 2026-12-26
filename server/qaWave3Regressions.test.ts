import assert from 'node:assert/strict';
import http from 'node:http';
import test from 'node:test';
import express from 'express';
import type { SupabaseClient } from '@supabase/supabase-js';
import {
  clearReelsServiceCachesForTests,
  doesLiveReelMatchSearchQuery,
  runUniversalReelSearch,
  type GlobalReelRow,
} from '../src/services/reelsDatabaseService.ts';
import {
  createMediaProxyRouter,
  OBSIDIAN_IMAGE_PLACEHOLDER_SVG,
} from '../src/routes/mediaProxyRoutes.ts';
import {
  clearBriefDraftFromSession,
  cloneScriptBlueprintForDuplicate,
  deduplicateMindmapBullets,
  filterNonDuplicateHighlights,
  loadBriefDraftFromSession,
  sanitizeLegacyBoardOnboardingCopy,
  sanitizeObsidianBoardAccentColor,
  saveBriefDraftToSession,
} from '../src/utils/qaWave3Helpers.ts';
import { createDefaultGuidedBoard } from '../src/utils/aiBoardUtils.ts';
import type { ScriptBlueprint } from '../src/types/script.ts';

function createMemoryStorage(): Pick<Storage, 'getItem' | 'setItem' | 'removeItem'> {
  const map = new Map<string, string>();
  return {
    getItem: (key: string) => (map.has(key) ? map.get(key)! : null),
    setItem: (key: string, val: string) => {
      map.set(key, String(val));
    },
    removeItem: (key: string) => {
      map.delete(key);
    },
  };
}

function createZeroMatchMockSupabase(initialReels: GlobalReelRow[] = []) {
  const reels = new Map<string, GlobalReelRow>(initialReels.map((r) => [r.shortcode, { ...r }]));
  const client = {
    from(table: string) {
      const filters: Array<(row: Record<string, unknown>) => boolean> = [];
      let limitVal: number | null = null;
      const getRows = () =>
        table === 'global_reels'
          ? (Array.from(reels.values()) as unknown as Array<Record<string, unknown>>)
          : [];
      const executeSelect = () => {
        let rows = getRows().filter((r) => filters.every((fn) => fn(r)));
        if (limitVal !== null) rows = rows.slice(0, limitVal);
        return { data: rows, error: null };
      };
      const builder: Record<string, unknown> = {
        select() { return builder; },
        eq(col: string, val: unknown) { filters.push((r) => r[col] === val); return builder; },
        in(col: string, vals: unknown[]) { const set = new Set(vals); filters.push((r) => set.has(r[col])); return builder; },
        gt(col: string, val: number) { filters.push((r) => typeof r[col] === 'number' && (r[col] as number) > val); return builder; },
        gte(col: string, val: number | string) { filters.push((r) => String(r[col] ?? '') >= String(val)); return builder; },
        lte(col: string, val: number | string) { filters.push((r) => String(r[col] ?? '') <= String(val)); return builder; },
        not() { return builder; },
        or() { return builder; },
        contains(col: string, arr: unknown[]) {
          filters.push((r) => Array.isArray(r[col]) && arr.every((x) => (r[col] as unknown[]).includes(x)));
          return builder;
        },
        overlaps(col: string, arr: unknown[]) {
          filters.push((r) => Array.isArray(r[col]) && arr.some((x) => (r[col] as unknown[]).includes(x)));
          return builder;
        },
        order() { return builder; },
        limit(n: number) { limitVal = n; return builder; },
        upsert(rows: Array<Record<string, unknown>>) {
          if (table === 'global_reels') {
            for (const row of rows) {
              const code = String(row.shortcode || '');
              if (code) reels.set(code, { ...(reels.get(code) || {}), ...row } as GlobalReelRow);
            }
          }
          return Promise.resolve({ data: rows, error: null });
        },
        maybeSingle() {
          const { data } = executeSelect();
          return Promise.resolve({ data: data[0] ?? null, error: null });
        },
        then(resolve: (val: unknown) => void, reject?: (err: unknown) => void) {
          return Promise.resolve(executeSelect()).then(resolve, reject);
        },
      };
      return builder;
    },
  };
  return { client: client as unknown as SupabaseClient, reels };
}

test('Block 4: VideoRadar search returns honest isZeroMatch empty result when upstream falls back to unrelated Explore reels', async () => {
  clearReelsServiceCachesForTests();
  const { client, reels } = createZeroMatchMockSupabase();

  assert.equal(
    doesLiveReelMatchSearchQuery(
      {
        title: 'Best espresso latte art',
        caption: 'Morning coffee pour tips',
        creatorHandle: 'barista_daily',
      },
      'zzznonexistentquery12345',
      ['zzznonexistentquery12345'],
      'zzznonexistentquery12345',
      'zzznonexistentquery12345'
    ),
    false
  );

  const mockFetch = (async () =>
    new Response(
      JSON.stringify({
        data: {
          items: [
            {
              code: 'UNREL_1',
              caption: { text: 'Morning coffee espresso routine #coffee' },
              play_count: 180000,
              like_count: 12000,
              comment_count: 240,
              taken_at: Math.floor(Date.now() / 1000) - 86400,
              user: { username: 'coffee_creator', full_name: 'Coffee Creator' },
              image_versions2: { candidates: [{ url: 'https://scontent.cdninstagram.com/v/t51.2885-15/coffee.jpg' }] },
            },
          ],
        },
      }),
      { status: 200, headers: { 'content-type': 'application/json' } }
    )) as unknown as typeof fetch;

  const result = await runUniversalReelSearch(
    {
      query: 'zzznonexistentquery12345',
      limit: 20,
      live: true,
    },
    {
      supabase: client,
      env: { SCRAPECREATORS_API_KEY: 'test-scrape-key' } as NodeJS.ProcessEnv,
      fetchImpl: mockFetch,
    }
  );

  assert.equal(result.isZeroMatch, true);
  assert.deepEqual(result.matches, []);
  assert.deepEqual(result.reels, []);
  assert.equal(result.total_matching, 0);
  assert.equal(result.has_more, false);
  // Must NOT contaminate DB search_tags with the nonexistent query
  assert.equal(reels.has('UNREL_1'), false);
});

test('Block 4: /api/media/image-proxy and /api/board/image-proxy return 200 SVG placeholder on upstream 404/403 while preserving SSRF 403', async () => {
  const app = express();
  app.use(
    createMediaProxyRouter({
      generateStructuredJson: async () => ({}),
      formatErrorMessage: (err) => ({ status: 500, message: String(err) }),
      getTrackedModelUsed: (_v, fallback) => fallback || 'gemini-2.5-flash',
      defaultModel: 'gemini-2.5-flash',
      fetchImpl: (async (input: string | URL | Request) => {
        const url = String(input);
        if (url.includes('expired-404')) return new Response('Not Found', { status: 404 });
        if (url.includes('expired-403')) return new Response('Forbidden', { status: 403 });
        return new Response('Gone', { status: 410 });
      }) as typeof fetch,
    })
  );

  const server = http.createServer(app);
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', () => resolve()));
  const addr = server.address();
  const port = typeof addr === 'object' && addr ? addr.port : 0;

  try {
    const media404 = await fetch(
      `http://127.0.0.1:${port}/api/media/image-proxy?url=${encodeURIComponent(
        'https://scontent.cdninstagram.com/v/t51.2885-15/expired-404.jpg'
      )}`
    );
    assert.equal(media404.status, 200);
    assert.match(media404.headers.get('content-type') || '', /image\/svg\+xml/i);
    assert.equal(media404.headers.get('x-image-proxy-fallback'), 'placeholder');
    const svgText = await media404.text();
    assert.equal(svgText, OBSIDIAN_IMAGE_PLACEHOLDER_SVG.toString('utf8'));

    const board403 = await fetch(
      `http://127.0.0.1:${port}/api/board/image-proxy?url=${encodeURIComponent(
        'https://scontent.cdninstagram.com/v/t51.2885-15/expired-403.jpg'
      )}`
    );
    assert.equal(board403.status, 200);
    assert.match(board403.headers.get('content-type') || '', /image\/svg\+xml/i);
    assert.equal(board403.headers.get('x-image-proxy-fallback'), 'placeholder');

    // SSRF guard MUST still reject private/loopback hosts (400 or 403, never 200 placeholder)
    const ssrfRes = await fetch(
      `http://127.0.0.1:${port}/api/media/image-proxy?url=${encodeURIComponent(
        'https://127.0.0.1:8080/secret.png'
      )}`
    );
    assert.ok(ssrfRes.status === 400 || ssrfRes.status === 403, `Expected 400/403, got ${ssrfRes.status}`);
    assert.equal(ssrfRes.headers.get('x-image-proxy-fallback'), null);

    // Missing URL still returns 400
    const badReq = await fetch(`http://127.0.0.1:${port}/api/media/image-proxy`);
    assert.equal(badReq.status, 400);
  } finally {
    await new Promise<void>((resolve) => server.close(() => resolve()));
  }
});

test('Block 2: Mindmap bullet dedup, Flat Obsidian accent sanitizer & stale onboarding copy removal', () => {
  const deduped = deduplicateMindmapBullets([
    '•Coffee-Break Audit for busy founders',
    '• Coffee-Break Audit for busy founders',
    '-  Second distinct hook',
    '  * Second distinct hook  ',
  ]);
  assert.deepEqual(deduped, ['Coffee-Break Audit for busy founders', 'Second distinct hook']);

  const filtered = filterNonDuplicateHighlights(
    '• Coffee-Break Audit for busy founders\nLead with proof in frame 1',
    ['•Coffee-Break Audit for busy founders', 'New unique highlight']
  );
  assert.deepEqual(filtered, ['New unique highlight']);

  // Warm amber/orange hexes normalize to Flat Obsidian #2A2D35
  assert.equal(sanitizeObsidianBoardAccentColor('#F59E0B'), '#2A2D35');
  assert.equal(sanitizeObsidianBoardAccentColor('#F28C28'), '#2A2D35');
  assert.equal(sanitizeObsidianBoardAccentColor('rgb(245, 158, 11)'), '#2A2D35');
  assert.equal(sanitizeObsidianBoardAccentColor('#2A2D35'), '#2A2D35');

  const cleanedCopy = sanitizeLegacyBoardOnboardingCopy(
    'Click "Next Step →" or "AI Suggest Next" at the top of the board to expand.'
  );
  assert.doesNotMatch(cleanedCopy, /Next Step\s*→|AI Suggest Next/i);

  const guided = createDefaultGuidedBoard({ boardCount: 1 });
  for (const grp of guided.groups) {
    assert.equal(grp.accentColor, '#2A2D35');
  }
  for (const node of guided.nodes) {
    assert.doesNotMatch(node.content || '', /Next Step\s*→|AI Suggest Next/i);
    for (const msg of node.chatMessages || []) {
      assert.doesNotMatch(msg.text || '', /Next Step\s*→|AI Suggest Next/i);
    }
  }
});

test('Block 5: Build Tutorial sessionStorage draft persistence saves, restores, and clears cleanly', () => {
  const storage = createMemoryStorage();
  const saved = saveBriefDraftToSession(storage, 'REEL_ABC', {
    expressTopic: 'How to structure a 30s founder demo',
    expressProof: 'Grew retention from 18% to 52%',
    expressVideoGoal: 'leads',
    briefKeyPoints: ['Open with result', 'Show 3 steps'],
  });
  assert.equal(saved, true);

  const restored = loadBriefDraftFromSession(storage, 'REEL_ABC');
  assert.ok(restored);
  assert.equal(restored.expressTopic, 'How to structure a 30s founder demo');
  assert.equal(restored.expressProof, 'Grew retention from 18% to 52%');
  assert.deepEqual(restored.briefKeyPoints, ['Open with result', 'Show 3 steps']);

  clearBriefDraftFromSession(storage, 'REEL_ABC');
  assert.equal(loadBriefDraftFromSession(storage, 'REEL_ABC'), null);
});

test('Block 5: Duplicate Script clones blueprint with distinct ID, localized suffix, and deep-copied timeline', () => {
  const source: ScriptBlueprint = {
    id: 'script-orig-1',
    dayNumber: 1,
    seriesTotal: 7,
    title: '3-Second Lighting Hook',
    subtitle: 'Lighting demo',
    category: 'Tutorial',
    targetLength: '45s',
    targetDurationSeconds: 45,
    goal: 'Drive saves',
    format: 'talking_head',
    full_spoken_script: 'Stop blaming your camera. Move one lamp.',
    studioSetup: {
      framingAndLighting: 'Key + rim',
      bRollNeeded: 'Camera close-up',
    },
    caption: 'Move one lamp.',
    timeline: [
      {
        id: 'sc-1',
        timeSegment: '0:00–0:05',
        section: 'Hook',
        visualCue: 'Close-up on subject',
        spokenScript: 'Stop blaming your camera.',
        onScreenText: 'Stop blaming your camera.',
      },
    ],
    createdAt: '2026-01-01T00:00:00.000Z',
    updatedAt: '2026-01-01T00:00:00.000Z',
    googleDocId: 'gdoc-123',
  };

  const dup = cloneScriptBlueprintForDuplicate(source, ' (Kopie)', {
    id: 'script-copy-2',
    nowIso: '2026-12-26T00:00:00.000Z',
  });
  assert.equal(dup.id, 'script-copy-2');
  assert.notEqual(dup.id, source.id);
  assert.equal(dup.title, '3-Second Lighting Hook (Kopie)');
  assert.equal(dup.googleDocId, undefined);
  assert.equal(dup.timeline.length, 1);

  // Mutating the duplicate must NOT mutate the original
  dup.timeline[0].spokenScript = 'Edited voiceover';
  assert.equal(source.timeline[0].spokenScript, 'Stop blaming your camera.');

  // Duplicating again with same suffix does not double-append suffix
  const dupAgain = cloneScriptBlueprintForDuplicate(dup, ' (Kopie)', { id: 'script-copy-3' });
  assert.equal(dupAgain.title, '3-Second Lighting Hook (Kopie)');
});
