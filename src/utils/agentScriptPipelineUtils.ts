import type {
  AgentScriptFormat,
  ProductionFormat,
  ScriptBlueprint,
  ScriptSectionItem,
  TimelineBeat,
} from '../types/script.ts';
import type { BrandIdentityProfile } from './brandDnaUtils.ts';
import { foldForMatch } from './textFoldUtils.ts';
import { normalizeUiLanguage, type UiLanguage } from '../i18n/supportedLanguages.ts';
import { translateFromActiveLanguage } from '../i18n/activeUiLanguageStore.ts';

export type BoardContextScope = 'selected' | 'chat_only' | 'entire_board';

export type ScriptStudioViewMode = 'spoken' | 'two_column' | 'shot_list';

export interface SelectedBoardCardSummary {
  id: string;
  title: string;
  kind: string;
  content: string;
  groupTitle?: string;
}

export interface BrainstormBriefCardData {
  id: string;
  ideaSummary: string;
  q1AngleQuestion: string;
  q1SuggestedAngles: string[];
  q2HookQuestion: string;
  q2SuggestedHook: string;
  q3FormatQuestion: string;
  q3RecommendedFormat: AgentScriptFormat;
  q3FormatReason: string;
  q4ProofEndingQuestion: string;
  q4SuggestedProofEnding: string;
}

export interface ApprovedStrategyBrief {
  ideaSummary: string;
  coreAngle: string;
  viewerHookPayoff: string;
  deliveryFormat: AgentScriptFormat;
  proofAndEnding: string;
  lockedAt: string;
}

export interface TypedAgentScriptPayload {
  title: string;
  format: AgentScriptFormat;
  full_spoken_script: string;
  sections: ScriptSectionItem[];
}

export const AGENT_SCRIPT_FORMAT_LABELS: Record<
  AgentScriptFormat,
  { label: string; shortLabel: string; description: string }
> = {
  talking_head: {
    label: 'Talking Head',
    shortLabel: 'Talking Head',
    description: 'Direct-to-camera spoken delivery with optional subtle pacing notes.',
  },
  voiceover_broll: {
    label: 'Voiceover + B-Roll',
    shortLabel: 'VO + B-Roll',
    description: 'Spoken narration paired with visual cutaways and B-roll cues.',
  },
  hybrid: {
    label: 'Hybrid',
    shortLabel: 'Hybrid',
    description: 'On-camera talking-head anchors alternating with visual proof B-roll.',
  },
  cinematic_shot_list: {
    label: 'Cinematic Shot List',
    shortLabel: 'Cinematic Shot List',
    description: 'Visual-only or silent timecoded shot sequence with camera & lighting cues.',
  },
};

export const ALL_AGENT_SCRIPT_FORMATS: AgentScriptFormat[] = [
  'talking_head',
  'voiceover_broll',
  'hybrid',
  'cinematic_shot_list',
];

export function normalizeAgentScriptFormat(raw?: string | null): AgentScriptFormat {
  const cleaned = String(raw || '').trim().toLowerCase();
  if (cleaned === 'vo_broll' || cleaned === 'voiceover_broll' || cleaned === 'broll_voiceover') {
    return 'voiceover_broll';
  }
  if (cleaned === 'hybrid') return 'hybrid';
  if (cleaned === 'cinematic_shot_list' || cleaned === 'cinematic_visual' || cleaned === 'text_over_broll') {
    return 'cinematic_shot_list';
  }
  return 'talking_head';
}

export function getLocalizedAgentScriptFormatMeta(
  format?: AgentScriptFormat | ProductionFormat | string | null,
  t?: (key: string) => string
): { label: string; shortLabel: string; description: string } {
  const canonical = normalizeAgentScriptFormat(format);
  const fallback = AGENT_SCRIPT_FORMAT_LABELS[canonical];
  const resolve = (field: 'label' | 'shortLabel' | 'description') => {
    const key = `board:formatLabels.${canonical}.${field}`;
    if (typeof t === 'function') {
      const translated = t(key);
      if (translated && translated !== key && !translated.startsWith('board:formatLabels.')) {
        return translated;
      }
    }
    return translateFromActiveLanguage(key, undefined, fallback[field]);
  };
  return {
    label: resolve('label'),
    shortLabel: resolve('shortLabel'),
    description: resolve('description'),
  };
}

const RAW_FORMAT_TOKEN_MAP: Array<{ pattern: RegExp; format: AgentScriptFormat }> = [
  { pattern: /\b(?:voiceover_broll|vo_broll|broll_voiceover)\b/gi, format: 'voiceover_broll' },
  { pattern: /\b(?:cinematic_shot_list|cinematic_visual)\b/gi, format: 'cinematic_shot_list' },
  { pattern: /\btalking_head\b/gi, format: 'talking_head' },
];

export function localizeAgentChipText(
  rawText: string,
  t?: (key: string) => string
): string {
  const input = String(rawText || '');
  if (!input) return input;
  const trimmedLower = input.trim().toLowerCase();
  if (trimmedLower === 'hybrid') {
    return getLocalizedAgentScriptFormatMeta('hybrid', t).label;
  }
  let result = input;
  for (const entry of RAW_FORMAT_TOKEN_MAP) {
    result = result.replace(entry.pattern, () => getLocalizedAgentScriptFormatMeta(entry.format, t).label);
  }
  return result;
}

export function mapAgentFormatToProductionFormat(format: AgentScriptFormat): ProductionFormat {
  switch (format) {
    case 'cinematic_shot_list':
      return 'cinematic_visual';
    case 'voiceover_broll':
      return 'voiceover_broll';
    case 'hybrid':
      return 'hybrid';
    case 'talking_head':
    default:
      return 'talking_head';
  }
}

export function mapProductionFormatToAgentFormat(
  format?: ProductionFormat | AgentScriptFormat | null,
  hasSpokenText = true
): AgentScriptFormat {
  if (format === 'talking_head') return 'talking_head';
  if (format === 'voiceover_broll') return 'voiceover_broll';
  if (format === 'hybrid') return 'hybrid';
  if (format === 'cinematic_shot_list' || format === 'cinematic_visual') {
    return 'cinematic_shot_list';
  }
  return hasSpokenText ? 'talking_head' : 'cinematic_shot_list';
}

/**
 * Resolves the active board context scope:
 * - If the user explicitly chose a scope, respect it (unless 'selected' has 0 cards, where it falls back to 'chat_only').
 * - Default when 1+ cards are selected -> 'selected'
 * - Default when 0 cards are selected -> 'chat_only'
 * - 'entire_board' is strictly opt-in.
 */
export function resolveBoardContextScope(params: {
  selectedCardCount: number;
  manualOverride?: BoardContextScope | null;
}): BoardContextScope {
  const { selectedCardCount, manualOverride } = params;
  if (manualOverride === 'entire_board') return 'entire_board';
  if (manualOverride === 'chat_only') return 'chat_only';
  if (manualOverride === 'selected') {
    return selectedCardCount > 0 ? 'selected' : 'chat_only';
  }
  return selectedCardCount > 0 ? 'selected' : 'chat_only';
}

/**
 * Builds the strict 3-Tier Context Priority instructions for the AI Agent system prompt.
 */
export function buildStrictThreeTierContextPrompt(params: {
  scope: BoardContextScope;
  selectedCards: SelectedBoardCardSummary[];
  allBoardCards?: SelectedBoardCardSummary[];
  brandDnaBlock?: string;
  approvedBrief?: ApprovedStrategyBrief | null;
}): string {
  const { scope, selectedCards, allBoardCards = [], brandDnaBlock = '', approvedBrief } = params;

  const includedCards =
    scope === 'selected'
      ? selectedCards
      : scope === 'entire_board'
        ? allBoardCards.slice(0, 18)
        : [];

  const tier1Lines = [
    '=== TIER 1 — CURRENT USER CHAT & CORE IDEA (ABSOLUTE AUTHORITY) ===',
    '- Follow the user’s explicit topic, angle, format, and constraints FIRST.',
    '- NEVER override, dilute, or swap the user’s core idea with unrelated topics from board cards or Brand DNA.',
    '- If the user asks for a talking-head script, monologue, or spoken lines, keep 100% of spoken dialogue verbatim and NEVER convert it into a silent shot list.',
  ];
  if (approvedBrief) {
    tier1Lines.push(
      '',
      'LOCKED APPROVED STRATEGY BRIEF (OBEY STRICTLY WITH ZERO DRIFT):',
      `- Core Idea: ${approvedBrief.ideaSummary}`,
      `- Core Angle / Contrarian Truth: ${approvedBrief.coreAngle}`,
      `- Viewer Hook & 2-Second Payoff: ${approvedBrief.viewerHookPayoff}`,
      `- Locked Delivery Format: ${AGENT_SCRIPT_FORMAT_LABELS[approvedBrief.deliveryFormat].label} (${approvedBrief.deliveryFormat})`,
      `- Proof & Ending / CTA: ${approvedBrief.proofAndEnding}`
    );
  }

  const tier2Lines = [
    '=== TIER 2 — EXPLICITLY INCLUDED BOARD CARDS (REFERENCE MATERIAL ONLY) ===',
  ];
  if (scope === 'chat_only' || includedCards.length === 0) {
    tier2Lines.push(
      '- CONTEXT SCOPE: CHAT ONLY (0 board cards attached). Do NOT pull, guess, or mix topics from any unattached board cards.'
    );
  } else {
    tier2Lines.push(
      scope === 'selected'
        ? `- CONTEXT SCOPE: SELECTED CARDS ONLY (${includedCards.length} explicitly selected). Use them ONLY for what the user requested (e.g., pacing, hook structure, facts). NEVER blend unrelated topics unless asked.`
        : `- CONTEXT SCOPE: ENTIRE BOARD (opt-in, ${includedCards.length} cards). Treat as background reference ONLY—never let unrelated cards hijack Tier 1.`
    );
    includedCards.forEach((card, idx) => {
      const groupPart = card.groupTitle ? ` [Group: ${card.groupTitle}]` : '';
      const cleanBody = String(card.content || '').replace(/\s+/g, ' ').trim().slice(0, 650);
      tier2Lines.push(
        `${idx + 1}. "${card.title}" (${card.kind})${groupPart}: ${cleanBody || '(No body text)'}`
      );
    });
  }

  const tier3Lines = [
    '=== TIER 3 — PROFILE & BRAND DNA (VOICE & POSITIONING LENS ONLY) ===',
    '- Use Brand DNA strictly to shape tone, pacing, audience resonance, and authenticity.',
    '- NEVER let Brand DNA override or replace the user’s chosen topic or requested format.',
  ];
  if (brandDnaBlock.trim()) {
    tier3Lines.push(brandDnaBlock.trim());
  }

  return [tier1Lines.join('\n'), tier2Lines.join('\n'), tier3Lines.join('\n')].join('\n\n');
}

