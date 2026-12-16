import type { GlobalReelItem } from '../types/reelsFeed';
import type { ScriptBlueprint, TextHookOption, TimelineBeat } from '../types/script';
import type {
  BriefDurationSec,
  BriefDynamicQuestion,
  BriefInterviewQuestion,
  BriefQuestionSelectionMode,
  BriefReferenceBlueprint,
  BriefReferenceReelInput,
  HookSelectionMode,
  ScriptBriefMode,
  ScriptCreativeBrief,
  SelectedHookBankItem,
} from '../types/scriptBrief';

export const BRIEF_DURATION_OPTIONS: readonly BriefDurationSec[] = [20, 35, 45, 60, 90];
export const BRIEF_QUESTIONS_TIMEOUT_MS = 45_000;

function readNonEmptyString(val: unknown, maxLen = 300): string {
  return typeof val === 'string' ? val.trim().slice(0, maxLen) : '';
}

function collectCleanStrings(sources: unknown[], maxItems = 15, maxLen = 120): string[] {
  const seen = new Set<string>();
  const out: string[] = [];
  for (const src of sources) {
    if (!Array.isArray(src)) continue;
    for (const item of src) {
      const text =
        typeof item === 'string'
          ? item.trim().slice(0, maxLen)
          : item && typeof item === 'object' && typeof (item as Record<string, unknown>).text === 'string'
            ? String((item as Record<string, unknown>).text).trim().slice(0, maxLen)
            : '';
      if (!text) continue;
      const key = text.toLowerCase();
      if (seen.has(key)) continue;
      seen.add(key);
      out.push(text);
      if (out.length >= maxItems) return out;
    }
  }
  return out;
}

/**
 * Pure helper that assembles a compact, non-empty Creator DNA payload for
 * `/api/scripts/brief-questions` and `/api/scripts/generate-from-brief` from
 * live frontend profile/store context (propCreatorDna + CompiledAIContext + VoiceDna + CreatorMemory).
 */
