import test from 'node:test';
import assert from 'node:assert/strict';
import {
  CUSTOM_NOTES_MARKER,
  buildCreatorNervousSystemContext,
  buildFormatFidelitySystemPrompt,
  detectBusinessDetailsInUserMessage,
  formatBusinessDnaCardContent,
  formatNervousSystemPrompt,
  sanitizeInspirationAnalysisResult,
  upsertBusinessDnaCardOnBoard,
  upsertInspirationReferenceCardOnBoard,
} from './creatorNervousSystem.ts';
import type { AiBoard, BrandProfile } from '../types/aiBoard.ts';
import type { CreatorProfile } from './onboardingUtils.ts';

const MOCK_BRAND: BrandProfile = {
  id: 'brand-test',
  name: 'PeakForm Lab',
  handle: '@peakformlab',
  niche: 'Hybrid Athlete Training',
  avatarColor: '#2BB3C0',
  socialLinks: { instagram: '', youtube: '', tiktok: '', linkedin: '', website: '' },
  voiceSummary: 'Direct, punchy, science-backed coaching with zero fluff.',
  toneAttributes: ['Direct', 'Energetic'],
  speakingStyle: 'Short spoken sentences.',
  topPhrases: [],
  targetAudience: 'Busy professionals training for their first half-marathon',
  coreOffer: '12-Week Hybrid Athlete Coaching Program',
  avoidRules: [],
  sampleScripts: [],
  createdAt: '2026-01-01T00:00:00.000Z',
  updatedAt: '2026-01-01T00:00:00.000Z',
};

function createStarterBoard(): AiBoard {
  const nowIso = '2026-01-01T00:00:00.000Z';
  return {
    id: 'board-1',
    title: 'Test Strategy Board',
    description: 'Guided board',
    brandId: 'brand-test',
    viewport: { x: 0, y: 0, zoom: 1 },
    groups: [
      {
        id: 'grp-insp',
        icon: '💡',
        title: 'Step 1 · Inspiration',
        x: 44,
        y: 44,
        width: 390,
        height: 310,
        accentColor: '#F28C28',
        createdAt: nowIso,
      },
      {
        id: 'grp-biz',
        icon: '🏢',
        title: 'Step 2 · My Business & What I Do',
        x: 44,
        y: 388,
        width: 390,
        height: 300,
        accentColor: '#2BB3C0',
        createdAt: nowIso,
      },
    ],
    nodes: [
      {
        id: 'node-idea',
        kind: 'note',
        title: 'Drop Your Idea Here',
        x: 68,
        y: 112,
        width: 342,
        height: 210,
        zIndex: 2,
        accentColor: '#F28C28',
        content: 'Write your raw idea...',
        createdAt: nowIso,
        updatedAt: nowIso,
      },
      {
        id: 'node-biz',
        kind: 'note',
        title: 'PeakForm Lab — What I Do & Offer',
        x: 68,
        y: 456,
        width: 342,
        height: 205,
        zIndex: 3,
        accentColor: '#2BB3C0',
        content: `Synced from Creator DNA\n\n**Business / What I Do:** Old summary\n\n${CUSTOM_NOTES_MARKER}\nLaunching Q3 marathon cohort next Monday!`,
        createdAt: nowIso,
        updatedAt: nowIso,
      },
      {
        id: 'node-chat',
        kind: 'chat',
        title: 'YouTuMax AI Agent',
        x: 512,
        y: 52,
        width: 530,
        height: 640,
        zIndex: 4,
        accentColor: '#6366F1',
        content: '',
        chatMessages: [],
        createdAt: nowIso,
        updatedAt: nowIso,
      },
    ],
    edges: [],
    createdAt: nowIso,
    updatedAt: nowIso,
  };
}

