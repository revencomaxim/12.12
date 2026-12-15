import type { CarouselDeck } from './carouselUtils';
import type { IdeaNote, ScriptBlueprint } from '../types/script';
import type { CreatorNervousSystemContext } from './creatorNervousSystem';
import { stripMarkdownPlainText } from './markdownDisplay';
import { toLocalDateKey } from './plannerUtils';
import { extractCarouselText, extractScriptText } from './repurposePackagingUtils';
import type { VoiceDnaStoryFrame } from './voiceDnaUtils';
import {
  NATIVE_IG_STICKER_LABELS,
  NATIVE_IG_STICKERS,
  STORY_VISUAL_TYPE_LABELS,
  type NativeIgStickerType,
  type StoryCtaModeId,
  type StoryFrameCount,
  type StoryFrameVisualType,
  type StorySequenceGoalId,
  type StoryStickerSpec,
  type StoryStudioConfig,
  type StoryTonePacingId,
  type StoryVisualMixId,
} from '../constants/storyStudio';

export type QuickIgStoryTab = 'daily' | 'repurpose';
export type QuickIgStoryFrameCount = StoryFrameCount;

export interface QuickIgStoryAngleOption {
  id: string;
  label: string;
  description: string;
  usesSavedCta?: boolean;
}

export interface QuickIgStoryPurposeOption {
  id: string;
  label: string;
  description: string;
}

export const QUICK_IG_STORY_ANGLES: readonly QuickIgStoryAngleOption[] = [
  {
    id: 'behind-the-scenes',
    label: 'Behind the Scenes',
    description: 'Raw real-time workflow or studio moment',
  },
  {
    id: 'poll-engagement',
    label: 'Poll / Engagement',
    description: 'Low-friction tap-back poll or honest check-in',
  },
  {
    id: 'hot-take-myth',
    label: 'Hot Take / Myth',
    description: 'Contrarian truth your niche gets wrong',
  },
  {
    id: 'proof-milestone',
    label: 'Proof / Milestone',
    description: 'Quick screenshot, result, or honest lesson',
  },
  {
    id: 'soft-cta-offer',
    label: 'Soft CTA / Offer',
    description: 'Natural invite pulled from your Creator DNA CTA',
    usesSavedCta: true,
  },
] as const;

export const QUICK_IG_STORY_PURPOSES: readonly QuickIgStoryPurposeOption[] = [
  {
    id: 'tease-upcoming',
    label: 'Tease Upcoming Post',
    description: 'Build anticipation before your next Reel or drop',
  },
  {
    id: 'drive-views',
    label: 'Drive Views to New Reel',
    description: 'Hook curiosity so followers tap through to watch',
  },
  {
    id: 'break-down-lesson',
    label: 'Break Down Key Lesson',
    description: 'Distill one clear takeaway into fast Story cards',
  },
  {
    id: 'dm-conversion',
    label: 'DM Keyword Conversion',
    description: 'Warm up replies or a DM trigger keyword naturally',
  },
] as const;

export type QuickStorySourceKind = 'script' | 'carousel' | 'note' | 'dm-reel' | 'paste';

export interface QuickStoryDmInboxInput {
  id: string;
  source_url?: string | null;
  sender_note?: string | null;
  status?: string;
  created_at?: string;
  blueprint_summary_json?: {
    whyItWorked?: string;
    openingHook?: string;
    visualStructure?: string;
  } | null;
  tailored_concepts_json?: Array<{
    title?: string;
    openingHook?: string;
    angle?: string;
  }>;
  adapted_hooks_json?: string[];
}

export interface QuickStorySourceOption {
  id: string;
  kind: QuickStorySourceKind;
  groupLabel: string;
  title: string;
  subtitle: string;
  content: string;
  rawId?: string;
}

export interface NormalizedQuickStoryFrame {
  frameNumber: number;
  frameRole: string;
  visualCue: string;
  onScreenText: string;
  interactiveSticker: string;
  // Story Studio enriched optional fields (backward compatible with legacy saved stories)
  visualType?: StoryFrameVisualType;
  spokenScript?: string | null;
  stickerSpec?: StoryStickerSpec | null;
  retentionNote?: string;
  estimatedSeconds?: number;
}

