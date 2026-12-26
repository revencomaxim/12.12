import type {
  CoachingStyle,
  CreatorProfileRecord,
  DefaultRuntimeSec,
  DmAutopilotMode,
  EditingSoftwareOption,
  GearPrimaryFormat,
  HashtagStrategy,
  SavedCtaItem,
  SpeakingPaceWpm,
  WeekdayCode,
} from '../types/creatorPersonalization';
import { translateFromActiveLanguage } from '../i18n/activeUiLanguageStore.ts';
import type { InstagramPulseAnalysis } from './instagramPulseUtils';
import { getPulsePostDisplayTitle, type ComputedPulseAnalytics } from './pulseAnalytics';

export type DnaPersonalizationSubTabId =
  | 'identity-voice'
  | 'gear-format'
  | 'visual-kit'
  | 'channels-rhythm'
  | 'ai-workspace';

export type CreatorDnaPresetId =
  | 'authority-educator'
  | 'visual-storyteller'
  | 'founder-growth'
  | 'product-demo-creator';

export interface CreatorDnaQuickPreset {
  id: CreatorDnaPresetId;
  label: string;
  tagline: string;
  formatBadge: string;
  niche: string;
  brandIdentity: {
    positioning: string;
    visualVibe: string;
    targetAudience: string;
    coreOffers: string;
    toneOfVoice: string;
  };
  tabooWords: string[];
  savedCtas: SavedCtaItem[];
  gearFormat: {
    lightingStyle: string;
    primaryFormat: GearPrimaryFormat;
    speakingPaceWpm: SpeakingPaceWpm;
    defaultRuntimeSec: DefaultRuntimeSec;
    editingSoftware: EditingSoftwareOption;
  };
  channelsRhythm: {
    weeklyPostingGoal: number;
    contentMix: { attract: number; nurture: number; positioning: number };
    defaultPostingTime: string;
    preferredFilmingDays: WeekdayCode[];
    hashtagStrategy: HashtagStrategy;
  };
  aiWorkspace: {
    coachingStyle: CoachingStyle;
    dmAutopilotMode: DmAutopilotMode;
    autoReferencePulseWinners: boolean;
  };
}

