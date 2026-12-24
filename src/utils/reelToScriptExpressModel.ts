import { translateFromActiveLanguage } from '../i18n/activeUiLanguageStore.ts';
import { translateNicheFromActiveLanguage } from '../i18n/nicheLabels.ts';
import type { GlobalReelItem } from '../types/reelsFeed';
import type {
  ProductionFormat,
  ScriptBlueprint,
  TextHookOption,
  TextHookStyle,
  TimelineBeat,
} from '../types/script';
import type {
  BriefDurationSec,
  BriefReferenceReelInput,
  DeliveryToneKey,
  EndingStyleKey,
  ScriptCreativeBrief,
} from '../types/scriptBrief';
import { mapGlobalReelToBriefInput } from './scriptBriefModalUtils';

export type ExpressHookAngleId = 'curiosity' | 'contrarian' | 'story_proof';

export type ExpressShootStyleId = 'talking_head' | 'voiceover_broll' | 'hybrid';

export interface ExpressCreatorDnaInput {
  brandName?: string;
  handle?: string;
  primaryNiche?: string;
  secondaryNiches?: string[];
  targetAudience?: string;
  coreOffers?: string;
  toneOfVoice?: string;
  visualVibe?: string;
  gearFormat?: string;
  contentOutputLanguage?: string;
  tabooWords?: string[];
  dislikedFormats?: string[];
  dislikedStyles?: string[];
  dislikedArchetypes?: string[];
}

export interface ViralHookCandidate {
  id: string;
  angleId: ExpressHookAngleId;
  angleLabel: string;
  style: TextHookStyle;
  spokenHook: string;
  onScreenText: string;
  whyItWorks: string;
}

export interface SourceReelHookSummary {
  creatorHandle: string;
  title: string;
  originalHook: string;
  viewsLabel: string;
  outlierLabel: string | null;
  whyItWorked: string;
  detectedFormat: string;
}

export interface ExpressStarterReelPreset {
  id: string;
  badge: string;
  reel: GlobalReelItem;
}

export interface ExpressGeneratePayloadInput {
  profileId: string;
  reel: BriefReferenceReelInput;
  creatorDna: ExpressCreatorDnaInput;
  subjectTwist: string;
  selectedHook: ViralHookCandidate;
  targetDurationSec: BriefDurationSec;
  shootStyle: ExpressShootStyleId;
  endingStyle?: EndingStyleKey;
}

