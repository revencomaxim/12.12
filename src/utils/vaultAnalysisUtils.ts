import type {
  GlobalReelItem,
  ReelDeepAnalysisJson,
  VaultAnalysisStatus,
  VaultBeatQuestionItem,
  VaultDnaAdaptPrepJson,
} from '../types/reelsFeed.ts';
import type {
  BriefDurationSec,
  BriefDynamicQuestion,
  BriefInterviewQuestion,
  BriefReferenceBlueprint,
  BriefReferenceReelInput,
  DeliveryToneKey,
  EndingStyleKey,
  FootageRealityKey,
  ReferenceBeatSkeletonItem,
  StoryAngleKey,
} from '../types/scriptBrief.ts';
import {
  DEFAULT_DELIVERY_PRESETS,
  DEFAULT_GOAL_PRESETS,
  buildDefaultBriefQuestions,
  resolveDefaultStoryAngleKey,
  suggestDefaultEndingStyle,
} from './scriptBriefModalUtils.ts';

export const VAULT_CANONICAL_CATEGORIES = [
  'Storytelling',
  'Visual Hooks',
  'Gear & Editing',
  'Client Proof',
  'Contrarian Take',
  'Behind the Scenes',
  'Tutorial & How-To',
  'Cinematic B-Roll',
  'Business & Growth',
  'Creator Mindset',
] as const;

export type VaultCanonicalCategory = (typeof VAULT_CANONICAL_CATEGORIES)[number];

const ALLOWED_DURATIONS: readonly BriefDurationSec[] = [20, 35, 45, 60, 90];
const ALLOWED_STORY_ANGLES = new Set<StoryAngleKey>([
  'turning_point',
  'visual_proof',
  'friction_mistake',
  'debatable_take',
]);
const ALLOWED_ENDING_STYLES = new Set<EndingStyleKey>([
  'clean_cut',
  'comment_debate',
  'dm_keyword',
  'loop_to_hook',
  'soft_follow',
]);
const ALLOWED_DELIVERY_TONES = new Set<DeliveryToneKey>([
  'raw_unfiltered',
  'cinematic_calm',
  'sharp_contrarian',
  'tactical_fast',
]);
const ALLOWED_FOOTAGE_REALITIES = new Set<FootageRealityKey>([
  'shooting_fresh',
  'existing_broll',
  'screen_timeline',
  'image_notes',
]);

function cleanStr(val: unknown, maxLen = 300): string {
  if (typeof val !== 'string') return '';
  return val.replace(/\s+/g, ' ').trim().slice(0, maxLen);
}

export function normalizeVaultAnalysisStatus(raw: unknown): VaultAnalysisStatus {
  const v = typeof raw === 'string' ? raw.trim().toLowerCase() : '';
  if (v === 'queued' || v === 'analyzing' || v === 'ready' || v === 'failed' || v === 'idle') {
    return v;
  }
  return 'idle';
}

export function snapVaultDurationSec(raw: unknown): BriefDurationSec {
  const n = typeof raw === 'number' ? raw : Number(raw);
  if (!Number.isFinite(n) || n <= 0) return 35;
  let best: BriefDurationSec = 35;
  let bestDiff = Infinity;
  for (const opt of ALLOWED_DURATIONS) {
    const d = Math.abs(n - opt);
    if (d < bestDiff) {
      bestDiff = d;
      best = opt;
    }
  }
  return best;
}

