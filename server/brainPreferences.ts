import { isStudioSyncBackendConfigured } from '../src/db/index.ts';
import {
  getWorkspaceSettingsPayload,
  upsertWorkspaceSettings,
} from '../src/db/studioSyncRepo.ts';
import { getUserProfile, upsertUserProfile } from '../src/db/userProfilesRepo.ts';
import {
  VIDEO_CONTENT_ARCHETYPES,
  VIDEO_DELIVERY_FORMATS,
  VIDEO_EDITING_STYLES,
  normalizeContentArchetype,
  normalizeEditingStyle,
  normalizeVideoFormat,
} from './videoTaxonomy.ts';
import {
  createEmptyCreatorMemoryStore,
  sanitizeCreatorMemoryStore,
  type CreatorMemoryRule,
  type CreatorMemoryStore,
} from '../src/utils/creatorMemoryUtils.ts';
import { stripMarkdownPlainText } from '../src/utils/markdownDisplay.ts';
import { normalizeUiLanguage, type UiLanguage } from '../src/i18n/supportedLanguages.ts';
import { foldForMatch } from '../src/utils/textFoldUtils.ts';

export type BrainPreferenceCategory =
  | 'taboo_word'
  | 'disliked_format'
  | 'disliked_style'
  | 'disliked_archetype'
  | 'memory_rule';

export interface BrainPreferenceProposal {
  id: string;
  category: BrainPreferenceCategory;
  value: string;
  displayLabel: string;
  reason?: string;
}

export interface ProfileBrainPreferencesSnapshot {
  tabooWords: string[];
  dislikedFormats: string[];
  dislikedStyles: string[];
  dislikedArchetypes: string[];
  creatorMemoryRules: string[];
  creatorMemory?: CreatorMemoryStore;
}

export const BRAIN_PREFERENCE_CATEGORIES: readonly BrainPreferenceCategory[] = [
  'taboo_word',
  'disliked_format',
  'disliked_style',
  'disliked_archetype',
  'memory_rule',
] as const;

export const BRAIN_PREFERENCE_CATEGORY_LABELS: Record<BrainPreferenceCategory, string> = {
  taboo_word: 'Taboo Word',
  disliked_format: 'Avoid Format',
  disliked_style: 'Avoid Style',
  disliked_archetype: 'Avoid Archetype',
  memory_rule: 'Creative Rule',
};

interface LocalizedBrainPreferenceStrings {
  categoryLabels: Record<BrainPreferenceCategory, string>;
  avoidWordLabel: (value: string) => string;
  avoidFormatRule: (value: string) => string;
  avoidStyleRule: (value: string) => string;
  avoidArchetypeRule: (value: string) => string;
  avoidGenericRule: (value: string) => string;
  reasonTaboo: string;
  reasonFormat: string;
  reasonStyle: string;
  reasonArchetype: string;
  reasonDurableRule: string;
  reasonDislike: string;
}

const LOCALIZED_BRAIN_PREFERENCE_STRINGS: Readonly<Record<UiLanguage, LocalizedBrainPreferenceStrings>> = {
  en: {
    categoryLabels: BRAIN_PREFERENCE_CATEGORY_LABELS,
    avoidWordLabel: (v) => `Avoid word: "${v}"`,
    avoidFormatRule: (v) => `Avoid script/video format: ${v}`,
    avoidStyleRule: (v) => `Avoid editing style: ${v}`,
    avoidArchetypeRule: (v) => `Avoid content archetype: ${v}`,
    avoidGenericRule: (v) => `Avoid ${v}`,
    reasonTaboo: 'Requested to never use this word/phrase',
    reasonFormat: 'Expressed dislike for this video/script format',
    reasonStyle: 'Expressed dislike for this editing/visual style',
    reasonArchetype: 'Expressed dislike for this content archetype',
    reasonDurableRule: 'Durable creative rule shared in chat',
    reasonDislike: 'Expressed dislike in chat',
  },
  de: {
    categoryLabels: {
      taboo_word: 'Tabuwort',
      disliked_format: 'Format vermeiden',
      disliked_style: 'Stil vermeiden',
      disliked_archetype: 'Archetyp vermeiden',
      memory_rule: 'Kreativregel',
    },
    avoidWordLabel: (v) => `Wort vermeiden: „${v}“`,
    avoidFormatRule: (v) => `Skript-/Videoformat vermeiden: ${v}`,
    avoidStyleRule: (v) => `Schnittstil vermeiden: ${v}`,
    avoidArchetypeRule: (v) => `Content-Archetyp vermeiden: ${v}`,
    avoidGenericRule: (v) => `Vermeiden: ${v}`,
    reasonTaboo: 'Wunsch, dieses Wort bzw. diese Formulierung nie zu verwenden',
    reasonFormat: 'Abneigung gegen dieses Video-/Skriptformat geäußert',
    reasonStyle: 'Abneigung gegen diesen Schnitt-/Visual-Stil geäußert',
    reasonArchetype: 'Abneigung gegen diesen Content-Archetyp geäußert',
    reasonDurableRule: 'Dauerhafte Kreativregel aus dem Chat',
    reasonDislike: 'Abneigung im Chat geäußert',
  },
  ro: {
    categoryLabels: {
      taboo_word: 'Cuvânt tabu',
      disliked_format: 'Evită formatul',
      disliked_style: 'Evită stilul',
      disliked_archetype: 'Evită arhetipul',
      memory_rule: 'Regulă creativă',
    },
    avoidWordLabel: (v) => `Evită cuvântul: „${v}”`,
    avoidFormatRule: (v) => `Evită formatul de script/video: ${v}`,
    avoidStyleRule: (v) => `Evită stilul de montaj: ${v}`,
    avoidArchetypeRule: (v) => `Evită arhetipul de conținut: ${v}`,
    avoidGenericRule: (v) => `Evită ${v}`,
    reasonTaboo: 'Ai cerut să nu mai folosim acest cuvânt/expresie',
    reasonFormat: 'Ai exprimat preferința de a evita acest format video/script',
    reasonStyle: 'Ai exprimat preferința de a evita acest stil vizual/de montaj',
    reasonArchetype: 'Ai exprimat preferința de a evita acest arhetip de conținut',
    reasonDurableRule: 'Regulă creativă permanentă menționată în chat',
    reasonDislike: 'Preferință negativă exprimată în chat',
  },
  es: {
    categoryLabels: {
      taboo_word: 'Palabra tabú',
      disliked_format: 'Evitar formato',
      disliked_style: 'Evitar estilo',
      disliked_archetype: 'Evitar arquetipo',
      memory_rule: 'Regla creativa',
    },
    avoidWordLabel: (v) => `Evitar palabra: «${v}»`,
    avoidFormatRule: (v) => `Evitar formato de guion/video: ${v}`,
    avoidStyleRule: (v) => `Evitar estilo de edición: ${v}`,
    avoidArchetypeRule: (v) => `Evitar arquetipo de contenido: ${v}`,
    avoidGenericRule: (v) => `Evitar ${v}`,
    reasonTaboo: 'Pediste no usar nunca esta palabra o frase',
    reasonFormat: 'Expresaste preferencia por evitar este formato de video/guion',
    reasonStyle: 'Expresaste preferencia por evitar este estilo de edición/visual',
    reasonArchetype: 'Expresaste preferencia por evitar este arquetipo de contenido',
    reasonDurableRule: 'Regla creativa permanente compartida en el chat',
    reasonDislike: 'Preferencia negativa expresada en el chat',
  },
  fr: {
    categoryLabels: {
      taboo_word: 'Mot tabou',
      disliked_format: 'Éviter le format',
      disliked_style: 'Éviter le style',
      disliked_archetype: 'Éviter l’archétype',
      memory_rule: 'Règle créative',
    },
    avoidWordLabel: (v) => `Éviter le mot : « ${v} »`,
    avoidFormatRule: (v) => `Éviter le format de script/vidéo : ${v}`,
    avoidStyleRule: (v) => `Éviter le style de montage : ${v}`,
    avoidArchetypeRule: (v) => `Éviter l’archétype de contenu : ${v}`,
    avoidGenericRule: (v) => `Éviter ${v}`,
    reasonTaboo: 'Demande de ne jamais utiliser ce mot ou cette expression',
    reasonFormat: 'Préférence exprimée pour éviter ce format vidéo/script',
    reasonStyle: 'Préférence exprimée pour éviter ce style de montage/visuel',
    reasonArchetype: 'Préférence exprimée pour éviter cet archétype de contenu',
    reasonDurableRule: 'Règle créative durable partagée dans le chat',
    reasonDislike: 'Préférence négative exprimée dans le chat',
  },
  it: {
    categoryLabels: {
      taboo_word: 'Parola tabù',
      disliked_format: 'Evita formato',
      disliked_style: 'Evita stile',
      disliked_archetype: 'Evita archetipo',
      memory_rule: 'Regola creativa',
    },
    avoidWordLabel: (v) => `Evita parola: «${v}»`,
    avoidFormatRule: (v) => `Evita formato script/video: ${v}`,
    avoidStyleRule: (v) => `Evita stile di montaggio: ${v}`,
    avoidArchetypeRule: (v) => `Evita archetipo di contenuto: ${v}`,
    avoidGenericRule: (v) => `Evita ${v}`,
    reasonTaboo: 'Richiesta di non usare mai questa parola o frase',
    reasonFormat: 'Preferenza espressa per evitare questo formato video/script',
    reasonStyle: 'Preferenza espressa per evitare questo stile visivo/di montaggio',
    reasonArchetype: 'Preferenza espressa per evitare questo archetipo di contenuto',
    reasonDurableRule: 'Regola creativa permanente condivisa in chat',
    reasonDislike: 'Preferenza negativa espressa in chat',
  },
  pt: {
    categoryLabels: {
      taboo_word: 'Palavra tabu',
      disliked_format: 'Evitar formato',
      disliked_style: 'Evitar estilo',
      disliked_archetype: 'Evitar arquétipo',
      memory_rule: 'Regra criativa',
    },
    avoidWordLabel: (v) => `Evitar palavra: «${v}»`,
    avoidFormatRule: (v) => `Evitar formato de roteiro/vídeo: ${v}`,
    avoidStyleRule: (v) => `Evitar estilo de edição: ${v}`,
    avoidArchetypeRule: (v) => `Evitar arquétipo de conteúdo: ${v}`,
    avoidGenericRule: (v) => `Evitar ${v}`,
    reasonTaboo: 'Pedido para nunca usar esta palavra ou frase',
    reasonFormat: 'Preferência expressa por evitar este formato de vídeo/roteiro',
    reasonStyle: 'Preferência expressa por evitar este estilo de edição/visual',
    reasonArchetype: 'Preferência expressa por evitar este arquétipo de conteúdo',
    reasonDurableRule: 'Regra criativa permanente compartilhada no chat',
    reasonDislike: 'Preferência negativa expressada no chat',
  },
  ru: {
    categoryLabels: {
      taboo_word: 'Табу-слово',
      disliked_format: 'Избегать формат',
      disliked_style: 'Избегать стиль',
      disliked_archetype: 'Избегать архетип',
      memory_rule: 'Творческое правило',
    },
    avoidWordLabel: (v) => `Не использовать слово: «${v}»`,
    avoidFormatRule: (v) => `Избегать формат видео/сценария: ${v}`,
    avoidStyleRule: (v) => `Избегать стиль монтажа: ${v}`,
    avoidArchetypeRule: (v) => `Избегать архетип контента: ${v}`,
    avoidGenericRule: (v) => `Избегать: ${v}`,
    reasonTaboo: 'Запрос никогда не использовать это слово или фразу',
    reasonFormat: 'Выражено нежелание использовать этот формат видео/сценария',
    reasonStyle: 'Выражено нежелание использовать этот визуальный/монтажный стиль',
    reasonArchetype: 'Выражено нежелание использовать этот архетип контента',
    reasonDurableRule: 'Постоянное творческое правило из чата',
    reasonDislike: 'Выражено предпочтение избегать это в чате',
  },
};

