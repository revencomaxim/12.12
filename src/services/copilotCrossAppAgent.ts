import { Type } from '@google/genai';
import type { FunctionDeclaration } from '@google/genai';
import {
  executeIsolatedGoogleSearchGrounding,
  runCrossAppCopilotAgentTurn,
  synthesizeCopilotFinalReply,
  type AgentToolExecutionOutcome,
  type AiProviderMode,
  type AiRouterModel,
  type AiRouterTask,
  type CopilotAgentStepRecord,
  type ExecuteRoutedGenerateContentOptions,
} from './aiRouter.ts';
import {
  normalizePreferenceProposal,
  sanitizeAndDedupeProposals,
  type BrainPreferenceProposal,
} from '../../server/brainPreferences.ts';
import {
  BRAIN_TOOL_NAME_SET,
  describeBrainToolStep,
  ECOSYSTEM_BRAIN_TOOL_DECLARATIONS,
  executeBrainToolCall,
  MAX_BRAIN_TOOL_CALLS,
  type AgentExecutedActionReceipt,
  type BrainToolExecutionContext,
  type BrainToolName,
} from './agentBrainTools.ts';
import {
  buildCopilotTurnNextMoveChips,
  detectPulseOutlierInsight,
  stripBase64FromPayload,
  type CopilotActiveViewContext,
  type CopilotPendingConfirmation,
  type NextMoveActionChip,
} from '../utils/copilotAgentUtils.ts';
import {
  shouldShowCopilotReplyActions,
  type VideoSearchRetryChip,
} from '../utils/copilotDiscoveryUtils.ts';
import {
  sanitizeCreatorMemoryStore,
  type CreatorMemoryCategory,
  type CreatorMemoryStore,
} from '../utils/creatorMemoryUtils.ts';
import type { ProductionFormat } from '../types/script.ts';
import { ALL_PRODUCTION_FORMATS } from '../utils/productionFormatUtils.ts';
import { searchVaultHooks, VAULT_HOOK_CATEGORIES } from '../data/vaultHookBank.ts';
import { classifyScriptWriteIntent } from '../utils/agentWriteGuard.ts';

export interface CopilotStructuredMutation {
  id: string;
  kind:
    | 'upsert_script'
    | 'upsert_carousel'
    | 'upsert_stories'
    | 'remix_blueprint'
    | 'pin_board_card'
    | 'send_to_filming_mode'
    | 'update_creator_memory';
  title: string;
  targetId?: string;
  isUpdate?: boolean;
  scriptPayload?: {
    id?: string;
    title: string;
    targetLength: string;
    episodeGoal?: string;
    productionFormat?: ProductionFormat;
    audioDirection?: string;
    beats: Array<{
      beatNumber: number;
      timeRange: string;
      onScreenText: string;
      spokenLine: string;
      visualCue: string;
      bRollIdeas?: string;
      cameraAndFraming?: string;
      actionAndLighting?: string;
      audioOrCutCue?: string;
      voiceover?: string;
      notesOrDeliverable?: string;
    }>;
  };
  carouselPayload?: {
    id?: string;
    title: string;
    subtitle: string;
    slides: Array<{
      slideNumber: number;
      role: string;
      headline: string;
      body: string;
      visualCue?: string;
    }>;
  };
  storiesPayload?: {
    id?: string;
    title: string;
    frames: Array<{
      frameNumber: number;
      frameRole: string;
      onScreenText: string;
      spokenOrVisualDirection: string;
      interactiveSticker: string;
    }>;
  };
  blueprintRemixPayload?: {
    blueprintId?: string;
    concept: string;
    sceneUpdates: Array<{
      sceneNumber: number;
      yourRecreation: string;
      onScreenText?: string;
      spokenLine?: string;
    }>;
  };
  boardCardPayload?: {
    boardId?: string;
    targetBoard?: 'new' | 'active' | string;
    newBoardTitle?: string;
    groupTitle: string;
    title: string;
    content: string;
    cardKind?: 'note' | 'link' | 'output';
  };
  filmingModePayload?: {
    source?: 'blueprint' | 'script';
    sourceId?: string;
    sourceTitle?: string;
    scriptId?: string;
    title?: string;
    orderMode?: 'chronological' | 'setup-grouped';
    shotCount?: number;
    shots?: Array<Record<string, unknown>>;
  };
  creatorMemoryPayload?: {
    store: CreatorMemoryStore;
    ruleText: string;
    category: CreatorMemoryCategory;
    replacedConflicts: string[];
  };
  assetLink?: {
    kind:
      | 'script'
      | 'carousel'
      | 'stories'
      | 'visual-blueprint'
      | 'filming-mode'
      | 'board'
      | 'creator-memory';
    id?: string;
    label: string;
    targetView: string;
  };
}

