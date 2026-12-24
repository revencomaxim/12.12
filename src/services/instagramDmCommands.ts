import crypto from 'node:crypto';
import type { AiBoard, AiBoardEdge, AiBoardGroup, AiBoardNode } from '../types/aiBoard.ts';
import type { ProductionFormat } from '../types/script.ts';
import type { VaultHookCategory } from '../data/vaultHookBank.ts';

export type InstagramDmCommandMode = 'default' | 'hook' | 'lighting' | 'board';

export interface ParsedInstagramDmCommand {
  mode: InstagramDmCommandMode;
  badgeLabel: 'Mode: Standard' | 'Mode: Hook' | 'Mode: Lighting' | 'Mode: Auto-Board';
  matchedKeyword: string | null;
  cleanedNote: string;
}

export interface InstagramDmExtractedHookTemplate {
  template: string;
  category: VaultHookCategory;
  formats: ProductionFormat[];
  psychologyTag: string;
}

export interface InstagramDmLightingBreakdown {
  lightDirectionAndPracticals: string;
  contrastRatio: string;
  focalLengthAndDepth: string;
  colorPalette: string;
  soloReplicationGearCues: string;
}

const HOOK_PREFIX_REGEX =
  /^\s*(?:\/?(?:hooks?|extract\s+hooks?|einstieg|cârlig\p{L}*|carlig\p{L}*|ganchos?|accroches?|хук\p{L}*|зацепк\p{L}*)(?![\p{L}\p{N}])\s*[:\-–—|·]?\s*)/iu;
const HOOK_INTENT_REGEX =
  /^\s*(?:give\s+me\s+(?:\d+\s+)?hooks?|only\s+(?:the\s+)?hooks?|hook\s+breakdown|dissect\s+(?:the\s+)?hook|gib\s+mir\s+(?:\d+\s+)?hooks?|nur\s+(?:die\s+)?hooks?|dă-mi\s+(?:\d+\s+)?(?:hooks?|cârlige)|doar\s+(?:hooks?|cârlige\p{L}*)|dame\s+(?:\d+\s+)?(?:hooks?|ganchos?)|solo\s+(?:los\s+)?(?:hooks?|ganchos?)|donne-moi\s+(?:\d+\s+)?(?:hooks?|accroches?)|seulement\s+(?:les\s+)?(?:hooks?|accroches?)|dammi\s+(?:\d+\s+)?hooks?|solo\s+(?:gli\s+)?hooks?|me\s+dê\s+(?:\d+\s+)?(?:hooks?|ganchos?)|só\s+(?:os\s+)?(?:hooks?|ganchos?)|дай\s+(?:\d+\s+)?хук\p{L}*|только\s+хук\p{L}*|разбор\s+хук\p{L}*)(?![\p{L}\p{N}])\s*[:\-–—|·]?\s*/iu;

const LIGHTING_PREFIX_REGEX =
  /^\s*(?:\/?(?:lighting|look|grade|color\s*grade|licht|beleuchtung|lumin[ăa]|iluminare|iluminaci[óo]n|luz|lumi[èe]re|[ée]clairage|luce|illuminazione|ilumina[çc][ãa]o|свет|освещени\p{L}*|цветокор\p{L}*)(?![\p{L}\p{N}])\s*[:\-–—|·]?\s*)/iu;
const LIGHTING_INTENT_REGEX =
  /^\s*(?:break\s*down\s+(?:the\s+)?(?:lighting|look|grade)|only\s+(?:the\s+)?(?:lighting|look|grade)|analysiere\s+(?:das\s+)?(?:licht|lighting)|analizează\s+lumina|analiza\s+la\s+(?:luz|iluminación)|analyse\s+la\s+lumière|analizza\s+la\s+luce|analise\s+a\s+(?:luz|iluminação)|разбери\s+(?:свет|освещение)|только\s+свет)(?![\p{L}\p{N}])\s*[:\-–—|·]?\s*/iu;

const BOARD_PREFIX_REGEX =
  /^\s*(?:\/?(?:board|auto[\s-]*board|strategy\s+board|strategie-?board|tablou|tablă|tablero|tableau|lavagna|quadro|доск\p{L}*|борд)(?![\p{L}\p{N}])\s*[:\-–—|·]?\s*)/iu;
