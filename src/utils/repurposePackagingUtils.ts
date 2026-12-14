import type {
  AiBoard,
  BrandProfile,
  ContentStudioSubTab,
  PackagingPlatformId,
  PlatformPackFields,
  RepurposePack,
  SocialPlatform,
  StudioPostProject,
} from '../types/aiBoard';
import type { ActivePlatformId, HashtagStrategy } from '../types/creatorPersonalization';
import type { IdeaNote, ScriptBlueprint, StyleDNA } from '../types/script';
import type { CarouselDeck } from './carouselUtils';
import { stripMarkdownPlainText } from './markdownDisplay';

export type ActiveRepurposeTab = 'studio' | 'my-content';

export type RepurposeOutputTargetId = 'reels' | 'carousel' | 'hooks' | 'newsletter';

export interface RepurposeOutputTargetMeta {
  id: RepurposeOutputTargetId;
  label: string;
  shortLabel: string;
}

export const REPURPOSE_OUTPUT_TARGETS: RepurposeOutputTargetMeta[] = [
  { id: 'reels', label: '2 Short-Form Reels', shortLabel: '2 Reels' },
  { id: 'carousel', label: '1 Carousel Deck', shortLabel: 'Carousel' },
  { id: 'hooks', label: '10 Hooks', shortLabel: '10 Hooks' },
  { id: 'newsletter', label: '1 Newsletter / Thread', shortLabel: 'Newsletter / Thread' },
];

export interface PackagingPlatformMeta {
  id: PackagingPlatformId;
  label: string;
  short: string;
  captionLimit: number;
  coverTitleLimit: number;
  coverTitleLabel: string;
  coverTitlePlaceholder: string;
  captionPlaceholder: string;
  pinnedCommentPlaceholder: string;
  hashtagsPlaceholder: string;
}

export const PACKAGING_PLATFORMS: PackagingPlatformMeta[] = [
  {
    id: 'instagram',
    label: 'IG Reels',
    short: 'IG',
    captionLimit: 2200,
    coverTitleLimit: 85,
    coverTitleLabel: 'Reel Cover / Hook Line',
    coverTitlePlaceholder: 'e.g., The 3-Second Fix That Doubled Watch Time',
    captionPlaceholder:
      'Lead with a curiosity hook, break steps into scannable 1–2 line beats, and end with a save-worthy CTA...',
    pinnedCommentPlaceholder: 'e.g., Comment "PACK" and I’ll drop the full checklist.',
    hashtagsPlaceholder: '#reelsstrategy #creatorworkflow #shortformvideo',
  },
  {
    id: 'tiktok',
    label: 'TikTok',
    short: 'TT',
    captionLimit: 2200,
    coverTitleLimit: 85,
    coverTitleLabel: 'On-Screen Cover Hook',
    coverTitlePlaceholder: 'e.g., Stop doing this in the first 2 seconds',
    captionPlaceholder:
      'Write a punchy, conversational caption using exact search phrases viewers type into TikTok...',
    pinnedCommentPlaceholder: 'e.g., Part 2 breaks down the exact step-by-step workflow — want it next?',
    hashtagsPlaceholder: '#tiktoktips #contentcreator #howto',
  },
  {
    id: 'youtube',
    label: 'YT Shorts',
    short: 'YT',
    captionLimit: 5000,
    coverTitleLimit: 100,
    coverTitleLabel: 'YT Shorts Title',
    coverTitlePlaceholder: 'e.g., 3 Mistakes Beginners Make (And How to Fix Them)',
    captionPlaceholder:
      'Add a searchable 2–3 line description, key takeaway, and link to your next video or resource...',
    pinnedCommentPlaceholder: 'e.g., Full breakdown + checklist linked here. Which step helped most?',
    hashtagsPlaceholder: '#shorts #youtubeshorts #tips',
  },
  {
    id: 'linkedin',
    label: 'LinkedIn',
    short: 'LI',
    captionLimit: 3000,
    coverTitleLimit: 120,
    coverTitleLabel: 'Opening Hook Line (Above the Fold)',
    coverTitlePlaceholder: 'e.g., Most beginners overcomplicate this step. Here is the simpler 3-part method.',
    captionPlaceholder:
      'Structure with crisp white space: strong opening claim, 3–5 concrete lessons, and a thoughtful question...',
    pinnedCommentPlaceholder: 'e.g., Drop your current bottleneck below — happy to share a tip.',
    hashtagsPlaceholder: '#Tips #Workflow #Learning',
  },
  {
    id: 'x',
    label: 'X / Thread',
    short: 'X',
    captionLimit: 280,
    coverTitleLimit: 100,
    coverTitleLabel: 'Thread Opener / Hook Tweet',
    coverTitlePlaceholder: 'e.g., One clear insight can become 5 useful posts. Here is the quick breakdown:',
    captionPlaceholder:
      'Keep the lead post under 280 chars — crisp claim, clear takeaway, clean hook...',
    pinnedCommentPlaceholder: 'e.g., Bookmark this post so you can come back to the checklist later.',
    hashtagsPlaceholder: '#tips #checklist',
  },
];