export interface NormalizedQuickStorySequence {
  id: string;
  title: string;
  vibe: string;
  frames: NormalizedQuickStoryFrame[];
  // Story Studio enriched optional metadata
  goal?: StorySequenceGoalId;
  frameCount?: StoryFrameCount;
  visualMix?: StoryVisualMixId;
  tone?: StoryTonePacingId;
  ctaMode?: StoryCtaModeId;
  ctaKeywordOrLabel?: string;
  pillarNiche?: string;
  postingCadenceNote?: string;
}

const VALID_CLIENT_STICKERS = new Set<string>(NATIVE_IG_STICKERS);
const VALID_CLIENT_VISUAL_TYPES = new Set<string>(['talking_head', 'broll_text', 'static_photo']);

export function buildDmInboxStorySourceText(item: QuickStoryDmInboxInput): string {
  const parts: string[] = [];
  const concept = item.tailored_concepts_json?.[0];
  if (concept?.title) parts.push(`Title: ${stripMarkdownPlainText(concept.title)}`);
  if (concept?.openingHook) parts.push(`Hook: ${stripMarkdownPlainText(concept.openingHook)}`);
  if (concept?.angle) parts.push(`Angle: ${stripMarkdownPlainText(concept.angle)}`);
  if (item.adapted_hooks_json?.[0]) {
    parts.push(`Adapted Hook: ${stripMarkdownPlainText(item.adapted_hooks_json[0])}`);
  }
  if (item.blueprint_summary_json?.openingHook) {
    parts.push(`Opening Hook: ${stripMarkdownPlainText(item.blueprint_summary_json.openingHook)}`);
  }
  if (item.blueprint_summary_json?.whyItWorked) {
    parts.push(`Why It Worked: ${stripMarkdownPlainText(item.blueprint_summary_json.whyItWorked)}`);
  }
  if (item.sender_note) {
    parts.push(`Note: ${stripMarkdownPlainText(item.sender_note)}`);
  }
  if (item.source_url) {
    parts.push(`Source URL: ${item.source_url}`);
  }
  return parts.join('\n').trim();
}

export function buildQuickStorySources(params: {
  scripts: ScriptBlueprint[];
  carouselDecks: CarouselDeck[];
  ideaNotes: IdeaNote[];
  dmInboxItems?: QuickStoryDmInboxInput[];
}): QuickStorySourceOption[] {
  const sources: QuickStorySourceOption[] = [];

  for (const script of params.scripts.filter((s) => !s.archived).slice(0, 18)) {
    const content = extractScriptText(script).trim();
    if (!content) continue;
    sources.push({
      id: `script:${script.id}`,
      rawId: script.id,
      kind: 'script',
      groupLabel: 'Scripts',
      title: stripMarkdownPlainText(script.title) || 'Untitled Script',
      subtitle: stripMarkdownPlainText(script.category || 'Script'),
      content,
    });
  }

  for (const deck of params.carouselDecks.slice(0, 14)) {
    const content = extractCarouselText(deck).trim();
    if (!content) continue;
    sources.push({
      id: `carousel:${deck.id}`,
      rawId: deck.id,
      kind: 'carousel',
      groupLabel: 'Carousels',
      title: stripMarkdownPlainText(deck.title) || 'Untitled Carousel',
      subtitle: `${deck.slides?.length || 0} slides`,
      content,
    });
  }

  for (const note of params.ideaNotes.slice(0, 18)) {
    const body = stripMarkdownPlainText(note.content || '');
    const title = stripMarkdownPlainText(note.title || '');
    if (!body && !title) continue;
    sources.push({
      id: `note:${note.id}`,
      rawId: note.id,
      kind: 'note',
      groupLabel: 'Notes',
      title: title || body.slice(0, 56),
      subtitle: stripMarkdownPlainText(note.category || 'Note'),
      content: [title, body].filter(Boolean).join('\n'),
    });
  }

  for (const dm of (params.dmInboxItems || []).slice(0, 12)) {
    if (dm.status && dm.status !== 'ready') continue;
    const content = buildDmInboxStorySourceText(dm);
    if (!content) continue;
    const conceptTitle = dm.tailored_concepts_json?.[0]?.title;
    const label =
      stripMarkdownPlainText(conceptTitle || dm.sender_note || dm.adapted_hooks_json?.[0] || '') ||
      'DM Inbox Reel';
    sources.push({
      id: `dm:${dm.id}`,
      rawId: dm.id,
      kind: 'dm-reel',
      groupLabel: 'DM Inbox Reels',
      title: label.slice(0, 72),
      subtitle: 'Instagram DM Reel',
      content,
    });
  }

  sources.push({
    id: 'paste',
    kind: 'paste',
    groupLabel: 'Custom Input',
    title: 'Paste Text',
    subtitle: 'Paste notes, transcript, or draft',
    content: '',
  });

  return sources;
}