const BOARD_INTENT_REGEX =
  /^\s*(?:create\s+(?:a\s+)?(?:strategy\s+)?board|send\s+to\s+board|build\s+(?:a\s+)?board|erstelle\s+(?:ein\s+)?board|auf\s+das\s+board|creează\s+(?:un\s+)?board|trimite\s+pe\s+board|crea\s+(?:un\s+)?(?:board|tablero)|envía\s+al\s+(?:board|tablero)|crée\s+(?:un\s+)?(?:board|tableau)|envoie\s+au\s+board|crea\s+(?:una\s+)?(?:board|lavagna)|crie\s+(?:um\s+)?(?:board|quadro)|создай\s+доску|на\s+доску|отправь\s+на\s+доску)(?![\p{L}\p{N}])\s*[:\-–—|·]?\s*/iu;

export function getInstagramDmCommandBadgeLabel(
  mode: InstagramDmCommandMode
): ParsedInstagramDmCommand['badgeLabel'] {
  switch (mode) {
    case 'hook':
      return 'Mode: Hook';
    case 'lighting':
      return 'Mode: Lighting';
    case 'board':
      return 'Mode: Auto-Board';
    default:
      return 'Mode: Standard';
  }
}

/**
 * Parses a creator's optional `senderNote` sent alongside any shared Reel/Post
 * into one of the 4 DM micro-command modes (`default`, `hook`, `lighting`, `board`).
 */
export function parseInstagramDmCommand(
  senderNote: string | null | undefined
): ParsedInstagramDmCommand {
  const raw = typeof senderNote === 'string' ? senderNote.trim() : '';
  if (!raw) {
    return {
      mode: 'default',
      badgeLabel: 'Mode: Standard',
      matchedKeyword: null,
      cleanedNote: '',
    };
  }

  // 1. Check `board` command
  const boardMatch = raw.match(BOARD_PREFIX_REGEX) || raw.match(BOARD_INTENT_REGEX);
  if (boardMatch) {
    const keyword = boardMatch[0].trim().replace(/[:\-–—|·]+$/, '').trim().toLowerCase();
    const cleaned = raw.slice(boardMatch[0].length).trim();
    return {
      mode: 'board',
      badgeLabel: 'Mode: Auto-Board',
      matchedKeyword: keyword || 'board',
      cleanedNote: cleaned,
    };
  }

  // 2. Check `hook` / `hooks` command
  const hookMatch = raw.match(HOOK_PREFIX_REGEX) || raw.match(HOOK_INTENT_REGEX);
  if (hookMatch) {
    const keyword = hookMatch[0].trim().replace(/[:\-–—|·]+$/, '').trim().toLowerCase();
    const cleaned = raw.slice(hookMatch[0].length).trim();
    return {
      mode: 'hook',
      badgeLabel: 'Mode: Hook',
      matchedKeyword: keyword || 'hook',
      cleanedNote: cleaned,
    };
  }

  // 3. Check `lighting` / `look` / `grade` command
  const lightingMatch = raw.match(LIGHTING_PREFIX_REGEX) || raw.match(LIGHTING_INTENT_REGEX);
  if (lightingMatch) {
    const keyword = lightingMatch[0].trim().replace(/[:\-–—|·]+$/, '').trim().toLowerCase();
    const cleaned = raw.slice(lightingMatch[0].length).trim();
    return {
      mode: 'lighting',
      badgeLabel: 'Mode: Lighting',
      matchedKeyword: keyword || 'lighting',
      cleanedNote: cleaned,
    };
  }

  return {
    mode: 'default',
    badgeLabel: 'Mode: Standard',
    matchedKeyword: null,
    cleanedNote: raw,
  };
}

/**
 * Builds a brand-new, collision-free, pre-wired 3-Zone Strategy Board from an analyzed DM Reel
 * when the user triggers the `board` micro-command.
 * Never mutates or overlaps any existing board.
 */
