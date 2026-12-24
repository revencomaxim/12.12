import type {
  AgentScriptFormat,
  ProductionFormat,
  ScriptBlueprint,
  ScriptSectionItem,
  TimelineBeat,
} from '../types/script.ts';
import type { BrandIdentityProfile } from './brandDnaUtils.ts';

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

export function buildBrandAwareBrainstormBrief(params: {
  ideaText: string;
  brandIdentity?: Partial<BrandIdentityProfile> | null;
  selectedCards?: SelectedBoardCardSummary[];
}): BrainstormBriefCardData {
  const cleanIdea = String(params.ideaText || '').trim().slice(0, 220) || 'Your next short-form video';
  const audience = params.brandIdentity?.targetAudience?.trim() || 'your core audience';
  const tone = params.brandIdentity?.toneOfVoice?.trim() || 'sharp, direct, zero-fluff';
  const brandName = params.brandIdentity?.brandName?.trim() || 'your brand';
  const refNote =
    params.selectedCards && params.selectedCards.length > 0
      ? ` (inspired by "${params.selectedCards[0].title}")`
      : '';

  const recommendedFormat = detectStrictAgentScriptFormat({ userPrompt: cleanIdea });

  return {
    id: `brief-${Date.now()}`,
    ideaSummary: cleanIdea,
    q1AngleQuestion: `What's the contrarian truth about "${cleanIdea}" that most creators in ${brandName}'s space get backwards?`,
    q1SuggestedAngles: [
      `Call out the common myth around "${cleanIdea.slice(0, 48)}" and show what actually works`,
      `Break down the 1 overlooked variable that changes the result immediately`,
      `Share the unfiltered lesson you learned the hard way`,
    ],
    q2HookQuestion: `Who among ${audience} stops scrolling in the first 2 seconds—and what visual or verbal tension hooks them${refNote}?`,
    q2SuggestedHook: `Open mid-action with a bold, ${tone.split(',')[0].toLowerCase()} claim showing the payoff first.`,
    q3FormatQuestion: 'Which delivery format fits this story best?',
    q3RecommendedFormat: recommendedFormat,
    q3FormatReason:
      recommendedFormat === 'talking_head'
        ? 'Direct-to-camera builds immediate trust and keeps your voice front and center.'
        : recommendedFormat === 'voiceover_broll'
          ? 'Narration over B-roll lets viewers see the visual proof while you explain.'
          : recommendedFormat === 'hybrid'
            ? 'Anchoring on camera with proof cutaways gives both personal authority and visual pace.'
            : 'Visual-first shot sequencing lets lighting, movement, and sound carry the emotion.',
    q4ProofEndingQuestion:
      'What real personal story, concrete example, or clip backs this up—and what feeling or CTA should viewers leave with?',
    q4SuggestedProofEnding:
      'Include 1 specific real-world proof moment and close with a save-worthy takeaway or natural comment prompt.',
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
    if (spoken_line || visual_cue) {
      sections.push({
        label: currentLabel,
        ...(currentTimecode ? { timecode: currentTimecode } : {}),
        spoken_line,
        ...(visual_cue ? { visual_cue } : {}),
        ...(delivery_note ? { delivery_note } : {}),
      });
    }
    currentSpoken = [];
    currentVisual = [];
    currentDelivery = [];
    currentTimecode = '';
  };

  const sectionLabelRe =
    /^(?:0?\d+[.)]?\s+)?(hook|opening|intro|beat\s*\d+|body|value|proof|shift|twist|story|payoff|cta|outro|ending|shot\s*\d+|scene\s*\d+|section\s*\d+)(?:\s*[-–—:(]\s*([^)\]]+)\)?)?/i;
  const timecodeRe = /(\d+:\d{2}(?:\s*[-–—]\s*\d+:\d{2})?|\d+\s*[-–—]\s*\d+s)/i;

  for (const rawLine of lines) {
    const line = rawLine.trim();
    if (!line || /^---+$/.test(line)) continue;

    // Skip meta preamble lines like "Here is your Talking Head script:"
    if (
      sections.length === 0 &&
      currentSpoken.length === 0 &&
      /^(here(?:'s| is)|locked|sure|great|absolutely|below is)/i.test(line) &&
      line.length < 130 &&
      /:$/.test(line)
    ) {
      continue;
    }

    // Check title line (`# Title` or `**Title:** ...`)
    if (!extractedTitle) {
      const titleMatch = line.match(/^(?:#\s+|\*\*title:?\*\*\s*|title:\s*)(.+)$/i);
      if (titleMatch?.[1]) {
        extractedTitle = cleanLineMarkdown(titleMatch[1]).slice(0, 110);
        continue;
      }
    }

    // Detect labeled field lines (`* **Visual / Action:** ...`, `**Spoken:** ...`, `On-Screen Text: ...`, `Delivery: ...`)
    const fieldMatch = line.match(
      /^(?:[-*•]\s*)?(?:\*\*)?(spoken(?:\s+line|\s+script)?|dialogue|voiceover|vo|script|line|visual(?:\s*\/\s*action|\s+cue|\s+shot|\s+note)?|b-?roll|shot(?:\s*\/\s*framing)?|camera(?:\s*&\s*framing)?|framing|lighting|action|delivery(?:\s+note)?|tone|pacing|audio|sfx|on-?screen\s+text|text\s+overlay)(?:\*\*)?\s*:\s*(.+)$/i
    );
    if (fieldMatch) {
      const key = fieldMatch[1].toLowerCase();
      const val = cleanLineMarkdown(fieldMatch[2]);
      if (!val) continue;
      if (/spoken|dialogue|voiceover|^vo$|script|^line$/.test(key)) {
        currentSpoken.push(val);
      } else if (/delivery|tone|pacing/.test(key)) {
        currentDelivery.push(val);
      } else {
        currentVisual.push(val);
      }
      continue;
    }

    // Detect section heading (`### HOOK (0:00–0:03)`, `### 01 HOOK (0-3s)`, `**BEAT 1 — The Mistake:** ...`)
    const cleanedHeading = line.replace(/^#{1,4}\s+/, '').replace(/^\*\*|\*\*$/g, '').trim();
    const isHeadingCandidate =
      /^#{1,4}\s+/.test(line) ||
      (/^\*\*[^*]+\*\*/.test(line) && sectionLabelRe.test(cleanedHeading)) ||
      /^\[\d+:\d{2}/.test(line) ||
      (/^[A-Z0-9\s]{3,24}(?:\s*\([^)]+\))?\s*:$/.test(cleanedHeading) &&
        sectionLabelRe.test(cleanedHeading));

    if (isHeadingCandidate) {
      const secMatch = cleanedHeading.match(sectionLabelRe);
      if (secMatch || /^#{2,4}\s+/.test(line) || /^\[\d+:\d{2}/.test(line)) {
        // If we haven't seen an explicit section heading yet, any preceding paragraph was an AI intro overview — discard it so HOOK starts cleanly!
        if (!seenExplicitHeading && sections.length === 0) {
          currentSpoken = [];
          currentVisual = [];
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
          const inlineBody = cleanLineMarkdown(cleanedHeading.slice(colonIdx + 1));
          if (inlineBody) {
            if (format === 'cinematic_shot_list') {
              currentVisual.push(inlineBody);
            } else {
              currentSpoken.push(inlineBody);
            }
          }
        } else {
          const cleanLabel = cleanedHeading
            .replace(/\[?\d+:\d{2}(?:\s*[-–—]\s*\d+:\d{2})?\]?/g, '')
            .replace(/\(?\d+\s*[-–—]\s*\d+s\)?/gi, '')
            .replace(/^\d{1,2}\s+/, '')
            .replace(/[()[\]]/g, '')
            .replace(/[:–—-]+$/, '')
            .trim();
          currentLabel = (cleanLabel || `BEAT ${sections.length + 1}`).toUpperCase().slice(0, 48);
        }
        continue;
      }
    }

    // Extract inline bracketed delivery notes like `[pause]` or `[lean in]` without stripping spoken text
    const deliveryBracketMatches = Array.from(
      line.matchAll(/\[(pause|lean in|beat|slow down|whisper|smile|cut to b-?roll|emphatic|deadpan|look closer|punch in)\]/gi)
    ).map((m) => `[${m[1].toLowerCase()}]`);
    if (deliveryBracketMatches.length > 0) {
      currentDelivery.push(...deliveryBracketMatches);
    }

    const cleanedContent = cleanLineMarkdown(line.replace(/^[-*•]\s+/, ''));
    if (!cleanedContent) continue;

    if (format === 'cinematic_shot_list' && !/^>/.test(line)) {
      currentVisual.push(cleanedContent);
    } else {
      currentSpoken.push(cleanedContent);
    }
  }

  flushSection();

  // Safety guarantee: if parser produced 0 sections from a plain paragraph script, keep 100% verbatim!
  if (sections.length === 0 && rawText) {
    const paragraphs = rawText
      .split(/\n{2,}/)
      .map((p) => cleanLineMarkdown(p))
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

/**
 * Computes live word count and estimated speaking duration (at ~145 WPM default) for Script Studio.
 */
export function computeSpokenScriptMetrics(
  fullSpokenScript: string,
  wordsPerMinute = 145
): { wordCount: number; estimatedSeconds: number; formattedDuration: string } {
  const clean = String(fullSpokenScript || '')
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
 * Preserves 100% of verbatim spoken words in BOTH `full_spoken_script`, `sections`, and `timeline`.
 */
export function convertTypedAgentScriptToBlueprint(params: {
  payload: TypedAgentScriptPayload;
  brandName?: string;
  dayNumber?: number;
  seriesTotal?: number;
  sourceChatNodeId?: string;
}): ScriptBlueprint {
  const {
    payload,
    brandName = 'YouTuMax',
    dayNumber = 1,
    seriesTotal = 30,
    sourceChatNodeId,
  } = params;
  const stamp = Date.now();
  const nowIso = new Date().toISOString();
  const productionFormat = mapAgentFormatToProductionFormat(payload.format);

  let cumulativeSec = 0;
  const timeline: TimelineBeat[] = payload.sections.map((sec, idx) => {
    const words = sec.spoken_line ? sec.spoken_line.split(/\s+/).filter(Boolean).length : 0;
    const estBeatSec = Math.max(3, Math.round((words / 145) * 60) || 4);
    const startSec = cumulativeSec;
    const endSec = cumulativeSec + estBeatSec;
    cumulativeSec = endSec;
    const fallbackTc = `${Math.floor(startSec / 60)}:${String(startSec % 60).padStart(2, '0')}–${Math.floor(endSec / 60)}:${String(endSec % 60).padStart(2, '0')}`;

    const spokenVerbatim = sec.spoken_line || '';
    const visualCue = sec.visual_cue || '';
    return {
      id: `beat-agent-${stamp}-${idx + 1}`,
      timeSegment: sec.timecode || fallbackTc,
      section: sec.label || (idx === 0 ? 'HOOK' : `BEAT ${idx}`),
      visualCue,
      onScreenText: '',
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
    payload.full_spoken_script ||
    timeline
      .map((b) => b.spokenScript)
      .filter(Boolean)
      .join('\n\n');
  const metrics = computeSpokenScriptMetrics(fullSpoken);
  const totalSec = metrics.estimatedSeconds > 0 ? metrics.estimatedSeconds : Math.max(12, cumulativeSec);

  return {
    id: `script-agent-${stamp}`,
    dayNumber,
    seriesTotal,
    title: payload.title || 'AI Agent Script',
    subtitle: `${AGENT_SCRIPT_FORMAT_LABELS[payload.format].label} · Exported verbatim from AI Agent`,
    category: brandName,
    targetLength: `~${totalSec} seconds`,
    targetDurationSeconds: totalSec,
    goal: payload.title || 'Creator script',
    format: payload.format,
    productionFormat,
    full_spoken_script: fullSpoken,
    sections: payload.sections,
    ...(sourceChatNodeId ? { sourceChatNodeId } : {}),
    studioSetup: {
      framingAndLighting:
        payload.format === 'cinematic_shot_list'
          ? 'Intentional directional lighting & lens movement per shot list.'
          : 'Clean eye-level 9:16 framing with crisp key light and room-tone audio.',
      bRollNeeded:
        payload.format === 'talking_head'
          ? 'Optional subtle cutaways or on-camera delivery.'
          : payload.sections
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