function cleanLine(value: unknown, fallback = ''): string {
  const s = String(value ?? '')
    .replace(/\s+/g, ' ')
    .replace(/^["'“”]+|["'“”]+$/g, '')
    .trim();
  return s || fallback;
}

function firstSentence(text: string, maxChars = 135): string {
  const cleaned = cleanLine(text);
  if (!cleaned) return '';
  const match = cleaned.match(/^(.+?[.!?])(?:\s|$)/);
  const candidate = match ? match[1] : cleaned;
  return candidate.length > maxChars ? `${candidate.slice(0, maxChars - 1).trimEnd()}…` : candidate;
}

export function formatCompactViews(views?: number | null): string {
  if (typeof views !== 'number' || !Number.isFinite(views) || views <= 0) return 'Standout';
  if (views >= 1_000_000) return `${(views / 1_000_000).toFixed(1).replace(/\.0$/, '')}M views`;
  if (views >= 1_000) return `${Math.round(views / 1_000)}K views`;
  return `${Math.round(views)} views`;
}

export function normalizeNicheLabel(creatorDna?: ExpressCreatorDnaInput | null): string {
  const raw = cleanLine(creatorDna?.primaryNiche || creatorDna?.brandName || '');
  if (!raw || /^custom niche$/i.test(raw) || /^creator studio$/i.test(raw)) {
    return 'short-form content';
  }
  return raw;
}

export function extractSourceReelViralHook(
  reelInput: BriefReferenceReelInput | GlobalReelItem
): SourceReelHookSummary {
  const isGlobal = 'creator_handle' in reelInput;
  const brief: BriefReferenceReelInput = isGlobal
    ? mapGlobalReelToBriefInput(reelInput as GlobalReelItem)
    : (reelInput as BriefReferenceReelInput);

  const handle = cleanLine(brief.creatorHandle, 'creator').replace(/^@+/, '');
  const breakdown =
    brief.aiBreakdown && typeof brief.aiBreakdown === 'object'
      ? (brief.aiBreakdown as Record<string, unknown>)
      : null;

  const breakdownHook = cleanLine(
    breakdown?.hook || breakdown?.openingHook || breakdown?.hookText || ''
  );
  const transcriptHook = firstSentence(brief.transcript || '');
  const titleHook = cleanLine(brief.title || '');
  const captionHook = firstSentence(brief.caption || '');

  const originalHook =
    breakdownHook ||
    transcriptHook ||
    titleHook ||
    captionHook ||
    'Open with an immediate visual pattern interrupt in the first 2 seconds.';

  const whyItWorked = cleanLine(
    breakdown?.whyItWorked ||
      breakdown?.retentionDriver ||
      breakdown?.pacingSummary ||
      'Fast opening tension followed by concrete visual proof before the 5-second drop-off point.'
  );

  const detectedFormat = cleanLine(
    breakdown?.format || brief.vaultCategory || 'Short-Form Viral Structure'
  );

  const outlier =
    typeof brief.outlierMultiplier === 'number' &&
    Number.isFinite(brief.outlierMultiplier) &&
    brief.outlierMultiplier >= 1.5
      ? `${brief.outlierMultiplier.toFixed(1).replace(/\.0$/, '')}x outlier`
      : null;

  return {
    creatorHandle: handle,
    title: titleHook || `@${handle} Viral Reel`,
    originalHook,
    viewsLabel: formatCompactViews(brief.views),
    outlierLabel: outlier,
    whyItWorked,
    detectedFormat,
  };
}

export function deriveDefaultSubjectTwist(
  reelInput: BriefReferenceReelInput | GlobalReelItem,
  creatorDna?: ExpressCreatorDnaInput | null
): string {
  const summary = extractSourceReelViralHook(reelInput);
  const niche = translateNicheFromActiveLanguage(normalizeNicheLabel(creatorDna));
  const audience = cleanLine(creatorDna?.targetAudience || '');
  const cleanTitle = summary.title.replace(/^@[\w.-]+\s*/i, '').trim();

  if (cleanTitle && cleanTitle.length >= 12 && !/^viral reel$/i.test(cleanTitle)) {
    const trimmed = cleanTitle.length > 72 ? `${cleanTitle.slice(0, 71).trimEnd()}…` : cleanTitle;
    return audience
      ? translateFromActiveLanguage(
          'studio:expressModel.adaptForNicheAudience',
          { title: trimmed, niche, audience },
          `Adapt "${trimmed}" for ${niche} (${audience})`
        )
      : translateFromActiveLanguage(
          'studio:expressModel.adaptForNiche',
          { title: trimmed, niche },
          `Adapt "${trimmed}" for ${niche}`
        );
  }
  return translateFromActiveLanguage(
    'studio:expressModel.highImpactLesson',
    { niche, handle: summary.creatorHandle },
    `One high-impact ${niche} lesson using @${summary.creatorHandle}'s viral hook structure`
  );
}

export function buildAdaptedViralHookCandidates(
  reelInput: BriefReferenceReelInput | GlobalReelItem,
  creatorDna?: ExpressCreatorDnaInput | null,
  subjectTwist?: string
): ViralHookCandidate[] {
  const niche = translateNicheFromActiveLanguage(normalizeNicheLabel(creatorDna));
  const audience = cleanLine(
    creatorDna?.targetAudience ||
      translateFromActiveLanguage('studio:expressModel.defaultAudience', undefined, 'creators')
  );
  const topic = cleanLine(subjectTwist || '')
    .replace(/^Adapt\s+"[^"]+"\s+for\s+/i, '')
    .trim();
  const focus = topic && topic.length <= 56 ? topic : niche;

  return [
    {
      id: 'hook-curiosity',
      angleId: 'curiosity',
      angleLabel: translateFromActiveLanguage('studio:expressModel.angleCuriosity', undefined, 'Curiosity Gap'),
      style: 'curious',
      spokenHook: translateFromActiveLanguage(
        'studio:expressModel.spokenCuriosity',
        { focus },
        `Most people in ${focus} miss this one 3-second shift — watch what changes when you flip it.`
      ),
      onScreenText: translateFromActiveLanguage(
        'studio:expressModel.onScreenCuriosity',
        { niche: niche.toUpperCase().slice(0, 22) },
        `THE 3-SECOND ${niche.toUpperCase().slice(0, 22)} SHIFT`
      ),
      whyItWorks: translateFromActiveLanguage(
        'studio:expressModel.whyCuriosity',
        undefined,
        'Opens an immediate curiosity loop that forces viewers past the 3-second scroll threshold.'
      ),
    },
    {
      id: 'hook-contrarian',
      angleId: 'contrarian',
      angleLabel: translateFromActiveLanguage('studio:expressModel.angleContrarian', undefined, 'Contrarian Take'),
      style: 'controversial',
      spokenHook: translateFromActiveLanguage(
        'studio:expressModel.spokenContrarian',
        { niche, audience },
        `Stop copying generic ${niche} advice — here is the simpler move ${audience} actually respond to.`
      ),
      onScreenText: translateFromActiveLanguage(
        'studio:expressModel.onScreenContrarian',
        { niche: niche.toUpperCase().slice(0, 18) },
        `STOP DOING ${niche.toUpperCase().slice(0, 18)} LIKE THIS`
      ),
      whyItWorks: translateFromActiveLanguage(
        'studio:expressModel.whyContrarian',
        undefined,
        'Challenges a familiar habit head-on to trigger instant comments, saves, and re-watches.'
      ),
    },
    {
      id: 'hook-story-proof',
      angleId: 'story_proof',
      angleLabel: translateFromActiveLanguage('studio:expressModel.angleStoryProof', undefined, 'Story & Proof'),
      style: 'story',
      spokenHook: translateFromActiveLanguage(
        'studio:expressModel.spokenStoryProof',
        { niche },
        `I tested this exact ${niche} breakdown this week, and one tiny beat doubled watch time.`
      ),
      onScreenText: translateFromActiveLanguage(
        'studio:expressModel.onScreenStoryProof',
        undefined,
        'WHAT ACTUALLY WORKED THIS WEEK'
      ),
      whyItWorks: translateFromActiveLanguage(
        'studio:expressModel.whyStoryProof',
        undefined,
        'Anchors authority in real-world proof so viewers stay for the specific takeaway.'
      ),
    },
  ];
}

export function buildStarterViralReelsForNiche(nicheInput?: string): ExpressStarterReelPreset[] {
  const niche = cleanLine(nicheInput, 'Creator Growth');
  const cleanNiche =
    /^custom niche$/i.test(niche) || /^creator studio$/i.test(niche) ? 'Creator Growth' : niche;
  const nowIso = new Date().toISOString();

  const makeStarter = (spec: {
    shortcode: string;
    handle: string;
    title: string;
    caption: string;
    transcript: string;
    views: number;
    likes: number;
    comments: number;
    engagementRate: number;
    outlierScore: number;
    durationSec: number;
    category: string;
    hook: string;
    whyItWorked: string;
  }): GlobalReelItem =>
    ({
      shortcode: spec.shortcode,
      creator_handle: spec.handle,
      title: spec.title,
      caption: spec.caption,
      transcript: spec.transcript,
      views: spec.views,
      likes: spec.likes,
      comments: spec.comments,
      engagement_rate: spec.engagementRate,
      outlier_score: spec.outlierScore,
      duration_sec: spec.durationSec,
      permalink: `https://www.instagram.com/reel/${spec.shortcode}/`,
      thumb_r2_url: null,
      video_r2_url: null,
      video_cached: false,
      posted_at: nowIso,
      last_stats_refresh_at: nowIso,
      vault_category: spec.category,
      ai_breakdown: {
        hook: spec.hook,
        whyItWorked: spec.whyItWorked,
      },
    }) as unknown as GlobalReelItem;

  return [
    {
      id: 'starter-pattern-interrupt',
      badge: '3.8x Outlier · Talking Head',
      reel: makeStarter({
        shortcode: 'starter_pattern_interrupt',
        handle: 'viral_structure_lab',
        title: `The 1 mistake killing your ${cleanNiche} results in 2026`,
        caption: `Most people spend hours fixing the wrong thing in ${cleanNiche}. Flip step 1 first and watch retention jump.`,
        transcript: `If your ${cleanNiche} content stops getting traction after 3 seconds, it is almost never your camera — it is your opening line. Here is the 3-beat fix I use every week.`,
        views: 1_420_000,
        likes: 86_400,
        comments: 1_940,
        engagementRate: 6.2,
        outlierScore: 3.8,
        durationSec: 35,
        category: 'Talking Head',
        hook: `If your ${cleanNiche} content stalls at 3 seconds, it is never your camera — it is this opening line.`,
        whyItWorked:
          'Opens with an instant diagnosis + fast promise, then proves it in 3 tight beats.',
      }),
    },
    {
      id: 'starter-contrarian-flip',
      badge: '4.4x Outlier · Fast B-Roll',
      reel: makeStarter({
        shortcode: 'starter_contrarian_flip',
        handle: 'pacing_blueprint',
        title: `Why working harder at ${cleanNiche} keeps you invisible`,
        caption: `Unpopular truth about ${cleanNiche}: clarity beats volume every single time. Steal this 30-second framework.`,
        transcript: `Everyone tells you to post twice a day in ${cleanNiche}, and that is exactly why your best ideas get ignored. Do this 20-minute prep loop instead.`,
        views: 940_000,
        likes: 61_200,
        comments: 2_310,
        engagementRate: 6.7,
        outlierScore: 4.4,
        durationSec: 35,
        category: 'Voiceover + B-Roll',
        hook: `Everyone tells you to post more in ${cleanNiche} — and that is why your best videos get skipped.`,
        whyItWorked:
          'Contrarian opener sparks debate in comments while tight B-roll cuts sustain watch time.',
      }),
    },
    {
      id: 'starter-bts-proof',
      badge: '3.1x Outlier · Story Proof',
      reel: makeStarter({
        shortcode: 'starter_bts_proof',
        handle: 'story_retention',
        title: `Steal my 30-second ${cleanNiche} workflow from idea to shoot`,
        caption: `Show the real behind-the-scenes proof first, then give the exact 3 steps viewers can copy today.`,
        transcript: `Yesterday I went from a blank screen to a filmed ${cleanNiche} video in 12 minutes. Here are the exact three beats on my screen right now.`,
        views: 685_000,
        likes: 44_900,
        comments: 980,
        engagementRate: 6.7,
        outlierScore: 3.1,
        durationSec: 45,
        category: 'Hybrid',
        hook: `Yesterday I turned one ${cleanNiche} idea into a filmed video in 12 minutes — here is my exact screen.`,
        whyItWorked:
          'Concrete time-bound proof in beat 1 creates instant credibility and high save rate.',
      }),
    },
  ];
}

export function mapShootStyleToProductionFormat(shootStyle: ExpressShootStyleId): ProductionFormat {
  if (shootStyle === 'voiceover_broll') return 'voiceover_broll';
  if (shootStyle === 'hybrid') return 'hybrid';
  return 'talking_head';
}

export function mapAngleToDeliveryTone(angleId: ExpressHookAngleId): DeliveryToneKey {
  if (angleId === 'contrarian') return 'sharp_contrarian';
  if (angleId === 'story_proof') return 'raw_unfiltered';
  return 'tactical_fast';
}

export function buildExpressGenerateBriefPayload(
  input: ExpressGeneratePayloadInput
): Record<string, unknown> {
  const cleanSubject = cleanLine(
    input.subjectTwist,
    deriveDefaultSubjectTwist(input.reel, input.creatorDna)
  );
  const shootStyleLabel =
    input.shootStyle === 'voiceover_broll'
      ? 'Voiceover + B-Roll'
      : input.shootStyle === 'hybrid'
        ? 'Hybrid (Talking Head + B-Roll)'
        : 'Talking Head';

  return {
    profileId: input.profileId || 'default',
    mode: 'adapt_reference',
    referenceReel: input.reel,
    answers: {
      subject: cleanSubject,
    },
    targetDurationSec: input.targetDurationSec,
    shootStyle: shootStyleLabel,
    hookSelectionMode: 'custom',
    selectedHookBankItem: {
      id: input.selectedHook.id,
      text: input.selectedHook.spokenHook,
      category: input.selectedHook.angleLabel,
    },
    deliveryTone: mapAngleToDeliveryTone(input.selectedHook.angleId),
    endingStyle: input.endingStyle || 'comment_debate',
    extraDirection: `Express 1-Click Reel Adaptation. Preserve the viral pacing and retention arc of the reference reel while opening with the selected ${input.selectedHook.angleLabel} hook angle and matching the creator's exact niche and voice.`,
    creatorDna: input.creatorDna,
  };
}

export function buildInstantPreviewScriptFromReel(params: {
  reel: BriefReferenceReelInput;
  creatorDna: ExpressCreatorDnaInput;
  subjectTwist: string;
  selectedHook: ViralHookCandidate;
  allHooks: ViralHookCandidate[];
  targetDurationSec: BriefDurationSec;
  shootStyle: ExpressShootStyleId;
}): ScriptBlueprint {
  const nowIso = new Date().toISOString();
  const id = `script-express-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
  const summary = extractSourceReelViralHook(params.reel);
  const niche = normalizeNicheLabel(params.creatorDna);
  const cleanSubject = cleanLine(
    params.subjectTwist,
    deriveDefaultSubjectTwist(params.reel, params.creatorDna)
  );
  const productionFormat = mapShootStyleToProductionFormat(params.shootStyle);
  const totalSec = params.targetDurationSec;

  const t1 = Math.max(3, Math.round(totalSec * 0.1));
  const t2 = Math.max(t1 + 5, Math.round(totalSec * 0.32));
  const t3 = Math.max(t2 + 7, Math.round(totalSec * 0.62));
  const t4 = Math.max(t3 + 6, Math.round(totalSec * 0.85));

  const beats: TimelineBeat[] = [
    {
      id: `${id}-b1`,
      timeSegment: `0:00–0:${String(t1).padStart(2, '0')}`,
      section: '01 · Viral Opening Hook',
      visualCue:
        params.shootStyle === 'voiceover_broll'
          ? 'Tight eye-catching motion B-roll cut on beat 1 with bold centered caption.'
          : 'Medium close-up at eye level, slight lean-in on the first word for immediate pattern interrupt.',
      onScreenText: params.selectedHook.onScreenText,
      spokenScript: params.selectedHook.spokenHook,
      targetDurationSeconds: t1,
      deliveryNote: '[crisp energy, zero intro filler]',
      referenceBeatLabel: 'Original 3s Hook',
    },
    {
      id: `${id}-b2`,
      timeSegment: `0:${String(t1).padStart(2, '0')}–0:${String(t2).padStart(2, '0')}`,
      section: '02 · Tension & Relatable Mistake',
      visualCue: 'Quick punch-in to 112% scale or cut to a relatable behind-the-scenes clip.',
      onScreenText: 'WHY MOST PEOPLE LOSE VIEWERS HERE',
      spokenScript: `Here is why most ${niche} videos flatten out early: they spend the first five seconds warming up instead of naming the real friction behind ${cleanSubject.toLowerCase()}.`,
      targetDurationSeconds: t2 - t1,
      deliveryNote: '[conversational pace, clear emphasis]',
      referenceBeatLabel: 'Context & Friction',
    },
    {
      id: `${id}-b3`,
      timeSegment: `0:${String(t2).padStart(2, '0')}–0:${String(t3).padStart(2, '0')}`,
      section: '03 · Core Value & Proof',
      visualCue: 'Show real screen proof, prop, or quick visual comparison on-frame.',
      onScreenText: 'THE 3-STEP FIX',
      spokenScript: `Instead, borrow the pacing structure that worked here: open with one sharp claim, show one unmistakable proof point on screen, and cut every filler phrase between beats.`,
      targetDurationSeconds: t3 - t2,
      deliveryNote: '[measured authority, point to visual proof]',
      referenceBeatLabel: 'Payoff & Proof',
    },
    {
      id: `${id}-b4`,
      timeSegment: `0:${String(t3).padStart(2, '0')}–0:${String(t4).padStart(2, '0')}`,
      section: '04 · Practical Takeaway',
      visualCue: 'Return to clean A-cam frame with crisp 3-word bullet overlay.',
      onScreenText: 'TRY THIS ON YOUR NEXT VIDEO',
      spokenScript: `Before you hit record on your next ${niche} clip, rewrite your opening line to answer one burning question in under four seconds.`,
      targetDurationSeconds: t4 - t3,
      deliveryNote: '[direct eye contact]',
      referenceBeatLabel: 'Actionable Rule',
    },
    {
      id: `${id}-b5`,
      timeSegment: `0:${String(t4).padStart(2, '0')}–0:${String(totalSec).padStart(2, '0')}`,
      section: '05 · Clean Closing & Debate Prompt',
      visualCue: 'Hold steady frame for 1 second with clean end caption.',
      onScreenText: 'WHICH HOOK WINS FOR YOU?',
      spokenScript: `Would you lead with the bold take or the behind-the-scenes proof first? Drop your pick below.`,
      targetDurationSeconds: Math.max(4, totalSec - t4),
      deliveryNote: '[clean cut on final word]',
      referenceBeatLabel: 'Closing CTA',
    },
  ];

  const textHooks: TextHookOption[] = params.allHooks.map((h) => ({
    id: h.id,
    style: h.style,
    label: h.angleLabel,
    text: h.spokenHook,
  }));

  const creativeBrief: ScriptCreativeBrief = {
    mode: 'adapt_reference',
    referenceReel: params.reel,
    answers: { subject: cleanSubject },
    targetDurationSec: params.targetDurationSec,
    shootStyle: params.shootStyle,
    hookSelectionMode: 'custom',
    selectedHookBankItem: {
      id: params.selectedHook.id,
      text: params.selectedHook.spokenHook,
      category: params.selectedHook.angleLabel,
    },
    deliveryTone: mapAngleToDeliveryTone(params.selectedHook.angleId),
    endingStyle: 'comment_debate',
    generatedAt: nowIso,
  };

  const conciseTitleBase = cleanSubject
    .replace(/^Adapt\s+"([^"]+)"(?:\s+for\s+.+)?$/i, '$1')
    .trim();
  const conciseTitle =
    conciseTitleBase.length > 54
      ? `${conciseTitleBase.slice(0, 53).trimEnd()}…`
      : conciseTitleBase || cleanSubject;

  return {
    id,
    dayNumber: 1,
    seriesTotal: 30,
    title: conciseTitle,
    subtitle: `Adapted from @${summary.creatorHandle} · ${params.selectedHook.angleLabel}`,
    category: niche,
    targetLength: `~${totalSec}s`,
    targetDurationSeconds: totalSec,
    goal: `High-retention ${niche} short adapted from @${summary.creatorHandle}`,
    productionFormat,
    full_spoken_script: beats.map((b) => b.spokenScript).join(' '),
    studioSetup: {
      framingAndLighting:
        cleanLine(params.creatorDna.gearFormat) ||
        'Eye-level 9:16 vertical frame with soft key light and clean background separation.',
      bRollNeeded:
        params.shootStyle === 'talking_head'
          ? 'Optional 2-second visual proof cutaway for Beat 3.'
          : '3–4 crisp 2-second visual B-roll clips matching each beat transition.',
    },
    timeline: beats,
    caption: `${params.selectedHook.spokenHook}\n\nAdapted from @${summary.creatorHandle}'s winning structure for ${niche}.`,
    textHooks,
    creativeBrief,
    source: 'generated',
    productionStage: 'scripted',
    createdAt: nowIso,
    updatedAt: nowIso,
  };
}

export function applyViralHookToScript(
  script: ScriptBlueprint,
  hook: { spokenHook: string; onScreenText?: string; label?: string }
): ScriptBlueprint {
  const cleanSpoken = cleanLine(hook.spokenHook);
  if (!cleanSpoken) return script;
  const cleanOnScreen = cleanLine(hook.onScreenText || '');
  const beats = Array.isArray(script.timeline) ? script.timeline : [];
  const nextBeats: TimelineBeat[] =
    beats.length > 0
      ? beats.map((beat: TimelineBeat, idx: number) =>
          idx === 0
            ? {
                ...beat,
                spokenScript: cleanSpoken,
                onScreenText: cleanOnScreen || beat.onScreenText || cleanSpoken.slice(0, 56),
              }
            : beat
        )
      : [
          {
            id: `beat-hook-${Date.now()}`,
            timeSegment: '0:00–0:03',
            section: '01 · Viral Opening Hook',
            visualCue: 'Direct eye-level opener with immediate pattern interrupt.',
            onScreenText: cleanOnScreen || cleanSpoken.slice(0, 56),
            spokenScript: cleanSpoken,
            targetDurationSeconds: 3,
          },
        ];

  return {
    ...script,
    timeline: nextBeats,
    full_spoken_script: nextBeats.map((b) => b.spokenScript).filter(Boolean).join(' '),
    updatedAt: new Date().toISOString(),
  };
}