export function resolveDefaultQuickStorySourceId(params: {
  sources: QuickStorySourceOption[];
  activeSection: string;
  studioSubTab?: string;
  studioScriptsMode?: string;
  activeScriptId?: string;
  activeCarouselDeckId?: string;
}): string {
  const {
    sources,
    activeSection,
    studioSubTab,
    studioScriptsMode,
    activeScriptId,
    activeCarouselDeckId,
  } = params;

  if (
    activeSection === 'studio' &&
    studioSubTab === 'scripts' &&
    studioScriptsMode === 'scripts' &&
    activeScriptId
  ) {
    const match = sources.find((s) => s.id === `script:${activeScriptId}`);
    if (match) return match.id;
  }

  if (
    activeSection === 'studio' &&
    studioSubTab === 'carousels' &&
    activeCarouselDeckId
  ) {
    const match = sources.find((s) => s.id === `carousel:${activeCarouselDeckId}`);
    if (match) return match.id;
  }

  return sources[0]?.id || 'paste';
}

export function buildQuickStoryCreatorDnaPayload(
  ctx: CreatorNervousSystemContext | null | undefined,
  options?: { visualVibe?: string; secondaryNiches?: string[] }
): Record<string, unknown> {
  if (!ctx) return {};
  return {
    brandName: ctx.brandName || '',
    creatorHandle: ctx.creatorHandle || '',
    niche: ctx.niche || '',
    ...(Array.isArray(options?.secondaryNiches) && options.secondaryNiches.length > 0
      ? { secondaryNiches: options.secondaryNiches.slice(0, 3) }
      : {}),
    offer: ctx.offer || '',
    targetAudience: ctx.targetAudience || '',
    toneOfVoice: ctx.voiceAndTone || '',
    visualVibe: options?.visualVibe || ctx.lightingStyle || ctx.primaryFormat || '',
    tabooWords: Array.isArray(ctx.tabooWords) ? ctx.tabooWords.slice(0, 20) : [],
    savedCtas: Array.isArray(ctx.savedCtas) ? ctx.savedCtas.slice(0, 6) : [],
    contentOutputLanguage: ctx.contentOutputLanguage || '',
    gearFormat: ctx.gearSummary || ctx.primaryFormat || '',
    speakingPaceWpm: ctx.speakingPaceWpm || undefined,
  };
}