export function buildBriefCreatorDnaPayload(params: {
  propCreatorDna?: Record<string, unknown> | null;
  aiContext?: Record<string, unknown> | null;
  voiceDna?: Record<string, unknown> | null;
  creatorMemory?: Record<string, unknown> | null;
}): Record<string, unknown> {
  const prop =
    params.propCreatorDna && typeof params.propCreatorDna === 'object'
      ? params.propCreatorDna
      : {};
  const ai =
    params.aiContext && typeof params.aiContext === 'object' ? params.aiContext : {};
  const aiBrand =
    ai.brandIdentity && typeof ai.brandIdentity === 'object'
      ? (ai.brandIdentity as Record<string, unknown>)
      : {};
  const aiDm =
    ai.dmPersonalization && typeof ai.dmPersonalization === 'object'
      ? (ai.dmPersonalization as Record<string, unknown>)
      : {};
  const voice =
    params.voiceDna && typeof params.voiceDna === 'object'
      ? params.voiceDna
      : ai.voiceDna && typeof ai.voiceDna === 'object'
        ? (ai.voiceDna as Record<string, unknown>)
        : {};
  const memory =
    params.creatorMemory && typeof params.creatorMemory === 'object'
      ? params.creatorMemory
      : ai.creatorMemory && typeof ai.creatorMemory === 'object'
        ? (ai.creatorMemory as Record<string, unknown>)
        : {};

  const brandName =
    readNonEmptyString(prop.brandName, 120) ||
    readNonEmptyString(prop.name, 120) ||
    readNonEmptyString(aiBrand.brandName, 120);

  const handle = (
    readNonEmptyString(prop.handle, 80) ||
    readNonEmptyString(prop.instagramHandle, 80) ||
    readNonEmptyString(ai.creatorHandle, 80)
  ).replace(/^@+/, '');

  const aiSelectedNiches = Array.isArray(ai.selectedNiches)
    ? ai.selectedNiches.filter((n): n is string => typeof n === 'string' && n.trim().length > 0)
    : [];

  const primaryNiche =
    readNonEmptyString(prop.primaryNiche, 120) ||
    readNonEmptyString(prop.niche, 120) ||
    readNonEmptyString(ai.nicheLabel, 120) ||
    readNonEmptyString(aiSelectedNiches[0], 120);

  const secondaryNiches = collectCleanStrings(
    [prop.secondaryNiches, aiSelectedNiches.slice(1), ai.customNiches],
    6,
    80
  ).filter((n) => n.toLowerCase() !== primaryNiche.toLowerCase());

  const targetAudience =
    readNonEmptyString(prop.targetAudience, 240) ||
    readNonEmptyString(prop.audience, 240) ||
    readNonEmptyString(aiBrand.targetAudience, 240) ||
    readNonEmptyString(ai.positioningStatement, 240);

  const coreOffers =
    readNonEmptyString(prop.coreOffers, 240) ||
    readNonEmptyString(prop.offer, 240) ||
    readNonEmptyString(aiBrand.coreOffer, 240) ||
    readNonEmptyString(aiBrand.coreOffers, 240) ||
    readNonEmptyString(ai.businessTypeLabel, 180);

  const aiBrandVoices = Array.isArray(ai.brandVoices)
    ? ai.brandVoices.filter((v): v is string => typeof v === 'string' && v.trim().length > 0).join(', ')
    : '';

  const toneOfVoice =
    readNonEmptyString(prop.toneOfVoice, 240) ||
    readNonEmptyString(prop.voiceTone, 240) ||
    readNonEmptyString(ai.voiceDnaSummary, 240) ||
    readNonEmptyString(voice.toneSummary, 240) ||
    readNonEmptyString(voice.styleSummary, 240) ||
    readNonEmptyString(aiBrandVoices, 180);

  const visualVibe =
    readNonEmptyString(prop.visualVibe, 220) ||
    readNonEmptyString(prop.storytellingStyle, 220) ||
    readNonEmptyString(ai.visualFramingGuidance, 220) ||
    readNonEmptyString(aiBrand.visualVibe, 220);

  const gearFormat =
    readNonEmptyString(prop.gearFormat, 220) ||
    readNonEmptyString(prop.filmingStyle, 220) ||
    readNonEmptyString(prop.gear, 220) ||
    readNonEmptyString(prop.cameraGear, 220);

  const contentOutputLanguage =
    readNonEmptyString(prop.contentOutputLanguage, 60) ||
    readNonEmptyString(aiDm.contentOutputLanguage, 60);

  const tabooWords = collectCleanStrings(
    [prop.tabooWords, prop.avoidList, ai.avoidList, aiDm.tabooWords, voice.wordsToAvoid],
    20,
    80
  );

  const activeMemoryRules = Array.isArray(memory.rules)
    ? memory.rules.filter(
        (r) => r && typeof r === 'object' && (r as Record<string, unknown>).active !== false
      )
    : [];
  const creatorMemoryRules = collectCleanStrings(
    [prop.creatorMemoryRules, activeMemoryRules],
    10,
    140
  );

  const dislikedFormats = collectCleanStrings([prop.dislikedFormats], 8, 80);
  const dislikedStyles = collectCleanStrings([prop.dislikedStyles], 8, 80);
  const dislikedArchetypes = collectCleanStrings([prop.dislikedArchetypes], 8, 80);

  const out: Record<string, unknown> = {};
  if (brandName) out.brandName = brandName;
  if (handle) out.handle = handle;
  if (primaryNiche) out.primaryNiche = primaryNiche;
  if (secondaryNiches.length > 0) out.secondaryNiches = secondaryNiches;
  if (targetAudience) out.targetAudience = targetAudience;
  if (coreOffers) out.coreOffers = coreOffers;
  if (toneOfVoice) out.toneOfVoice = toneOfVoice;
  if (visualVibe) out.visualVibe = visualVibe;
  if (gearFormat) out.gearFormat = gearFormat;
  if (contentOutputLanguage) out.contentOutputLanguage = contentOutputLanguage;
  if (tabooWords.length > 0) out.tabooWords = tabooWords;
  if (creatorMemoryRules.length > 0) out.creatorMemoryRules = creatorMemoryRules;
  if (dislikedFormats.length > 0) out.dislikedFormats = dislikedFormats;
  if (dislikedStyles.length > 0) out.dislikedStyles = dislikedStyles;
  if (dislikedArchetypes.length > 0) out.dislikedArchetypes = dislikedArchetypes;
  return out;
}