export const CREATOR_DNA_QUICK_PRESETS: readonly CreatorDnaQuickPreset[] = [
  {
    id: 'authority-educator',
    label: 'Authority Educator',
    tagline: 'Sharp talking-head breakdowns that convert viewers into DM leads.',
    formatBadge: 'Talking Head · 45s',
    niche: 'Creator Strategy & Content Systems',
    brandIdentity: {
      positioning: 'Turns complex frameworks into clear 45-second playbooks creators can apply today.',
      visualVibe: 'High-contrast desk studio, warm directional key light, crisp subtitle pacing.',
      targetAudience: 'Ambitious solo creators and educators who want repeatable reach without burnout.',
      coreOffers: 'Weekly growth newsletter, 1-on-1 strategy sprint, Creator Systems toolkit',
      toneOfVoice: 'Direct, tactical, zero-fluff, evidence-backed, conversational mentor.',
    },
    tabooWords: ['game-changer', 'secret hack', 'delve', 'unlock', 'skyrocket'],
    savedCtas: [
      {
        id: 'preset-cta-guide',
        label: 'DM Blueprint',
        text: 'Comment "PLAYBOOK" and I will DM you the exact breakdown.',
        type: 'dm_keyword',
        isDefault: true,
      },
      {
        id: 'preset-cta-save',
        label: 'Save for Shoot Day',
        text: 'Save this so you have the structure before your next shoot.',
        type: 'follow',
      },
    ],
    gearFormat: {
      lightingStyle: 'Dark Directional Key + Negative Fill',
      primaryFormat: 'talking_head',
      speakingPaceWpm: 150,
      defaultRuntimeSec: 45,
      editingSoftware: 'DaVinci Resolve',
    },
    channelsRhythm: {
      weeklyPostingGoal: 4,
      contentMix: { attract: 45, nurture: 35, positioning: 20 },
      defaultPostingTime: '18:00',
      preferredFilmingDays: ['Tue', 'Thu'],
      hashtagStrategy: 'niche_3_5',
    },
    aiWorkspace: {
      coachingStyle: 'direct_director',
      dmAutopilotMode: 'hook',
      autoReferencePulseWinners: true,
    },
  },
  {
    id: 'visual-storyteller',
    label: 'Visual Storyteller',
    tagline: 'Moody shot-first Reels driven by pacing, sound design, and crisp VO.',
    formatBadge: 'Cinematic · 30s',
    niche: 'Filmmaking & Visual Storytelling',
    brandIdentity: {
      positioning: 'Crafts atmospheric micro-films that prove one great frame beats ten loud gimmicks.',
      visualVibe: 'Moody shadow contrast, intentional negative fill, clean handheld B-roll, film grain.',
      targetAudience: 'Filmmakers, creative directors, and visual creators leveling up their framing and pacing.',
      coreOffers: 'Lighting & LUT kit, Storyboard templates, Visual Direction workshop',
      toneOfVoice: 'Calm, observant, cinematic, concise sentences with strong visual imagery.',
    },
    tabooWords: ['mind-blowing', 'crush it', 'viral hack', 'insane trick', 'delve'],
    savedCtas: [
      {
        id: 'preset-cta-lut',
        label: 'Lighting Breakdown',
        text: 'Comment "FRAME" for the full lens, lighting, and shot list.',
        type: 'dm_keyword',
        isDefault: true,
      },
      {
        id: 'preset-cta-follow',
        label: 'Follow Series',
        text: 'Follow for the next frame-by-frame visual breakdown.',
        type: 'follow',
      },
    ],
    gearFormat: {
      lightingStyle: 'Dark Directional Key + Negative Fill',
      primaryFormat: 'cinematic_visual',
      speakingPaceWpm: 125,
      defaultRuntimeSec: 30,
      editingSoftware: 'DaVinci Resolve',
    },
    channelsRhythm: {
      weeklyPostingGoal: 3,
      contentMix: { attract: 50, nurture: 30, positioning: 20 },
      defaultPostingTime: '19:00',
      preferredFilmingDays: ['Wed', 'Sat'],
      hashtagStrategy: 'niche_3_5',
    },
    aiWorkspace: {
      coachingStyle: 'calm_strategist',
      dmAutopilotMode: 'lighting',
      autoReferencePulseWinners: true,
    },
  },
  {
    id: 'founder-growth',
    label: 'Founder & Brand',
    tagline: 'Build-in-public stories and bold POV hooks that drive inbound demand.',
    formatBadge: 'VO + Talking · 45s',
    niche: 'Founder Growth & Build in Public',
    brandIdentity: {
      positioning: 'Shares transparent founder lessons, real numbers, and product decisions in public.',
      visualVibe: 'Clean natural window light, real workspace B-roll, crisp screen callouts.',
      targetAudience: 'Founders, operators, and indie builders turning organic content into inbound pipeline.',
      coreOffers: 'Product waitlist, Flagship SaaS platform, Founder advisory',
      toneOfVoice: 'Candid, sharp, high-agency, grounded in real metrics and lived mistakes.',
    },
    tabooWords: ['synergy', 'game-changer', 'hustle porn', 'unlock', 'crushing it'],
    savedCtas: [
      {
        id: 'preset-cta-demo',
        label: 'DM Access',
        text: 'Comment "BUILD" and I will send the exact workflow + link.',
        type: 'dm_keyword',
        isDefault: true,
      },
      {
        id: 'preset-cta-link',
        label: 'Try Free',
        text: 'Link in bio to try the full workflow yourself.',
        type: 'link',
      },
    ],
    gearFormat: {
      lightingStyle: 'Natural Window Light',
      primaryFormat: 'talking_head',
      speakingPaceWpm: 150,
      defaultRuntimeSec: 45,
      editingSoftware: 'CapCut',
    },
    channelsRhythm: {
      weeklyPostingGoal: 5,
      contentMix: { attract: 40, nurture: 35, positioning: 25 },
      defaultPostingTime: '17:30',
      preferredFilmingDays: ['Mon', 'Wed', 'Fri'],
      hashtagStrategy: 'none',
    },
    aiWorkspace: {
      coachingStyle: 'fast_executor',
      dmAutopilotMode: 'board',
      autoReferencePulseWinners: true,
    },
  },
  {
    id: 'product-demo-creator',
    label: 'Fast Product Demo',
    tagline: 'Punchy 20–30s visual proofs showing before/after transformation fast.',
    formatBadge: 'VO + B-Roll · 30s',
    niche: 'Tech, Tools & Product Workflows',
    brandIdentity: {
      positioning: 'Shows tangible before-and-after results in the first 3 seconds with zero filler.',
      visualVibe: 'Bright studio tabletop, tight macro product shots, snappy jump cuts and motion captions.',
      targetAudience: 'Busy pros and enthusiasts looking for faster workflows and proven tools.',
      coreOffers: 'Curated gear guide, Affiliate tool stack, Sponsor product spotlights',
      toneOfVoice: 'Energetic, crystal clear, benefit-first, tight punchy phrasing.',
    },
    tabooWords: ['best ever', 'game-changer', 'you need this now', 'mind-blowing', 'delve'],
    savedCtas: [
      {
        id: 'preset-cta-tool',
        label: 'DM Tool Link',
        text: 'Comment "LINK" and I will DM you the exact setup.',
        type: 'dm_keyword',
        isDefault: true,
      },
      {
        id: 'preset-cta-save-demo',
        label: 'Bookmark Setup',
        text: 'Save this demo so you can replicate the workflow later.',
        type: 'follow',
      },
    ],
    gearFormat: {
      lightingStyle: 'Clean Studio Softbox',
      primaryFormat: 'vo_broll',
      speakingPaceWpm: 175,
      defaultRuntimeSec: 30,
      editingSoftware: 'CapCut',
    },
    channelsRhythm: {
      weeklyPostingGoal: 5,
      contentMix: { attract: 55, nurture: 25, positioning: 20 },
      defaultPostingTime: '18:30',
      preferredFilmingDays: ['Tue', 'Thu', 'Sat'],
      hashtagStrategy: 'niche_3_5',
    },
    aiWorkspace: {
      coachingStyle: 'fast_executor',
      dmAutopilotMode: 'default',
      autoReferencePulseWinners: true,
    },
  },
];

