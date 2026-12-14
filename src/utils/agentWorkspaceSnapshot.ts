import type { IdeaNote, ScriptBlueprint } from '../types/script.ts';
import type { CreatorPersonalization, WeekdayCode } from '../types/creatorPersonalization.ts';
import type { CreatorMemoryStore } from './creatorMemoryUtils.ts';
import type { NormalizedQuickStorySequence } from './quickIgStoriesUtils.ts';
import {
  buildProfileStorageKey,
  getScopedJson,
  setScopedJson,
  type StorageLike,
} from './scopedStorage.ts';

export interface CanonicalCalendarTaskInput {
  id?: string;
  title?: string;
  dateKey?: string;
  scheduledTime?: string;
  timeSlot?: string;
  completed?: boolean;
  scriptId?: string;
  linkedScriptId?: string;
  category?: string;
}

export type WorkspaceStoreStatus = 'ok' | 'error';

export interface WorkspaceStoreHealth {
  notes: WorkspaceStoreStatus;
  scripts: WorkspaceStoreStatus;
  pipeline: WorkspaceStoreStatus;
  calendar: WorkspaceStoreStatus;
  schedule: WorkspaceStoreStatus;
  errors?: Partial<Record<'notes' | 'scripts' | 'pipeline' | 'calendar' | 'schedule', string>>;
}

export interface CanonicalNoteSnapshotItem {
  id: string;
  title: string;
  excerpt: string;
  category?: string;
  pinned?: boolean;
  updatedAt?: string;
}

export interface CanonicalScriptSnapshotItem {
  id: string;
  title: string;
  pipelineStage: string;
  targetLength?: string;
  goal?: string;
  beatCount: number;
  beat0Hook: string;
  beat0OnScreenText?: string;
  updatedAt?: string;
}

export interface CanonicalCalendarSnapshotItem {
  id: string;
  title: string;
  dateKey: string;
  scheduledTime?: string;
  completed: boolean;
  linkedScriptTitle?: string;
  category?: string;
}

export interface FilmingSlotEntry {
  day: string;
  time?: string;
  durationMinutes?: number;
  timezone?: string;
  rawLabel: string;
  source: 'channels_rhythm' | 'creator_memory';
}

export interface CanonicalFilmingSchedule {
  publishingFrequency: string;
  weeklyPostingGoal?: number;
  defaultPostingTime?: string;
  preferredFilmingDays: WeekdayCode[];
  exactFilmingSlots: FilmingSlotEntry[];
  hasExactClockTimes: boolean;
  timezone?: string;
}

export interface CanonicalWorkspaceSnapshot {
  version: 1;
  userId: string;
  profileId: string;
  capturedAt: string;
  storeHealth: WorkspaceStoreHealth;
  notes: {
    status: WorkspaceStoreStatus;
    count: number;
    items: CanonicalNoteSnapshotItem[];
    error?: string;
  };
  scripts: {
    status: WorkspaceStoreStatus;
    count: number;
    activeScriptId?: string | null;
    items: CanonicalScriptSnapshotItem[];
    error?: string;
  };
  pipeline: {
    status: WorkspaceStoreStatus;
    count: number;
    byStage: Record<string, number>;
    items: Array<{ id: string; title: string; stage: string }>;
    error?: string;
  };
  calendar: {
    status: WorkspaceStoreStatus;
    count: number;
    items: CanonicalCalendarSnapshotItem[];
    error?: string;
  };
  filmingSchedule: CanonicalFilmingSchedule;
}

const DAY_TOKEN_MAP: Record<string, WeekdayCode> = {
  mon: 'Mon',
  monday: 'Mon',
  tue: 'Tue',
  tues: 'Tue',
  tuesday: 'Tue',
  wed: 'Wed',
  wednesday: 'Wed',
  thu: 'Thu',
  thur: 'Thu',
  thurs: 'Thu',
  thursday: 'Thu',
  fri: 'Fri',
  friday: 'Fri',
  sat: 'Sat',
  saturday: 'Sat',
  sun: 'Sun',
  sunday: 'Sun',
};

function cleanOneLine(text: unknown, maxLen: number): string {
  return String(text || '')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, maxLen);
}

/**
 * Extracts Beat 0 / opening spoken hook verbatim from a ScriptBlueprint.
 */