export function getPlatformSpacingButtonLabel(platform: PackagingPlatformId): string {
  switch (platform) {
    case 'instagram':
      return 'Format IG Line Breaks';
    case 'linkedin':
      return 'Format LinkedIn Spacing';
    case 'x':
      return 'Format X Thread Breaks';
    case 'tiktok':
    case 'youtube':
      return 'Format Script Spacing';
    default:
      return 'Format Line Breaks';
  }
}

export const PACKAGING_PLATFORM_MAP: Record<PackagingPlatformId, PackagingPlatformMeta> =
  PACKAGING_PLATFORMS.reduce(
    (acc, item) => {
      acc[item.id] = item;
      return acc;
    },
    {} as Record<PackagingPlatformId, PackagingPlatformMeta>
  );

export function mapActivePlatformsToPackagingIds(
  activePlatforms?: readonly ActivePlatformId[] | null
): PackagingPlatformId[] {
  if (!Array.isArray(activePlatforms) || activePlatforms.length === 0) {
    return ['instagram'];
  }
  const out: PackagingPlatformId[] = [];
  for (const p of activePlatforms) {
    const mapped: PackagingPlatformId | null =
      p === 'ig'
        ? 'instagram'
        : p === 'tiktok'
          ? 'tiktok'
          : p === 'yt_shorts'
            ? 'youtube'
            : p === 'linkedin'
              ? 'linkedin'
              : p === 'x'
                ? 'x'
                : null;
    if (mapped && !out.includes(mapped)) {
      out.push(mapped);
    }
  }
  return out.length > 0 ? out : ['instagram'];
}

export function createEmptyPlatformFields(): PlatformPackFields {
  return {
    coverTitle: '',
    caption: '',
    pinnedComment: '',
    hashtags: '',
  };
}

export function createEmptyPlatformPacksMap(): Record<PackagingPlatformId, PlatformPackFields> {
  return {
    instagram: createEmptyPlatformFields(),
    tiktok: createEmptyPlatformFields(),
    youtube: createEmptyPlatformFields(),
    linkedin: createEmptyPlatformFields(),
    x: createEmptyPlatformFields(),
  };
}

export function normalizeRepurposeTab(tab?: ContentStudioSubTab): ActiveRepurposeTab {
  return tab === 'my-content' ? 'my-content' : 'studio';
}

export function isPackagingPlatformId(value: string | undefined): value is PackagingPlatformId {
  return (
    value === 'instagram' ||
    value === 'tiktok' ||
    value === 'youtube' ||
    value === 'linkedin' ||
    value === 'x'
  );
}

export function resolvePrimaryPlatform(
  channels?: SocialPlatform[],
  explicit?: PackagingPlatformId
): PackagingPlatformId {
  if (explicit && isPackagingPlatformId(explicit)) return explicit;
  if (Array.isArray(channels)) {
    for (const ch of channels) {
      if (isPackagingPlatformId(ch)) return ch;
    }
  }
  return 'instagram';
}

export interface ImportableRepurposeSource {
  id: string;
  kind: 'script' | 'board-output' | 'note' | 'carousel';
  groupLabel: string;
  title: string;
  subtitle: string;
  content: string;
  updatedAt?: string;
}