export type AgentTurnReasoningIntent =
  | 'brainstorm_questions'
  | 'direct_script'
  | 'strategic_answer';

const EXPLICIT_HOOK_ONLY_REQUEST_RE =
  /(?<![\p{L}\p{N}])(?:(?:give\s+me|write(?:\s+me)?|draft(?:\s+me)?|pitch(?:\s+me)?|make(?:\s+me)?|generate|create|need|want|show\s+me|rewrite|schreib(?:e)?\s+mir|gib\s+mir|mach\s+mir|fa-mi|fă-mi|da-mi|dă-mi|scrie-mi|dame|escr[ií]beme|hazme|donne-moi|[ée]cris-moi|fais-moi|dammi|scrivimi|fammi|d[eêaá]-me|me\s+d[eêaá]|faz(?:-me)?|escreva|дай(?:\s+мне)?|напиши(?:\s+мне)?|сделай(?:\s+мне)?|придумай(?:\s+мне)?|предложи(?:\s+мне)?)\s+(?:(?:\d+|an?|ein(?:e|en)?|un(?:a|o|e)?|um|uma|des|quelques)\s+)?(?:(?:viral|short|strong|stronger|better|punchy|punchier|scroll-stopping|killer|quick|spoken|visual|opening|new|scurt|scurte|puternic|tari|kurz(?:e|en)?|stark(?:e|en)?|viral(?:e|en|es|i)?|corto|cortos|cortas|fuerte|fuertes|court|courte|courtes|percutant|forte|forti|curto|curtos|коротк\p{L}*|вирусн\p{L}*|сильн\p{L}*|мощн\p{L}*|цепляющ\p{L}*|остр\p{L}*|быстр\p{L}*)\s+){0,4}(?:hooks?(?:-uri)?|openers?|opening\s+lines?|einstieg(?:e|en)?|aufh[äa]nger|c[aâ]rlig(?:e)?|ganchos?|accroches?|ganci|хук(?:а|и|ов)?|зацепк\p{L}*)|^(?:\d+\s+)?(?:viral|short|strong|коротк\p{L}*|вирусн\p{L}*)\s+(?:hooks?(?:-uri)?|ganchos?|accroches?|хук(?:а|и|ов)?))(?![\p{L}\p{N}])/iu;

const FULL_SCRIPT_EXPLICIT_RE =
  /(?<![\p{L}\p{N}])(?:full\s+script|entire\s+script|whole\s+script|complete\s+script|beat[- ]by[- ]beat|полный\s+сценарий|весь\s+сценарий|tot\s+scriptul|script\s+complet|guion\s+completo|komplettes?\s+skript|roteiro\s+completo)(?![\p{L}\p{N}])/iu;

/**
 * Returns true when the user explicitly asked for hook(s) only across all 8 locales
 * (e.g., "fa-mi un hook viral...", "напиши короткий хук", "give me 3 hooks")
 * without asking for a full multi-beat script interview.
 */
export function isExplicitHookOnlyRequest(message: string): boolean {
  const msg = String(message || '').trim();
  if (!msg || FULL_SCRIPT_EXPLICIT_RE.test(msg)) return false;
  return EXPLICIT_HOOK_ONLY_REQUEST_RE.test(msg);
}

/**
 * Active Intent Reasoning classifier run before generating an AI Agent reply.
 */
export function classifyAgentTurnReasoning(params: {
  message: string;
  brainstormMode: boolean;
  hasApprovedBrief?: boolean;
}): AgentTurnReasoningIntent {
  const msg = String(params.message || '').trim();
  const lower = msg.toLowerCase();

  // Explicit hook-only request across all 8 locales -> bypass 4-question Strategy Brief interview!
  if (isExplicitHookOnlyRequest(msg)) {
    return 'strategic_answer';
  }

  // Explicit command to skip brainstorming and write immediately
  const wantsImmediateScript =
    /(?<![\p{L}\p{N}])(?:just\s+write|write\s+the\s+script\s+now|write\s+it\s+now|skip\s+questions|no\s+questions|draft\s+(?:me\s+)?(?:a|the)\s+(?:\d+s?\s+)?(?:talking\s+head|voiceover|hybrid|cinematic|reel|short|youtube)?\s*script|give\s+me\s+the\s+full\s+script|generate\s+the\s+script\s+now|schreib\s+(?:mir\s+)?(?:sofort\s+|einfach\s+)?das\s+skript|keine\s+fragen|scrie\s+(?:direct\s+)?scriptul|fără\s+întrebări|escribe\s+(?:el\s+guion\s+ahora|directamente\s+el\s+guion)|sin\s+preguntas|[ée]cris\s+(?:le\s+script\s+maintenant|directement\s+le\s+script)|sans\s+questions|scrivi\s+(?:subito\s+)?lo\s+script|senza\s+domande|escreva\s+(?:o\s+roteiro\s+agora|direto\s+o\s+roteiro)|sem\s+perguntas|просто\s+напиши\s+сценарий|напиши\s+(?:полный\s+)?сценарий\s+(?:прямо\s+)?сейчас|без\s+вопросов|пропусти\s+вопросы)(?![\p{L}\p{N}])/iu.test(
      lower
    );
  if (wantsImmediateScript) {
    return 'direct_script';
  }

  // If Brainstorm toggle is ON and no brief is locked yet, run the 4 Branded Questions flow
  if (params.brainstormMode && !params.hasApprovedBrief) {
    return 'brainstorm_questions';
  }

  // Explicit brainstorm or raw/partial exploratory idea
  const asksToBrainstorm =
    /(?<![\p{L}\p{N}])(?:brainstorm|help\s+me\s+flesh\s+out|help\s+me\s+shape|i\s+have\s+a\s+rough\s+idea|raw\s+idea|partial\s+idea|thinking\s+about\s+making\s+a\s+video|idea\s+about|explore\s+an\s+angle|what\s+angle\s+should\s+i\s+take|brainstorme|grobe\s+idee|hilf\s+mir.*auszuarbeiten|am\s+o\s+idee\s+brută|ajută-mă\s+să\s+dezvolt|lluvia\s+de\s+ideas|tengo\s+una\s+idea\s+inicial|remue-méninges|j'ai\s+une\s+idée\s+brute|ho\s+un'idea\s+grezza|tenho\s+uma\s+ideia\s+inicial|мозговой\s+штурм|поштурм\p{L}*|есть\s+сырая\s+идея|думаю\s+снять\s+видео\s+о|помоги\s+продумать\s+идею)(?![\p{L}\p{N}])/iu.test(
      lower
    );
  if (asksToBrainstorm && !params.hasApprovedBrief) {
    return 'brainstorm_questions';
  }

  // Strategic / analytical question that does NOT ask for a script
  const asksScriptOutput =
    /(?<![\p{L}\p{N}])(?:script|rewrite|talking\s+head|monologue|voiceover|shot\s+list|hook\s+lines?|write\s+a\s+reel|draft\s+a\s+reel|skript|umschreiben|shot[- ]?liste|rescrie|guion|reescribe|r[ée][ée]cris|riscrivi|roteiro|reescreva|сценарий|скрипт|перепиши|говорящ\p{L}*\s+голов\p{L}*|монолог|озвучк\p{L}*|шот[- ]?лист)(?![\p{L}\p{N}])/iu.test(
      lower
    );
  const looksLikeQuestion =
    /\?$/.test(msg) ||
    /^(?:why|how|what|when|should|which|compare|audit|review|analyze|explain|tell\s+me|warum|wie|was|wann|soll|welche|vergleich|analysiere|erkläre|de\s+ce|cum|ce|când|compară|analizează|explică|por\s+qué|cómo|qué|cuándo|compara|analiza|explica|pourquoi|comment|quoi|quand|compare|analyse|explique|perché|come|cosa|quando|confronta|analizza|spiega|por\s+que|como|qual|quando|analise|explique|почему|как|что|когда|стоит\s+ли|какой|сравни|проанализируй|разбери|объясни|расскажи)(?![\p{L}\p{N}])/iu.test(
      lower
    );

  if (looksLikeQuestion && !asksScriptOutput) {
    return 'strategic_answer';
  }

  // Short exploratory thought (< 16 words) without explicit format/script verb -> ask 4 brainstorm questions
  const wordCount = msg.split(/\s+/).filter(Boolean).length;
  if (
    !params.hasApprovedBrief &&
    !asksScriptOutput &&
    !looksLikeQuestion &&
    wordCount >= 3 &&
    wordCount <= 14 &&
    /(?<![\p{L}\p{N}])(?:video|reel|post|topic|story|idea|about|thema|idee|subiect|tema|sujet|id[ée]e|argomento|ideia|видео|рилс|ролик|пост|тема|история|идея|про)(?![\p{L}\p{N}])/iu.test(
      lower
    )
  ) {
    return 'brainstorm_questions';
  }

  return asksScriptOutput ? 'direct_script' : 'strategic_answer';
}

/**
 * Strict Format Detection Rules:
 * 1. Explicit manual or approved format wins.
 * 2. Talking Head whenever user asks for talking head, monologue, to-camera rant/story,
 *    or provides spoken script lines. NEVER turn a talking head request into a silent shot list.
 * 3. Hybrid when on-camera + B-roll switches are requested.
 * 4. Voiceover + B-Roll when spoken narration + B-roll is requested.
 * 5. Cinematic Shot List ONLY when explicitly silent / visual-only / no dialogue / montage shot list.
 */