export function snapBriefDurationSec(raw: unknown): BriefDurationSec {
  const num = Number(raw);
  if (!Number.isFinite(num) || num <= 0) return 35;
  let best: BriefDurationSec = 35;
  let minDiff = Infinity;
  for (const allowed of BRIEF_DURATION_OPTIONS) {
    const diff = Math.abs(allowed - num);
    if (diff < minDiff) {
      minDiff = diff;
      best = allowed;
    }
  }
  return best;
}

export function mapGlobalReelToBriefInput(
  reel: GlobalReelItem,
  overrides?: { transcript?: string | null }
): BriefReferenceReelInput {
  return {
    id: reel.shortcode || undefined,
    shortcode: reel.shortcode || undefined,
    creatorHandle: String(reel.creator_handle || '').replace(/^@+/, '').trim() || undefined,
    title: reel.title || undefined,
    caption: reel.caption || undefined,
    transcript: (overrides?.transcript ?? reel.transcript) || undefined,
    views:
      typeof reel.views === 'number' && Number.isFinite(reel.views) ? reel.views : undefined,
    likes:
      typeof reel.likes === 'number' && Number.isFinite(reel.likes) ? reel.likes : undefined,
    comments:
      typeof reel.comments === 'number' && Number.isFinite(reel.comments)
        ? reel.comments
        : undefined,
    engagementRate:
      typeof reel.engagement_rate === 'number' && Number.isFinite(reel.engagement_rate)
        ? reel.engagement_rate
        : undefined,
    outlierMultiplier:
      typeof reel.outlier_score === 'number' && Number.isFinite(reel.outlier_score)
        ? reel.outlier_score
        : undefined,
    url: reel.permalink || undefined,
    videoUrl: reel.video_r2_url || undefined,
    thumbnailUrl: reel.thumb_r2_url || undefined,
    aiBreakdown: reel.ai_breakdown ?? undefined,
  };
}

export function buildDefaultBriefQuestions(
  mode: ScriptBriefMode,
  referenceReel?: BriefReferenceReelInput | null
): BriefInterviewQuestion[] {
  const handle = String(referenceReel?.creatorHandle || '').replace(/^@+/, '').trim();
  const adaptPrompt = handle
    ? `Borrowing @${handle}'s pacing structure — what specific topic, angle, or tip from your own niche are we adapting this to?`
    : 'What specific topic, opinion, or lesson are you filming for your niche?';

  return [
    {
      id: 'subject',
      label: 'Your Subject / Core Takeaway',
      prompt:
        mode === 'adapt_reference'
          ? adaptPrompt
          : 'What specific topic, mistake, or insight should this video deliver?',
      helperText: 'Required — gives the script your exact point of view instead of generic filler.',
      required: true,
      selectionMode: 'text_with_chips',
      quickOptions: [
        'Biggest beginner mistake to stop doing',
        '3-step workflow breakdown I use daily',
        'Before-and-after proof with one tweak',
      ],
      placeholder: 'e.g., Why over-exposing key lights flattens talking-head skin tones',
    },
    {
      id: 'video_goal',
      label: 'Video Goal',
      prompt: 'What is the primary job of this video?',
      required: false,
      selectionMode: 'single',
      quickOptions: [
        'Attract / Reach',
        'Nurture / Build Trust',
        'Position / Show Expertise',
        'Spark Discussion',
      ],
    },
    {
      id: 'personal_proof',
      label: 'Your Concrete Proof or Example',
      prompt: 'What real result, client story, gear test, or visual proof anchors this claim?',
      required: false,
      selectionMode: 'text_with_chips',
      quickOptions: [
        'Side-by-side A/B comparison on camera',
        'Specific metric or client outcome',
        'Live setup walkthrough in my workspace',
      ],
      placeholder: 'Optional — e.g., Dropped average cut time from 2h to 28m on my A7IV',
    },
    {
      id: 'hook_angle',
      label: 'Opening Hook Angle',
      prompt: 'How should the first 2 seconds earn attention?',
      required: false,
      selectionMode: 'text_with_chips',
      quickOptions: [
        'Contrarian myth-bust',
        'Direct mistake callout',
        'Show final outcome first',
      ],
      placeholder: 'Optional — pick a hook style or write your own opening contrast',
    },
    {
      id: 'shoot_style',
      label: 'Shoot & Delivery Style',
      prompt: 'How will you shoot and deliver this video?',
      required: false,
      selectionMode: 'single',
      quickOptions: [
        'Talking Head + B-Roll',
        'Voiceover + B-Roll',
        'POV / Walk & Talk',
        'Raw 1-Take to Camera',
      ],
    },
  ];
}