export function getCreatorDnaPresetById(
  presetId: CreatorDnaPresetId
): CreatorDnaQuickPreset | undefined {
  return CREATOR_DNA_QUICK_PRESETS.find((preset) => preset.id === presetId);
}

function pickValue(existing: string | undefined, incoming: string, replace: boolean): string {
  const trimmed = (existing || '').trim();
  if (!replace && trimmed.length > 0) return trimmed;
  return incoming;
}

export function applyCreatorDnaPreset(
  record: CreatorProfileRecord,
  presetId: CreatorDnaPresetId,
  mode: 'fill-missing' | 'replace' = 'fill-missing',
  nowIso = new Date().toISOString()
): CreatorProfileRecord {
  const preset = getCreatorDnaPresetById(presetId);
  if (!preset) return record;

  const replace = mode === 'replace';
  const existingIdentity = record.brandIdentity;
  const existingP = record.personalization;

  const mergedTabooWords = replace
    ? [...preset.tabooWords]
    : existingP.identityVoice.tabooWords.length > 0
      ? existingP.identityVoice.tabooWords
      : [...preset.tabooWords];

  const mergedCtas = replace
    ? preset.savedCtas.map((cta) => ({ ...cta }))
    : existingP.identityVoice.savedCtas.length > 0
      ? existingP.identityVoice.savedCtas
      : preset.savedCtas.map((cta) => ({ ...cta }));

  const hasCustomGearLighting = Boolean(existingP.gearFormat.lightingStyle?.trim());

  return {
    ...record,
    niche: pickValue(record.niche, preset.niche, replace),
    brandIdentity: {
      ...existingIdentity,
      // Always preserve the user's own brand/channel name if already named
      brandName: existingIdentity.brandName?.trim() || record.name || preset.label,
      positioning: pickValue(existingIdentity.positioning, preset.brandIdentity.positioning, replace),
      visualVibe: pickValue(existingIdentity.visualVibe, preset.brandIdentity.visualVibe, replace),
      targetAudience: pickValue(
        existingIdentity.targetAudience,
        preset.brandIdentity.targetAudience,
        replace
      ),
      coreOffers: pickValue(existingIdentity.coreOffers, preset.brandIdentity.coreOffers, replace),
      toneOfVoice: pickValue(existingIdentity.toneOfVoice, preset.brandIdentity.toneOfVoice, replace),
    },
    personalization: {
      ...existingP,
      identityVoice: {
        ...existingP.identityVoice,
        tabooWords: mergedTabooWords,
        savedCtas: mergedCtas,
      },
      gearFormat: {
        ...existingP.gearFormat,
        lightingStyle:
          replace || !hasCustomGearLighting
            ? preset.gearFormat.lightingStyle
            : existingP.gearFormat.lightingStyle,
        primaryFormat: replace ? preset.gearFormat.primaryFormat : existingP.gearFormat.primaryFormat || preset.gearFormat.primaryFormat,
        speakingPaceWpm: replace
          ? preset.gearFormat.speakingPaceWpm
          : existingP.gearFormat.speakingPaceWpm || preset.gearFormat.speakingPaceWpm,
        defaultRuntimeSec: replace
          ? preset.gearFormat.defaultRuntimeSec
          : existingP.gearFormat.defaultRuntimeSec || preset.gearFormat.defaultRuntimeSec,
        editingSoftware:
          replace || existingP.gearFormat.editingSoftware === 'Other'
            ? preset.gearFormat.editingSoftware
            : existingP.gearFormat.editingSoftware,
      },
      channelsRhythm: {
        ...existingP.channelsRhythm,
        weeklyPostingGoal: replace
          ? preset.channelsRhythm.weeklyPostingGoal
          : existingP.channelsRhythm.weeklyPostingGoal || preset.channelsRhythm.weeklyPostingGoal,
        contentMix: replace
          ? { ...preset.channelsRhythm.contentMix }
          : existingP.channelsRhythm.contentMix,
        defaultPostingTime:
          replace || !existingP.channelsRhythm.defaultPostingTime
            ? preset.channelsRhythm.defaultPostingTime
            : existingP.channelsRhythm.defaultPostingTime,
        preferredFilmingDays:
          replace || existingP.channelsRhythm.preferredFilmingDays.length === 0
            ? [...preset.channelsRhythm.preferredFilmingDays]
            : existingP.channelsRhythm.preferredFilmingDays,
        hashtagStrategy: replace
          ? preset.channelsRhythm.hashtagStrategy
          : existingP.channelsRhythm.hashtagStrategy,
      },
      aiWorkspace: {
        ...existingP.aiWorkspace,
        coachingStyle: replace
          ? preset.aiWorkspace.coachingStyle
          : existingP.aiWorkspace.coachingStyle,
        dmAutopilotMode: replace
          ? preset.aiWorkspace.dmAutopilotMode
          : existingP.aiWorkspace.dmAutopilotMode,
        autoReferencePulseWinners: replace
          ? preset.aiWorkspace.autoReferencePulseWinners
          : existingP.aiWorkspace.autoReferencePulseWinners,
      },
    },
    updatedAt: nowIso,
  };
}