const SOURCE_KIND_TAG_MAP: Record<ImportableRepurposeSource['kind'], string> = {
  script: 'Script',
  'board-output': 'Board',
  note: 'Note',
  carousel: 'Carousel',
};

function formatShortMonthDay(rawDate?: string): string {
  if (!rawDate) return '';
  const parsed = new Date(rawDate);
  if (Number.isNaN(parsed.getTime())) return '';
  const months = [
    'Jan',
    'Feb',
    'Mar',
    'Apr',
    'May',
    'Jun',
    'Jul',
    'Aug',
    'Sep',
    'Oct',
    'Nov',
    'Dec',
  ];
  return `${months[parsed.getUTCMonth()]} ${parsed.getUTCDate()}`;
}

export function formatRepurposeSourceOptionLabel(
  item: Pick<ImportableRepurposeSource, 'kind' | 'title' | 'updatedAt'>,
  maxTitleLength = 42
): string {
  const tag = SOURCE_KIND_TAG_MAP[item.kind] || 'Source';
  const cleanedTitle = stripMarkdownPlainText(item.title) || 'Untitled';
  const trimmedTitle =
    cleanedTitle.length > maxTitleLength
      ? `${cleanedTitle.slice(0, Math.max(8, maxTitleLength - 1)).trimEnd()}…`
      : cleanedTitle;
  const dateLabel = formatShortMonthDay(item.updatedAt);
  return dateLabel ? `[${tag}] ${trimmedTitle} · ${dateLabel}` : `[${tag}] ${trimmedTitle}`;
}

export function extractScriptText(script: ScriptBlueprint): string {
  const parts: string[] = [];
  const primaryHook = script.textHooks?.[0]?.text?.trim() || script.subtitle?.trim();
  if (primaryHook) parts.push(`Hook: ${primaryHook}`);
  if (script.full_spoken_script?.trim()) {
    parts.push(script.full_spoken_script.trim());
  } else if (Array.isArray(script.timeline) && script.timeline.length > 0) {
    const timelineLines = script.timeline
      .map((beat) => {
        const line = [
          beat.section,
          beat.spokenScript || beat.voiceover || beat.visualCue || beat.onScreenText,
        ]
          .filter(Boolean)
          .join(': ')
          .trim();
        return line;
      })
      .filter(Boolean);
    if (timelineLines.length > 0) {
      parts.push(timelineLines.join('\n'));
    }
  }
  if (script.caption?.trim()) parts.push(script.caption.trim());
  return parts.join('\n\n').trim() || script.title;
}

export function extractCarouselText(deck: CarouselDeck): string {
  const slideLines = (deck.slides || [])
    .map((s, idx) => {
      const headline = (s.headline || '').trim();
      const body = (s.bodyCopy || '').trim();
      if (!headline && !body) return '';
      return `Slide ${idx + 1}: ${headline}${body ? ` — ${body}` : ''}`;
    })
    .filter(Boolean);
  return slideLines.join('\n') || deck.title;
}