export function extractScriptBeat0Hook(script: Partial<ScriptBlueprint> | Record<string, any>): {
  beat0Hook: string;
  beat0OnScreenText: string;
} {
  const timeline = Array.isArray(script?.timeline) ? script.timeline : [];
  const firstBeat = timeline[0] as Record<string, unknown> | undefined;
  const spoken = cleanOneLine(
    firstBeat?.spokenScript ?? firstBeat?.spokenLine ?? firstBeat?.voiceover ?? '',
    280
  );
  const onScreen = cleanOneLine(firstBeat?.onScreenText ?? '', 180);
  if (spoken) {
    return { beat0Hook: spoken, beat0OnScreenText: onScreen };
  }
  const textHooks = Array.isArray(script?.textHooks) ? script.textHooks : [];
  const fallbackHook = cleanOneLine(
    (textHooks[0] as Record<string, unknown> | undefined)?.text ??
      script?.subtitle ??
      onScreen ??
      '',
    280
  );
  return { beat0Hook: fallbackHook, beat0OnScreenText: onScreen };
}

/**
 * Parses exact filming slots (days of week, clock times, durations, timezone) from
 * Creator DNA Channels & Rhythm AND Creator Memory rules, keeping them strictly distinct
 * from `publishingFrequency` (e.g. "3-4 posts/week").
 */