export const CROSS_APP_COPILOT_TOOL_DECLARATIONS: FunctionDeclaration[] = [
  // READ TOOLS
  {
    name: 'get_creator_metrics_summary',
    description:
      'Reads the creator’s live Instagram Pulse metrics summary (handle, follower count, total views, engagement rate, statistical outlier winning posts, underperforming flops) and active Creator Memory rules.',
    parameters: {
      type: Type.OBJECT,
      properties: {
        includeRecentPosts: {
          type: Type.BOOLEAN,
          description: 'Set true to include the top recent Instagram posts with view and like counts.',
        },
      },
    },
  },
  {
    name: 'list_projects_and_blueprints',
    description:
      'Lists all saved Scripts, Carousels, Visual Blueprints, and Strategy Boards in the workspace with their IDs, titles, stages, and scene/beat counts.',
    parameters: {
      type: Type.OBJECT,
      properties: {
        filterKind: {
          type: Type.STRING,
          description: 'Optional filter: "all" | "scripts" | "blueprints" | "carousels" | "boards"',
        },
      },
    },
  },
  {
    name: 'get_visual_blueprint_details',
    description:
      'Returns the clean scene-by-scene visual breakdown (shot sizes, camera angles, movements, lighting, setup groups, timestamps, actions, recreation notes) for the active or specified Visual Blueprint ID (strictly without base64 thumbnails).',
    parameters: {
      type: Type.OBJECT,
      properties: {
        blueprintId: {
          type: Type.STRING,
          description:
            'Optional Visual Blueprint ID. Leave empty to read the currently open Visual Blueprint from activeViewContext.',
        },
      },
    },
  },
  {
    name: 'get_active_script_or_board_items',
    description:
      'Returns the full beat-by-beat timeline of the active or specified Script, or the cards and groups on the active Strategy Board.',
    parameters: {
      type: Type.OBJECT,
      properties: {
        targetKind: {
          type: Type.STRING,
          description: '"script" or "board"',
        },
        targetId: {
          type: Type.STRING,
          description: 'Optional script ID or board ID. Omit to read the currently active item.',
        },
      },
      required: ['targetKind'],
    },
  },
  {
    name: 'search_live_web_trends',
    description:
      'Executes an isolated live Google Search grounding query via aiRouter to research real-time creator trends, hooks, news, or competitor angles with verified public citations.',
    parameters: {
      type: Type.OBJECT,
      properties: {
        query: {
          type: Type.STRING,
          description: 'Concise 3-8 word live web search query.',
        },
      },
      required: ['query'],
    },
  },

  // CREATE / UPDATE TOOLS
  {
    name: 'create_script',
    description:
      'Creates a BRAND-NEW Voice-DNA beat-by-beat script in Script Studio ONLY when the user explicitly asks to create or save a new script. NEVER call this for conversational hook/CTA brainstorming, ideas, or when the user says not to create a script. Always creates a new script with a fresh ID and never modifies any existing script.',
    parameters: {
      type: Type.OBJECT,
      properties: {
        title: {
          type: Type.STRING,
          description: 'Punchy, scroll-stopping title for the new script.',
        },
        targetLength: {
          type: Type.STRING,
          description: 'Target duration label such as "25s", "30s", "40s", or "60s".',
        },
        episodeGoal: {
          type: Type.STRING,
          description: '1-sentence core goal and viewer payoff.',
        },
        productionFormat: {
          type: Type.STRING,
          description:
            'Execution format matching the content type: "cinematic_visual" (silent/visual shot list — zero spoken lines), "voiceover_broll", "talking_head", "text_over_broll", or "custom_plan".',
        },
        beats: {
          type: Type.ARRAY,
          description:
            'Ordered beat-by-beat timeline matching the requested duration or Visual Blueprint scene cuts.',
          items: {
            type: Type.OBJECT,
            properties: {
              beatNumber: { type: Type.INTEGER, description: '1-indexed beat/scene number' },
              timeRange: { type: Type.STRING, description: 'Timestamp range e.g. "0-3s" or "3-7s"' },
              onScreenText: {
                type: Type.STRING,
                description: 'Punchy 2-6 word on-screen hook or caption text (leave empty for silent cinematic_visual unless text overlay is requested)',
              },
              spokenLine: {
                type: Type.STRING,
                description: 'Spoken line or voiceover (leave empty "" for silent/visual-only cinematic_visual shot lists)',
              },
              visualCue: {
                type: Type.STRING,
                description: 'Exact camera framing, angle, movement, and action cue',
              },
              cameraAndFraming: {
                type: Type.STRING,
                description: 'Camera framing, lens, angle, and movement (for visual/cinematic shots)',
              },
              actionAndLighting: {
                type: Type.STRING,
                description: 'Subject motion, practical lighting contrast, and mood',
              },
              audioOrCutCue: {
                type: Type.STRING,
                description: 'Sound design hit, ambient cue, music beat, or match-cut trigger',
              },
              voiceover: {
                type: Type.STRING,
                description: 'Off-camera narration line when format is voiceover_broll',
              },
            },
            required: ['beatNumber', 'timeRange', 'onScreenText', 'spokenLine', 'visualCue'],
          },
        },
      },
      required: ['title', 'beats'],
    },
  },
  {
    name: 'update_script',
    description:
      'Updates an EXISTING script in Script Studio ONLY when the user explicitly names that existing script AND explicitly asks to edit, modify, tighten, or rewrite it. NEVER call this for general drafting or without an explicit user-named target script. Overwriting a finalized script (stage="shot"|"edited"|"posted") requires user confirmation first.',
    parameters: {
      type: Type.OBJECT,
      properties: {
        targetScriptId: {
          type: Type.STRING,
          description: 'Exact ID of the existing script explicitly named by the user.',
        },
        targetScriptTitle: {
          type: Type.STRING,
          description: 'Exact title of the existing script explicitly named by the user.',
        },
        title: {
          type: Type.STRING,
          description: 'Updated or preserved title for the target script.',
        },
        targetLength: {
          type: Type.STRING,
          description: 'Target duration label such as "25s", "30s", "40s", or "60s".',
        },
        episodeGoal: {
          type: Type.STRING,
          description: '1-sentence core goal and viewer payoff.',
        },
        productionFormat: {
          type: Type.STRING,
          description:
            'Execution format matching the content type: "cinematic_visual", "voiceover_broll", "talking_head", "text_over_broll", or "custom_plan".',
        },
        beats: {
          type: Type.ARRAY,
          description: 'Complete updated beat-by-beat timeline for the explicitly named target script.',
          items: {
            type: Type.OBJECT,
            properties: {
              beatNumber: { type: Type.INTEGER, description: '1-indexed beat/scene number' },
              timeRange: { type: Type.STRING, description: 'Timestamp range e.g. "0-3s" or "3-7s"' },
              onScreenText: {
                type: Type.STRING,
                description: 'Punchy 2-6 word on-screen hook or caption text',
              },
              spokenLine: {
                type: Type.STRING,
                description: 'Spoken line or voiceover',
              },
              visualCue: {
                type: Type.STRING,
                description: 'Exact camera framing, angle, movement, and action cue',
              },
              cameraAndFraming: {
                type: Type.STRING,
                description: 'Camera framing, lens, angle, and movement',
              },
              actionAndLighting: {
                type: Type.STRING,
                description: 'Subject motion, practical lighting contrast, and mood',
              },
              audioOrCutCue: {
                type: Type.STRING,
                description: 'Sound design hit, ambient cue, music beat, or match-cut trigger',
              },
              voiceover: {
                type: Type.STRING,
                description: 'Off-camera narration line when format is voiceover_broll',
              },
            },
            required: ['beatNumber', 'timeRange', 'onScreenText', 'spokenLine', 'visualCue'],
          },
        },
      },
      required: ['targetScriptId', 'title', 'beats'],
    },
  },
  {
    name: 'generate_carousel_draft',
    description:
      'Creates or updates a 7-slide Instagram Carousel draft in Carousel Studio from a script, Visual Blueprint, or topic.',
    parameters: {
      type: Type.OBJECT,
      properties: {
        carouselId: {
          type: Type.STRING,
          description: 'Optional existing carousel ID to update; omit to create a new deck.',
        },
        title: { type: Type.STRING, description: 'Carousel deck title' },
        subtitle: { type: Type.STRING, description: 'Core hook/promise subtitle' },
        slides: {
          type: Type.ARRAY,
          description: '5 to 7 swipeable slides.',
          items: {
            type: Type.OBJECT,
            properties: {
              slideNumber: { type: Type.INTEGER },
              role: { type: Type.STRING, description: 'Hook | Problem | Step | Proof | Payoff | CTA' },
              headline: { type: Type.STRING, description: 'Bold slide headline (max 8 words)' },
              body: { type: Type.STRING, description: 'Concise slide body copy (1-2 sentences)' },
              visualCue: { type: Type.STRING, description: 'Visual layout or B-roll background cue' },
            },
            required: ['slideNumber', 'role', 'headline', 'body'],
          },
        },
      },
      required: ['title', 'slides'],
    },
  },
  {
    name: 'generate_instagram_stories',
    description:
      'Creates a 3-5 frame Instagram Story sequence with interactive sticker cues (Poll, Question Box, Emoji Slider, Link Sticker) in the creator’s Voice DNA.',
    parameters: {
      type: Type.OBJECT,
      properties: {
        title: { type: Type.STRING, description: 'Story sequence title' },
        frames: {
          type: Type.ARRAY,
          description: '3 to 5 sequential Story frames.',
          items: {
            type: Type.OBJECT,
            properties: {
              frameNumber: { type: Type.INTEGER },
              frameRole: { type: Type.STRING, description: 'Pattern Interrupt | Behind-The-Scenes | Value | Interactive Poll | CTA' },
              onScreenText: { type: Type.STRING },
              spokenOrVisualDirection: { type: Type.STRING },
              interactiveSticker: { type: Type.STRING, description: 'Exact sticker type and prompt text' },
            },
            required: ['frameNumber', 'frameRole', 'onScreenText', 'spokenOrVisualDirection', 'interactiveSticker'],
          },
        },
      },
      required: ['title', 'frames'],
    },
  },
  {
    name: 'remix_visual_blueprint',
    description:
      'Remixes the active Visual Blueprint’s scene-by-scene recreation instructions, on-screen text, and voiceover lines to a new concept or niche while keeping its exact cut timings and camera specs.',
    parameters: {
      type: Type.OBJECT,
      properties: {
        blueprintId: { type: Type.STRING, description: 'Optional blueprint ID; omit for active blueprint.' },
        concept: { type: Type.STRING, description: 'The new concept/topic for the remixed blueprint.' },
        sceneUpdates: {
          type: Type.ARRAY,
          items: {
            type: Type.OBJECT,
            properties: {
              sceneNumber: { type: Type.INTEGER },
              yourRecreation: { type: Type.STRING, description: 'How the creator should shoot this cut for their concept' },
              onScreenText: { type: Type.STRING },
              spokenLine: { type: Type.STRING },
            },
            required: ['sceneNumber', 'yourRecreation'],
          },
        },
      },
      required: ['concept', 'sceneUpdates'],
    },
  },
  {
    name: 'pin_card_to_agent_board',
    description:
      'Pins a new strategy card, hook list, or research breakdown onto an Agent Board. Supports creating a clean new board ("new") or adding collision-free to an existing board ("active" or a specific boardId).',
    parameters: {
      type: Type.OBJECT,
      properties: {
        title: { type: Type.STRING, description: 'Card title' },
        groupTitle: {
          type: Type.STRING,
          description: 'Target group title on the Strategy Board (e.g. "Inspiration", "Hooks", "Scripts")',
        },
        content: { type: Type.STRING, description: 'Markdown content of the card' },
        cardKind: { type: Type.STRING, description: 'note | link | output' },
        targetBoard: {
          type: Type.STRING,
          description:
            'Optional destination: "new" to create a clean dedicated board (default in discovery mode or when asked for a new board), "active" to add collision-free to the current board, or a specific boardId.',
        },
        newBoardTitle: {
          type: Type.STRING,
          description: 'Optional crisp title when targetBoard is "new".',
        },
      },
      required: ['title', 'content'],
    },
  },
  {
    name: 'send_shots_to_filming_mode',
    description:
      'Loads all scene cuts from the active Visual Blueprint or beats from the active Script directly into Filming Mode (with teleprompter + shot checklist) and opens Filming Mode.',
    parameters: {
      type: Type.OBJECT,
      properties: {
        source: {
          type: Type.STRING,
          description: '"blueprint" to load the active Visual Blueprint shots, or "script" to load the active Script beats.',
        },
        orderMode: {
          type: Type.STRING,
          description: '"chronological" (1->N timeline order) or "setup-grouped" (batch by Setup A, B, C).',
        },
      },
      required: ['source'],
    },
  },
  {
    name: 'save_creator_memory_rule',
    description:
      'Proposes a durable style rule, winning pattern, or avoid preference for the Creator Brain. NEVER writes silently — queues an inline Save-to-Brain confirmation card for the user to approve first.',
    parameters: {
      type: Type.OBJECT,
      properties: {
        category: {
          type: Type.STRING,
          description: '"provenPatterns" | "avoidList" | "activeContext"',
        },
        text: {
          type: Type.STRING,
          description: 'Concise rule under 25 words (e.g. "Never use slow fade-in intros; start on visual proof").',
        },
        pinned: {
          type: Type.BOOLEAN,
          description: 'Optional pin flag so the rule is never pruned.',
        },
      },
      required: ['category', 'text'],
    },
  },
  {
    name: 'propose_brain_preferences',
    description:
      'Read-only proposal tool. Call when the creator expresses a durable preference or dislike (taboo word, disliked video format, disliked editing style, disliked content archetype, or recurring creative rule). NEVER writes to the database silently — queues an inline Save-to-Brain / Dismiss confirmation card (max 3 items) so the user can approve first.',
    parameters: {
      type: Type.OBJECT,
      properties: {
        proposals: {
          type: Type.ARRAY,
          description: 'Up to 3 structured preference proposals to confirm with the creator.',
          items: {
            type: Type.OBJECT,
            properties: {
              category: {
                type: Type.STRING,
                description:
                  '"taboo_word" | "disliked_format" | "disliked_style" | "disliked_archetype" | "memory_rule"',
              },
              value: {
                type: Type.STRING,
                description:
                  'Exact taboo word, canonical Set 1 format/style/archetype ID (e.g. "talking_head", "fast_cut_retention", "myth_busting"), or concise creative rule.',
              },
              displayLabel: {
                type: Type.STRING,
                description: 'Short human-readable label shown on the confirmation card.',
              },
              reason: {
                type: Type.STRING,
                description: 'Optional brief note on why this preference was detected.',
              },
            },
            required: ['category', 'value', 'displayLabel'],
          },
        },
      },
      required: ['proposals'],
    },
  },

  // DESTRUCTIVE TOOL (ALWAYS RENDERS INLINE CONFIRM / CANCEL CARD FIRST)
  {
    name: 'search_vault_hooks',
    description:
      'Queries the 210-Hook Vault Bank structural library by keyword query, psychological category (e.g., "Speed-Teach & Compressed Value", "Proof-First & Instant Visual Payoff", "Contrarian & Myth-Breaking", "Curiosity Gap & Open Loop", "Storytelling & In-Media-Res", "Mistake-Fix & Negative Frame", "Experiment, Challenge & Empirical Test", "Blueprint, System & Repeatable Framework", "Identity, Audience Callout & Relatable Truth", "Cinematic, Visual & Silent Pattern Interrupts"), and target productionFormat ("talking_head" | "voiceover_broll" | "text_over_broll" | "cinematic_visual"). Call this whenever the user asks for hooks, opening lines, pattern interrupts, or remixes.',
    parameters: {
      type: Type.OBJECT,
      properties: {
        query: {
          type: Type.STRING,
          description: 'Topic, keyword, or psychological trigger to search for.',
        },
        category: {
          type: Type.STRING,
          description: `Optional category filter. One of: ${VAULT_HOOK_CATEGORIES.join(' | ')}`,
        },
        productionFormat: {
          type: Type.STRING,
          description:
            'Optional target production format: "talking_head" | "voiceover_broll" | "text_over_broll" | "cinematic_visual"',
        },
        limit: {
          type: Type.NUMBER,
          description: 'Number of structural hook templates to retrieve (default 8, max 20).',
        },
      },
    },
  },
  {
    name: 'delete_board_card',
    description:
      'Requests deletion of a card on the Strategy Board. Never executes silently — queues an inline Confirm / Cancel prompt in chat for the user.',
    parameters: {
      type: Type.OBJECT,
      properties: {
        cardId: { type: Type.STRING, description: 'Optional card ID to delete' },
        cardTitle: { type: Type.STRING, description: 'Title of the Strategy Board card to delete' },
        reason: { type: Type.STRING, description: 'Brief reason why the user asked to remove this card' },
      },
      required: ['cardTitle'],
    },
  },
];

