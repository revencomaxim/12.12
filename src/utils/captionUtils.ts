import type { ScriptBlueprint } from '../types/script';
import type { CarouselDeck } from './carouselUtils';

export type CaptionListStyle = 'cinematic' | 'numbered' | 'minimal';

export interface CaptionEmojiItem {
  emoji: string;
  label: string;
}

export const CAPTION_QUICK_EMOJIS: readonly CaptionEmojiItem[] = [
  { emoji: '🎬', label: 'Clapperboard' },
  { emoji: '🎥', label: 'Cinema camera' },
  { emoji: '🔥', label: 'Fire hook' },
  { emoji: '⚡', label: 'Fast tip' },
  { emoji: '💡', label: 'Insight' },
  { emoji: '🎯', label: 'Key target' },
  { emoji: '👇', label: 'Point down' },
  { emoji: '📌', label: 'Save pin' },
  { emoji: '✂️', label: 'Editing cut' },
  { emoji: '🎨', label: 'Color grade' },
  { emoji: '🎧', label: 'Sound design' },
  { emoji: '💬', label: 'Comment CTA' },
  { emoji: '🚀', label: 'Growth' },
  { emoji: '✅', label: 'Checklist' },
];

const NUMBERED_EMOJIS = ['1️⃣', '2️⃣', '3️⃣', '4️⃣', '5️⃣', '6️⃣', '7️⃣', '8️⃣', '9️⃣', '🔟'];
const FALLBACK_NEUTRAL_EMOJIS = ['💡', '✅', '⚡', '🎯', '📌', '🔥', '💬', '✨'];
const FILMMAKING_CONTEXT_RE =
  /\b(film|filmmaking|cinema|cinematography|camera|lens|shutter|fps|24fps|60fps|davinci|resolve|lut|s-log|apple log|footage|color grade|tripod|gimbal|b-roll|shoot)\b/i;

const LEADING_BULLET_RE =
  /^(?:[-*•▸▹►→➤✓✔]\s+|\d+[.)]\s+|(?:[1-9]\uFE0F?\u20E3|🔟)\s+|[\p{Extended_Pictographic}\u2600-\u27BF][\uFE0F\u200D\p{Extended_Pictographic}]*\s+)/u;

const HAS_LEADING_EMOJI_RE = /^[\p{Extended_Pictographic}\u2600-\u27BF]/u;

export function stripLeadingBulletOrEmoji(line: string): string {
  return line.trim().replace(LEADING_BULLET_RE, '').trim();
}

export function pickContextualPointEmoji(text: string, index: number): string {
  const lower = text.toLowerCase();
  if (/\b(sound|audio|sfx|music|mic|lav|riser|whoosh|beat)\b/.test(lower)) return '🎧';
  if (/\b(light|shadow|window|kelvin|exposure|lamp|darkroom|contrast)\b/.test(lower)) return '💡';
  if (/\b(color|grade|lut|davinci|resolve|log|s-log|apple log|skin)\b/.test(lower)) return '🎨';
  if (/\b(camera|lens|shutter|fps|24fps|60fps|tripod|sony|cinema|footage|framing|camera angle)\b/.test(lower)) return '🎥';
  if (/\b(cut|edit|pace|pacing|transition|timeline|speed ramp|match cut)\b/.test(lower)) return '✂️';
  if (/\b(hook|scroll|viral|retention|swipe|stop|attention|first 3)\b/.test(lower)) return '🔥';
  if (/\b(save|bookmark|comment|drop|dm|follow|share|part 2)\b/.test(lower)) return '📌';
  if (/\b(mistake|avoid|wrong|stop|never|ruin|flat|amateur)\b/.test(lower)) return '⚠️';
  if (/\b(step|rule|secret|trick|fix|result|win|pro)\b/.test(lower)) return '🎯';
  return FALLBACK_NEUTRAL_EMOJIS[index % FALLBACK_NEUTRAL_EMOJIS.length];
}