export function normalizeVaultCategory(raw: unknown): string {
  const cleaned = cleanStr(raw, 48);
  if (!cleaned) return 'Storytelling';
  const lower = cleaned.toLowerCase();

  for (const canonical of VAULT_CANONICAL_CATEGORIES) {
    if (canonical.toLowerCase() === lower) return canonical;
  }

  if (/hook|scroll|visual|frame|pattern interrupt/.test(lower)) return 'Visual Hooks';
  if (/gear|camera|lens|rig|light|edit|color|grade|capcut|premiere|davinci|sfx/.test(lower)) {
    return 'Gear & Editing';
  }
  if (/client|case study|result|proof|testimonial|portfolio|before|after/.test(lower)) {
    return 'Client Proof';
  }
  if (/contrarian|hot take|myth|debate|opinion|unpopular|rant/.test(lower)) {
    return 'Contrarian Take';
  }
  if (/bts|behind|day in|vlog|process|setup|workflow|studio/.test(lower)) {
    return 'Behind the Scenes';
  }
  if (/tutorial|how to|how-to|guide|tip|step|breakdown|lesson|teach/.test(lower)) {
    return 'Tutorial & How-To';
  }
  if (/b-roll|broll|cinematic|montage|aesthetic|film|visual essay/.test(lower)) {
    return 'Cinematic B-Roll';
  }
  if (/business|growth|money|pricing|offer|marketing|sales|agency|freelance/.test(lower)) {
    return 'Business & Growth';
  }
  if (/mindset|habit|burnout|motivation|creator|discipline|journey/.test(lower)) {
    return 'Creator Mindset';
  }
  if (/story|narrative|confession|personal|experience/.test(lower)) {
    return 'Storytelling';
  }

  // Keep concise custom title-cased category if genuinely descriptive (<= 24 chars)
  if (cleaned.length <= 24) {
    return cleaned
      .split(/\s+/)
      .map((w) => (w ? w[0].toUpperCase() + w.slice(1) : ''))
      .join(' ');
  }
  return 'Storytelling';
}