export function buildImportableSources(params: {
  scripts: ScriptBlueprint[];
  boards: AiBoard[];
  ideaNotes?: IdeaNote[];
  carouselDecks: CarouselDeck[];
}): ImportableRepurposeSource[] {
  const sources: ImportableRepurposeSource[] = [];

  for (const script of params.scripts.slice(0, 25)) {
    const content = extractScriptText(script);
    if (!content) continue;
    sources.push({
      id: `script:${script.id}`,
      kind: 'script',
      groupLabel: 'Script Studio',
      title: script.title || 'Untitled Script',
      subtitle: script.category || 'Script',
      content,
      updatedAt: script.updatedAt || script.createdAt,
    });
  }

  for (const board of params.boards) {
    const outputs = (board.nodes || []).filter(
      (n) => (n.kind === 'output' || n.kind === 'note') && (n.content || '').trim().length >= 16
    );
    for (const node of outputs.slice(0, 12)) {
      sources.push({
        id: `board:${board.id}:${node.id}`,
        kind: 'board-output',
        groupLabel: 'AI Agent Board',
        title: node.title || 'Board Output',
        subtitle: board.title || 'Board',
        content: (node.content || '').trim(),
        updatedAt: board.updatedAt || board.createdAt,
      });
    }
  }

  for (const note of (params.ideaNotes || []).slice(0, 20)) {
    const body = (note.content || '').trim();
    if (!body && !note.title?.trim()) continue;
    sources.push({
      id: `note:${note.id}`,
      kind: 'note',
      groupLabel: 'Quick Notes',
      title: note.title?.trim() || body.slice(0, 52),
      subtitle: note.category || 'Quick Note',
      content: body || note.title,
      updatedAt: note.updatedAt || note.createdAt,
    });
  }

  for (const deck of params.carouselDecks.slice(0, 15)) {
    const content = extractCarouselText(deck);
    if (!content) continue;
    sources.push({
      id: `carousel:${deck.id}`,
      kind: 'carousel',
      groupLabel: 'Carousels',
      title: deck.title || 'Untitled Carousel',
      subtitle: `${deck.slides?.length || 0} slides`,
      content,
      updatedAt: deck.updatedAt || deck.createdAt,
    });
  }

  return sources;
}

export function buildRepurposeVoiceAndStyleBlock(params: {
  activeBrand: BrandProfile;
  applyVoiceDna: boolean;
  styleProfile?: StyleDNA | null;
  referenceBlueprint?: ScriptBlueprint | null;
  contentOutputLanguage?: string;
  tabooWords?: string[];
  hashtagStrategy?: HashtagStrategy;
  defaultCta?: string;
}): string {
  const sections: string[] = [];

  if (params.applyVoiceDna) {
    const b = params.activeBrand;
    const tabooMerged = Array.from(
      new Set([
        ...(b.avoidRules || []),
        ...(Array.isArray(params.tabooWords) ? params.tabooWords : []),
      ])
    ).filter(Boolean);
    const hashtagRule =
      params.hashtagStrategy === 'none'
        ? '- Hashtags: 0 hashtags (return empty array).'
        : params.hashtagStrategy === 'full'
          ? '- Hashtags: 8 to 12 niche & reach hashtags.'
          : params.hashtagStrategy === 'niche_3_5'
            ? '- Hashtags: 3 to 5 tight niche hashtags.'
            : '';

    sections.push(
      [
        `CREATOR VOICE DNA (${b.name}${b.handle ? ` ${b.handle}` : ''}):`,
        b.niche ? `- Niche: ${b.niche}` : '',
        b.voiceSummary ? `- Voice Summary: ${b.voiceSummary}` : '',
        b.speakingStyle ? `- Speaking Style: ${b.speakingStyle}` : '',
        b.toneAttributes?.length ? `- Tone: ${b.toneAttributes.join(', ')}` : '',
        b.topPhrases?.length ? `- Signature Phrases: ${b.topPhrases.slice(0, 6).join(' | ')}` : '',
        b.targetAudience ? `- Target Audience: ${b.targetAudience}` : '',
        b.coreOffer ? `- Core Offer / Angle: ${b.coreOffer}` : '',
        params.contentOutputLanguage
          ? `- Output Language: Write all generated hooks, scripts, captions, and copy strictly in ${params.contentOutputLanguage}.`
          : '',
        tabooMerged.length ? `- Never Do / Taboo Words: ${tabooMerged.slice(0, 12).join('; ')}` : '',
        params.defaultCta ? `- Preferred Default CTA: ${params.defaultCta}` : '',
        hashtagRule,
      ]
        .filter(Boolean)
        .join('\n')
    );
  } else {
    sections.push(
      'VOICE MODE: Neutral, clear, high-retention creator copy. Do not inject specific personal brand catchphrases.'
    );
  }

  if (params.styleProfile) {
    const s = params.styleProfile;
    sections.push(
      [
        `SCRIPT STYLE BLUEPRINT (${s.name}):`,
        s.voiceTone ? `- Delivery Tone: ${s.voiceTone}` : '',
        s.hookPattern ? `- Hook Pattern: ${s.hookPattern}` : '',
        s.pacingFormula ? `- Pacing Formula: ${s.pacingFormula}` : '',
        s.visualSignature ? `- Visual Signature: ${s.visualSignature}` : '',
        s.captionFormula ? `- Caption Formula: ${s.captionFormula}` : '',
        s.signaturePhrases?.length ? `- Structural Cues: ${s.signaturePhrases.slice(0, 4).join(' | ')}` : '',
      ]
        .filter(Boolean)
        .join('\n')
    );
  }

  if (params.referenceBlueprint) {
    const ref = params.referenceBlueprint;
    const refHook = ref.textHooks?.[0]?.text || ref.timeline?.[0]?.spokenScript || ref.subtitle;
    sections.push(
      [
        `REFERENCE BLUEPRINT INSPIRATION (${ref.title}):`,
        refHook ? `- Reference Hook Structure: ${refHook}` : '',
        ref.category ? `- Format / Category: ${ref.category}` : '',
        ref.caption ? `- Caption Cadence Sample: ${ref.caption.slice(0, 320)}` : '',
      ]
        .filter(Boolean)
        .join('\n')
    );
  }

  return sections.join('\n\n').trim();
}

