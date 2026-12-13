import assert from 'node:assert/strict';
import test from 'node:test';
import type { BrandProfile, RepurposePack, StudioPostProject } from '../types/aiBoard';
import type { StyleDNA } from '../types/script';
import {
  PACKAGING_PLATFORM_MAP,
  buildImportableSources,
  buildPackagingFieldsFromPost,
  buildRepurposeVoiceAndStyleBlock,
  buildStudioPostFromDesk,
  buildStudioPostFromRepurposePack,
  createEmptyPlatformPacksMap,
  filterStudioPosts,
  formatCopyablePlatformPack,
  formatInstagramLineBreaks,
  formatRepurposeSourceOptionLabel,
  formatScheduledChipDate,
  mapActivePlatformsToPackagingIds,
  normalizeRepurposeTab,
  parseHashtagsInput,
  parseStructuredPlatformPackResponse,
  tightenHookLine,
} from './repurposePackagingUtils';

const SAMPLE_BRAND: BrandProfile = {
  id: 'brand-1',
  name: 'Northstar Studio',
  handle: '@northstar',
  niche: 'Cinematic Filmmaking',
  avatarColor: '#F59E0B',
  socialLinks: { instagram: '', youtube: '', tiktok: '', linkedin: '', website: '' },
  voiceSummary: 'Direct, tactical, zero fluff.',
  toneAttributes: ['Confident', 'Practical'],
  speakingStyle: 'Short punchy sentences.',
  topPhrases: ['Cut the fluff', 'Shoot with intention'],
  targetAudience: 'Solo creators and filmmakers',
  coreOffer: 'Creator production system',
  avoidRules: ['Never sound corporate'],
  sampleScripts: [],
  createdAt: '2026-01-01T00:00:00.000Z',
  updatedAt: '2026-01-01T00:00:00.000Z',
};

const SAMPLE_STYLE: StyleDNA = {
  id: 'style-fast-doc',
  name: 'Fast Doc Breakdown',
  sourceLabel: 'Vault',
  voiceTone: 'Sharp editorial',
  pacingFormula: '2s hook -> 3 visual proof cuts -> crisp takeaway',
  hookPattern: 'Lead with contrarian metric or visual contrast',
  visualSignature: 'Handheld close-up + bold centered text',
  captionFormula: '1-line hook + 3 bullets + save CTA',
  defaultFraming: '9:16',
  targetDurationSeconds: 35,
  targetWordRange: [80, 110],
  beatStructure: [],
  signaturePhrases: ['Here is the catch'],
};

test('normalizeRepurposeTab falls back legacy calendar and performance tabs to studio', () => {
  assert.equal(normalizeRepurposeTab('studio'), 'studio');
  assert.equal(normalizeRepurposeTab('my-content'), 'my-content');
  assert.equal(normalizeRepurposeTab('calendar'), 'studio');
  assert.equal(normalizeRepurposeTab('performance'), 'studio');
  assert.equal(normalizeRepurposeTab(undefined), 'studio');
});

test('platform limits match IG, TikTok, YT Shorts title, LinkedIn, and X specs', () => {
  assert.equal(PACKAGING_PLATFORM_MAP.instagram.captionLimit, 2200);
  assert.equal(PACKAGING_PLATFORM_MAP.tiktok.captionLimit, 2200);
  assert.equal(PACKAGING_PLATFORM_MAP.youtube.coverTitleLimit, 100);
  assert.equal(PACKAGING_PLATFORM_MAP.linkedin.captionLimit, 3000);
  assert.equal(PACKAGING_PLATFORM_MAP.x.captionLimit, 280);
});