export function buildQuickStoryToolkitRequest(params: {
  tab: QuickIgStoryTab;
  frameCount: QuickIgStoryFrameCount;
  angleId?: string;
  dailyUpdateInput: string;
  purposeId?: string;
  selectedSource: QuickStorySourceOption | null;
  pastedText: string;
  creatorDna: CreatorNervousSystemContext | null | undefined;
  visualVibe?: string;
  secondaryNiches?: string[];
  styleDNA?: unknown;
  ecoMode?: boolean;
  variationNonce?: number;
  // Story Studio rich filters (optional for backward compatibility)
  goal?: StorySequenceGoalId;
  visualMix?: StoryVisualMixId;
  tone?: StoryTonePacingId;
  ctaMode?: StoryCtaModeId;
  ctaKeywordOrLabel?: string;
  pillarNiche?: string;
  includeStickers?: boolean;
}): {
  mode: 'ig-stories';
  payload: Record<string, unknown>;
  styleDNA?: unknown;
  ecoMode: boolean;
  forceRefresh?: boolean;
} {
  const angleObj =
    QUICK_IG_STORY_ANGLES.find((a) => a.id === params.angleId) || QUICK_IG_STORY_ANGLES[0];
  const purposeObj =
    QUICK_IG_STORY_PURPOSES.find((p) => p.id === params.purposeId) || QUICK_IG_STORY_PURPOSES[0];
  const dnaPayload = buildQuickStoryCreatorDnaPayload(params.creatorDna, {
    visualVibe: params.visualVibe,
    secondaryNiches: params.secondaryNiches,
  });

  const sharedStoryFilters: Record<string, unknown> = {
    ...(params.goal ? { goal: params.goal } : {}),
    ...(params.visualMix ? { visualMix: params.visualMix } : {}),
    ...(params.tone ? { tone: params.tone } : {}),
    ...(params.ctaMode ? { ctaMode: params.ctaMode } : {}),
    ...(params.ctaKeywordOrLabel?.trim()
      ? { ctaKeywordOrLabel: params.ctaKeywordOrLabel.trim().slice(0, 80) }
      : {}),
    ...(params.pillarNiche && params.pillarNiche !== 'auto'
      ? { pillarNiche: params.pillarNiche }
      : {}),
    ...(typeof params.includeStickers === 'boolean'
      ? { includeStickers: params.includeStickers }
      : {}),
  };

  if (params.tab === 'daily') {
    const cleanUpdate = params.dailyUpdateInput.trim();
    const savedCtas = Array.isArray(params.creatorDna?.savedCtas)
      ? params.creatorDna!.savedCtas
      : [];
    const usesOfferCta =
      angleObj.usesSavedCta ||
      params.goal === 'soft_sell' ||
      params.goal === 'poll_to_dm' ||
      params.ctaMode === 'dm_keyword' ||
      params.ctaMode === 'link_sticker';
    const ctaHint =
      usesOfferCta && savedCtas.length > 0
        ? `\nSAVED CREATOR CTA OPTIONS:\n${savedCtas.map((c) => `- ${c}`).join('\n')}`
        : '';

    return {
      mode: 'ig-stories',
      payload: {
        topic: cleanUpdate || `Daily Story Spark — ${angleObj.label}`,
        sourceTopic: cleanUpdate || undefined,
        angle: angleObj.label,
        frameCount: params.frameCount,
        sequenceCount: 1,
        ...sharedStoryFilters,
        scriptContext: cleanUpdate
          ? `TODAY'S MOMENT: ${cleanUpdate}\nANGLE: ${angleObj.label} (${angleObj.description})${ctaHint}`
          : `NO SPECIFIC UPDATE PROVIDED — generate an original, timely daily Story spark matching ${params.pillarNiche && params.pillarNiche !== 'auto' ? params.pillarNiche : params.creatorDna?.niche || 'the creator'} and angle "${angleObj.label}".${ctaHint}`,
        creatorDnaContext: dnaPayload,
        ...(params.variationNonce ? { variationSeed: params.variationNonce } : {}),
      },
      styleDNA: params.styleDNA,
      ecoMode: Boolean(params.ecoMode),
      ...(params.variationNonce ? { forceRefresh: true } : {}),
    };
  }

  const selectedSource = params.selectedSource;
  const isPaste = !selectedSource || selectedSource.kind === 'paste';
  const sourceBody = isPaste ? params.pastedText.trim() : selectedSource.content.trim();
  const sourceLabel = isPaste
    ? 'Custom Pasted Content'
    : `${selectedSource.groupLabel}: ${selectedSource.title}`;

  return {
    mode: 'ig-stories',
    payload: {
      topic: `Repurpose (${purposeObj.label}): ${isPaste ? 'Custom Content' : selectedSource.title}`,
      sourceTopic: isPaste ? params.pastedText.trim().slice(0, 120) : selectedSource.title,
      storyPurpose: `${purposeObj.label} — ${purposeObj.description}`,
      frameCount: params.frameCount,
      sequenceCount: 1,
      ...sharedStoryFilters,
      scriptContext: `SOURCE (${sourceLabel}):\n${sourceBody.slice(0, 2200)}`,
      creatorDnaContext: dnaPayload,
      ...(params.variationNonce ? { variationSeed: params.variationNonce } : {}),
    },
    styleDNA: params.styleDNA,
    ecoMode: Boolean(params.ecoMode),
    ...(params.variationNonce ? { forceRefresh: true } : {}),
  };
}