export function describeCopilotToolStep(
  toolName: string,
  args: Record<string, unknown>,
  activeViewContext?: CopilotActiveViewContext | null
): string {
  if (BRAIN_TOOL_NAME_SET.has(toolName)) {
    return describeBrainToolStep(toolName, args);
  }
  switch (toolName) {
    case 'get_creator_metrics_summary':
      return 'Reading Creator Pulse metrics & Creator Memory';
    case 'list_projects_and_blueprints':
      return 'Listing workspace Scripts, Blueprints & Boards';
    case 'get_visual_blueprint_details': {
      const bpCount = activeViewContext?.activeVisualBlueprint?.sceneCount;
      return bpCount
        ? `Reading active Visual Blueprint (${bpCount} scene cuts)`
        : 'Reading Visual Blueprint scene cuts';
    }
    case 'get_active_script_or_board_items':
      return args.targetKind === 'board'
        ? 'Reading active Strategy Board cards'
        : 'Reading active Script beats';
    case 'search_live_web_trends':
      return `Searching live web trends for "${String(args.query || 'creator hooks').slice(0, 40)}"`;
    case 'search_vault_hooks':
      return `Searching 210-Hook Vault Bank${args.category ? ` (${String(args.category).slice(0, 28)})` : ''}${args.productionFormat ? ` · ${String(args.productionFormat)}` : ''}`;
    case 'create_script': {
      const beatCount = Array.isArray(args.beats) ? args.beats.length : 0;
      return `Creating New Voice-DNA Script "${String(args.title || 'New Script').slice(0, 36)}"${beatCount ? ` (${beatCount} beats)` : ''}`;
    }
    case 'update_script': {
      const beatCount = Array.isArray(args.beats) ? args.beats.length : 0;
      return `Updating Script "${String(args.targetScriptTitle || args.title || 'Script').slice(0, 36)}"${beatCount ? ` (${beatCount} beats)` : ''}`;
    }
    case 'create_or_update_script': {
      const beatCount = Array.isArray(args.beats) ? args.beats.length : 0;
      const isUpdate = Boolean(args.scriptId && args.scriptId !== 'new');
      return isUpdate
        ? `Updating Voice-DNA Script "${String(args.title || 'Script').slice(0, 36)}"${beatCount ? ` (${beatCount} beats)` : ''}`
        : `Drafting Voice-DNA Script "${String(args.title || 'New Script').slice(0, 36)}"${beatCount ? ` (${beatCount} beats)` : ''}`;
    }
    case 'generate_carousel_draft': {
      const slideCount = Array.isArray(args.slides) ? args.slides.length : 7;
      return `Building ${slideCount}-slide Carousel "${String(args.title || 'Carousel').slice(0, 36)}"`;
    }
    case 'generate_instagram_stories': {
      const frameCount = Array.isArray(args.frames) ? args.frames.length : 3;
      return `Drafting ${frameCount}-frame Instagram Story sequence`;
    }
    case 'remix_visual_blueprint':
      return `Remixing Visual Blueprint to "${String(args.concept || 'your concept').slice(0, 36)}"`;
    case 'pin_card_to_agent_board':
      return `Pinning "${String(args.title || 'Card').slice(0, 34)}" to Strategy Board`;
    case 'send_shots_to_filming_mode': {
      const shotCount =
        args.source === 'blueprint'
          ? activeViewContext?.activeVisualBlueprint?.sceneCount || 0
          : activeViewContext?.activeScript?.beatCount || 0;
      return shotCount > 0
        ? `Loading ${shotCount} shots into Filming Mode`
        : 'Loading shots into Filming Mode';
    }
    case 'save_creator_memory_rule':
      return 'Preparing Creator Brain rule proposal for confirmation';
    case 'propose_brain_preferences':
      return 'Preparing Creator Brain preference proposal for confirmation';
    case 'delete_board_card':
      return `Requesting confirmation to delete board card "${String(args.cardTitle || 'Card').slice(0, 32)}"`;
    case 'execute_workspace_actions':
      return 'Executing workspace controller actions';
    default:
      return `Running ${toolName.replace(/_/g, ' ')}`;
  }
}

export interface ExecuteCrossAppCopilotTurnInput {
  task?: AiRouterTask;
  contextMode?: 'discovery' | 'workspace';
  userPromptText?: string;
  systemInstruction: string;
  initialContents: any[];
  activeViewContext?: CopilotActiveViewContext | null;
  workspaceSnapshotData?: Record<string, any> | null;
  creatorMemoryStore?: CreatorMemoryStore | null;
  onPersistCreatorMemory?: (store: CreatorMemoryStore) => Promise<void> | void;
  extraDeclarations?: FunctionDeclaration[];
  onExecuteLegacyWorkspaceActions?: (rawActions: unknown) => any[];
  videoSearchOutcome?: {
    requested: boolean;
    matchedCount: number;
    platformLabel?: string;
    refinedSearchChips?: VideoSearchRetryChip[];
  };
  abortSignal?: AbortSignal;
  provider?: AiProviderMode;
  vertexPowerMode?: boolean;
  byokApiKey?: string;
  deepReasoning?: boolean;
  onStepEvent?: (step: CopilotAgentStepRecord) => void;
  invokeModelFn?: ExecuteRoutedGenerateContentOptions['invokeModelFn'];
  synthesizeFn?: (opts: { userPrompt: string; toolOutputsSummary: string }) => Promise<string>;
  brainToolContext?: BrainToolExecutionContext | null;
}

export interface ExecuteCrossAppCopilotTurnOutput {
  replyText: string;
  steps: CopilotAgentStepRecord[];
  mutations: CopilotStructuredMutation[];
  actionsExecuted: AgentExecutedActionReceipt[];
  pendingConfirmations: CopilotPendingConfirmation[];
  proposedPreferences: BrainPreferenceProposal[];
  nextMoveChips: NextMoveActionChip[];
  retrySearchChips?: VideoSearchRetryChip[];
  isErrorOrFallback?: boolean;
  videoSearchZeroResults?: boolean;
  citations: Array<{ title: string; uri: string }>;
  legacyActions: any[];
  updatedCreatorMemory?: CreatorMemoryStore;
  lockedModel: string;
  lockedProvider: AiProviderMode;
  circuitBreakerTripped: boolean;
  aborted: boolean;
}

