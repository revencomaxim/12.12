import type { InstagramDailySnapshot, InstagramPulseAnalysis } from './instagramPulseUtils.ts';
import type { CreatorProfile } from './onboardingUtils.ts';
import { buildProfileStorageKey, getActiveStorageScope } from './scopedStorage.ts';
import { foldForMatch } from './textFoldUtils.ts';

export type CreatorMemoryCategory = 'provenPatterns' | 'avoidList' | 'activeContext';
export type CreatorMemorySource =
  | 'bright_data'
  | 'user'
  | 'flop_feedback'
  | 'settings'
  | 'dm_taste_dna';
export type AgentMemoryUiGroup =
  | 'creative_style'
  | 'visual_taste_dna'
  | 'workflow_gear'
  | 'active_projects'
  | 'rules_preferences';

export interface CreatorMemoryRule {
  id: string;
  category: CreatorMemoryCategory;
  memoryGroup?: AgentMemoryUiGroup;
  text: string;
  pinned?: boolean;
  source?: CreatorMemorySource;
  priority?: number;
  updatedAtIso?: string;
}

export interface CreatorMemoryStore {
  provenPatterns: CreatorMemoryRule[];
  avoidList: CreatorMemoryRule[];
  activeContext: CreatorMemoryRule[];
  version: number;
  updatedAtIso: string;
}

export interface CreatorMemorySignalInput {
  category: CreatorMemoryCategory;
  memoryGroup?: AgentMemoryUiGroup;
  text: string;
  source?: CreatorMemorySource;
  pinned?: boolean;
  priority?: number;
}

export const MAX_CREATOR_MEMORY_RULES = 20;
export const MAX_CREATOR_MEMORY_WORDS = 400;
export const CREATOR_MEMORY_HEADER = 'X-Creator-Memory';
export const CREATOR_MEMORY_STORAGE_KEY = 'youtumax_creator_memory_v1';

const VALID_CATEGORIES = new Set<CreatorMemoryCategory>([
  'provenPatterns',
  'avoidList',
  'activeContext',
]);

const VALID_SOURCES = new Set<CreatorMemorySource>([
  'bright_data',
  'user',
  'flop_feedback',
  'settings',
  'dm_taste_dna',
]);

function countWords(text: string): number {
  const trimmed = String(text || '').trim();
  if (!trimmed) return 0;
  return trimmed.split(/\s+/).filter(Boolean).length;
}

function normalizeRuleText(raw: unknown): string {
  if (typeof raw !== 'string') return '';
  return raw
    .replace(/\s+/g, ' ')
    .replace(/^[-*•]\s+/, '')
    .trim()
    .slice(0, 180);
}