test('buildRepurposeVoiceAndStyleBlock toggles Creator Voice DNA and appends D2 Script Style', () => {
  const withVoice = buildRepurposeVoiceAndStyleBlock({
    activeBrand: SAMPLE_BRAND,
    applyVoiceDna: true,
    styleProfile: SAMPLE_STYLE,
  });
  assert.match(withVoice, /Northstar Studio/);
  assert.match(withVoice, /Cut the fluff/);
  assert.match(withVoice, /Fast Doc Breakdown/);

  const neutral = buildRepurposeVoiceAndStyleBlock({
    activeBrand: SAMPLE_BRAND,
    applyVoiceDna: false,
    styleProfile: null,
  });
  assert.doesNotMatch(neutral, /Northstar Studio/);
  assert.match(neutral, /Neutral/);
});

test('formatInstagramLineBreaks breaks dense walls into scannable beats', () => {
  const dense =
    'Most creators spend three hours staring at a blank page before filming anything useful. Instead, start from one concrete mistake your audience made this week. Then show the exact 30-second fix on camera and close with a simple save prompt.';
  const formatted = formatInstagramLineBreaks(dense);
  assert.ok(formatted.includes('\n\n'));
  assert.ok(formatted.split('\n\n').length >= 2);
});

test('tightenHookLine strips weak intros and enforces max length', () => {
  const result = tightenHookLine('Hey guys, so today I wanted to talk about why your hooks fail in 2 seconds.');
  assert.equal(result, 'Why your hooks fail in 2 seconds.');

  const longResult = tightenHookLine(
    'In this video: ' + 'word '.repeat(30),
    60
  );
  assert.ok(longResult.length <= 60);
});

test('parseHashtagsInput deduplicates and prefixes # cleanly', () => {
  assert.deepEqual(
    parseHashtagsInput('reels, #Reels, creatorWorkflow  #ytshorts!'),
    ['#reels', '#creatorWorkflow', '#ytshorts']
  );
});