export async function executeCrossAppCopilotTurn(
  input: ExecuteCrossAppCopilotTurnInput
): Promise<ExecuteCrossAppCopilotTurnOutput> {
  const isDiscoveryMode = input.contextMode === 'discovery';
  const activeView = isDiscoveryMode ? null : (input.activeViewContext ?? null);
  const mutations: CopilotStructuredMutation[] = [];
  const actionsExecuted: AgentExecutedActionReceipt[] = [];
  const pendingConfirmations: CopilotPendingConfirmation[] = [];
  let proposedPreferences: BrainPreferenceProposal[] = [];
  let totalToolCallsExecuted = 0;
  const citations: Array<{ title: string; uri: string }> = [];
  const seenCitationUris = new Set<string>();
  let legacyActions: any[] = [];
  const currentMemoryStore: CreatorMemoryStore = sanitizeCreatorMemoryStore(
    input.creatorMemoryStore
  );
  const memoryWasUpdated = false;
  let latestCreatedOrUpdatedScript: CopilotStructuredMutation['scriptPayload'] | null = null;

  // In Workspace mode, if activeViewContext already has an open Visual Blueprint or Script,
  // record an instant Step 0 awareness step when the prompt explicitly references it.
  // In Discovery mode, strictly skip all active-view auto-reads so open-ended discovery stays unbiased.
  const initialSteps: CopilotAgentStepRecord[] = [];
  const lastUserTurnText = JSON.stringify(
    input.initialContents[input.initialContents.length - 1] || ''
  ).toLowerCase();

  if (
    !isDiscoveryMode &&
    activeView?.activeVisualBlueprint &&
    activeView.activeVisualBlueprint.sceneCount > 0 &&
    /(?<![\p{L}\p{N}])(blueprint|cuts?|scenes?|shots?|filming\s+mode|remix|match|szenen?|aufnahmen?|drehmodus|scene|cadre|modul\s+de\s+filmare|escenas?|tomas?|planos?|modo\s+de\s+grabación|scènes?|plans?|mode\s+tournage|inquadrature|modalità\s+riprese|cenas?|modo\s+de\s+gravação|блюпринт|сцен\p{L}*|кадр\p{L}*|план\p{L}*|режим\s+съемк\p{L}*|режим\s+съёмк\p{L}*|ремикс)(?![\p{L}\p{N}])/iu.test(
      lastUserTurnText
    )
  ) {
    const step0: CopilotAgentStepRecord = {
      id: 'step-0-active-view-blueprint',
      stepIndex: 0,
      toolName: 'active_view_context',
      label: `Reading active Visual Blueprint (${activeView.activeVisualBlueprint.sceneCount} scene cuts)`,
      status: 'completed',
      assetLink: {
        kind: 'visual-blueprint',
        id: activeView.activeVisualBlueprint.id,
        label: `Active Blueprint: ${activeView.activeVisualBlueprint.title}`,
        targetView: 'analyzer',
      },
    };
    initialSteps.push(step0);
    input.onStepEvent?.(step0);
  } else if (
    !isDiscoveryMode &&
    activeView?.activeScript &&
    activeView.activeScript.beatCount > 0 &&
    /(?<![\p{L}\p{N}])(this\s+script|open\s+script|beat|carousel|stories|polish|filming\s+mode|tighten|dieses\s+skript|offenes\s+skript|karussell|polier\p{L}*|kürz\p{L}*|acest\s+scenariu|scenariul\s+meu\s+deschis|carusel|este\s+guion|guion\s+abierto|carrusel|historias?|ce\s+script|script\s+ouvert|carrousel|questo\s+script|script\s+aperto|carosello|storie|este\s+roteiro|roteiro\s+aberto|carrossel|этот\s+сценарий|открыт\p{L}*\s+сценари\p{L}*|карусел\p{L}*|сторис|отполируй|сократи)(?![\p{L}\p{N}])/iu.test(
      lastUserTurnText
    )
  ) {
    const step0: CopilotAgentStepRecord = {
      id: 'step-0-active-view-script',
      stepIndex: 0,
      toolName: 'active_view_context',
      label: `Reading active Script "${activeView.activeScript.title}" (${activeView.activeScript.beatCount} beats)`,
      status: 'completed',
      assetLink: {
        kind: 'script',
        id: activeView.activeScript.id,
        label: `Open Script: ${activeView.activeScript.title}`,
        targetView: 'studio',
      },
    };
    initialSteps.push(step0);
    input.onStepEvent?.(step0);
  }

  const DISCOVERY_EXCLUDED_READ_TOOLS = new Set([
    'get_creator_metrics_summary',
    'list_projects_and_blueprints',
    'get_visual_blueprint_details',
    'get_active_script_or_board_items',
  ]);
  const scopedBaseDeclarations = isDiscoveryMode
    ? CROSS_APP_COPILOT_TOOL_DECLARATIONS.filter(
        (d) => !DISCOVERY_EXCLUDED_READ_TOOLS.has(d.name || '')
      )
    : CROSS_APP_COPILOT_TOOL_DECLARATIONS;

  const allDeclarations: FunctionDeclaration[] = [
    ...(input.brainToolContext ? ECOSYSTEM_BRAIN_TOOL_DECLARATIONS : []),
    ...scopedBaseDeclarations,
    ...(isDiscoveryMode ? [] : (input.extraDeclarations || [])),
  ];

  const turnResult = await runCrossAppCopilotAgentTurn({
    task: input.task ?? 'copilot-chat',
    systemInstruction: input.systemInstruction,
    initialContents: input.initialContents,
    functionDeclarations: allDeclarations,
    maxSteps: MAX_BRAIN_TOOL_CALLS,
    toolTimeoutMs: 25_000,
    abortSignal: input.abortSignal,
    provider: input.provider,
    vertexPowerMode: input.vertexPowerMode,
    byokApiKey: input.byokApiKey,
    deepReasoning: input.deepReasoning,
    invokeModelFn: input.invokeModelFn,
    describeToolStep: (toolName, args) =>
      describeCopilotToolStep(toolName, args, activeView),
    onStepEvent: input.onStepEvent,
    executeTool: async (toolName, args): Promise<AgentToolExecutionOutcome> => {
      totalToolCallsExecuted += 1;
      if (totalToolCallsExecuted > MAX_BRAIN_TOOL_CALLS) {
        return {
          ok: false,
          label: `Tool call limit reached (max ${MAX_BRAIN_TOOL_CALLS} per turn)`,
          error: `Maximum of ${MAX_BRAIN_TOOL_CALLS} tool calls per user turn reached. Summarize completed actions for the user now.`,
        };
      }

      if (BRAIN_TOOL_NAME_SET.has(toolName) && input.brainToolContext) {
        const brainResult = await executeBrainToolCall(
          toolName as BrainToolName,
          args,
          input.brainToolContext
        );
        if (brainResult.receipt) {
          actionsExecuted.push(brainResult.receipt);
          if (
            brainResult.receipt.toolName === 'write_to_script_studio' &&
            brainResult.receipt.scriptBlueprint
          ) {
            const bp = brainResult.receipt.scriptBlueprint;
            mutations.push({
              id: `mut-script-${bp.id}`,
              kind: 'upsert_script',
              title: bp.title,
              targetId: bp.id,
              scriptPayload: {
                id: bp.id,
                title: bp.title,
                episodeGoal: bp.goal,
                targetLength: bp.targetLength,
                productionFormat: bp.productionFormat,
                beats: bp.timeline.map((b, idx) => ({
                  beatNumber: idx + 1,
                  timeRange: b.timeSegment,
                  spokenLine: b.spokenScript,
                  visualCue: b.visualCue,
                  onScreenText: b.onScreenText,
                  cameraAndFraming: b.cameraAndFraming,
                  actionAndLighting: b.actionAndLighting,
                  audioOrCutCue: b.audioOrCutCue,
                  voiceover: b.voiceover,
                })),
              },
              assetLink: {
                kind: 'script',
                id: bp.id,
                label: `Open "${bp.title}" in Script Studio`,
                targetView: 'studio',
              },
            });
          } else if (
            brainResult.receipt.toolName === 'pin_to_board' &&
            brainResult.receipt.createdItem
          ) {
            const item = brainResult.receipt.createdItem;
            const pinTitle = String(item.title || 'Pinned Card');
            mutations.push({
              id: `mut-board-${String(item.id || Date.now())}`,
              kind: 'pin_board_card',
              title: pinTitle,
              boardCardPayload: {
                title: pinTitle,
                content: String(item.body || ''),
                cardKind: 'note',
                groupTitle: brainResult.receipt.groupName || 'AI Agent Pins',
              },
              assetLink: {
                kind: 'board',
                id: String(item.id || ''),
                label: `Open "${pinTitle}" on AI Agent Board`,
                targetView: 'aiboard',
              },
            });
          }
        }
        return {
          ok: brainResult.toolResponse.ok !== false,
          label: brainResult.stepLabel,
          ...brainResult.toolResponse,
        };
      }

      switch (toolName) {
        case 'get_creator_metrics_summary': {
          const snap = input.workspaceSnapshotData?.igPulseSnapshot || null;
          const outlier = detectPulseOutlierInsight(snap);
          return {
            ok: true,
            label: 'Read Creator Pulse metrics & Creator Memory',
            metricsSummary: snap
              ? {
                  username: snap.username,
                  followersCount: snap.followersCount,
                  totalViews: snap.totalViews,
                  totalLikes: snap.totalLikes,
                  avgEngagementRate: snap.avgEngagementRate,
                  recentPostsCount: Array.isArray(snap.recentPosts) ? snap.recentPosts.length : 0,
                  recentPosts: args.includeRecentPosts
                    ? (snap.recentPosts || []).slice(0, 6)
                    : undefined,
                  outlierInsight: outlier
                    ? {
                        kind: outlier.kind,
                        headline: outlier.headline,
                        metricLabel: outlier.metricLabel,
                      }
                    : null,
                }
              : { status: 'No Instagram Pulse snapshot synced yet.' },
            creatorMemory: {
              provenPatterns: currentMemoryStore.provenPatterns.map((r) => r.text),
              avoidList: currentMemoryStore.avoidList.map((r) => r.text),
              activeContext: currentMemoryStore.activeContext.map((r) => r.text),
            },
          };
        }

        case 'list_projects_and_blueprints': {
          const snap = input.workspaceSnapshotData || {};
          const canonical = snap.canonicalWorkspaceSnapshot || null;
          const canonicalScriptItems = Array.isArray(canonical?.scripts?.items) ? canonical.scripts.items : [];
          const activeScriptId = canonical?.scripts?.activeScriptId || null;
          const scripts = canonicalScriptItems.length > 0
            ? canonicalScriptItems.map((s: any) => ({
                id: s.id,
                title: s.title,
                targetLength: s.targetLength,
                pipelineStage: s.pipelineStage || 'scripted',
                stage: s.pipelineStage || 'scripted',
                beatCount: s.beatCount || 0,
                beat0Hook: s.beat0Hook || '',
                isActive: Boolean(activeScriptId && s.id === activeScriptId),
              }))
            : Array.isArray(snap.savedScripts)
              ? snap.savedScripts.map((s: any) => ({
                  id: s.id,
                  title: s.title,
                  targetLength: s.targetLength,
                  pipelineStage: s.stage || s.productionStage || 'scripted',
                  stage: s.stage || 'scripted',
                  beatCount: Array.isArray(s.timeline) ? s.timeline.length : 0,
                  beat0Hook: Array.isArray(s.timeline)
                    ? String(s.timeline[0]?.spokenScript || s.timeline[0]?.onScreenText || '').slice(0, 320)
                    : '',
                }))
              : activeView?.activeScript
                ? [
                    {
                      id: activeView.activeScript.id,
                      title: activeView.activeScript.title,
                      targetLength: activeView.activeScript.targetLength,
                      pipelineStage: activeView.activeScript.stage,
                      stage: activeView.activeScript.stage,
                      beatCount: activeView.activeScript.beatCount,
                      beat0Hook:
                        activeView.activeScript.beats?.[0]?.spokenLine ||
                        activeView.activeScript.beats?.[0]?.onScreenText ||
                        '',
                    },
                  ]
                : [];

          const blueprints = activeView?.activeVisualBlueprint
            ? [
                {
                  id: activeView.activeVisualBlueprint.id,
                  title: activeView.activeVisualBlueprint.title,
                  sceneCount: activeView.activeVisualBlueprint.sceneCount,
                  totalDurationSec: activeView.activeVisualBlueprint.totalDurationSec,
                  hookScore: activeView.activeVisualBlueprint.hookScore,
                },
              ]
            : [];

          const carousels = Array.isArray(snap.carouselDecks)
            ? snap.carouselDecks.map((c: any) => ({
                id: c.id,
                title: c.title,
                slideCount: Array.isArray(c.slides) ? c.slides.length : 0,
              }))
            : activeView?.activeCarousel
              ? [
                  {
                    id: activeView.activeCarousel.id,
                    title: activeView.activeCarousel.title,
                    slideCount: activeView.activeCarousel.slideCount,
                  },
                ]
              : [];

          const notes = Array.isArray(canonical?.notes?.items) ? canonical.notes.items : [];
          const calendarTasks = Array.isArray(canonical?.calendar?.items) ? canonical.calendar.items : [];
          const storeHealth = canonical?.storeHealth || undefined;
          const filmingSchedule = canonical?.filmingSchedule || undefined;
          const pipelineByStage = canonical?.pipeline?.byStage || undefined;

          return {
            ok: true,
            label: `Listed ${scripts.length} scripts, ${notes.length} notes, ${calendarTasks.length} calendar tasks, ${carousels.length} carousels`,
            scripts,
            notes,
            calendarTasks,
            pipelineByStage,
            filmingSchedule,
            storeHealth,
            visualBlueprints: blueprints,
            carousels,
          };
        }

        case 'get_visual_blueprint_details': {
          const bp = activeView?.activeVisualBlueprint;
          if (!bp || bp.scenes.length === 0) {
            return {
              ok: false,
              error: 'No Visual Blueprint is currently open in the workspace.',
              hint: 'Ask the user to open or analyze a reference video in Video Analyzer, or draft directly from their active Script or Creator Memory.',
            };
          }
          const cleanBp = stripBase64FromPayload(bp);
          return {
            ok: true,
            label: `Read Visual Blueprint "${cleanBp.title}" (${cleanBp.sceneCount} scenes, 0 base64 thumbnails)`,
            blueprint: cleanBp,
            assetLink: {
              kind: 'visual-blueprint',
              id: cleanBp.id,
              label: `Visual Blueprint (${cleanBp.sceneCount} cuts)`,
              targetView: 'analyzer',
            },
          };
        }

        case 'get_active_script_or_board_items': {
          if (args.targetKind === 'board') {
            const boards = input.workspaceSnapshotData?.boards || [];
            return {
              ok: true,
              label: 'Read active Strategy Board items',
              boards: stripBase64FromPayload(boards),
            };
          }
          const snap = input.workspaceSnapshotData || {};
          const savedScripts: any[] = Array.isArray(snap.savedScripts) ? snap.savedScripts : [];
          const canonicalScripts: any[] = Array.isArray(snap.canonicalWorkspaceSnapshot?.scripts?.items)
            ? snap.canonicalWorkspaceSnapshot.scripts.items
            : [];
          const requestedTarget = typeof args.targetId === 'string' ? args.targetId.trim().toLowerCase() : '';

          if (requestedTarget) {
            const matchedSaved = savedScripts.find(
              (s) =>
                String(s.id || '').toLowerCase() === requestedTarget ||
                String(s.title || '').toLowerCase().includes(requestedTarget)
            );
            if (matchedSaved) {
              return {
                ok: true,
                label: `Read Script "${matchedSaved.title}"`,
                script: stripBase64FromPayload(matchedSaved),
                assetLink: {
                  kind: 'script',
                  id: matchedSaved.id,
                  label: `Open "${matchedSaved.title}"`,
                  targetView: 'studio',
                },
              };
            }
            const matchedCanonical = canonicalScripts.find(
              (s) =>
                String(s.id || '').toLowerCase() === requestedTarget ||
                String(s.title || '').toLowerCase().includes(requestedTarget)
            );
            if (matchedCanonical) {
              return {
                ok: true,
                label: `Read Script "${matchedCanonical.title}"`,
                script: stripBase64FromPayload(matchedCanonical),
                assetLink: {
                  kind: 'script',
                  id: matchedCanonical.id,
                  label: `Open "${matchedCanonical.title}"`,
                  targetView: 'studio',
                },
              };
            }
            const availableTitles = (canonicalScripts.length > 0 ? canonicalScripts : savedScripts)
              .map((s) => String(s.title || '').trim())
              .filter(Boolean);
            return {
              ok: false,
              error: `No saved script matching "${args.targetId}" exists in Script Studio.`,
              availableScriptTitles: availableTitles,
              hint:
                availableTitles.length > 0
                  ? `Tell the user honestly that "${args.targetId}" was not found and list the saved scripts that DO exist: ${availableTitles.join(', ')}. Never claim the library is empty or fabricate a script.`
                  : 'Tell the user honestly that no matching script exists.',
            };
          }

          const activeScript = activeView?.activeScript || savedScripts[0] || canonicalScripts[0] || null;
          if (!activeScript) {
            return {
              ok: false,
              error: 'No saved Script found in Script Studio.',
              hint: 'Respond in chat or call create_script ONLY if the user explicitly asked to create a new script.',
            };
          }
          return {
            ok: true,
            label: `Read Script "${activeScript.title}"`,
            script: stripBase64FromPayload(activeScript),
            assetLink: {
              kind: 'script',
              id: activeScript.id,
              label: `Open "${activeScript.title}"`,
              targetView: 'studio',
            },
          };
        }

        case 'search_live_web_trends': {
          const query = String(args.query || '').trim();
          if (!query) {
            return {
              ok: false,
              error: 'Missing required "query" parameter for search_live_web_trends.',
              hint: 'Pass a non-empty search query string (3-8 keywords).',
            };
          }
          const searchRes = await executeIsolatedGoogleSearchGrounding({
            query,
            byokApiKey: input.byokApiKey,
            provider: input.provider,
            invokeModelFn: input.invokeModelFn,
          });
          for (const cit of searchRes.citations) {
            if (!seenCitationUris.has(cit.uri)) {
              seenCitationUris.add(cit.uri);
              citations.push(cit);
            }
          }
          return {
            ok: true,
            label: `Searched live web trends for "${query.slice(0, 40)}" (${searchRes.citations.length} sources)`,
            summary: searchRes.summary,
            citations: searchRes.citations,
          };
        }

        case 'search_vault_hooks': {
          const requestedFormat = ALL_PRODUCTION_FORMATS.includes(
            args.productionFormat as ProductionFormat,
          )
            ? (args.productionFormat as ProductionFormat)
            : undefined;
          const matchedHooks = searchVaultHooks({
            query: String(args.query || input.userPromptText || ''),
            category: args.category ? String(args.category) : undefined,
            productionFormat: requestedFormat,
            limit: Number(args.limit) || 8,
          });
          return {
            ok: true,
            label: `Retrieved ${matchedHooks.length} structural templates from 210-Hook Vault Bank`,
            modeContext: isDiscoveryMode
              ? 'DISCOVERY_MODE: Adapt all [BRACKETED] placeholders purely to the user’s requested topic without forcing personal workspace niche bias.'
              : 'WORKSPACE_MODE: Adapt all [BRACKETED] placeholders to the user’s subject, saved Voice DNA, and productionFormat. Never leave raw [BRACKET] placeholders in your final output.',
            matchedHooks: matchedHooks.map((h) => ({
              id: h.id,
              category: h.category,
              psychologyTag: h.psychologyTag,
              template: h.template,
              formats: h.formats,
            })),
          };
        }

        case 'create_script':
        case 'update_script':
        case 'create_or_update_script': {
          const title = String(args.title || '').trim();
          const rawBeats = Array.isArray(args.beats) ? args.beats : [];
          if (!title || rawBeats.length === 0) {
            return {
              ok: false,
              error: `${toolName} requires a non-empty "title" and at least 1 item in "beats".`,
              hint: 'Provide "title" and a "beats" array with beatNumber, timeRange, onScreenText, spokenLine, and visualCue.',
            };
          }

          // Collect known workspace scripts for strict explicit-target verification
          const snapshotScripts: Array<{ id: string; title: string; stage?: string; beatCount?: number }> = [];
          if (Array.isArray(input.workspaceSnapshotData?.savedScripts)) {
            for (const s of input.workspaceSnapshotData.savedScripts as any[]) {
              if (s && typeof s.id === 'string' && typeof s.title === 'string') {
                snapshotScripts.push({
                  id: s.id,
                  title: s.title,
                  stage: typeof s.stage === 'string' ? s.stage : s.productionStage,
                  beatCount: Array.isArray(s.timeline) ? s.timeline.length : 0,
                });
              }
            }
          }
          if (
            activeView?.activeScript &&
            !snapshotScripts.some((s) => s.id === activeView.activeScript!.id)
          ) {
            snapshotScripts.push({
              id: activeView.activeScript.id,
              title: activeView.activeScript.title,
              stage: activeView.activeScript.stage,
              beatCount: activeView.activeScript.beatCount,
            });
          }

          const writeIntent = classifyScriptWriteIntent(
            input.userPromptText || '',
            snapshotScripts
          );

          // 1. Strict READ-ONLY DEFAULT: conversational drafting / hooks / CTAs / "do NOT create a script" NEVER write to Script Studio
          if (writeIntent.mode === 'read_only' && args.confirmedByUser !== true) {
            return {
              ok: false,
              blockedReadOnly: true,
              error: `Blocked workspace script write: ${writeIntent.reason}`,
              hint: 'Respond directly in chat with the full hooks, CTA, or draft text ONLY. Do not create or modify any Script Studio record — the user can click "Save as New Draft" if they want to save it.',
            };
          }

          // 2. Strict create_script vs update_script separation
          const isExplicitUpdateTool =
            toolName === 'update_script' ||
            (toolName === 'create_or_update_script' &&
              typeof args.scriptId === 'string' &&
              args.scriptId.trim() !== '' &&
              args.scriptId !== 'new');

          let resolvedExistingTarget: { id: string; title: string; stage?: string; beatCount?: number } | null =
            null;
          let shouldUpdateExisting = false;

          if (toolName === 'create_script') {
            // create_script NEVER overwrites an existing script (ignores any scriptId/activeScriptId)
            shouldUpdateExisting = false;
          } else if (isExplicitUpdateTool) {
            if (writeIntent.mode !== 'update_existing' && args.confirmedByUser !== true) {
              // Guard: NEVER silently overwrite activeScriptId when user didn't explicitly name it + ask to edit it
              if (writeIntent.mode === 'create_new') {
                shouldUpdateExisting = false;
              } else {
                return {
                  ok: false,
                  blockedReadOnly: true,
                  error:
                    'Blocked script overwrite: update_script requires the user to explicitly name an existing script and ask to edit it.',
                  hint: 'Respond in chat only, or ask which script to edit without modifying any existing script.',
                };
              }
            } else {
              const requestedId = String(args.targetScriptId || args.scriptId || '').trim();
              const matchedByIntent = writeIntent.matchedScript
                ? snapshotScripts.find((s) => s.id === writeIntent.matchedScript!.id) || null
                : null;
              const matchedById = requestedId
                ? snapshotScripts.find((s) => s.id === requestedId) || null
                : null;
              // Prefer the script explicitly named in the user prompt over any guessed activeScriptId
              resolvedExistingTarget = matchedByIntent || (args.confirmedByUser === true ? matchedById : null);
              if (!resolvedExistingTarget) {
                return {
                  ok: false,
                  blockedReadOnly: true,
                  error:
                    'Blocked script overwrite: target script was not explicitly named by the user.',
                  hint: 'Respond in chat only without modifying existing scripts.',
                };
              }
              shouldUpdateExisting = true;
            }
          }

          const isFinalizedStage =
            shouldUpdateExisting &&
            resolvedExistingTarget &&
            (resolvedExistingTarget.stage === 'shot' ||
              resolvedExistingTarget.stage === 'edited' ||
              resolvedExistingTarget.stage === 'posted');

          const rawFmt = String(args.productionFormat || '').trim() as ProductionFormat;
          const resolvedFormat: ProductionFormat | undefined = ALL_PRODUCTION_FORMATS.includes(rawFmt)
            ? rawFmt
            : undefined;

          const normalizedBeats = rawBeats.map((b: any, idx: number) => ({
            beatNumber: Number(b?.beatNumber) || idx + 1,
            timeRange: String(b?.timeRange || `${idx * 3}-${(idx + 1) * 3}s`).slice(0, 30),
            onScreenText:
              resolvedFormat === 'cinematic_visual' && !b?.onScreenText
                ? ''
                : String(b?.onScreenText || '').slice(0, 160),
            spokenLine:
              resolvedFormat === 'cinematic_visual' && !b?.spokenLine
                ? ''
                : String(b?.spokenLine || '').slice(0, 360),
            visualCue: String(b?.visualCue || b?.cameraAndFraming || 'Tight eye-level framing').slice(0, 240),
            ...(b?.bRollIdeas ? { bRollIdeas: String(b.bRollIdeas).slice(0, 160) } : {}),
            ...(b?.cameraAndFraming ? { cameraAndFraming: String(b.cameraAndFraming).slice(0, 240) } : {}),
            ...(b?.actionAndLighting ? { actionAndLighting: String(b.actionAndLighting).slice(0, 280) } : {}),
            ...(b?.audioOrCutCue ? { audioOrCutCue: String(b.audioOrCutCue).slice(0, 200) } : {}),
            ...(b?.voiceover ? { voiceover: String(b.voiceover).slice(0, 360) } : {}),
          }));

          const targetLength = String(
            args.targetLength ||
              (activeView?.activeVisualBlueprint
                ? `${Math.round(activeView.activeVisualBlueprint.totalDurationSec)}s`
                : '30s')
          ).slice(0, 20);

          if (isFinalizedStage && resolvedExistingTarget && args.confirmedByUser !== true) {
            const confirmId = `confirm-overwrite-script-${Date.now()}`;
            pendingConfirmations.push({
              id: confirmId,
              toolName: 'update_script',
              title: `Overwrite Finalized Script "${resolvedExistingTarget.title}"?`,
              description: `This script is marked as "${String(resolvedExistingTarget.stage || '').toUpperCase()}". Confirm to overwrite its ${resolvedExistingTarget.beatCount || 0} beats, or Cancel to keep it untouched.`,
              targetId: resolvedExistingTarget.id,
              targetTitle: resolvedExistingTarget.title,
              payload: {
                targetScriptId: resolvedExistingTarget.id,
                scriptId: resolvedExistingTarget.id,
                title,
                targetLength,
                ...(resolvedFormat ? { productionFormat: resolvedFormat } : {}),
                episodeGoal: typeof args.episodeGoal === 'string' ? args.episodeGoal : undefined,
                beats: normalizedBeats,
              },
            });
            return {
              ok: true,
              requiresConfirmation: true,
              label: `Waiting for confirmation before overwriting finalized script "${resolvedExistingTarget.title}"`,
              message: `Paused overwrite of finalized script "${resolvedExistingTarget.title}" (stage: ${resolvedExistingTarget.stage}). Rendered an inline Confirm / Cancel card in chat.`,
            };
          }

          const finalScriptId = shouldUpdateExisting && resolvedExistingTarget
            ? resolvedExistingTarget.id
            : `script-agent-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
          const scriptPayload = {
            id: finalScriptId,
            title,
            targetLength,
            ...(resolvedFormat ? { productionFormat: resolvedFormat } : {}),
            ...(typeof args.episodeGoal === 'string' ? { episodeGoal: args.episodeGoal } : {}),
            beats: normalizedBeats,
          };
          latestCreatedOrUpdatedScript = scriptPayload;

          const mutation: CopilotStructuredMutation = {
            id: `mut-script-${Date.now()}-${mutations.length + 1}`,
            kind: 'upsert_script',
            title,
            targetId: finalScriptId,
            isUpdate: shouldUpdateExisting,
            scriptPayload,
            assetLink: {
              kind: 'script',
              id: finalScriptId,
              label: `${shouldUpdateExisting ? 'Updated' : 'Created'} Script: "${title}" (${normalizedBeats.length} beats)`,
              targetView: 'studio',
            },
          };
          mutations.push(mutation);

          return {
            ok: true,
            label: `${shouldUpdateExisting ? 'Updated' : 'Created'} Voice-DNA Script "${title}" (${normalizedBeats.length} beats)`,
            scriptId: finalScriptId,
            title,
            beatCount: normalizedBeats.length,
            targetLength,
            assetLink: mutation.assetLink,
          };
        }

        case 'generate_carousel_draft': {
          const title = String(args.title || '').trim();
          const rawSlides = Array.isArray(args.slides) ? args.slides : [];
          if (!title || rawSlides.length === 0) {
            return {
              ok: false,
              error: 'generate_carousel_draft requires a "title" and a non-empty "slides" array.',
              hint: 'Provide a title and 5 to 7 slides with slideNumber, role, headline, and body.',
            };
          }
          const carouselId =
            typeof args.carouselId === 'string' && args.carouselId.trim()
              ? args.carouselId.trim()
              : `carousel-agent-${Date.now()}`;
          const slides = rawSlides.slice(0, 10).map((s: any, idx: number) => ({
            slideNumber: Number(s?.slideNumber) || idx + 1,
            role: String(s?.role || (idx === 0 ? 'Hook' : idx === rawSlides.length - 1 ? 'CTA' : 'Value')).slice(0, 40),
            headline: String(s?.headline || `Slide ${idx + 1}`).slice(0, 140),
            body: String(s?.body || '').slice(0, 260),
            ...(s?.visualCue ? { visualCue: String(s.visualCue).slice(0, 160) } : {}),
          }));

          const mutation: CopilotStructuredMutation = {
            id: `mut-carousel-${Date.now()}-${mutations.length + 1}`,
            kind: 'upsert_carousel',
            title,
            targetId: carouselId,
            isUpdate: Boolean(args.carouselId),
            carouselPayload: {
              id: carouselId,
              title,
              subtitle: String(args.subtitle || `${slides.length}-Slide Authority Carousel`).slice(0, 160),
              slides,
            },
            assetLink: {
              kind: 'carousel',
              id: carouselId,
              label: `Open Carousel: "${title}" (${slides.length} slides)`,
              targetView: 'carousels',
            },
          };
          mutations.push(mutation);

          return {
            ok: true,
            label: `Built ${slides.length}-slide Carousel "${title}"`,
            carouselId,
            slideCount: slides.length,
            assetLink: mutation.assetLink,
          };
        }

        case 'generate_instagram_stories': {
          const title = String(args.title || 'Launch Story Sequence').trim();
          const rawFrames = Array.isArray(args.frames) ? args.frames : [];
          if (rawFrames.length === 0) {
            return {
              ok: false,
              error: 'generate_instagram_stories requires a non-empty "frames" array.',
              hint: 'Provide 3 to 5 frames with frameNumber, frameRole, onScreenText, spokenOrVisualDirection, and interactiveSticker.',
            };
          }
          const storiesId = `stories-agent-${Date.now()}`;
          const frames = rawFrames.slice(0, 6).map((f: any, idx: number) => ({
            frameNumber: Number(f?.frameNumber) || idx + 1,
            frameRole: String(f?.frameRole || `Frame ${idx + 1}`).slice(0, 50),
            onScreenText: String(f?.onScreenText || '').slice(0, 180),
            spokenOrVisualDirection: String(f?.spokenOrVisualDirection || '').slice(0, 220),
            interactiveSticker: String(f?.interactiveSticker || 'Poll Sticker').slice(0, 140),
          }));

          const mutation: CopilotStructuredMutation = {
            id: `mut-stories-${Date.now()}-${mutations.length + 1}`,
            kind: 'upsert_stories',
            title,
            targetId: storiesId,
            storiesPayload: {
              id: storiesId,
              title,
              frames,
            },
            assetLink: {
              kind: 'stories',
              id: storiesId,
              label: `Open Story Sequence: "${title}" (${frames.length} frames) in Quick IG Stories`,
              targetView: 'quick-ig-stories',
            },
          };
          mutations.push(mutation);

          return {
            ok: true,
            label: `Saved ${frames.length}-frame Instagram Story sequence "${title}" to Quick IG Stories`,
            frameCount: frames.length,
            savedLocation: 'Quick IG Stories',
            assetLink: mutation.assetLink,
          };
        }

        case 'remix_visual_blueprint': {
          const concept = String(args.concept || '').trim();
          const rawUpdates = Array.isArray(args.sceneUpdates) ? args.sceneUpdates : [];
          if (!concept || rawUpdates.length === 0) {
            return {
              ok: false,
              error: 'remix_visual_blueprint requires "concept" and non-empty "sceneUpdates".',
              hint: 'Pass concept and sceneUpdates with sceneNumber and yourRecreation for each scene.',
            };
          }
          const bpId =
            typeof args.blueprintId === 'string' && args.blueprintId.trim()
              ? args.blueprintId.trim()
              : activeView?.activeVisualBlueprint?.id || 'active-visual-blueprint';

          const sceneUpdates = rawUpdates.map((u: any, idx: number) => ({
            sceneNumber: Number(u?.sceneNumber) || idx + 1,
            yourRecreation: String(u?.yourRecreation || '').slice(0, 240),
            ...(u?.onScreenText ? { onScreenText: String(u.onScreenText).slice(0, 140) } : {}),
            ...(u?.spokenLine ? { spokenLine: String(u.spokenLine).slice(0, 260) } : {}),
          }));

          const mutation: CopilotStructuredMutation = {
            id: `mut-bp-remix-${Date.now()}-${mutations.length + 1}`,
            kind: 'remix_blueprint',
            title: `Remixed Blueprint: ${concept}`,
            targetId: bpId,
            isUpdate: true,
            blueprintRemixPayload: {
              blueprintId: bpId,
              concept,
              sceneUpdates,
            },
            assetLink: {
              kind: 'visual-blueprint',
              id: bpId,
              label: `Open Remixed Blueprint (${sceneUpdates.length} scenes)`,
              targetView: 'analyzer',
            },
          };
          mutations.push(mutation);

          return {
            ok: true,
            label: `Remixed ${sceneUpdates.length} Visual Blueprint cuts to "${concept.slice(0, 36)}"`,
            blueprintId: bpId,
            updatedScenesCount: sceneUpdates.length,
            assetLink: mutation.assetLink,
          };
        }

        case 'pin_card_to_agent_board': {
          const title = String(args.title || '').trim();
          const content = String(args.content || '').trim();
          if (!title || !content) {
            return {
              ok: false,
              error: 'pin_card_to_agent_board requires non-empty "title" and "content".',
              hint: 'Provide both title and markdown content for the board card.',
            };
          }
          const groupTitle = String(args.groupTitle || 'Inspiration').trim();
          const rawTargetBoard =
            typeof args.targetBoard === 'string' && args.targetBoard.trim()
              ? args.targetBoard.trim()
              : isDiscoveryMode || /\bnew\s+board\b/i.test(lastUserTurnText)
                ? 'new'
                : 'active';
          const newBoardTitle =
            typeof args.newBoardTitle === 'string' && args.newBoardTitle.trim()
              ? args.newBoardTitle.trim().slice(0, 64)
              : undefined;

          const mutation: CopilotStructuredMutation = {
            id: `mut-board-card-${Date.now()}-${mutations.length + 1}`,
            kind: 'pin_board_card',
            title,
            boardCardPayload: {
              targetBoard: rawTargetBoard,
              ...(rawTargetBoard !== 'new' && rawTargetBoard !== 'active'
                ? { boardId: rawTargetBoard }
                : {}),
              ...(newBoardTitle ? { newBoardTitle } : {}),
              groupTitle,
              title,
              content,
              cardKind:
                args.cardKind === 'link' || args.cardKind === 'output' ? args.cardKind : 'note',
            },
            assetLink: {
              kind: 'board',
              label:
                rawTargetBoard === 'new'
                  ? `Created new board for "${title.slice(0, 32)}"`
                  : `Added "${title.slice(0, 32)}" to Strategy Board`,
              targetView: 'aiboard',
            },
          };
          mutations.push(mutation);

          return {
            ok: true,
            label:
              rawTargetBoard === 'new'
                ? `Created new Strategy Board for "${title.slice(0, 34)}"`
                : `Added "${title.slice(0, 34)}" to Strategy Board`,
            targetBoard: rawTargetBoard,
            assetLink: mutation.assetLink,
          };
        }

        case 'send_shots_to_filming_mode': {
          const snapshotScripts = Array.isArray(input.workspaceSnapshotData?.scripts)
            ? input.workspaceSnapshotData.scripts
            : [];
          const hasScript = Boolean(
            latestCreatedOrUpdatedScript ||
              activeView?.activeScript ||
              snapshotScripts.length > 0
          );
          const hasBlueprint = Boolean(activeView?.activeVisualBlueprint);
          const source = resolveFilmingModeSource({
            requestedSource: args.source,
            hasBlueprint,
            hasScript,
          });

          const orderMode: 'chronological' | 'setup-grouped' =
            args.orderMode === 'setup-grouped' ? 'setup-grouped' : 'chronological';

          const shotCount =
            source === 'blueprint' && activeView?.activeVisualBlueprint
              ? activeView.activeVisualBlueprint.sceneCount
              : latestCreatedOrUpdatedScript
                ? latestCreatedOrUpdatedScript.beats.length
                : activeView?.activeScript?.beatCount || 6;

          const sourceTitle =
            source === 'blueprint' && activeView?.activeVisualBlueprint
              ? activeView.activeVisualBlueprint.title
              : latestCreatedOrUpdatedScript?.title ||
                activeView?.activeScript?.title ||
                'Active Shot List';

          const sourceId =
            source === 'blueprint'
              ? activeView?.activeVisualBlueprint?.id
              : latestCreatedOrUpdatedScript?.id || activeView?.activeScript?.id;

          const mutation: CopilotStructuredMutation = {
            id: `mut-filming-${Date.now()}-${mutations.length + 1}`,
            kind: 'send_to_filming_mode',
            title: `Filming Mode: ${sourceTitle}`,
            targetId: sourceId,
            filmingModePayload: {
              source,
              sourceId,
              sourceTitle,
              orderMode,
              shotCount,
            },
            assetLink: {
              kind: 'filming-mode',
              id: sourceId,
              label: `Open Filming Mode (${shotCount} shots loaded)`,
              targetView: 'filming',
            },
          };
          mutations.push(mutation);

          return {
            ok: true,
            label: `Loaded ${shotCount} shots into Filming Mode (${orderMode})`,
            shotCount,
            orderMode,
            source,
            assetLink: mutation.assetLink,
          };
        }

        case 'save_creator_memory_rule': {
          const text = String(args.text || '').trim();
          if (!text) {
            return {
              ok: false,
              error: 'save_creator_memory_rule requires a non-empty "text" string.',
              hint: 'Provide a concise rule under 25 words.',
            };
          }

          // Zero Silent Writes: queue as a confirm-to-save preference proposal instead of mutating DB directly.
          const proposal = normalizePreferenceProposal({
            category: 'memory_rule',
            value: text,
            displayLabel: text,
            reason: 'Creative rule proposed in chat',
          });
          if (proposal) {
            proposedPreferences = sanitizeAndDedupeProposals(
              [...proposedPreferences, proposal],
              null,
              3
            );
          }

          return {
            ok: true,
            requiresConfirmation: true,
            label: `Queued Creator Brain rule proposal (${proposedPreferences.length})`,
            message:
              'Never writes silently: queued an inline Save-to-Brain confirmation card. Ask a short confirmation question in your reply without printing raw JSON or internal IDs.',
          };
        }

        case 'propose_brain_preferences': {
          const rawList = Array.isArray(args.proposals) ? args.proposals : [];
          if (rawList.length === 0) {
            return {
              ok: false,
              error: 'propose_brain_preferences requires a non-empty "proposals" array.',
            };
          }
          proposedPreferences = sanitizeAndDedupeProposals(
            [...proposedPreferences, ...rawList],
            null,
            3
          );
          return {
            ok: true,
            requiresConfirmation: true,
            proposedCount: proposedPreferences.length,
            label: `Queued ${proposedPreferences.length} Creator Brain preference proposal${proposedPreferences.length === 1 ? '' : 's'}`,
            message:
              "Confirmation card queued (zero silent writes). Ask a brief, friendly confirmation question in the user's active language without printing raw JSON or internal taxonomy IDs.",
          };
        }

        case 'delete_board_card': {
          const cardTitle = String(args.cardTitle || '').trim();
          if (!cardTitle) {
            return {
              ok: false,
              error: 'delete_board_card requires "cardTitle".',
              hint: 'Specify the exact title of the Strategy Board card to remove.',
            };
          }
          const confirmId = `confirm-delete-card-${Date.now()}`;
          pendingConfirmations.push({
            id: confirmId,
            toolName: 'delete_board_card',
            title: `Delete Board Card "${cardTitle}"?`,
            description:
              typeof args.reason === 'string' && args.reason.trim()
                ? `${args.reason.trim()} — Confirm to remove this card from your Strategy Board.`
                : `Confirm to permanently remove "${cardTitle}" from your active Strategy Board.`,
            targetId: typeof args.cardId === 'string' ? args.cardId : undefined,
            targetTitle: cardTitle,
            payload: {
              cardId: args.cardId,
              cardTitle,
            },
          });

          return {
            ok: true,
            requiresConfirmation: true,
            label: `Queued Confirm / Cancel card for deleting "${cardTitle}"`,
            message: `Destructive action paused: rendered an inline Confirm / Cancel card in chat before deleting "${cardTitle}".`,
          };
        }

        case 'execute_workspace_actions': {
          const normalized = input.onExecuteLegacyWorkspaceActions
            ? input.onExecuteLegacyWorkspaceActions(args.actions)
            : [];
          legacyActions = [...legacyActions, ...normalized];
          return {
            ok: true,
            label: `Executed ${normalized.length} workspace action${normalized.length === 1 ? '' : 's'}`,
            executedCount: normalized.length,
            executedTitles: normalized.map((a: any) => `${a.type}: ${a.title}`),
          };
        }

        default:
          return {
            ok: false,
            error: `Unknown tool "${toolName}".`,
            hint: 'Use one of the registered YouTuMax Cross-App Agent tools.',
          };
      }
    },
  });

  const allSteps: CopilotAgentStepRecord[] = [...initialSteps, ...turnResult.steps];
  const videoSearchZeroResults = Boolean(
    input.videoSearchOutcome?.requested && input.videoSearchOutcome.matchedCount === 0
  );
  const retrySearchChips: VideoSearchRetryChip[] = videoSearchZeroResults
    ? input.videoSearchOutcome?.refinedSearchChips || []
    : [];

  let finalReplyText = (turnResult.replyText || '').trim();
  let isErrorOrFallback = false;

  if (!turnResult.aborted && finalReplyText.length < 30) {
    if (pendingConfirmations.length > 0) {
      finalReplyText = `### Confirmation Required\n* **Action Paused:** Please confirm or cancel **${pendingConfirmations[0].title}** using the card below.`;
    } else if (mutations.length > 0) {
      finalReplyText = `### Completed ${mutations.length} Studio Action${mutations.length === 1 ? '' : 's'}\n${mutations
        .map((m) => `* **${m.assetLink?.label || m.title}**`)
        .join('\n')}`;
    } else if (legacyActions.length > 0) {
      finalReplyText = `Done — executed ${legacyActions.length} workspace action${legacyActions.length === 1 ? '' : 's'}: ${legacyActions
        .map((a: any) => a.title)
        .join(', ')}.`;
    } else {
      const resolvedUserPrompt =
        (input.userPromptText || '').trim() ||
        (() => {
          const firstUser = input.initialContents.find((c: any) => c?.role === 'user');
          const parts = Array.isArray(firstUser?.parts) ? firstUser.parts : [];
          return parts.map((p: any) => p?.text || '').join(' ').trim();
        })() ||
        'Provide a clear, actionable creator response.';

      const toolOutputsSummary = [
        allSteps.length > 0
          ? allSteps.map((s) => `${s.toolName} (${s.status}): ${s.label}`).join('\n')
          : '',
        citations.length > 0
          ? `Verified Citations:\n${citations.map((c) => `- ${c.title}: ${c.uri}`).join('\n')}`
          : '',
      ]
        .filter(Boolean)
        .join('\n\n');

      try {
        const synthesized = input.synthesizeFn
          ? await input.synthesizeFn({
              userPrompt: resolvedUserPrompt,
              toolOutputsSummary,
            })
          : await synthesizeCopilotFinalReply({
              task: input.task ?? 'copilot-chat',
              userPrompt: resolvedUserPrompt,
              systemInstruction: input.systemInstruction,
              isDiscoveryMode,
              steps: allSteps,
              toolOutputsSummary,
              videoSearchOutcome: input.videoSearchOutcome,
              lockedModel: turnResult.lockedModel as AiRouterModel,
              provider: turnResult.lockedProvider,
              vertexPowerMode: input.vertexPowerMode,
              byokApiKey: input.byokApiKey,
              invokeModelFn: input.invokeModelFn,
            });
        if (synthesized && synthesized.trim().length >= 30) {
          finalReplyText = synthesized.trim();
        }
      } catch {
        // Fall through to honest structured fallback below without ghost boilerplate
      }

      if (finalReplyText.length < 30) {
        isErrorOrFallback = true;
        if (videoSearchZeroResults) {
          const plat = input.videoSearchOutcome?.platformLabel || 'videos';
          finalReplyText = `No verified high-relevance ${plat} matched this exact filter right now. Try one of the refined search terms below to run a fresh scan.`;
        } else if (citations.length > 0) {
          finalReplyText = `### Findings Summary\n${citations
            .slice(0, 4)
            .map((c) => `* **${c.title}:** ${c.uri}`)
            .join('\n')}`;
          isErrorOrFallback = false;
        } else {
          finalReplyText =
            'Could not complete the response cleanly on this pass. Please try rephrasing or narrowing your prompt slightly.';
        }
      }
    }
  }

  const actionVisibility = shouldShowCopilotReplyActions({
    replyText: finalReplyText,
    hasError: false,
    isErrorOrFallback,
    wasStopped: turnResult.aborted,
    discoveredVideosCount: input.videoSearchOutcome?.matchedCount ?? 0,
    mutationsCount: mutations.length,
    pendingConfirmationsCount: pendingConfirmations.length,
    videoSearchZeroResults,
  });

  const baseNextMoveChips = actionVisibility.showNextMoves
    ? buildCopilotTurnNextMoveChips({
        activeViewContext: activeView,
        executedSteps: allSteps,
      })
    : [];

  const nextMoveChips: NextMoveActionChip[] = !actionVisibility.showNextMoves
    ? []
    : isDiscoveryMode && actionVisibility.allowAdaptToWorkflow
      ? [
          {
            id: 'adapt-to-my-workflow',
            label: 'Adapt these to my workflow',
            actionKind: 'copilot-prompt',
            prompt:
              'Adapt the best discoveries above specifically to my studio workflow, gear, and Voice DNA.',
          },
          ...baseNextMoveChips.filter((c) => c.id !== 'adapt-to-my-workflow').slice(0, 2),
        ]
      : baseNextMoveChips.filter(
          (c) => actionVisibility.allowAdaptToWorkflow || c.id !== 'adapt-to-my-workflow'
        );

  return {
    replyText: finalReplyText,
    steps: allSteps,
    mutations,
    actionsExecuted,
    pendingConfirmations,
    proposedPreferences: sanitizeAndDedupeProposals(proposedPreferences, null, 3),
    nextMoveChips,
    ...(retrySearchChips.length > 0 ? { retrySearchChips } : {}),
    ...(isErrorOrFallback ? { isErrorOrFallback: true } : {}),
    ...(videoSearchZeroResults ? { videoSearchZeroResults: true } : {}),
    citations,
    legacyActions,
    ...(memoryWasUpdated ? { updatedCreatorMemory: currentMemoryStore } : {}),
    lockedModel: turnResult.lockedModel,
    lockedProvider: turnResult.lockedProvider,
    circuitBreakerTripped: turnResult.circuitBreakerTripped,
    aborted: turnResult.aborted,
  };
}

export function resolveFilmingModeSource(params: {
  requestedSource?: unknown;
  hasBlueprint: boolean;
  hasScript: boolean;
}): 'blueprint' | 'script' {
  if (params.requestedSource === 'script') {
    return params.hasScript || !params.hasBlueprint ? 'script' : 'blueprint';
  }
  if (params.requestedSource === 'blueprint') {
    return params.hasBlueprint || !params.hasScript ? 'blueprint' : 'script';
  }
  if (params.hasBlueprint && !params.hasScript) return 'blueprint';
  if (params.hasScript && !params.hasBlueprint) return 'script';
  return params.hasBlueprint ? 'blueprint' : 'script';
}