export function extractCanonicalFilmingSchedule(params: {
  personalization?: CreatorPersonalization | null;
  creatorMemory?: CreatorMemoryStore | null;
  ideaNotes?: Array<{ title?: string; content?: string }> | null;
}): CanonicalFilmingSchedule {
  const rhythm = params.personalization?.channelsRhythm;
  const weeklyPostingGoal =
    typeof rhythm?.weeklyPostingGoal === 'number' && rhythm.weeklyPostingGoal > 0
      ? rhythm.weeklyPostingGoal
      : undefined;
  const publishingFrequency = weeklyPostingGoal
    ? `${weeklyPostingGoal} posts/week`
    : 'Not specified';
  const defaultPostingTime = cleanOneLine(rhythm?.defaultPostingTime, 24) || undefined;
  const preferredFilmingDays: WeekdayCode[] = Array.isArray(rhythm?.preferredFilmingDays)
    ? (rhythm.preferredFilmingDays.filter((d): d is WeekdayCode =>
        ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'].includes(String(d))
      ) as WeekdayCode[])
    : [];

  const exactFilmingSlots: FilmingSlotEntry[] = [];
  const seenKeys = new Set<string>();
  let detectedTimezone: string | undefined;

  const memoryTexts: string[] = [];
  if (params.creatorMemory) {
    for (const item of [
      ...(params.creatorMemory.activeContext || []),
      ...(params.creatorMemory.provenPatterns || []),
    ]) {
      if (item?.text && /film|shoot|record|slot|block|schedule|mon|tue|wed|thu|fri|sat|sun|\d{1,2}:\d{2}/i.test(item.text)) {
        memoryTexts.push(item.text);
      }
    }
  }
  if (Array.isArray(params.ideaNotes)) {
    for (const note of params.ideaNotes) {
      const combined = `${note.title || ''} ${note.content || ''}`;
      if (/(?:film|shoot|record)(?:ing)?\s+(?:slot|block|window|schedule|days?|time)/i.test(combined)) {
        memoryTexts.push(combined);
      }
    }
  }

  // Match structured filming slot phrases like:
  // "Tue/Thu 12:15 20m", "Sat 10:00 (30m)", "Tuesday & Thursday at 12:15 PM for 20 min EST"
  const slotRegex =
    /\b((?:(?:mon|monday|tue|tues|tuesday|wed|wednesday|thu|thur|thurs|thursday|fri|friday|sat|saturday|sun|sunday)(?:\s*(?:\/|&|,|\band\b)\s*)?)+)(?:\s*(?:at|@)?\s*(\d{1,2}:\d{2}(?:\s*[ap]m)?|\d{1,2}\s*[ap]m))?(?:\s*(?:for|\(|[-–])?\s*(\d{1,3})\s*(?:m|min|mins|minutes?)\)?)?(?:\s*(UTC|GMT|EST|EDT|CST|CDT|MST|MDT|PST|PDT|CET|CEST|BST|IST|EET|EEST|Europe\/[A-Za-z_]+|America\/[A-Za-z_]+))?/gi;

  for (const text of memoryTexts) {
    const tzMatch = text.match(
      /\b(UTC[+-]?\d{0,2}|GMT[+-]?\d{0,2}|EST|EDT|CST|CDT|MST|MDT|PST|PDT|CET|CEST|BST|EET|EEST|Europe\/[A-Za-z_]+|America\/[A-Za-z_]+)\b/
    );
    if (tzMatch && !detectedTimezone) {
      detectedTimezone = tzMatch[1];
    }

    slotRegex.lastIndex = 0;
    let m: RegExpExecArray | null;
    while ((m = slotRegex.exec(text)) !== null) {
      const rawDaysPart = m[1] || '';
      const rawTime = m[2] ? cleanOneLine(m[2], 16) : undefined;
      const rawDur = m[3] ? Number.parseInt(m[3], 10) : undefined;
      const slotTz = m[4] ? cleanOneLine(m[4], 24) : detectedTimezone;
      if (!rawTime && !rawDur) continue; // avoid false positives from casual weekday mentions without clock time or duration

      const dayTokens = rawDaysPart
        .toLowerCase()
        .split(/(?:\/|&|,|\band\b|\s)+/)
        .map((t) => DAY_TOKEN_MAP[t.trim()])
        .filter((d): d is WeekdayCode => Boolean(d));

      for (const day of dayTokens) {
        const key = `${day}:${rawTime || ''}:${rawDur || ''}`;
        if (seenKeys.has(key)) continue;
        seenKeys.add(key);
        const parts = [
          day,
          rawTime || '',
          rawDur ? `${rawDur}m` : '',
          slotTz ? `(${slotTz})` : '',
        ].filter(Boolean);
        exactFilmingSlots.push({
          day,
          ...(rawTime ? { time: rawTime } : {}),
          ...(rawDur ? { durationMinutes: rawDur } : {}),
          ...(slotTz ? { timezone: slotTz } : {}),
          rawLabel: parts.join(' '),
          source: 'creator_memory',
        });
      }
    }
  }

  // If Channels & Rhythm has preferredFilmingDays that don't yet have memory clock slots, include them clearly (without fabricating clock times!)
  const daysWithExactMemory = new Set(exactFilmingSlots.map((s) => s.day));
  for (const day of preferredFilmingDays) {
    if (daysWithExactMemory.has(day)) continue;
    const key = `${day}:rhythm`;
    if (seenKeys.has(key)) continue;
    seenKeys.add(key);
    exactFilmingSlots.push({
      day,
      rawLabel: `${day} (preferred filming day — no clock time saved)`,
      source: 'channels_rhythm',
    });
  }

  const hasExactClockTimes = exactFilmingSlots.some((s) => Boolean(s.time));

  return {
    publishingFrequency,
    ...(weeklyPostingGoal ? { weeklyPostingGoal } : {}),
    ...(defaultPostingTime ? { defaultPostingTime } : {}),
    preferredFilmingDays,
    exactFilmingSlots,
    hasExactClockTimes,
    ...(detectedTimezone ? { timezone: detectedTimezone } : {}),
  };
}

/**
 * Builds ONE canonical, strictly `(userId, activeProfileId)`-scoped workspace snapshot
 * for Global AI Agent and AI Agent Board RAG parity.
 * Preserves per-store status (`ok` vs `error`) so failed reads NEVER collapse into `0`.
 */