export function buildSingleFrameRegenerateRequest(params: {
  frameIndex: number;
  existingFrames: NormalizedQuickStoryFrame[];
  sequenceConfig: StoryStudioConfig & { topic?: string };
  frameInstruction?: string;
  creatorDna: CreatorNervousSystemContext | null | undefined;
  secondaryNiches?: string[];
  styleDNA?: unknown;
  ecoMode?: boolean;
  profileId?: string;
}): Record<string, unknown> {
  return {
    frameIndex: params.frameIndex,
    existingFrames: params.existingFrames,
    sequenceConfig: {
      goal: params.sequenceConfig.goal,
      frameCount: params.sequenceConfig.frameCount,
      visualMix: params.sequenceConfig.visualMix,
      tone: params.sequenceConfig.tone,
      ctaMode: params.sequenceConfig.ctaMode,
      ctaKeywordOrLabel: params.sequenceConfig.ctaKeywordOrLabel || '',
      pillarNiche:
        params.sequenceConfig.pillarNiche && params.sequenceConfig.pillarNiche !== 'auto'
          ? params.sequenceConfig.pillarNiche
          : '',
      includeStickers: params.sequenceConfig.includeStickers !== false,
      topic: params.sequenceConfig.topic || '',
    },
    frameInstruction: (params.frameInstruction || '').trim().slice(0, 300),
    creatorDnaContext: buildQuickStoryCreatorDnaPayload(params.creatorDna, {
      secondaryNiches: params.secondaryNiches,
    }),
    styleDNA: params.styleDNA,
    ecoMode: Boolean(params.ecoMode),
    ...(params.profileId ? { profileId: params.profileId } : {}),
  };
}

function normalizeClientStickerSpec(raw: unknown): StoryStickerSpec | null {
  if (!raw || typeof raw !== 'object') return null;
  const obj = raw as Record<string, unknown>;
  const rawType = String(obj.type || '').trim().toLowerCase();
  if (!VALID_CLIENT_STICKERS.has(rawType)) return null;
  const promptText = stripMarkdownPlainText(String(obj.promptText || '')).trim();
  if (!promptText) return null;
  const placementNote =
    stripMarkdownPlainText(String(obj.placementNote || '')).trim() ||
    'Lower-center thumb zone';
  const options = Array.isArray(obj.options)
    ? obj.options
        .map((o) => stripMarkdownPlainText(String(o || '')).trim())
        .filter(Boolean)
        .slice(0, 4)
    : undefined;
  return {
    type: rawType as NativeIgStickerType,
    promptText,
    ...(options && options.length > 0 ? { options } : {}),
    placementNote,
  };
}

export function formatClientStickerSpec(sticker: StoryStickerSpec | null | undefined): string {
  if (!sticker) return '';
  const label = NATIVE_IG_STICKER_LABELS[sticker.type] || sticker.type;
  const opts =
    Array.isArray(sticker.options) && sticker.options.length > 0
      ? ` (${sticker.options.join(' / ')})`
      : '';
  return `${label}: ${sticker.promptText}${opts}`;
}