export interface BriefInitialFormState {
  answers: Record<string, string>;
  targetDurationSec: BriefDurationSec;
  shootStyle: string;
  referenceBlueprint: BriefReferenceBlueprint | null;
  hookSelectionMode: HookSelectionMode;
  selectedHookBankItem: SelectedHookBankItem | null;
  dynamicQuestions: BriefDynamicQuestion[];
  dynamicAnswers: Record<string, string>;
}

export function deriveHookSelectionMode(params: {
  hookAngleText: string;
  explicitMode?: HookSelectionMode;
  selectedHookBankItem?: SelectedHookBankItem | null;
}): HookSelectionMode {
  const cleanHook = String(params.hookAngleText || '').trim();
  if (
    params.explicitMode === 'hook_bank' &&
    (params.selectedHookBankItem?.text?.trim() || cleanHook)
  ) {
    return 'hook_bank';
  }
  if (cleanHook.length > 0) {
    return 'custom';
  }
  return 'reference_default';
}

export function resolveInitialBriefState(params: {
  mode: ScriptBriefMode;
  referenceReel?: BriefReferenceReelInput | null;
  initialBrief?: {
    answers?: Record<string, string | string[]>;
    targetDurationSec?: BriefDurationSec;
    shootStyle?: string;
    referenceBlueprint?: BriefReferenceBlueprint | null;
    hookSelectionMode?: HookSelectionMode;
    selectedHookBankItem?: SelectedHookBankItem | null;
    additionalQuestions?: BriefDynamicQuestion[];
    dynamicQuestions?: BriefDynamicQuestion[];
    dynamicAnswers?: Record<string, string>;
  } | null;
}): BriefInitialFormState {
  const normalizedAnswers: Record<string, string> = {};
  const rawAnswers = params.initialBrief?.answers;
  if (rawAnswers && typeof rawAnswers === 'object') {
    for (const [k, v] of Object.entries(rawAnswers)) {
      if (Array.isArray(v)) {
        const joined = v.map((item) => String(item || '').trim()).filter(Boolean).join(', ');
        if (joined) normalizedAnswers[k] = joined;
      } else if (typeof v === 'string' && v.trim()) {
        normalizedAnswers[k] = v.trim();
      }
    }
  }

  const initialShoot =
    (typeof params.initialBrief?.shootStyle === 'string' && params.initialBrief.shootStyle.trim()) ||
    normalizedAnswers.shoot_style ||
    'Talking Head + B-Roll';
  if (!normalizedAnswers.shoot_style && params.initialBrief?.shootStyle) {
    normalizedAnswers.shoot_style = initialShoot;
  }

  const referenceBlueprint =
    params.mode === 'adapt_reference' && params.initialBrief?.referenceBlueprint
      ? params.initialBrief.referenceBlueprint
      : null;

  const targetDurationSec = params.initialBrief?.targetDurationSec
    ? snapBriefDurationSec(params.initialBrief.targetDurationSec)
    : params.referenceReel?.durationSec
      ? snapBriefDurationSec(params.referenceReel.durationSec)
      : 35;

  const selectedHookBankItem = params.initialBrief?.selectedHookBankItem ?? null;
  const hookSelectionMode = deriveHookSelectionMode({
    hookAngleText: normalizedAnswers.hook_angle || '',
    explicitMode: params.initialBrief?.hookSelectionMode,
    selectedHookBankItem,
  });

  const rawExtraQs = Array.isArray(params.initialBrief?.additionalQuestions)
    ? params.initialBrief.additionalQuestions
    : Array.isArray(params.initialBrief?.dynamicQuestions)
      ? params.initialBrief.dynamicQuestions
      : [];
  const dynamicQuestions = rawExtraQs.slice(0, 3);

  const dynamicAnswers: Record<string, string> = {};
  if (params.initialBrief?.dynamicAnswers && typeof params.initialBrief.dynamicAnswers === 'object') {
    for (const [k, v] of Object.entries(params.initialBrief.dynamicAnswers)) {
      if (typeof v === 'string' && v.trim()) {
        dynamicAnswers[k] = v.trim();
      }
    }
  }

  return {
    answers: normalizedAnswers,
    targetDurationSec,
    shootStyle: initialShoot,
    referenceBlueprint,
    hookSelectionMode,
    selectedHookBankItem,
    dynamicQuestions,
    dynamicAnswers,
  };
}