export function getBrainPreferenceCategoryLabel(
  category: BrainPreferenceCategory,
  uiLanguage?: UiLanguage | string | null
): string {
  const lang = uiLanguage ? normalizeUiLanguage(uiLanguage) : 'en';
  return LOCALIZED_BRAIN_PREFERENCE_STRINGS[lang].categoryLabels[category];
}

function detectPreferenceLanguage(
  text: string,
  preferredLanguage?: UiLanguage | string | null
): UiLanguage {
  const sample = foldForMatch(String(text || '').trim());
  if (/[\u0400-\u04FF]/.test(sample)) return 'ru';
  if (
    /(?<![\p{L}\p{N}])(?:merk(?:e)?\s+dir|benutze\s+nie|verwende\s+nie|nutze\s+nie|hor\s+auf|ich\s+(?:hasse|mag\s+keine?|bevorzuge)|schnelle\s+schnitte|bildschirmaufnahme|vorher[- ]?nachher|strasseninterview)(?![\p{L}\p{N}])/iu.test(
      sample
    )
  ) {
    return 'de';
  }
  if (
    /(?<![\p{L}\p{N}])(?:tine\s+minte|retine\s+ca|nu\s+(?:mai\s+)?(?:folosi|folosesti|folositi|scrie|face|spune)|niciodata|intotdeauna|urasc|nu-mi\s+plac|cuvant(?:ul)?|fara\s+fata)(?![\p{L}\p{N}])/iu.test(
      sample
    )
  ) {
    return 'ro';
  }
  if (
    /(?<![\p{L}\p{N}])(?:recuerda\s+que|nunca\s+(?:uses?|digas?|escribas?|hagas?)|siempre\s+(?:usa|escribe|manten)|deja\s+de\s+(?:usar|hacer|decir)|no\s+me\s+gustan?|prefiero|palabra|mis\s+guiones)(?![\p{L}\p{N}])/iu.test(
      sample
    )
  ) {
    return 'es';
  }
  if (
    /(?<![\p{L}\p{N}])(?:retiens\s+que|souviens-toi|n'utilise\s+jamais|arrete\s+(?:de|d')|je\s+(?:deteste|n'aime\s+pas|prefere)|sans\s+visage|mes\s+scripts)(?![\p{L}\p{N}])/iu.test(
      sample
    )
  ) {
    return 'fr';
  }
  if (
    /(?<![\p{L}\p{N}])(?:ricorda\s+che|non\s+(?:usare|dire|fare|scrivere)\s+mai|smetti\s+di|non\s+mi\s+piac(?:e|ciono)|preferisco|senza\s+volto|parola)(?![\p{L}\p{N}])/iu.test(
      sample
    )
  ) {
    return 'it';
  }
  if (
    /(?<![\p{L}\p{N}])(?:lembre(?:-se)?\s+(?:de\s+)?que|nunca\s+(?:use|diga|escreva|faca)|pare\s+de\s+(?:usar|fazer|dizer)|odeio|nao\s+gosto\s+de|prefiro|meus\s+roteiros|sem\s+rosto)(?![\p{L}\p{N}])/iu.test(
      sample
    )
  ) {
    return 'pt';
  }
  if (preferredLanguage) {
    return normalizeUiLanguage(preferredLanguage);
  }
  return 'en';
}

function hasLeadingAvoidPrefix(value: string): boolean {
  return /^(?:avoid|vermeid|evit[ăae]|évit|не\s+используй|избегай)/iu.test(value.trim());
}

const VALID_CATEGORIES = new Set<string>(BRAIN_PREFERENCE_CATEGORIES);

const FORMAT_LABELS = new Map<string, string>(
  VIDEO_DELIVERY_FORMATS.map((f) => [f.id, f.label])
);
const STYLE_LABELS = new Map<string, string>(
  VIDEO_EDITING_STYLES.map((s) => [s.id, s.label])
);
const ARCHETYPE_LABELS = new Map<string, string>(
  VIDEO_CONTENT_ARCHETYPES.map((a) => [a.id, a.label])
);

export function getVideoFormatLabel(id: string): string {
  const norm = normalizeVideoFormat(id);
  if (norm && FORMAT_LABELS.has(norm)) return FORMAT_LABELS.get(norm)!;
  return id;
}

export function getEditingStyleLabel(id: string): string {
  const norm = normalizeEditingStyle(id);
  if (norm && STYLE_LABELS.has(norm)) return STYLE_LABELS.get(norm)!;
  return id;
}

export function getContentArchetypeLabel(id: string): string {
  const norm = normalizeContentArchetype(id);
  if (norm && ARCHETYPE_LABELS.has(norm)) return ARCHETYPE_LABELS.get(norm)!;
  return id;
}

function cleanText(raw: unknown, maxLen: number): string {
  if (typeof raw !== 'string') return '';
  return stripMarkdownPlainText(raw)
    .replace(/[\u0000-\u001F\u007F]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, maxLen);
}

function dedupeStringsCaseInsensitive(items: unknown, limit: number, maxLen = 160): string[] {
  if (!Array.isArray(items)) return [];
  const out: string[] = [];
  const seen = new Set<string>();
  for (const item of items) {
    const cleaned = cleanText(item, maxLen);
    if (!cleaned) continue;
    const key = cleaned.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    out.push(cleaned);
    if (out.length >= limit) break;
  }
  return out;
}

function buildDeterministicProposalId(category: BrainPreferenceCategory, value: string): string {
  const clean = value.toLowerCase().trim();
  const unicodeSlug = clean
    .replace(/[^\p{L}\p{N}]+/gu, '_')
    .replace(/^_+|_+$/g, '')
    .slice(0, 32);
  if (/^[a-z0-9_]+$/.test(unicodeSlug) && unicodeSlug.length > 0) {
    return `pref_${category}_${unicodeSlug}`;
  }
  // Stable ASCII-safe FNV-1a hash suffix for non-ASCII / Cyrillic values so distinct terms never collide as `_item`
  let hash = 2166136261;
  for (let i = 0; i < clean.length; i += 1) {
    hash ^= clean.charCodeAt(i);
    hash = Math.imul(hash, 16777619);
  }
  const asciiPrefix = clean
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-z0-9]+/g, '_')
    .replace(/^_+|_+$/g, '')
    .slice(0, 18);
  const hex = (hash >>> 0).toString(36);
  return `pref_${category}_${asciiPrefix ? `${asciiPrefix}_${hex}` : `u_${hex}`}`;
}