export function detectStrictAgentScriptFormat(params: {
  userPrompt?: string;
  assistantText?: string;
  approvedFormat?: AgentScriptFormat | null;
  manualFormat?: AgentScriptFormat | null;
}): AgentScriptFormat {
  if (params.manualFormat && ALL_AGENT_SCRIPT_FORMATS.includes(params.manualFormat)) {
    return params.manualFormat;
  }
  if (params.approvedFormat && ALL_AGENT_SCRIPT_FORMATS.includes(params.approvedFormat)) {
    return params.approvedFormat;
  }

  const prompt = String(params.userPrompt || '');
  const draft = String(params.assistantText || '');
  const promptLower = prompt.toLowerCase();

  // Check explicit silent / visual-only shot list request FIRST only in the user's own prompt
  const explicitSilentShotList =
    /(?<![\p{L}\p{N}])(?:silent|no\s+dialogue|zero\s+dialogue|wordless|visual[- ]only|no\s+talking|without\s+speaking|no\s+voiceover|cinematic\s+shot\s+list|silent\s+montage|purely\s+visual|ohne\s+(?:text|dialog|sprache)|stumm|rein\s+visuell|fără\s+(?:dialog|voce)|doar\s+vizual|sin\s+(?:diálogo|voz)|solo\s+visual|sans\s+(?:dialogue|voix)|purement\s+visuel|senza\s+(?:dialogo|voce)|solo\s+visivo|sem\s+(?:diálogo|voz)|puramente\s+visual|без\s+(?:слов|диалога|озвучки|речи)|чисто\s+визуальн\p{L}*|немой\s+монтаж|кинематографич\p{L}*\s+шот[- ]?лист)(?![\p{L}\p{N}])/iu.test(
      promptLower
    );

  // Explicit talking head request in user prompt ALWAYS beats generic words like "cinematic"
  const explicitTalkingHead =
    /(?<![\p{L}\p{N}])(?:talking[- ]head|to[- ]camera|direct[- ]to[- ]camera|monologue|rant|speak\s+to\s+camera|spoken\s+script|storytime|vor\s+der\s+kamera|monolog|la\s+cameră|a\s+cámara|monólogo|face\s+caméra|in\s+camera|monologo|na\s+câmera|говорящ\p{L}*\s+голов\p{L}*|в\s+камеру|монолог|разговорн\p{L}*\s+сценарий)(?![\p{L}\p{N}])/iu.test(
      promptLower
    );
  const explicitHybrid =
    /(?<![\p{L}\p{N}])(?:hybrid|talking\s+head\s*\+\s*b-?roll|on[- ]camera\s*\+\s*b-?roll|a-?roll\s+and\s+b-?roll|switch\s+between\s+talking\s+head\s+and\s+b-?roll|гибрид\p{L}*|hibrid|híbrido|hybride|ibrido)(?![\p{L}\p{N}])/iu.test(
      promptLower
    );
  const explicitVoiceover =
    /(?<![\p{L}\p{N}])(?:voiceover|voice[- ]over|vo\s*\+?\s*b-?roll|narrated\s+b-?roll|off[- ]camera\s+narration|off[- ]?stimme|voce\s+pe\s+fundal|voz\s+en\s+off|voix\s+off|voce\s+fuori\s+campo|narração|locução|locucao|озвучк\p{L}*|закадров\p{L}*\s+голос\p{L}*)(?![\p{L}\p{N}])/iu.test(
      promptLower
    );

  if (explicitHybrid) return 'hybrid';
  if (explicitTalkingHead) return 'talking_head';
  if (explicitVoiceover) return 'voiceover_broll';
  if (explicitSilentShotList) return 'cinematic_shot_list';

  // Inspect generated draft structure: if it contains substantial spoken lines/quotes, NEVER mark as silent shot list
  const hasSpokenLinesInDraft =
    />\s*["“«][^"”»]{8,}/.test(draft) ||
    /(?<![\p{L}\p{N}])(?:spoken|dialogue|say:|hook:|beat\s+\d+:|хук:|бит\s+\d+:|речь:|текст:)(?![\p{L}\p{N}])/iu.test(
      draft
    ) ||
    /["“«][^"”»]{20,}["”»]/.test(draft);

  if (/(?<![\p{L}\p{N}])(?:hybrid|a-?roll\s*\+\s*b-?roll|гибрид)(?![\p{L}\p{N}])/iu.test(draft)) {
    return 'hybrid';
  }
  if (
    /(?<![\p{L}\p{N}])(?:voiceover|vo:|voz\s+en\s+off|voix\s+off|озвучка:)(?![\p{L}\p{N}])/iu.test(draft) &&
    !/(?<![\p{L}\p{N}])(?:talking[- ]head|to[- ]camera|говорящ\p{L}*\s+голов)(?![\p{L}\p{N}])/iu.test(draft)
  ) {
    return 'voiceover_broll';
  }
  if (
    !hasSpokenLinesInDraft &&
    /(?<![\p{L}\p{N}])(?:shot\s+list|shot\s+\d+|camera\s*&\s*framing|silent\s+montage|visual-only|шот[- ]?лист|кадр\s+\d+)(?![\p{L}\p{N}])/iu.test(
      draft
    )
  ) {
    return 'cinematic_shot_list';
  }

  return 'talking_head';
}

interface LocalizedBrainstormBriefTemplates {
  defaultIdea: string;
  defaultAudience: string;
  defaultTone: string;
  defaultBrand: string;
  refNote: (title: string) => string;
  q1AngleQuestion: (idea: string, brand: string) => string;
  q1SuggestedAngles: (ideaShort: string) => string[];
  q2HookQuestion: (audience: string, refNote: string) => string;
  q2SuggestedHook: (toneHead: string) => string;
  q3FormatQuestion: string;
  q3FormatReasons: Record<AgentScriptFormat, string>;
  q4ProofEndingQuestion: string;
  q4SuggestedProofEnding: string;
}

const LOCALIZED_BRAINSTORM_BRIEF_TEMPLATES: Readonly<
  Record<UiLanguage, LocalizedBrainstormBriefTemplates>
> = {
  en: {
    defaultIdea: 'Your next short-form video',
    defaultAudience: 'your core audience',
    defaultTone: 'sharp, direct, zero-fluff',
    defaultBrand: 'your brand',
    refNote: (title) => ` (inspired by "${title}")`,
    q1AngleQuestion: (idea, brand) =>
      `What's the contrarian truth about "${idea}" that most creators in ${brand}'s space get backwards?`,
    q1SuggestedAngles: (ideaShort) => [
      `Call out the common myth around "${ideaShort}" and show what actually works`,
      'Break down the 1 overlooked variable that changes the result immediately',
      'Share the unfiltered lesson you learned the hard way',
    ],
    q2HookQuestion: (audience, refNote) =>
      `Who among ${audience} stops scrolling in the first 2 seconds—and what visual or verbal tension hooks them${refNote}?`,
    q2SuggestedHook: (toneHead) =>
      `Open mid-action with a bold, ${toneHead} claim showing the payoff first.`,
    q3FormatQuestion: 'Which delivery format fits this story best?',
    q3FormatReasons: {
      talking_head: 'Direct-to-camera builds immediate trust and keeps your voice front and center.',
      voiceover_broll: 'Narration over B-roll lets viewers see the visual proof while you explain.',
      hybrid: 'Anchoring on camera with proof cutaways gives both personal authority and visual pace.',
      cinematic_shot_list: 'Visual-first shot sequencing lets lighting, movement, and sound carry the emotion.',
    },
    q4ProofEndingQuestion:
      'What real personal story, concrete example, or clip backs this up—and what feeling or CTA should viewers leave with?',
    q4SuggestedProofEnding:
      'Include 1 specific real-world proof moment and close with a save-worthy takeaway or natural comment prompt.',
  },
  de: {
    defaultIdea: 'Dein nächstes Kurzvideo',
    defaultAudience: 'deine Zielgruppe',
    defaultTone: 'direkt, präzise, ohne Füllwörter',
    defaultBrand: 'deine Marke',
    refNote: (title) => ` (inspiriert von „${title}“)`,
    q1AngleQuestion: (idea, brand) =>
      `Was ist die unbequeme Wahrheit über „${idea}“, die die meisten Creator im Umfeld von ${brand} falsch machen?`,
    q1SuggestedAngles: (ideaShort) => [
      `Entlarve den häufigsten Mythos rund um „${ideaShort}“ und zeige, was wirklich funktioniert`,
      'Zerlege den einen übersehenen Hebel, der das Ergebnis sofort verändert',
      'Teile die ungeschönte Lektion, die du selbst auf die harte Tour gelernt hast',
    ],
    q2HookQuestion: (audience, refNote) =>
      `Wer aus ${audience} stoppt in den ersten 2 Sekunden das Scrollen – und welche visuelle oder verbale Spannung packt sie${refNote}?`,
    q2SuggestedHook: (toneHead) =>
      `Starte mitten in der Aktion mit einer klaren, ${toneHead} Aussage und zeige den Nutzen zuerst.`,
    q3FormatQuestion: 'Welches Format passt am besten zu dieser Story?',
    q3FormatReasons: {
      talking_head: 'Direkt in die Kamera schafft sofort Vertrauen und stellt deine Stimme in den Mittelpunkt.',
      voiceover_broll: 'Voiceover über B-Roll zeigt den visuellen Beweis, während du erklärst.',
      hybrid: 'Kamera-Anker kombiniert mit Beweis-B-Roll liefert persönliche Autorität und hohes Tempo.',
      cinematic_shot_list: 'Visuelles Shot-Sequencing lässt Licht, Bewegung und Sound die Emotion tragen.',
    },
    q4ProofEndingQuestion:
      'Welche echte Erfahrung, welches konkrete Beispiel oder welcher Clip belegt das – und mit welchem Gefühl oder CTA sollen Zuschauer gehen?',
    q4SuggestedProofEnding:
      'Bau 1 konkreten Praxis-Beweis ein und schließe mit einem merkenswerten Fazit oder natürlichen Kommentar-Impuls ab.',
  },
  ro: {
    defaultIdea: 'Următorul tău video scurt',
    defaultAudience: 'publicul tău țintă',
    defaultTone: 'direct, clar, fără umplutură',
    defaultBrand: 'brandul tău',
    refNote: (title) => ` (inspirat din „${title}”)`,
    q1AngleQuestion: (idea, brand) =>
      `Care este adevărul contrarian despre „${idea}” pe care majoritatea creatorilor din nișa ${brand} îl înțeleg greșit?`,
    q1SuggestedAngles: (ideaShort) => [
      `Demontează mitul comun despre „${ideaShort}” și arată ce funcționează cu adevărat`,
      'Explică singura variabilă ignorată care schimbă rezultatul imediat',
      'Împărtășește lecția reală pe care ai învățat-o pe propria piele',
    ],
    q2HookQuestion: (audience, refNote) =>
      `Cine din ${audience} oprește scroll-ul în primele 2 secunde — și ce tensiune vizuală sau verbală îi prinde${refNote}?`,
    q2SuggestedHook: (toneHead) =>
      `Deschide direct în acțiune cu o afirmație ${toneHead}, arătând rezultatul din prima secundă.`,
    q3FormatQuestion: 'Ce format de filmare se potrivește cel mai bine acestei povești?',
    q3FormatReasons: {
      talking_head: 'Vorbitul direct la cameră construiește încredere rapid și pune vocea ta în prim-plan.',
      voiceover_broll: 'Narațiunea peste B-roll le permite privitorilor să vadă dovada vizuală în timp ce explici.',
      hybrid: 'Alternarea între cameră și cadre B-roll de dovadă oferă atât autoritate, cât și ritm vizual.',
      cinematic_shot_list: 'Secvențierea pur vizuală lasă lumina, mișcarea și sunetul să transmită emoția.',
    },
    q4ProofEndingQuestion:
      'Ce poveste personală reală, exemplu concret sau cadru susține ideea — și cu ce concluzie sau CTA să rămână privitorii?',
    q4SuggestedProofEnding:
      'Include 1 moment concret de dovadă din practică și încheie cu o concluzie de salvat sau o întrebare naturală pentru comentarii.',
  },
  es: {
    defaultIdea: 'Tu próximo video corto',
    defaultAudience: 'tu audiencia principal',
    defaultTone: 'directo, claro, sin relleno',
    defaultBrand: 'tu marca',
    refNote: (title) => ` (inspirado en «${title}»)`,
    q1AngleQuestion: (idea, brand) =>
      `¿Cuál es la verdad contraria sobre «${idea}» que la mayoría de los creadores en el espacio de ${brand} entienden al revés?`,
    q1SuggestedAngles: (ideaShort) => [
      `Desmonta el mito común sobre «${ideaShort}» y muestra lo que realmente funciona`,
      'Desglosa la única variable ignorada que cambia el resultado de inmediato',
      'Comparte la lección sin filtro que aprendiste por las malas',
    ],
    q2HookQuestion: (audience, refNote) =>
      `¿Quién de ${audience} deja de hacer scroll en los primeros 2 segundos y qué tensión visual o verbal los atrapa${refNote}?`,
    q2SuggestedHook: (toneHead) =>
      `Abre en plena acción con una afirmación ${toneHead} mostrando el resultado desde el inicio.`,
    q3FormatQuestion: '¿Qué formato de entrega encaja mejor con esta historia?',
    q3FormatReasons: {
      talking_head: 'Hablar directo a cámara genera confianza inmediata y mantiene tu voz al frente.',
      voiceover_broll: 'La voz en off sobre B-roll deja ver la prueba visual mientras explicas.',
      hybrid: 'Combinar cámara directa con cortes de B-roll aporta autoridad personal y ritmo visual.',
      cinematic_shot_list: 'Una lista de planos visual deja que la luz, el movimiento y el sonido carguen la emoción.',
    },
    q4ProofEndingQuestion:
      '¿Qué historia personal real, ejemplo concreto o clip respalda esto y con qué sensación o CTA deben irse los espectadores?',
    q4SuggestedProofEnding:
      'Incluye 1 momento específico de prueba real y cierra con una idea digna de guardar o un disparador natural de comentarios.',
  },
  fr: {
    defaultIdea: 'Ta prochaine vidéo courte',
    defaultAudience: 'ton audience principale',
    defaultTone: 'direct, précis, sans détour',
    defaultBrand: 'ta marque',
    refNote: (title) => ` (inspiré par « ${title} »)`,
    q1AngleQuestion: (idea, brand) =>
      `Quelle est la vérité à contre-courant sur « ${idea} » que la plupart des créateurs dans l’univers de ${brand} comprennent de travers ?`,
    q1SuggestedAngles: (ideaShort) => [
      `Démonte le mythe courant autour de « ${ideaShort} » et montre ce qui marche vraiment`,
      'Décortique la seule variable négligée qui change le résultat immédiatement',
      'Partage la leçon sans filtre apprise à la dure',
    ],
    q2HookQuestion: (audience, refNote) =>
      `Qui dans ${audience} arrête de scroller dans les 2 premières secondes — et quelle tension visuelle ou verbale les accroche${refNote} ?`,
    q2SuggestedHook: (toneHead) =>
      `Ouvre en pleine action avec une affirmation ${toneHead} en montrant le résultat d’emblée.`,
    q3FormatQuestion: 'Quel format de diffusion convient le mieux à cette histoire ?',
    q3FormatReasons: {
      talking_head: 'Le face caméra crée une confiance immédiate et met ta voix au centre.',
      voiceover_broll: 'La voix off sur B-roll montre la preuve visuelle pendant que tu expliques.',
      hybrid: 'Alterner face caméra et plans de preuve B-roll allie autorité personnelle et rythme visuel.',
      cinematic_shot_list: 'Une séquence de plans visuelle laisse la lumière, le mouvement et le son porter l’émotion.',
    },
    q4ProofEndingQuestion:
      'Quelle histoire personnelle réelle, quel exemple concret ou quel clip appuie ce point — et avec quel ressenti ou CTA laisser le spectateur ?',
    q4SuggestedProofEnding:
      'Ajoute 1 preuve concrète issue du réel et termine par un point à enregistrer ou une question naturelle pour les commentaires.',
  },
  it: {
    defaultIdea: 'Il tuo prossimo video breve',
    defaultAudience: 'il tuo pubblico principale',
    defaultTone: 'diretto, incisivo, senza giri di parole',
    defaultBrand: 'il tuo brand',
    refNote: (title) => ` (ispirato a «${title}»)`,
    q1AngleQuestion: (idea, brand) =>
      `Qual è la verità controcorrente su «${idea}» che la maggior parte dei creator nel settore di ${brand} sbaglia?`,
    q1SuggestedAngles: (ideaShort) => [
      `Smonta il mito più comune su «${ideaShort}» e mostra cosa funziona davvero`,
      'Analizza l’unica variabile trascurata che cambia subito il risultato',
      'Condividi la lezione autentica imparata sul campo',
    ],
    q2HookQuestion: (audience, refNote) =>
      `Chi tra ${audience} smette di scorrere nei primi 2 secondi — e quale tensione visiva o verbale lo aggancia${refNote}?`,
    q2SuggestedHook: (toneHead) =>
      `Apri nel vivo dell’azione con un’affermazione ${toneHead} mostrando subito il risultato.`,
    q3FormatQuestion: 'Quale formato si adatta meglio a questa storia?',
    q3FormatReasons: {
      talking_head: 'Parlare diretto in camera crea fiducia immediata e mette la tua voce al centro.',
      voiceover_broll: 'La voce fuori campo sul B-roll mostra la prova visiva mentre spieghi.',
      hybrid: 'Alternare camera diretta e B-roll di prova unisce autorevolezza personale e ritmo visivo.',
      cinematic_shot_list: 'Una sequenza visiva lascia che luce, movimento e suono trasmettano l’emozione.',
    },
    q4ProofEndingQuestion:
      'Quale storia personale reale, esempio concreto o clip dimostra il punto — e con quale sensazione o CTA vuoi chiudere?',
    q4SuggestedProofEnding:
      'Inserisci 1 prova concreta dal mondo reale e chiudi con un punto da salvare o uno spunto naturale per i commenti.',
  },
  pt: {
    defaultIdea: 'Seu próximo vídeo curto',
    defaultAudience: 'seu público principal',
    defaultTone: 'direto, afiado, sem enrolação',
    defaultBrand: 'sua marca',
    refNote: (title) => ` (inspirado em «${title}»)`,
    q1AngleQuestion: (idea, brand) =>
      `Qual é a verdade contrária sobre «${idea}» que a maioria dos criadores no nicho de ${brand} entende ao contrário?`,
    q1SuggestedAngles: (ideaShort) => [
      `Derrube o mito comum sobre «${ideaShort}» e mostre o que realmente funciona`,
      'Mostre a única variável ignorada que muda o resultado na hora',
      'Compartilhe a lição real que você aprendeu na prática',
    ],
    q2HookQuestion: (audience, refNote) =>
      `Quem entre ${audience} para de rolar nos primeiros 2 segundos — e qual tensão visual ou verbal prende a atenção${refNote}?`,
    q2SuggestedHook: (toneHead) =>
      `Abra no meio da ação com uma afirmação ${toneHead} mostrando o resultado logo no início.`,
    q3FormatQuestion: 'Qual formato de entrega combina melhor com essa história?',
    q3FormatReasons: {
      talking_head: 'Falar direto para a câmera gera confiança imediata e destaca sua voz.',
      voiceover_broll: 'Narração sobre B-roll deixa o público ver a prova visual enquanto você explica.',
      hybrid: 'Alternar câmera direta com cortes de B-roll une autoridade pessoal e ritmo visual.',
      cinematic_shot_list: 'Sequência visual de planos deixa luz, movimento e som conduzirem a emoção.',
    },
    q4ProofEndingQuestion:
      'Qual história pessoal real, exemplo concreto ou clipe comprova isso — e com qual sensação ou CTA o público deve sair?',
    q4SuggestedProofEnding:
      'Inclua 1 momento específico de prova real e feche com um insight digno de salvar ou um convite natural para comentários.',
  },
  ru: {
    defaultIdea: 'Ваш следующий короткий ролик',
    defaultAudience: 'ваша целевая аудитория',
    defaultTone: 'прямой, чёткий, без воды',
    defaultBrand: 'вашего бренда',
    refNote: (title) => ` (по мотивам «${title}»)`,
    q1AngleQuestion: (idea, brand) =>
      `В чём неочевидная правда про «${idea}», которую большинство авторов в нише ${brand} понимают наоборот?`,
    q1SuggestedAngles: (ideaShort) => [
      `Разбери частый миф вокруг «${ideaShort}» и покажи, что работает на самом деле`,
      'Разложи 1 упущенную деталь, которая сразу меняет результат',
      'Поделись честным уроком из собственного опыта без прикрас',
    ],
    q2HookQuestion: (audience, refNote) =>
      `Кто из ${audience} остановит скролл в первые 2 секунды — и какое визуальное или словесное напряжение его зацепит${refNote}?`,
    q2SuggestedHook: (toneHead) =>
      `Начни прямо в действии с сильного тезиса (${toneHead}) и покажи результат с первого кадра.`,
    q3FormatQuestion: 'Какой формат подачи лучше всего раскроет эту историю?',
    q3FormatReasons: {
      talking_head: 'Разговор прямо в камеру быстрее всего строит доверие и держит фокус на вашем голосе.',
      voiceover_broll: 'Озвучка поверх B-roll позволяет зрителям сразу видеть визуальное доказательство.',
      hybrid: 'Сочетание говорящей головы и перебивок с доказательствами даёт и авторитет, и динамику.',
      cinematic_shot_list: 'Визуальный шот-лист позволяет свету, движению и звуку передать эмоцию без лишних слов.',
    },
    q4ProofEndingQuestion:
      'Какая реальная личная история, конкретный пример или кадр подтверждает идею — и с какой мыслью или CTA зритель должен уйти?',
    q4SuggestedProofEnding:
      'Добавь 1 конкретный реальный факт или пример и заверши выводом для сохранения или естественным вопросом в комментарии.',
  },
};

export function buildBrandAwareBrainstormBrief(params: {
  ideaText: string;
  brandIdentity?: Partial<BrandIdentityProfile> | null;
  selectedCards?: SelectedBoardCardSummary[];
  uiLanguage?: UiLanguage | string | null;
}): BrainstormBriefCardData {
  const lang = params.uiLanguage ? normalizeUiLanguage(params.uiLanguage) : 'en';
  const tpl = LOCALIZED_BRAINSTORM_BRIEF_TEMPLATES[lang] || LOCALIZED_BRAINSTORM_BRIEF_TEMPLATES.en;

  const cleanIdea = String(params.ideaText || '').trim().slice(0, 220) || tpl.defaultIdea;
  const audience = params.brandIdentity?.targetAudience?.trim() || tpl.defaultAudience;
  const tone = params.brandIdentity?.toneOfVoice?.trim() || tpl.defaultTone;
  const brandName = params.brandIdentity?.brandName?.trim() || tpl.defaultBrand;
  const refNote =
    params.selectedCards && params.selectedCards.length > 0
      ? tpl.refNote(params.selectedCards[0].title)
      : '';

  const recommendedFormat = detectStrictAgentScriptFormat({ userPrompt: cleanIdea });

  return {
    id: `brief-${Date.now()}`,
    ideaSummary: cleanIdea,
    q1AngleQuestion: tpl.q1AngleQuestion(cleanIdea, brandName),
    q1SuggestedAngles: tpl.q1SuggestedAngles(cleanIdea.slice(0, 48)),
    q2HookQuestion: tpl.q2HookQuestion(audience, refNote),
    q2SuggestedHook: tpl.q2SuggestedHook(tone.split(',')[0].trim().toLowerCase()),
    q3FormatQuestion: tpl.q3FormatQuestion,
    q3RecommendedFormat: recommendedFormat,
    q3FormatReason: tpl.q3FormatReasons[recommendedFormat],
    q4ProofEndingQuestion: tpl.q4ProofEndingQuestion,
    q4SuggestedProofEnding: tpl.q4SuggestedProofEnding,
  };
}

export function formatApprovedBriefToBoardMarkdown(brief: ApprovedStrategyBrief): string {
  return [
    `## Approved Strategy Brief`,
    `**Core Idea:** ${brief.ideaSummary}`,
    `**1. Core Angle / Contrarian Truth:** ${brief.coreAngle}`,
    `**2. Viewer Hook & 2-Second Payoff:** ${brief.viewerHookPayoff}`,
    `**3. Delivery Format:** ${AGENT_SCRIPT_FORMAT_LABELS[brief.deliveryFormat].label}`,
    `**4. Proof & Ending:** ${brief.proofAndEnding}`,
  ].join('\n\n');
}

export function formatApprovedBriefPrompt(brief: ApprovedStrategyBrief): string {
  return [
    `Lock this Approved Strategy Brief and write the complete ${AGENT_SCRIPT_FORMAT_LABELS[brief.deliveryFormat].label} script now (obeying every answer strictly with zero drift):`,
    `- Core Idea: ${brief.ideaSummary}`,
    `- Core Angle / Contrarian Truth: ${brief.coreAngle}`,
    `- Viewer Hook & 2-Second Payoff: ${brief.viewerHookPayoff}`,
    `- Delivery Format: ${AGENT_SCRIPT_FORMAT_LABELS[brief.deliveryFormat].label} (${brief.deliveryFormat})`,
    `- Proof & Ending / CTA: ${brief.proofAndEnding}`,
    `Write 100% ready-to-read spoken lines clearly grouped by section (HOOK, BEAT 1, BEAT 2, CTA).`,
  ].join('\n');
}

function cleanLineMarkdown(input: string): string {
  return String(input || '')
    .replace(/\*\*([^*]+)\*\*/g, '$1')
    .replace(/__([^_]+)__/g, '$1')
    .replace(/`([^`]+)`/g, '$1')
    .replace(/^\s*>\s*/, '')
    .replace(/^["“]|["”]$/g, '')
    .trim();
}

/**
 * Deterministically parses an assistant's script reply into a lossless TypedAgentScriptPayload.
 * NEVER drops spoken words or turns talking-head dialogue into empty silent shots.
 */
export function extractTypedScriptFromAssistantText(params: {
  text: string;
  titleHint?: string;
  userPrompt?: string;
  explicitFormat?: AgentScriptFormat | null;
  serverStructuredScript?: Partial<TypedAgentScriptPayload> | null;
}): TypedAgentScriptPayload {
  const rawText = String(params.text || '').trim();
  const format = detectStrictAgentScriptFormat({
    userPrompt: params.userPrompt,
    assistantText: rawText,
    manualFormat: params.explicitFormat ?? params.serverStructuredScript?.format ?? null,
  });

  // If the server already returned a valid typed script payload, sanitize & honor it verbatim!
  if (
    params.serverStructuredScript &&
    Array.isArray(params.serverStructuredScript.sections) &&
    params.serverStructuredScript.sections.length > 0
  ) {
    const cleanSections: ScriptSectionItem[] = params.serverStructuredScript.sections
      .map((sec, idx) => ({
        label: String(sec?.label || (idx === 0 ? 'HOOK' : `BEAT ${idx}`)).trim(),
        ...(sec?.timecode ? { timecode: String(sec.timecode).trim() } : {}),
        spoken_line: String(sec?.spoken_line || '').trim(),
        ...(sec?.visual_cue ? { visual_cue: String(sec.visual_cue).trim() } : {}),
        ...(sec?.delivery_note ? { delivery_note: String(sec.delivery_note).trim() } : {}),
      }))
      .filter((s) => Boolean(s.spoken_line || s.visual_cue));

    if (cleanSections.length > 0) {
      const joinedSpoken = cleanSections
        .map((s) => s.spoken_line)
        .filter(Boolean)
        .join('\n\n')
        .trim();
      const explicitFull = String(params.serverStructuredScript.full_spoken_script || '').trim();
      const fullSpoken =
        format === 'cinematic_shot_list' && !explicitFull && !joinedSpoken
          ? ''
          : explicitFull || joinedSpoken;
      return {
        title:
          String(params.serverStructuredScript.title || params.titleHint || 'Untitled Script')
            .trim()
            .slice(0, 120),
        format,
        full_spoken_script: fullSpoken,
        sections: cleanSections,
      };
    }
  }

  // Deterministic verbatim extraction from readable chat markdown
  const lines = rawText.split(/\r?\n/);
  let extractedTitle = (params.titleHint || '').trim();
  const sections: ScriptSectionItem[] = [];

  let currentLabel = 'HOOK';
  let currentTimecode = '';
  let currentSpoken: string[] = [];
  let currentVisual: string[] = [];
  let currentDelivery: string[] = [];
  let seenExplicitHeading = false;

  const flushSection = () => {
    const spoken_line = currentSpoken.join(' ').replace(/\s+/g, ' ').trim();
    const visual_cue = currentVisual.join(' · ').replace(/\s+/g, ' ').trim();
    const delivery_note = currentDelivery.join(' · ').replace(/\s+/g, ' ').trim();
    const on_screen_text = currentOnScreenText.join(' · ').replace(/\s+/g, ' ').trim();
    const cleanSpoken = sanitizeSpokenLineForTeleprompter(spoken_line);
    if (cleanSpoken || visual_cue || on_screen_text) {
      sections.push({
        label: currentLabel,
        ...(currentTimecode ? { timecode: currentTimecode } : {}),
        spoken_line: cleanSpoken,
        ...(visual_cue ? { visual_cue } : {}),
        ...(on_screen_text ? { on_screen_text } : {}),
        ...(delivery_note ? { delivery_note } : {}),
      });
    }
    currentSpoken = [];
    currentVisual = [];
    currentOnScreenText = [];
    currentDelivery = [];
    currentTimecode = '';
  };

  let currentOnScreenText: string[] = [];
  let inTrailingMetadataBlock = false;

  const sectionLabelRe =
    /^(?:0?\d+[.)]?\s+)?(hook|opening|intro|beat\s*\d+|body|value|proof|shift|twist|story|payoff|cta|outro|ending|shot\s*\d+|scene\s*\d+|section\s*\d+|einstieg|aufhanger|szene\s*\d+|abschluss|gancho|apertura|escena\s*\d+|cierre|accroche|ouverture|scene\s*\d+|conclusion|gancio|chiusura|cena\s*\d+|fechamento|хук|зацепка|открытие|интро|бит\s*\d+|основная\s+часть|развитие|доказательство|поворот|развязка|финал|концовка|призыв|кадр\s*\d+|сцена\s*\d+)(?:\s*[-–—:(]\s*([^)\]]+)\)?)?/iu;
  const timecodeRe = /(\d+:\d{2}(?:\s*[-–—]\s*\d+:\d{2})?|\d+\s*[-–—]\s*\d+\s*(?:s|с|сек))/iu;
  const trailingMetadataHeadingRe =
    /^(?:production\s+delivery\s+check|delivery\s+check|timing\s+check|pacing\s+summary|production\s+(?:summary|notes?|checklist)|script\s+summary|summary|cover\s+title|thumbnail\s+(?:text|title)|hashtags?|keywords?|caption|seo|why\s+this\s+works|next\s+steps|filming\s+notes?|word\s+count|estimated\s+runtime|verificare\s+durata|zeitcheck|control\s+de\s+duracion|controle\s+de\s+duree|controllo\s+durata|verificacao\s+de\s+duracao|проверка\s+хронометража|итог|резюме|хештеги|хэштеги|обложка|описание\s+поста)/iu;

  for (const rawLine of lines) {
    const line = rawLine.trim();
    if (!line || /^---+$/.test(line)) continue;
    const foldedLine = foldForMatch(line);

    // Skip standalone hashtag / keyword lines so they never pollute spoken Teleprompter text
    if (/^(?:#[\p{L}\p{N}_]+\s*){2,}$/u.test(line)) {
      continue;
    }

    // Stop collecting spoken dialogue once a post-script metadata/summary heading begins
    const strippedHeadingCandidate = line
      .replace(/^#{1,4}\s+/, '')
      .replace(/^\*\*|\*\*$/g, '')
      .replace(/[:—–-]+$/, '')
      .trim();
    if (
      (sections.length > 0 || currentSpoken.length > 0 || currentVisual.length > 0) &&
      trailingMetadataHeadingRe.test(foldForMatch(strippedHeadingCandidate))
    ) {
      flushSection();
      inTrailingMetadataBlock = true;
      continue;
    }

    // Check if a new real beat/section heading resumes after metadata
    const cleanedHeading = line.replace(/^#{1,4}\s+/, '').replace(/^\*\*|\*\*$/g, '').trim();
    const foldedHeading = foldForMatch(cleanedHeading);
    const isHeadingCandidate =
      /^#{1,4}\s+/.test(line) ||
      (/^\*\*[^*]+\*\*/.test(line) && sectionLabelRe.test(foldedHeading)) ||
      /^\[\d+:\d{2}/.test(line) ||
      (/^[\p{Lu}\p{N}\s—–-]{2,28}(?:\s*\([^)]+\))?\s*:?$/u.test(cleanedHeading) &&
        sectionLabelRe.test(foldedHeading));

    if (inTrailingMetadataBlock) {
      if (isHeadingCandidate && sectionLabelRe.test(foldedHeading)) {
        inTrailingMetadataBlock = false;
      } else {
        continue;
      }
    }

    // Skip meta preamble lines like "Here is your Talking Head script:" (8 languages)
    if (
      sections.length === 0 &&
      currentSpoken.length === 0 &&
      /^(?:here(?:'s| is)|locked|sure|great|absolutely|below is|hier ist|iata|aqui tienes|voici|ecco|aqui esta|вот твой|вот ваш|ниже)/iu.test(
        foldedLine
      ) &&
      line.length < 130 &&
      /:$/.test(line)
    ) {
      continue;
    }

    // Check title line (`# Title` or `**Title:** ...` / localized equivalents)
    if (!extractedTitle) {
      const titleMatch = line.match(
        /^(?:#\s+|(?:\*\*)?(?:title|titel|titlu|titulo|título|titre|titolo|название|заголовок):?(?:\*\*)?\s*:?\s*)(.+)$/iu
      );
      if (titleMatch?.[1] && (/^#\s+/.test(line) || /:/.test(line))) {
        extractedTitle = cleanLineMarkdown(titleMatch[1]).slice(0, 110);
        continue;
      }
    }

    // Detect labeled field lines across all 8 languages (`Time Segment:`, `Pacing Tag:`, `Production Cue:`, `On-Screen Text:`, `Visual:`, `Spoken:`, etc.)
    const colonFieldIdx = line.indexOf(':');
    if (colonFieldIdx > 0 && colonFieldIdx < 48) {
      const rawPrefix = line
        .slice(0, colonFieldIdx)
        .replace(/^(?:[-*•]\s*)?/, '')
        .replace(/\*{1,2}/g, '')
        .trim();
      const foldedKey = foldForMatch(rawPrefix).toLowerCase();

      // Metadata-only keys that MUST NEVER enter spoken_line
      if (
        /^(?:cover\s+title|thumbnail(?:\s+text|\s+title)?|hashtags?|keywords?|caption|seo|summary|production\s+summary|production\s+delivery\s+check|delivery\s+check|timing\s+check|word\s+count|spoken\s+word\s+count|estimated\s+(?:runtime|duration)|runtime|duration|total\s+(?:words|runtime|duration)|target\s+(?:length|duration)|notes?|why\s+this\s+works|хештеги|хэштеги|обложка|длительность|хронометраж)$/iu.test(
          foldedKey
        )
      ) {
        continue;
      }

      if (/^(?:time\s+segment|timecode|timestamp|timing|segment|таймкод|интервал)$/iu.test(foldedKey)) {
        const tcVal = cleanLineMarkdown(line.slice(colonFieldIdx + 1).replace(/^\*{1,2}\s*/, ''));
        if (tcVal) {
          currentTimecode = tcVal.match(timecodeRe)?.[1] || tcVal.slice(0, 32);
        }
        continue;
      }

      const isOnScreenKey =
        /^(?:on-?screen\s+text|text\s+overlay|screen\s+text|overlay\s+text|ost|text\s+on\s+screen|bildschirmtext|text\s+pe\s+ecran|texto\s+en\s+pantalla|texte\s+a\s+l'ecran|testo\s+su\s+schermo|texto\s+na\s+tela|текст\s+на\s+экране|титр\p{L}*)$/iu.test(
          foldedKey
        );
      if (isOnScreenKey) {
        const val = cleanLineMarkdown(line.slice(colonFieldIdx + 1).replace(/^\*{1,2}\s*/, ''));
        if (val) currentOnScreenText.push(val);
        continue;
      }

      const isFieldKey =
        /^(?:spoken(?:\s+line|\s+script)?|dialogue|voiceover|vo|script|line|gesprochen|text|sprechen|dialog|vorbire|replic[ae]|voce|hablado|voz|guion|parle|voix|parlato|dialogo|fala|falado|narracao|речь|текст|озвучка|голос|говорим|слова|диалог|visual(?:\s*\/\s*action|\s+cue|\s+shot|\s+note|\s+direction)?|production\s+cue|b-?roll|shot(?:\s*\/\s*framing)?|camera(?:\s*&\s*framing)?|framing|lighting|action|bild(?:\s*\/\s*aktion)?|kamera|aktion|vizual(?:\s*\/\s*actiune)?|actiune|cadru|escena|camara|accion|visuel|plan|visivo|inquadratura|azione|cena|acao|визуал(?:\s*\/\s*действие)?|картинка|видеоряд|кадр|съемка|действие|delivery(?:\s+note|\s+check)?|pacing(?:\s+tag|\s+note)?|tone|audio|sfx|tonfall|tempo|ton|ritm|ritmo|tono|подача|интонация|темп|аудио|звук)$/iu.test(
          foldedKey
        );
      if (isFieldKey) {
        const val = cleanLineMarkdown(line.slice(colonFieldIdx + 1).replace(/^\*{1,2}\s*/, ''));
        if (!val) continue;
        if (
          /^(?:spoken|dialogue|voiceover|vo$|script|line|gesprochen|text$|sprechen|dialog|vorbire|replic|voce|hablado|voz|guion|parle|voix|parlato|dialogo|fala|falado|narracao|речь|текст$|озвучка|голос|говорим|слова|диалог)/iu.test(
            foldedKey
          )
        ) {
          const extracted = extractInlineBracketCuesFromSpoken(val);
          if (extracted.visualCues.length > 0) currentVisual.push(...extracted.visualCues);
          if (extracted.onScreenTexts.length > 0) currentOnScreenText.push(...extracted.onScreenTexts);
          if (extracted.deliveryCues.length > 0) currentDelivery.push(...extracted.deliveryCues);
          if (extracted.cleanedSpoken) currentSpoken.push(extracted.cleanedSpoken);
        } else if (
          /^(?:delivery|pacing|tone|tonfall|tempo|ton$|ritm|ritmo|tono|подача|интонация|темп)/iu.test(
            foldedKey
          )
        ) {
          currentDelivery.push(val);
        } else {
          currentVisual.push(val);
        }
        continue;
      }
    }

    if (isHeadingCandidate) {
      const secMatch = foldedHeading.match(sectionLabelRe);
      if (secMatch || /^#{2,4}\s+/.test(line) || /^\[\d+:\d{2}/.test(line)) {
        // If we haven't seen an explicit section heading yet, any preceding paragraph was an AI intro overview — discard it so HOOK starts cleanly!
        if (!seenExplicitHeading && sections.length === 0) {
          currentSpoken = [];
          currentVisual = [];
          currentOnScreenText = [];
          currentDelivery = [];
          currentTimecode = '';
        } else {
          flushSection();
        }
        seenExplicitHeading = true;
        const tc = cleanedHeading.match(timecodeRe)?.[1] || '';
        currentTimecode = tc;
        // Check if inline spoken text follows a colon on the same line
        const colonIdx = cleanedHeading.indexOf(':');
        if (colonIdx > 0 && colonIdx < 45 && !/\d:\d{2}/.test(cleanedHeading.slice(colonIdx - 1, colonIdx + 3))) {
          currentLabel = cleanLineMarkdown(cleanedHeading.slice(0, colonIdx)).toUpperCase() || `BEAT ${sections.length + 1}`;
          const inlineBody = cleanLineMarkdown(cleanedHeading.slice(colonIdx + 1).replace(/^\*{1,2}\s*/, ''));
          if (inlineBody) {
            if (format === 'cinematic_shot_list') {
              currentVisual.push(inlineBody);
            } else {
              const extracted = extractInlineBracketCuesFromSpoken(inlineBody);
              if (extracted.visualCues.length > 0) currentVisual.push(...extracted.visualCues);
              if (extracted.onScreenTexts.length > 0) currentOnScreenText.push(...extracted.onScreenTexts);
              if (extracted.cleanedSpoken) currentSpoken.push(extracted.cleanedSpoken);
            }
          }
        } else {
          const cleanLabel = cleanedHeading
            .replace(/\[?\d+:\d{2}(?:\s*[-–—]\s*\d+:\d{2})?\]?/g, '')
            .replace(/\(?\d+\s*[-–—]\s*\d+\s*(?:s|с|сек)\)?/giu, '')
            .replace(/^\d{1,2}\s+/, '')
            .replace(/[()[\]]/g, '')
            .replace(/[:–—-]+$/, '')
            .trim();
          currentLabel = (cleanLabel || `BEAT ${sections.length + 1}`).toUpperCase().slice(0, 48);
        }
        continue;
      }
    }

    const cleanedContent = cleanLineMarkdown(line.replace(/^[-*•]\s+/, ''));
    if (!cleanedContent) continue;

    if (format === 'cinematic_shot_list' && !/^>/.test(line)) {
      currentVisual.push(cleanedContent);
    } else {
      const extracted = extractInlineBracketCuesFromSpoken(cleanedContent);
      if (extracted.visualCues.length > 0) currentVisual.push(...extracted.visualCues);
      if (extracted.onScreenTexts.length > 0) currentOnScreenText.push(...extracted.onScreenTexts);
      if (extracted.deliveryCues.length > 0) currentDelivery.push(...extracted.deliveryCues);
      if (extracted.cleanedSpoken) {
        currentSpoken.push(extracted.cleanedSpoken);
      }
    }
  }

  flushSection();

  // Safety guarantee: if parser produced 0 sections from a plain paragraph script, keep cleaned spoken text
  if (sections.length === 0 && rawText) {
    const paragraphs = rawText
      .split(/\n{2,}/)
      .map((p) => sanitizeSpokenLineForTeleprompter(cleanLineMarkdown(p)))
      .filter(Boolean);
    const labels = ['HOOK', 'BEAT 1', 'BEAT 2', 'BEAT 3', 'CTA'];
    paragraphs.forEach((p, idx) => {
      sections.push({
        label: labels[idx] || `BEAT ${idx}`,
        spoken_line: format === 'cinematic_shot_list' ? '' : p,
        ...(format === 'cinematic_shot_list' ? { visual_cue: p } : {}),
      });
    });
  }

  const fullSpokenScript =
    format === 'cinematic_shot_list'
      ? ''
      : sections
          .map((s) => s.spoken_line)
          .filter(Boolean)
          .join('\n\n')
          .trim();

  if (!extractedTitle) {
    const firstLine = (sections[0]?.spoken_line || sections[0]?.visual_cue || rawText)
      .split(/[.!?\n]/)[0]
      .trim();
    extractedTitle = firstLine.slice(0, 72) || 'AI Agent Script';
  }

  return {
    title: extractedTitle,
    format,
    full_spoken_script: fullSpokenScript,
    sections,
  };
}

const CORRUPTED_SPOKEN_METADATA_RE =
  /(?:^|\s)(?:time\s+segment\s*:|pacing\s+tag\s*:|production\s+cue\s*:|production\s+delivery\s+check\b|\[visual\s*:|\[b-?roll\s*:|\[production\s+cue\s*:|\[camera\s*:|\[on-?screen\s*:)/i;

function extractInlineBracketCuesFromSpoken(raw: string): {
  cleanedSpoken: string;
  visualCues: string[];
  onScreenTexts: string[];
  deliveryCues: string[];
} {
  const visualCues: string[] = [];
  const onScreenTexts: string[] = [];
  const deliveryCues: string[] = [];
  let text = String(raw || '');

  text = text.replace(
    /\[\s*(?:visual|b-?roll|camera|shot|action|production\s+cue|sfx|audio)\s*:\s*([^\]]+)\]/giu,
    (_m, inner) => {
      const clean = String(inner || '').trim();
      if (clean) visualCues.push(clean);
      return ' ';
    }
  );
  text = text.replace(
    /\[\s*(?:on-?screen(?:\s+text)?|text(?:\s+overlay)?|ost)\s*:\s*([^\]]+)\]/giu,
    (_m, inner) => {
      const clean = String(inner || '').trim();
      if (clean) onScreenTexts.push(clean);
      return ' ';
    }
  );
  text = text.replace(
    /\[(pause|lean in|beat|slow down|whisper|smile|cut to b-?roll|emphatic|deadpan|look closer|punch in|пауза|ближе|шепот|улыбка)\]/giu,
    (_m, cue) => {
      deliveryCues.push(`[${String(cue).toLowerCase()}]`);
      return ' ';
    }
  );

  return {
    cleanedSpoken: sanitizeSpokenLineForTeleprompter(text),
    visualCues,
    onScreenTexts,
    deliveryCues,
  };
}

/**
 * Deterministically removes leaked production metadata, timecode labels, visual tags,
 * pacing tags, cover titles, and hashtag blocks from spoken dialogue so Teleprompter
 * and spoken word counts stay 100% pure speakable copy.
 */
export function sanitizeSpokenLineForTeleprompter(raw: string): string {
  return String(raw || '')
    .replace(/\bTime\s+Segment\s*:\s*\d{1,2}:\d{2}(?:\s*(?:[-–—]|to)\s*\d{1,2}:\d{2})?\s*/gi, '')
    .replace(/\b(?:Time\s+Segment|Pacing\s+Tag|Production\s+Cue|Visual\s+Cue|On-?Screen\s+Text)\s*:\s*[^\n|·[]*/gi, '')
    .replace(/\bProduction\s+Delivery\s+Check\b[^\n]*/gi, '')
    .replace(/\[\s*(?:VISUAL|B-?ROLL|PRODUCTION\s+CUE|CAMERA|SHOT|SFX|AUDIO|TEXT|ON-?SCREEN(?:\s+TEXT)?)\s*:[^\]]*\]/gi, '')
    .replace(/(?:^|\s)(?:#[\p{L}\p{N}_]{2,}\s*)+$/gu, '')
    .replace(/\s+/g, ' ')
    .trim();
}

export function validateStructuredScriptImport(
  payload: TypedAgentScriptPayload | null | undefined
): { valid: boolean; reason?: string } {
  if (!payload || !Array.isArray(payload.sections) || payload.sections.length === 0) {
    return { valid: false, reason: 'No structured script beats found to export.' };
  }
  const hasRealContent = payload.sections.some(
    (s) =>
      Boolean(s.spoken_line?.trim()) ||
      Boolean(s.visual_cue?.trim()) ||
      Boolean(s.on_screen_text?.trim())
  );
  if (!hasRealContent) {
    return { valid: false, reason: 'Structured script has no dialogue or visual cues.' };
  }
  const hasCorruptedSpoken = payload.sections.some(
    (s) => Boolean(s.spoken_line) && CORRUPTED_SPOKEN_METADATA_RE.test(s.spoken_line)
  );
  if (hasCorruptedSpoken) {
    return {
      valid: false,
      reason: 'Script dialogue contained unparsed production metadata markers.',
    };
  }
  return { valid: true };
}

/**
 * Surgical in-place beat patcher: updates ONLY the targeted beat index (e.g., Beat 01 Hook)
 * while leaving all other beats byte-identical, then recomputes full_spoken_script and
 * deterministic total runtime from the exact sum of beat durations.
 */
export function applySurgicalBeatPatchToScript(
  existingScript: ScriptBlueprint,
  patch: {
    beatIndex: number;
    spokenScript?: string;
    onScreenText?: string;
    visualCue?: string;
    timeSegment?: string;
    section?: string;
    deliveryNote?: string;
  },
  wordsPerMinute = 150
): ScriptBlueprint {
  const timeline = Array.isArray(existingScript.timeline) ? existingScript.timeline : [];
  if (patch.beatIndex < 0 || patch.beatIndex >= timeline.length) {
    return existingScript;
  }
  const safeWpm = Math.max(80, Math.min(240, wordsPerMinute || 150));
  const nextTimeline: TimelineBeat[] = timeline.map((beat, idx) => {
    if (idx !== patch.beatIndex) {
      // Strictly preserve every untouched beat byte-identically
      return beat;
    }
    const cleanSpoken =
      patch.spokenScript !== undefined
        ? sanitizeSpokenLineForTeleprompter(patch.spokenScript)
        : beat.spokenScript;
    return {
      ...beat,
      ...(patch.section !== undefined ? { section: patch.section } : {}),
      ...(patch.timeSegment !== undefined ? { timeSegment: patch.timeSegment } : {}),
      ...(patch.visualCue !== undefined ? { visualCue: patch.visualCue } : {}),
      ...(patch.onScreenText !== undefined ? { onScreenText: patch.onScreenText } : {}),
      ...(patch.deliveryNote !== undefined ? { deliveryNote: patch.deliveryNote } : {}),
      spokenScript: cleanSpoken,
      ...(existingScript.productionFormat === 'voiceover_broll' ||
      existingScript.productionFormat === 'hybrid'
        ? { voiceover: cleanSpoken }
        : {}),
    };
  });

  const fullSpoken = nextTimeline
    .map((b) => (b.spokenScript || '').trim())
    .filter(Boolean)
    .join('\n\n');
  const beatDurationSum = nextTimeline.reduce((sum, b) => {
    if (typeof b.targetDurationSeconds === 'number' && b.targetDurationSeconds >= 1) {
      return sum + Math.round(b.targetDurationSeconds);
    }
    const words = computeSpokenScriptMetrics(b.spokenScript || '', safeWpm).wordCount;
    return sum + (words > 0 ? Math.max(1, Math.round((words / safeWpm) * 60)) : 0);
  }, 0);
  const totalSec = Math.max(1, beatDurationSum);

  return {
    ...existingScript,
    timeline: nextTimeline,
    full_spoken_script: fullSpoken,
    targetDurationSeconds: totalSec,
    targetLength: `~${totalSec} seconds`,
    updatedAt: new Date().toISOString(),
  };
}

/**
 * Computes live word count and estimated speaking duration (at ~145 WPM default) for Script Studio.
 */
export function computeSpokenScriptMetrics(
  fullSpokenScript: string,
  wordsPerMinute = 145
): { wordCount: number; estimatedSeconds: number; formattedDuration: string } {
  const clean = sanitizeSpokenLineForTeleprompter(fullSpokenScript)
    .replace(/\[[^\]]{1,32}\]/g, ' ') // ignore stage/delivery cues in speaking duration
    .trim();
  const words = clean ? clean.split(/\s+/).filter(Boolean) : [];
  const wordCount = words.length;
  const safeWpm = Math.max(80, Math.min(240, wordsPerMinute || 145));
  const estimatedSeconds = wordCount === 0 ? 0 : Math.max(1, Math.round((wordCount / safeWpm) * 60));
  const mins = Math.floor(estimatedSeconds / 60);
  const secs = estimatedSeconds % 60;
  return {
    wordCount,
    estimatedSeconds,
    formattedDuration: `${mins}:${String(secs).padStart(2, '0')}`,
  };
}

/**
 * Lossless conversion from TypedAgentScriptPayload to ScriptBlueprint.
 * Preserves 100% of clean spoken words, visual cues, and on-screen text across
 * `full_spoken_script`, `sections`, and `timeline`, and computes total runtime
 * strictly from the exact sum of beat durations.
 */
export function convertTypedAgentScriptToBlueprint(params: {
  payload: TypedAgentScriptPayload;
  brandName?: string;
  dayNumber?: number;
  seriesTotal?: number;
  sourceChatNodeId?: string;
  wordsPerMinute?: number;
}): ScriptBlueprint {
  const {
    payload,
    brandName = 'YouTuMax',
    dayNumber = 1,
    seriesTotal = 30,
    sourceChatNodeId,
    wordsPerMinute = 150,
  } = params;
  const stamp = Date.now();
  const nowIso = new Date().toISOString();
  const productionFormat = mapAgentFormatToProductionFormat(payload.format);
  const safeWpm = Math.max(80, Math.min(240, wordsPerMinute || 150));

  let cumulativeSec = 0;
  const cleanedSections: ScriptSectionItem[] = payload.sections.map((sec) => ({
    ...sec,
    spoken_line: sanitizeSpokenLineForTeleprompter(sec.spoken_line || ''),
  }));

  const timeline: TimelineBeat[] = cleanedSections.map((sec, idx) => {
    const words = computeSpokenScriptMetrics(sec.spoken_line, safeWpm).wordCount;
    const estBeatSec =
      payload.format === 'cinematic_shot_list'
        ? 4
        : words > 0
          ? Math.max(1, Math.round((words / safeWpm) * 60))
          : 3;
    const startSec = cumulativeSec;
    const endSec = cumulativeSec + estBeatSec;
    cumulativeSec = endSec;
    const fallbackTc = `${Math.floor(startSec / 60)}:${String(startSec % 60).padStart(2, '0')}–${Math.floor(endSec / 60)}:${String(endSec % 60).padStart(2, '0')}`;

    const spokenVerbatim = sec.spoken_line || '';
    const visualCue = sec.visual_cue || '';
    const onScreenText = sec.on_screen_text || '';
    return {
      id: `beat-agent-${stamp}-${idx + 1}`,
      timeSegment: sec.timecode || fallbackTc,
      section: sec.label || (idx === 0 ? 'HOOK' : `BEAT ${idx}`),
      visualCue,
      onScreenText,
      spokenScript: spokenVerbatim,
      ...(payload.format === 'voiceover_broll' || payload.format === 'hybrid'
        ? { voiceover: spokenVerbatim }
        : {}),
      ...(payload.format === 'cinematic_shot_list'
        ? {
            cameraAndFraming: visualCue || 'Medium close-up · clean natural movement',
            actionAndLighting: sec.delivery_note || '',
          }
        : {}),
      ...(sec.delivery_note ? { deliveryNote: sec.delivery_note } : {}),
    };
  });

  const fullSpoken =
    timeline
      .map((b) => b.spokenScript)
      .filter(Boolean)
      .join('\n\n')
      .trim() || sanitizeSpokenLineForTeleprompter(payload.full_spoken_script || '');
  // Deterministic total runtime = exact sum of beat durations
  const totalSec = Math.max(1, cumulativeSec);

  return {
    id: `script-agent-${stamp}`,
    dayNumber,
    seriesTotal,
    title: payload.title || 'AI Agent Script',
    subtitle: `${AGENT_SCRIPT_FORMAT_LABELS[payload.format].label} · Exported from AI Agent`,
    category: brandName,
    targetLength: `~${totalSec} seconds`,
    targetDurationSeconds: totalSec,
    goal: payload.title || 'Creator script',
    format: payload.format,
    productionFormat,
    full_spoken_script: fullSpoken,
    sections: cleanedSections,
    ...(sourceChatNodeId ? { sourceChatNodeId } : {}),
    studioSetup: {
      framingAndLighting:
        payload.format === 'cinematic_shot_list'
          ? 'Intentional directional lighting & lens movement per shot list.'
          : 'Clean eye-level 9:16 framing with crisp key light and room-tone audio.',
      bRollNeeded:
        payload.format === 'talking_head'
          ? 'Optional subtle cutaways or on-camera delivery.'
          : cleanedSections
              .map((s) => s.visual_cue)
              .filter(Boolean)
              .slice(0, 3)
              .join(' · ') || 'Visual proof cutaways matched to each spoken section.',
    },
    timeline,
    caption: '',
    source: 'generated',
    productionStage: 'scripted',
    createdAt: nowIso,
    updatedAt: nowIso,
  };
}

/**
 * Determines the default Script Studio view mode for a script, gracefully handling legacy scripts
 * without a `format` field by defaulting to `'spoken'` whenever spoken text exists.
 */
export function resolveDefaultScriptStudioViewMode(
  script: Pick<ScriptBlueprint, 'format' | 'productionFormat' | 'full_spoken_script' | 'timeline'>
): ScriptStudioViewMode {
  const hasSpoken =
    Boolean((script.full_spoken_script || '').trim()) ||
    (script.timeline || []).some((b) => Boolean((b.spokenScript || b.voiceover || '').trim()));

  if (script.format === 'talking_head') return 'spoken';
  if (script.format === 'voiceover_broll' || script.format === 'hybrid') return 'two_column';
  if (script.format === 'cinematic_shot_list') return 'shot_list';

  if (script.productionFormat === 'cinematic_visual' && !hasSpoken) return 'shot_list';
  if (script.productionFormat === 'voiceover_broll' || script.productionFormat === 'hybrid') {
    return 'two_column';
  }
  return hasSpoken ? 'spoken' : 'shot_list';
}

/**
 * Rebuilds `full_spoken_script` and `sections` cleanly from `timeline` edits so toggling views
 * or editing any field is 100% non-destructive.
 */
export function syncScriptSpokenFieldsFromTimeline(
  timeline: TimelineBeat[],
  existingFullSpoken?: string
): { full_spoken_script: string; sections: ScriptSectionItem[] } {
  const sections: ScriptSectionItem[] = timeline.map((b, idx) => ({
    label: b.section || (idx === 0 ? 'HOOK' : `BEAT ${idx}`),
    ...(b.timeSegment ? { timecode: b.timeSegment } : {}),
    spoken_line: b.spokenScript || b.voiceover || '',
    ...(b.visualCue || b.cameraAndFraming
      ? { visual_cue: b.visualCue || b.cameraAndFraming }
      : {}),
    ...(b.deliveryNote ? { delivery_note: b.deliveryNote } : {}),
  }));

  const joined = sections
    .map((s) => s.spoken_line.trim())
    .filter(Boolean)
    .join('\n\n');

  return {
    full_spoken_script: joined || existingFullSpoken || '',
    sections,
  };
}

/**
 * Detects whether an assistant message is likely a script deliverable that should display
 * the pre-export Format badge + Export to Script Studio card header.
 */
export function isLikelyScriptDraftReply(text: string): boolean {
  const raw = String(text || '').trim();
  if (raw.length < 90) return false;
  const hasBeatStructure =
    /(?:^|\n)(?:#{1,4}\s*|\*\*)?(?:hook|beat\s*1|opening|cta|outro|shot\s*1|scene\s*1|einstieg|szene\s*1|gancho|escena\s*1|accroche|scène\s*1|scena\s*1|cena\s*1|хук|бит\s*1|кадр\s*1|сцена\s*1)(?![\p{L}\p{N}])/iu.test(
      raw
    );
  const hasSpokenBlock =
    />\s*["“«][^"”»]{12,}/.test(raw) ||
    /(?<![\p{L}\p{N}])(?:spoken|voiceover|talking\s+head|monologue|script|skript|guion|roteiro|сценарий|озвучка|монолог)(?![\p{L}\p{N}])/iu.test(
      raw
    );
  const hasTimecodes = /\b0:\d{2}\b/.test(raw);
  return hasBeatStructure || (hasSpokenBlock && (hasTimecodes || raw.length >= 180));
}