export function buildCanonicalWorkspaceSnapshot(params: {
  userId: string;
  profileId: string;
  ideaNotes?: IdeaNote[] | null;
  savedScripts?: ScriptBlueprint[] | null;
  activeScriptId?: string | null;
  calendarTasks?: CanonicalCalendarTaskInput[] | null;
  personalization?: CreatorPersonalization | null;
  creatorMemory?: CreatorMemoryStore | null;
  storeErrors?: Partial<Record<'notes' | 'scripts' | 'pipeline' | 'calendar' | 'schedule', string>>;
}): CanonicalWorkspaceSnapshot {
  const errors = params.storeErrors || {};

  const notesStatus: WorkspaceStoreStatus = errors.notes ? 'error' : 'ok';
  const safeNotes = notesStatus === 'ok' && Array.isArray(params.ideaNotes) ? params.ideaNotes : [];
  const noteItems: CanonicalNoteSnapshotItem[] = safeNotes.slice(0, 30).map((n) => ({
    id: String(n.id || ''),
    title: cleanOneLine(n.title || 'Untitled Note', 120) || 'Untitled Note',
    excerpt: cleanOneLine(n.content || '', 420),
    ...(n.category ? { category: String(n.category) } : {}),
    ...(n.pinned ? { pinned: true } : {}),
    ...(n.updatedAt ? { updatedAt: String(n.updatedAt) } : {}),
  }));

  const scriptsStatus: WorkspaceStoreStatus = errors.scripts ? 'error' : 'ok';
  const safeScripts =
    scriptsStatus === 'ok' && Array.isArray(params.savedScripts) ? params.savedScripts : [];
  const scriptById = new Map<string, ScriptBlueprint>();
  const scriptItems: CanonicalScriptSnapshotItem[] = safeScripts.slice(0, 40).map((s) => {
    scriptById.set(s.id, s);
    const { beat0Hook, beat0OnScreenText } = extractScriptBeat0Hook(s);
    return {
      id: String(s.id || ''),
      title: cleanOneLine(s.title || 'Untitled Script', 140) || 'Untitled Script',
      pipelineStage: String(s.productionStage || 'scripted'),
      ...(s.targetLength ? { targetLength: String(s.targetLength) } : {}),
      ...(s.goal ? { goal: cleanOneLine(s.goal, 180) } : {}),
      beatCount: Array.isArray(s.timeline) ? s.timeline.length : 0,
      beat0Hook,
      ...(beat0OnScreenText ? { beat0OnScreenText } : {}),
      ...(s.updatedAt ? { updatedAt: String(s.updatedAt) } : {}),
    };
  });

  const pipelineStatus: WorkspaceStoreStatus =
    errors.pipeline || errors.scripts ? 'error' : 'ok';
  const byStage: Record<string, number> = {};
  const pipelineItems: Array<{ id: string; title: string; stage: string }> = [];
  if (pipelineStatus === 'ok') {
    for (const s of scriptItems) {
      const stage = s.pipelineStage || 'scripted';
      byStage[stage] = (byStage[stage] || 0) + 1;
      pipelineItems.push({ id: s.id, title: s.title, stage });
    }
  }

  const calendarStatus: WorkspaceStoreStatus = errors.calendar ? 'error' : 'ok';
  const safeTasks =
    calendarStatus === 'ok' && Array.isArray(params.calendarTasks) ? params.calendarTasks : [];
  const calendarItems: CanonicalCalendarSnapshotItem[] = safeTasks.slice(0, 40).map((t) => {
    const linkedId = t.scriptId || t.linkedScriptId;
    const linked = linkedId ? scriptById.get(linkedId) : undefined;
    const rawTime = t.scheduledTime || t.timeSlot;
    return {
      id: String(t.id || ''),
      title: cleanOneLine(t.title || 'Untitled Task', 140) || 'Untitled Task',
      dateKey: cleanOneLine(t.dateKey || '', 20),
      ...(rawTime ? { scheduledTime: cleanOneLine(rawTime, 20) } : {}),
      completed: Boolean(t.completed),
      ...(linked?.title ? { linkedScriptTitle: cleanOneLine(linked.title, 120) } : {}),
      ...(t.category ? { category: String(t.category) } : {}),
    };
  });

  const scheduleStatus: WorkspaceStoreStatus = errors.schedule ? 'error' : 'ok';
  const filmingSchedule = extractCanonicalFilmingSchedule({
    personalization: params.personalization,
    creatorMemory: params.creatorMemory,
    ideaNotes: safeNotes,
  });

  return {
    version: 1,
    userId: String(params.userId || 'guest'),
    profileId: String(params.profileId || 'default'),
    capturedAt: new Date().toISOString(),
    storeHealth: {
      notes: notesStatus,
      scripts: scriptsStatus,
      pipeline: pipelineStatus,
      calendar: calendarStatus,
      schedule: scheduleStatus,
      ...(Object.keys(errors).length > 0 ? { errors } : {}),
    },
    notes: {
      status: notesStatus,
      count: safeNotes.length,
      items: noteItems,
      ...(errors.notes ? { error: errors.notes } : {}),
    },
    scripts: {
      status: scriptsStatus,
      count: safeScripts.length,
      activeScriptId: params.activeScriptId ?? null,
      items: scriptItems,
      ...(errors.scripts ? { error: errors.scripts } : {}),
    },
    pipeline: {
      status: pipelineStatus,
      count: pipelineItems.length,
      byStage,
      items: pipelineItems,
      ...(errors.pipeline || errors.scripts ? { error: errors.pipeline || errors.scripts } : {}),
    },
    calendar: {
      status: calendarStatus,
      count: safeTasks.length,
      items: calendarItems,
      ...(errors.calendar ? { error: errors.calendar } : {}),
    },
    filmingSchedule,
  };
}