export function normalizeSingleStoryFrame(
  raw: unknown,
  fallbackIndex: number
): NormalizedQuickStoryFrame {
  const f = (raw && typeof raw === 'object' ? raw : {}) as Record<string, unknown>;
  const rawVisualType = String(f.visualType || '').trim().toLowerCase();
  const visualType: StoryFrameVisualType | undefined = VALID_CLIENT_VISUAL_TYPES.has(rawVisualType)
    ? (rawVisualType as StoryFrameVisualType)
    : undefined;

  const stickerSpec = normalizeClientStickerSpec(f.stickerSpec);
  const rawLegacySticker = stripMarkdownPlainText(
    String(f.interactiveSticker || f.optionalSticker || '')
  );
  const interactiveSticker =
    (stickerSpec ? formatClientStickerSpec(stickerSpec) : '') || rawLegacySticker;

  const rawSpoken =
    typeof f.spokenScript === 'string'
      ? stripMarkdownPlainText(f.spokenScript).trim()
      : '';
  const spokenScript: string | null | undefined =
    visualType === 'static_photo'
      ? null
      : rawSpoken
        ? rawSpoken
        : f.spokenScript === null
          ? null
          : undefined;

  const rawSec = Number(f.estimatedSeconds);
  const estimatedSeconds =
    Number.isFinite(rawSec) && rawSec >= 3 && rawSec <= 30 ? Math.round(rawSec) : undefined;

  return {
    frameNumber: Number(f.frameNumber) > 0 ? Number(f.frameNumber) : fallbackIndex + 1,
    frameRole:
      stripMarkdownPlainText(String(f.role || f.frameRole || f.frameType || '')) || 'Story Frame',
    visualCue: stripMarkdownPlainText(
      String(f.visualDirection || f.visualCue || f.visualOrClip || '')
    ),
    onScreenText: stripMarkdownPlainText(
      String(f.onScreenText || f.onScreenOrSpoken || '')
    ),
    interactiveSticker,
    ...(visualType ? { visualType } : {}),
    ...(spokenScript !== undefined ? { spokenScript } : {}),
    ...(stickerSpec !== null ? { stickerSpec } : { stickerSpec: null }),
    ...(typeof f.retentionNote === 'string' && f.retentionNote.trim()
      ? { retentionNote: stripMarkdownPlainText(f.retentionNote) }
      : {}),
    ...(estimatedSeconds !== undefined ? { estimatedSeconds } : {}),
  };
}

export function normalizeQuickStorySequence(
  rawSequences: unknown,
  requestedFrameCount: QuickIgStoryFrameCount
): NormalizedQuickStorySequence | null {
  let first: Record<string, unknown> | null = null;
  if (Array.isArray(rawSequences) && rawSequences.length > 0) {
    first = rawSequences[0] as Record<string, unknown>;
  } else if (
    rawSequences &&
    typeof rawSequences === 'object' &&
    Array.isArray((rawSequences as { frames?: unknown[] }).frames)
  ) {
    first = rawSequences as Record<string, unknown>;
  }
  if (!first || !Array.isArray(first.frames) || first.frames.length === 0) return null;

  const cleanFrames: NormalizedQuickStoryFrame[] = (first.frames as Array<VoiceDnaStoryFrame | Record<string, unknown>>)
    .slice(0, requestedFrameCount)
    .map((f, idx) => normalizeSingleStoryFrame(f, idx));

  const title =
    stripMarkdownPlainText(String(first.sequenceTitle || first.title || '')) ||
    'IG Story Sequence';
  const vibe = stripMarkdownPlainText(String(first.vibe || '')) || 'Raw Tap-Through';
  const postingCadenceNote =
    typeof first.postingCadenceNote === 'string' && first.postingCadenceNote.trim()
      ? stripMarkdownPlainText(first.postingCadenceNote)
      : undefined;

  return {
    id: typeof first.id === 'string' && first.id ? first.id : `quick-story-${Date.now()}`,
    title,
    vibe,
    frames: cleanFrames,
    ...(typeof first.goal === 'string' ? { goal: first.goal as StorySequenceGoalId } : {}),
    ...(first.frameCount === 3 || first.frameCount === 5 || first.frameCount === 7
      ? { frameCount: first.frameCount as StoryFrameCount }
      : {}),
    ...(typeof first.visualMix === 'string'
      ? { visualMix: first.visualMix as StoryVisualMixId }
      : {}),
    ...(typeof first.tone === 'string' ? { tone: first.tone as StoryTonePacingId } : {}),
    ...(typeof first.ctaMode === 'string' ? { ctaMode: first.ctaMode as StoryCtaModeId } : {}),
    ...(typeof first.pillarNiche === 'string' && first.pillarNiche.trim()
      ? { pillarNiche: stripMarkdownPlainText(first.pillarNiche) }
      : {}),
    ...(postingCadenceNote ? { postingCadenceNote } : {}),
  };
}