export function toggleChipAnswerValue(
  currentValue: string,
  chip: string,
  selectionMode: BriefQuestionSelectionMode
): string {
  const trimmedChip = chip.trim();
  const trimmedCurr = String(currentValue || '').trim();
  if (!trimmedChip) return trimmedCurr;
  if (selectionMode === 'single') {
    return trimmedCurr === trimmedChip ? '' : trimmedChip;
  }
  return trimmedCurr === trimmedChip ? '' : trimmedChip;
}

export type BriefModalTabId = 'idea' | 'hook_proof' | 'beat_details';

export interface ProgressiveOptionsResult {
  visibleOptions: string[];
  hiddenCount: number;
  isExpanded: boolean;
}

export function sliceProgressiveOptions(
  options: ReadonlyArray<string>,
  expanded: boolean,
  selectedValue = '',
  previewLimit = 3
): ProgressiveOptionsResult {
  const cleanOptions = options.map((opt) => String(opt || '').trim()).filter(Boolean);
  if (cleanOptions.length <= previewLimit) {
    return {
      visibleOptions: cleanOptions,
      hiddenCount: 0,
      isExpanded: true,
    };
  }
  const normalizedSelected = String(selectedValue || '').trim();
  const selectedIndex = normalizedSelected
    ? cleanOptions.findIndex((opt) => opt === normalizedSelected)
    : -1;
  const effectiveExpanded = expanded || selectedIndex >= previewLimit;
  if (effectiveExpanded) {
    return {
      visibleOptions: cleanOptions,
      hiddenCount: 0,
      isExpanded: true,
    };
  }
  return {
    visibleOptions: cleanOptions.slice(0, previewLimit),
    hiddenCount: cleanOptions.length - previewLimit,
    isExpanded: false,
  };
}

export function isCustomBriefOptionValue(
  value: string,
  presets: ReadonlyArray<string>
): boolean {
  const cleanVal = String(value || '').trim();
  if (!cleanVal) return false;
  return !presets.some((preset) => preset.trim() === cleanVal);
}

export interface BriefTabStatusSummary {
  ideaReady: boolean;
  hookProofFilledCount: number;
  beatDetailsTotal: number;
  beatDetailsFilledCount: number;
}

export function computeBriefTabStatus(params: {
  answers: Record<string, string>;
  dynamicQuestions: ReadonlyArray<BriefDynamicQuestion>;
  dynamicAnswers: Record<string, string>;
}): BriefTabStatusSummary {
  const ideaReady = String(params.answers.subject || '').trim().length > 0;
  const hasHook = String(params.answers.hook_angle || '').trim().length > 0;
  const hasProof = String(params.answers.personal_proof || '').trim().length > 0;
  const beatDetailsTotal = params.dynamicQuestions.length;
  let beatDetailsFilledCount = 0;
  for (const dq of params.dynamicQuestions) {
    if (String(params.dynamicAnswers[dq.id] || '').trim().length > 0) {
      beatDetailsFilledCount += 1;
    }
  }
  return {
    ideaReady,
    hookProofFilledCount: (hasHook ? 1 : 0) + (hasProof ? 1 : 0),
    beatDetailsTotal,
    beatDetailsFilledCount,
  };
}