/**
 * Formats the canonical scoped workspace snapshot into an explicit, high-signal system block
 * injected into EVERY Global AI Agent workspace turn so counts, Beat 0 hooks, tasks, and
 * filming slots match live workspace state 1:1 and store errors never collapse to "0".
 */
export function formatCanonicalWorkspaceSnapshotPrompt(
  snapshot?: CanonicalWorkspaceSnapshot | null
): string {
  if (!snapshot) return '';

  const lines: string[] = [
    `LIVE VERIFIED WORKSPACE RECORDS (SCOPED TO ACTIVE PROFILE "${snapshot.profileId}" — AUTHORITATIVE SOURCE OF TRUTH):`,
  ];

  // 1. Notes
  if (snapshot.notes.status === 'error') {
    lines.push(
      `- NOTES STORE STATUS: TEMPORARILY UNAVAILABLE (${snapshot.notes.error || 'read error'}). Tell the user Notes could not be loaded right now — NEVER claim "0 saved notes".`
    );
  } else if (snapshot.notes.count === 0) {
    lines.push('- NOTES (0 saved notes).');
  } else {
    lines.push(`- NOTES (${snapshot.notes.count} saved):`);
    for (const n of snapshot.notes.items.slice(0, 15)) {
      lines.push(
        `  • "${n.title}"${n.pinned ? ' [Pinned]' : ''}: ${n.excerpt || '(no body text)'}`
      );
    }
  }

  // 2. Script Studio & Beat 0 Hooks
  if (snapshot.scripts.status === 'error') {
    lines.push(
      `- SCRIPTS STORE STATUS: TEMPORARILY UNAVAILABLE (${snapshot.scripts.error || 'read error'}). Tell the user Scripts could not be loaded right now — NEVER claim "0 saved scripts".`
    );
  } else if (snapshot.scripts.count === 0) {
    lines.push('- SCRIPT STUDIO (0 saved scripts).');
  } else {
    lines.push(
      `- SCRIPT STUDIO (${snapshot.scripts.count} saved scripts — QUOTE VERBATIM FROM THESE SAVED BEATS, NEVER FROM PRIOR CHAT REPLIES):`
    );
    for (const s of snapshot.scripts.items.slice(0, 20)) {
      const activeTag =
        snapshot.scripts.activeScriptId && s.id === snapshot.scripts.activeScriptId
          ? ' [CURRENTLY OPEN]'
          : '';
      lines.push(
        `  • "${s.title}"${activeTag} | Stage: ${s.pipelineStage} | Length: ${s.targetLength || 'Short'} | Beats: ${s.beatCount} | Verbatim Beat 0 Opening Hook: "${s.beat0Hook || '(no spoken hook saved yet)'}"`
      );
    }
  }

  // 3. Pipeline
  if (snapshot.pipeline.status === 'error') {
    lines.push(
      `- PIPELINE STORE STATUS: TEMPORARILY UNAVAILABLE (${snapshot.pipeline.error || 'read error'}). NEVER claim "0 pipeline items".`
    );
  } else {
    const stageSummary = Object.entries(snapshot.pipeline.byStage)
      .map(([stage, count]) => `${stage}: ${count}`)
      .join(', ');
    lines.push(
      `- PIPELINE (${snapshot.pipeline.count} active items${stageSummary ? ` — ${stageSummary}` : ''}).`
    );
  }

  // 4. Timeline & Calendar
  if (snapshot.calendar.status === 'error') {
    lines.push(
      `- CALENDAR STORE STATUS: TEMPORARILY UNAVAILABLE (${snapshot.calendar.error || 'read error'}). NEVER claim "0 calendar tasks".`
    );
  } else if (snapshot.calendar.count === 0) {
    lines.push('- TIMELINE & CALENDAR (0 scheduled tasks).');
  } else {
    lines.push(`- TIMELINE & CALENDAR (${snapshot.calendar.count} tasks):`);
    for (const t of snapshot.calendar.items.slice(0, 18)) {
      lines.push(
        `  • ${t.dateKey}${t.scheduledTime ? ` at ${t.scheduledTime}` : ''}: "${t.title}" [${t.completed ? 'Completed' : 'Planned'}]${t.linkedScriptTitle ? ` (linked script: "${t.linkedScriptTitle}")` : ''}`
      );
    }
  }

  // 5. Distinct Filming Schedule vs Publishing Cadence
  const fs = snapshot.filmingSchedule;
  lines.push(
    `- PUBLISHING CADENCE (NOT filming clock times): ${fs.publishingFrequency}${fs.defaultPostingTime ? ` (default posting time: ${fs.defaultPostingTime})` : ''}`
  );
  if (fs.exactFilmingSlots.length > 0) {
    lines.push(
      `- EXACT SAVED FILMING SLOTS (${fs.hasExactClockTimes ? 'USE THESE EXACT DAYS & CLOCK TIMES — NEVER INVENT SUNDAY OR OTHER UNLISTED BLOCKS' : 'ONLY DAYS SAVED, NO CLOCK TIMES SAVED — STATE CLEARLY THAT NO CLOCK TIMES ARE SAVED RATHER THAN INVENTING TIMES'}):`
    );
    for (const slot of fs.exactFilmingSlots) {
      lines.push(`  • ${slot.rawLabel}`);
    }
  } else {
    lines.push(
      '- EXACT SAVED FILMING SLOTS: None saved yet (state clearly that no filming clock times are saved rather than inventing a Sunday or arbitrary filming block).'
    );
  }

  lines.push(
    'WORKSPACE HONESTY RULES: (1) If the user asks about a named script title that is NOT in SCRIPT STUDIO above, state clearly that the named script was not found AND list the exact saved script titles that DO exist — NEVER claim the library is empty or fabricate a critique. (2) If the user asks to quote a saved script, quote the verbatim Beat 0 / saved script text above, NEVER an earlier chat draft.'
  );

  return lines.join('\n');
}