export function formatInstagramLineBreaks(text: string): string {
  const normalized = text.replace(/\r\n/g, '\n').trim();
  if (!normalized) return '';

  // Split existing paragraphs first; if a paragraph is a dense multi-sentence wall, split into crisp 1-2 sentence beats.
  const rawBlocks = normalized
    .split(/\n+/)
    .map((line) => line.trim())
    .filter(Boolean);

  const outputBeats: string[] = [];
  for (const block of rawBlocks) {
    if (block.length <= 135 || /^[-•*\d]+[.)]\s/.test(block) || block.startsWith('#')) {
      outputBeats.push(block);
      continue;
    }
    const sentences = block
      .split(/(?<=[.!?])\s+/)
      .map((s) => s.trim())
      .filter(Boolean);
    if (sentences.length <= 1) {
      outputBeats.push(block);
      continue;
    }
    let chunk = '';
    for (const sentence of sentences) {
      if (!chunk) {
        chunk = sentence;
      } else if (chunk.length + sentence.length + 1 <= 135) {
        chunk = `${chunk} ${sentence}`;
      } else {
        outputBeats.push(chunk);
        chunk = sentence;
      }
    }
    if (chunk) outputBeats.push(chunk);
  }

  return outputBeats.join('\n\n');
}

const WEAK_HOOK_PREFIXES = [
  /^(?:hey\s+(?:guys|everyone|friends|y'all)[,!.\s-]*)+/i,
  /^(?:so\s+today\s+i\s+(?:want(?:ed)?\s+to|am\s+going\s+to|gonna)\s+(?:talk\s+about|share|show\s+you)\s+)/i,
  /^(?:in\s+this\s+(?:video|reel|post|short)[,:\s-]*)+/i,
  /^(?:i\s+just\s+wanted\s+to\s+(?:quickly\s+)?(?:share|talk\s+about|say)\s+)/i,
  /^(?:let['’]?s\s+talk\s+about\s+)/i,
];

export function tightenHookLine(input: string, maxChars = 90): string {
  let clean = input.replace(/\s+/g, ' ').trim();
  if (!clean) return '';

  for (const pattern of WEAK_HOOK_PREFIXES) {
    clean = clean.replace(pattern, '').trim();
  }

  if (clean.length > 0) {
    clean = clean.charAt(0).toUpperCase() + clean.slice(1);
  }

  if (clean.length <= maxChars) return clean;

  const sliced = clean.slice(0, Math.max(12, maxChars - 1)).trim();
  const lastSpace = sliced.lastIndexOf(' ');
  const base = lastSpace > maxChars * 0.6 ? sliced.slice(0, lastSpace) : sliced;
  return `${base.replace(/[,;:\-–—]+$/, '')}…`;
}

export function parseHashtagsInput(raw: string): string[] {
  if (!raw || !raw.trim()) return [];
  const tokens = raw
    .split(/[\s,]+/)
    .map((t) => t.trim().replace(/^#+/, '').replace(/[^a-zA-Z0-9_]/g, ''))
    .filter((t) => t.length >= 2);
  const seen = new Set<string>();
  const unique: string[] = [];
  for (const token of tokens) {
    const key = token.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    unique.push(`#${token}`);
  }
  return unique.slice(0, 15);
}

export function formatHashtagsLine(tags: string[] | string | undefined): string {
  if (!tags) return '';
  if (typeof tags === 'string') return parseHashtagsInput(tags).join(' ');
  return parseHashtagsInput(tags.join(' ')).join(' ');
}

export function formatCopyablePlatformPack(
  platformId: PackagingPlatformId,
  fields: PlatformPackFields
): string {
  const meta = PACKAGING_PLATFORM_MAP[platformId];
  const parts: string[] = [];
  const cover = fields.coverTitle.trim();
  const caption = fields.caption.trim();
  const tags = formatHashtagsLine(fields.hashtags);
  const pinned = fields.pinnedComment.trim();

  if (cover) {
    parts.push(`${meta.coverTitleLabel.toUpperCase()}: ${cover}`);
  }
  if (caption) {
    parts.push(caption);
  }
  if (tags) {
    parts.push(tags);
  }
  if (pinned) {
    parts.push(`---\nPinned Comment / CTA:\n${pinned}`);
  }

  return parts.join('\n\n').trim();
}

export function buildPackagingFieldsFromPost(post: StudioPostProject): {
  primaryPlatform: PackagingPlatformId;
  platformPacks: Record<PackagingPlatformId, PlatformPackFields>;
} {
  const primaryPlatform = resolvePrimaryPlatform(post.targetChannels, post.primaryPlatform);
  const packs = createEmptyPlatformPacksMap();

  if (post.platformPacks) {
    for (const key of Object.keys(packs) as PackagingPlatformId[]) {
      const saved = post.platformPacks[key];
      if (saved) {
        packs[key] = {
          coverTitle: saved.coverTitle || '',
          caption: saved.caption || '',
          pinnedComment: saved.pinnedComment || '',
          hashtags: saved.hashtags || '',
        };
      }
    }
  }

  // Ensure primary platform always hydrates cleanly from legacy top-level fields if its slot is empty
  const primarySlot = packs[primaryPlatform];
  if (!primarySlot.coverTitle && !primarySlot.caption) {
    packs[primaryPlatform] = {
      coverTitle: post.coverTitle || post.title || '',
      caption: post.postText || '',
      pinnedComment: post.pinnedComment || '',
      hashtags: formatHashtagsLine(post.hashtags),
    };
  }

  return { primaryPlatform, platformPacks: packs };
}

export function buildStudioPostFromDesk(params: {
  existingPostId?: string | null;
  existingCreatedAt?: string;
  brandId: string;
  boardId?: string;
  activePlatform: PackagingPlatformId;
  platformPacks: Record<PackagingPlatformId, PlatformPackFields>;
  status: StudioPostProject['status'];
  scheduledDateKey?: string;
  scheduledTime?: string;
  sourceLabel?: string;
}): StudioPostProject {
  const nowIso = new Date().toISOString();
  const activeFields = params.platformPacks[params.activePlatform];

  // Collect every platform that has meaningful content, always including activePlatform
  const populatedPlatforms = (Object.keys(params.platformPacks) as PackagingPlatformId[]).filter(
    (p) => {
      if (p === params.activePlatform) return true;
      const slot = params.platformPacks[p];
      return Boolean(slot.coverTitle.trim() || slot.caption.trim() || slot.pinnedComment.trim());
    }
  );

  const normalizedHashtags = parseHashtagsInput(activeFields.hashtags);
  const titleCandidate =
    activeFields.coverTitle.trim() ||
    activeFields.caption.trim().split('\n')[0]?.slice(0, 72) ||
    `${PACKAGING_PLATFORM_MAP[params.activePlatform].label} Pack`;

  return {
    id: params.existingPostId || `post-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
    brandId: params.brandId,
    boardId: params.boardId,
    title: titleCandidate.slice(0, 140),
    postText: activeFields.caption.trim(),
    coverTitle: activeFields.coverTitle.trim(),
    pinnedComment: activeFields.pinnedComment.trim(),
    hashtags: normalizedHashtags,
    primaryPlatform: params.activePlatform,
    platformPacks: params.platformPacks,
    sourceLabel: params.sourceLabel,
    status: params.status,
    targetChannels: populatedPlatforms,
    scheduledDateKey: params.status === 'scheduled' ? params.scheduledDateKey : undefined,
    scheduledTime: params.status === 'scheduled' ? params.scheduledTime : undefined,
    createdAt: params.existingCreatedAt || nowIso,
    updatedAt: nowIso,
  };
}

export function buildStudioPostFromRepurposePack(params: {
  pack: RepurposePack;
  brandId: string;
  boardId?: string;
  selectedTargets: RepurposeOutputTargetId[];
}): StudioPostProject {
  const nowIso = new Date().toISOString();
  const packs = createEmptyPlatformPacksMap();
  const firstReel = params.pack.reelsScripts[0];
  const newsletter = params.pack.newsletterEmail;
  const hooks = params.pack.hookVariations || [];

  if (firstReel) {
    packs.instagram = {
      coverTitle: firstReel.hook || firstReel.title,
      caption: formatInstagramLineBreaks(`${firstReel.hook}\n\n${firstReel.body}\n\n${firstReel.cta}`),
      pinnedComment: firstReel.cta || 'Save this post to revisit later.',
      hashtags: '#reels #tips #howto',
    };
    packs.tiktok = {
      coverTitle: tightenHookLine(firstReel.hook || firstReel.title, 80),
      caption: `${firstReel.hook}\n\n${firstReel.body}`.slice(0, 2000),
      pinnedComment: firstReel.cta || 'Want part 2?',
      hashtags: '#tiktoktips #contentcreator',
    };
    packs.youtube = {
      coverTitle: tightenHookLine(firstReel.title || firstReel.hook, 95),
      caption: `${firstReel.hook}\n\n${firstReel.body}\n\n${firstReel.cta}`,
      pinnedComment: firstReel.cta || 'Subscribe for more breakdowns.',
      hashtags: '#shorts #youtubeshorts',
    };
  }

  if (newsletter?.body) {
    packs.linkedin = {
      coverTitle: newsletter.subject || params.pack.sourceTitle,
      caption: formatInstagramLineBreaks(newsletter.body),
      pinnedComment: 'Which part resonated most? Drop it below.',
      hashtags: '#ContentStrategy #CreatorEconomy',
    };
    packs.x = {
      coverTitle: tightenHookLine(hooks[0] || newsletter.subject || params.pack.sourceTitle, 95),
      caption: tightenHookLine(hooks[0] || newsletter.previewText || newsletter.subject || '', 260),
      pinnedComment: 'Bookmark this so you can reuse the framework.',
      hashtags: '',
    };
  }

  const summarySections: string[] = [];
  if (params.selectedTargets.includes('reels') && params.pack.reelsScripts.length > 0) {
    summarySections.push(
      params.pack.reelsScripts
        .map((r, i) => `REEL ${i + 1}: ${r.title}\nHook: ${r.hook}\n${r.body}\nCTA: ${r.cta}`)
        .join('\n\n')
    );
  }
  if (params.selectedTargets.includes('carousel') && params.pack.carouselOutline?.slides?.length) {
    summarySections.push(
      `CAROUSEL: ${params.pack.carouselOutline.title}\n` +
        params.pack.carouselOutline.slides
          .map((s) => `Slide ${s.slideNumber}: ${s.headline} — ${s.body}`)
          .join('\n')
    );
  }
  if (params.selectedTargets.includes('hooks') && hooks.length > 0) {
    summarySections.push(`HOOKS (${hooks.length}):\n` + hooks.map((h, i) => `${i + 1}. ${h}`).join('\n'));
  }
  if (params.selectedTargets.includes('newsletter') && newsletter?.body) {
    summarySections.push(`NEWSLETTER / THREAD: ${newsletter.subject}\n\n${newsletter.body}`);
  }

  const primaryPlatform: PackagingPlatformId = firstReel ? 'instagram' : 'linkedin';
  const primarySlot = packs[primaryPlatform];

  return {
    id: `post-pack-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
    brandId: params.brandId,
    boardId: params.boardId,
    title: params.pack.sourceTitle || 'Repurpose Pack',
    coverTitle: primarySlot.coverTitle || params.pack.sourceTitle,
    postText: primarySlot.caption || summarySections.join('\n\n---\n\n'),
    pinnedComment: primarySlot.pinnedComment,
    hashtags: parseHashtagsInput(primarySlot.hashtags),
    primaryPlatform,
    platformPacks: packs,
    sourceLabel: 'Repurpose Engine Pack',
    status: 'ready',
    targetChannels: ['instagram', 'tiktok', 'youtube', 'linkedin', 'x'],
    createdAt: nowIso,
    updatedAt: nowIso,
  };
}

export type MyContentStatusFilter = 'all' | 'draft' | 'ready' | 'scheduled';
export type MyContentPlatformFilter = 'all' | PackagingPlatformId;

export function filterStudioPosts(
  posts: StudioPostProject[],
  params: {
    statusFilter: MyContentStatusFilter;
    platformFilter: MyContentPlatformFilter;
    searchQuery: string;
  }
): StudioPostProject[] {
  const q = params.searchQuery.trim().toLowerCase();
  return posts.filter((post) => {
    if (post.status === 'archived') return false;

    if (params.statusFilter !== 'all') {
      if (params.statusFilter === 'scheduled') {
        if (post.status !== 'scheduled' && !post.scheduledDateKey) return false;
      } else if (post.status !== params.statusFilter) {
        return false;
      }
    }

    if (params.platformFilter !== 'all') {
      const channels = Array.isArray(post.targetChannels) ? post.targetChannels : [];
      const matchesChannel =
        channels.includes(params.platformFilter) || post.primaryPlatform === params.platformFilter;
      if (!matchesChannel) return false;
    }

    if (q) {
      const haystack = [
        post.title,
        post.coverTitle,
        post.postText,
        post.pinnedComment,
        ...(post.hashtags || []),
        post.sourceLabel,
      ]
        .filter(Boolean)
        .join(' ')
        .toLowerCase();
      if (!haystack.includes(q)) return false;
    }

    return true;
  });
}

const SHORT_MONTHS = [
  'Jan',
  'Feb',
  'Mar',
  'Apr',
  'May',
  'Jun',
  'Jul',
  'Aug',
  'Sep',
  'Oct',
  'Nov',
  'Dec',
];

/** Formats local YYYY-MM-DD cleanly without UTC Date timezone drift */
export function formatScheduledChipDate(dateKey?: string): string {
  if (!dateKey) return '';
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(dateKey.trim());
  if (!match) return dateKey;
  const monthIdx = Number(match[2]) - 1;
  const day = Number(match[3]);
  const monthLabel = SHORT_MONTHS[monthIdx];
  if (!monthLabel || !Number.isFinite(day)) return dateKey;
  return `${monthLabel} ${day}`;
}

export function parseStructuredPlatformPackResponse(
  payload: unknown,
  fallbackTitle = ''
): PlatformPackFields {
  if (payload && typeof payload === 'object') {
    const obj = payload as Record<string, unknown>;
    const coverTitle = typeof obj.coverTitle === 'string' ? obj.coverTitle.trim() : '';
    const caption =
      typeof obj.caption === 'string'
        ? obj.caption.trim()
        : typeof obj.postText === 'string'
          ? obj.postText.trim()
          : '';
    const pinnedComment = typeof obj.pinnedComment === 'string' ? obj.pinnedComment.trim() : '';
    const rawTags = Array.isArray(obj.hashtags)
      ? obj.hashtags.filter((t): t is string => typeof t === 'string').join(' ')
      : typeof obj.hashtags === 'string'
        ? obj.hashtags
        : '';

    if (coverTitle || caption || pinnedComment || rawTags) {
      return {
        coverTitle: coverTitle || fallbackTitle,
        caption,
        pinnedComment,
        hashtags: formatHashtagsLine(rawTags),
      };
    }
  }

  return {
    coverTitle: fallbackTitle,
    caption: typeof payload === 'string' ? payload.trim() : '',
    pinnedComment: '',
    hashtags: '',
  };
}