export function normalizePreferenceProposal(
  raw: unknown,
  uiLanguage?: UiLanguage | string | null
): BrainPreferenceProposal | null {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null;
  const obj = raw as Record<string, unknown>;
  const rawCategory = String(obj.category || '').trim().toLowerCase();
  if (!VALID_CATEGORIES.has(rawCategory)) return null;
  const category = rawCategory as BrainPreferenceCategory;

  const rawValue = cleanText(obj.value, 160);
  if (!rawValue) return null;

  const lang = uiLanguage
    ? normalizeUiLanguage(uiLanguage)
    : detectPreferenceLanguage(`${rawValue} ${typeof obj.reason === 'string' ? obj.reason : ''}`);
  const strings = LOCALIZED_BRAIN_PREFERENCE_STRINGS[lang];

  let finalCategory: BrainPreferenceCategory = category;
  let finalValue = rawValue;
  let defaultDisplayLabel = rawValue;

  if (category === 'taboo_word') {
    finalValue = rawValue.replace(/^["'“”‘’]+|["'“”‘’]+$/g, '').trim().slice(0, 48);
    if (!finalValue) return null;
    defaultDisplayLabel = strings.avoidWordLabel(finalValue);
  } else if (category === 'disliked_format') {
    const norm = normalizeVideoFormat(rawValue);
    if (norm) {
      finalValue = norm;
      defaultDisplayLabel = getVideoFormatLabel(norm);
    } else {
      finalCategory = 'memory_rule';
      finalValue = hasLeadingAvoidPrefix(rawValue)
        ? rawValue.slice(0, 160)
        : strings.avoidFormatRule(rawValue).slice(0, 160);
      defaultDisplayLabel = finalValue;
    }
  } else if (category === 'disliked_style') {
    const norm = normalizeEditingStyle(rawValue);
    if (norm) {
      finalValue = norm;
      defaultDisplayLabel = getEditingStyleLabel(norm);
    } else {
      finalCategory = 'memory_rule';
      finalValue = hasLeadingAvoidPrefix(rawValue)
        ? rawValue.slice(0, 160)
        : strings.avoidStyleRule(rawValue).slice(0, 160);
      defaultDisplayLabel = finalValue;
    }
  } else if (category === 'disliked_archetype') {
    const norm = normalizeContentArchetype(rawValue);
    if (norm) {
      finalValue = norm;
      defaultDisplayLabel = getContentArchetypeLabel(norm);
    } else {
      finalCategory = 'memory_rule';
      finalValue = hasLeadingAvoidPrefix(rawValue)
        ? rawValue.slice(0, 160)
        : strings.avoidArchetypeRule(rawValue).slice(0, 160);
      defaultDisplayLabel = finalValue;
    }
  } else {
    // memory_rule
    finalValue = rawValue.slice(0, 160);
    defaultDisplayLabel = finalValue;
  }

  const explicitLabel = cleanText(obj.displayLabel, 120);
  const displayLabel =
    finalCategory === 'disliked_format' ||
    finalCategory === 'disliked_style' ||
    finalCategory === 'disliked_archetype'
      ? defaultDisplayLabel
      : explicitLabel || defaultDisplayLabel;

  const reason = cleanText(obj.reason, 140) || undefined;
  const id =
    cleanText(obj.id, 64) || buildDeterministicProposalId(finalCategory, finalValue);

  return {
    id,
    category: finalCategory,
    value: finalValue,
    displayLabel,
    ...(reason ? { reason } : {}),
  };
}

export interface ExistingPreferencesFilterContext {
  tabooWords?: string[];
  dislikedFormats?: string[];
  dislikedStyles?: string[];
  dislikedArchetypes?: string[];
  creatorMemoryRules?: string[];
}

export function isPreferenceAlreadySaved(
  proposal: BrainPreferenceProposal,
  existing?: ExistingPreferencesFilterContext | null
): boolean {
  if (!existing) return false;
  const valLower = proposal.value.toLowerCase();

  if (proposal.category === 'taboo_word') {
    return (existing.tabooWords || []).some((w) => w.trim().toLowerCase() === valLower);
  }
  if (proposal.category === 'disliked_format') {
    return (existing.dislikedFormats || []).some(
      (f) => (normalizeVideoFormat(f) || f.trim().toLowerCase()) === valLower
    );
  }
  if (proposal.category === 'disliked_style') {
    return (existing.dislikedStyles || []).some(
      (s) => (normalizeEditingStyle(s) || s.trim().toLowerCase()) === valLower
    );
  }
  if (proposal.category === 'disliked_archetype') {
    return (existing.dislikedArchetypes || []).some(
      (a) => (normalizeContentArchetype(a) || a.trim().toLowerCase()) === valLower
    );
  }
  if (proposal.category === 'memory_rule') {
    const cleanNeedle = valLower.replace(/^(avoid|proven|active):\s*/i, '').trim();
    return (existing.creatorMemoryRules || []).some((r) => {
      const cleanHay = r.trim().toLowerCase().replace(/^(avoid|proven|active):\s*/i, '').trim();
      return cleanHay === cleanNeedle || cleanHay.includes(cleanNeedle);
    });
  }
  return false;
}

export function sanitizeAndDedupeProposals(
  rawList: unknown[],
  existing?: ExistingPreferencesFilterContext | null,
  maxItems = 3,
  uiLanguage?: UiLanguage | string | null
): BrainPreferenceProposal[] {
  const out: BrainPreferenceProposal[] = [];
  const seen = new Set<string>();

  for (const item of rawList) {
    const normalized = normalizePreferenceProposal(item, uiLanguage);
    if (!normalized) continue;
    const dedupeKey = `${normalized.category}:${normalized.value.toLowerCase()}`;
    if (seen.has(dedupeKey)) continue;
    if (isPreferenceAlreadySaved(normalized, existing)) continue;
    seen.add(dedupeKey);
    out.push(normalized);
    if (out.length >= maxItems) break;
  }

  return out;
}

const ONE_OFF_LOCAL_EDIT_PATTERNS = [
  /(?<![\p{L}\p{N}])(?:make|change|shorten|rewrite|tweak|fix|edit|andere|kurze|schreib|schimba|scurteaza|rescrie|cambia|acorta|reescribe|modifie|raccourcis|accorcia|mude|encurte|измени|сократи|перепиши)\s+(?:line|sentence|beat|frame|slide|hook|shot|word|paragraph|zeile|satz|linie|propozitie|linea|frase|ligne|riga|linha|строк\p{L}*|фраз\p{L}*|бит|кадр|хук)\s+\d+/iu,
  /(?<![\p{L}\p{N}])(?:change|switch|andere|schimba|cambia|mude|поменяй|измени)\s+(?:this|the|dieses|acest|este|ce|questo|эту|этот)\s+(?:topic|subject|title|example|thema|titel|subiect|tema|sujet|argomento|тему|заголовок)\s+(?:to|auf|in|a|en|para|на)(?![\p{L}\p{N}])/iu,
  /(?<![\p{L}\p{N}])(?:for\s+this\s+(?:one|video|draft|post|script|reel)\s+only|nur\s+fur\s+dieses\s+(?:video|skript|reel)|doar\s+pentru\s+acest\s+(?:video|script|reel)|solo\s+para\s+este\s+(?:video|guion|reel)|seulement\s+pour\s+(?:cette\s+video|ce\s+script|ce\s+reel)|solo\s+per\s+questo\s+(?:video|script|reel)|apenas\s+para\s+este\s+(?:video|roteiro|reel)|только\s+для\s+этого\s+(?:видео|сценария|ролика|reel))(?![\p{L}\p{N}])/iu,
  /(?<![\p{L}\p{N}])just\s+for\s+this\s+(?:one|video|draft|post|script)(?![\p{L}\p{N}])/iu,
];

/**
 * Conservative, anti-spam detector for durable user preferences/dislikes in chat.
 * Ignores one-off local edits and already-saved profile preferences.
 * Never writes to DB — only produces structured proposals for confirm-to-save.
 */
export function detectDurablePreferenceProposals(
  userMessage: string,
  existing?: ExistingPreferencesFilterContext | null,
  uiLanguage?: UiLanguage | string | null
): BrainPreferenceProposal[] {
  const text = String(userMessage || '').trim();
  if (text.length < 8) return [];
  const foldedText = foldForMatch(text);
  const resolvedLang = detectPreferenceLanguage(text, uiLanguage);
  const strings = LOCALIZED_BRAIN_PREFERENCE_STRINGS[resolvedLang];

  // Skip diagnostic questions asking what is currently saved (8 languages)
  if (
    /^(?:what|which|list|show|welche|zeig|liste|care|arata|cuales|muestra|lista|quels|quelles|montre|quali|mostra|quais|mostre|какие|покажи|перечисли)(?![\p{L}\p{N}]).*(?:taboo|avoid|disliked|memory|saved|rules?|verboten\p{L}*|tabu|interzis\p{L}*|prohibid\p{L}*|interdit\p{L}*|vietat\p{L}*|proibid\p{L}*|запрещ\p{L}*|табу|правил\p{L}*|сохранен\p{L}*)/iu.test(
      foldedText
    )
  ) {
    return [];
  }

  // Skip purely local one-off edits unless user explicitly expresses a durable preference across all 8 languages
  const hasDurableSignal =
    /(?<![\p{L}\p{N}])(?:never|always|hate|can't\s+stand|cannot\s+stand|dislike|don't\s+like|do\s+not\s+like|stop\s+(?:using|doing|saying|making|writing|suggesting)|avoid\s+using|no\s+more|ban\s+the\s+word|remember\s+that|i\s+prefer|prefer\s+to|merk\s+dir|merke\s+dir|benutze\s+nie(?:mals)?|verwende\s+nie(?:mals)?|nutze\s+nie(?:mals)?|hor\s+auf|immer\s+(?:kurz|ohne|mit|starte|schreibe|nutze|halte|verwende)|ich\s+(?:hasse|mag\s+keine?|bevorzuge)|nie\s+wieder|tine\s+minte|retine\s+ca|nu\s+(?:mai\s+)?(?:folosi|folosesti|folositi|scrie|scrii|face|faci|spune|spui)|niciodata|intotdeauna|urasc|nu-mi\s+plac(?:e)?|prefer\s+(?:sa)?|recuerda\s+que|nunca\s+(?:uses?|digas?|escribas?|hagas?)|siempre\s+(?:usa|escribe|manten|empieza|haz)|deja\s+de\s+(?:usar|hacer|decir)|odio|no\s+me\s+gustan?|prefiero|retiens\s+que|souviens-toi\s+que|n'utilise\s+jamais|ne\s+(?:fais|mets|dis|utilise)\s+jamais|toujours\s+(?:garder|utiliser|ecrire|commencer)|arrete\s+(?:de|d')|je\s+(?:deteste|n'aime\s+pas|prefere)|ricorda\s+che|non\s+(?:usare|dire|fare|scrivere)\s+mai|sempre\s+(?:usa|scrivi|mantieni|inizia)|smetti\s+di|non\s+mi\s+piac(?:e|ciono)|preferisco|lembre(?:-se)?\s+(?:de\s+)?que|nunca\s+(?:use|diga|escreva|faca)|sempre\s+(?:use|escreva|mantenha|comece)|pare\s+de\s+(?:usar|fazer|dizer)|odeio|nao\s+gosto\s+de|prefiro|запомни(?:,\s*что)?|никогда\s+не|всегда\s+(?:пиши|используй|делай|держи|начинай|оставляй|сохраняй)|перестань|хватит\s+(?:использовать|писать|делать)|ненавижу|не\s+люблю|предпочитаю|запрети\s+слово)(?![\p{L}\p{N}])/iu.test(
      foldedText
    );
  if (!hasDurableSignal) return [];

  if (
    ONE_OFF_LOCAL_EDIT_PATTERNS.some((re) => re.test(foldedText)) &&
    !/(?<![\p{L}\p{N}])(?:never|always|in\s+general|from\s+now\s+on|remember\s+that|merk\s+dir|immer|nie(?:mals)?|tine\s+minte|intotdeauna|niciodata|recuerda\s+que|siempre|nunca|retiens\s+que|toujours|jamais|ricorda\s+che|sempre|mai|lembre(?:-se)?\s+(?:de\s+)?que|запомни|всегда|никогда)(?![\p{L}\p{N}])/iu.test(
      foldedText
    )
  ) {
    return [];
  }

  const rawProposals: BrainPreferenceProposal[] = [];

  // 1. Taboo words / phrases across all 8 languages (conjugation- & diacritic-tolerant)
  const tabooPatterns = [
    /(?<![\p{L}\p{N}])(?:never\s+(?:use|say|write|include)|don't\s+(?:ever\s+)?(?:use|say)|do\s+not\s+(?:use|say)|stop\s+(?:using|saying)|ban|hate|benutze\s+nie(?:mals)?|verwende\s+nie(?:mals)?|nutze\s+nie(?:mals)?|sag\s+nie(?:mals)?|verbiete|nu\s+(?:mai\s+)?(?:folosi|folosesti|folositi|spune|spui|scrie|scrii)|interzice|nunca\s+(?:uses?|digas?|utilices?)|deja\s+de\s+(?:usar|decir|utilizar)|prohibe|n'utilise\s+jamais|ne\s+(?:dis|mets|utilise)\s+jamais|arrete\s+d'utiliser|non\s+(?:usare|dire|utilizzare)\s+mai|smetti\s+di\s+(?:usare|dire)|nunca\s+(?:use|diga|utilize)|pare\s+de\s+(?:usar|dizer)|никогда\s+не\s+(?:используй|пиши|говори)|не\s+используй|перестань\s+(?:использовать|писать|говорить)|запрети)\s+(?:(?:the|das|die|der|cuvantul|expresia|la|el|le|il|a|o)\s+)?(?:word|phrase|term|wort|begriff|cuvant(?:ul)?|expresi[ae]|palabra|frase|mot|expression|parola|palavra|слово|фразу|выражение)s?\s*["'«»„“”]?([^"'«»„“”.,;!?\n]{2,42})["'«»„“”]?/giu,
    /(?<![\p{L}\p{N}])(?:never\s+say|never\s+use|stop\s+saying|stop\s+using|benutze\s+nie(?:mals)?|verwende\s+nie(?:mals)?|nutze\s+nie(?:mals)?|nu\s+(?:mai\s+)?(?:folosi|folosesti|folositi|spune|spui)|nunca\s+(?:uses?|digas?)|n'utilise\s+jamais|non\s+usare\s+mai|nunca\s+use|никогда\s+не\s+(?:используй|пиши|говори)|перестань\s+(?:использовать|писать|говорить))\s+["'«»„“”]([^"'«»„“”.,;!?\n]{2,42})["'«»„“”]/giu,
  ];
  for (const re of tabooPatterns) {
    let m: RegExpExecArray | null;
    while ((m = re.exec(foldedText)) !== null) {
      const candidate = cleanText(m[1], 48)
        .replace(
          /(?<![\p{L}\p{N}])(?:anymore|again|ever|never|in\s+my\s+scripts?|please|mehr|bitte|nie(?:mals)?|niciodata|in\s+(?:scripturile|scenariile)\s+mele|en\s+mis\s+guiones|nunca\s+mas|dans\s+mes\s+scripts|jamais|nei\s+miei\s+script|mai\s+piu|nos\s+meus\s+roteiros|в\s+моих\s+сценариях|пожалуйста|больше|никогда)(?![\p{L}\p{N}]).*$/iu,
          ''
        )
        .trim();
      if (candidate.length >= 2 && candidate.split(/\s+/).length <= 5) {
        const norm = normalizePreferenceProposal(
          {
            category: 'taboo_word',
            value: candidate,
            displayLabel: strings.avoidWordLabel(candidate),
            reason: strings.reasonTaboo,
          },
          resolvedLang
        );
        if (norm) rawProposals.push(norm);
      }
    }
  }

  // 2. Disliked video formats / editing styles / archetypes when paired with dislike/avoid phrasing
  const dislikeContext =
    /(?<![\p{L}\p{N}])(?:hate|dislike|don't\s+like|do\s+not\s+like|can't\s+stand|cannot\s+stand|stop\s+(?:making|giving|writing|using|suggesting|doing)|no\s+more|avoid|never\s+(?:give|write|make|use|suggest)|hasse|mag\s+keine?|keine\s+mehr|hor\s+auf|nie\s+(?:wieder|mehr)|vermeide|urasc|nu-mi\s+plac(?:e)?|nu\s+(?:mai\s+)?(?:face|faci|folosi|folosesti|da|propune)|evita|odio|no\s+me\s+gustan?|deja\s+de|nunca\s+(?:hagas|uses|des)|evitar|deteste|n'aime\s+pas|arrete\s+(?:de|d')|jamais|evite|non\s+mi\s+piac(?:e|ciono)|smetti\s+di|non\s+fare\s+mai|odeio|nao\s+gosto\s+de|pare\s+de|ненавижу|не\s+люблю|терпеть\s+не\s+могу|перестань|хватит|избегай|никогда\s+не\s+(?:делай|предлагай|пиши|используй))(?![\p{L}\p{N}])/iu.test(
      foldedText
    );
  if (dislikeContext) {
    const formatMatchers: Array<{ id: string; re: RegExp }> = [
      { id: 'talking_head', re: /(?<![\p{L}\p{N}])(?:talking[\s-]?head|говорящ\p{L}*\s+голов\p{L}*|перед\s+камерой\s+в\s+лоб|kopf[- ]?format|vor\s+der\s+kamera\s+reden|busto\s+parlante|cabeza\s+parlante|face\s+camera)(?![\p{L}\p{N}])/iu },
      { id: 'first_person_pov', re: /(?<![\p{L}\p{N}])(?:first[\s-]?person\s+pov|hands\s+pov|от\s+первого\s+лица|perspectiva\s+persoanei\s+intai|ego-?perspektive|premiere\s+personne)(?![\p{L}\p{N}])/iu },
      { id: 'faceless_broll_text', re: /(?<![\p{L}\p{N}])(?:faceless|b[\s-]?roll\s*\+\s*(?:minimal\s+)?text|без\s+лица|fara\s+fata|sin\s+rostro|sans\s+visage|senza\s+volto|sem\s+rosto)(?![\p{L}\p{N}])/iu },
      { id: 'screen_recording', re: /(?<![\p{L}\p{N}])(?:screen[\s-]?recording(?:s)?|bildschirmaufnahme|inregistrare\s+ecran|grabacion\s+de\s+pantalla|enregistrement\s+d'ecran|registrazione\s+schermo|gravacao\s+de\s+tela|запис\p{L}*\s+экрана)(?![\p{L}\p{N}])/iu },
      { id: 'green_screen', re: /(?<![\p{L}\p{N}])(?:green[\s-]?screen|хромакей|fond\s+vert|pantalla\s+verde|tela\s+verde|ecran\s+verde|schermo\s+verde)(?![\p{L}\p{N}])/iu },
      { id: 'split_screen', re: /(?<![\p{L}\p{N}])(?:split[\s-]?screen|разделенн\p{L}*\s+экран|ecran\s+partage|pantalla\s+dividida|tela\s+dividida|ecran\s+impartit|schermo\s+diviso)(?![\p{L}\p{N}])/iu },
      { id: 'handheld_vlog', re: /(?<![\p{L}\p{N}])(?:handheld\s+vlog|day[\s-]?in[\s-]?the[\s-]?life|vlogs?|влог\p{L}*)(?![\p{L}\p{N}])/iu },
      { id: 'before_after', re: /(?<![\p{L}\p{N}])(?:before[\s-]?(?:and|&)[\s-]?after|vorher[\s-]?nachher|inainte\s+si\s+dupa|antes\s+y\s+despues|avant[\s/-]?apres|prima\s+e\s+dopo|antes\s+e\s+depois|до\s+и\s+после)(?![\p{L}\p{N}])/iu },
      { id: 'skit_roleplay', re: /(?<![\p{L}\p{N}])(?:comedy\s+skits?|skits?|roleplay|скетч\p{L}*|ролев\p{L}*\s+сценк\p{L}*|scenete|sketches?)(?![\p{L}\p{N}])/iu },
      { id: 'street_interview', re: /(?<![\p{L}\p{N}])(?:street\s+interviews?|vox\s+pop|strasseninterview|interviu\s+pe\s+strada|entrevista\s+callejera|micro[- ]?trottoir|intervista\s+in\s+strada|entrevista\s+na\s+rua|уличн\p{L}*\s+интервью)(?![\p{L}\p{N}])/iu },
      { id: 'silent_text_loop', re: /(?<![\p{L}\p{N}])(?:silent\s+text\s+loops?|немой\s+текстов\p{L}*\s+луп)(?![\p{L}\p{N}])/iu },
      { id: 'episodic_series', re: /(?<![\p{L}\p{N}])(?:episodic\s+series|сериал\p{L}*\s+формат|serie\s+episodica|series?\s+episodiques?)(?![\p{L}\p{N}])/iu },
    ];
    for (const fm of formatMatchers) {
      if (fm.re.test(foldedText)) {
        const norm = normalizePreferenceProposal(
          {
            category: 'disliked_format',
            value: fm.id,
            reason: strings.reasonFormat,
          },
          resolvedLang
        );
        if (norm) rawProposals.push(norm);
      }
    }

    const styleMatchers: Array<{ id: string; re: RegExp }> = [
      {
        id: 'fast_cut_retention',
        re: /(?<![\p{L}\p{N}])(?:fast[\s-]?cut(?:\s+(?:edits?|editing|retention|style))?|быстр\p{L}*\s+(?:монтаж|нарезк\p{L}*)|schnell\p{L}*\s+schnitt\p{L}*|montaj\s+rapid|taieturi\s+rapide|cortes?\s+rapidos?|edicion\s+rapida|montage\s+rapide|coupes?\s+rapides?|tagli\s+veloci|montaggio\s+veloce|edicao\s+rapida)(?![\p{L}\p{N}])/iu,
      },
      {
        id: 'quiet_minimalist',
        re: /(?<![\p{L}\p{N}])(?:quiet\s+minimalist|minimalist\s+(?:edits?|style)|ruhig\p{L}*\s+minimalist\p{L}*|minimalistisch\p{L}*\s+stil|stil\s+minimalist|estilo\s+minimalista|style\s+minimaliste|stile\s+minimalista|минималистичн\p{L}*\s+(?:стил\p{L}*|монтаж))(?![\p{L}\p{N}])/iu,
      },
      {
        id: 'aesthetic_montage',
        re: /(?<![\p{L}\p{N}])(?:aesthetic\s+montage|montage\s+edits?|asthetisch\p{L}*\s+montage|montaj\s+estetic|montaje\s+estetico|montage\s+esthetique|montaggio\s+estetico|montagem\s+estetica|эстетичн\p{L}*\s+монтаж)(?![\p{L}\p{N}])/iu,
      },
      {
        id: 'mini_doc',
        re: /(?<![\p{L}\p{N}])(?:mini[\s-]?doc(?:umentary|s)?|documentary\s+style|dokumentarstil|mini[- ]?doku|stil\s+documentar|estilo\s+documental|style\s+documentaire|stile\s+documentario|мини[- ]?док|документальн\p{L}*\s+стил\p{L}*)(?![\p{L}\p{N}])/iu,
      },
      {
        id: 'whiteboard_explainer',
        re: /(?<![\p{L}\p{N}])(?:whiteboard\s+(?:explainer|style|videos?)|tafel[- ]?erklarung|whiteboard[- ]?erklar\p{L}*|tabla\s+alba|pizarra\s+blanca|tableau\s+blanc|lavagna\s+bianca|quadro\s+branco|вайтборд|бел\p{L}*\s+доск\p{L}*)(?![\p{L}\p{N}])/iu,
      },
      {
        id: 'raw_native_phone',
        re: /(?<![\p{L}\p{N}])(?:raw\s+unpolished|native\s+phone\s+style|lo[\s-]?fi\s+style|roher?\s+handy[- ]?stil|stil\s+brut\s+de\s+telefon|estilo\s+crudo\s+de\s+telefono|style\s+brut\s+telephone|stile\s+grezzo\s+telefono|estilo\s+cru\s+de\s+celular|сырой\s+телефонн\p{L}*\s+стиль|лоу[- ]?фай\s+стиль)(?![\p{L}\p{N}])/iu,
      },
      {
        id: 'night_moody',
        re: /(?<![\p{L}\p{N}])(?:night\s+moody|moody\s+dark\s+style|dunkl\p{L}*\s+nacht[- ]?stil|stil\s+intunecat\s+de\s+noapte|estilo\s+oscuro\s+nocturno|style\s+sombre\s+nocturne|stile\s+scuro\s+notturno|estilo\s+sombrio\s+noturno|мрачн\p{L}*\s+ночн\p{L}*\s+стиль)(?![\p{L}\p{N}])/iu,
      },
    ];
    for (const sm of styleMatchers) {
      if (sm.re.test(foldedText)) {
        const norm = normalizePreferenceProposal(
          {
            category: 'disliked_style',
            value: sm.id,
            reason: strings.reasonStyle,
          },
          resolvedLang
        );
        if (norm) rawProposals.push(norm);
      }
    }

    const archetypeMatchers: Array<{ id: string; re: RegExp }> = [
      {
        id: 'quick_fix',
        re: /(?<![\p{L}\p{N}])(?:30[\s-]?second\s+quick\s+fix|quick[\s-]?fix\s+videos?|schnell\p{L}*\s+loesung\p{L}*|schnell\p{L}*\s+losung\p{L}*|solutie\s+rapida|solucion\s+rapida|solution\s+rapide|soluzione\s+rapida|solucao\s+rapida|быстр\p{L}*\s+решени\p{L}*)(?![\p{L}\p{N}])/iu,
      },
      {
        id: 'myth_busting',
        re: /(?<![\p{L}\p{N}])(?:myth[\s-]?busting|hot[\s-]?take(?:\s+hooks?)?|mythen[- ]?(?:check|entlarv\p{L}*|zerstor\p{L}*)|demontare\s+de\s+mituri|desmontar\s+mitos|casser\s+les\s+mythes|sfatare\s+miti|quebrar\s+mitos|разбор\s+мифов|развенчан\p{L}*\s+мифов)(?![\p{L}\p{N}])/iu,
      },
      {
        id: 'micro_tutorial',
        re: /(?<![\p{L}\p{N}])(?:micro[\s-]?tutorials?|step[\s-]?by[\s-]?step\s+tutorials?|schritt[- ]?fur[- ]?schritt[- ]?tutorials?|tutoriale?\s+pas\s+cu\s+pas|tutoriales?\s+paso\s+a\s+paso|tutoriels?\s+etape\s+par\s+etape|tutorial\s+passo\s+dopo\s+passo|tutoriais?\s+passo\s+a\s+passo|пошагов\p{L}*\s+туториал\p{L}*)(?![\p{L}\p{N}])/iu,
      },
      {
        id: 'listicle_ranking',
        re: /(?<![\p{L}\p{N}])(?:listicles?|tier[\s-]?list|ranking\s+videos?|listen[- ]?videos?|ranking[- ]?videos?|videoclipuri\s+tip\s+lista|clasamente|videos?\s+de\s+ranking|videos?\s+de\s+listas|videos?\s+classement|video\s+classifica|videos?\s+de\s+classificacao|списк\p{L}*\s+советов|рейтинг\p{L}*\s+видео)(?![\p{L}\p{N}])/iu,
      },
      {
        id: 'behind_the_scenes',
        re: /(?<![\p{L}\p{N}])(?:behind[\s-]?the[\s-]?scenes(?:\s+(?:process|scripts?|videos?))?|blick\s+hinter\s+die\s+kulissen|hinter\s+den\s+kulissen|din\s+culise|detras\s+de\s+camaras|coulisses|dietro\s+le\s+quinte|bastidores|закулисье)(?![\p{L}\p{N}])/iu,
      },
      {
        id: 'case_study',
        re: /(?<![\p{L}\p{N}])(?:case\s+stud(?:y|ies)|fallstudien?|studii?\s+de\s+caz|estudios?\s+de\s+caso|etudes?\s+de\s+cas|casi\s+studio|estudos?\s+de\s+caso|разбор\s+кейс\p{L}*)(?![\p{L}\p{N}])/iu,
      },
      {
        id: 'challenge_experiment',
        re: /(?<![\p{L}\p{N}])(?:challenge\s+videos?|experiment\s+videos?|challenge[- ]?videos?|provocari|videos?\s+de\s+retos?|videos?\s+defi|video\s+sfida|videos?\s+de\s+desafio|челлендж\p{L}*)(?![\p{L}\p{N}])/iu,
      },
    ];
    for (const am of archetypeMatchers) {
      if (am.re.test(foldedText)) {
        const norm = normalizePreferenceProposal(
          {
            category: 'disliked_archetype',
            value: am.id,
            reason: strings.reasonArchetype,
          },
          resolvedLang
        );
        if (norm) rawProposals.push(norm);
      }
    }
  }

  // 3. Explicit durable memory rules across all 8 languages — ALWAYS evaluated per independent clause
  //    (NEVER short-circuited when a taboo word or format preference also matched in the same prompt!)
  const splitIndependentPreferenceClauses = (input: string): string[] => {
    // Protect quoted substrings while splitting on clause boundaries
    const quotes: string[] = [];
    const masked = input.replace(/(["'«»„“”][^"'«»„“”]{1,60}["'«»„“”])/gu, (m) => {
      const idx = quotes.push(m) - 1;
      return `__Q${idx}__`;
    });
    const rawParts = masked.split(
      /(?:[;.!?]+|\s*,\s*(?:and|und|si|y|et|e|и|а\s+также|plus|also)\s+|\s+(?:and\s+also|and|und|si|y|et|e|и|а\s+также)\s+(?=(?:keep|always|never|make\s+sure|limit|avoid|stop|don't|do\s+not|use|write|start|open|end|remember|prefer|hooks?|halte|immer|nie|pastreaza|intotdeauna|niciodata|manten|siempre|nunca|garde|toujours|ne\s+jamais|tieni|sempre|non\s+|mantenha|держи|всегда|никогда|не\s+|хуки|сценари)))/iu
    );
    return rawParts
      .map((part) =>
        part
          .replace(/__Q(\d+)__/g, (_m, idx) => quotes[Number(idx)] || '')
          .trim()
      )
      .filter((part) => part.length >= 6);
  };

  const extractedTabooValues = new Set(
    rawProposals
      .filter((p) => p.category === 'taboo_word')
      .map((p) => foldForMatch(p.value))
  );

  const clauses = splitIndependentPreferenceClauses(foldedText);
  const clauseList = clauses.length > 0 ? clauses : [foldedText];

  const explicitRuleClauseRe =
    /(?<![\p{L}\p{N}])(?:remember\s+(?:that\s+)?|always\s+(?:keep|use|start|write|frame|open|end|make|limit)\s+|never\s+(?:start|open|end|use|write|include|suggest|go\s+over)\s+|keep\s+(?:my\s+)?(?:hooks?|intros?|openers?|scripts?|beats?|captions?|ctas?|videos?|reels?|pacing|sentences?|lines?)\s+|make\s+sure\s+(?:my\s+)?(?:hooks?|scripts?|videos?|pacing)\s+|limit\s+(?:my\s+)?(?:hooks?|scripts?|beats?)\s+|stop\s+doing\s+|i\s+prefer\s+|merk(?:e)?\s+dir(?:,\s*dass)?\s+|immer\s+|halte\s+(?:meine\s+)?(?:hooks?|einstiege|skripte)\s+|nie(?:mals)?\s+|hor\s+auf(?:,\s*)?\s+|ich\s+bevorzuge\s+|tine\s+minte(?:\s+ca)?\s+|retine(?:\s+ca)?\s+|pastreaza\s+(?:hook-?urile|intro-?urile|scripturile)\s+|intotdeauna\s+|niciodata\s+|nu\s+mai\s+|prefer\s+|recuerda\s+que\s+|manten\s+(?:los\s+|mis\s+)?(?:ganchos?|hooks?|guiones?)\s+|siempre\s+|nunca\s+|deja\s+de\s+|prefiero\s+|retiens\s+que\s+|souviens-toi\s+que\s+|garde\s+(?:les\s+|mes\s+)?(?:accroches?|hooks?|scripts?)\s+|toujours\s+|ne\s+jamais\s+|arrete\s+(?:de|d')\s*|je\s+prefere\s+|ricorda\s+che\s+|tieni\s+(?:gli\s+|i\s+)?(?:hook|script)\s+|sempre\s+|non\s+(?:usare|fare|dire|scrivere)\s+mai\s+|smetti\s+di\s+|preferisco\s+|lembre(?:-se)?\s+(?:de\s+)?que\s+|mantenha\s+(?:os\s+|meus\s+)?(?:ganchos?|hooks?|roteiros?)\s+|sempre\s+|nunca\s+|pare\s+de\s+|prefiro\s+|запомни(?:,\s*что)?\s+|держи\s+(?:мои\s+)?(?:хуки|сценарии|видео)\s+|всегда\s+|никогда\s+не\s+|перестань\s+|предпочитаю\s+)([^.!?\n]{4,140})/iu;

  const tabooOnlyClauseRe =
    /^(?:(?:never|don't|do\s+not|stop|ban|hate|benutze\s+nie|verwende\s+nie|nutze\s+nie|nu\s+(?:mai\s+)?folosi|nunca\s+uses?|n'utilise\s+jamais|non\s+usare\s+mai|nunca\s+use|никогда\s+не\s+используй|не\s+используй|запрети)\b[^.!?\n]*)$/iu;

  for (const clause of clauseList) {
    // Skip a clause if it is purely the taboo-word clause already captured in step 1
    const isPureTabooClause =
      extractedTabooValues.size > 0 &&
      tabooOnlyClauseRe.test(clause) &&
      Array.from(extractedTabooValues).some((tw) => clause.includes(tw)) &&
      !/(?:hook|intro|opener|under\s+\d+|max\s+\d+|less\s+than\s+\d+|unter\s+\d+|sub\s+\d+|menos\s+de\s+\d+|sous\s+\d+|sotto\s+\d+|abaixo\s+de\s+\d+|короче\s+\d+|до\s+\d+\s+слов|pacing|wpm|seconds?)/iu.test(
        clause
      );
    if (isPureTabooClause) continue;

    const explicitRuleMatch = clause.match(explicitRuleClauseRe);
    if (explicitRuleMatch?.[0]) {
      const cleanedRule = cleanText(
        explicitRuleMatch[0].replace(
          /^(?:remember\s+(?:that\s+)?|merk(?:e)?\s+dir(?:,\s*dass)?\s+|tine\s+minte(?:\s+ca)?\s+|retine(?:\s+ca)?\s+|recuerda\s+que\s+|retiens\s+que\s+|souviens-toi\s+que\s+|ricorda\s+che\s+|lembre(?:-se)?\s+(?:de\s+)?que\s+|запомни(?:,\s*что)?\s+)/iu,
          ''
        ),
        150
      );
      if (cleanedRule.length >= 8) {
        const ruleText = cleanedRule.charAt(0).toUpperCase() + cleanedRule.slice(1);
        const norm = normalizePreferenceProposal(
          {
            category: 'memory_rule',
            value: ruleText,
            displayLabel: ruleText,
            reason: strings.reasonDurableRule,
          },
          resolvedLang
        );
        if (norm) rawProposals.push(norm);
      }
      continue;
    }

    if (
      rawProposals.length === 0 &&
      /(?<![\p{L}\p{N}])(?:i\s+(?:hate|dislike|don't\s+like|do\s+not\s+like)|ich\s+(?:hasse|mag\s+keine?)|urasc|nu-mi\s+plac(?:e)?|odio|no\s+me\s+gustan?|je\s+(?:deteste|n'aime\s+pas)|non\s+mi\s+piac(?:e|ciono)|odeio|nao\s+gosto\s+de|(?:я\s+)?(?:ненавижу|не\s+люблю))\s+([^.!?\n]{5,90})/iu.test(
        clause
      )
    ) {
      const m = clause.match(
        /(?<![\p{L}\p{N}])(?:i\s+(?:hate|dislike|don't\s+like|do\s+not\s+like)|ich\s+(?:hasse|mag\s+keine?)|urasc|nu-mi\s+plac(?:e)?|odio|no\s+me\s+gustan?|je\s+(?:deteste|n'aime\s+pas)|non\s+mi\s+piac(?:e|ciono)|odeio|nao\s+gosto\s+de|(?:я\s+)?(?:ненавижу|не\s+люблю))\s+([^.!?\n]{5,90})/iu
      );
      const target = cleanText(m?.[1] || '', 90);
      // Skip vague deictics like "this" or "this script type" unless the LLM supplies concrete context
      if (
        target.length >= 5 &&
        !/^(?:this|that|it|these|those|das|dies|asta|esto|eso|ca|ceci|questo|isso|это)(?:\s+(?:one|line|part|sentence|draft|zeile|linie|linea|ligne|riga|linha|строку))?$/iu.test(
          target
        )
      ) {
        const ruleText = strings.avoidGenericRule(target).slice(0, 150);
        const norm = normalizePreferenceProposal(
          {
            category: 'memory_rule',
            value: ruleText,
            displayLabel: ruleText,
            reason: strings.reasonDislike,
          },
          resolvedLang
        );
        if (norm) rawProposals.push(norm);
      }
    }
  }

  return sanitizeAndDedupeProposals(rawProposals, existing, 5, resolvedLang);
}

/**
 * Strips any hidden `<brain_preference_proposals>[...]</brain_preference_proposals>` block
 * emitted by the model so raw JSON/IDs NEVER leak into visible chat prose, and parses valid proposals.
 */
export function extractAndStripPreferenceProposalBlock(
  replyText: string,
  existing?: ExistingPreferencesFilterContext | null
): { cleanText: string; proposals: BrainPreferenceProposal[] } {
  const text = String(replyText || '');
  const extractedRaw: unknown[] = [];

  const cleanText = text
    .replace(
      /<brain_preference_proposals>\s*([\s\S]*?)\s*<\/brain_preference_proposals>/gi,
      (_match, jsonBody: string) => {
        try {
          const parsed = JSON.parse(String(jsonBody || '').trim());
          if (Array.isArray(parsed)) {
            extractedRaw.push(...parsed);
          } else if (parsed && typeof parsed === 'object') {
            extractedRaw.push(parsed);
          }
        } catch {
          // Malformed model JSON is stripped silently without leaking into prose
        }
        return '';
      }
    )
    .replace(/\n{3,}/g, '\n\n')
    .trim();

  const proposals = sanitizeAndDedupeProposals(extractedRaw, existing, 3);
  return { cleanText, proposals };
}

/**
 * Detects whether a user's follow-up message is an explicit affirmative confirmation
 * to save pending preference proposals from the previous assistant turn.
 */
export function isAffirmativePreferenceConfirmation(
  userMessage: string,
  pendingProposals?: unknown[]
): boolean {
  if (!Array.isArray(pendingProposals) || pendingProposals.length === 0) return false;
  const clean = foldForMatch(
    String(userMessage || '')
      .trim()
      .toLowerCase()
      .replace(/[.!?]+$/g, '')
      .trim()
  );
  if (!clean || clean.length > 90) return false;

  // Reject explicit negatives or caveats across all 8 languages
  if (
    /(?<![\p{L}\p{N}])(?:no|nope|nah|don't|do\s+not|cancel|dismiss|skip|never\s*mind|wait|not\s+now|nein|nicht|abbrechen|uberspringen|nu|anuleaza|cancelar|ahora\s+no|non|annuler|pas\s+maintenant|annulla|nao|agora\s+nao|нет|не\s+надо|не\s+сохраняй|отмен[аи]|пропусти)(?![\p{L}\p{N}])/iu.test(
      clean
    )
  ) {
    return false;
  }

  return (
    /^(?:yes|yeah|yep|yup|sure|ok|okay|please|definitely|absolutely|go\s+ahead|do\s+it|save\s+it|save\s+them|save\s+to\s+brain|yes\s+please|yes,?\s+save(?:\s+it|\s+them|\s+that|\s+those|\s+to\s+brain)?|sure,?\s+save(?:\s+it|\s+them|\s+that|\s+those)?|yeah,?\s+save(?:\s+it|\s+them|\s+that|\s+those)?|please\s+save(?:\s+it|\s+them|\s+that|\s+those)?|add\s+(?:it|them)\s+to\s+(?:my\s+)?brain|ja|ja,?\s+bitte|ja,?\s+speicher(?:n|e)?(?:\s+es|\s+das)?|speichern|klar|gerne|da|da,?\s+salveaza(?:\s+in\s+brain)?|salveaza|sigur|si|si,?\s+por\s+favor|si,?\s+guardalo|guardar|claro|oui|oui,?\s+s'il\s+te\s+plait|oui,?\s+enregistre(?:-le)?|enregistre|bien\s+sur|si,?\s+salva(?:lo)?|salva|certo|sim|sim,?\s+por\s+favor|sim,?\s+salv[ae]|salvar|да|да,?\s+пожалуйста|да,?\s+сохрани(?:\s+в\s+мозг)?|сохрани(?:\s+это)?|конечно|ладно)(?![\p{L}\p{N}])/iu.test(
      clean
    ) ||
    /(?<![\p{L}\p{N}])(?:yes|sure|yeah|yep|please|ja|da|si|oui|sim|да|конечно)(?![\p{L}\p{N}]).*(?<![\p{L}\p{N}])(?:save|remember|add|speicher\p{L}*|merk\p{L}*|salveaz\p{L}*|guard\p{L}*|enregistr\p{L}*|salv\p{L}*|сохран\p{L}*|запомн\p{L}*|добав\p{L}*)(?![\p{L}\p{N}])/iu.test(
      clean
    )
  );
}

/**
 * Pure reducer applying committed preference proposals onto a profile's preference snapshot.
 * Used by both server persistence and unit tests.
 */
export function applyPreferenceProposalsToSnapshot(
  current: ProfileBrainPreferencesSnapshot,
  rawProposals: unknown[],
  uiLanguage?: UiLanguage | string | null
): {
  savedCount: number;
  appliedProposals: BrainPreferenceProposal[];
  updatedPreferences: ProfileBrainPreferencesSnapshot;
} {
  const resolvedLang = uiLanguage ? normalizeUiLanguage(uiLanguage) : 'en';
  const strings = LOCALIZED_BRAIN_PREFERENCE_STRINGS[resolvedLang];
  const normalizedList = sanitizeAndDedupeProposals(rawProposals, null, 5, uiLanguage);

  const tabooWords = [...dedupeStringsCaseInsensitive(current.tabooWords, 30, 48)];
  const dislikedFormats = [...dedupeStringsCaseInsensitive(current.dislikedFormats, 20, 64)];
  const dislikedStyles = [...dedupeStringsCaseInsensitive(current.dislikedStyles, 20, 64)];
  const dislikedArchetypes = [...dedupeStringsCaseInsensitive(current.dislikedArchetypes, 20, 64)];
  const creatorMemory: CreatorMemoryStore = sanitizeCreatorMemoryStore(
    current.creatorMemory || createEmptyCreatorMemoryStore()
  );

  const existingMemoryRuleTexts = [
    ...dedupeStringsCaseInsensitive(current.creatorMemoryRules, 24, 160),
    ...creatorMemory.avoidList.map((r) => r.text),
    ...creatorMemory.provenPatterns.map((r) => r.text),
    ...creatorMemory.activeContext.map((r) => r.text),
  ];

  const appliedProposals: BrainPreferenceProposal[] = [];
  const nowIso = new Date().toISOString();

  for (const proposal of normalizedList) {
    const valLower = proposal.value.toLowerCase();

    if (proposal.category === 'taboo_word') {
      if (!tabooWords.some((w) => w.toLowerCase() === valLower)) {
        tabooWords.push(proposal.value);
        appliedProposals.push(proposal);
      }
      continue;
    }

    if (proposal.category === 'disliked_format') {
      const norm = normalizeVideoFormat(proposal.value);
      if (norm) {
        if (!dislikedFormats.some((f) => (normalizeVideoFormat(f) || f.toLowerCase()) === norm)) {
          dislikedFormats.push(norm);
          appliedProposals.push({ ...proposal, value: norm, displayLabel: getVideoFormatLabel(norm) });
        }
      } else {
        const fallbackRule = strings.avoidFormatRule(proposal.value).slice(0, 160);
        if (!existingMemoryRuleTexts.some((r) => r.toLowerCase() === fallbackRule.toLowerCase())) {
          const newRule: CreatorMemoryRule = {
            id: `pref-rule-${Date.now()}-${appliedProposals.length + 1}`,
            category: 'avoidList',
            memoryGroup: 'rules_preferences',
            text: fallbackRule,
            source: 'user',
            priority: 85,
            updatedAtIso: nowIso,
          };
          creatorMemory.avoidList = [newRule, ...creatorMemory.avoidList].slice(0, 20);
          existingMemoryRuleTexts.push(fallbackRule);
          appliedProposals.push({
            ...proposal,
            category: 'memory_rule',
            value: fallbackRule,
            displayLabel: fallbackRule,
          });
        }
      }
      continue;
    }

    if (proposal.category === 'disliked_style') {
      const norm = normalizeEditingStyle(proposal.value);
      if (norm) {
        if (!dislikedStyles.some((s) => (normalizeEditingStyle(s) || s.toLowerCase()) === norm)) {
          dislikedStyles.push(norm);
          appliedProposals.push({ ...proposal, value: norm, displayLabel: getEditingStyleLabel(norm) });
        }
      } else {
        const fallbackRule = strings.avoidStyleRule(proposal.value).slice(0, 160);
        if (!existingMemoryRuleTexts.some((r) => r.toLowerCase() === fallbackRule.toLowerCase())) {
          const newRule: CreatorMemoryRule = {
            id: `pref-rule-${Date.now()}-${appliedProposals.length + 1}`,
            category: 'avoidList',
            memoryGroup: 'rules_preferences',
            text: fallbackRule,
            source: 'user',
            priority: 85,
            updatedAtIso: nowIso,
          };
          creatorMemory.avoidList = [newRule, ...creatorMemory.avoidList].slice(0, 20);
          existingMemoryRuleTexts.push(fallbackRule);
          appliedProposals.push({
            ...proposal,
            category: 'memory_rule',
            value: fallbackRule,
            displayLabel: fallbackRule,
          });
        }
      }
      continue;
    }

    if (proposal.category === 'disliked_archetype') {
      const norm = normalizeContentArchetype(proposal.value);
      if (norm) {
        if (!dislikedArchetypes.some((a) => (normalizeContentArchetype(a) || a.toLowerCase()) === norm)) {
          dislikedArchetypes.push(norm);
          appliedProposals.push({
            ...proposal,
            value: norm,
            displayLabel: getContentArchetypeLabel(norm),
          });
        }
      } else {
        const fallbackRule = strings.avoidArchetypeRule(proposal.value).slice(0, 160);
        if (!existingMemoryRuleTexts.some((r) => r.toLowerCase() === fallbackRule.toLowerCase())) {
          const newRule: CreatorMemoryRule = {
            id: `pref-rule-${Date.now()}-${appliedProposals.length + 1}`,
            category: 'avoidList',
            memoryGroup: 'rules_preferences',
            text: fallbackRule,
            source: 'user',
            priority: 85,
            updatedAtIso: nowIso,
          };
          creatorMemory.avoidList = [newRule, ...creatorMemory.avoidList].slice(0, 20);
          existingMemoryRuleTexts.push(fallbackRule);
          appliedProposals.push({
            ...proposal,
            category: 'memory_rule',
            value: fallbackRule,
            displayLabel: fallbackRule,
          });
        }
      }
      continue;
    }

    // memory_rule
    const ruleText = cleanText(proposal.value, 160);
    if (!ruleText) continue;
    const isDuplicate = existingMemoryRuleTexts.some(
      (r) =>
        r.toLowerCase().replace(/^(avoid|proven|active):\s*/i, '').trim() ===
        ruleText.toLowerCase().replace(/^(avoid|proven|active):\s*/i, '').trim()
    );
    if (!isDuplicate) {
      const isAvoid =
        /^(?:avoid|never|don't|do\s+not|no\s+|stop\s+|nie(?:mals)?\s+|vermeid\p{L}*\s+|hör\s+auf|nu\s+mai\s+|niciodată\s+|evită\s+|nunca\s+|evita\s+|deja\s+de\s+|jamais\s+|ne\s+jamais\s+|évite\s+|arrête\s+|non\s+.*mai\s+|smetti\s+di\s+|pare\s+de\s+|никогда\s+не\s+|избегай\s+|не\s+используй\s+|перестань\s+)/iu.test(
          ruleText
        );
      const newRule: CreatorMemoryRule = {
        id: `pref-rule-${Date.now()}-${appliedProposals.length + 1}`,
        category: isAvoid ? 'avoidList' : 'provenPatterns',
        memoryGroup: 'rules_preferences',
        text: ruleText,
        source: 'user',
        priority: 85,
        updatedAtIso: nowIso,
      };
      if (isAvoid) {
        creatorMemory.avoidList = [newRule, ...creatorMemory.avoidList].slice(0, 20);
      } else {
        creatorMemory.provenPatterns = [newRule, ...creatorMemory.provenPatterns].slice(0, 20);
      }
      existingMemoryRuleTexts.push(ruleText);
      appliedProposals.push({ ...proposal, value: ruleText, displayLabel: ruleText });
    }
  }

  creatorMemory.updatedAtIso = nowIso;
  const flattenedMemoryRules = dedupeStringsCaseInsensitive(
    [
      ...creatorMemory.provenPatterns.map((r) => r.text),
      ...creatorMemory.avoidList.map((r) => r.text),
      ...creatorMemory.activeContext.map((r) => r.text),
    ],
    24,
    160
  );

  return {
    savedCount: appliedProposals.length,
    appliedProposals,
    updatedPreferences: {
      tabooWords: tabooWords.slice(0, 30),
      dislikedFormats: dislikedFormats.slice(0, 20),
      dislikedStyles: dislikedStyles.slice(0, 20),
      dislikedArchetypes: dislikedArchetypes.slice(0, 20),
      creatorMemoryRules: flattenedMemoryRules,
      creatorMemory,
    },
  };
}

/**
 * Pure reducer removing a single preference from a profile's preference snapshot.
 */
export function removePreferenceFromSnapshot(
  current: ProfileBrainPreferencesSnapshot,
  category: BrainPreferenceCategory,
  rawValue: string
): ProfileBrainPreferencesSnapshot {
  const target = cleanText(rawValue, 160);
  const targetLower = target.toLowerCase();

  let tabooWords = dedupeStringsCaseInsensitive(current.tabooWords, 30, 48);
  let dislikedFormats = dedupeStringsCaseInsensitive(current.dislikedFormats, 20, 64);
  let dislikedStyles = dedupeStringsCaseInsensitive(current.dislikedStyles, 20, 64);
  let dislikedArchetypes = dedupeStringsCaseInsensitive(current.dislikedArchetypes, 20, 64);
  const creatorMemory: CreatorMemoryStore = sanitizeCreatorMemoryStore(
    current.creatorMemory || createEmptyCreatorMemoryStore()
  );

  if (category === 'taboo_word') {
    tabooWords = tabooWords.filter((w) => w.toLowerCase() !== targetLower);
  } else if (category === 'disliked_format') {
    const normTarget = normalizeVideoFormat(target) || targetLower;
    dislikedFormats = dislikedFormats.filter(
      (f) => (normalizeVideoFormat(f) || f.toLowerCase()) !== normTarget
    );
  } else if (category === 'disliked_style') {
    const normTarget = normalizeEditingStyle(target) || targetLower;
    dislikedStyles = dislikedStyles.filter(
      (s) => (normalizeEditingStyle(s) || s.toLowerCase()) !== normTarget
    );
  } else if (category === 'disliked_archetype') {
    const normTarget = normalizeContentArchetype(target) || targetLower;
    dislikedArchetypes = dislikedArchetypes.filter(
      (a) => (normalizeContentArchetype(a) || a.toLowerCase()) !== normTarget
    );
  } else if (category === 'memory_rule') {
    const stripPrefix = (s: string) =>
      s.trim().toLowerCase().replace(/^(avoid|proven|active):\s*/i, '').trim();
    const cleanTarget = stripPrefix(target);
    const matches = (r: CreatorMemoryRule) =>
      r.text.toLowerCase() === targetLower || stripPrefix(r.text) === cleanTarget;
    creatorMemory.provenPatterns = creatorMemory.provenPatterns.filter((r) => !matches(r));
    creatorMemory.avoidList = creatorMemory.avoidList.filter((r) => !matches(r));
    creatorMemory.activeContext = creatorMemory.activeContext.filter((r) => !matches(r));
    creatorMemory.updatedAtIso = new Date().toISOString();
  }

  const flattenedMemoryRules = dedupeStringsCaseInsensitive(
    [
      ...creatorMemory.provenPatterns.map((r) => r.text),
      ...creatorMemory.avoidList.map((r) => r.text),
      ...creatorMemory.activeContext.map((r) => r.text),
    ],
    24,
    160
  );

  return {
    tabooWords,
    dislikedFormats,
    dislikedStyles,
    dislikedArchetypes,
    creatorMemoryRules: flattenedMemoryRules,
    creatorMemory,
  };
}

function asRecord(val: unknown): Record<string, unknown> | null {
  return val && typeof val === 'object' && !Array.isArray(val)
    ? (val as Record<string, unknown>)
    : null;
}

function extractSnapshotFromProfileRecord(
  profileRec: Record<string, unknown> | null,
  settingsPayload: Record<string, unknown> | null
): ProfileBrainPreferencesSnapshot {
  const pers = asRecord(profileRec?.personalization) || asRecord(settingsPayload?.personalization);
  const idVoice = asRecord(pers?.identityVoice);
  const aiWs = asRecord(pers?.aiWorkspace);

  const tabooWords = dedupeStringsCaseInsensitive(
    [
      ...(Array.isArray(idVoice?.tabooWords) ? idVoice.tabooWords : []),
      ...(Array.isArray(profileRec?.tabooWords) ? profileRec.tabooWords : []),
    ],
    30,
    48
  );

  const dislikedFormats = dedupeStringsCaseInsensitive(
    [
      ...(Array.isArray(profileRec?.dislikedFormats) ? profileRec.dislikedFormats : []),
      ...(Array.isArray(aiWs?.dislikedFormats) ? aiWs.dislikedFormats : []),
    ],
    20,
    64
  );

  const dislikedStyles = dedupeStringsCaseInsensitive(
    [
      ...(Array.isArray(profileRec?.dislikedStyles) ? profileRec.dislikedStyles : []),
      ...(Array.isArray(aiWs?.dislikedStyles) ? aiWs.dislikedStyles : []),
    ],
    20,
    64
  );

  const dislikedArchetypes = dedupeStringsCaseInsensitive(
    [
      ...(Array.isArray(profileRec?.dislikedArchetypes) ? profileRec.dislikedArchetypes : []),
      ...(Array.isArray(aiWs?.dislikedArchetypes) ? aiWs.dislikedArchetypes : []),
    ],
    20,
    64
  );

  const rawMem = profileRec?.creatorMemory ?? settingsPayload?.creatorMemory;
  const creatorMemory = sanitizeCreatorMemoryStore(rawMem || createEmptyCreatorMemoryStore());

  const creatorMemoryRules = dedupeStringsCaseInsensitive(
    [
      ...creatorMemory.provenPatterns.map((r) => r.text),
      ...creatorMemory.avoidList.map((r) => r.text),
      ...creatorMemory.activeContext.map((r) => r.text),
    ],
    24,
    160
  );

  return {
    tabooWords,
    dislikedFormats,
    dislikedStyles,
    dislikedArchetypes,
    creatorMemoryRules,
    creatorMemory,
  };
}

/**
 * Loads, mutates, and persists the active (userId, profileId) Creator DNA preferences
 * inside `workspace_settings` (and mirrors active profile `creatorMemory` to `user_profiles` when applicable).
 */
export async function mutateServerProfileBrainPreferences(params: {
  userId: string;
  profileId: string;
  mode: 'commit' | 'remove';
  proposals?: unknown[];
  removeCategory?: BrainPreferenceCategory;
  removeValue?: string;
  clientBaseline?: Partial<ProfileBrainPreferencesSnapshot>;
}): Promise<{
  persistedToDb: boolean;
  savedCount: number;
  appliedProposals: BrainPreferenceProposal[];
  updatedPreferences: ProfileBrainPreferencesSnapshot;
}> {
  const cleanUserId = cleanText(params.userId, 128);
  const cleanProfileId = cleanText(params.profileId, 96) || 'profile-primary';

  // Fallback when DB is unconfigured or guest user has no persistent DB uid
  if (!cleanUserId || !isStudioSyncBackendConfigured()) {
    const baseline: ProfileBrainPreferencesSnapshot = {
      tabooWords: dedupeStringsCaseInsensitive(params.clientBaseline?.tabooWords, 30, 48),
      dislikedFormats: dedupeStringsCaseInsensitive(params.clientBaseline?.dislikedFormats, 20, 64),
      dislikedStyles: dedupeStringsCaseInsensitive(params.clientBaseline?.dislikedStyles, 20, 64),
      dislikedArchetypes: dedupeStringsCaseInsensitive(params.clientBaseline?.dislikedArchetypes, 20, 64),
      creatorMemoryRules: dedupeStringsCaseInsensitive(params.clientBaseline?.creatorMemoryRules, 24, 160),
      creatorMemory: sanitizeCreatorMemoryStore(
        params.clientBaseline?.creatorMemory || createEmptyCreatorMemoryStore()
      ),
    };
    if (params.mode === 'commit') {
      const res = applyPreferenceProposalsToSnapshot(baseline, params.proposals || []);
      return {
        persistedToDb: false,
        savedCount: res.savedCount,
        appliedProposals: res.appliedProposals,
        updatedPreferences: res.updatedPreferences,
      };
    }
    const updated = removePreferenceFromSnapshot(
      baseline,
      params.removeCategory || 'memory_rule',
      params.removeValue || ''
    );
    return {
      persistedToDb: false,
      savedCount: 0,
      appliedProposals: [],
      updatedPreferences: updated,
    };
  }

  const storedSettings = await getWorkspaceSettingsPayload(cleanUserId);

  const settingsPayload: Record<string, unknown> = {
    ...(asRecord(storedSettings?.payload) || {}),
  };
  const profilesCollection: Record<string, unknown> = {
    ...(asRecord(settingsPayload.creatorProfiles) || {}),
  };
  const rawProfiles: Record<string, unknown>[] = Array.isArray(profilesCollection.profiles)
    ? profilesCollection.profiles
        .map((p) => asRecord(p))
        .filter((p): p is Record<string, unknown> => Boolean(p))
    : [];

  let targetIdx = rawProfiles.findIndex(
    (p) => cleanText(p.id, 96) === cleanProfileId
  );
  if (targetIdx < 0 && (cleanProfileId === 'profile-primary' || cleanProfileId === 'default')) {
    const activeFromSettings = cleanText(profilesCollection.activeProfileId, 96);
    if (activeFromSettings) {
      targetIdx = rawProfiles.findIndex((p) => cleanText(p.id, 96) === activeFromSettings);
    }
    if (targetIdx < 0 && rawProfiles.length > 0) {
      targetIdx = 0;
    }
  }

  const nowIso = new Date().toISOString();
  let targetProfile: Record<string, unknown>;
  if (targetIdx >= 0) {
    targetProfile = { ...rawProfiles[targetIdx] };
  } else {
    targetProfile = {
      id: cleanProfileId,
      name: 'Creator Studio',
      createdAt: nowIso,
      updatedAt: nowIso,
    };
    rawProfiles.push(targetProfile);
    targetIdx = rawProfiles.length - 1;
  }

  const existingSnapshot = extractSnapshotFromProfileRecord(targetProfile, settingsPayload);

  let savedCount = 0;
  let appliedProposals: BrainPreferenceProposal[] = [];
  let updatedPreferences: ProfileBrainPreferencesSnapshot;

  if (params.mode === 'commit') {
    const res = applyPreferenceProposalsToSnapshot(existingSnapshot, params.proposals || []);
    savedCount = res.savedCount;
    appliedProposals = res.appliedProposals;
    updatedPreferences = res.updatedPreferences;
  } else {
    updatedPreferences = removePreferenceFromSnapshot(
      existingSnapshot,
      params.removeCategory || 'memory_rule',
      params.removeValue || ''
    );
  }

  const prevPers = asRecord(targetProfile.personalization) || {};
  const prevIdVoice = asRecord(prevPers.identityVoice) || {};
  const prevAiWs = asRecord(prevPers.aiWorkspace) || {};

  targetProfile.personalization = {
    ...prevPers,
    identityVoice: {
      ...prevIdVoice,
      tabooWords: updatedPreferences.tabooWords,
    },
    aiWorkspace: {
      ...prevAiWs,
      dislikedFormats: updatedPreferences.dislikedFormats,
      dislikedStyles: updatedPreferences.dislikedStyles,
      dislikedArchetypes: updatedPreferences.dislikedArchetypes,
    },
  };
  targetProfile.dislikedFormats = updatedPreferences.dislikedFormats;
  targetProfile.dislikedStyles = updatedPreferences.dislikedStyles;
  targetProfile.dislikedArchetypes = updatedPreferences.dislikedArchetypes;
  targetProfile.creatorMemory = updatedPreferences.creatorMemory;
  targetProfile.updatedAt = nowIso;

  rawProfiles[targetIdx] = targetProfile;
  profilesCollection.profiles = rawProfiles;
  if (!profilesCollection.activeProfileId) {
    profilesCollection.activeProfileId = cleanText(targetProfile.id, 96) || cleanProfileId;
  }
  profilesCollection.updatedAt = nowIso;

  settingsPayload.creatorProfiles = profilesCollection;
  // Also keep top-level active settings mirror in sync if this is the active profile
  if (cleanText(profilesCollection.activeProfileId, 96) === cleanText(targetProfile.id, 96)) {
    const topPers = asRecord(settingsPayload.personalization) || {};
    const topIdVoice = asRecord(topPers.identityVoice) || {};
    const topAiWs = asRecord(topPers.aiWorkspace) || {};
    settingsPayload.personalization = {
      ...topPers,
      identityVoice: {
        ...topIdVoice,
        tabooWords: updatedPreferences.tabooWords,
      },
      aiWorkspace: {
        ...topAiWs,
        dislikedFormats: updatedPreferences.dislikedFormats,
        dislikedStyles: updatedPreferences.dislikedStyles,
        dislikedArchetypes: updatedPreferences.dislikedArchetypes,
      },
    };
    settingsPayload.creatorMemory = updatedPreferences.creatorMemory;
  }
  settingsPayload.updatedAt = nowIso;

  await upsertWorkspaceSettings(cleanUserId, settingsPayload);

  // Mirror creatorMemory to user_profiles when this is the active profile (non-fatal)
  if (cleanText(profilesCollection.activeProfileId, 96) === cleanText(targetProfile.id, 96)) {
    try {
      const existingUserProfile = await getUserProfile(cleanUserId);
      if (existingUserProfile) {
        await upsertUserProfile(cleanUserId, {
          ...existingUserProfile,
          aiContext: {
            ...existingUserProfile.aiContext,
            creatorMemory: updatedPreferences.creatorMemory,
          },
        });
      }
    } catch {
      // Non-fatal mirror
    }
  }

  return {
    persistedToDb: true,
    savedCount,
    appliedProposals,
    updatedPreferences,
  };
}

/**
 * Builds the concise conversational preference-detection instructions for Global AI Agent
 * and AI Agent Board so they propose durable preferences without silent writes or JSON leakage.
 */
export function buildConversationalPreferenceDetectionPrompt(params: {
  mode: 'global_agent' | 'agent_board';
  profileName?: string;
  existing: ExistingPreferencesFilterContext;
  committedJustNow?: BrainPreferenceProposal[];
}): string {
  const { mode, profileName, existing, committedJustNow } = params;
  const profileLabel = profileName ? `"${profileName}"` : 'this profile';

  const formatList = VIDEO_DELIVERY_FORMATS.map((f) => `${f.id} (${f.label})`).join(', ');
  const styleList = VIDEO_EDITING_STYLES.map((s) => `${s.id} (${s.label})`).join(', ');
  const archetypeList = VIDEO_CONTENT_ARCHETYPES.map((a) => `${a.id} (${a.label})`).join(', ');

  const alreadySavedLines: string[] = [];
  if (existing.tabooWords?.length) {
    alreadySavedLines.push(`- Already saved Taboo Words: ${existing.tabooWords.join(', ')}`);
  }
  if (existing.dislikedFormats?.length) {
    alreadySavedLines.push(`- Already saved Disliked Formats: ${existing.dislikedFormats.join(', ')}`);
  }
  if (existing.dislikedStyles?.length) {
    alreadySavedLines.push(`- Already saved Disliked Styles: ${existing.dislikedStyles.join(', ')}`);
  }
  if (existing.dislikedArchetypes?.length) {
    alreadySavedLines.push(`- Already saved Disliked Archetypes: ${existing.dislikedArchetypes.join(', ')}`);
  }

  const lines: string[] = [
    'CONVERSATIONAL CREATOR BRAIN LEARNING (CONFIRM-TO-SAVE — ZERO SILENT WRITES):',
  ];

  if (committedJustNow && committedJustNow.length > 0) {
    lines.push(
      `- CONFIRMED JUST NOW: The user just confirmed saving these preference(s) to ${profileLabel}'s Creator Brain: ${committedJustNow
        .map((p) => `${BRAIN_PREFERENCE_CATEGORY_LABELS[p.category]}: "${p.displayLabel}"`)
        .join('; ')}. Confirm briefly and clearly what was saved, and let them know they can Undo or edit it anytime in Creator DNA.`
    );
  }

  lines.push(
    `- Whenever the user expresses a DURABLE, general preference or dislike about a word/phrase they never want used ("taboo_word"), a video/script format they dislike ("disliked_format"), an editing/visual style they dislike ("disliked_style"), a content archetype/hook style they dislike ("disliked_archetype"), or a recurring creative rule ("memory_rule"):`,
    `  1. Acknowledge it naturally in your reply and ask one short, direct confirmation question (e.g., "Want me to save 'avoid fast-cut edits' and 'never use hustle' to ${profileLabel}'s Creator Brain so all tools remember?").`,
    mode === 'global_agent'
      ? '  2. Call the `memory_and_preferences` tool with `action: "propose_preference"` and up to 3 structured items in `proposals` (NEVER silently mutate Creator DNA or Creator Memory without confirmation). NEVER print raw JSON or internal taxonomy IDs in visible chat text.'
      : '  2. Append a hidden tag at the very end of your response (it is stripped before showing the user) with up to 3 structured items: <brain_preference_proposals>[{"category":"disliked_style","value":"fast_cut_retention","displayLabel":"Fast-Cut Retention Edit","reason":"User dislikes fast-cut edits"}]</brain_preference_proposals>. NEVER mention this tag or print raw JSON/IDs in your visible prose.',
    `- Canonical Format IDs: ${formatList}`,
    `- Canonical Editing Style IDs: ${styleList}`,
    `- Canonical Archetype IDs: ${archetypeList}`,
    '- ANTI-SPAM GUARD: NEVER propose saving one-off local edits (e.g., "make sentence 2 shorter", "change this topic to coffee") and NEVER propose anything already saved below. Max 3 proposals per turn.',
    ...alreadySavedLines,
  );

  return lines.join('\n');
}