/* -------------------------------------------------------------------------- */
/* Scoped Saved IG Stories Persistence (Shared by AI Agent & Quick IG Stories) */
/* -------------------------------------------------------------------------- */

export interface PersistedQuickStorySequence extends NormalizedQuickStorySequence {
  createdAt: string;
  source: 'ai-agent' | 'quick-ig-stories';
}

const SCOPED_STORIES_KEY = 'quick_ig_stories';
const MAX_SAVED_STORIES = 20;

export function loadScopedSavedStories(
  userId?: string | null,
  profileId?: string | null,
  storage?: StorageLike | null
): PersistedQuickStorySequence[] {
  const fullKey = buildProfileStorageKey(userId, profileId, SCOPED_STORIES_KEY);
  const raw = getScopedJson<unknown[]>(fullKey, [], storage);
  if (!Array.isArray(raw)) return [];
  return raw
    .filter((item): item is PersistedQuickStorySequence =>
      Boolean(
        item &&
          typeof item === 'object' &&
          typeof (item as PersistedQuickStorySequence).id === 'string' &&
          Array.isArray((item as PersistedQuickStorySequence).frames) &&
          (item as PersistedQuickStorySequence).frames.length > 0
      )
    )
    .slice(0, MAX_SAVED_STORIES);
}

export function upsertScopedSavedStory(
  userId: string | null | undefined,
  profileId: string | null | undefined,
  sequence: PersistedQuickStorySequence,
  storage?: StorageLike | null
): PersistedQuickStorySequence[] {
  const existing = loadScopedSavedStories(userId, profileId, storage);
  const filtered = existing.filter((s) => s.id !== sequence.id);
  const next = [sequence, ...filtered].slice(0, MAX_SAVED_STORIES);
  const fullKey = buildProfileStorageKey(userId, profileId, SCOPED_STORIES_KEY);
  setScopedJson(fullKey, next, storage);
  return next;
}
