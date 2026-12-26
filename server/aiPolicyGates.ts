/**
 * Deterministic AI Agent Policy Gates, Spoken Runtime Math, Output Hygiene Sanitizer,
 * Search Intent Gate, Reference Video Filter, and Canonical YouTuMax Route Manifest.
 */

import { normalizeUiLanguage, type UiLanguage } from '../src/i18n/supportedLanguages.ts';
import { foldForMatch } from '../src/utils/textFoldUtils.ts';

function detectPolicyTextLanguage(text: string, languageHint?: string | null): UiLanguage {
  const hint = String(languageHint || '').trim().toLowerCase();
  if (hint) {
    if (hint === 'ru' || hint === 'rus' || hint.startsWith('ru-') || hint.startsWith('ru_') || /russian|русск/i.test(hint)) {
      return 'ru';
    }
    if (hint === 'de' || hint === 'deu' || hint === 'ger' || hint.startsWith('de-') || hint.startsWith('de_') || /german|deutsch/i.test(hint)) {
      return 'de';
    }
    if (hint === 'ro' || hint === 'ron' || hint === 'rum' || hint.startsWith('ro-') || hint.startsWith('ro_') || /romanian|rom[âa]n/i.test(hint)) {
      return 'ro';
    }
    if (hint === 'es' || hint === 'spa' || hint.startsWith('es-') || hint.startsWith('es_') || /spanish|espa[ñn]ol/i.test(hint)) {
      return 'es';
    }
    if (hint === 'fr' || hint === 'fra' || hint === 'fre' || hint.startsWith('fr-') || hint.startsWith('fr_') || /french|fran[çc]ais/i.test(hint)) {
      return 'fr';
    }
    if (hint === 'it' || hint === 'ita' || hint.startsWith('it-') || hint.startsWith('it_') || /italian|italiano/i.test(hint)) {
      return 'it';
    }
    if (hint === 'pt' || hint === 'por' || hint.startsWith('pt-') || hint.startsWith('pt_') || /portuguese|portugu[êe]s/i.test(hint)) {
      return 'pt';
    }
    if (hint === 'en' || hint === 'eng' || hint.startsWith('en-') || hint.startsWith('en_') || /english/i.test(hint)) {
      return 'en';
    }
    const normalized = normalizeUiLanguage(hint);
    if (normalized !== 'en') return normalized;
  }

  const sample = String(text || '');
  if (/[\u0400-\u04FF]/.test(sample)) return 'ru';
  if (
    /(?<![\p{L}\p{N}])(?:dauer|sekunden|wörter|worte|gesprochen|visuell|bildschirmtext|nicht|aber|oder|über)(?![\p{L}\p{N}])/iu.test(
      sample
    )
  ) {
    return 'de';
  }
  if (
    /(?<![\p{L}\p{N}])(?:durat[ăa]|secunde|cuvinte|vizual|text\s+pe\s+ecran|pentru|despre|replic[ăa])(?![\p{L}\p{N}])/iu.test(
      sample
    )
  ) {
    return 'ro';
  }
  if (
    /(?<![\p{L}\p{N}])(?:duraci[óo]n|segundos|palabras|guion|gui[óo]n|locuci[óo]n|hablado|texto\s+en\s+pantalla)(?![\p{L}\p{N}])/iu.test(
      sample
    )
  ) {
    return 'es';
  }
  if (
    /(?<![\p{L}\p{N}])(?:dur[ée]e|secondes|mots|voix\s+off|visuel|texte\s+[àa]\s+l['’][ée]cran|parl[ée])(?![\p{L}\p{N}])/iu.test(
      sample
    )
  ) {
    return 'fr';
  }
  if (
    /(?<![\p{L}\p{N}])(?:durata|secondi|parole|visivo|testo\s+(?:su|a)\s+schermo|parlato|voce\s+fuori\s+campo)(?![\p{L}\p{N}])/iu.test(
      sample
    )
  ) {
    return 'it';
  }
  if (
    /(?<![\p{L}\p{N}])(?:dura[çc][ãa]o|palavras|roteiro|locu[çc][ãa]o|falado|texto\s+na\s+tela|c[âa]mera)(?![\p{L}\p{N}])/iu.test(
      sample
    )
  ) {
    return 'pt';
  }
  return 'en';
}

export interface TabooScanResult {
  matched: string[];
  clean: boolean;
}

export interface SpokenRuntimeMetrics {
  spokenWords: number;
  wpm: number;
  actualSeconds: number;
  exactSeconds: number;
}

export interface DurationValidationResult {
  metrics: SpokenRuntimeMetrics;
  targetSeconds: number | null;
  withinTolerance: boolean;
  needsTrimPass: boolean;
  exactIntegerPossible: boolean;
}

/* -------------------------------------------------------------------------- */
/* A. Deterministic Taboo Word Scanner & Enforcer                              */
/* -------------------------------------------------------------------------- */

const DIAGNOSTIC_TABOO_RECALL_PATTERNS: RegExp[] = [
  /(?<![\p{L}\p{N}])(?:what\s+(?:are|is)\s+(?:my|our)\s+(?:taboo|banned|forbidden|avoid(?:ed)?)\s+(?:words?|phrases?|terms?|list)|welche\s+(?:(?:wörter|begriffe)\s+sind\s+(?:verboten|tabu)|(?:verbotenen|tabu)[- ]?(?:wörter|begriffe))|care\s+sunt\s+cuvintele\s+mele\s+(?:interzise|tabu)|cuáles\s+son\s+mis\s+palabras\s+(?:prohibidas|tabú)|quels\s+sont\s+mes\s+mots\s+(?:interdits|tabous)|quali\s+sono\s+le\s+mie\s+parole\s+(?:vietate|tabù)|quais\s+são\s+minhas\s+palavras\s+(?:proibidas|tabu)|какие\s+(?:у\s+меня\s+)?(?:запрещ[её]нн\p{L}*|табу)\s*(?:слова|фразы)?)(?![\p{L}\p{N}])/iu,
  /(?<![\p{L}\p{N}])(?:(?:list|show|repeat|read\s+back|tell\s+me)\s+(?:my|our)\s+(?:taboo|banned|forbidden|words?\s+to\s+avoid)|(?:zeig|liste)\s+(?:mir\s+)?meine\s+(?:verbotenen|tabu)\s*wörter|(?:arată|listează)\s+cuvintele\s+interzise|(?:muestra|lista)\s+mis\s+palabras\s+prohibidas|(?:montre|liste)\s+mes\s+mots\s+interdits|(?:mostra|elenca)\s+le\s+mie\s+parole\s+vietate|(?:mostre|liste)\s+minhas\s+palavras\s+proibidas|(?:покажи|перечисли|назови)\s+(?:мои\s+)?(?:запрещ[её]нн\p{L}*|табу)\s*(?:слова|фразы))(?![\p{L}\p{N}])/iu,
  /(?<![\p{L}\p{N}])(?:which\s+(?:words?|phrases?)\s+(?:are|should\s+i|do\s+i)\s+(?:banned|taboo|avoid|never\s+say)|какие\s+слова\s+(?:мне\s+)?(?:нельзя|запрещено|избегать))(?![\p{L}\p{N}])/iu,
  /(?<![\p{L}\p{N}])(?:(?:my|our)\s+taboo\s+(?:words?|phrases?)|мои\s+(?:табу|запрещ[её]нн\p{L}*)\s*слова)\s*\?/iu,
];

/**
 * Returns true ONLY when the user is explicitly asking a diagnostic DNA recall question
 * about their saved taboo words list. All creative, rewrite, multi-turn, and conflicting prompts
 * return false so taboo enforcement stays strictly active.
 */
export function isDiagnosticTabooRecallPrompt(userPrompt: string): boolean {
  const clean = String(userPrompt || '').trim();
  if (!clean) return false;
  // If the prompt ALSO asks to write/draft/rewrite/script/hook/reply, it is creative, NOT pure diagnostic recall.
  if (
    /(?<![\p{L}\p{N}])(?:write|draft|rewrite|create|script|hook|caption|reply|post|carousel|story|stories|headline|copy|pitch|angle|idea|schreib|skript|scrie|escribe|guion|[ée]cris|scrivi|escreva|roteiro|напиши|перепиши|сценарий|хук|пост|карусел\p{L}*|иде[яюй])(?![\p{L}\p{N}])/iu.test(
      clean
    )
  ) {
    return false;
  }
  return DIAGNOSTIC_TABOO_RECALL_PATTERNS.some((rx) => rx.test(clean));
}

function escapeRegexLiteral(str: string): string {
  return str.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

/**
 * Builds a tolerant regex for a taboo phrase that catches punctuation, smart/straight quotes,
 * hyphenation vs spaces vs concatenation (e.g. "game-changer", "game changer", "GAME-CHANGERS",
 * `"game-changer"`), and simple plural forms (`s`/`es`).
 */
export function buildTabooTermRegex(rawTerm: string): RegExp | null {
  const cleaned = String(rawTerm || '')
    .trim()
    .replace(/^["'`“”‘’]+|["'`“”‘’]+$/g, '')
    .trim();
  if (!cleaned || cleaned.length < 2) return null;

  const tokens = cleaned
    .split(/[\s\-–—_/]+/)
    .map((t) => t.replace(/^[^\p{L}\p{N}]+|[^\p{L}\p{N}]+$/gu, ''))
    .filter(Boolean);

  if (tokens.length === 0) return null;

  const tokenParts = tokens.map((tok, idx) => {
    const isLast = idx === tokens.length - 1;
    // Strip trailing plural s/es so both singular & plural match cleanly
    const stem =
      isLast && tok.length > 3 && /s$/i.test(tok) && !/(ss|us|is)$/i.test(tok)
        ? tok.slice(0, -1)
        : tok;
    const escaped = escapeRegexLiteral(stem);
    return isLast ? `${escaped}(?:e?s)?` : escaped;
  });

  // Allow spaces, hyphens, dashes, or optional zero-space join between multi-word taboo compounds
  const joined = tokenParts.join('[\\s\\-–—_"\'“”‘’]*');
  return new RegExp(`(?<![\\p{L}\\p{N}])${joined}(?![\\p{L}\\p{N}])`, 'giu');
}

/**
 * Scans text for any saved taboo words/phrases (case-insensitive, punctuation/quote/hyphen/plural aware).
 */
export function scanTextForTabooWords(text: string, tabooWords: string[]): string[] {
  if (!text || !Array.isArray(tabooWords) || tabooWords.length === 0) return [];
  const matched: string[] = [];
  const seen = new Set<string>();

  for (const rawTerm of tabooWords) {
    const term = String(rawTerm || '').trim();
    if (!term) continue;
    const key = term.toLowerCase();
    if (seen.has(key)) continue;
    const rx = buildTabooTermRegex(term);
    if (!rx) continue;
    if (rx.test(text)) {
      seen.add(key);
      matched.push(term);
    }
  }
  return matched;
}

const NEUTRAL_TABOO_REPLACEMENTS: Array<[RegExp, string]> = [
  [/game[\s\-–—_]*changers?/gi, 'practical shift'],
  [/unlock(?:ing|s|ed)?/gi, 'build'],
  [/secret\s+sauce/gi, 'core method'],
  [/skyrocket(?:ing|s|ed)?/gi, 'grow'],
  [/viral\s+hack/gi, 'repeatable structure'],
  [/mind[\s\-–—_]*blowing/gi, 'surprising'],
  [/crushing\s+it/gi, 'making steady progress'],
  [/level\s+up/gi, 'improve'],
  [/deep\s+dive/gi, 'closer look'],
  [/no[\s\-–—_]*brainer/gi, 'clear choice'],
  [/must[\s\-–—_]*have/gi, 'essential'],
  [/10x/gi, 'stronger'],
];

/**
 * Deterministically strips or replaces any detected taboo phrases (including surrounding quotes)
 * so zero banned phrases ever survive into UI replies or saved drafts.
 */
export function sanitizeTabooWordsDeterministic(
  text: string,
  tabooWords: string[],
  languageHint?: string | null
): { text: string; matched: string[]; modified: boolean } {
  const matched = scanTextForTabooWords(text, tabooWords);
  if (matched.length === 0) {
    return { text, matched: [], modified: false };
  }

  const detectedLang = detectPolicyTextLanguage(text, languageHint);
  let next = text;
  for (const term of matched) {
    const rx = buildTabooTermRegex(term);
    if (!rx) continue;

    // Check if we have a clean natural replacement (English-only buzzwords)
    let replacement: string | null = null;
    if (detectedLang === 'en' && !/[^\x00-\x7F]/.test(term)) {
      for (const [pattern, neutral] of NEUTRAL_TABOO_REPLACEMENTS) {
        if (pattern.test(term)) {
          replacement = neutral;
          pattern.lastIndex = 0;
          break;
        }
        pattern.lastIndex = 0;
      }
      if (replacement === null) {
        replacement = 'practical shift';
      }
    } else {
      // Non-English text or non-ASCII taboo term: omit cleanly rather than injecting English words
      replacement = '';
    }

    // Replace quoted occurrences cleanly first (e.g. `"GAME-CHANGER"` -> `practical shift`)
    const quotedRx = new RegExp(
      `["'“”‘’«»„]\\s*${rx.source}\\s*["'“”‘’«»„]`,
      'giu'
    );
    next = next.replace(quotedRx, replacement);
    next = next.replace(rx, replacement);
  }

  // Clean up double spaces, dangling punctuation spacing, or English article collisions
  next = next
    .replace(/[ \t]{2,}/g, ' ')
    .replace(/ +([,.;:!?])/g, '$1')
    .replace(/([(\[«„])\s+/g, '$1')
    .replace(/\s+([)\]»”])/g, '$1')
    .replace(/^\s+/gm, (m) => (m.includes('\n') ? m : ''));
  if (detectedLang === 'en') {
    next = next.replace(/\b(an)\s+(?=[bcdfghjklmnpqrstvwxyz])/gi, 'a ');
  }

  return { text: next, matched, modified: next !== text };
}

/**
 * Recursively enforces taboo policy on structured tool payloads (scripts, carousels, stories, board cards)
 * without mutating object keys or IDs.
 */
export function sanitizePayloadStringsForTaboo<T>(
  payload: T,
  tabooWords: string[],
  skipKeys = new Set(['id', 'targetId', 'scriptId', 'carouselId', 'storiesId', 'targetView', 'kind', 'type', 'toolName', 'sourceUrl', 'uri'])
): T {
  if (!payload || !Array.isArray(tabooWords) || tabooWords.length === 0) return payload;
  if (typeof payload === 'string') {
    return sanitizeTabooWordsDeterministic(payload, tabooWords).text as unknown as T;
  }
  if (Array.isArray(payload)) {
    return payload.map((item) => sanitizePayloadStringsForTaboo(item, tabooWords, skipKeys)) as unknown as T;
  }
  if (typeof payload === 'object') {
    const out: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(payload as Record<string, unknown>)) {
      if (skipKeys.has(k)) {
        out[k] = v;
      } else {
        out[k] = sanitizePayloadStringsForTaboo(v, tabooWords, skipKeys);
      }
    }
    return out as T;
  }
  return payload;
}

export async function enforceTabooPolicy(params: {
  text: string;
  userPrompt: string;
  tabooWords: string[];
  rewriteFn?: (dirtyText: string, matchedTerms: string[]) => Promise<string | null>;
}): Promise<{ text: string; matchedBefore: string[]; rewritten: boolean }> {
  const { text, userPrompt, tabooWords, rewriteFn } = params;
  if (!text || !tabooWords.length || isDiagnosticTabooRecallPrompt(userPrompt)) {
    return { text, matchedBefore: [], rewritten: false };
  }

  const initialMatches = scanTextForTabooWords(text, tabooWords);
  if (initialMatches.length === 0) {
    return { text, matchedBefore: [], rewritten: false };
  }

  let candidate = text;
  if (rewriteFn) {
    try {
      const llmRewritten = await rewriteFn(text, initialMatches);
      if (llmRewritten && llmRewritten.trim().length > 10) {
        candidate = llmRewritten.trim();
      }
    } catch {
      // Fall through to deterministic sanitizer
    }
  }

  // Final deterministic guarantee: zero banned phrases may survive
  const finalSanitized = sanitizeTabooWordsDeterministic(candidate, tabooWords);
  return {
    text: finalSanitized.text,
    matchedBefore: initialMatches,
    rewritten: true,
  };
}

/* -------------------------------------------------------------------------- */
/* B. Deterministic Spoken Word-Count & WPM Runtime Calculator                 */
/* -------------------------------------------------------------------------- */

const NON_SPOKEN_LABEL_LINE_RE =
  /^\s*(?:[-*•]\s*)?(?:\*{1,2})?(?:visual(?:\s+cue|\s+direction|\s+shot|\s+hook)?|camera(?:\s*&\s*framing)?|framing|lighting|b-?roll|audio(?:\s*\/\s*(?:sfx|cut\s+cue))?|sfx|music|on-?screen\s+text|ost|text\s+overlay|caption\s+overlay|sticker|interactive\s+sticker|goal|target\s+length|runtime|word\s+count|estimated\s+duration|notes?|source\s+asset|format|why\s+it\s+works|cta\s+note|delivery\s+cue|visuell(?:e[rs]?\s+(?:hinweis|aufnahme|anweisung))?|kamera(?:\s*&\s*bildausschnitt)?|bildschirmtext|text\s+im\s+bild|einblendung|ton|musik|ziel|dauer|wortzahl|hinweis(?:e)?|vizual|camer[ăa](?:\s*și\s*încadrare)?|text\s+pe\s+ecran|suprapunere\s+text|sunet|muzic[ăa]|obiectiv|durat[ăa]|num[ăa]r\s+de\s+cuvinte|not[ăae]|c[áa]mara|texto\s+en\s+pantalla|sonido|m[úu]sica|objetivo|duraci[óo]n|conteo\s+de\s+palabras|visuel|cam[ée]ra|texte\s+[àa]\s+l['’][ée]cran|son|musique|objectif|dur[ée]e|nombre\s+de\s+mots|visivo|inquadratura|testo\s+(?:su|a)\s+schermo|suono|obiettivo|durata|conteggio\s+parole|c[âa]mera|texto\s+na\s+tela|som|dura[çc][ãa]o|contagem\s+de\s+palavras|визуал(?:ьн\p{L}*)?|кадр|камера|план|свет|монтаж|текст\s+на\s+экране|титр\p{L}*|на\s+экране|звук|музыка|аудио|цель|длительность|хронометраж|количество\s+слов|заметк\p{L}*|формат|почему\s+это\s+работает)(?:\*{1,2})?\s*:/iu;

const SPOKEN_LABEL_PREFIX_RE =
  /^\s*(?:[-*•>]\s*)?(?:\*{1,2})?(?:spoken(?:\s+line|\s+script|\s+dialogue|\s+hook)?|voiceover|vo|dialogue|narration|say|script|hook\s+line|cta\s+line|gesprochen(?:er\s+text)?|sprecher(?:text)?|off-?stimme|stimme|vorbit|text\s+vorbit|replic[ăa]|voce|nara[țt]iune|discurs|hablado|guion|gui[óo]n|locuci[óo]n|di[áa]logo|voz\s+en\s+off|parl[ée]|texte\s+parl[ée]|voix\s+off|parlato|testo\s+parlato|voce\s+fuori\s+campo|dialogo|narrazione|falado|locu[çc][ãa]o|roteiro|voz\s+off|narra[çc][ãa]o|речь|голос(?:\s+за\s+кадром)?|озвучка|текст\s+в\s+кадре|реплика|диалог|слова|сценарий)(?:\s*\([^)]*\))?(?:\*{1,2})?\s*:\s*/iu;

const BEAT_HEADING_PREFIX_RE =
  /^\s*(?:#{1,6}\s*)?(?:\*{1,2})?(?:(?:hook|beat|scene|shot|step|slide|frame|part|intro|body|proof|payoff|cta|outro|szene|schritt|einstieg|scen[ăa]|escena|sc[èe]ne|scena|cena|сцена|бит|шаг|кадр|хук|вступление|основная\s+часть|финал)\s*(?:\d{0,2})?(?:\s*[—–\-:|·]\s*[^:\n]{0,45})?)(?:\(\s*\d+[:.]?\d*\s*[–—-]\s*\d+[:.]?\d*s?\s*\))?(?:\*{1,2})?\s*$/iu;

/**
 * Extracts only the speakable dialogue from a script/reply, stripping stage directions,
 * bracketed `[visual cues]`, parenthetical delivery notes `(pause 0.5s)`, Markdown headings,
 * beat labels, and visual/camera/metadata lines across all 8 supported languages.
 */
export function extractSpokenDialogueForCounting(rawText: string): string {
  const normalized = String(rawText || '').replace(/\r\n/g, '\n');
  if (!normalized.trim()) return '';

  const lines = normalized.split('\n');
  const explicitSpokenLines: string[] = [];
  const generalSpokenLines: string[] = [];

  for (const rawLine of lines) {
    const trimmed = rawLine.trim();
    if (!trimmed) continue;
    if (/^#{1,6}\s+/.test(trimmed)) continue;
    if (/^(-{3,}|\*{3,}|_{3,})$/.test(trimmed)) continue;
    if (NON_SPOKEN_LABEL_LINE_RE.test(trimmed)) continue;
    if (BEAT_HEADING_PREFIX_RE.test(trimmed)) continue;

    // Skip summary/meta lines that discuss word counts or runtimes rather than spoken script
    if (
      /^\s*(?:[-*•]\s*)?(?:\*{1,2})?(?:total\s+)?(?:spoken\s+words?|word\s+count|estimated\s+(?:runtime|duration)|pacing|wpm|timing\s+check|zeitcheck|gesch[äa]tzte\s+dauer|wortanzahl|verificare\s+durat[ăa]|durat[ăa]\s+estimat[ăa]|control\s+de\s+duraci[óo]n|duraci[óo]n|conteo\s+de\s+palabras|v[ée]rification\s+dur[ée]e|dur[ée]e\s+estim[ée]e|controllo\s+durata|durata\s+stimata|checagem\s+de\s+tempo|dura[çc][ãa]o\s+estimada|проверка\s+хронометража|длительность|хронометраж|количество\s+слов)/iu.test(
        trimmed
      )
    ) {
      continue;
    }

    if (SPOKEN_LABEL_PREFIX_RE.test(trimmed)) {
      const spokenPart = trimmed.replace(SPOKEN_LABEL_PREFIX_RE, '').trim();
      if (spokenPart) explicitSpokenLines.push(spokenPart);
      continue;
    }

    if (trimmed.startsWith('>')) {
      const quoted = trimmed.replace(/^>\s*/, '').trim();
      if (quoted) explicitSpokenLines.push(quoted);
      continue;
    }

    generalSpokenLines.push(trimmed);
  }

  const chosen = explicitSpokenLines.length > 0 ? explicitSpokenLines : generalSpokenLines;

  return chosen
    .join(' ')
    // Strip bracketed [visual / stage cues]
    .replace(/\[[^\]]*\]/g, ' ')
    // Strip parenthetical stage/delivery directions like (pause 0.5s), (warm tone), (0:00-0:03), (пауза 0.5с)
    .replace(
      /\((?:[^)]*(?:pause|beat|smile|lean|cut|zoom|camera|shot|tone|pace|whisper|sigh|sec|second|0:\d|s\b|b-roll|music|sfx|slow|fast|gentle|soft|calm|l[äa]cheln|pauz[ăa]|pausa|пауза|улыбка|ш[её]пот|сек|камера|крупный\s+план)[^)]*)\)/giu,
      ' '
    )
    // Strip markdown bold/italic/backtick markers
    .replace(/[*_`~]/g, '')
    .replace(/\s+/g, ' ')
    .trim();
}

/**
 * Counts spoken words deterministically:
 * - Excludes stage directions, `[visual cues]`, beat labels, and headings
 * - Counts contractions (`don't`, `it's`, `l'eau`) and hyphenated compounds (`pour-over`, `20-second`) as 1 word
 * - Supports full Unicode letters (English, Spanish, German, Romanian, French, etc.)
 */
export function countSpokenWords(text: string, alreadyExtracted = false): number {
  const spoken = alreadyExtracted ? text : extractSpokenDialogueForCounting(text);
  if (!spoken) return 0;
  // Match Unicode word tokens including internal apostrophes/hyphens (contractions & hyphenated compounds = 1 word)
  const matches = spoken.match(/[\p{L}\p{N}]+(?:['’\-][\p{L}\p{N}]+)*/gu);
  return matches ? matches.length : 0;
}

export function computeSpokenRuntime(spokenWords: number, wpm: number): SpokenRuntimeMetrics {
  const safeWords = Math.max(0, Math.round(spokenWords));
  const safeWpm = Number.isFinite(wpm) && wpm >= 60 && wpm <= 260 ? wpm : 150;
  const exactSeconds = safeWords > 0 ? (safeWords / safeWpm) * 60 : 0;
  const actualSeconds = Number(exactSeconds.toFixed(1));
  return {
    spokenWords: safeWords,
    wpm: safeWpm,
    actualSeconds,
    exactSeconds,
  };
}

/**
 * Detects an explicit spoken runtime request in the user's prompt (e.g. "15s", "20-second", "45 seconds", "en 20 segundos").
 */
export function extractRequestedDurationSeconds(userPrompt: string): number | null {
  const clean = String(userPrompt || '');
  if (!clean) return null;
  const match = clean.match(
    /(?<![\p{L}\p{N}])(\d{1,3})\s*(?:-\s*)?(?:s|sec(?:ond)?s?|segundos?|sekunden?|secunde|secondes?|secondi|с|сек(?:унд[ауы]?)?)(?![\p{L}\p{N}])/iu
  );
  if (!match) return null;
  const secs = Number.parseInt(match[1], 10);
  if (!Number.isFinite(secs) || secs < 5 || secs > 180) return null;
  return secs;
}

export function validateSpokenDuration(
  replyText: string,
  wpm: number,
  targetSeconds: number | null
): DurationValidationResult {
  const spokenWords = countSpokenWords(replyText);
  const metrics = computeSpokenRuntime(spokenWords, wpm);

  if (!targetSeconds) {
    return {
      metrics,
      targetSeconds: null,
      withinTolerance: true,
      needsTrimPass: false,
      exactIntegerPossible: true,
    };
  }

  const maxAllowed = targetSeconds * 1.15;
  const minAllowed = targetSeconds * 0.75;
  const withinTolerance =
    spokenWords > 0 && metrics.exactSeconds <= maxAllowed && metrics.exactSeconds >= minAllowed;
  const needsTrimPass = spokenWords > 0 && metrics.exactSeconds > maxAllowed;

  // Check whether an exact integer second is mathematically achievable at this WPM
  const idealWords = (targetSeconds * metrics.wpm) / 60;
  const exactIntegerPossible = Math.abs(idealWords - Math.round(idealWords)) < 1e-6;

  return {
    metrics,
    targetSeconds,
    withinTolerance,
    needsTrimPass,
    exactIntegerPossible,
  };
}

const LOCALIZED_TIMING_FORMATTERS: Readonly<
  Record<
    UiLanguage,
    {
      inlineRuntime: (sec: string, words: number, wpm: number) => string;
      approxRuntime: (sec: string, words: number, wpm: number) => string;
      timingCheck: (sec: string, words: number, wpm: number) => string;
    }
  >
> = {
  en: {
    inlineRuntime: (sec, words, wpm) => `${sec}s (${words} spoken words at ${wpm} WPM)`,
    approxRuntime: (sec, words, wpm) => `~${sec}s (${words} spoken words at ${wpm} WPM)`,
    timingCheck: (sec, words, wpm) => `Timing check: ${words} spoken words at ${wpm} WPM = ${sec}s.`,
  },
  de: {
    inlineRuntime: (sec, words, wpm) => `${sec} s (${words} gesprochene Wörter bei ${wpm} WPM)`,
    approxRuntime: (sec, words, wpm) => `~${sec} s (${words} gesprochene Wörter bei ${wpm} WPM)`,
    timingCheck: (sec, words, wpm) => `Zeitcheck: ${words} gesprochene Wörter bei ${wpm} WPM = ${sec} s.`,
  },
  ro: {
    inlineRuntime: (sec, words, wpm) => `${sec}s (${words} cuvinte vorbite la ${wpm} WPM)`,
    approxRuntime: (sec, words, wpm) => `~${sec}s (${words} cuvinte vorbite la ${wpm} WPM)`,
    timingCheck: (sec, words, wpm) => `Verificare durată: ${words} cuvinte vorbite la ${wpm} WPM = ${sec}s.`,
  },
  es: {
    inlineRuntime: (sec, words, wpm) => `${sec}s (${words} palabras habladas a ${wpm} WPM)`,
    approxRuntime: (sec, words, wpm) => `~${sec}s (${words} palabras habladas a ${wpm} WPM)`,
    timingCheck: (sec, words, wpm) => `Control de duración: ${words} palabras habladas a ${wpm} WPM = ${sec}s.`,
  },
  fr: {
    inlineRuntime: (sec, words, wpm) => `${sec}s (${words} mots parlés à ${wpm} MPM)`,
    approxRuntime: (sec, words, wpm) => `~${sec}s (${words} mots parlés à ${wpm} MPM)`,
    timingCheck: (sec, words, wpm) => `Vérification durée : ${words} mots parlés à ${wpm} MPM = ${sec}s.`,
  },
  it: {
    inlineRuntime: (sec, words, wpm) => `${sec}s (${words} parole parlate a ${wpm} WPM)`,
    approxRuntime: (sec, words, wpm) => `~${sec}s (${words} parole parlate a ${wpm} WPM)`,
    timingCheck: (sec, words, wpm) => `Controllo durata: ${words} parole parlate a ${wpm} WPM = ${sec}s.`,
  },
  pt: {
    inlineRuntime: (sec, words, wpm) => `${sec}s (${words} palavras faladas a ${wpm} PPM)`,
    approxRuntime: (sec, words, wpm) => `~${sec}s (${words} palavras faladas a ${wpm} PPM)`,
    timingCheck: (sec, words, wpm) => `Checagem de tempo: ${words} palavras faladas a ${wpm} PPM = ${sec}s.`,
  },
  ru: {
    inlineRuntime: (sec, words, wpm) => `${sec} с (${words} произносимых слов при ${wpm} слов/мин)`,
    approxRuntime: (sec, words, wpm) => `~${sec} с (${words} произносимых слов при ${wpm} слов/мин)`,
    timingCheck: (sec, words, wpm) => `Проверка хронометража: ${words} произносимых слов при ${wpm} слов/мин = ${sec} с.`,
  },
};

/**
 * Deterministically reconciles any self-reported word count or spoken runtime claim inside the
 * Agent reply against the real verified spoken word count and WPM formula so false claims
 * (e.g. "36 words" when there are 56, or "strictly 20.0s" when 42 words @ 125 WPM = 20.2s)
 * are corrected honestly in the reply's own language.
 */
export function reconcileClaimedRuntimeAndWordCounts(
  text: string,
  wpm: number,
  targetSeconds?: number | null,
  languageHint?: string | null
): { text: string; metrics: SpokenRuntimeMetrics; reconciled: boolean } {
  const spokenWords = countSpokenWords(text);
  const metrics = computeSpokenRuntime(spokenWords, wpm);
  if (spokenWords === 0) {
    return { text, metrics, reconciled: false };
  }

  const lang = detectPolicyTextLanguage(text, languageHint);
  const fmt = LOCALIZED_TIMING_FORMATTERS[lang];
  let next = text;
  const secStr = metrics.actualSeconds.toFixed(1);

  // Fix explicit claimed word counts like "(36 words)", "32 palabras", "40 слов", "38 mots"
  next = next.replace(
    /(?<![\p{L}\p{N}])(\d{1,3})\s*(?:spoken\s+)?(words|palabras|wörter|worte|cuvinte|mots|parole|palavras|слов[ао]?)(?![\p{L}\p{N}])/giu,
    (full, claimedRaw, unit) => {
      const claimed = Number.parseInt(claimedRaw, 10);
      if (!Number.isFinite(claimed) || claimed < 8) return full;
      // Only correct if this appears to be a total spoken count claim (within 4x of spokenWords, or on a runtime/count line)
      if (claimed !== spokenWords && claimed >= Math.floor(spokenWords * 0.35) && claimed <= Math.ceil(spokenWords * 2.5)) {
        return `${spokenWords} ${unit}`;
      }
      return full;
    }
  );

  // Fix false "strictly 20.0s" / "exact 20s" claims when actual decimal runtime differs
  next = next.replace(
    /(?<![\p{L}\p{N}])(?:strictly|exactly|genau|exactamente|exactement|esattamente|exatamente|ровно|точно)\s+(\d{1,3}(?:\.\d)?)\s*(?:s|sec(?:ond)?s?|sek(?:unden)?|secunde|segundos?|secondes?|secondi|с|сек(?:унд[ауы]?)?)(?![\p{L}\p{N}])/giu,
    (full, claimedSecRaw) => {
      const claimedSec = Number.parseFloat(claimedSecRaw);
      if (Number.isFinite(claimedSec) && Math.abs(claimedSec - metrics.actualSeconds) >= 0.1) {
        return fmt.approxRuntime(secStr, spokenWords, metrics.wpm);
      }
      return full;
    }
  );

  // Fix explicit inline WPM division/rate arithmetic like "58w ÷ 150 WPM = 24.8s" or "58 words at 150 WPM ≈ 24.8s"
  next = next.replace(
    /(?<![\p{L}\p{N}])(\d{1,3})\s*(?:w|words|palabras|wörter|worte|cuvinte|mots|parole|palavras|слов[ао]?)\s*(?:÷|\/|@|at|a|à|bei|la|при)\s*(\d{2,3})\s*(?:WPM|MPM|PPM|слов\/мин)\s*(?:=|≈|~|->|→|:)\s*~?\s*(\d{1,3}(?:\.\d)?)\s*(s|sec(?:ond)?s?|sek(?:unden)?|secunde|segundos?|secondes?|secondi|с|сек(?:унд[ауы]?)?)(?![\p{L}\p{N}])/giu,
    (full, wordsRaw, rateRaw, claimedSecRaw, unit) => {
      const w = Number.parseInt(wordsRaw, 10);
      const rate = Number.parseInt(rateRaw, 10);
      const claimed = Number.parseFloat(claimedSecRaw);
      if (!Number.isFinite(w) || !Number.isFinite(rate) || rate < 60 || rate > 300 || !Number.isFinite(claimed)) {
        return full;
      }
      const exactSec = Math.round(((w / rate) * 60) * 10) / 10;
      if (Math.abs(exactSec - claimed) >= 0.1) {
        return full.replace(
          new RegExp(`(${claimedSecRaw.replace('.', '\\.')})\\s*${unit.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}$`, 'i'),
          `${exactSec.toFixed(1)}${unit}`
        );
      }
      return full;
    }
  );

  // If the reply contains an explicit runtime summary line (e.g. "Estimated runtime: 15s" or "Длительность: 20 сек"),
  // replace its seconds with the verified decimal runtime in the localized language.
  next = next.replace(
    /((?:estimated\s+)?(?:spoken\s+)?(?:runtime|duration|pacing|timing|duración|dauer|durată|durée|durata|duração|длительность|хронометраж)\s*[:—-]\s*~?\s*)(\d{1,3}(?:\.\d)?)\s*(?:s|sec(?:ond)?s?|segundos?|sekunden?|secunde|segundos?|secondes?|secondi|с|сек(?:унд[ауы]?)?)(?![\p{L}\p{N}])/giu,
    (_m, prefix) => `${prefix}${fmt.inlineRuntime(secStr, spokenWords, metrics.wpm)}`
  );

  // If a target duration was requested and there's no runtime summary yet, append a concise localized timing note
  if (
    targetSeconds &&
    Math.abs(metrics.actualSeconds - targetSeconds) >= 0.1 &&
    !/\d+(?:\.\d)?\s*(?:s|с)\s*\(\d+\s+(?:spoken\s+words|gesprochene\s+wörter|cuvinte\s+vorbite|palabras\s+habladas|mots\s+parlés|parole\s+parlate|palavras\s+faladas|произносимых\s+слов)/iu.test(next) &&
    !/(?<![\p{L}\p{N}])\d+\s+(?:WPM|MPM|PPM|слов\/мин)(?![\p{L}\p{N}])/iu.test(next)
  ) {
    next = `${next.trim()}\n\n${fmt.timingCheck(secStr, spokenWords, metrics.wpm)}`;
  }

  return {
    text: next,
    metrics,
    reconciled: next !== text,
  };
}

/**
 * Deterministically counts words in a single quoted hook string (ignoring pure punctuation tokens).
 */
export function countDeterministicHookWords(hookText: string): number {
  const cleaned = String(hookText || '')
    .replace(/[*_`~]/g, '')
    .replace(/[""«»„‟]/g, '')
    .trim();
  if (!cleaned) return 0;
  const tokens = cleaned
    .split(/\s+/)
    .map((t) => t.replace(/^[^\p{L}\p{N}]+|[^\p{L}\p{N}]+$/gu, ''))
    .filter((t) => /[\p{L}\p{N}]/u.test(t));
  return tokens.length;
}

/**
 * Deterministically fixes LLM miscounts next to quoted hooks, e.g.
 * `"Stop editing like it's 2019." (7 words)` -> `"Stop editing like it's 2019." (5 words)`
 * across all 8 locales (`en, de, ro, es, fr, it, pt, ru`).
 */
export function reconcileHookWordCounts(text: string): { text: string; fixedCount: number } {
  if (!text) return { text: '', fixedCount: 0 };
  let fixedCount = 0;
  const wordUnit = '(?:words?|Wörter|Worte|Wort|cuvinte|cuvânt|palabras?|mots?|parole|parola|palavras?|слов[ао]?)';

  // Pattern 1: "Hook text" (7 words) / «Hook text» — 7 слов
  const afterQuoteRe = new RegExp(
    `(["“«„])([^"”»‟\\n]{4,140})(["”»‟])(\\s*(?:\\(|\\[|—|-|–|:)\\s*)(\\d{1,2})(\\s*${wordUnit})(\\s*(?:\\)|\\])?)`,
    'giu'
  );
  let next = text.replace(
    afterQuoteRe,
    (full, qOpen, hookBody, qClose, sep, claimedRaw, unitPart, tail) => {
      const actual = countDeterministicHookWords(hookBody);
      const claimed = Number.parseInt(claimedRaw, 10);
      if (actual >= 2 && actual <= 25 && Number.isFinite(claimed) && claimed !== actual) {
        fixedCount += 1;
        return `${qOpen}${hookBody}${qClose}${sep}${actual}${unitPart}${tail || ''}`;
      }
      return full;
    }
  );

  // Pattern 2: (7-word hook): "Hook text"
  const beforeQuoteRe = new RegExp(
    `(\\b)(\\d{1,2})(-?(?:\\s*)(?:word|Wort|cuvânt|palabra|mot|parola|palavra|слов)\\p{L}*\\s+(?:hook|einstieg|gancho|accroche|хук)[^\\n"“«„]{0,24})(["“«„])([^"”»‟\\n]{4,140})(["”»‟])`,
    'giu'
  );
  next = next.replace(
    beforeQuoteRe,
    (full, boundary, claimedRaw, mid, qOpen, hookBody, qClose) => {
      const actual = countDeterministicHookWords(hookBody);
      const claimed = Number.parseInt(claimedRaw, 10);
      if (actual >= 2 && actual <= 25 && Number.isFinite(claimed) && claimed !== actual) {
        fixedCount += 1;
        return `${boundary}${actual}${mid}${qOpen}${hookBody}${qClose}`;
      }
      return full;
    }
  );

  return { text: next, fixedCount };
}

/* -------------------------------------------------------------------------- */
/* C. Deterministic Output Hygiene Sanitizer                                   */
/* -------------------------------------------------------------------------- */

const INTERNAL_TOOL_REPLACEMENTS: Array<[RegExp, string]> = [
  [/\bgenerate_carousel_draft\b/gi, 'Carousels'],
  [/\bgenerate_instagram_stories\b/gi, 'Quick IG Stories'],
  [/\bcreate_or_update_script\b/gi, 'Script Studio'],
  [/\bwrite_to_script_studio\b/gi, 'Script Studio'],
  [/\bcreate_script\b/gi, 'Script Studio'],
  [/\bupdate_script\b/gi, 'Script Studio'],
  [/\bpin_card_to_agent_board\b/gi, 'AI Agent Board'],
  [/\bpin_to_board\b/gi, 'AI Agent Board'],
  [/\badd_to_timeline\b/gi, 'Timeline & Calendar'],
  [/\bexecute_workspace_actions\b/gi, 'workspace update'],
  [/\bsend_shots_to_filming_mode\b/gi, 'Filming Mode'],
  [/\bsave_creator_memory_rule\b/gi, 'Creator Memory'],
  [/\bremix_visual_blueprint\b/gi, 'Video Analyzer'],
  [/\bget_creator_metrics_summary\b/gi, 'My Channel Pulse'],
  [/\blist_projects_and_blueprints\b/gi, 'workspace library'],
  [/\bget_visual_blueprint_details\b/gi, 'Video Analyzer'],
  [/\bget_active_script_or_board_items\b/gi, 'active workspace item'],
  [/\bsearch_live_web_trends\b/gi, 'live web search'],
  [/\bsearch_vault_hooks\b/gi, 'Vault Hook Bank'],
  [/\bsearch_videoradar\b/gi, 'VideoRadar'],
  [/\bfetch_workspace_asset\b/gi, 'workspace lookup'],
  [/\binspect_reel\b/gi, 'Reel inspection'],
  [/\bdelete_board_card\b/gi, 'board card removal'],
  [/\bscout_live_videos\b/gi, 'reference clip search'],
];

/**
 * Repairs ZWJ emoji sequences where U+200D was stripped (e.g. `🙋♀️` -> `🙋‍♀️`, `🤦♂️` -> `🤦‍♂️`, `🤷♀️` -> `🤷‍♀️`).
 */
export function repairZwjEmojis(text: string): string {
  if (!text) return '';
  return text
    .replace(
      /([\u{1F466}-\u{1F469}\u{1F471}\u{1F473}\u{1F477}\u{1F481}\u{1F482}\u{1F486}\u{1F487}\u{1F575}\u{1F645}-\u{1F647}\u{1F64B}\u{1F64D}\u{1F64E}\u{1F926}\u{1F937}-\u{1F939}\u{1F93C}-\u{1F93E}\u{1F9B8}\u{1F9B9}\u{1F9CD}-\u{1F9CF}\u{1F9D6}-\u{1F9DF}][\u{1F3FB}-\u{1F3FF}]?)(?!\u200D)([♀♂])\uFE0F?/gu,
      '$1\u200D$2\uFE0F'
    )
    .replace(/\u200D([♀♂])(?!\uFE0F)/gu, '\u200D$1\uFE0F');
}

/**
 * Normalizes mixed section/card numbering in markdown headings within the same reply
 * (e.g. `01`, `02`, `BEAT 1`, `BEAT 2`, `05`, `06` -> consistent sequential `01`..`06`).
 */
export function normalizeMixedCardNumbering(text: string): string {
  const lines = text.split('\n');
  const headingIndices: number[] = [];
  let hasBeatHeading = false;
  let hasNonBeatHeading = false;

  for (let i = 0; i < lines.length; i++) {
    const trimmed = lines[i].trim();
    if (/^#{1,4}\s+.+/.test(trimmed)) {
      headingIndices.push(i);
      const body = trimmed.replace(/^#{1,4}\s+/, '').trim();
      if (/^(?:beat|step|slide|frame|shot|post)\s+\d+\b/i.test(body)) {
        hasBeatHeading = true;
      } else {
        hasNonBeatHeading = true;
      }
    }
  }

  // Only rewrite if a single reply mixes numbered BEAT/STEP prefixes with unprefixed headings
  if (headingIndices.length >= 3 && hasBeatHeading && hasNonBeatHeading) {
    let seq = 1;
    for (const idx of headingIndices) {
      const trimmed = lines[idx].trim();
      const rawTitle = trimmed
        .replace(/^#{1,4}\s+/, '')
        .replace(/^(?:\d{1,2}[.)\s—–-]+)?(?:(?:beat|step|slide|frame|shot|post)\s+\d+\s*[:—–\-·]?\s*)?/i, '')
        .trim();
      const numLabel = String(seq).padStart(2, '0');
      lines[idx] = `### ${numLabel} · ${rawTitle || `Section ${seq}`}`;
      seq += 1;
    }
  }

  return lines.join('\n');
}

/**
 * Deterministic output hygiene sanitizer applied to every Global AI Agent and Board reply:
 * 1. Strips internal machine IDs (`script-agent-*`, `carousel-agent-*`, `stories-agent-*`, `board-agent-*`, `note-agent-*`)
 * 2. Replaces/strips internal tool identifiers (`generate_carousel_draft`, `generate_instagram_stories`, etc.)
 * 3. Cleans residual inline backticks around normal words/phrases (preserving fenced code blocks)
 * 4. Cleans stray/malformed `###` tokens (inline `###`, 5+ hashes, empty `###`, or missing space `###Title`)
 * 5. Normalizes mixed card numbering (`01, 02, BEAT 1, BEAT 2, 05, 06`)
 * 6. Preserves & repairs UTF-8 ZWJ emoji sequences (`🙋‍♀️`)
 */
export function sanitizeAgentOutputHygiene(rawText: string): string {
  if (!rawText || typeof rawText !== 'string') return '';

  // Temporarily protect fenced code blocks if any exist
  const codeBlocks: string[] = [];
  let text = rawText.replace(/```[\s\S]*?```/g, (block) => {
    const token = `__YTM_CODE_BLOCK_${codeBlocks.length}__`;
    codeBlocks.push(block);
    return token;
  });

  // 1. Strip internal machine IDs (including parenthetical forms like `(ID: script-agent-123)`)
  text = text
    .replace(
      /\(\s*(?:id\s*[:=]\s*)?`?\b(?:script|carousel|stories|board|note|mut|receipt|confirm|studio)-[a-z0-9]*agent-[a-z0-9_-]+\b`?\s*\)/gi,
      ''
    )
    .replace(
      /\b(?:id\s*[:=]\s*)?`?\b(?:script|carousel|stories|board|note|mut|receipt|confirm|studio)-(?:[a-z0-9]+-)?agent-[a-z0-9_-]+\b`?/gi,
      ''
    )
    .replace(
      /\b(?:script|carousel|stories|board|note)-agent-[a-z0-9_-]+\b/gi,
      ''
    );

  // 2. Strip/humanize internal tool names (including backticked calls like `generate_carousel_draft(...)`)
  for (const [rx, replacement] of INTERNAL_TOOL_REPLACEMENTS) {
    const wrappedRx = new RegExp(`\`?${rx.source}(?:\\([^)]*\\))?\`?`, 'gi');
    text = text.replace(wrappedRx, replacement);
  }

  // 3. Clean residual raw inline backticks around normal phrases/titles/keywords
  text = text.replace(/`([^`\n]{1,120})`/g, (_m, inner: string) => inner.trim());

  // 4. Clean stray/malformed `###` tokens:
  //    - Collapse 4-6 hashes at line start to clean `### `
  //    - Insert missing space after `###Heading` -> `### Heading`
  //    - Strip empty heading lines (`### `)
  //    - Strip inline/mid-sentence `###` tokens (e.g. `Intro text ### Next`)
  text = text
    .split('\n')
    .map((line) => {
      let l = line;
      // Remove duplicate hashes like `### ### Title`
      l = l.replace(/^\s*#{1,6}\s+#{1,6}\s*/, '### ');
      // Normalize `##### Title` or `###Title` at line start
      l = l.replace(/^\s*#{4,6}\s+/, '### ');
      l = l.replace(/^\s*(#{1,3})([^\s#])/, '$1 $2');
      // Remove stray empty heading markers
      if (/^\s*#{1,6}\s*$/.test(l)) return '';
      // Remove stray mid-line `###` markers (not at start of line)
      if (!/^\s*#{1,3}\s+/.test(l) && l.includes('###')) {
        l = l.replace(/\s*#{2,6}\s*/g, ' — ').replace(/^ — /, '');
      }
      return l;
    })
    .join('\n');

  // 5. Normalize mixed card/beat numbering
  text = normalizeMixedCardNumbering(text);

  // 6. Preserve & repair UTF-8 ZWJ emoji sequences
  text = repairZwjEmojis(text);

  // 7. Tidy residual punctuation artifacts left by ID stripping (empty/comma-only parens, double spaces)
  text = text
    .replace(/\(\s*[,;:\s-]*\s*\)/g, '')
    .replace(/\[\s*[,;:\s-]*\s*\]/g, '')
    .replace(/[ \t]{2,}/g, ' ')
    .replace(/ +([,.;:!?])/g, '$1')
    .replace(/\n{3,}/g, '\n\n')
    .trim();

  // Restore protected code blocks
  text = text.replace(/__YTM_CODE_BLOCK_(\d+)__/g, (_m, idx) => codeBlocks[Number(idx)] || '');

  return text;
}

/* -------------------------------------------------------------------------- */
/* D. Explicit External Search Intent Gate & Deterministic Reference Filter    */
/* -------------------------------------------------------------------------- */

const EXPLICIT_SEARCH_VERBS_RE =
  /(?<![\p{L}\p{N}])(?:find|search|scout|pull\s+up|fetch|discover|look\s+up|show\s+me|browse|curate|finde|suche|zeig(?:e)?\s+mir|entdecke|găsește|caută|arată-mi|encuentra|busca|muéstrame|trouve(?:z)?|cherche(?:z)?|montre(?:-moi)?|trova|cerca|mostrami|encontre|busque|mostre(?:-me)?|найди|найти|поищи|ищи|покажи(?:\s+мне)?|подбери)(?![\p{L}\p{N}])/iu;

const EXPLICIT_EXTERNAL_TARGET_RE =
  /(?<![\p{L}\p{N}])(?:(?:viral|trending|breakout|top|external|reference|inspiration|example|real|competitor|virale[ns]?|echte|aktuelle|reale|virales?|reproducibles?|viraux|jouables?|virali|riproducibili|virais|reproduzíveis|вирусн\p{L}*|виральн\p{L}*|трендов\p{L}*|актуальн\p{L}*|реальн\p{L}*|живы[ех])\s+(?:[\p{L}\p{N}'-]+\s+){0,5}(?:reels?|videos?|clips?|shorts?|tiktoks?|examples?|references?|creators?|vidéos?|videoclipuri|clipuri|vídeos?|рилс\p{L}*|видео|ролик\p{L}*|клип\p{L}*|шортс\p{L}*|пример\p{L}*)|(?:instagram\s+reels?|youtube\s+shorts?|tiktok\s+(?:videos?|clips?|vidéos?|vídeos?|видео)|reels?\s+on\s+instagram|reels?\s+to\s+study|videos?\s+to\s+study|инстаграм\s+рилс\p{L}*|рилс\p{L}*\s+в\s+инстаграм\p{L}*|ютуб\s+шортс\p{L}*))(?![\p{L}\p{N}])/iu;

const NON_SEARCH_CREATIVE_PROMPT_RE =
  /(?<![\p{L}\p{N}])(?:write|draft|script|rewrite|reply|objection|hook|caption|carousel|story|stories|schedule|filming\s+slot|calendar|pipeline|audit|critique|quote|bottleneck|next\s+shoot|taboo|my\s+dna|my\s+notes?|my\s+scripts?|1\s+(?:video|reel|idea|reply|hook|angle)|one\s+(?:video|reel|idea|reply|hook|angle)|schreib|skript|scrie|escribe|guion|[ée]cris|scrivi|escreva|roteiro|напиши|сценарий|перепиши|карусел\p{L}*|календар\p{L}*|аудит)(?![\p{L}\p{N}])/iu;

/**
 * Gates external live clip/Reel search strictly to explicit user intent.
 * Pure scripting, objection-reply, planning, scheduling, audit, or single-idea prompts
 * NEVER auto-trigger external search.
 */
export function shouldTriggerExternalVideoSearch(message: string): boolean {
  const clean = String(message || '').trim();
  if (!clean) return false;

  // Must express explicit search intent for external references/examples/trends/clips
  const hasExplicitTarget = EXPLICIT_EXTERNAL_TARGET_RE.test(clean);
  if (!hasExplicitTarget) return false;

  const hasSearchVerb =
    EXPLICIT_SEARCH_VERBS_RE.test(clean) ||
    /(?<![\p{L}\p{N}])(?:give\s+me|share|list|recommend|gib\s+mir|d[ăa]-mi|dame|donne-moi|dammi|d[êe]-me|дай(?:\s+мне)?|предложи)\s+(?:\d+\s+)?(?:(?:real|live|echte|reale|реальн\p{L}*)\s+)?(?:viral|trending|breakout|reference|inspiration|example|virale|virales|viraux|virali|virais|вирусн\p{L}*|виральн\p{L}*|трендов\p{L}*)/iu.test(
      clean
    );

  if (!hasSearchVerb) return false;

  // If the user explicitly asked for a script/reply/idea/audit without asking to search/find external clips, block
  if (NON_SEARCH_CREATIVE_PROMPT_RE.test(clean) && !EXPLICIT_SEARCH_VERBS_RE.test(clean)) {
    return false;
  }

  return true;
}

const INDONESIAN_MALAY_MARKERS_RE =
  /\b(yang|tidak|dengan|untuk|adalah|cara|bisa|banget|buat|ini|itu|dari|kamu|aku|resep|masak|enak|murah|wajib|jangan)\b/i;

const OFF_TOPIC_RECIPE_FOOD_RE =
  /\b(french\s+toast|rice\s+bowl|fried\s+rice|pancake\s+recipe|nasi\s+goreng|mie\s+goreng|pasta\s+recipe|chicken\s+curry|brownie\s+recipe|smoothie\s+bowl)\b/i;

const NICHE_STOP_WORDS = new Set([
  // English
  'the', 'and', 'for', 'with', 'from', 'that', 'this', 'your', 'about', 'into', 'how',
  'what', 'why', 'creator', 'content', 'video', 'videos', 'reel', 'reels', 'short', 'shorts',
  'instagram', 'tiktok', 'youtube', 'social', 'media', 'tips', 'guide', 'daily', 'channel',
  // German (folded)
  'fur', 'tipps', 'mit', 'der', 'die', 'das', 'und', 'von', 'uber', 'ein', 'eine', 'kanal', 'inhalte',
  // Romanian (folded)
  'pentru', 'despre', 'cum', 'din', 'sau', 'sfaturi', 'continut', 'clipuri', 'canal',
  // Spanish (folded)
  'para', 'sobre', 'con', 'los', 'las', 'del', 'consejos', 'contenido', 'guion',
  // French (folded)
  'pour', 'sur', 'avec', 'les', 'des', 'conseils', 'contenu', 'chaine',
  // Italian (folded)
  'per', 'degli', 'delle', 'consigli', 'contenuto', 'canale',
  // Portuguese (folded)
  'com', 'dos', 'das', 'dicas', 'conteudo',
  // Russian
  'для', 'как', 'что', 'про', 'это', 'без', 'при', 'или', 'видео', 'контент', 'канал', 'рилс', 'шортс', 'советы', 'идеи',
]);

export function extractNicheKeywords(nicheText: string): string[] {
  const tokens = String(nicheText || '')
    .toLowerCase()
    .split(/[^\p{L}\p{N}]+/u)
    .map((t) => t.trim())
    .filter((t) => t.length >= 3 && !NICHE_STOP_WORDS.has(t) && !NICHE_STOP_WORDS.has(foldForMatch(t)));
  return Array.from(new Set(tokens)).slice(0, 12);
}

function matchesTargetLanguageHeuristic(text: string, targetLanguage: string): boolean {
  const lang = String(targetLanguage || 'English').trim().toLowerCase();
  const sample = String(text || '').trim();
  if (!sample) return true;

  const isCyrillicTarget =
    lang === 'ru' ||
    lang === 'rus' ||
    lang.startsWith('ru-') ||
    lang.startsWith('ru_') ||
    /russian|русск|cyrillic|ukrainian|bulgarian/i.test(lang);
  if (isCyrillicTarget) {
    const cyrillicChars = sample.match(/[\u0400-\u04FF]/g)?.length ?? 0;
    const latinChars = sample.match(/[a-zA-Z]/g)?.length ?? 0;
    const otherNonCyrillic = sample.match(/[\u0600-\u06FF\u0E00-\u0E7F\u3040-\u30FF\u4E00-\u9FFF\uAC00-\uD7AF]/g)?.length ?? 0;
    if (otherNonCyrillic >= 3) {
      return false;
    }
    // Reject purely Latin/English reference clips when the creator specifically targets Russian/Cyrillic
    if (latinChars >= 12 && cyrillicChars < 2) {
      return false;
    }
    return true;
  }

  // Reject non-Latin scripts (CJK, Cyrillic, Arabic, Thai, Devanagari) when target is a Latin-script language
  const isLatinTarget =
    /^(?:en|de|ro|es|fr|it|pt)(?:[-_][a-z]+)?$/i.test(lang) ||
    /english|spanish|espa[ñn]ol|german|deutsch|french|fran[çc]ais|italian|italiano|portuguese|portugu[êe]s|romanian|rom[âa]n[ăa]?/i.test(
      lang
    );
  if (isLatinTarget) {
    const nonLatinChars = sample.match(/[\u0400-\u04FF\u0600-\u06FF\u0E00-\u0E7F\u3040-\u30FF\u4E00-\u9FFF\uAC00-\uD7AF]/g);
    if (nonLatinChars && nonLatinChars.length >= 3) {
      return false;
    }
    // Reject obvious Indonesian/Malay captions when target is English/European
    const indoHits = sample.match(new RegExp(INDONESIAN_MALAY_MARKERS_RE.source, 'gi'));
    if (indoHits && indoHits.length >= 2) {
      return false;
    }
  }

  return true;
}

export interface FilterableReferenceVideo {
  title?: string;
  caption?: string;
  descriptionSnippet?: string;
  niche?: string;
  viewsLabel?: string;
  viewCount?: number;
}

function parseViewsForFilter(video: FilterableReferenceVideo): number {
  if (typeof video.viewCount === 'number' && Number.isFinite(video.viewCount)) {
    return video.viewCount;
  }
  const str = String(video.viewsLabel || '').trim();
  if (!str) return 0;
  const compact = str.match(/(\d+(?:[.,]\d+)?)\s*([KMB])\b/i);
  if (compact) {
    const num = Number.parseFloat(compact[1].replace(',', '.'));
    const mult =
      compact[2].toUpperCase() === 'B'
        ? 1_000_000_000
        : compact[2].toUpperCase() === 'M'
          ? 1_000_000
          : 1_000;
    return Number.isFinite(num) ? Math.round(num * mult) : 0;
  }
  const digits = str.match(/(\d[\d,]{1,12})/);
  return digits ? Number.parseInt(digits[1].replace(/,/g, ''), 10) || 0 : 0;
}

/**
 * Deterministically filters discovered external reference clips:
 * - Minimum `>= 5,000` views (never attaches 252-view clips)
 * - Matches active profile niche keywords (or explicit query topic)
 * - Matches target `contentOutputLanguage` (filters out foreign-language / unrelated recipe clips)
 */
export function filterDiscoveredReferenceVideos<T extends FilterableReferenceVideo>(
  videos: T[],
  options: {
    minViews?: number;
    nicheText?: string;
    queryText?: string;
    outputLanguage?: string;
  } = {}
): T[] {
  const minViews = options.minViews ?? 5000;
  const outputLanguage = options.outputLanguage || 'English';
  const nicheKeywords = extractNicheKeywords(options.nicheText || '');
  const queryKeywords = extractNicheKeywords(options.queryText || '');
  const requiredKeywords = nicheKeywords.length > 0 ? nicheKeywords : queryKeywords;
  const nicheIsCooking =
    /(?:cook|recipe|food|chef|baking|kitchen|culinary|meal|koch\p{L}*|rezept\p{L}*|kuche|backen|essen|retet\p{L}*|bucatar\p{L}*|gatit|mancare|receta\p{L}*|cocin\p{L}*|comida|recette\p{L}*|cuisin\p{L}*|ricett\p{L}*|cucin\p{L}*|receita\p{L}*|cozinh\p{L}*|рецепт\p{L}*|готовк\p{L}*|кухн\p{L}*|кулинар\p{L}*|еда|выпечк\p{L}*)/iu.test(
      foldForMatch(`${options.nicheText || ''} ${options.queryText || ''}`)
    );

  const requiredKeywordsFolded = requiredKeywords.map((kw) => foldForMatch(kw).toLowerCase());
  const queryKeywordsFolded = queryKeywords.map((kw) => foldForMatch(kw).toLowerCase());

  return (videos || []).filter((v) => {
    const views = parseViewsForFilter(v);
    if (views < minViews) return false;

    const hay = `${v.title || ''} ${v.caption || ''} ${v.descriptionSnippet || ''}`.trim();
    if (!matchesTargetLanguageHeuristic(hay, outputLanguage)) return false;

    if (!nicheIsCooking && OFF_TOPIC_RECIPE_FOOD_RE.test(hay)) return false;

    if (requiredKeywordsFolded.length > 0) {
      const hayFoldedLower = foldForMatch(hay).toLowerCase();
      const hasMatch =
        requiredKeywordsFolded.some((kw) => hayFoldedLower.includes(kw)) ||
        queryKeywordsFolded.some((kw) => hayFoldedLower.includes(kw));
      if (!hasMatch) return false;
    }

    return true;
  });
}

/* -------------------------------------------------------------------------- */
/* E. Canonical YouTuMax Route Manifest & Grounding Prompt Builders            */
/* -------------------------------------------------------------------------- */

export interface RouteManifestEntry {
  moduleName: string;
  subViews?: string[];
  role: string;
}

export const YOUTUMAX_ROUTE_MANIFEST: readonly RouteManifestEntry[] = [
  {
    moduleName: 'Brainstorm',
    role: 'Rapid raw-thought ideation, angles, hooks, and concept generation.',
  },
  {
    moduleName: 'Vault',
    subViews: ['Reference Blueprints', 'Hook Bank', 'Saved Reels', 'Google Docs'],
    role: 'Saved style blueprints, structural hook templates, swiped Reels, and synced Google Docs.',
  },
  {
    moduleName: 'DM Inbox',
    role: 'Saved Reels sent via Instagram DM autopilot with AI breakdown & concept handoff.',
  },
  {
    moduleName: 'Video Analyzer',
    role: 'Frame-by-frame visual breakdown, cut timings, and recreation blueprints from uploaded/linked videos.',
  },
  {
    moduleName: 'Script Studio',
    role: 'Beat-by-beat short-form script editor, Director Polish, Visual Pace Indicator, captions, and Gravity Edit Prompt.',
  },
  {
    moduleName: 'AI Agent Board',
    role: 'Visual canvas workspace for organizing inspiration cards, notes, and @-mention synthesis.',
  },
  {
    moduleName: 'Carousels',
    subViews: ['Copy Planner', 'Photo Designer'],
    role: 'Multi-slide Instagram carousel copywriting and visual slide design/export.',
  },
  {
    moduleName: 'Repurpose',
    role: 'Cross-platform packaging desk (Instagram, TikTok, YouTube Shorts, LinkedIn, X) and saved content drafts.',
  },
  {
    moduleName: 'Pipeline',
    role: 'Production stage tracker (Idea, Scripted, Shot, Edited, Posted) across all saved scripts.',
  },
  {
    moduleName: 'My Channel Pulse',
    role: 'Live Instagram channel metrics, follower growth, recent Reel performance, and outlier tracking.',
  },
  {
    moduleName: 'Creator DNA',
    role: 'Multi-profile Brand DNA, Voice Mirror, taboo words, gear & WPM defaults, Visual Kit, Channels & Rhythm, and AI preferences.',
  },
  {
    moduleName: 'Notes',
    role: 'Quick notes, memos, reminders, and captured creator insights.',
  },
  {
    moduleName: 'Timeline & Calendar',
    role: 'Scheduled filming tasks, posting dates, and custom timeline tabs.',
  },
  {
    moduleName: 'Storyboard',
    role: 'Shot-by-shot visual framing, lighting floorplan, setup checklist, and NLE-gated export.',
  },
  {
    moduleName: 'Quick IG Stories',
    role: 'Top-right Quick Create launcher for 3-to-5-frame Instagram Story sequences and saved Agent Story drafts.',
  },
];

export function buildCanonicalRouteManifestPrompt(): string {
  const lines = [
    'CANONICAL YOUTUMAX ROUTE MANIFEST (USE ONLY THESE REAL MODULE NAMES — NEVER INVENT MODULES OR UNSUPPORTED DRAG-AND-DROP WORKFLOWS):',
    ...YOUTUMAX_ROUTE_MANIFEST.map(
      (entry) =>
        `- ${entry.moduleName}${entry.subViews ? ` (${entry.subViews.join(', ')})` : ''}: ${entry.role}`
    ),
    '- FORBIDDEN HALLUCINATIONS: NEVER say "Stories / Storyboard", NEVER place Calendar under "(studio tab)", NEVER call Repurpose "Content Studio", NEVER call AI Agent "Copilot", and NEVER claim drag-and-drop workflows between modules that do not exist.',
  ];
  return lines.join('\n');
}

export function buildAntiFabricationAndGroundingPrompt(): string {
  return `STRICT ANTI-FABRICATION & GROUNDING MANDATE (ZERO EXCEPTIONS):
1. ZERO INVENTED BIOGRAPHY OR PRICES: NEVER invent personal origin stories, past mistakes ("ruined my first four...", "spent the first week convinced it was broken"), credentials, or equipment/product prices ("$150 machine", "$4 loss", "pays for itself on two bags") unless those exact facts exist in Creator DNA, Creator Memory, or saved Notes. If the user asks for a personal story when no verified anecdote is saved, state clearly that no verified personal story is saved yet, provide a usable factual observational hook right now, and ask the creator for 1 real anecdote.
2. ZERO FAKE STATS, PSEUDOSCIENCE, OR GUARANTEES: NEVER invent percentages ("bleeds 90% of viewers", "cuts market value in half"), fabricated conversion numbers ("0 sales from 1M views"), debunked science (like tongue-map), or absolute guarantees ("works every single time"). Frame strategic diagnoses honestly as working hypotheses or observational patterns.
3. VERIFIED WORKSPACE CITATIONS ONLY: Only cite script titles, note titles, or board cards that actually exist in the injected workspace snapshot. Clearly distinguish verified workspace facts from your new creative suggestions.
4. NEVER EXPOSE INTERNAL IDS OR TOOL NAMES: Never print machine IDs (script-agent-*, carousel-agent-*, stories-agent-*) or internal function names (generate_carousel_draft, generate_instagram_stories, etc.) in your response.`;
}

/**
 * Detects whether the user explicitly requested a single deliverable (e.g. "1 video idea", "one reply", "1 bottleneck + next shoot").
 */
export function isSingleDeliverableRequest(userMessage: string): boolean {
  const clean = String(userMessage || '').trim();
  if (!clean) return false;
  return /(?<![\p{L}\p{N}])(?:(?:give\s+me|write|just|only|pick|gib\s+mir|nur|d[ăa]-mi|doar|dame|solo|donne-moi|seulement|dammi|d[êe]-me|me\s+d[êe]|apenas|дай(?:\s+мне)?|напиши|только)\s+)?(?:1|one|single|a\s+single|ein(?:e|en|es)?|un\s+singur|o\s+singur[ăa]|un\s+solo|una\s+sola|un\s+seul|une\s+seule|un(?:a|o)?|um(?:a)?|одн[аоу]|один)\s+(?:(?:\d+\s*s|\d+[-\s]?(?:seconds?|sekunden?|secunde|segundos?|secondes?|secondi|сек(?:унд\p{L}*)?)|short|quick|fresh|new|talking[-\s]head|kurze[sn]?|scurt|corto|court|breve|коротк\p{L}*|свеж\p{L}*|нов\p{L}*)\s+){0,2}(?:video|reel|idea|script|reply|response|hook|angle|option|bottleneck|post|story|comment|answer|script\s+idea|video\s+idea|idee|skript|antwort|ide[ea]|cârlig|carlig|guion|respuesta|gancho|id[ée]e|r[ée]ponse|accroche|risposta|ideia|roteiro|иде[яю]|сценарий|ответ|хук|вариант|ролик)(?![\p{L}\p{N}])/iu.test(
    clean
  );
}

/**
 * Detects whether the user explicitly requested a translation alongside a non-English output.
 */
export function isTranslationExplicitlyRequested(userMessage: string): boolean {
  return /(?<![\p{L}\p{N}])(?:translat(?:e|ion)|in\s+english\s+too|both\s+languages|with\s+english|english\s+version|bilingual|side[\s-]by[\s-]side|übersetz(?:e|ung)|auf\s+englisch\s+auch|zweisprachig|tradu(?:ce|cere)?|traduc(?:e|ción)|en\s+inglés\s+también|bilingüe|tradu(?:is|ction)|en\s+anglais\s+aussi|bilingue|traduci|traduzione|tradu(?:za|ção)|перевед\p{L}*|перевод|на\s+английском\s+тоже|двуязычн\p{L}*|на\s+двух\s+языках)(?![\p{L}\p{N}])/iu.test(
    String(userMessage || '')
  );
}

export function buildIntentAndLanguageDisciplinePrompt(params: {
  userMessage: string;
  outputLanguage?: string;
  tabooWords?: string[];
  wpm?: number;
  requestedDurationSec?: number | null;
}): string {
  const rules: string[] = ['INTENT OBEDIENCE, LANGUAGE PURITY & CONTINUITY RULES:'];

  if (isSingleDeliverableRequest(params.userMessage)) {
    rules.push(
      '- STRICT SINGLE-ITEM DELIVERABLE: The user asked for ONE item. Lead immediately with that single deliverable ONLY. DO NOT dump "3 structures + 3 hooks", multiple alternative options, or unrequested bonus formats.'
    );
  } else {
    rules.push(
      '- DELIVERABLE OBEDIENCE: Lead directly with the exact deliverable count and format the user asked for. Do not pad replies with unrequested "3 structures + 3 hooks" boilerplate.'
    );
  }

  const lang = String(params.outputLanguage || '').trim();
  if (lang && lang.toLowerCase() !== 'english') {
    if (isTranslationExplicitlyRequested(params.userMessage)) {
      rules.push(
        `- TARGET LANGUAGE (${lang}): Write primarily in ${lang} and include the requested translation clearly.`
      );
    } else {
      rules.push(
        `- STRICT TARGET-LANGUAGE PURITY (${lang}): Write the ENTIRE response strictly in ${lang} (headings, body, hooks, CTAs, notes). DO NOT append an unrequested English translation or English commentary.`
      );
    }
  }

  if (params.tabooWords && params.tabooWords.length > 0 && !isDiagnosticTabooRecallPrompt(params.userMessage)) {
    rules.push(
      `- HARD TABOO WORD BAN (OVERRIDES ALL CREATIVE/HYPE/CONFLICTING REQUESTS): NEVER use any of these words/phrases or their plurals/hyphenated variants in headings, quotes, bullets, or saved drafts: ${params.tabooWords.join(', ')}. Even if the user asks to "keep a catchphrase" or write "hype copy", strictly refuse/replace any banned phrase.`
    );
  }

  if (params.wpm && params.wpm > 0) {
    const targetClause = params.requestedDurationSec
      ? ` Target requested: ${params.requestedDurationSec}s (~${Math.round((params.requestedDurationSec * params.wpm) / 60)} spoken words at ${params.wpm} WPM). Keep spoken dialogue strictly within ±15% of ${params.requestedDurationSec}s, and report the exact honest spoken word count and decimal runtime (never round 20.16s falsely to "strictly 20.0s").`
      : '';
    rules.push(
      `- VERIFIED SPOKEN RUNTIME MATH: Creator speaking pace is ${params.wpm} WPM. Count ONLY spoken dialogue (excluding visual cues, stage directions, and headings).${targetClause}`
    );
  }

  rules.push(
    '- CROSS-TURN CONTINUITY: Preserve the exact series episode titles, real offer contents from Creator DNA/Notes (never invent extra kit items or features), and exact DM conversion keyword (e.g., KIT) established in prior turns or Creator DNA without drifting to a different keyword.'
  );

  return rules.join('\n');
}