export function formatSingleQuickStoryFrameClipboard(frame: NormalizedQuickStoryFrame): string {
  const num = String(frame.frameNumber).padStart(2, '0');
  const visualTypePart = frame.visualType
    ? ` (${STORY_VISUAL_TYPE_LABELS[frame.visualType]}${frame.estimatedSeconds ? ` · ~${frame.estimatedSeconds}s` : ''})`
    : '';
  const stickerLine = frame.stickerSpec
    ? `Interactive Sticker: [${NATIVE_IG_STICKER_LABELS[frame.stickerSpec.type]}] ${frame.stickerSpec.promptText}${
        frame.stickerSpec.options?.length ? ` (${frame.stickerSpec.options.join(' / ')})` : ''
      }${frame.stickerSpec.placementNote ? ` — Place: ${frame.stickerSpec.placementNote}` : ''}`
    : frame.interactiveSticker
      ? `Interactive Sticker: ${frame.interactiveSticker}`
      : '';
  const lines = [
    `Frame ${num} — ${frame.frameRole}${visualTypePart}`,
    frame.visualCue ? `Visual / Shot Cue: ${frame.visualCue}` : '',
    frame.onScreenText ? `On-Screen Text: ${frame.onScreenText}` : '',
    frame.spokenScript ? `Spoken Script: "${frame.spokenScript}"` : '',
    stickerLine,
  ].filter(Boolean);
  return lines.join('\n');
}

export function formatAllQuickStoryFramesClipboard(sequence: NormalizedQuickStorySequence): string {
  const header = `${sequence.title}${sequence.vibe ? ` (${sequence.vibe})` : ''}`;
  const cadence = sequence.postingCadenceNote ? `Cadence: ${sequence.postingCadenceNote}\n` : '';
  const body = sequence.frames.map(formatSingleQuickStoryFrameClipboard).join('\n\n');
  return `${header}\n${cadence}\n${body}`.trim();
}

export function buildQuickStoryNotePayload(
  sequence: NormalizedQuickStorySequence,
  sourceLabel?: string
): {
  title: string;
  content: string;
  category: IdeaNote['category'];
  priority: IdeaNote['priority'];
  remindAt: null;
  hashtags: string[];
} {
  const prefix = sourceLabel ? `${sourceLabel}\n\n` : '';
  return {
    title: `IG Stories: ${sequence.title}`.slice(0, 120),
    content: `${prefix}${formatAllQuickStoryFramesClipboard(sequence)}`,
    category: 'hook',
    priority: 'normal',
    remindAt: null,
    hashtags: ['#igstories'],
  };
}

export function buildQuickStoryCalendarTaskPayload(
  sequence: NormalizedQuickStorySequence,
  now: Date | number = new Date()
): {
  dateKey: string;
  title: string;
  notes: string;
  category: 'post';
  priority: 'normal';
} {
  return {
    dateKey: toLocalDateKey(now),
    title: `Post IG Stories: ${sequence.title}`.slice(0, 180),
    notes: formatAllQuickStoryFramesClipboard(sequence).slice(0, 1000),
    category: 'post',
    priority: 'normal',
  };
}