test('buildCreatorNervousSystemContext extracts DNA fields and identifies missing fields cleanly', () => {
  const partialProfile = {
    instagramHandle: '@alexruns',
    instagramUrl: '',
    niche: 'Hybrid Athlete Training',
    nichePresetId: 'fitness',
    businessType: 'coach-consultant',
    primaryGrowthObjective: 'high-ticket-clients',
    targetFollowersMilestone: '50k',
    weeklyCadence: '4/wk',
    brandVoiceStyle: {
      toneAttributes: ['Direct', 'No-BS'],
      speakingCadence: 'Punchy short lines',
      targetAudience: '',
      coreOffer: '',
      avoidRules: [],
    },
    currentBottleneck: 'opening-hooks',
    analyzedLinks: [],
    aiContext: {
      version: 1,
      compiledAt: '2026-01-01',
      creatorHandle: '@alexruns',
      nicheLabel: 'Hybrid Athlete Training',
      nichePresetId: 'fitness',
      businessTypeLabel: 'Coach',
      primaryGoalLabel: 'Clients',
      targetMilestone: '50k',
      weeklyCadence: '4/wk',
      bottleneckLabel: 'Hooks',
      positioningStatement: '',
      voiceDnaSummary: 'Calm authority with clear numbers',
      signaturePhrases: [],
      avoidList: [],
      retentionRule: '',
      ctaPlaybook: '',
      visualFramingGuidance: '',
      viralHookAngles: [],
      systemBrief: '',
    },
    onboardingCompletedAt: null,
    onboardingSkippedAt: null,
    tourCompletedAt: null,
    updatedAt: '2026-01-01',
  } as unknown as CreatorProfile;

  const ctx = buildCreatorNervousSystemContext(partialProfile, null, null);
  assert.equal(ctx.creatorHandle, '@alexruns');
  assert.equal(ctx.niche, 'Hybrid Athlete Training');
  assert.ok(ctx.missingBusinessFields.includes('businessSummary'));
  assert.ok(ctx.missingBusinessFields.includes('offer'));
  assert.ok(ctx.missingBusinessFields.includes('targetAudience'));
  assert.ok(!ctx.missingBusinessFields.includes('niche'));
  assert.ok(!ctx.missingBusinessFields.includes('voiceAndTone'));

  const promptBlock = formatNervousSystemPrompt(ctx);
  assert.match(promptBlock, /CREATOR NERVOUS SYSTEM/);
  assert.match(promptBlock, /@alexruns/);
  assert.match(promptBlock, /Missing DNA Fields/);
});

test('formatBusinessDnaCardContent and upsertBusinessDnaCardOnBoard preserve manual user notes and auto-wire Group 2', () => {
  const ctx = buildCreatorNervousSystemContext(null, MOCK_BRAND, null);
  const board = createStarterBoard();

  const synced = upsertBusinessDnaCardOnBoard(board, ctx, MOCK_BRAND);
  assert.equal(synced.changed, true);

  const bizGroup = synced.board.groups.find((g) => g.id === synced.businessGroupId);
  assert.ok(bizGroup);
  assert.equal(bizGroup.title, 'Step 2 · My Business & Creator DNA');

  const bizNode = synced.board.nodes.find((n) => n.id === synced.businessNodeId);
  assert.ok(bizNode);
  assert.match(bizNode.content, /12-Week Hybrid Athlete Coaching Program/);
  assert.match(bizNode.content, /Launching Q3 marathon cohort next Monday!/);
  assert.ok(
    synced.board.edges.some(
      (e) => e.sourceType === 'group' && e.sourceId === synced.businessGroupId && e.targetId === 'node-chat'
    ),
    'Step 2 group should be wired to primary chat node'
  );

  // Formatting directly also preserves custom text
  const customOnly = formatBusinessDnaCardContent(ctx, 'My custom studio launch reminder');
  assert.match(customOnly, /--- My Custom Notes ---/);
  assert.match(customOnly, /My custom studio launch reminder/);
});