export function normalizeGeneratedScriptForStudio(
  rawScript: unknown,
  options: {
    existingCount?: number;
    seriesTotal?: number;
    editingExistingScript?: ScriptBlueprint | null;
    nowIso?: string;
  } = {}
): ScriptBlueprint {
  const rec = (rawScript && typeof rawScript === 'object' ? rawScript : {}) as Record<string, unknown>;
  const existing = options.editingExistingScript ?? null;
  const nowIso = options.nowIso || new Date().toISOString();
  const scriptId =
    existing?.id ||
    (typeof rec.id === 'string' && rec.id.trim()) ||
    `script-brief-${Date.now()}`;

  const dayNumber =
    existing?.dayNumber ??
    (typeof rec.dayNumber === 'number' && rec.dayNumber > 0
      ? rec.dayNumber
      : Math.max(1, (options.existingCount ?? 0) + 1));

  const seriesTotal =
    existing?.seriesTotal ??
    (typeof rec.seriesTotal === 'number' && rec.seriesTotal > 0
      ? rec.seriesTotal
      : Math.max(options.seriesTotal ?? 30, dayNumber));

  const targetDurationSeconds = snapBriefDurationSec(
    rec.targetDurationSeconds ?? rec.targetLengthSec ?? existing?.targetDurationSeconds ?? 35
  );

  const rawTimeline = Array.isArray(rec.timeline) && rec.timeline.length > 0
    ? rec.timeline
    : Array.isArray(rec.beats) && rec.beats.length > 0
      ? rec.beats
      : Array.isArray(rec.sections)
        ? rec.sections
        : [];

  const timeline: TimelineBeat[] = rawTimeline.map((item, idx) => {
    const b = (item && typeof item === 'object' ? item : {}) as Record<string, unknown>;
    const startSec = typeof b.startSec === 'number' ? b.startSec : idx * 7;
    const endSec = typeof b.endSec === 'number' ? b.endSec : (idx + 1) * 7;
    const fallbackSeg = `0:${String(Math.max(0, startSec)).padStart(2, '0')}–0:${String(Math.max(startSec + 1, endSec)).padStart(2, '0')}`;
    return {
      id: (typeof b.id === 'string' && b.id.trim()) || `${scriptId}-beat-${idx + 1}`,
      timeSegment:
        (typeof b.timeSegment === 'string' && b.timeSegment.trim()) ||
        (typeof b.timecode === 'string' && b.timecode.trim()) ||
        fallbackSeg,
      section:
        (typeof b.section === 'string' && b.section.trim()) ||
        (typeof b.label === 'string' && b.label.trim()) ||
        `Beat ${idx + 1}`,
      visualCue:
        (typeof b.visualCue === 'string' && b.visualCue.trim()) ||
        (typeof b.visualDirection === 'string' && b.visualDirection.trim()) ||
        (typeof b.visual_cue === 'string' && b.visual_cue.trim()) ||
        '',
      onScreenText:
        (typeof b.onScreenText === 'string' && b.onScreenText.trim()) || '',
      spokenScript:
        (typeof b.spokenScript === 'string' && b.spokenScript.trim()) ||
        (typeof b.spokenText === 'string' && b.spokenText.trim()) ||
        (typeof b.spoken_line === 'string' && b.spoken_line.trim()) ||
        '',
      ...(typeof b.targetDurationSeconds === 'number' && b.targetDurationSeconds > 0
        ? { targetDurationSeconds: Math.round(b.targetDurationSeconds) }
        : {}),
      deliveryNote:
        (typeof b.deliveryNote === 'string' && b.deliveryNote.trim()) ||
        (typeof b.delivery_note === 'string' && b.delivery_note.trim()) ||
        undefined,
      audioOrCutCue:
        (typeof b.audioOrCutCue === 'string' && b.audioOrCutCue.trim()) || undefined,
      referenceBeatLabel:
        (typeof b.referenceBeatLabel === 'string' && b.referenceBeatLabel.trim()) || undefined,
    };
  });

  const rawHooks = Array.isArray(rec.textHooks) ? rec.textHooks : [];
  const textHooks: TextHookOption[] | undefined =
    rawHooks.length > 0
      ? rawHooks.map((h, i) => {
          const hRec = (h && typeof h === 'object' ? h : {}) as Record<string, unknown>;
          return {
            id: (typeof hRec.id === 'string' && hRec.id.trim()) || `${scriptId}-hook-${i + 1}`,
            style: (typeof hRec.style === 'string' ? hRec.style : 'curious') as TextHookOption['style'],
            label: (typeof hRec.label === 'string' && hRec.label.trim()) || 'Hook',
            text: (typeof hRec.text === 'string' ? hRec.text : '').trim(),
          };
        })
      : undefined;

  const rawStudioSetup = (rec.studioSetup && typeof rec.studioSetup === 'object'
    ? rec.studioSetup
    : {}) as Record<string, unknown>;

  const creativeBrief =
    rec.creativeBrief && typeof rec.creativeBrief === 'object'
      ? (rec.creativeBrief as ScriptCreativeBrief)
      : existing?.creativeBrief;

  return {
    ...(existing || {}),
    id: scriptId,
    dayNumber,
    seriesTotal,
    title:
      (typeof rec.title === 'string' && rec.title.trim()) ||
      existing?.title ||
      'Guided Script Draft',
    subtitle:
      (typeof rec.subtitle === 'string' && rec.subtitle.trim()) ||
      existing?.subtitle ||
      `${targetDurationSeconds}s DNA-Adapted Script`,
    category:
      (typeof rec.category === 'string' && rec.category.trim()) ||
      existing?.category ||
      'Guided Brief',
    targetLength:
      (typeof rec.targetLength === 'string' && rec.targetLength.trim()) ||
      `${targetDurationSeconds}s`,
    targetDurationSeconds,
    goal:
      (typeof rec.goal === 'string' && rec.goal.trim()) ||
      (typeof rec.episodeGoal === 'string' && rec.episodeGoal.trim()) ||
      '',
    format: (rec.format as ScriptBlueprint['format']) || existing?.format,
    productionFormat:
      (rec.productionFormat as ScriptBlueprint['productionFormat']) || existing?.productionFormat,
    full_spoken_script:
      (typeof rec.full_spoken_script === 'string' && rec.full_spoken_script.trim()) ||
      timeline.map((b) => b.spokenScript).filter(Boolean).join(' '),
    sections: Array.isArray(rec.sections)
      ? (rec.sections as ScriptBlueprint['sections'])
      : undefined,
    audioDirection:
      (typeof rec.audioDirection === 'string' && rec.audioDirection.trim()) ||
      existing?.audioDirection,
    studioSetup: {
      framingAndLighting:
        (typeof rawStudioSetup.framingAndLighting === 'string' &&
          rawStudioSetup.framingAndLighting.trim()) ||
        (typeof rawStudioSetup.framingLighting === 'string' &&
          rawStudioSetup.framingLighting.trim()) ||
        '',
      bRollNeeded:
        (typeof rawStudioSetup.bRollNeeded === 'string' &&
          rawStudioSetup.bRollNeeded.trim()) ||
        '',
    },
    timeline,
    textHooks,
    caption:
      (typeof rec.caption === 'string' && rec.caption.trim()) ||
      (typeof rec.socialCaption === 'string' && rec.socialCaption.trim()) ||
      '',
    source: 'generated',
    productionStage: existing?.productionStage || 'scripted',
    creativeBrief,
    createdAt: existing?.createdAt || (typeof rec.createdAt === 'string' ? rec.createdAt : nowIso),
    updatedAt: nowIso,
  };
}