export function createAuto3ZoneStrategyBoardFromDm(params: {
  boardId?: string;
  brandId?: string;
  sourceUrl?: string | null;
  senderNote?: string | null;
  visualBreakdown: {
    formatDetected: ProductionFormat;
    hookMechanic: string;
    pacingNotes: string;
    lightingAndFraming: string;
    whyItWorked: string;
  };
  topConcept: {
    title: string;
    productionFormat: ProductionFormat;
    hook: string;
    angleSummary: string;
    beats: Array<{
      label: string;
      timing: string;
      visualDirection: string;
      audioOrDialogue: string;
      onScreenText?: string;
    }>;
  };
  extractedHookTemplate?: InstagramDmExtractedHookTemplate | null;
  nowIso?: string;
}): AiBoard {
  const nowIso = params.nowIso || new Date().toISOString();
  const boardId = params.boardId || `board_igdm_${crypto.randomUUID().slice(0, 8)}`;
  const brandId = params.brandId || 'default-brand';

  // Zone 1 (Left): Step 1 · Reference Reel Breakdown (x: 80, y: 100, width: 360, height: 520)
  const group1Id = `group_step1_${crypto.randomUUID().slice(0, 6)}`;
  const breakdownNodeId = `node_breakdown_${crypto.randomUUID().slice(0, 6)}`;
  const hookNodeId = `node_hook_${crypto.randomUUID().slice(0, 6)}`;

  // Zone 2 (Center): Step 2 · Tailored Shot Plan (x: 520, y: 100, width: 360, height: 520)
  const group2Id = `group_step2_${crypto.randomUUID().slice(0, 6)}`;
  const shotPlanNodeId = `node_shotplan_${crypto.randomUUID().slice(0, 6)}`;

  // Zone 3 (Right): YouTuMax AI Agent Hub (x: 960, y: 100, width: 480, height: 560)
  const chatNodeId = `node_chat_${crypto.randomUUID().slice(0, 6)}`;

  const groups: AiBoardGroup[] = [
    {
      id: group1Id,
      title: 'Step 1 · Reference Reel Breakdown',
      subtitle: 'Visual mechanics & extracted hook template',
      x: 80,
      y: 100,
      width: 360,
      height: 520,
      accentColor: '#38bdf8',
      createdAt: nowIso,
    },
    {
      id: group2Id,
      title: 'Step 2 · Tailored Shot Plan',
      subtitle: 'Brand-adapted concept & shoot beats',
      x: 520,
      y: 100,
      width: 360,
      height: 520,
      accentColor: '#38bdf8',
      createdAt: nowIso,
    },
  ];

  const breakdownLines = [
    `Detected Format: ${params.visualBreakdown.formatDetected}`,
    params.sourceUrl ? `Reference Reel: ${params.sourceUrl}` : '',
    params.senderNote ? `DM Note: ${params.senderNote}` : '',
    '',
    `WHY IT WORKED: ${params.visualBreakdown.whyItWorked}`,
    `HOOK MECHANIC: ${params.visualBreakdown.hookMechanic}`,
    `PACING & CUTS: ${params.visualBreakdown.pacingNotes}`,
    `LOOK & FRAMING: ${params.visualBreakdown.lightingAndFraming}`,
  ]
    .filter(Boolean)
    .join('\n');

  const hookPatternLines = params.extractedHookTemplate
    ? [
        `STRUCTURAL TEMPLATE: ${params.extractedHookTemplate.template}`,
        `CATEGORY: ${params.extractedHookTemplate.category}`,
        `TRIGGER: ${params.extractedHookTemplate.psychologyTag}`,
        `COMPATIBLE FORMATS: ${params.extractedHookTemplate.formats.join(', ')}`,
      ].join('\n')
    : `OPENING HOOK: ${params.topConcept.hook}`;

  const beatsText = params.topConcept.beats
    .map(
      (b, idx) =>
        `${idx + 1}. [${b.timing}] ${b.label}\n   Visual: ${b.visualDirection}\n   Audio/VO: ${b.audioOrDialogue}${
          b.onScreenText ? `\n   On-Screen Text: ${b.onScreenText}` : ''
        }`
    )
    .join('\n\n');

  const shotPlanContent = [
    `CONCEPT: ${params.topConcept.title}`,
    `FORMAT: ${params.topConcept.productionFormat}`,
    `HOOK: ${params.topConcept.hook}`,
    `ANGLE: ${params.topConcept.angleSummary}`,
    '',
    'SHOOT-READY BEATS:',
    beatsText,
  ].join('\n');

  const initialThreadId = `thread_${crypto.randomUUID().slice(0, 6)}`;
  const initialMessages = [
    {
      id: `msg_${crypto.randomUUID().slice(0, 6)}`,
      role: 'assistant' as const,
      text: `3-Zone Strategy Board initialized from your Instagram DM Reel.\n\n**#1 Tailored Concept:** ${params.topConcept.title} (\`${params.topConcept.productionFormat}\`)\n**Hook:** ${params.topConcept.hook}\n\nStep 1 (Reference Breakdown) and Step 2 (Tailored Shot Plan) are pre-wired into this chat. Type **/done** anytime to generate a Ready Post card or ask me to refine any beat.`,
      createdAt: nowIso,
    },
  ];

  // Child nodes positioned strictly inside their parent groups with 20px padding and 16px vertical gap
  const nodes: AiBoardNode[] = [
    {
      id: breakdownNodeId,
      kind: 'note',
      title: 'Reference Reel Visual Breakdown',
      x: 100,
      y: 160,
      width: 320,
      height: 220,
      zIndex: 2,
      accentColor: '#38bdf8',
      content: breakdownLines,
      ...(params.sourceUrl ? { sourceUrl: params.sourceUrl, platform: 'instagram' } : {}),
      highlights: [
        params.visualBreakdown.hookMechanic,
        params.visualBreakdown.pacingNotes,
      ],
      createdAt: nowIso,
      updatedAt: nowIso,
    },
    {
      id: hookNodeId,
      kind: 'note',
      title: 'Extracted Hook Pattern ([BRACKETED])',
      x: 100,
      y: 396,
      width: 320,
      height: 184,
      zIndex: 2,
      accentColor: '#38bdf8',
      content: hookPatternLines,
      highlights: params.extractedHookTemplate
        ? [params.extractedHookTemplate.template]
        : [params.topConcept.hook],
      createdAt: nowIso,
      updatedAt: nowIso,
    },
    {
      id: shotPlanNodeId,
      kind: 'note',
      title: `Shot Plan · ${params.topConcept.title}`,
      x: 540,
      y: 160,
      width: 320,
      height: 360,
      zIndex: 2,
      accentColor: '#38bdf8',
      content: shotPlanContent,
      highlights: [params.topConcept.hook, params.topConcept.angleSummary],
      createdAt: nowIso,
      updatedAt: nowIso,
    },
    {
      id: chatNodeId,
      kind: 'chat',
      title: 'YouTuMax AI Agent',
      x: 960,
      y: 100,
      width: 480,
      height: 560,
      zIndex: 3,
      accentColor: '#38bdf8',
      content: '',
      chatProductionFormat: params.topConcept.productionFormat,
      chatMessages: initialMessages,
      chatThreads: [
        {
          id: initialThreadId,
          title: params.topConcept.title,
          messages: initialMessages,
          updatedAt: nowIso,
        },
      ],
      activeChatThreadId: initialThreadId,
      createdAt: nowIso,
      updatedAt: nowIso,
    },
  ];

  const edges: AiBoardEdge[] = [
    {
      id: `edge_${group1Id}_${chatNodeId}`,
      sourceId: group1Id,
      sourceType: 'group',
      targetId: chatNodeId,
    },
    {
      id: `edge_${group2Id}_${chatNodeId}`,
      sourceId: group2Id,
      sourceType: 'group',
      targetId: chatNodeId,
    },
    {
      id: `edge_${breakdownNodeId}_${chatNodeId}`,
      sourceId: breakdownNodeId,
      sourceType: 'node',
      targetId: chatNodeId,
    },
    {
      id: `edge_${hookNodeId}_${chatNodeId}`,
      sourceId: hookNodeId,
      sourceType: 'node',
      targetId: chatNodeId,
    },
    {
      id: `edge_${shotPlanNodeId}_${chatNodeId}`,
      sourceId: shotPlanNodeId,
      sourceType: 'node',
      targetId: chatNodeId,
    },
  ];

  return {
    id: boardId,
    title: `DM Auto-Board · ${params.topConcept.title}`,
    description: `Auto-generated 3-Zone Strategy Board from Instagram DM (${params.visualBreakdown.whyItWorked})`,
    brandId,
    nodes,
    groups,
    edges,
    viewport: {
      x: 0,
      y: 0,
      zoom: 0.9,
    },
    createdAt: nowIso,
    updatedAt: nowIso,
  };
}
