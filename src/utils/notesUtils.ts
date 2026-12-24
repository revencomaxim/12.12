import type {
  IdeaNote,
  IdeaNoteCategory,
  IdeaNoteImageAttachment,
  IdeaNotePriority,
  ReminderPreset,
} from '../types/script';
import type { UiLanguage } from '../i18n/supportedLanguages.ts';
import { getIntlLocale } from '../i18n/formatters.ts';

export const IDEA_NOTE_CATEGORY_LABELS: Record<IdeaNoteCategory, string> = {
  'film-idea': 'Film Idea',
  hook: 'Hook',
  'b-roll': 'B-Roll',
  'gear-edit': 'Gear & Edit',
  spark: 'Random Spark',
};

export const IDEA_NOTE_PRIORITY_LABELS: Record<IdeaNotePriority, string> = {
  important: 'Important',
  normal: 'Normal',
  low: 'Less Important',
};

export const MAX_NOTE_IMAGES = 10;

export function normalizeNotePriority(val: unknown): IdeaNotePriority {
  if (val === 'important' || val === 'normal' || val === 'low') {
    return val;
  }
  return 'normal';
}

export function getNotePriority(note: Pick<IdeaNote, 'priority'>): IdeaNotePriority {
  return normalizeNotePriority(note.priority);
}

const NOTE_PRIORITY_RANK: Record<IdeaNotePriority, number> = {
  important: 0,
  normal: 1,
  low: 2,
};

const SHORT_MONTH_NAMES = [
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
] as const;

/**
 * Validates that a Quick Note image URL is a lightweight remote/API URL
 * and NEVER a raw base64 `data:` URI or ephemeral `blob:` URL.
 */
export function sanitizeNoteImageUrl(raw: unknown): string | undefined {
  if (typeof raw !== 'string') return undefined;
  const trimmed = raw.trim();
  if (!trimmed || trimmed.length > 1000) return undefined;
  const lower = trimmed.toLowerCase();
  if (
    lower.startsWith('data:') ||
    lower.startsWith('blob:') ||
    lower.startsWith('javascript:')
  ) {
    return undefined;
  }
  if (lower.startsWith('https://') || lower.startsWith('http://') || trimmed.startsWith('/api/')) {
    return trimmed;
  }
  return undefined;
}

/**
 * Sanitizes Quick Note image attachments for localStorage and Cloud Sync,
 * strictly stripping any accidental `data:image/` strings while preserving
 * R2 URLs and compact metadata.
 */
export function sanitizeNoteImages(
  rawImages: unknown,
  legacyImageUrl?: unknown
): { imageUrl?: string; images?: IdeaNoteImageAttachment[] } {
  const seen = new Set<string>();
  const cleanList: IdeaNoteImageAttachment[] = [];

  const pushAttachment = (entry: unknown) => {
    if (cleanList.length >= MAX_NOTE_IMAGES) return;
    if (typeof entry === 'string') {
      const safeUrl = sanitizeNoteImageUrl(entry);
      if (!safeUrl || seen.has(safeUrl)) return;
      seen.add(safeUrl);
      cleanList.push({ url: safeUrl });
      return;
    }
    if (!entry || typeof entry !== 'object') return;
    const obj = entry as Record<string, unknown>;
    const safeUrl = sanitizeNoteImageUrl(obj.url);
    if (!safeUrl || seen.has(safeUrl)) return;
    seen.add(safeUrl);
    const width =
      typeof obj.width === 'number' && Number.isFinite(obj.width) && obj.width > 0
        ? Math.min(12000, Math.round(obj.width))
        : undefined;
    const height =
      typeof obj.height === 'number' && Number.isFinite(obj.height) && obj.height > 0
        ? Math.min(12000, Math.round(obj.height))
        : undefined;
    const mimeType =
      typeof obj.mimeType === 'string' && /^image\/[a-z0-9.+-]{1,32}$/i.test(obj.mimeType.trim())
        ? obj.mimeType.trim().toLowerCase()
        : undefined;
    const createdAt =
      typeof obj.createdAt === 'string' && obj.createdAt.trim()
        ? obj.createdAt.trim().slice(0, 60)
        : undefined;

    cleanList.push({
      url: safeUrl,
      ...(width ? { width } : {}),
      ...(height ? { height } : {}),
      ...(mimeType ? { mimeType } : {}),
      ...(createdAt ? { createdAt } : {}),
    });
  };

  if (Array.isArray(rawImages)) {
    for (const item of rawImages) {
      pushAttachment(item);
    }
  }
  if (legacyImageUrl !== undefined) {
    pushAttachment(legacyImageUrl);
  }

  if (cleanList.length === 0) {
    return {};
  }

  return {
    imageUrl: cleanList[0].url,
    images: cleanList,
  };
}