test('formatCopyablePlatformPack includes cover title, caption, hashtags, and pinned comment', () => {
  const copy = formatCopyablePlatformPack('youtube', {
    coverTitle: '3-Second Hook Fix',
    caption: 'Stop burying your main point.',
    pinnedComment: 'Grab the full breakdown below.',
    hashtags: 'shorts youtube',
  });
  assert.match(copy, /YT SHORTS TITLE: 3-Second Hook Fix/);
  assert.match(copy, /Stop burying your main point\./);
  assert.match(copy, /#shorts #youtube/);
  assert.match(copy, /Pinned Comment \/ CTA:\nGrab the full breakdown below\./);
});

test('buildStudioPostFromDesk and buildPackagingFieldsFromPost round-trip cleanly', () => {
  const packs = createEmptyPlatformPacksMap();
  packs.instagram = {
    coverTitle: 'Stop Wasting B-Roll',
    caption: 'Shoot these 3 angles first.',
    pinnedComment: 'Comment ANGLES for the shot list.',
    hashtags: '#filmmaking #reels',
  };
  packs.x = {
    coverTitle: '3 B-Roll Angles',
    caption: 'Most B-roll looks flat because every shot is eye-level.',
    pinnedComment: 'Bookmark this.',
    hashtags: '',
  };

  const saved = buildStudioPostFromDesk({
    brandId: 'brand-1',
    activePlatform: 'instagram',
    platformPacks: packs,
    status: 'scheduled',
    scheduledDateKey: '2026-12-14',
    scheduledTime: '11:00',
    sourceLabel: 'Script Studio',
  });

  assert.equal(saved.status, 'scheduled');
  assert.equal(saved.scheduledDateKey, '2026-12-14');
  assert.deepEqual(saved.targetChannels, ['instagram', 'x']);
  assert.deepEqual(saved.hashtags, ['#filmmaking', '#reels']);

  const restored = buildPackagingFieldsFromPost(saved);
  assert.equal(restored.primaryPlatform, 'instagram');
  assert.equal(restored.platformPacks.instagram.pinnedComment, 'Comment ANGLES for the shot list.');
  assert.equal(restored.platformPacks.x.caption, 'Most B-roll looks flat because every shot is eye-level.');
});

test('buildStudioPostFromRepurposePack builds a multi-platform saved content pack', () => {
  const pack: RepurposePack = {
    sourceTitle: 'Lighting on a Budget',
    reelsScripts: [
      {
        title: 'One-Light Window Setup',
        hook: 'Turn off your overhead lights right now.',
        body: 'Stand 45 degrees to a north-facing window and drop exposure half a stop.',
        cta: 'Save this before your next shoot.',
        visualDirection: 'Side-by-side overhead vs window light.',
      },
    ],
    carouselOutline: {
      title: 'Budget Lighting Blueprint',
      slides: [{ slideNumber: 1, headline: 'Kill Overhead Light', body: 'Use one window instead.' }],
    },
    newsletterEmail: {
      subject: 'The free light source you are ignoring',
      previewText: 'Stop buying gear before trying this.',
      body: 'Every creator buys LED panels before learning how to angle one window.',
    },
    hookVariations: ['Turn off your ceiling light before you hit record.'],
  };

  const saved = buildStudioPostFromRepurposePack({
    pack,
    brandId: 'brand-1',
    selectedTargets: ['reels', 'carousel', 'hooks', 'newsletter'],
  });

  assert.equal(saved.title, 'Lighting on a Budget');
  assert.equal(saved.status, 'ready');
  assert.ok(saved.platformPacks?.instagram?.caption.includes('Turn off your overhead lights'));
  assert.ok(saved.platformPacks?.linkedin?.caption.includes('LED panels'));
});

test('filterStudioPosts filters by status, platform, and search query', () => {
  const posts: StudioPostProject[] = [
    {
      id: 'p1',
      brandId: 'b1',
      title: 'Hook Mastery',
      postText: 'Great IG caption',
      status: 'draft',
      targetChannels: ['instagram'],
      createdAt: '2026-12-01T00:00:00.000Z',
      updatedAt: '2026-12-01T00:00:00.000Z',
    },
    {
      id: 'p2',
      brandId: 'b1',
      title: 'LinkedIn Framework',
      postText: 'Ship weekly systems',
      status: 'scheduled',
      scheduledDateKey: '2026-12-14',
      targetChannels: ['linkedin', 'x'],
      createdAt: '2026-12-02T00:00:00.000Z',
      updatedAt: '2026-12-02T00:00:00.000Z',
    },
  ];

  assert.equal(
    filterStudioPosts(posts, { statusFilter: 'scheduled', platformFilter: 'all', searchQuery: '' }).length,
    1
  );
  assert.equal(
    filterStudioPosts(posts, { statusFilter: 'all', platformFilter: 'linkedin', searchQuery: '' })[0]?.id,
    'p2'
  );
  assert.equal(
    filterStudioPosts(posts, { statusFilter: 'all', platformFilter: 'all', searchQuery: 'mastery' })[0]?.id,
    'p1'
  );
});

test('formatScheduledChipDate avoids UTC timezone drift', () => {
  assert.equal(formatScheduledChipDate('2026-12-14'), 'Dec 14');
  assert.equal(formatScheduledChipDate('2026-01-01'), 'Jan 1');
});

test('buildImportableSources collects scripts, board outputs, quick notes, and carousels', () => {
  const sources = buildImportableSources({
    scripts: [
      {
        id: 's1',
        title: 'Day 1 Script',
        subtitle: 'Stop scrolling',
        textHooks: [{ id: 'h1', style: 'simple', label: 'Simple', text: 'Stop scrolling' }],
        caption: 'Full body',
        category: 'Education',
        timeline: [
          {
            id: 't1',
            timeSegment: '0:00-0:05',
            section: 'Hook',
            visualCue: 'Close up',
            onScreenText: 'Stop scrolling',
            spokenScript: 'Here is the exact trick.',
          },
        ],
      } as any,
    ],
    boards: [
      {
        id: 'b1',
        title: 'Main Board',
        nodes: [{ id: 'n1', kind: 'output', title: 'Agent Output', content: 'This is a detailed output from the board.' }],
      } as any,
    ],
    ideaNotes: [
      {
        id: 'note1',
        title: 'Quick Spark',
        content: 'Film behind the scenes of grading workflow.',
        category: 'spark',
      } as any,
    ],
    carouselDecks: [
      {
        id: 'c1',
        title: '5 Framing Rules',
        slides: [{ headline: 'Rule 1', bodyCopy: 'Use leading lines' }],
      } as any,
    ],
  });

  assert.deepEqual(
    sources.map((s) => s.kind),
    ['script', 'board-output', 'note', 'carousel']
  );
  assert.match(sources[0].content, /Here is the exact trick/);
  assert.match(sources[3].content, /Use leading lines/);
});

test('parseStructuredPlatformPackResponse extracts all 4 packaging fields cleanly', () => {
  const parsed = parseStructuredPlatformPackResponse(
    {
      coverTitle: 'Why Hooks Fail',
      caption: 'Lead with tension, not setup.',
      pinnedComment: 'Comment HOOK for the template.',
      hashtags: ['reels', '#hooks'],
    },
    'Fallback'
  );
  assert.equal(parsed.coverTitle, 'Why Hooks Fail');
  assert.equal(parsed.caption, 'Lead with tension, not setup.');
  assert.equal(parsed.pinnedComment, 'Comment HOOK for the template.');
  assert.equal(parsed.hashtags, '#reels #hooks');
});

test('mapActivePlatformsToPackagingIds maps ig/yt_shorts/tiktok/linkedin/x deterministically with instagram fallback', () => {
  assert.deepEqual(mapActivePlatformsToPackagingIds(['ig', 'yt_shorts', 'linkedin']), [
    'instagram',
    'youtube',
    'linkedin',
  ]);
  assert.deepEqual(mapActivePlatformsToPackagingIds(['tiktok', 'x']), ['tiktok', 'x']);
  assert.deepEqual(mapActivePlatformsToPackagingIds([]), ['instagram']);
  assert.deepEqual(mapActivePlatformsToPackagingIds(null), ['instagram']);
});

test('buildRepurposeVoiceAndStyleBlock injects language/taboo/hashtags/CTA when Voice DNA is ON and omits them when OFF', () => {
  const withDna = buildRepurposeVoiceAndStyleBlock({
    activeBrand: SAMPLE_BRAND,
    applyVoiceDna: true,
    contentOutputLanguage: 'Spanish',
    tabooWords: ['synergy', 'hustle'],
    hashtagStrategy: 'none',
    defaultCta: 'Comment TEMPLATE for the PDF',
  });
  assert.match(withDna, /Output Language:.*Spanish/);
  assert.match(withDna, /synergy/);
  assert.match(withDna, /0 hashtags/);
  assert.match(withDna, /Comment TEMPLATE for the PDF/);

  const withoutDna = buildRepurposeVoiceAndStyleBlock({
    activeBrand: SAMPLE_BRAND,
    applyVoiceDna: false,
    contentOutputLanguage: 'Spanish',
    tabooWords: ['synergy', 'hustle'],
    hashtagStrategy: 'none',
    defaultCta: 'Comment TEMPLATE for the PDF',
  });
  assert.doesNotMatch(withoutDna, /Spanish/);
  assert.doesNotMatch(withoutDna, /synergy/);
  assert.doesNotMatch(withoutDna, /Comment TEMPLATE/);
});

test('formatRepurposeSourceOptionLabel renders [Type] Title · ShortDate without markdown noise', () => {
  assert.equal(
    formatRepurposeSourceOptionLabel({
      kind: 'script',
      title: '## **MR — Business & Creator DNA**',
      updatedAt: '2026-12-12T15:00:00.000Z',
    }),
    '[Script] MR — Business & Creator DNA · Dec 12'
  );
  assert.equal(
    formatRepurposeSourceOptionLabel({
      kind: 'carousel',
      title: '5 Framing Rules',
    }),
    '[Carousel] 5 Framing Rules'
  );
});

