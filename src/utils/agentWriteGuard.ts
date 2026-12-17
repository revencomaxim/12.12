import type { CalendarPlanItem, ProductionBoard, ScriptBlueprint } from '../types/script.ts';

export type ScriptWriteIntentMode = 'read_only' | 'create_new' | 'update_existing';

export interface ScriptWriteIntentClassification {
  mode: ScriptWriteIntentMode;
  matchedScript?: { id: string; title: string };
  reason: string;
}

const EXPLICIT_NO_WRITE_RE =
  /\b(?:do\s+not|don'?t|never|without|no|stop)\s+(?:create|save|write|modify|edit|update|overwrite|touch|mutate|add|store|persist)\b|\b(?:in\s+chat\s+only|chat\s+only|reply\s+only|read[- ]?only|just\s+in\s+chat|keep\s+it\s+in\s+chat)\b/i;

const EXPLICIT_EDIT_VERB_RE =
  /\b(?:update|edit|modify|rewrite|revise|change|replace|shorten|tighten|polish|tweak|fix|overwrite|append\s+to|swap)\b/i;

const EXPLICIT_CREATE_SCRIPT_RE =
  /\b(?:create|save|add|make|generate|build|put|store|turn\s+(?:this|that|it|my(?:\s+\S+){1,6}?)\s+into)\s+(?:a\s+|an\s+|me\s+a\s+|this\s+as\s+a\s+|it\s+as\s+a\s+)?(?:new\s+|fresh\s+|full\s+|complete\s+|(?:\d+s\s+))?(?:script|draft|episode)(?:\s+in\s+(?:script\s+)?studio|\s+to\s+(?:script\s+)?studio|\s+draft)?\b|\b(?:script\s+studio|save\s+(?:this|it|that)\s+(?:to|in)\s+(?:my\s+)?scripts?|new\s+script\s+draft|create_script)\b/i;

const CONVERSATIONAL_DRAFT_RE =
  /\b(?:hook|hooks|cta|ctas|opener|openers|angle|angles|idea|ideas|brainstorm|outline|caption|captions|options|variants|pitch|concept|concepts|line|lines)\b/i;

function normalizeTextForMatch(raw: string): string {
  return String(raw || '')
    .toLowerCase()
    .replace(/["'`“”‘’]/g, ' ')
    .replace(/[^a-z0-9\s-]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

export function findExplicitlyNamedScript(
  userPrompt: string,
  existingScripts: Array<{ id: string; title: string }>
): { id: string; title: string } | undefined {
  const promptNorm = normalizeTextForMatch(userPrompt);
  if (!promptNorm || !Array.isArray(existingScripts) || existingScripts.length === 0) {
    return undefined;
  }

  // Prefer longest matching title so specific titles win over short overlapping prefixes.
  const candidates = existingScripts
    .filter((s) => s && typeof s.id === 'string' && typeof s.title === 'string')
    .map((s) => ({
      script: s,
      idNorm: normalizeTextForMatch(s.id),
      titleNorm: normalizeTextForMatch(s.title),
    }))
    .sort((a, b) => b.titleNorm.length - a.titleNorm.length);

  for (const cand of candidates) {
    if (cand.idNorm.length >= 6 && promptNorm.includes(cand.idNorm)) {
      return cand.script;
    }
    if (cand.titleNorm.length >= 4 && promptNorm.includes(cand.titleNorm)) {
      return cand.script;
    }
  }

  return undefined;
}

/**
 * Classifies whether a user prompt authorizes a workspace script mutation.
 * Default is strictly READ-ONLY (respond in chat) unless the user explicitly
 * asks to create a new script or explicitly names an existing script AND asks to edit it.
 */
export function classifyScriptWriteIntent(
  userPrompt: string,
  existingScripts: Array<{ id: string; title: string }> = []
): ScriptWriteIntentClassification {
  const text = String(userPrompt || '').trim();
  if (!text) {
    return { mode: 'read_only', reason: 'Empty prompt defaults to read-only chat.' };
  }

  // 1. Explicit negative constraint always wins — never write to Script Studio.
  if (EXPLICIT_NO_WRITE_RE.test(text)) {
    return {
      mode: 'read_only',
      reason: 'User explicitly requested no script creation or workspace mutation.',
    };
  }

  // 2. Explicit update requires BOTH an explicit edit verb AND an explicitly named existing script.
  const matchedScript = findExplicitlyNamedScript(text, existingScripts);
  if (matchedScript && EXPLICIT_EDIT_VERB_RE.test(text)) {
    return {
      mode: 'update_existing',
      matchedScript,
      reason: `User explicitly asked to edit existing script "${matchedScript.title}".`,
    };
  }

  // 3. Explicit create_new request (must ask to create/save/add a script/draft, not merely brainstorm hooks/CTAs).
  if (EXPLICIT_CREATE_SCRIPT_RE.test(text)) {
    // Guard against casual "create a hook + CTA" or "make 3 hook ideas" phrasing.
    const mentionsScriptOrStudio = /\b(?:script|episode|script\s+studio|new\s+draft|save\s+(?:this|it|that)\s+as\s+a\s+(?:new\s+)?draft)\b/i.test(
      text
    );
    if (mentionsScriptOrStudio) {
      return {
        mode: 'create_new',
        reason: 'User explicitly asked to create or save a new script in Script Studio.',
      };
    }
  }

  // 4. Conversational drafting / brainstorming / hook + CTA requests default to read-only chat.
  if (CONVERSATIONAL_DRAFT_RE.test(text)) {
    return {
      mode: 'read_only',
      reason: 'Conversational hook/CTA/brainstorming prompt stays read-only in chat.',
    };
  }

  return {
    mode: 'read_only',
    reason: 'No explicit script creation or named-script edit command detected; defaulting to read-only chat.',
  };
}

export function buildImmutableScriptPreImage(
  script: ScriptBlueprint
): ScriptBlueprint {
  return JSON.parse(JSON.stringify(script)) as ScriptBlueprint;
}

export interface ScriptRenameCascadeResult {
  calendarTasks: CalendarPlanItem[];
  changedCalendarTasks: CalendarPlanItem[];
  productionBoards: ProductionBoard[];
  changedProductionBoards: ProductionBoard[];
}

/**
 * Propagates a script title rename cleanly to linked Timeline/Calendar tasks
 * and linked Storyboards so every surface stays consistent and persists cleanly.
 */
export function reconcileScriptRenameCascade(
  scriptId: string,
  oldTitle: string,
  newTitle: string,
  calendarTasks: CalendarPlanItem[],
  productionBoards: ProductionBoard[]
): ScriptRenameCascadeResult {
  const cleanNew = String(newTitle || '').trim();
  const cleanOld = String(oldTitle || '').trim();
  if (!scriptId || !cleanNew || cleanNew === cleanOld) {
    return {
      calendarTasks,
      changedCalendarTasks: [],
      productionBoards,
      changedProductionBoards: [],
    };
  }

  const nowIso = new Date().toISOString();
  const changedCalendarTasks: CalendarPlanItem[] = [];
  const nextCalendarTasks = calendarTasks.map((task) => {
    if (task.linkedScriptId !== scriptId) return task;
    const updated: CalendarPlanItem = {
      ...task,
      title: cleanNew,
      updatedAt: nowIso,
    };
    changedCalendarTasks.push(updated);
    return updated;
  });

  const changedProductionBoards: ProductionBoard[] = [];
  const nextProductionBoards = productionBoards.map((board) => {
    if (board.linkedScriptId !== scriptId) return board;
    if (board.title === cleanNew) return board;
    const updated: ProductionBoard = {
      ...board,
      title: cleanNew,
      updatedAt: nowIso,
    };
    changedProductionBoards.push(updated);
    return updated;
  });

  return {
    calendarTasks: nextCalendarTasks,
    changedCalendarTasks,
    productionBoards: nextProductionBoards,
    changedProductionBoards,
  };
}

export interface ScriptDeleteCascadeResult {
  calendarTasks: CalendarPlanItem[];
  changedCalendarTasks: CalendarPlanItem[];
  productionBoards: ProductionBoard[];
  changedProductionBoards: ProductionBoard[];
}

/**
 * Detaches linkedScriptId references cleanly across Calendar tasks and Storyboards
 * when a script is deleted, preventing dead links or phantom counts.
 */
export function reconcileScriptDeleteCascade(
  scriptId: string,
  calendarTasks: CalendarPlanItem[],
  productionBoards: ProductionBoard[]
): ScriptDeleteCascadeResult {
  if (!scriptId) {
    return {
      calendarTasks,
      changedCalendarTasks: [],
      productionBoards,
      changedProductionBoards: [],
    };
  }
  const nowIso = new Date().toISOString();
  const changedCalendarTasks: CalendarPlanItem[] = [];
  const nextCalendarTasks = calendarTasks.map((task) => {
    if (task.linkedScriptId !== scriptId) return task;
    const { linkedScriptId: _removed, ...rest } = task;
    const updated: CalendarPlanItem = {
      ...rest,
      updatedAt: nowIso,
    };
    changedCalendarTasks.push(updated);
    return updated;
  });

  const changedProductionBoards: ProductionBoard[] = [];
  const nextProductionBoards = productionBoards.map((board) => {
    if (board.linkedScriptId !== scriptId) return board;
    const { linkedScriptId: _removed, ...rest } = board;
    const updated: ProductionBoard = {
      ...rest,
      updatedAt: nowIso,
    };
    changedProductionBoards.push(updated);
    return updated;
  });

  return {
    calendarTasks: nextCalendarTasks,
    changedCalendarTasks,
    productionBoards: nextProductionBoards,
    changedProductionBoards,
  };
}

export interface NoteDeleteCascadeResult {
  calendarTasks: CalendarPlanItem[];
  changedCalendarTasks: CalendarPlanItem[];
}

/**
 * Detaches any calendar task reference to a deleted note ID so no dead links remain.
 */
export function reconcileNoteDeleteCascade(
  noteId: string,
  calendarTasks: CalendarPlanItem[]
): NoteDeleteCascadeResult {
  if (!noteId) {
    return { calendarTasks, changedCalendarTasks: [] };
  }
  const nowIso = new Date().toISOString();
  const changedCalendarTasks: CalendarPlanItem[] = [];
  const nextCalendarTasks = calendarTasks.map((task) => {
    const anyTask = task as CalendarPlanItem & { linkedNoteId?: string };
    if (anyTask.linkedNoteId !== noteId) return task;
    const { linkedNoteId: _removed, ...rest } = anyTask;
    const updated: CalendarPlanItem = {
      ...rest,
      updatedAt: nowIso,
    };
    changedCalendarTasks.push(updated);
    return updated;
  });
  return {
    calendarTasks: nextCalendarTasks,
    changedCalendarTasks,
  };
}

/**
 * Detects whether an assistant reply contains script/hook copy that the user
 * might want to explicitly save as a new Script Studio draft via a UI button.
 */
export function extractDraftableScriptFromReply(
  replyText: string
): { title: string; content: string } | null {
  const clean = String(replyText || '').trim();
  if (clean.length < 40) return null;
  const looksLikeScriptOrHook =
    /\b(?:hook|cta|beat\s*\d|0-\d+s|spoken|voiceover|on-screen|opening\s+line|script)\b/i.test(
      clean
    );
  if (!looksLikeScriptOrHook) return null;
  const firstLine = clean
    .split('\n')
    .map((line) => line.replace(/^[#*\-\s>]+/, '').trim())
    .find((line) => line.length >= 6);
  const title = (firstLine || 'AI Agent Script Draft')
    .replace(/\*+/g, '')
    .replace(/^(?:hook|title|script|draft)\s*:\s*/i, '')
    .trim()
    .slice(0, 72);
  return {
    title: title || 'AI Agent Script Draft',
    content: clean,
  };
}