/**
 * Returns the deduplicated, sanitized list of image attachments for a Quick Note.
 */
export function getNoteImages(
  note: Pick<IdeaNote, 'imageUrl' | 'images'>
): IdeaNoteImageAttachment[] {
  return sanitizeNoteImages(note.images, note.imageUrl).images || [];
}

export function normalizeReminderIso(raw: unknown): string | null {
  if (typeof raw !== 'string') return null;
  const trimmed = raw.trim();
  if (!trimmed) return null;
  const parsed = Date.parse(trimmed);
  if (Number.isNaN(parsed)) return null;
  return new Date(parsed).toISOString();
}

export function extractNoteReminderIso(
  noteLike: Partial<IdeaNote> & {
    reminderAt?: unknown;
    dueAt?: unknown;
    remind_at?: unknown;
    reminder_at?: unknown;
  }
): string | null {
  return (
    normalizeReminderIso(noteLike.remindAt) ??
    normalizeReminderIso(noteLike.reminderAt) ??
    normalizeReminderIso(noteLike.dueAt) ??
    normalizeReminderIso(noteLike.remind_at) ??
    normalizeReminderIso(noteLike.reminder_at) ??
    null
  );
}

export function formatIsoForDateTimeLocal(iso?: string | null): string {
  const normalized = normalizeReminderIso(iso);
  if (!normalized) return '';
  const d = new Date(normalized);
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

export type IdeaNotePatch = Partial<IdeaNote> & {
  reminderAt?: string | null;
  dueAt?: string | null;
  remind_at?: string | null;
  reminder_at?: string | null;
};

/**
 * Merges a partial update onto an existing IdeaNote while preserving `remindAt`
 * unless the caller explicitly provides a new valid ISO timestamp or clears it with `null` / `""`.
 */
export function mergeIdeaNotePatch(
  existing: IdeaNote,
  patch: IdeaNotePatch,
  nowIso: string = new Date().toISOString()
): IdeaNote {
  const hasExplicitReminderKey =
    'remindAt' in patch ||
    'reminderAt' in patch ||
    'dueAt' in patch ||
    'remind_at' in patch ||
    'reminder_at' in patch;

  const rawReminderVal =
    'remindAt' in patch
      ? patch.remindAt
      : 'reminderAt' in patch
        ? patch.reminderAt
        : 'dueAt' in patch
          ? patch.dueAt
          : 'remind_at' in patch
            ? patch.remind_at
            : 'reminder_at' in patch
              ? patch.reminder_at
              : undefined;

  let nextRemindAt: string | null = extractNoteReminderIso(existing);
  if (hasExplicitReminderKey) {
    if (rawReminderVal === null || rawReminderVal === '') {
      nextRemindAt = null;
    } else if (rawReminderVal !== undefined) {
      const normalized = normalizeReminderIso(rawReminderVal);
      if (normalized) {
        nextRemindAt = normalized;
      }
    }
  }

  const {
    reminderAt: _r1,
    dueAt: _r2,
    remind_at: _r3,
    reminder_at: _r4,
    remindAt: _r5,
    ...restPatch
  } = patch;

  return sanitizeIdeaNoteForStorage({
    ...existing,
    ...restPatch,
    id: existing.id,
    createdAt: existing.createdAt,
    remindAt: nextRemindAt,
    updatedAt: restPatch.updatedAt || nowIso,
  });
}

/**
 * Normalizes an IdeaNote for safe persistence in localStorage and Cloud Sync.
 * Guarantees no raw base64 `data:image/` strings are ever persisted and normalizes
 * reminder aliases (`remindAt`, `reminderAt`, `dueAt`, `remind_at`) into canonical `remindAt`.
 */
export function sanitizeIdeaNoteForStorage(
  note: IdeaNote & {
    reminderAt?: string | null;
    dueAt?: string | null;
    remind_at?: string | null;
    reminder_at?: string | null;
  }
): IdeaNote {
  const { imageUrl, images } = sanitizeNoteImages(note.images, note.imageUrl);
  const normalizedRemindAt = extractNoteReminderIso(note);
  const {
    imageUrl: _oldUrl,
    images: _oldImages,
    reminderAt: _r1,
    dueAt: _r2,
    remind_at: _r3,
    reminder_at: _r4,
    ...rest
  } = note;
  return {
    ...rest,
    remindAt: normalizedRemindAt,
    ...(imageUrl ? { imageUrl } : {}),
    ...(images && images.length > 0 ? { images } : {}),
  };
}

/**
 * Validation guard for Quick Note creation: allows image-only, title-only,
 * text-only, or combined notes while blocking empty drafts or in-flight uploads.
 */
export function canSaveQuickNote(params: {
  title?: string;
  content?: string;
  uploadedImageCount?: number;
  isUploading?: boolean;
}): boolean {
  if (params.isUploading) return false;
  const hasImage = (params.uploadedImageCount ?? 0) > 0;
  const hasTitle = Boolean((params.title || '').trim());
  const hasContent = Boolean((params.content || '').trim());
  return hasImage || hasTitle || hasContent;
}

/**
 * Extracts a concise single-line title from raw note text when the user captures
 * an idea quickly without filling in a separate title field.
 * For image-only captures with no text or title, generates a clean editable label
 * such as "Photo Note · Dec 12".
 */
export function deriveNoteTitle(
  content: string,
  explicitTitle?: string,
  options?: { hasImages?: boolean; now?: Date }
): string {
  const manual = (explicitTitle || '').replace(/\s+/g, ' ').trim();
  if (manual) {
    return manual.slice(0, 120);
  }
  const firstLine = (content || '')
    .split(/\r?\n/)
    .map((line) => line.trim())
    .find((line) => line.length > 0);
  if (!firstLine) {
    if (options?.hasImages) {
      const dt = options.now ?? new Date();
      const monthLabel = SHORT_MONTH_NAMES[dt.getMonth()] || 'Photo';
      const dayLabel = dt.getDate();
      return `Photo Note · ${monthLabel} ${dayLabel}`;
    }
    return 'Untitled Idea';
  }
  if (firstLine.length <= 72) return firstLine;
  const trimmed = firstLine.slice(0, 72).replace(/\s+\S*$/, '').trim();
  return `${trimmed || firstLine.slice(0, 72)}…`;
}

/**
 * Computes an ISO reminder timestamp from an ADHD-friendly 1-tap preset.
 */
export function computeReminderPreset(preset: ReminderPreset, nowMs: number = Date.now()): string | null {
  if (preset === 'none') return null;

  const base = new Date(nowMs);
  if (preset === '1h') {
    return new Date(nowMs + 60 * 60 * 1000).toISOString();
  }
  if (preset === '3h') {
    return new Date(nowMs + 3 * 60 * 60 * 1000).toISOString();
  }
  if (preset === 'auto_24h') {
    return new Date(nowMs + 24 * 60 * 60 * 1000).toISOString();
  }
  if (preset === '3d') {
    return new Date(nowMs + 3 * 24 * 60 * 60 * 1000).toISOString();
  }
  if (preset === 'tomorrow_9am') {
    const tomorrow = new Date(base.getTime());
    tomorrow.setDate(tomorrow.getDate() + 1);
    tomorrow.setHours(9, 0, 0, 0);
    return tomorrow.toISOString();
  }
  return null;
}

/**
 * Returns true if a note has an active reminder that is currently due.
 */
export function isNoteReminderDue(note: IdeaNote, nowMs: number = Date.now()): boolean {
  if (note.status === 'implemented') return false;
  if (!note.remindAt) return false;
  const parsed = Date.parse(note.remindAt);
  if (!Number.isFinite(parsed)) return false;
  return parsed <= nowMs;
}

/**
 * Returns all unimplemented notes whose scheduled reminder time has arrived,
 * sorted with the oldest overdue reminder first.
 */
export function getDueReminderNotes(notes: IdeaNote[], nowMs: number = Date.now()): IdeaNote[] {
  return notes
    .filter((note) => isNoteReminderDue(note, nowMs))
    .sort((a, b) => Date.parse(a.remindAt || '') - Date.parse(b.remindAt || ''));
}

/**
 * Picks one unimplemented note older than 48 hours with no upcoming future reminder
 * so forgotten sparks automatically resurface for review.
 */
export function getResurfacedNote(notes: IdeaNote[], nowMs: number = Date.now()): IdeaNote | null {
  const STALE_MS = 48 * 60 * 60 * 1000;
  const candidates = notes.filter((note) => {
    if (note.status === 'implemented') return false;
    if (isNoteReminderDue(note, nowMs)) return false;
    if (note.remindAt) {
      const parsedReminder = Date.parse(note.remindAt);
      if (Number.isFinite(parsedReminder) && parsedReminder > nowMs) {
        return false;
      }
    }
    const updatedMs = Date.parse(note.updatedAt || note.createdAt);
    if (!Number.isFinite(updatedMs)) return false;
    return nowMs - updatedMs >= STALE_MS;
  });

  if (candidates.length === 0) return null;
  candidates.sort((a, b) => {
    if (a.pinned !== b.pinned) return a.pinned ? -1 : 1;
    return Date.parse(a.updatedAt || a.createdAt) - Date.parse(b.updatedAt || b.createdAt);
  });
  return candidates[0];
}

/**
 * Sorts notes for display: due reminders first, then priority (Important -> Normal -> Less Important),
 * then pinned active notes, then most recently updated, with implemented notes last.
 */
export function sortNotesForDisplay(notes: IdeaNote[], nowMs: number = Date.now()): IdeaNote[] {
  return [...notes].sort((a, b) => {
    const aDone = a.status === 'implemented';
    const bDone = b.status === 'implemented';
    if (aDone !== bDone) return aDone ? 1 : -1;

    const aDue = isNoteReminderDue(a, nowMs);
    const bDue = isNoteReminderDue(b, nowMs);
    if (aDue !== bDue) return aDue ? -1 : 1;

    const aPriority = NOTE_PRIORITY_RANK[getNotePriority(a)];
    const bPriority = NOTE_PRIORITY_RANK[getNotePriority(b)];
    if (aPriority !== bPriority) return aPriority - bPriority;

    if (a.pinned !== b.pinned) return a.pinned ? -1 : 1;

    const aTime = Date.parse(a.updatedAt || a.createdAt) || 0;
    const bTime = Date.parse(b.updatedAt || b.createdAt) || 0;
    return bTime - aTime;
  });
}

export interface NotesFormatOptions {
  uiLanguage?: UiLanguage;
  t?: (key: string, params?: Record<string, string | number>) => string;
}

/**
 * Human-readable relative label for reminder timestamps and note capture age.
 */
export function formatReminderStatus(
  note: IdeaNote,
  nowMs: number = Date.now(),
  options?: NotesFormatOptions
): string {
  const tr = (key: string, fallback: string, params?: Record<string, string | number>): string => {
    if (!options?.t) return fallback;
    const resolved = options.t(key, params);
    return resolved && resolved !== key ? resolved : fallback;
  };
  const locale = getIntlLocale(options?.uiLanguage ?? 'en');

  if (note.status === 'implemented') {
    return tr('explore:notes.reminder.implemented', 'Implemented');
  }
  if (!note.remindAt) {
    return tr('explore:notes.reminder.none', 'No reminder set');
  }
  const targetMs = Date.parse(note.remindAt);
  if (!Number.isFinite(targetMs)) {
    return tr('explore:notes.reminder.none', 'No reminder set');
  }

  const diffMs = targetMs - nowMs;
  if (diffMs <= 0) {
    const overdueMins = Math.max(1, Math.floor(Math.abs(diffMs) / 60000));
    if (overdueMins < 60) {
      return tr('explore:notes.reminder.dueMins', `Reminder due (${overdueMins}m ago)`, { count: overdueMins });
    }
    const overdueHours = Math.floor(overdueMins / 60);
    if (overdueHours < 24) {
      return tr('explore:notes.reminder.dueHours', `Reminder due (${overdueHours}h ago)`, { count: overdueHours });
    }
    const overdueDays = Math.floor(overdueHours / 24);
    return tr('explore:notes.reminder.dueDays', `Reminder due (${overdueDays}d ago)`, { count: overdueDays });
  }

  const mins = Math.ceil(diffMs / 60000);
  if (mins < 60) {
    return tr('explore:notes.reminder.inMins', `Reminds in ${mins}m`, { count: mins });
  }
  const hours = Math.round(mins / 60);
  if (hours < 24) {
    return tr('explore:notes.reminder.inHours', `Reminds in ${hours}h`, { count: hours });
  }
  const d = new Date(targetMs);
  const dateStr = d.toLocaleDateString(locale, { month: 'short', day: 'numeric' });
  const timeStr = d.toLocaleTimeString(locale, { hour: 'numeric', minute: '2-digit' });
  return tr('explore:notes.reminder.atDate', `Reminds ${dateStr} at ${timeStr}`, {
    date: dateStr,
    time: timeStr,
  });
}

export function formatRelativeAge(
  isoDate: string,
  nowMs: number = Date.now(),
  options?: NotesFormatOptions
): string {
  const tr = (key: string, fallback: string, params?: Record<string, string | number>): string => {
    if (!options?.t) return fallback;
    const resolved = options.t(key, params);
    return resolved && resolved !== key ? resolved : fallback;
  };
  const uiLang = options?.uiLanguage ?? 'en';
  const locale = getIntlLocale(uiLang);

  const parsed = Date.parse(isoDate);
  if (!Number.isFinite(parsed)) return tr('explore:time.justNow', 'Just now');
  const diffSec = Math.max(0, Math.floor((nowMs - parsed) / 1000));
  if (diffSec < 60) return tr('explore:time.justNow', 'Just now');

  const mins = Math.floor(diffSec / 60);
  if (mins < 60) {
    if (options?.t) return tr('explore:time.minsAgo', `${mins}m ago`, { count: mins });
    if (uiLang !== 'en') {
      try {
        return new Intl.RelativeTimeFormat(locale, { numeric: 'auto', style: 'narrow' }).format(-mins, 'minute');
      } catch {
        // fallback below
      }
    }
    return `${mins}m ago`;
  }
  const hours = Math.floor(mins / 60);
  if (hours < 24) {
    if (options?.t) return tr('explore:time.hoursAgo', `${hours}h ago`, { count: hours });
    if (uiLang !== 'en') {
      try {
        return new Intl.RelativeTimeFormat(locale, { numeric: 'auto', style: 'narrow' }).format(-hours, 'hour');
      } catch {
        // fallback below
      }
    }
    return `${hours}h ago`;
  }
  const days = Math.floor(hours / 24);
  if (days < 14) {
    if (options?.t) return tr('explore:time.daysAgo', `${days}d ago`, { count: days });
    if (uiLang !== 'en') {
      try {
        return new Intl.RelativeTimeFormat(locale, { numeric: 'auto', style: 'narrow' }).format(-days, 'day');
      } catch {
        // fallback below
      }
    }
    return `${days}d ago`;
  }
  return new Date(parsed).toLocaleDateString(locale, { month: 'short', day: 'numeric' });
}

export const MAX_NOTE_HASHTAGS = 8;
export const DEFAULT_AUTO_TAG_LIMIT = 6;

const CATEGORY_DEFAULT_HASHTAGS: Record<IdeaNoteCategory, string[]> = {
  'film-idea': ['#filmidea', '#shortfilm'],
  hook: ['#viralhook', '#retention'],
  'b-roll': ['#broll', '#visualstorytelling'],
  'gear-edit': ['#geartips', '#editingworkflow'],
  spark: ['#contentidea', '#creative'],
};

interface HashtagRule {
  pattern: RegExp;
  tags: string[];
}

const CONTENT_HASHTAG_RULES: HashtagRule[] = [
  {
    pattern: /\b(s-?log3?|slog3?|c-?log|v-?log|lut|luts|color\s*grad(?:e|ing)|node\s*tree|skin\s*tone|davinci)\b/i,
    tags: ['#colorgrading', '#slog3'],
  },
  {
    pattern: /\b(24fps|60fps|120fps|shutter|aperture|f\/?\d|iso\b|nd\s*filter|exposure|dynamic\s*range|sony|fx3|a7\w*|lens|\d{2}mm)\b/i,
    tags: ['#camerasettings', '#cinematography'],
  },
  {
    pattern: /\b(light|lighting|key\s*light|rim\s*light|practical|bulb|softbox|shadow|darkroom|contrast|neon|lumina|umbri)\b/i,
    tags: ['#lighting', '#cinematiclighting'],
  },
  {
    pattern: /\b(match\s*cut|whip\s*pan|speed\s*ramp|transition|pacing|timeline|capcut|premiere|montaj)\b/i,
    tags: ['#editing', '#transitions'],
  },
  {
    pattern: /\b(sfx|sound\s*design|riser|whoosh|bass|beat|audio|mic|microphone|voiceover|music|sunet|muzica)\b/i,
    tags: ['#sounddesign', '#audio'],
  },
  {
    pattern: /\b(hook|first\s*3\s*seconds?|contrarian|curiosity|storytelling|script|caption|cta|algo|viral|views|reels?|scenariu)\b/i,
    tags: ['#reelsstrategy', '#storytelling'],
  },
  {
    pattern: /\b(gym|workout|lift|training|push\s*day|pull\s*day|leg\s*day|squat|bench|fitness|athlete|sala|antrenament)\b/i,
    tags: ['#fitnesscreator', '#gymcontent'],
  },
  {
    pattern: /\b(solo|trip|travel|vlog|street|morning|routine|desk|workspace|bts|behind\s*the\s*scenes|calatorie)\b/i,
    tags: ['#solocreator', '#behindthescenes'],
  },
  {
    pattern: /\b(carousel|slide|slides|typography|cover|carusel|foto)\b/i,
    tags: ['#carouseldesign', '#instagramgrowth'],
  },
  {
    pattern: /\b(client|offer|brand|product|store|course|digital|monetiz|sales|oferta)\b/i,
    tags: ['#creatorbusiness', '#personalbrand'],
  },
];

const STOP_WORDS = new Set([
  'the', 'and', 'for', 'with', 'that', 'this', 'from', 'your', 'have', 'into', 'just',
  'like', 'make', 'made', 'when', 'what', 'where', 'which', 'about', 'more', 'most',
  'some', 'then', 'than', 'them', 'they', 'their', 'there', 'here', 'will', 'would',
  'could', 'should', 'need', 'want', 'idea', 'note', 'video', 'clip', 'film', 'shot',
  'shoot', 'filming', 'reel', 'reels', 'how', 'why', 'not', 'but', 'are', 'was', 'were',
  'you', 'our', 'out', 'all', 'one', 'two', 'day', 'new', 'use', 'using', 'really',
  'very', 'good', 'best', 'look', 'looking', 'show', 'showing', 'right', 'now',
  // Romanian common stop words
  'pentru', 'care', 'din', 'sau', 'este', 'sunt', 'fara', 'prin', 'dupa', 'cand',
  'cum', 'daca', 'acest', 'aceasta', 'foarte', 'mai', 'mult', 'bine', 'idei', 'idee',
  'clipul', 'videoclip', 'vreau', 'trebuie', 'poti', 'poate', 'unde', 'ceva',
]);

/**
 * Normalizes a single hashtag token into clean lowercase `#word` format
 * preserving letters/numbers across Latin (diacritic-folded) and Cyrillic scripts.
 */
export function normalizeHashtag(raw: string): string {
  const str = String(raw || '').trim();
  const hasCyrillic = /\p{Script=Cyrillic}/u.test(str);
  const folded = hasCyrillic
    ? str.normalize('NFC')
    : str.normalize('NFD').replace(/[\u0300-\u036f]/g, '');
  const clean = folded
    .trim()
    .replace(/^#+/, '')
    .replace(/[^\p{L}\p{N}_]+/gu, '')
    .toLowerCase();
  if (clean.length < 2) return '';
  return `#${clean.slice(0, 36)}`;
}

/**
 * Sanitizes an unknown array or comma/space-delimited hashtag string into
 * unique normalized `#tag` entries capped at `maxTags`.
 */
export function sanitizeNoteHashtags(
  raw: unknown,
  maxTags: number = MAX_NOTE_HASHTAGS
): string[] {
  const tokens: string[] = Array.isArray(raw)
    ? raw.map((item) => String(item ?? ''))
    : typeof raw === 'string'
      ? raw.split(/[\s,;]+/)
      : [];
  const seen = new Set<string>();
  const out: string[] = [];
  for (const token of tokens) {
    const clean = normalizeHashtag(token);
    if (!clean) continue;
    const key = clean.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    out.push(clean);
    if (out.length >= maxTags) break;
  }
  return out;
}

/**
 * Extracts explicit inline `#hashtags` already typed inside note text
 * (supports Latin, European diacritics, and Cyrillic).
 */
export function extractInlineHashtags(text: string): string[] {
  if (!text) return [];
  const matches = text.match(/(?:^|\s)#([\p{L}\p{N}_]{2,36})/gu) || [];
  return sanitizeNoteHashtags(matches, MAX_NOTE_HASHTAGS);
}

/**
 * Automatically generates relevant hashtags for an IdeaNote based on its
 * category, text content, inline `#tags`, and optional creator niche.
 */
export function generateNoteHashtags(input: {
  title?: string;
  content: string;
  category: IdeaNoteCategory;
  niche?: string;
  maxTags?: number;
}): string[] {
  const limit = Math.max(1, Math.min(MAX_NOTE_HASHTAGS, input.maxTags ?? DEFAULT_AUTO_TAG_LIMIT));
  const combined = `${input.title || ''} ${input.content || ''}`.trim();
  const seen = new Set<string>();
  const result: string[] = [];

  const pushTag = (raw: string) => {
    if (result.length >= limit) return;
    const clean = normalizeHashtag(raw);
    if (!clean) return;
    const key = clean.toLowerCase();
    if (seen.has(key)) return;
    seen.add(key);
    result.push(clean);
  };

  // 1. Preserve any explicit #hashtags typed directly inside the note
  for (const inlineTag of extractInlineHashtags(combined)) {
    pushTag(inlineTag);
  }

  // 2. Match high-signal domain rules from the note content
  for (const rule of CONTENT_HASHTAG_RULES) {
    if (rule.pattern.test(combined)) {
      for (const tag of rule.tags) {
        pushTag(tag);
      }
    }
  }

  // 3. Always include the category's primary creator tag (and secondary if space permits)
  const catTags = CATEGORY_DEFAULT_HASHTAGS[input.category] || CATEGORY_DEFAULT_HASHTAGS.spark;
  if (catTags[0]) pushTag(catTags[0]);

  // 4. Add niche tag if calibrated (e.g. "Fitness & Filmmaking" -> #fitness, "Фитнес" -> #фитнес)
  if (input.niche && result.length < limit) {
    const nicheHasCyrillic = /\p{Script=Cyrillic}/u.test(input.niche);
    const nicheNormalized = nicheHasCyrillic
      ? input.niche.normalize('NFC')
      : input.niche.normalize('NFD').replace(/[\u0300-\u036f]/g, '');
    const nicheWords = nicheNormalized
      .split(/[^\p{L}\p{N}]+/u)
      .map((w) => w.trim().toLowerCase())
      .filter((w) => w.length >= 4 && !STOP_WORDS.has(w) && w !== 'content' && w !== 'creator');
    if (nicheWords[0]) {
      pushTag(nicheWords[0]);
    }
  }

  // 5. Fallback keyword extraction from content if fewer than 3 tags matched
  if (result.length < Math.min(3, limit) && combined) {
    const freq = new Map<string, number>();
    const combinedHasCyrillic = /\p{Script=Cyrillic}/u.test(combined);
    const combinedNormalized = combinedHasCyrillic
      ? combined.normalize('NFC')
      : combined.normalize('NFD').replace(/[\u0300-\u036f]/g, '');
    const words = combinedNormalized
      .toLowerCase()
      .split(/[^\p{L}\p{N}]+/u)
      .filter((w) => w.length >= 4 && w.length <= 22 && !STOP_WORDS.has(w) && !/^\d+$/.test(w));

    for (const w of words) {
      freq.set(w, (freq.get(w) || 0) + 1);
    }
    const ranked = Array.from(freq.entries()).sort((a, b) => b[1] - a[1]);
    for (const [word] of ranked) {
      if (result.length >= Math.min(4, limit)) break;
      pushTag(word);
    }
  }

  // 6. Top up with secondary category tag if still under 3 tags
  if (result.length < Math.min(3, limit) && catTags[1]) {
    pushTag(catTags[1]);
  }

  return result;
}

/**
 * Merges user-curated or existing hashtags with newly auto-generated ones
 * without duplicates, keeping existing custom tags first.
 */
export function mergeNoteHashtags(
  existing: string[] | undefined,
  generated: string[],
  maxTags: number = MAX_NOTE_HASHTAGS
): string[] {
  return sanitizeNoteHashtags([...(existing || []), ...generated], maxTags);
}

/**
 * Aggregates hashtag counts across notes, sorted by frequency then alphabetically.
 */
export function collectNoteHashtagCounts(
  notes: IdeaNote[]
): Array<{ tag: string; count: number }> {
  const counts = new Map<string, number>();
  for (const note of notes) {
    const tags = sanitizeNoteHashtags(note.hashtags);
    for (const tag of tags) {
      counts.set(tag, (counts.get(tag) || 0) + 1);
    }
  }
  return Array.from(counts.entries())
    .map(([tag, count]) => ({ tag, count }))
    .sort((a, b) => b.count - a.count || a.tag.localeCompare(b.tag));
}

/**
 * Formats a Note into clean Brainstorm raw thought context so sending an idea
 * into Brainstorm requires zero re-typing.
 */
export function noteToBrainstormPrompt(note: IdeaNote): string {
  const cleanTitle = note.title.trim();
  const cleanBody = note.content.trim();
  const cleanTags = sanitizeNoteHashtags(note.hashtags);
  const tagLine = cleanTags.length > 0 ? `\n\nHashtags: ${cleanTags.join(' ')}` : '';
  if (!cleanBody) return `${cleanTitle}${tagLine}`;
  if (cleanBody.toLowerCase().startsWith(cleanTitle.toLowerCase().replace(/…$/, ''))) {
    return `${cleanBody}${tagLine}`;
  }
  return `${cleanTitle}\n\n${cleanBody}${tagLine}`;
}

export type SuggestedCarouselPillar = 'all' | 'teaching' | 'showing' | 'lifestyle';

export interface CarouselNoteSeed {
  id: number;
  noteId: string;
  noteTitle: string;
  prompt: string;
  suggestedTopic: SuggestedCarouselPillar;
}

/**
 * Formats an IdeaNote into a clean Carousel Studio topic seed and maps the
 * note's category to the closest Carousel topic pillar.
 */
export function noteToCarouselSeed(note: IdeaNote, seedId: number = Date.now()): CarouselNoteSeed {
  let suggestedTopic: SuggestedCarouselPillar = 'all';
  if (note.category === 'gear-edit') {
    suggestedTopic = 'teaching';
  } else if (note.category === 'b-roll') {
    suggestedTopic = 'showing';
  }

  return {
    id: seedId,
    noteId: note.id,
    noteTitle: note.title.trim() || 'Idea Note',
    prompt: noteToBrainstormPrompt(note),
    suggestedTopic,
  };
}