test('upsertInspirationReferenceCardOnBoard replaces generic placeholder, wires Step 1, and hydrates format metadata', () => {
  const ctx = buildCreatorNervousSystemContext(null, MOCK_BRAND, null);
  const board = createStarterBoard();

  const analyzing = upsertInspirationReferenceCardOnBoard(
    board,
    {
      id: 'reel-1',
      shortcode: 'ABC123',
      title: 'Split-Screen Morning Routine',
      creatorHandle: 'fitcreator',
      views: 420000,
      thumbnailUrl: '/api/reels/ABC123/thumb',
      url: 'https://www.instagram.com/reel/ABC123/',
    },
    { status: 'analyzing' }
  );

  assert.equal(
    analyzing.board.nodes.some((n) => n.title === 'Drop Your Idea Here'),
    false,
    'Generic placeholder should be replaced by real Reference Reel card'
  );
  const refCard = analyzing.board.nodes.find((n) => n.id === analyzing.referenceNodeId);
  assert.ok(refCard);
  assert.equal(refCard.analysisStatus, 'analyzing');
  assert.ok(
    analyzing.board.edges.some(
      (e) => e.sourceType === 'group' && e.sourceId === analyzing.inspirationGroupId && e.targetId === 'node-chat'
    ),
    'Step 1 group should be wired to primary chat node'
  );

  const analysis = sanitizeInspirationAnalysisResult(
    {
      detectedFormat: 'split_screen_dual_scene',
      formatLabel: 'Side-by-Side Dual Scene',
      hasSpokenDialogue: false,
      whyItWorked: ['Instant visual contrast between Version A and Version B'],
      hookBreakdown: {
        visualHook: 'Split frame opens immediately on two contrasting training setups.',
        textOrSpokenHook: 'Why 90% burn out vs. how hybrids train',
        whyItStopsScroll: 'Viewers scan both halves simultaneously to spot the difference.',
      },
      visualAndSceneStructure: [
        'Left Screen: Exhausted random HIIT session.',
        'Right Screen: Structured Zone 2 + strength block.',
      ],
      ctaAndPayoff: 'Comment PLAN for the split.',
      dnaConnectionAngle: 'Directly contrasts PeakForm Lab structured coaching against random workouts.',
      interviewPrompt: 'I broke down this side-by-side Reel — drop your raw messy thoughts below!',
    },
    { id: 'reel-1', shortcode: 'ABC123', title: 'Split-Screen Morning Routine', creatorHandle: 'fitcreator' },
    ctx
  );

  const hydrated = upsertInspirationReferenceCardOnBoard(
    analyzing.board,
    { id: 'reel-1', shortcode: 'ABC123', title: 'Split-Screen Morning Routine', creatorHandle: 'fitcreator' },
    { status: 'ready', analysis }
  );

  const hydratedCard = hydrated.board.nodes.find((n) => n.id === hydrated.referenceNodeId);
  assert.ok(hydratedCard);
  assert.equal(hydratedCard.analysisStatus, 'ready');
  assert.equal(hydratedCard.referenceAnalysis?.detectedFormat, 'split_screen_dual_scene');
  assert.match(hydratedCard.content, /Side-by-Side Dual Scene/);
});