export interface CreatorDnaReadinessCheck {
  id: string;
  label: string;
  tab: DnaPersonalizationSubTabId;
  completed: boolean;
  hint: string;
}

export interface CreatorDnaReadinessReport {
  score: number;
  completedCount: number;
  totalCount: number;
  statusLabel: 'Needs Setup' | 'Starter' | 'Calibrated' | 'Studio-Ready';
  nextActionHint: string;
  checks: CreatorDnaReadinessCheck[];
  missingChecks: CreatorDnaReadinessCheck[];
}

export function computeCreatorDnaReadiness(
  record: CreatorProfileRecord
): CreatorDnaReadinessReport {
  const b = record.brandIdentity;
  const p = record.personalization;
  const cleanHandle = (record.instagramHandle || '').replace(/^@+/, '').trim();
  const hasRealHandle =
    cleanHandle.length >= 2 &&
    !['creator', 'handle', 'username', 'yourhandle'].includes(cleanHandle.toLowerCase());

  const hasBrandNiche = Boolean(record.niche.trim() && b.positioning.trim());
  const hasAudienceOffer = Boolean(b.targetAudience.trim() && b.coreOffers.trim());
  const hasVoiceTone = Boolean(
    b.toneOfVoice.trim() ||
      (record.voiceDna &&
        (record.voiceDna.toneAndEnergy?.trim() ||
          (Array.isArray(record.voiceDna.summaryRules) &&
            record.voiceDna.summaryRules.length > 0)))
  );
  const hasCtaGuardrails =
    p.identityVoice.savedCtas.length > 0 && p.identityVoice.tabooWords.length > 0;
  const hasGearSpec = Boolean(
    p.gearFormat.lightingStyle.trim() ||
      p.gearFormat.cameraBody.trim() ||
      p.gearFormat.microphone.trim()
  );
  const hasVisualIdentity = Boolean(
    b.visualVibe.trim() ||
      (p.visualKit.primaryAccentHex.trim() && p.visualKit.watermarkHandle.trim())
  );
  const hasRhythm =
    p.channelsRhythm.activePlatforms.length > 0 &&
    p.channelsRhythm.weeklyPostingGoal > 0 &&
    p.channelsRhythm.preferredFilmingDays.length > 0;

  const checks: CreatorDnaReadinessCheck[] = [
    {
      id: 'brand-niche',
      label: translateFromActiveLanguage('settings:dnaChecks.brandNiche.label', undefined, 'Niche & Positioning'),
      tab: 'identity-voice',
      completed: hasBrandNiche,
      hint: translateFromActiveLanguage('settings:dnaChecks.brandNiche.hint', undefined, 'Set your Primary Niche and 1-sentence Positioning so hooks stay sharp.'),
    },
    {
      id: 'audience-offer',
      label: translateFromActiveLanguage('settings:dnaChecks.audienceOffer.label', undefined, 'Audience & Offer'),
      tab: 'identity-voice',
      completed: hasAudienceOffer,
      hint: translateFromActiveLanguage('settings:dnaChecks.audienceOffer.hint', undefined, 'Define who watches and what offer/lead magnet Reels point toward.'),
    },
    {
      id: 'voice-tone',
      label: translateFromActiveLanguage('settings:dnaChecks.voiceTone.label', undefined, 'Voice & Tone'),
      tab: 'identity-voice',
      completed: hasVoiceTone,
      hint: translateFromActiveLanguage('settings:dnaChecks.voiceTone.hint', undefined, 'Describe your speaking tone or calibrate Voice DNA from past scripts.'),
    },
    {
      id: 'cta-guardrails',
      label: translateFromActiveLanguage('settings:dnaChecks.ctaGuardrails.label', undefined, 'CTAs & Taboo Words'),
      tab: 'identity-voice',
      completed: hasCtaGuardrails,
      hint: translateFromActiveLanguage('settings:dnaChecks.ctaGuardrails.hint', undefined, 'Add at least one Saved CTA and words to ban from generated scripts.'),
    },
    {
      id: 'ig-handle',
      label: translateFromActiveLanguage('settings:dnaChecks.igHandle.label', undefined, 'Instagram Handle'),
      tab: 'identity-voice',
      completed: hasRealHandle,
      hint: translateFromActiveLanguage('settings:dnaChecks.igHandle.hint', undefined, 'Link your @handle so Channel Pulse and outlier tracking stay scoped to you.'),
    },
    {
      id: 'gear-format',
      label: translateFromActiveLanguage('settings:dnaChecks.gearFormat.label', undefined, 'Gear & Lighting'),
      tab: 'gear-format',
      completed: hasGearSpec,
      hint: translateFromActiveLanguage('settings:dnaChecks.gearFormat.hint', undefined, 'Pick your lighting style or camera kit for realistic Scene Director cues.'),
    },
    {
      id: 'visual-kit',
      label: translateFromActiveLanguage('settings:dnaChecks.visualKit.label', undefined, 'Visual Vibe & Kit'),
      tab: 'visual-kit',
      completed: hasVisualIdentity,
      hint: translateFromActiveLanguage('settings:dnaChecks.visualKit.hint', undefined, 'Set Visual Vibe or watermark handle for consistent carousels and frames.'),
    },
    {
      id: 'channels-rhythm',
      label: translateFromActiveLanguage('settings:dnaChecks.channelsRhythm.label', undefined, 'Cadence & Filming Days'),
      tab: 'channels-rhythm',
      completed: hasRhythm,
      hint: translateFromActiveLanguage('settings:dnaChecks.channelsRhythm.hint', undefined, 'Choose your weekly posting goal and preferred filming days.'),
    },
  ];

  const completedCount = checks.filter((c) => c.completed).length;
  const totalCount = checks.length;
  const score = Math.round((completedCount / totalCount) * 100);
  const missingChecks = checks.filter((c) => !c.completed);

  let statusLabel: CreatorDnaReadinessReport['statusLabel'] = translateFromActiveLanguage(
    'settings:dnaChecks.statusNeedsSetup',
    undefined,
    'Needs Setup'
  ) as CreatorDnaReadinessReport['statusLabel'];
  if (score >= 88) {
    statusLabel = translateFromActiveLanguage(
      'settings:dnaChecks.statusStudioReady',
      undefined,
      'Studio-Ready'
    ) as CreatorDnaReadinessReport['statusLabel'];
  } else if (score >= 60) {
    statusLabel = translateFromActiveLanguage(
      'settings:dnaChecks.statusCalibrated',
      undefined,
      'Calibrated'
    ) as CreatorDnaReadinessReport['statusLabel'];
  } else if (score >= 25) {
    statusLabel = translateFromActiveLanguage(
      'settings:dnaChecks.statusStarter',
      undefined,
      'Starter'
    ) as CreatorDnaReadinessReport['statusLabel'];
  }

  const nextActionHint =
    missingChecks.length > 0
      ? missingChecks[0].hint
      : translateFromActiveLanguage(
          'settings:dnaChecks.studioReadyHint',
          undefined,
          'Creator DNA is studio-ready — every script, storyboard, and Pulse brief will match your voice.'
        );

  return {
    score,
    completedCount,
    totalCount,
    statusLabel,
    nextActionHint,
    checks,
    missingChecks,
  };
}

