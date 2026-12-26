import type { CalendarPlanItem, ProductionBoard, ScriptBlueprint } from '../types/script.ts';

export type ScriptWriteIntentMode = 'read_only' | 'create_new' | 'update_existing';

export interface ScriptWriteIntentClassification {
  mode: ScriptWriteIntentMode;
  matchedScript?: { id: string; title: string };
  reason: string;
}

const EXPLICIT_NO_WRITE_RE =
  /(?<![\p{L}\p{N}])(?:(?:do\s+not|don'?t|never|without|no|stop)\s+(?:create|save|write|modify|edit|update|overwrite|touch|mutate|add|store|persist)|(?:in\s+chat\s+only|chat\s+only|reply\s+only|read[- ]?only|just\s+in\s+chat|keep\s+it\s+in\s+chat)|(?:nicht\s+(?:speichern|erstellen|überschreiben|ändern)|nur\s+im\s+chat)|(?:nu\s+(?:salva|crea|modifica|suprascrie)|doar\s+în\s+chat)|(?:no\s+(?:guardes|crees|modifiques|sobrescribas)|solo\s+en\s+el\s+chat)|(?:ne\s+(?:sauvegarde|crée|modifie)\s+pas|uniquement\s+dans\s+le\s+chat)|(?:non\s+(?:salvare|creare|modificare)|solo\s+in\s+chat)|(?:não\s+(?:salve|crie|modifique)|apenas\s+no\s+chat)|(?:не\s+(?:сохраняй|создавай|меняй|перезаписывай|редактируй)|только\s+в\s+чате))(?![\p{L}\p{N}])/iu;

const EXPLICIT_EDIT_VERB_RE =
  /(?<![\p{L}\p{N}])(?:update|edit|modify|rewrite|revise|change|replace|shorten|tighten|polish|tweak|fix|overwrite|append\s+to|swap|aktualisiere|bearbeite|ändere|schreib\s+um|kürze|actualizează|editează|rescrie|scurtează|actualiza|edita|reescribe|acorta|mets\s+à\s+jour|modifie|réécris|raccourcis|aggiorna|modifica|riscrivi|accorcia|atualize|edite|reescreva|encurte|обнови|отредактируй|измени|перепиши|сократи|доработай|исправь)(?![\p{L}\p{N}])/iu;

const EXPLICIT_CREATE_SCRIPT_RE =
  /(?<![\p{L}\p{N}])(?:(?:create|save|add|make|generate|build|put|store|turn\s+(?:this|that|it|my(?:\s+\S+){1,6}?)\s+into)\s+(?:a\s+|an\s+|me\s+a\s+|this\s+as\s+a\s+|it\s+as\s+a\s+)?(?:new\s+|fresh\s+|full\s+|complete\s+|(?:\d+s\s+))?(?:script|draft|episode)(?:\s+in\s+(?:script\s+)?studio|\s+to\s+(?:script\s+)?studio|\s+draft)?|script\s+studio|save\s+(?:this|it|that)\s+(?:to|in)\s+(?:my\s+)?scripts?|new\s+script\s+draft|create_script|(?:erstelle|speichere|schreib(?:e)?)\s+(?:ein(?:en)?\s+)?(?:neues?\s+|fertiges?\s+)?(?:skript|entwurf)|(?:creează|salvează)\s+(?:un\s+)?(?:script|draft)\s*(?:nou)?|(?:crea|guarda)\s+(?:un\s+)?(?:guion|borrador)\s*(?:nuevo)?|(?:crée|enregistre)\s+(?:un\s+)?(?:nouveau\s+)?(?:script|brouillon)|(?:crea|salva)\s+(?:un\s+)?(?:nuovo\s+)?(?:script|bozza)|(?:crie|salve)\s+(?:um\s+)?(?:novo\s+)?(?:roteiro|rascunho)|(?:создай|сохрани|добавь|сделай|напиши)\s+(?:новый\s+|отдельный\s+)?(?:сценарий|черновик|скрипт)(?:\s+в\s+(?:студи\p{L}*|проект\p{L}*))?)(?![\p{L}\p{N}])/iu;

const CONVERSATIONAL_DRAFT_RE =
  /(?<![\p{L}\p{N}])(?:hook|hooks|cta|ctas|opener|openers|angle|angles|idea|ideas|brainstorm|outline|caption|captions|options|variants|pitch|concept|concepts|line|lines|ideen|einstiege|idei|cârlige|ganchos|accroches|idées|idee|ideias|хук\p{L}*|иде\p{L}*|вариант\p{L}*|заголовк\p{L}*)(?![\p{L}\p{N}])/iu;

function normalizeTextForMatch(raw: string): string {
  return String(raw || '')
    .toLowerCase()
    .replace(/["'`“”‘’«»„]/g, ' ')
    .replace(/[^\p{L}\p{N}\s-]/gu, ' ')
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
    const mentionsScriptOrStudio =
      /(?<![\p{L}\p{N}])(?:script|episode|script\s+studio|new\s+draft|save\s+(?:this|it|that)\s+as\s+a\s+(?:new\s+)?draft|skript|skriptentwurf|guion|borrador|brouillon|roteiro|rascunho|сценарий|скрипт|черновик|студи\p{L}*|проект\p{L}*)(?![\p{L}\p{N}])/iu.test(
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

const NON_SCRIPT_PREFERENCE_OR_BOUNDARY_RE =
  /(?:save to brain|creator brain|taboo word|never use the word|i can(?:'|’)t (?:directly )?(?:post|publish|upload|dm|message|click|access)|cannot (?:directly )?(?:post|publish|upload|dm|message|click|access)|ich kann (?:nicht )?(?:direkt )?(?:posten|veröffentlichen)|nu pot (?:posta|publica)|no puedo (?:publicar|subir)|je ne peux pas (?:publier|poster)|non posso (?:pubblicare|postare)|não posso (?:publicar|postar)|я не могу (?:напрямую )?(?:опубликовать|выложить|постить))/iu;

/**
 * Detects whether an assistant reply contains an actual structured script draft
 * (never preference proposals, boundary refusals, or conversational mentions of "hook"/"script").
 */
export function extractDraftableScriptFromReply(
  replyText: string
): { title: string; content: string } | null {
  const clean = String(replyText || '').trim();
  if (clean.length < 80) return null;
  if (NON_SCRIPT_PREFERENCE_OR_BOUNDARY_RE.test(clean)) return null;

  // Must contain actual multi-beat / structured script markers (e.g. Beat 1/2, timecodes, or spoken+visual section structure)
  const beatOrTimecodeHits =
    clean.match(
      /(?:^|\n)\s*(?:#{1,4}\s*)?(?:\*\*)?(?:beat\s*\d+|section\s*\d+|scene\s*\d+|shot\s*\d+|бит\s*\d+|сцена\s*\d+|0:\d{2}\s*[-–—]\s*0?:\d{2}|\d{1,2}\s*[-–—]\s*\d{1,2}\s*s\b|hook\s*[:(—-]|cta\s*[:(—-]|spoken\s*(?:line|script)?\s*:|voiceover\s*:|on-?screen\s*text\s*:|visual(?:\s*cue)?\s*:|хук\s*[:(—-]|озвучка\s*:|речь\s*:)/giu
    ) || [];

  const hasStructuredBeats = beatOrTimecodeHits.length >= 2;
  if (!hasStructuredBeats) return null;

  const firstLine = clean
    .split('\n')
    .map((line) => line.replace(/^[#*\-\s>]+/, '').trim())
    .find((line) => line.length >= 6);
  const title = (firstLine || 'AI Agent Script Draft')
    .replace(/\*+/g, '')
    .replace(/^(?:hook|title|script|draft|titel|titlu|título|titre|titolo|хук|заголовок|сценарий|черновик)\s*:\s*/iu, '')
    .trim()
    .slice(0, 72);
  return {
    title: title || 'AI Agent Script Draft',
    content: clean,
  };
}