function isHashtagLine(line: string): boolean {
  const trimmed = line.trim();
  if (!trimmed) return false;
  const tokens = trimmed.split(/\s+/);
  const hashCount = tokens.filter((t) => /^#[\p{L}\p{N}_]+$/u.test(t)).length;
  return hashCount >= 1 && hashCount / tokens.length >= 0.6;
}

function isLeadInLine(line: string): boolean {
  const clean = stripLeadingBulletOrEmoji(line).toLowerCase();
  return (
    line.includes('👇') ||
    /^(here'?s|the breakdown|what actually|how to|save these|3 things|read this|the exact|quick breakdown)/i.test(
      clean
    )
  );
}

function isCtaLine(line: string): boolean {
  const clean = stripLeadingBulletOrEmoji(line).toLowerCase();
  return /\b(save this|bookmark|drop a comment|comment\b|dm me|follow\b|share this|which one|let me know|tomorrow|day \d+)\b/i.test(
    clean
  );
}

export interface FormatInstagramCaptionOptions {
  style?: CaptionListStyle;
  flipOrder?: boolean;
  leadInText?: string;
  fallbackTitle?: string;
  fallbackPoints?: string[];
  fallbackCta?: string;
}

/**
 * Formats any raw caption into a paste-ready Instagram caption:
 * - Punchy emoji opener at top (above the "...more" fold)
 * - Clean downward lead-in ("Here's the breakdown 👇")
 * - Vertical top-to-bottom emoji-pointed list (or flipped order when requested)
 * - Separated Save/Comment CTA
 * - Clean hashtags block at the very bottom
 */
export function formatCaptionForInstagram(
  rawCaption: string,
  options: FormatInstagramCaptionOptions = {}
): string {
  const style: CaptionListStyle = options.style ?? 'cinematic';
  const flipOrder = Boolean(options.flipOrder);
  const defaultLeadIn = options.leadInText?.trim() || "Here's the breakdown 👇";
  const defaultCta =
    options.fallbackCta?.trim() ||
    'Save this to revisit later & drop a comment with your biggest takeaway.';

  const normalized = (rawCaption || '').replace(/\r\n/g, '\n').trim();

  // Extract inline trailing hashtags even if pasted on one paragraph
  const rawLines = normalized
    .split('\n')
    .map((l) => l.trim())
    .filter(Boolean);

  const hashtagTokens: string[] = [];
  const contentLines: string[] = [];

  for (const line of rawLines) {
    if (isHashtagLine(line)) {
      const tags = line.match(/#[\p{L}\p{N}_]+/gu) || [];
      hashtagTokens.push(...tags);
    } else {
      // Strip trailing inline hashtag clusters at the very end of a paragraph
      const trailingMatch = line.match(/((?:\s+#[\p{L}\p{N}_]+){2,})\s*$/u);
      if (trailingMatch) {
        const tags = trailingMatch[1].match(/#[\p{L}\p{N}_]+/gu) || [];
        hashtagTokens.push(...tags);
        const withoutTags = line.slice(0, line.length - trailingMatch[0].length).trim();
        if (withoutTags) contentLines.push(withoutTags);
      } else {
        contentLines.push(line);
      }
    }
  }

  // If the user pasted a single dense paragraph, split sentences cleanly into Hook + Points
  let workingLines: string[] = contentLines;
  if (workingLines.length === 1 && workingLines[0].length > 90) {
    const sentences = workingLines[0]
      .split(/(?<=[.!?])\s+(?=[A-Z0-9"“])/)
      .map((s) => s.trim())
      .filter(Boolean);
    if (sentences.length >= 2) {
      workingLines = sentences;
    }
  }

  // If completely empty, bootstrap from fallbackTitle & fallbackPoints
  if (workingLines.length === 0) {
    const title = options.fallbackTitle?.trim();
    const pts = (options.fallbackPoints || []).map((p) => p.trim()).filter(Boolean);
    if (!title && pts.length === 0) return '';
    if (title) workingLines.push(title);
    workingLines.push(...pts);
  }

  let hookLine = workingLines[0] || '';
  const restLines = workingLines.slice(1);

  let leadInLine = '';
  let ctaLine = '';
  const points: string[] = [];

  for (let i = 0; i < restLines.length; i++) {
    const line = restLines[i];
    const isLast = i === restLines.length - 1;
    if (i === 0 && isLeadInLine(line) && restLines.length >= 2) {
      leadInLine = line.includes('👇') ? line : `${stripLeadingBulletOrEmoji(line)} 👇`;
      continue;
    }
    if (isLast && isCtaLine(line) && (points.length >= 1 || (options.fallbackPoints?.length ?? 0) > 0)) {
      ctaLine = stripLeadingBulletOrEmoji(line);
      continue;
    }
    const cleanPoint = stripLeadingBulletOrEmoji(line);
    if (cleanPoint) {
      points.push(cleanPoint);
    }
  }

  // If we only had a hook + no points yet, enrich with fallbackPoints when available
  if (points.length === 0 && options.fallbackPoints && options.fallbackPoints.length > 0) {
    for (const fp of options.fallbackPoints) {
      const cleaned = stripLeadingBulletOrEmoji(fp);
      if (cleaned && cleaned.toLowerCase() !== stripLeadingBulletOrEmoji(hookLine).toLowerCase()) {
        points.push(cleaned);
      }
    }
  }

  // Format Hook line cleanly with a single lead emoji (only use film clapperboard for filmmaking context)
  const cleanHookBody = stripLeadingBulletOrEmoji(hookLine);
  const fullContextForEmoji = `${hookLine} ${points.join(' ')} ${hashtagTokens.join(' ')}`;
  const defaultHookEmoji = FILMMAKING_CONTEXT_RE.test(fullContextForEmoji) ? '🎬' : '✨';
  const formattedHook = HAS_LEADING_EMOJI_RE.test(hookLine)
    ? hookLine
    : `${defaultHookEmoji} ${cleanHookBody || hookLine}`;

  // Optional flip order for the middle list points
  const orderedPoints = flipOrder ? [...points].reverse() : points;

  const formattedPoints = orderedPoints.map((pt, idx) => {
    if (style === 'numbered') {
      const numEmoji = NUMBERED_EMOJIS[idx] || `${idx + 1}.`;
      return `${numEmoji} ${pt}`;
    }
    if (style === 'minimal') {
      return `▸ ${pt}`;
    }
    const emoji = pickContextualPointEmoji(pt, idx);
    return `${emoji} ${pt}`;
  });

  const blocks: string[] = [formattedHook];

  if (formattedPoints.length > 0) {
    blocks.push(leadInLine || defaultLeadIn);
    blocks.push(formattedPoints.join('\n'));
  }

  const finalCta = ctaLine || (formattedPoints.length > 0 ? defaultCta : '');
  if (finalCta) {
    const ctaEmoji = /\bcomment|drop|tell me|which\b/i.test(finalCta) ? '💬' : '📌';
    blocks.push(`${ctaEmoji} ${finalCta}`);
  }

  const uniqueHashtags = Array.from(new Set(hashtagTokens)).slice(0, 8);
  if (uniqueHashtags.length > 0) {
    blocks.push(uniqueHashtags.join(' '));
  }

  return blocks.join('\n\n').trim();
}

/**
 * Reverses just the pointed bullet list items in an already-formatted Instagram caption
 * while preserving the top hook, lead-in, CTA, and bottom hashtags.
 */
export function flipCaptionListOrder(caption: string, style: CaptionListStyle = 'cinematic'): string {
  return formatCaptionForInstagram(caption, { style, flipOrder: true });
}

/**
 * Builds crisp vertical takeaway points directly from a ScriptBlueprint's beats (0 tokens).
 */
export function extractPointsFromScript(script: ScriptBlueprint): string[] {
  const points: string[] = [];
  const timeline = script.timeline || [];

  for (const beat of timeline.slice(1, 5)) {
    const onScreen = (beat.onScreenText || '').trim();
    const spoken = (beat.spokenScript || '').trim();
    const firstSentence = spoken.split(/(?<=[.!?])\s+/)[0]?.trim() || spoken;
    if (onScreen && firstSentence && firstSentence.length <= 130) {
      points.push(`${onScreen} — ${firstSentence}`);
    } else if (firstSentence) {
      points.push(firstSentence.slice(0, 140));
    } else if (onScreen) {
      points.push(onScreen);
    }
  }

  if (points.length === 0 && script.goal?.trim()) {
    points.push(script.goal.trim());
  }

  return points.slice(0, 5);
}

/**
 * Builds crisp vertical takeaway points directly from a CarouselDeck's slides (0 tokens).
 */
export function extractPointsFromCarousel(deck: CarouselDeck): string[] {
  const slides = deck.slides || [];
  if (slides.length <= 1) return [];
  return slides
    .slice(1, Math.max(2, slides.length - 1))
    .map((s) => {
      const head = (s.headline || '').trim();
      const body = (s.bodyCopy || '').trim().split(/(?<=[.!?])\s+/)[0] || '';
      if (head && body && body.length <= 110) return `${head} — ${body}`;
      return head || body;
    })
    .filter(Boolean)
    .slice(0, 6);
}

export function insertEmojiAtCursor(
  text: string,
  emoji: string,
  selectionStart: number,
  selectionEnd: number
): { nextText: string; nextCursor: number } {
  const safeStart = Math.max(0, Math.min(text.length, selectionStart));
  const safeEnd = Math.max(safeStart, Math.min(text.length, selectionEnd));
  const before = text.slice(0, safeStart);
  const after = text.slice(safeEnd);
  const needsTrailingSpace = after.length > 0 && !/^\s/.test(after);
  const insertion = `${emoji}${needsTrailingSpace ? ' ' : ''}`;
  return {
    nextText: `${before}${insertion}${after}`,
    nextCursor: safeStart + insertion.length,
  };
}

/**
 * Resolves the active creator's display `@handle` for Instagram caption & carousel previews:
 * 1. Explicit `watermarkHandle` from active Creator DNA Visual Kit
 * 2. Profile `instagramHandle` or `aiContext.creatorHandle`
 * 3. Slugified `brandName` fallback
 * 4. `@yourhandle` only when all sources are empty
 */
export function resolveCreatorHandleForPreview(params: {
  watermarkHandle?: string | null;
  instagramHandle?: string | null;
  brandName?: string | null;
  fallback?: string;
}): string {
  const normalize = (raw: string | null | undefined): string => {
    if (typeof raw !== 'string') return '';
    const cleaned = raw
      .trim()
      .replace(/^https?:\/\/(?:www\.)?instagram\.com\//i, '')
      .replace(/[/?#].*$/, '')
      .replace(/^@+/, '')
      .replace(/\s+/g, '')
      .trim();
    if (!cleaned || cleaned.toLowerCase() === 'yourhandle' || cleaned.toLowerCase() === 'creator') {
      return '';
    }
    return `@${cleaned}`;
  };

  const fromWatermark = normalize(params.watermarkHandle);
  if (fromWatermark) return fromWatermark;

  const fromIg = normalize(params.instagramHandle);
  if (fromIg) return fromIg;

  if (typeof params.brandName === 'string' && params.brandName.trim()) {
    const slug = params.brandName
      .trim()
      .toLowerCase()
      .replace(/[^a-z0-9._]+/g, '')
      .slice(0, 30);
    if (slug && slug !== 'creatorstudio') {
      return `@${slug}`;
    }
  }

  return params.fallback ?? '@yourhandle';
}