export function buildCreatorDnaBriefText(record: CreatorProfileRecord): string {
  const b = record.brandIdentity;
  const p = record.personalization;
  const handle = record.instagramHandle?.trim()
    ? `@${record.instagramHandle.replace(/^@+/, '').trim()}`
    : 'Not linked';
  const defaultCta =
    p.identityVoice.savedCtas.find((c) => c.isDefault) || p.identityVoice.savedCtas[0];

  const lines: string[] = [
    `CREATOR DNA BRIEF — ${b.brandName || record.name || 'Creator Profile'}`,
    `Handle: ${handle} | Primary Niche: ${record.niche || 'Unset'}`,
    `Language: ${p.identityVoice.contentOutputLanguage || 'English'}`,
    '',
    `Positioning: ${b.positioning || '—'}`,
    `Target Audience: ${b.targetAudience || '—'}`,
    `Core Offers: ${b.coreOffers || '—'}`,
    `Tone of Voice: ${b.toneOfVoice || '—'}`,
    `Visual Vibe: ${b.visualVibe || '—'}`,
    '',
    `Format & Delivery: ${p.gearFormat.primaryFormat.replace(/_/g, ' ')} · ${p.gearFormat.defaultRuntimeSec}s target · ${p.gearFormat.speakingPaceWpm} WPM`,
    `Lighting / Setup: ${p.gearFormat.lightingStyle || 'Unspecified'}${p.gearFormat.cameraBody ? ` · ${p.gearFormat.cameraBody}` : ''}`,
    `Default CTA: ${defaultCta ? `${defaultCta.label} — "${defaultCta.text}"` : 'None set'}`,
    `Avoid / Taboo Words: ${p.identityVoice.tabooWords.length > 0 ? p.identityVoice.tabooWords.join(', ') : 'None'}`,
    `Weekly Cadence: ${p.channelsRhythm.weeklyPostingGoal}x/wk · Film days: ${p.channelsRhythm.preferredFilmingDays.join(', ') || 'Flexible'} · Post @ ${p.channelsRhythm.defaultPostingTime}`,
  ];

  return lines.join('\n');
}