test('buildFormatFidelitySystemPrompt enforces strict format-native instructions for silent text-overlay vs split-screen vs talking head', () => {
  const silentPrompt = buildFormatFidelitySystemPrompt({
    detectedFormat: 'silent_text_overlay',
    formatLabel: 'Silent Text-Overlay B-Roll',
    hasSpokenDialogue: false,
    visualAndSceneStructure: ['0:00-0:03: Coffee pour + hook text overlay'],
  });
  assert.match(silentPrompt, /SILENT TEXT-OVERLAY B-ROLL/i);
  assert.match(silentPrompt, /NEVER write a spoken talking-head monologue/i);
  assert.match(silentPrompt, /On-Screen Text Overlay/i);

  const splitPrompt = buildFormatFidelitySystemPrompt({
    detectedFormat: 'split_screen_dual_scene',
    formatLabel: 'Side-by-Side Dual Scene',
    hasSpokenDialogue: false,
    visualAndSceneStructure: ['Left: Version A', 'Right: Version B'],
  });
  assert.match(splitPrompt, /Left Screen \(Version A/i);
  assert.match(splitPrompt, /Right Screen \(Version B/i);

  const talkingPrompt = buildFormatFidelitySystemPrompt({
    detectedFormat: 'talking_head',
    formatLabel: 'Talking Head',
    hasSpokenDialogue: true,
    visualAndSceneStructure: ['Direct-to-camera hook'],
  });
  assert.match(talkingPrompt, /TALKING HEAD/i);
  assert.match(talkingPrompt, /Verbatim Spoken Script/i);
});

test('detectBusinessDetailsInUserMessage triggers Save to Creator DNA offer only when DNA has missing fields', () => {
  assert.equal(
    detectBusinessDetailsInUserMessage('I run a boutique coffee roastery for remote founders.', ['businessSummary', 'offer']),
    true
  );
  assert.equal(
    detectBusinessDetailsInUserMessage('Sounds great, make it funny!', ['businessSummary']),
    false
  );
  assert.equal(
    detectBusinessDetailsInUserMessage('I run a boutique coffee roastery for remote founders.', []),
    false
  );
});

test('buildCreatorNervousSystemContext and formatNervousSystemPrompt inject personalization and honor autoReferencePulseWinners toggle', () => {
  const pulseWithPosts = {
    latestSnapshot: {
      username: 'northstar',
      followersCount: 12000,
      recentPosts: [
        {
          id: 'r1',
          shortcode: 'WIN1',
          caption: 'My 35mm night workflow breakdown',
          viewsCount: 180000,
          likesCount: 9200,
          commentsCount: 410,
        },
        {
          id: 'r2',
          shortcode: 'AVG1',
          caption: 'Regular upload',
          viewsCount: 12000,
          likesCount: 500,
          commentsCount: 22,
        },
      ],
    },
  } as any;

  const personalizationWithPulse = {
    identityVoice: {
      tabooWords: ['delve', 'unlock', 'synergy'],
      savedCtas: [{ id: 'c1', label: 'Lead Magnet', text: 'Comment LUTS for the pack', type: 'dm_keyword' as const, isDefault: true }],
      contentOutputLanguage: 'German',
    },
    gearFormat: {
      cameraBody: 'Sony FX3',
      primaryLens: '35mm f/1.4 GM',
      microphone: 'DJI Mic 2',
      lightingStyle: 'Dark Directional Key + Negative Fill',
      editingSoftware: 'DaVinci Resolve' as const,
      defaultAudioFormat: 'wav' as const,
      speakingPaceWpm: 150 as const,
      primaryFormat: 'cinematic_visual' as const,
      defaultRuntimeSec: 30 as const,
    },
    visualKit: {
      primaryAccentHex: '#F59E0B',
      secondaryAccentHex: '#22D3EE',
      fontPairingId: 'combo-editorial-noir',
      defaultAspectRatio: '4:5' as const,
      defaultSlideCount: 7 as const,
      scrimIntensity: 'balanced' as const,
      watermarkHandle: '@northstar',
      showWatermark: true,
    },
    channelsRhythm: {
      activePlatforms: ['ig' as const, 'yt_shorts' as const],
      igListFormat: 'emoji' as const,
      hashtagStrategy: 'niche_3_5' as const,
      weeklyPostingGoal: 4,
      contentMix: { attract: 40, nurture: 35, positioning: 25 },
      defaultPostingTime: '18:00',
      preferredFilmingDays: ['Tue' as const, 'Thu' as const],
    },
    aiWorkspace: {
      dmAutopilotMode: 'hook' as const,
      dmPreferredFormats: ['cinematic_visual' as const],
      coachingStyle: 'fast_executor' as const,
      autoReferencePulseWinners: true,
      defaultStartPage: 'discover' as const,
    },
  };

  const ctxWithPulse = buildCreatorNervousSystemContext(
    null,
    MOCK_BRAND,
    pulseWithPosts,
    'Max',
    personalizationWithPulse
  );
  assert.equal(ctxWithPulse.contentOutputLanguage, 'German');
  assert.deepEqual(ctxWithPulse.tabooWords, ['delve', 'unlock', 'synergy']);
  assert.equal(
    ctxWithPulse.gearSummary,
    'Sony FX3 · 35mm f/1.4 GM · DJI Mic 2 · Dark Directional Key + Negative Fill'
  );
  assert.equal(ctxWithPulse.editingSoftware, 'DaVinci Resolve');
  assert.equal(ctxWithPulse.coachingStyle, 'fast_executor');
  assert.ok(ctxWithPulse.channelPulseHighlights.length > 0);

  const promptWithPulse = formatNervousSystemPrompt(ctxWithPulse);
  assert.match(promptWithPulse, /Content Output Language:.*German/);
  assert.match(promptWithPulse, /Taboo Words \/ Never Say: delve, unlock, synergy/);
  assert.match(promptWithPulse, /Primary Video Editor: DaVinci Resolve/);
  assert.match(promptWithPulse, /Comment LUTS for the pack/);
  assert.match(promptWithPulse, /Coaching Style Preference: fast_executor/);

  const ctxWithoutPulse = buildCreatorNervousSystemContext(
    null,
    MOCK_BRAND,
    pulseWithPosts,
    'Max',
    {
      ...personalizationWithPulse,
      aiWorkspace: {
        ...personalizationWithPulse.aiWorkspace,
        autoReferencePulseWinners: false,
      },
    }
  );
  assert.deepEqual(ctxWithoutPulse.channelPulseHighlights, []);
});