export function normalizeVaultTags(raw: unknown, max = 5): string[] {
  const arr = Array.isArray(raw)
    ? raw
    : typeof raw === 'string'
      ? raw.split(/[,|#]+/)
      : [];
  const out: string[] = [];
  const seen = new Set<string>();
  for (const item of arr) {
    const cleaned = cleanStr(item, 36).replace(/^#+/, '').trim();
    if (!cleaned || cleaned.length < 2) continue;
    const key = cleaned.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    out.push(cleaned);
    if (out.length >= max) break;
  }
  return out;
}

/**
 * Deterministic cross-runtime (Node + Browser) Creator DNA fingerprint.
 * Uses dual 32-bit FNV-1a hashing so client & server compute identical fingerprints
 * without importing Node-only crypto in the browser bundle.
 */
function fnv1aDualHex(input: string): string {
  let h1 = 0x811c9dc5;
  let h2 = 0x01000193;
  for (let i = 0; i < input.length; i++) {
    const c = input.charCodeAt(i);
    h1 ^= c;
    h1 = Math.imul(h1, 0x01000193) >>> 0;
    h2 ^= (c + i) & 0xff;
    h2 = Math.imul(h2, 0x85ebca6b) >>> 0;
  }
  return `${h1.toString(16).padStart(8, '0')}${h2.toString(16).padStart(8, '0')}`;
}

export interface CreatorDnaFingerprintInput {
  primaryNiche?: unknown;
  niche?: unknown;
  secondaryNiches?: unknown;
  targetAudience?: unknown;
  toneOfVoice?: unknown;
  voiceSummary?: unknown;
  coreOffers?: unknown;
  gearFormat?: unknown;
  contentOutputLanguage?: unknown;
  language?: unknown;
  brandName?: unknown;
  creatorName?: unknown;
  tabooWords?: unknown;
}

export function computeCreatorDnaFingerprint(
  dna: CreatorDnaFingerprintInput | Record<string, unknown> | null | undefined
): string {
  if (!dna || typeof dna !== 'object') return 'dna_default';
  const rec = dna as Record<string, unknown>;
  const normalizeList = (val: unknown): string => {
    if (Array.isArray(val)) {
      return val
        .map((v) => cleanStr(v, 80).toLowerCase())
        .filter(Boolean)
        .sort()
        .join(',');
    }
    return cleanStr(val, 160).toLowerCase();
  };

  const parts = [
    cleanStr(rec.primaryNiche ?? rec.niche, 120).toLowerCase(),
    normalizeList(rec.secondaryNiches),
    cleanStr(rec.targetAudience, 160).toLowerCase(),
    cleanStr(rec.toneOfVoice ?? rec.voiceSummary, 160).toLowerCase(),
    cleanStr(rec.coreOffers, 160).toLowerCase(),
    cleanStr(rec.gearFormat, 160).toLowerCase(),
    cleanStr(rec.contentOutputLanguage ?? rec.language ?? 'English', 40).toLowerCase(),
    cleanStr(rec.brandName ?? rec.creatorName, 80).toLowerCase(),
    normalizeList(rec.tabooWords),
  ];

  if (parts.every((p, idx) => !p || (idx === 6 && p === 'english'))) {
    return 'dna_default';
  }
  return `dna_${fnv1aDualHex(parts.join('|'))}`;
}

/**
 * Converts a Layer 1 `ReelDeepAnalysisJson` (plus optional Layer 2 `blueprintSummary`)
 * into a complete `BriefReferenceBlueprint` consumed by `ScriptBriefInterviewModal`
 * and `/api/scripts/generate-from-brief`.
 */
export function deepAnalysisToReferenceBlueprint(
  deep: ReelDeepAnalysisJson | null | undefined,
  opts?: {
    durationSec?: number | null;
    blueprintSummary?: string | null;
    fallbackCaption?: string | null;
  }
): BriefReferenceBlueprint | null {
  if (!deep || typeof deep !== 'object') return null;

  const rawBeats = Array.isArray(deep.beats) ? deep.beats : [];
  const totalSec =
    rawBeats.length > 0
      ? Math.max(
          1,
          rawBeats[rawBeats.length - 1]?.endSec ||
            opts?.durationSec ||
            rawBeats.length * 8
        )
      : Math.max(15, Number(opts?.durationSec) || 35);

  const beatSkeleton: ReferenceBeatSkeletonItem[] =
    rawBeats.length > 0
      ? rawBeats.slice(0, 8).map((b, idx) => {
          const span = Math.max(1, Number(b.endSec || 0) - Number(b.startSec || 0));
          const ratio = Math.max(0.08, Math.min(0.45, Number((span / totalSec).toFixed(2))));
          return {
            index: Number.isFinite(b.index) && b.index > 0 ? Math.round(b.index) : idx + 1,
            label: cleanStr(b.label, 80) || `Beat ${idx + 1}`,
            purpose:
              cleanStr(b.summary, 220) ||
              cleanStr(b.retentionRole, 180) ||
              'Advance tension and deliver concrete visual proof',
            durationRatio: ratio,
            wordRatio: ratio,
            emotionalShift: cleanStr(b.retentionRole, 120) || 'Curiosity → Clarity',
            requiredCreatorSlot: cleanStr(b.visualAction, 140) || undefined,
          };
        })
      : [
          {
            index: 1,
            label: 'Hook',
            purpose: cleanStr(deep.hookMechanic?.whyItStopsScroll, 200) || 'Stop scroll immediately',
            durationRatio: 0.18,
            wordRatio: 0.18,
            emotionalShift: 'Scroll-stop curiosity',
          },
          {
            index: 2,
            label: 'Context & Tension',
            purpose: 'Frame the stakes and why common approaches miss the mark',
            durationRatio: 0.27,
            wordRatio: 0.27,
            emotionalShift: 'Recognition → Tension',
          },
          {
            index: 3,
            label: 'Core Payoff',
            purpose: 'Deliver the concrete demonstration or insight cleanly',
            durationRatio: 0.37,
            wordRatio: 0.37,
            emotionalShift: 'Insight → Credibility',
          },
          {
            index: 4,
            label: 'Close',
            purpose: 'Punchy takeaway and natural engagement close',
            durationRatio: 0.18,
            wordRatio: 0.18,
            emotionalShift: 'Resolution',
          },
        ];

  const beatRhythm = beatSkeleton.map((b) => b.label);
  const openingLine = cleanStr(deep.hookMechanic?.openingLine, 220);
  const hookType = cleanStr(deep.hookMechanic?.type, 100) || 'Pattern-Interrupt Opening';
  const whyStops =
    cleanStr(deep.hookMechanic?.whyItStopsScroll, 280) ||
    cleanStr(deep.viralFormula, 280) ||
    'Immediate contrast hook paired with tight visual pacing.';
  const first3Sec =
    cleanStr(deep.hookMechanic?.first3SecVisual, 220) ||
    cleanStr(rawBeats[0]?.visualAction, 220) ||
    'Tight framing with immediate visual action in frame one.';

  const onScreenSummary =
    Array.isArray(deep.onScreenText) && deep.onScreenText.length > 0
      ? `On-screen callouts: ${deep.onScreenText.slice(0, 4).join(' · ')}`
      : 'Crisp timed caption anchors reinforcing key beat shifts';

  const depth =
    deep.analysisDepth === 'full_multimodal' ||
    deep.analysisDepth === 'transcript_only' ||
    deep.analysisDepth === 'metadata_only'
      ? deep.analysisDepth
      : cleanStr(deep.transcript, 40)
        ? 'full_multimodal'
        : 'metadata_only';

  return {
    whyItWorked:
      cleanStr(opts?.blueprintSummary, 340) ||
      cleanStr(deep.viralFormula, 340) ||
      whyStops,
    hookMechanic: hookType,
    beatRhythm,
    recommendedDurationSec: snapVaultDurationSec(opts?.durationSec ?? totalSec),
    analysisDepth: depth,
    spokenTranscript: cleanStr(deep.transcript, 5000),
    hook: {
      openingLine,
      visualHook: first3Sec,
      mechanicType: hookType,
      firstThreeSecondsAction: first3Sec,
      whyItStopsScroll: whyStops,
    },
    beatSkeleton,
    storytellingAndRetention: {
      techniques: [hookType, ...normalizeVaultTags(deep.tags, 3)].slice(0, 4),
      openLoops: openingLine ? [openingLine] : [],
      patternInterrupts: rawBeats
        .map((b) => cleanStr(b.visualAction, 120))
        .filter(Boolean)
        .slice(0, 3),
      pacingRhythm: cleanStr(deep.productionSpecs?.pacing, 160) || 'Brisk 2–4s visual cut rhythm',
      tonalRegister: cleanStr(deep.category, 80) || 'Direct & grounded',
    },
    visualGrammar: {
      framingAndBalance:
        cleanStr(deep.productionSpecs?.framing, 200) ||
        'Centered 9:16 subject framing with intentional visual movement',
      cutRhythm:
        cleanStr(deep.productionSpecs?.pacing, 200) ||
        'Clean jump cuts synced to beat transitions',
      onScreenTextUsage: onScreenSummary,
      lightingAndEnvironment:
        cleanStr(deep.productionSpecs?.lighting, 200) ||
        'Natural directional key light in authentic creator workspace',
      audioSfxMusicCues:
        cleanStr(deep.productionSpecs?.audioStyle, 200) ||
        'Clear vocal presence with subtle transition hits on beat shifts',
    },
    cta: {
      type: 'Value-anchored close',
      wordingPattern:
        cleanStr(rawBeats[rawBeats.length - 1]?.summary, 200) ||
        'Reinforce the core takeaway with a natural comment or save prompt',
    },
  };
}

export interface InstantHydratedBriefState {
  canHydrateInstantly: boolean;
  whyItFitsYourDna: string;
  isDnaStale: boolean;
  targetDurationSec: BriefDurationSec;
  shootStyle: string;
  videoGoal: string;
  storyAngleKey: StoryAngleKey;
  endingStyle: EndingStyleKey;
  deliveryTone: DeliveryToneKey;
  footageReality: FootageRealityKey;
  questions: BriefInterviewQuestion[];
  hookSparks: string[];
  angleSparks: string[];
  dynamicQuestions: BriefDynamicQuestion[];
  referenceBlueprint: BriefReferenceBlueprint | null;
}

function matchDeliveryPreset(raw: unknown): string {
  const cleaned = cleanStr(raw, 80);
  if (!cleaned) return DEFAULT_DELIVERY_PRESETS[0];
  const lower = cleaned.toLowerCase();
  const exact = DEFAULT_DELIVERY_PRESETS.find((p: string) => p.toLowerCase() === lower);
  if (exact) return exact;
  if (/voiceover|b-roll|broll/.test(lower)) return 'Voiceover + B-Roll';
  if (/walk|talk|pov/.test(lower)) return 'POV / Walk & Talk';
  if (/raw|1-take|one-take|camera/.test(lower)) return 'Raw 1-Take to Camera';
  if (/talking|head|desk|screen|demo|tutorial/.test(lower)) return 'Talking Head + B-Roll';
  return cleaned;
}

function matchGoalPreset(raw: unknown): string {
  const cleaned = cleanStr(raw, 80);
  if (!cleaned) return DEFAULT_GOAL_PRESETS[0];
  const lower = cleaned.toLowerCase();
  const exact = DEFAULT_GOAL_PRESETS.find((p: string) => p.toLowerCase() === lower);
  if (exact) return exact;
  if (/reach|viral|grow|view|attract/.test(lower)) return 'Attract / Reach';
  if (/trust|nurture|save|share|bookmark/.test(lower)) return 'Nurture / Build Trust';
  if (/authority|expert|credib|client|lead|position/.test(lower)) return 'Position / Show Expertise';
  if (/comment|debate|discuss|engage/.test(lower)) return 'Spark Discussion';
  return cleaned;
}

function normalizeVaultBeatQuestions(
  raw: VaultBeatQuestionItem[] | undefined
): BriefDynamicQuestion[] {
  if (!Array.isArray(raw) || raw.length === 0) return [];
  return raw
    .slice(0, 3)
    .map((q, idx) => {
      const question = cleanStr(q.question, 220);
      if (!question) return null;
      return {
        id: cleanStr(q.id, 60) || `vault_beat_q_${idx + 1}`,
        label: cleanStr(q.label, 80) || `Beat ${idx + 1} Detail`,
        question,
        whyNeeded:
          cleanStr(q.whyNeeded, 200) ||
          'Anchors this reference beat with your real perspective.',
        targetBeatIndex:
          typeof q.targetBeatIndex === 'number' && Number.isFinite(q.targetBeatIndex)
            ? Math.max(1, Math.round(q.targetBeatIndex))
            : idx + 1,
        targetBeatLabel: cleanStr(q.targetBeatLabel, 80) || `Beat ${idx + 1}`,
        quickOptions: Array.isArray(q.quickOptions)
          ? q.quickOptions.map((o) => cleanStr(o, 120)).filter(Boolean).slice(0, 3)
          : [],
        placeholder: cleanStr(q.placeholder, 140) || 'Optional — add your specific angle...',
      } as BriefDynamicQuestion;
    })
    .filter((q): q is BriefDynamicQuestion => Boolean(q));
}

/**
 * Pure mapper turning ready Vault Layer 1 + Layer 2 pre-analysis into a 0ms
 * hydrated brief state for `ScriptBriefInterviewModal`.
 */
export function buildInstantHydratedBriefFromVaultPrep(params: {
  referenceReel?: BriefReferenceReelInput | null;
  currentDnaFingerprint?: string | null;
}): InstantHydratedBriefState | null {
  const ref = params.referenceReel;
  const prep = ref?.dnaAdaptPrep;
  const deep = ref?.deepAnalysis;
  if (!prep || !prep.recommendedBrief) return null;

  const rec = prep.recommendedBrief;
  const ideaSparks = Array.isArray(rec.ideaSparks)
    ? rec.ideaSparks.map((s) => cleanStr(s, 160)).filter(Boolean).slice(0, 5)
    : [];
  const hookSparks = Array.isArray(rec.hookSparks)
    ? rec.hookSparks.map((s) => cleanStr(s, 180)).filter(Boolean).slice(0, 5)
    : [];
  const angleSparks = Array.isArray(rec.angleSparks)
    ? rec.angleSparks.map((s) => cleanStr(s, 180)).filter(Boolean).slice(0, 4)
    : [];

  if (ideaSparks.length === 0 && hookSparks.length === 0) return null;

  const targetDurationSec = snapVaultDurationSec(rec.targetLength ?? ref?.durationSec ?? 35);
  const shootStyle = matchDeliveryPreset(rec.deliveryFormat);
  const videoGoal = matchGoalPreset(rec.videoGoal);
  const storyAngleKey: StoryAngleKey = ALLOWED_STORY_ANGLES.has(rec.storyAngleKey)
    ? rec.storyAngleKey
    : resolveDefaultStoryAngleKey(shootStyle, videoGoal);
  const endingStyle: EndingStyleKey = ALLOWED_ENDING_STYLES.has(rec.endingStyle)
    ? rec.endingStyle
    : suggestDefaultEndingStyle(videoGoal, shootStyle);
  const deliveryTone: DeliveryToneKey = ALLOWED_DELIVERY_TONES.has(rec.deliveryTone)
    ? rec.deliveryTone
    : 'raw_unfiltered';
  const footageReality: FootageRealityKey = ALLOWED_FOOTAGE_REALITIES.has(rec.footageReality)
    ? rec.footageReality
    : 'shooting_fresh';

  const baseQuestions = buildDefaultBriefQuestions('adapt_reference', ref);
  const questions = baseQuestions.map((q) => {
    if (q.id === 'subject' && ideaSparks.length > 0) {
      return { ...q, quickOptions: ideaSparks };
    }
    if (q.id === 'hook_angle' && hookSparks.length > 0) {
      return { ...q, quickOptions: hookSparks };
    }
    if (q.id === 'personal_proof' && angleSparks.length > 0) {
      return { ...q, quickOptions: angleSparks };
    }
    return q;
  });

  const referenceBlueprint = deepAnalysisToReferenceBlueprint(deep, {
    durationSec: ref?.durationSec ?? targetDurationSec,
    blueprintSummary: rec.blueprintSummary,
    fallbackCaption: ref?.caption,
  });

  const dynamicQuestions = normalizeVaultBeatQuestions(rec.beatQuestions);
  const storedFp = cleanStr(ref?.dnaFingerprint || prep.dnaFingerprint, 64);
  const currentFp = cleanStr(params.currentDnaFingerprint, 64);
  const isDnaStale = Boolean(
    storedFp &&
      currentFp &&
      storedFp !== 'dna_default' &&
      currentFp !== 'dna_default' &&
      storedFp !== currentFp
  );

  return {
    canHydrateInstantly: true,
    whyItFitsYourDna:
      cleanStr(prep.whyItFitsYourDna, 240) ||
      'Strong structural match for your active Creator DNA and pacing style.',
    isDnaStale,
    targetDurationSec,
    shootStyle,
    videoGoal,
    storyAngleKey,
    endingStyle,
    deliveryTone,
    footageReality,
    questions,
    hookSparks,
    angleSparks,
    dynamicQuestions,
    referenceBlueprint,
  };
}

export interface VaultCategoryCount {
  category: string;
  count: number;
}

export function extractVaultCategories(reels: readonly GlobalReelItem[]): VaultCategoryCount[] {
  const counts = new Map<string, number>();
  for (const reel of reels) {
    const rawCat = reel.vault_category || reel.dna_adapt_prep_json?.vaultCategory || reel.deep_analysis_json?.category;
    if (!rawCat || !String(rawCat).trim()) continue;
    const cat = normalizeVaultCategory(rawCat);
    counts.set(cat, (counts.get(cat) || 0) + 1);
  }
  return Array.from(counts.entries())
    .map(([category, count]) => ({ category, count }))
    .sort((a, b) => b.count - a.count || a.category.localeCompare(b.category));
}

export function filterVaultReels(
  reels: readonly GlobalReelItem[],
  opts: {
    categoryFilter?: string;
    readyOnly?: boolean;
    query?: string;
  }
): GlobalReelItem[] {
  const catFilter = cleanStr(opts.categoryFilter, 64).toLowerCase();
  const readyOnly = Boolean(opts.readyOnly);
  const q = cleanStr(opts.query, 120).toLowerCase();

  return reels.filter((reel) => {
    const status = normalizeVaultAnalysisStatus(reel.analysis_status);
    if (readyOnly && status !== 'ready') return false;

    if (catFilter && catFilter !== 'all') {
      const reelCat = normalizeVaultCategory(
        reel.vault_category ||
          reel.dna_adapt_prep_json?.vaultCategory ||
          reel.deep_analysis_json?.category ||
          ''
      ).toLowerCase();
      if (!reel.vault_category && !reel.dna_adapt_prep_json?.vaultCategory && !reel.deep_analysis_json?.category) {
        return false;
      }
      if (reelCat !== catFilter) return false;
    }

    if (q) {
      const haystackParts: string[] = [
        reel.title || '',
        reel.caption || '',
        reel.creator_handle || '',
        reel.vault_category || '',
        ...(Array.isArray(reel.vault_tags) ? reel.vault_tags : []),
        reel.dna_adapt_prep_json?.whyItFitsYourDna || '',
        reel.deep_analysis_json?.category || '',
        ...(Array.isArray(reel.deep_analysis_json?.tags) ? reel.deep_analysis_json.tags : []),
        reel.deep_analysis_json?.hookMechanic?.type || '',
        reel.deep_analysis_json?.hookMechanic?.openingLine || '',
        reel.deep_analysis_json?.hookMechanic?.whyItStopsScroll || '',
        reel.deep_analysis_json?.viralFormula || '',
      ];
      const haystack = haystackParts.join(' ').toLowerCase();
      if (!haystack.includes(q)) return false;
    }

    return true;
  });
}