export interface ChannelPulseActionBlueprint {
  isReady: boolean;
  headline: string;
  targetDurationLabel: string;
  hookDirective: string;
  winningAngle: string;
  momentumTag: string;
  momentumTrend: 'up' | 'flat' | 'down';
  actionSteps: string[];
  copyableBriefText: string;
}

export function buildChannelPulseActionBlueprint(
  analytics: ComputedPulseAnalytics,
  handle: string,
  analysis?: InstagramPulseAnalysis | null
): ChannelPulseActionBlueprint {
  const cleanHandle = handle.replace(/^@+/, '').trim();
  const handleLabel = cleanHandle ? `@${cleanHandle}` : 'your channel';

  if (analytics.totalReels === 0) {
    const actionSteps = [
      `Connect ${handleLabel} and run Sync Now to pull your recent Reels.`,
      'Import exact Insights views (optional) to sharpen outlier multipliers.',
      'Replicate your top 1.5x+ outlier directly inside Script Studio.',
    ];
    return {
      isReady: false,
      headline: `Sync ${handleLabel} to generate your publish-ready Next-Video Blueprint`,
      targetDurationLabel: 'Sync Reels first',
      hookDirective: 'Once synced, Pulse isolates the caption & hook pattern driving your highest views.',
      winningAngle: 'No outlier Reel detected yet',
      momentumTag: 'Awaiting Sync',
      momentumTrend: 'flat',
      actionSteps,
      copyableBriefText: [
        `CHANNEL PULSE BRIEF — ${handleLabel}`,
        'Status: Connect and sync your Instagram Reels to unlock your Next-Video Blueprint.',
        ...actionSteps.map((step, i) => `${i + 1}. ${step}`),
      ].join('\n'),
    };
  }

  const winner = analytics.winnerReel;
  const winnerTitle = winner ? getPulsePostDisplayTitle(winner) : analytics.signals.discussionDriver.headline;
  const ratioLabel =
    analytics.winnerOutlierRatio !== null ? `${analytics.winnerOutlierRatio.toFixed(1)}x median` : 'top performer';
  const durationHeadline = analytics.signals.durationSweetSpot.headline;
  const captionRule = analytics.signals.captionClarity.headline;
  const momentum = analytics.signals.momentumCadence;

  const firstPattern = analysis?.weeklyPatterns?.[0]?.trim();
  const hookDirective = firstPattern
    ? firstPattern
    : `${captionRule} — ${analytics.signals.captionClarity.detail}`;

  const headline = winner
    ? translateFromActiveLanguage(
        'workspace:channelPulse.nextReelReplicate',
        { ratio: ratioLabel, duration: durationHeadline },
        `Next Reel: Replicate your ${ratioLabel} angle at ${durationHeadline}`
      )
    : translateFromActiveLanguage(
        'workspace:channelPulse.nextReelTarget',
        { duration: durationHeadline, rule: captionRule.toLowerCase() },
        `Next Reel: Target ${durationHeadline} with ${captionRule.toLowerCase()}`
      );

  const momentumTag =
    momentum.trend === 'up'
      ? `Rising · ${momentum.badge}`
      : momentum.trend === 'down'
        ? `Re-ignite · ${momentum.badge}`
        : `Steady · ${momentum.badge}`;

  const actionSteps: string[] = [
    `Runtime target: Cut your next edit to ${durationHeadline} (${analytics.signals.durationSweetSpot.badge}).`,
    `Hook & caption rule: ${captionRule} — open on the exact tension from "${winnerTitle.slice(0, 72)}".`,
    `Discussion trigger: ${analytics.signals.discussionDriver.headline} (${analytics.signals.discussionDriver.badge}) — close with a direct comment CTA.`,
  ];

  const copyableBriefText = [
    `NEXT-VIDEO BLUEPRINT — ${handleLabel}`,
    `Directive: ${headline}`,
    `Winning Reference: "${winnerTitle}" (${ratioLabel})`,
    `Target Runtime: ${durationHeadline} (${analytics.signals.durationSweetSpot.badge})`,
    `Hook & Caption Rule: ${hookDirective}`,
    `Momentum: ${momentum.headline} (${momentum.badge})`,
    '',
    'EXECUTION CHECKLIST:',
    ...actionSteps.map((step, idx) => `${idx + 1}. ${step}`),
  ].join('\n');

  const normalizedMomentumTrend: 'up' | 'flat' | 'down' =
    momentum.trend === 'up' ? 'up' : momentum.trend === 'down' ? 'down' : 'flat';

  return {
    isReady: true,
    headline,
    targetDurationLabel: durationHeadline,
    hookDirective,
    winningAngle: winnerTitle,
    momentumTag,
    momentumTrend: normalizedMomentumTrend,
    actionSteps,
    copyableBriefText,
  };
}