function normalizeTextKey(text: string): string {
  return foldForMatch(text)
    .toLowerCase()
    .replace(/[^\p{L}\p{N}\s]/gu, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function tokenizeRuleWords(text: string): Set<string> {
  const stopWords = new Set([
    'a',
    'an',
    'the',
    'to',
    'for',
    'of',
    'and',
    'or',
    'in',
    'on',
    'with',
    'that',
    'this',
    'is',
    'are',
    'be',
    'your',
    'my',
    'our',
    'use',
    'keep',
    'make',
  ]);
  const tokens = normalizeTextKey(text)
    .split(' ')
    .filter((w) => w.length >= 3 && !stopWords.has(w));
  return new Set(tokens);
}

function computeTokenJaccard(a: string, b: string): number {
  const setA = tokenizeRuleWords(a);
  const setB = tokenizeRuleWords(b);
  if (setA.size === 0 || setB.size === 0) return 0;
  let intersection = 0;
  for (const w of setA) {
    if (setB.has(w)) intersection += 1;
  }
  const union = setA.size + setB.size - intersection;
  return union > 0 ? intersection / union : 0;
}

function trimToWordBudget(text: string, maxWords: number): string {
  const words = text.trim().split(/\s+/).filter(Boolean);
  if (words.length <= maxWords) return text.trim();
  if (maxWords < 4) return '';
  return words.slice(0, maxWords).join(' ').trim();
}

export function createEmptyCreatorMemoryStore(nowIso = new Date().toISOString()): CreatorMemoryStore {
  return {
    provenPatterns: [],
    avoidList: [],
    activeContext: [],
    version: 1,
    updatedAtIso: nowIso,
  };
}

export function countCreatorMemoryRules(store: CreatorMemoryStore | null | undefined): number {
  if (!store) return 0;
  return (
    (store.provenPatterns?.length || 0) +
    (store.avoidList?.length || 0) +
    (store.activeContext?.length || 0)
  );
}

export function countCreatorMemoryWords(store: CreatorMemoryStore | null | undefined): number {
  if (!store) return 0;
  const all = [
    ...(store.provenPatterns || []),
    ...(store.avoidList || []),
    ...(store.activeContext || []),
  ];
  return all.reduce((sum, rule) => sum + countWords(rule.text), 0);
}

function sanitizeRuleEntry(
  raw: unknown,
  fallbackCategory: CreatorMemoryCategory,
  idx: number,
  nowIso: string
): CreatorMemoryRule | null {
  if (typeof raw === 'string') {
    const text = normalizeRuleText(raw);
    if (!text) return null;
    return {
      id: `cm-${fallbackCategory}-${idx + 1}`,
      category: fallbackCategory,
      text,
      pinned: false,
      source: 'user',
      priority: 50,
      updatedAtIso: nowIso,
    };
  }
  if (!raw || typeof raw !== 'object') return null;
  const obj = raw as Record<string, unknown>;
  const text = normalizeRuleText(obj.text);
  if (!text) return null;
  const category = VALID_CATEGORIES.has(obj.category as CreatorMemoryCategory)
    ? (obj.category as CreatorMemoryCategory)
    : fallbackCategory;
  const source = VALID_SOURCES.has(obj.source as CreatorMemorySource)
    ? (obj.source as CreatorMemorySource)
    : 'user';
  const rawPriority = Number(obj.priority);
  const priority = Number.isFinite(rawPriority)
    ? Math.max(1, Math.min(100, Math.round(rawPriority)))
    : obj.pinned
      ? 90
      : 50;
  const id =
    typeof obj.id === 'string' && obj.id.trim()
      ? obj.id.trim().slice(0, 64)
      : `cm-${category}-${idx + 1}-${Math.abs(normalizeTextKey(text).length * 31)}`;

  const validUiGroups = new Set<AgentMemoryUiGroup>([
    'creative_style',
    'visual_taste_dna',
    'workflow_gear',
    'active_projects',
    'rules_preferences',
  ]);
  const memoryGroup = validUiGroups.has(obj.memoryGroup as AgentMemoryUiGroup)
    ? (obj.memoryGroup as AgentMemoryUiGroup)
    : source === 'dm_taste_dna'
      ? 'visual_taste_dna'
      : undefined;

  return {
    id,
    category,
    ...(memoryGroup ? { memoryGroup } : {}),
    text,
    pinned: Boolean(obj.pinned),
    source,
    priority,
    updatedAtIso:
      typeof obj.updatedAtIso === 'string' && obj.updatedAtIso.trim()
        ? obj.updatedAtIso.slice(0, 64)
        : nowIso,
  };
}

/**
 * Normalizes, deduplicates, and strictly enforces the <= 20 rule cap and <= 400 word cap,
 * keeping pinned rules and highest-priority items first.
 */
export function sanitizeCreatorMemoryStore(raw: unknown): CreatorMemoryStore {
  const nowIso = new Date().toISOString();
  if (!raw || typeof raw !== 'object') {
    return createEmptyCreatorMemoryStore(nowIso);
  }
  const obj = raw as Record<string, unknown>;
  const rawProven = Array.isArray(obj.provenPatterns) ? obj.provenPatterns : [];
  const rawAvoid = Array.isArray(obj.avoidList) ? obj.avoidList : [];
  const rawContext = Array.isArray(obj.activeContext) ? obj.activeContext : [];

  const collected: CreatorMemoryRule[] = [];
  rawProven.forEach((item, i) => {
    const r = sanitizeRuleEntry(item, 'provenPatterns', i, nowIso);
    if (r) collected.push(r);
  });
  rawAvoid.forEach((item, i) => {
    const r = sanitizeRuleEntry(item, 'avoidList', i, nowIso);
    if (r) collected.push(r);
  });
  rawContext.forEach((item, i) => {
    const r = sanitizeRuleEntry(item, 'activeContext', i, nowIso);
    if (r) collected.push(r);
  });

  // Deduplicate by normalized text key, preferring pinned + higher priority
  const byKey = new Map<string, CreatorMemoryRule>();
  for (const rule of collected) {
    const key = `${rule.category}::${normalizeTextKey(rule.text)}`;
    const existing = byKey.get(key);
    if (!existing) {
      byKey.set(key, rule);
      continue;
    }
    const existingScore = (existing.pinned ? 1000 : 0) + (existing.priority ?? 50);
    const nextScore = (rule.pinned ? 1000 : 0) + (rule.priority ?? 50);
    if (nextScore >= existingScore) {
      byKey.set(key, {
        ...rule,
        pinned: Boolean(existing.pinned || rule.pinned),
      });
    }
  }

  // Sort for pruning priority: pinned -> priority -> recency
  const ranked = Array.from(byKey.values()).sort((a, b) => {
    if (Boolean(a.pinned) !== Boolean(b.pinned)) return a.pinned ? -1 : 1;
    const pDiff = (b.priority ?? 50) - (a.priority ?? 50);
    if (pDiff !== 0) return pDiff;
    return String(b.updatedAtIso || '').localeCompare(String(a.updatedAtIso || ''));
  });

  const accepted: CreatorMemoryRule[] = [];
  let remainingWords = MAX_CREATOR_MEMORY_WORDS;

  for (const item of ranked) {
    if (accepted.length >= MAX_CREATOR_MEMORY_RULES) break;
    const words = countWords(item.text);
    if (words === 0) continue;
    if (words <= remainingWords) {
      accepted.push(item);
      remainingWords -= words;
    } else if (item.pinned && remainingWords >= 6) {
      const shortened = trimToWordBudget(item.text, remainingWords);
      if (shortened) {
        accepted.push({ ...item, text: shortened });
        remainingWords = 0;
      }
    }
  }

  const version =
    typeof obj.version === 'number' && Number.isFinite(obj.version) && obj.version >= 1
      ? Math.round(obj.version)
      : 1;

  return {
    provenPatterns: accepted.filter((r) => r.category === 'provenPatterns'),
    avoidList: accepted.filter((r) => r.category === 'avoidList'),
    activeContext: accepted.filter((r) => r.category === 'activeContext'),
    version,
    updatedAtIso:
      typeof obj.updatedAtIso === 'string' && obj.updatedAtIso.trim()
        ? obj.updatedAtIso.slice(0, 64)
        : nowIso,
  };
}

/**
 * Formats Creator Brain Memory as a deterministic, cache-hot static prefix block.
 * NEVER includes volatile timestamps or random rule IDs so Gemini implicit prefix caching stays active.
 * STRICT ISOLATION GUARANTEE: Returns `''` when `options?.mode === 'discovery'` so Visual Taste DNA
 * and Creator Memory remain 100% excluded during Discovery mode.
 */
export function formatCreatorMemoryPrefixBlock(
  memory: CreatorMemoryStore | null | undefined,
  options?: {
    mode?: 'discovery' | 'workspace';
  }
): string {
  if (options?.mode === 'discovery') return '';
  if (!memory) return '';
  const safe = sanitizeCreatorMemoryStore(memory);
  const total = countCreatorMemoryRules(safe);
  if (total === 0) return '';

  const lines: string[] = [
    '=== CREATOR BRAIN MEMORY (PERSISTENT CREATOR PATTERNS & CONTEXT) ===',
  ];

  const isVisualTasteRule = (r: CreatorMemoryRule) =>
    r.memoryGroup === 'visual_taste_dna' || r.source === 'dm_taste_dna';

  const visualTasteRules = [
    ...safe.provenPatterns.filter(isVisualTasteRule),
    ...safe.activeContext.filter(isVisualTasteRule),
  ];
  const standardProven = safe.provenPatterns.filter((r) => !isVisualTasteRule(r));
  const standardActive = safe.activeContext.filter((r) => !isVisualTasteRule(r));

  if (standardProven.length > 0) {
    lines.push('Proven Patterns (Double Down):');
    for (const rule of standardProven) {
      lines.push(`- ${rule.text}`);
    }
  }

  if (visualTasteRules.length > 0) {
    lines.push('Visual Taste DNA (Distilled from DM Reels):');
    for (const rule of visualTasteRules) {
      lines.push(`- ${rule.text}`);
    }
  }

  if (safe.avoidList.length > 0) {
    lines.push('Avoid List (Never Repeat):');
    for (const rule of safe.avoidList) {
      lines.push(`- ${rule.text}`);
    }
  }

  if (standardActive.length > 0) {
    lines.push('Active Context (Camera Gear, Pillars & Current Goal):');
    for (const rule of standardActive) {
      lines.push(`- ${rule.text}`);
    }
  }

  lines.push('=== END CREATOR BRAIN MEMORY ===');
  return lines.join('\n');
}

function fnv1a64Hex(input: string): string {
  let h1 = 0x811c9dc5;
  let h2 = 0x9e3779b9;
  for (let i = 0; i < input.length; i++) {
    const code = input.charCodeAt(i);
    h1 ^= code;
    h1 = Math.imul(h1, 0x01000193);
    h2 ^= code ^ ((i + 1) & 0xff);
    h2 = Math.imul(h2, 0x85ebca6b);
  }
  const part1 = (h1 >>> 0).toString(16).padStart(8, '0');
  const part2 = (h2 >>> 0).toString(16).padStart(8, '0');
  return `${part1}${part2}`;
}

export function buildCreatorMemoryCacheSignature(
  memory: CreatorMemoryStore | null | undefined
): string {
  if (!memory) return 'cm:empty';
  const safe = sanitizeCreatorMemoryStore(memory);
  const count = countCreatorMemoryRules(safe);
  if (count === 0) return 'cm:empty';
  const entries = [
    ...safe.provenPatterns.map((r) => `p:${normalizeTextKey(r.text)}`),
    ...safe.avoidList.map((r) => `a:${normalizeTextKey(r.text)}`),
    ...safe.activeContext.map((r) => `c:${normalizeTextKey(r.text)}`),
  ].sort();
  const hashHex = fnv1a64Hex(entries.join('\n'));
  return `cm:v${safe.version}:${count}:${hashHex}`;
}

const OPPOSITE_DIRECTIVE_PAIRS: ReadonlyArray<[RegExp, RegExp]> = [
  [
    /(?<![\p{L}\p{N}])(?:always|use|include|start\s+with|open\s+with|keep|prefer|shoot|immer|nutze\p{L}*|verwende\p{L}*|behalte|bevorzuge\p{L}*|intotdeauna|mereu|foloseste|pastreaza|siempre|usa|utiliza|incluye|manten|prefiero|toujours|utilise|inclus|garde|prefere|sempre|includi|mantieni|preferisco|inclua|mantenha|prefiro|всегда|используй|включай|начинай\s+с|сохраняй|предпочитаю)(?![\p{L}\p{N}])/iu,
    /(?<![\p{L}\p{N}])(?:never|avoid|no|stop|skip|ban|drop|cut\s+out|do\s+not|don't|nie|niemals|vermeide\p{L}*|kein[e]?|stopp|hor\s+auf|niciodata|evita|fara|nu\s+folosi|opreste|nunca|jamas|sin|deja\s+de|no\s+uses|jamais|evite|sans|arrete|ne\s+pas\s+utiliser|mai|senza|smetti|non\s+usare|sem|pare\s+de|nao\s+use|никогда|избегай|без|не\s+используй|перестань|убери|исключи)(?![\p{L}\p{N}])/iu,
  ],
  [
    /(?<![\p{L}\p{N}])(?:fast|quick|rapid|short|punchy|tight|under\s+\d+s|schnell\p{L}*|kurz\p{L}*|knackig\p{L}*|scurt\p{L}*|rapid[oa]?s?|cort[oa]s?|rapides?|court[es]?|veloc[ei]|brev[ei]|curt[oa]s?|быстр\p{L}*|коротк\p{L}*|динамичн\p{L}*)(?![\p{L}\p{N}])/iu,
    /(?<![\p{L}\p{N}])(?:slow|long|unhurried|cinematic\s+pause|extended|langsam\p{L}*|lang[es]?|lent[oa]?s?|lung[oa]?|larg[oa]s?|long[oa]?s?|медленн\p{L}*|длинн\p{L}*|неспешн\p{L}*)(?![\p{L}\p{N}])/iu,
  ],
  [
    /(?<![\p{L}\p{N}])(?:text\s+overlay|captions?\s+on\s+screen|on-screen\s+text|texteinblendung|untertitel|text\s+pe\s+ecran|subtitrari|texto\s+en\s+pantalla|subtitulos|texte\s+a\s+l'ecran|sous-titres|testo\s+su\s+schermo|sottotitoli|texto\s+na\s+tela|legendas|текст\s+на\s+экране|субтитр\p{L}*)(?![\p{L}\p{N}])/iu,
    /(?<![\p{L}\p{N}])(?:no\s+text|clean\s+frame|zero\s+captions|no\s+overlays|kein\s+text|ohne\s+untertitel|fara\s+text|fara\s+subtitrari|sin\s+texto|sin\s+subtitulos|sans\s+texte|pas\s+de\s+texte|senza\s+testo|sem\s+texto|без\s+текста|без\s+субтитров)(?![\p{L}\p{N}])/iu,
  ],
  [
    /(?<![\p{L}\p{N}])(?:music|soundtrack|beat\s+drop|musik|muzica|musica|musique|музык\p{L}*|саундтрек\p{L}*)(?![\p{L}\p{N}])/iu,
    /(?<![\p{L}\p{N}])(?:no\s+music|raw\s+audio\s+only|silent|no\s+soundtrack|keine\s+musik|ohne\s+musik|fara\s+muzica|sin\s+musica|sans\s+musique|senza\s+musica|sem\s+musica|без\s+музыки)(?![\p{L}\p{N}])/iu,
  ],
  [
    /(?<![\p{L}\p{N}])(?:talking\s+head|face\s+to\s+camera|selfie|direkt\s+in\s+die\s+kamera|vorbit\s+la\s+camera|frente\s+a\s+camara|face\s+camera|faccia\s+in\s+camera|falando\s+para\s+a\s+camera|говорящ\p{L}*\s+голов\p{L}*|в\s+камеру)(?![\p{L}\p{N}])/iu,
    /(?<![\p{L}\p{N}])(?:faceless|b-roll\s+only|no\s+talking\s+head|ohne\s+gesicht|nur\s+b-roll|fara\s+fata|sin\s+rostro|sans\s+visage|senza\s+volto|sem\s+rosto|без\s+лица|только\s+b-?roll|без\s+говорящей\s+головы)(?![\p{L}\p{N}])/iu,
  ],
];

const SUBJECT_ANCHOR_PATTERNS: ReadonlyArray<RegExp> = [
  /(?<![\p{L}\p{N}])(?:emojis?|эмодзи|смайлик\p{L}*)(?![\p{L}\p{N}])/iu,
  /(?<![\p{L}\p{N}])(?:hashtags?|хэштег\p{L}*|хештег\p{L}*)(?![\p{L}\p{N}])/iu,
  /(?<![\p{L}\p{N}])(?:moody|b-?roll|перебивк\p{L}*)(?![\p{L}\p{N}])/iu,
  /(?<![\p{L}\p{N}])(?:talking[- ]?head|selfie|говорящ\p{L}*\s+голов\p{L}*|селфи)(?![\p{L}\p{N}])/iu,
  /(?<![\p{L}\p{N}])(?:camera|kamera|camara|камер\p{L}*|gear|phone|iphone|sony|fx3|canon|gimbal|tripod|штатив|объектив|микрофон)(?![\p{L}\p{N}])/iu,
  /(?<![\p{L}\p{N}])(?:pacing|cuts?|schnitte?|cortes?|coupes?|tagli|seconds?|wpm|tempo|ritm|ritmo|rythme|темп|ритм|секунд\p{L}*|монтаж|нарезк\p{L}*)(?![\p{L}\p{N}])/iu,
  /(?<![\p{L}\p{N}])(?:hooks?|intro|opener|einstieg|carlig\p{L}*|ganchos?|accroches?|хук\p{L}*|зацепк\p{L}*|вступлен\p{L}*)(?![\p{L}\p{N}])/iu,
  /(?<![\p{L}\p{N}])(?:cta|comment|save|kommentar|comentariu|comentario|commentaire|commento|призыв|комментар\p{L}*|сохран\p{L}*)(?![\p{L}\p{N}])/iu,
  /(?<![\p{L}\p{N}])(?:music|musik|muzica|musica|musique|музык\p{L}*|voiceover|озвучк\p{L}*|audio|аудио)(?![\p{L}\p{N}])/iu,
  /(?<![\p{L}\p{N}])(?:captions?|on[- ]?screen|text\s+overlay|texteinblendung|untertitel|text\s+pe\s+ecran|subtitrari|texto\s+en\s+pantalla|subtitulos|texte\s+a\s+l'ecran|sous-titres|testo\s+su\s+schermo|sottotitoli|texto\s+na\s+tela|legendas|текст\s+на\s+экране|субтитр\p{L}*|титр\p{L}*)(?![\p{L}\p{N}])/iu,
  /(?<![\p{L}\p{N}])(?:primary\s+goal|current\s+goal|focus\s+goal|hauptziel|obiectiv\s+principal|objetivo\s+principal|objectif\s+principal|obiettivo\s+principale|главн\p{L}*\s+цел\p{L}*)(?![\p{L}\p{N}])/iu,
  /(?<![\p{L}\p{N}])(?:primary\s+pillars?|content\s+pillars?|content-saulen|piloni\s+de\s+continut|pilares\s+de\s+contenido|piliers\s+de\s+contenu|pilastri\s+di\s+contenuto|pilares\s+de\s+conteudo|столпы\s+контента|рубрик\p{L}*)(?![\p{L}\p{N}])/iu,
];

function detectSharedTopic(aText: string, bText: string): boolean {
  const aFold = foldForMatch(aText);
  const bFold = foldForMatch(bText);
  for (const pattern of SUBJECT_ANCHOR_PATTERNS) {
    if (pattern.test(aFold) && pattern.test(bFold)) {
      return true;
    }
  }
  const tokensA = tokenizeRuleWords(aFold);
  const tokensB = tokenizeRuleWords(bFold);
  const directiveStrip = new Set([
    'always',
    'never',
    'avoid',
    'stop',
    'start',
    'include',
    'exclude',
    'prefer',
    'only',
    'without',
    'more',
    'less',
    'dont',
    'immer',
    'niemals',
    'vermeide',
    'kein',
    'keine',
    'ohne',
    'nutze',
    'nutzen',
    'verwende',
    'bevorzuge',
    'bevorzugen',
    'mereu',
    'intotdeauna',
    'niciodata',
    'evita',
    'fara',
    'foloseste',
    'siempre',
    'nunca',
    'sin',
    'usa',
    'utiliza',
    'toujours',
    'jamais',
    'evite',
    'sans',
    'utilise',
    'sempre',
    'mai',
    'senza',
    'sem',
    'всегда',
    'никогда',
    'избегай',
    'без',
    'используй',
    'использовать',
    'перестань',
    'убери',
  ]);
  const coreA = new Set([...tokensA].filter((t) => !directiveStrip.has(t)));
  const coreB = new Set([...tokensB].filter((t) => !directiveStrip.has(t)));
  let overlap = 0;
  for (const w of coreA) {
    if (coreB.has(w)) overlap += 1;
  }
  if (overlap >= 2) return true;
  if (overlap >= 1 && Math.min(coreA.size, coreB.size) <= 2) return true;
  return false;
}

/**
 * Detects whether two Creator Memory rules express conflicting preferences or directives
 * about the same subject (e.g., "Always use emojis" vs "Never use emojis", or switching
 * Active Camera Gear / Primary Goal / cross-category Avoid vs Proven conflict).
 */
export function rulesAreConflicting(
  existingRule: Pick<CreatorMemoryRule, 'category' | 'text'>,
  incomingRule: Pick<CreatorMemoryRule, 'category' | 'text'>
): boolean {
  const a = existingRule.text;
  const b = incomingRule.text;
  if (!a || !b) return false;

  const aFold = foldForMatch(a);
  const bFold = foldForMatch(b);

  // Same singleton activeContext prefix (e.g. "Camera Gear:", "Primary Goal:", "Content Pillars:")
  if (existingRule.category === 'activeContext' && incomingRule.category === 'activeContext') {
    const prefixA = aFold.split(':')[0]?.trim().toLowerCase();
    const prefixB = bFold.split(':')[0]?.trim().toLowerCase();
    if (
      prefixA &&
      prefixA === prefixB &&
      a.includes(':') &&
      b.includes(':') &&
      prefixA.length <= 28
    ) {
      return true;
    }
  }

  if (!detectSharedTopic(aFold, bFold)) {
    return false;
  }

  // Cross-category conflict between provenPatterns and avoidList on the same topic
  if (
    (existingRule.category === 'provenPatterns' && incomingRule.category === 'avoidList') ||
    (existingRule.category === 'avoidList' && incomingRule.category === 'provenPatterns')
  ) {
    return true;
  }

  for (const [posRe, negRe] of OPPOSITE_DIRECTIVE_PAIRS) {
    if ((posRe.test(aFold) && negRe.test(bFold)) || (negRe.test(aFold) && posRe.test(bFold))) {
      return true;
    }
  }

  return false;
}

/**
 * Deterministic Creator Memory merger & conflict resolver:
 * - Newer explicit user signals overwrite conflicting older rules (even across categories).
 * - Near-duplicate rules collapse into the stronger/newer rule.
 * - Pinned rules stay protected (unless directly contradicted by a newer explicit user rule).
 * - Enforces MAX_CREATOR_MEMORY_RULES (20) & MAX_CREATOR_MEMORY_WORDS (400).
 */
export function mergeCreatorMemoryDeterministic(params: {
  currentMemory: CreatorMemoryStore | null | undefined;
  newSignals: CreatorMemorySignalInput[];
  nowIso?: string;
}): CreatorMemoryStore {
  const nowIso = params.nowIso || new Date().toISOString();
  const base = sanitizeCreatorMemoryStore(params.currentMemory);
  let pool: CreatorMemoryRule[] = [
    ...base.provenPatterns,
    ...base.avoidList,
    ...base.activeContext,
  ];

  const validSignals = (params.newSignals || [])
    .map((sig, idx): CreatorMemoryRule | null => {
      const text = normalizeRuleText(sig.text);
      if (!text) return null;
      const category = VALID_CATEGORIES.has(sig.category) ? sig.category : 'provenPatterns';
      const source = VALID_SOURCES.has(sig.source as CreatorMemorySource)
        ? (sig.source as CreatorMemorySource)
        : 'user';
      return {
        id: `cm-${category}-${Date.now()}-${idx + 1}`,
        category,
        ...(sig.memoryGroup ? { memoryGroup: sig.memoryGroup } : {}),
        text,
        pinned: Boolean(sig.pinned),
        source,
        priority:
          typeof sig.priority === 'number' && Number.isFinite(sig.priority)
            ? Math.max(1, Math.min(100, Math.round(sig.priority)))
            : source === 'user'
              ? 88
              : source === 'settings'
                ? 82
                : 70,
        updatedAtIso: nowIso,
      };
    })
    .filter((r): r is CreatorMemoryRule => Boolean(r));

  for (const incoming of validSignals) {
    const incomingKey = normalizeTextKey(incoming.text);
    const isExplicitUserPreference = incoming.source === 'user' || incoming.source === 'settings';

    pool = pool.filter((existing) => {
      const existingKey = normalizeTextKey(existing.text);
      // Remove duplicates or near-duplicates in the same category
      if (existing.category === incoming.category) {
        if (existingKey === incomingKey || computeTokenJaccard(existing.text, incoming.text) >= 0.72) {
          if (existing.pinned) {
            incoming.pinned = true;
          }
          return false;
        }
      }
      // Resolve contradictions: newer preference replaces older conflicting rule
      if (rulesAreConflicting(existing, incoming)) {
        if (!existing.pinned || isExplicitUserPreference) {
          return false;
        }
      }
      return true;
    });

    pool.push(incoming);
  }

  return sanitizeCreatorMemoryStore({
    provenPatterns: pool.filter((r) => r.category === 'provenPatterns'),
    avoidList: pool.filter((r) => r.category === 'avoidList'),
    activeContext: pool.filter((r) => r.category === 'activeContext'),
    version: (base.version || 1) + (validSignals.length > 0 ? 1 : 0),
    updatedAtIso: nowIso,
  });
}

/**
 * Distills winning & flop signals from Bright Data Instagram Daily Pulse data
 * so Creator Brain stays self-updating without bloating context.
 */
export function extractBrightDataSignalsForMemory(params: {
  snapshot: InstagramDailySnapshot | null | undefined;
  analysis: InstagramPulseAnalysis | null | undefined;
}): CreatorMemorySignalInput[] {
  const signals: CreatorMemorySignalInput[] = [];
  const posts = [...(params.snapshot?.recentPosts || [])].filter(
    (p) => typeof p.viewCount === 'number' && p.viewCount > 0
  );

  if (posts.length >= 2) {
    posts.sort((a, b) => (b.viewCount || 0) - (a.viewCount || 0));
    const topPost = posts[0];
    const bottomPost = posts[posts.length - 1];
    const topHook = String((topPost as any)?.hook || topPost?.caption || '').trim();
    const bottomHook = String((bottomPost as any)?.hook || bottomPost?.caption || '').trim();
    if (topPost && topHook) {
      signals.push({
        category: 'provenPatterns',
        source: 'bright_data',
        priority: 76,
        text: `Top Reel format (${Math.round(topPost.viewCount || 0).toLocaleString()} views): ${topHook.slice(0, 110)}`,
      });
    }
    if (
      bottomPost &&
      topPost &&
      (bottomPost.viewCount || 0) * 2.5 < (topPost.viewCount || 0) &&
      bottomHook
    ) {
      signals.push({
        category: 'avoidList',
        source: 'bright_data',
        priority: 65,
        text: `Underperformed vs top average (${Math.round(bottomPost.viewCount || 0).toLocaleString()} views): ${bottomHook.slice(0, 100)}`,
      });
    }
  }

  for (const pattern of (params.analysis?.weeklyPatterns || []).slice(0, 2)) {
    const cleaned = normalizeRuleText(pattern);
    if (cleaned.length >= 12) {
      signals.push({
        category: 'provenPatterns',
        source: 'bright_data',
        priority: 72,
        text: cleaned,
      });
    }
  }

  return signals.slice(0, 4);
}

/**
 * Keeps Creator Memory's Active Context aligned with saved Camera Gear, content pillars, and current goal.
 */
export function syncSettingsIntoCreatorMemory(params: {
  currentMemory: CreatorMemoryStore | null | undefined;
  creatorProfile?: CreatorProfile | null;
  cameraGear?: string;
}): CreatorMemoryStore {
  const signals: CreatorMemorySignalInput[] = [];
  const cleanGear = typeof params.cameraGear === 'string' ? params.cameraGear.trim() : '';
  if (cleanGear) {
    signals.push({
      category: 'activeContext',
      source: 'settings',
      priority: 85,
      text: `Camera Gear: ${cleanGear.slice(0, 140)}`,
    });
  }
  const pillars = [
    ...(params.creatorProfile?.niches || []),
    ...(params.creatorProfile?.aiContext?.selectedNiches || []),
  ]
    .map((p) => p.trim())
    .filter(Boolean);
  const uniquePillars = Array.from(new Set(pillars)).slice(0, 4);
  if (uniquePillars.length > 0) {
    signals.push({
      category: 'activeContext',
      source: 'settings',
      priority: 82,
      text: `Primary Pillars: ${uniquePillars.join(', ').slice(0, 140)}`,
    });
  } else if (params.creatorProfile?.niche?.trim()) {
    signals.push({
      category: 'activeContext',
      source: 'settings',
      priority: 82,
      text: `Primary Pillars: ${params.creatorProfile.niche.trim().slice(0, 140)}`,
    });
  }

  const goalLabel = params.creatorProfile?.aiContext?.primaryGoalLabel?.trim();
  const milestone = params.creatorProfile?.targetFollowersMilestone?.trim();
  if (goalLabel || milestone) {
    const combinedGoal = [goalLabel, milestone].filter(Boolean).join(' · ');
    signals.push({
      category: 'activeContext',
      source: 'settings',
      priority: 80,
      text: `Current Goal: ${combinedGoal.slice(0, 140)}`,
    });
  }

  if (signals.length === 0) {
    return sanitizeCreatorMemoryStore(params.currentMemory);
  }
  return mergeCreatorMemoryDeterministic({
    currentMemory: params.currentMemory,
    newSignals: signals,
  });
}

export function encodeCreatorMemoryHeader(memory: CreatorMemoryStore | null | undefined): string {
  if (!memory) return '';
  const safe = sanitizeCreatorMemoryStore(memory);
  if (countCreatorMemoryRules(safe) === 0) return '';
  try {
    // Strip volatile timestamps/IDs from wire header for compact deterministic prefix stability
    const compact = {
      v: safe.version || 1,
      p: safe.provenPatterns.map((r) => ({
        t: r.text,
        x: r.pinned ? 1 : 0,
        s: r.source || 'user',
        ...(r.memoryGroup ? { g: r.memoryGroup } : {}),
      })),
      a: safe.avoidList.map((r) => ({
        t: r.text,
        x: r.pinned ? 1 : 0,
        s: r.source || 'user',
        ...(r.memoryGroup ? { g: r.memoryGroup } : {}),
      })),
      c: safe.activeContext.map((r) => ({
        t: r.text,
        x: r.pinned ? 1 : 0,
        s: r.source || 'settings',
        ...(r.memoryGroup ? { g: r.memoryGroup } : {}),
      })),
    };
    const json = JSON.stringify(compact);
    if (typeof btoa === 'function') {
      const bytes = new TextEncoder().encode(json);
      let binary = '';
      for (let i = 0; i < bytes.length; i++) binary += String.fromCharCode(bytes[i]);
      return btoa(binary);
    }
    return Buffer.from(json, 'utf8').toString('base64');
  } catch {
    return '';
  }
}

export function decodeCreatorMemoryHeader(
  rawHeader: string | null | undefined
): CreatorMemoryStore | null {
  if (!rawHeader || typeof rawHeader !== 'string' || rawHeader.length > 16384) return null;
  try {
    const json =
      typeof Buffer !== 'undefined'
        ? Buffer.from(rawHeader, 'base64').toString('utf8')
        : new TextDecoder().decode(Uint8Array.from(atob(rawHeader), (c) => c.charCodeAt(0)));
    const parsed = JSON.parse(json) as {
      v?: number;
      p?: Array<{ t?: string; x?: number; s?: CreatorMemorySource; g?: AgentMemoryUiGroup }>;
      a?: Array<{ t?: string; x?: number; s?: CreatorMemorySource; g?: AgentMemoryUiGroup }>;
      c?: Array<{ t?: string; x?: number; s?: CreatorMemorySource; g?: AgentMemoryUiGroup }>;
    };
    if (!parsed || typeof parsed !== 'object') return null;
    const mapList = (
      arr:
        | Array<{ t?: string; x?: number; s?: CreatorMemorySource; g?: AgentMemoryUiGroup }>
        | undefined,
      category: CreatorMemoryCategory
    ): CreatorMemoryRule[] =>
      Array.isArray(arr)
        ? arr
            .filter((item) => typeof item?.t === 'string' && item.t.trim().length > 0)
            .map((item, idx) => ({
              id: `hdr-${category}-${idx + 1}`,
              category,
              ...(item.g ? { memoryGroup: item.g } : {}),
              text: String(item.t).trim(),
              pinned: item.x === 1,
              source: VALID_SOURCES.has(item.s as CreatorMemorySource) ? item.s : 'user',
              priority: item.x === 1 ? 90 : 60,
            }))
        : [];
    return sanitizeCreatorMemoryStore({
      provenPatterns: mapList(parsed.p, 'provenPatterns'),
      avoidList: mapList(parsed.a, 'avoidList'),
      activeContext: mapList(parsed.c, 'activeContext'),
      version: typeof parsed.v === 'number' ? parsed.v : 1,
    });
  } catch {
    return null;
  }
}

export function getCreatorMemoryStorageKey(
  userId?: string | null,
  profileId?: string | null
): string {
  const scope = getActiveStorageScope();
  const uid = userId !== undefined ? userId : scope.userId;
  const pid = profileId !== undefined ? profileId : scope.profileId;
  if (uid) {
    return buildProfileStorageKey(uid, pid, 'creator_memory');
  }
  return CREATOR_MEMORY_STORAGE_KEY;
}

export function loadStoredCreatorMemory(
  userId?: string | null,
  profileId?: string | null
): CreatorMemoryStore {
  try {
    if (typeof window === 'undefined') return createEmptyCreatorMemoryStore();
    const key = getCreatorMemoryStorageKey(userId, profileId);
    const raw = window.localStorage.getItem(key);
    if (!raw) return createEmptyCreatorMemoryStore();
    return sanitizeCreatorMemoryStore(JSON.parse(raw));
  } catch {
    return createEmptyCreatorMemoryStore();
  }
}

export function saveStoredCreatorMemory(
  memory: CreatorMemoryStore,
  userId?: string | null,
  profileId?: string | null
): void {
  try {
    if (typeof window === 'undefined') return;
    const key = getCreatorMemoryStorageKey(userId, profileId);
    const safe = sanitizeCreatorMemoryStore(memory);
    window.localStorage.setItem(key, JSON.stringify(safe));
  } catch {
    // ignore storage errors
  }
}

export function inferAgentMemoryUiGroup(rule: CreatorMemoryRule): AgentMemoryUiGroup {
  if (rule.memoryGroup) return rule.memoryGroup;
  if (rule.source === 'dm_taste_dna') return 'visual_taste_dna';
  const lower = foldForMatch(rule.text || '').toLowerCase();
  if (lower.startsWith('[visual taste dna]') || lower.startsWith('visual taste:')) {
    return 'visual_taste_dna';
  }
  if (rule.category === 'avoidList') return 'rules_preferences';
  if (rule.category === 'activeContext') {
    if (
      /(?<![\p{L}\p{N}])(camera\s+gear|camera|kamera|camara|камер\p{L}*|lens|objektiv|obiectiv|lente|objectif|объектив|mic|microphone|mikrofon|microfon|microfono|микрофон|lighting|beleuchtung|iluminare|iluminacion|eclairage|illuminazione|iluminacao|освещен\p{L}*|workflow|b-roll|editing|schnitt|editare|edicion|montage|montaggio|edicao|монтаж|davinci|premiere|capcut|lut|fps|wpm|aspect\s+ratio)(?![\p{L}\p{N}])/iu.test(
        lower
      )
    ) {
      return 'workflow_gear';
    }
    if (
      /(?<![\p{L}\p{N}])(project|projekt|proiect|proyecto|projet|progetto|projeto|проект\p{L}*|goal|ziel|obiectiv|objetivo|objectif|obiettivo|цел\p{L}*|milestone|series|serie|seria|сери\p{L}*|launching|launch|lansare|lanzamiento|lancement|lancio|lancamento|запуск|campaign|kampagne|campanie|campana|campagne|campagna|campanha|кампани\p{L}*|sprint|upcoming|episode|deliverable)(?![\p{L}\p{N}])/iu.test(
        lower
      )
    ) {
      return 'active_projects';
    }
    return 'workflow_gear';
  }
  if (
    /(?<![\p{L}\p{N}])(always|never|rule|prefer|format|keep\s+under|duration|max|no\s+dialogue|immer|niemals|regel|bevorzuge|dauer|mereu|niciodata|regula|durata|siempre|nunca|regla|prefiero|duracion|toujours|jamais|regle|prefere|duree|sempre|mai|regola|regra|duracao|всегда|никогда|правил\p{L}*|предпочитаю|формат|длительност\p{L}*|без\s+диалога)(?![\p{L}\p{N}])/iu.test(
      lower
    )
  ) {
    return 'rules_preferences';
  }
  return 'creative_style';
}

export function mapAgentUiGroupToCategory(group: AgentMemoryUiGroup): CreatorMemoryCategory {
  if (group === 'workflow_gear' || group === 'active_projects') return 'activeContext';
  if (group === 'rules_preferences') return 'avoidList';
  return 'provenPatterns';
}

export const AGENT_MEMORY_GROUP_META: Array<{
  id: AgentMemoryUiGroup;
  label: string;
  description: string;
}> = [
  {
    id: 'creative_style',
    label: 'Creative Style',
    description: 'Tone, hook formulas, pacing instincts & visual taste',
  },
  {
    id: 'visual_taste_dna',
    label: 'Visual Taste DNA',
    description: 'Distilled lighting, framing, cut rhythm & hook patterns from your shared DM Reels',
  },
  {
    id: 'workflow_gear',
    label: 'Workflow & Gear',
    description: 'Saved cameras, lenses, lighting & editing habits',
  },
  {
    id: 'active_projects',
    label: 'Active Projects',
    description: 'Current series, goals, launches & milestones',
  },
  {
    id: 'rules_preferences',
    label: 'Rules & Preferences',
    description: 'Hard constraints, avoid-list patterns & formatting preferences',
  },
];

export function groupCreatorMemoryForAgentModal(
  store: CreatorMemoryStore | null | undefined
): Record<AgentMemoryUiGroup, CreatorMemoryRule[]> {
  const safe = sanitizeCreatorMemoryStore(store);
  const all = [...safe.provenPatterns, ...safe.activeContext, ...safe.avoidList];
  const grouped: Record<AgentMemoryUiGroup, CreatorMemoryRule[]> = {
    creative_style: [],
    visual_taste_dna: [],
    workflow_gear: [],
    active_projects: [],
    rules_preferences: [],
  };
  for (const rule of all) {
    grouped[inferAgentMemoryUiGroup(rule)].push(rule);
  }
  return grouped;
}

