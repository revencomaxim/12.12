import type { CarouselDeck } from './carouselUtils';
import type { IdeaNote, ScriptBlueprint } from '../types/script';
import type { CreatorNervousSystemContext } from './creatorNervousSystem';
import { stripMarkdownPlainText } from './markdownDisplay';
import { toLocalDateKey } from './plannerUtils';
import { extractCarouselText, extractScriptText } from './repurposePackagingUtils';
import type { VoiceDnaStoryFrame } from './voiceDnaUtils';

export type QuickIgStoryTab = 'daily' | 'repurpose';
export type QuickIgStoryFrameCount = 3 | 5;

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
}

export interface NormalizedQuickStorySequence {
  id: string;
  title: string;
  vibe: string;
  frames: NormalizedQuickStoryFrame[];
}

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
  options?: { visualVibe?: string }
): Record<string, unknown> {
  if (!ctx) return {};
  return {
    brandName: ctx.brandName || '',
    creatorHandle: ctx.creatorHandle || '',
    niche: ctx.niche || '',
    offer: ctx.offer || '',
    targetAudience: ctx.targetAudience || '',
    toneOfVoice: ctx.voiceAndTone || '',
    visualVibe: options?.visualVibe || ctx.lightingStyle || ctx.primaryFormat || '',
    tabooWords: Array.isArray(ctx.tabooWords) ? ctx.tabooWords.slice(0, 20) : [],
    savedCtas: Array.isArray(ctx.savedCtas) ? ctx.savedCtas.slice(0, 6) : [],
    contentOutputLanguage: ctx.contentOutputLanguage || '',
    gearFormat: ctx.gearSummary || ctx.primaryFormat || '',
  };
}

export function buildQuickStoryToolkitRequest(params: {
  tab: QuickIgStoryTab;
  frameCount: QuickIgStoryFrameCount;
  angleId: string;
  dailyUpdateInput: string;
  purposeId: string;
  selectedSource: QuickStorySourceOption | null;
  pastedText: string;
  creatorDna: CreatorNervousSystemContext | null | undefined;
  visualVibe?: string;
  styleDNA?: unknown;
  ecoMode?: boolean;
  variationNonce?: number;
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
  });

  if (params.tab === 'daily') {
    const cleanUpdate = params.dailyUpdateInput.trim();
    const savedCtas = Array.isArray(params.creatorDna?.savedCtas)
      ? params.creatorDna!.savedCtas
      : [];
    const ctaHint =
      angleObj.usesSavedCta && savedCtas.length > 0
        ? `\nSAVED CREATOR CTA OPTIONS:\n${savedCtas.map((c) => `- ${c}`).join('\n')}`
        : '';

    return {
      mode: 'ig-stories',
      payload: {
        topic: cleanUpdate || `Daily Story Spark — ${angleObj.label}`,
        angle: angleObj.label,
        frameCount: params.frameCount,
        sequenceCount: 1,
        scriptContext: cleanUpdate
          ? `TODAY'S MOMENT: ${cleanUpdate}\nANGLE: ${angleObj.label} (${angleObj.description})${ctaHint}`
          : `NO SPECIFIC UPDATE PROVIDED — generate an original, timely daily Story spark matching ${params.creatorDna?.niche || 'the creator'} and angle "${angleObj.label}".${ctaHint}`,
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
      storyPurpose: `${purposeObj.label} — ${purposeObj.description}`,
      frameCount: params.frameCount,
      sequenceCount: 1,
      scriptContext: `SOURCE (${sourceLabel}):\n${sourceBody.slice(0, 2200)}`,
      creatorDnaContext: dnaPayload,
      ...(params.variationNonce ? { variationSeed: params.variationNonce } : {}),
    },
    styleDNA: params.styleDNA,
    ecoMode: Boolean(params.ecoMode),
    ...(params.variationNonce ? { forceRefresh: true } : {}),
  };
}

export function normalizeQuickStorySequence(
  rawSequences: unknown,
  requestedFrameCount: QuickIgStoryFrameCount
): NormalizedQuickStorySequence | null {
  if (!Array.isArray(rawSequences) || rawSequences.length === 0) return null;
  const first = rawSequences[0] as {
    id?: string;
    title?: string;
    vibe?: string;
    frames?: VoiceDnaStoryFrame[];
  };
  if (!first || !Array.isArray(first.frames) || first.frames.length === 0) return null;

  const cleanFrames: NormalizedQuickStoryFrame[] = first.frames
    .slice(0, requestedFrameCount)
    .map((f, idx) => ({
      frameNumber: Number(f.frameNumber) > 0 ? Number(f.frameNumber) : idx + 1,
      frameRole: stripMarkdownPlainText(f.frameType || '') || 'Story Frame',
      visualCue: stripMarkdownPlainText(f.visualOrClip || ''),
      onScreenText: stripMarkdownPlainText(f.onScreenOrSpoken || ''),
      interactiveSticker: stripMarkdownPlainText(f.optionalSticker || ''),
    }));

  return {
    id: typeof first.id === 'string' && first.id ? first.id : `quick-story-${Date.now()}`,
    title: stripMarkdownPlainText(first.title || '') || 'IG Story Sequence',
    vibe: stripMarkdownPlainText(first.vibe || '') || 'Raw Tap-Through',
    frames: cleanFrames,
  };
}

export function formatSingleQuickStoryFrameClipboard(frame: NormalizedQuickStoryFrame): string {
  const num = String(frame.frameNumber).padStart(2, '0');
  const lines = [
    `Frame ${num} — ${frame.frameRole}`,
    frame.visualCue ? `Visual / Shot Cue: ${frame.visualCue}` : '',
    frame.onScreenText ? `On-Screen Text: ${frame.onScreenText}` : '',
    frame.interactiveSticker ? `Interactive Sticker: ${frame.interactiveSticker}` : '',
  ].filter(Boolean);
  return lines.join('\n');
}

export function formatAllQuickStoryFramesClipboard(sequence: NormalizedQuickStorySequence): string {
  const header = `${sequence.title}${sequence.vibe ? ` (${sequence.vibe})` : ''}`;
  const body = sequence.frames.map(formatSingleQuickStoryFrameClipboard).join('\n\n');
  return `${header}\n\n${body}`.trim();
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
