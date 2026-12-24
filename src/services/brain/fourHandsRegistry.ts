import crypto from 'node:crypto';
import { Type, type FunctionDeclaration } from '@google/genai';
import type { SupabaseClient } from '@supabase/supabase-js';
import {
  analyzeReelWithAi,
  ensureReelTranscript,
  extractExactInstagramShortcode,
  getSupabaseAdminClient,
  listUserVaultShortcodes,
  removeUserVaultReel,
  runUniversalReelSearch,
  saveUserVaultReel,
  trackUserChannel,
  untrackUserChannel,
  type ReelsFeedSortBy,
} from '../reelsDatabaseService.ts';
import {
  cancelVaultAutoAnalysis,
  enqueueVaultAutoAnalysis,
} from '../../../server/vaultAutoAnalysisService.ts';
import { serveVideoRadarV2Feed } from '../radar/radarFeedRanker.ts';
import {
  getRadarTasteProfile,
  recordRadarFeedback,
  recomputeTasteProfile,
} from '../radar/radarTasteService.ts';
import { normalizeVideoRadarScope } from '../radar/dnaRadarPlanner.ts';
import { normalizeVideoRadarFormat } from '../../utils/videoRadarFormats.ts';
import {
  insertTimelineItemForUser,
  listTimelineItemsForUser,
  normalizeTimelineItemType,
  normalizeTimelineStatus,
  normalizeTimelineTabName,
  type TimelineItemRow,
} from '../../routes/timelineItemsRoutes.ts';
import {
  normalizeBoardId,
  normalizeBoardItemResponse,
  normalizeBoardItemUuid,
  normalizeBoardProfileId,
  normalizeItemType as normalizeBoardItemType,
  sanitizeFiniteCoord,
} from '../../routes/boardItemsRoutes.ts';
import {
  getStudioRecordPayload,
  listStudioRecordsByCollections,
  upsertStudioRecord,
} from '../../db/studioSyncRepo.ts';
import { matchSfxForCues } from '../../../server/sfxService.ts';
import { rankHookBankForBrief } from '../../../server/hookBankRankService.ts';
import {
  deleteImageNoteService,
  listImageNotesService,
  updateImageNoteService,
} from '../../../server/imageNotesService.ts';
import { retrieveViralPatternContext } from '../../../server/viralPatternRetriever.ts';
import { invalidateBrainCache } from '../../../server/creatorBrain.ts';
import {
  normalizePreferenceProposal,
  type BrainPreferenceProposal,
} from '../../../server/brainPreferences.ts';
import { executeIsolatedGoogleSearchGrounding } from '../aiRouter.ts';
import { searchVaultHooks } from '../../data/vaultHookBank.ts';
import { classifyScriptWriteIntent } from '../../utils/agentWriteGuard.ts';
import {
  detectPulseOutlierInsight,
  type CopilotActiveViewContext,
  type CopilotPendingConfirmation,
} from '../../utils/copilotAgentUtils.ts';
import {
  normalizeUniversalSearchScope,
  type UniversalSearchScope,
} from '../../utils/universalSearchUtils.ts';
import type {
  AgentUiCommand,
  EcosystemDomainEvent,
  EcosystemDomainEventPayload,
} from '../../utils/ecosystemBus.ts';
import type { CopilotStructuredMutation } from '../copilotCrossAppAgent.ts';
import type { CreatorMemoryStore } from '../../utils/creatorMemoryUtils.ts';
import type { ProductionFormat, ScriptBlueprint } from '../../types/script.ts';
import { ALL_PRODUCTION_FORMATS } from '../../utils/productionFormatUtils.ts';

import {
  listActiveEpisodicMemories,
  type AgentLedgerMutationInput,
} from './agentMemoryService.ts';
import { distillAndPersistPerformanceRules } from './performanceLearningService.ts';
import { buildProjectFromSeed } from '../../components/visual-studio/visualStudioStorage.ts';
import type {
  TastePackId,
  VisualAspectRatio,
  VisualKitSummary,
  VisualLayoutMode,
  VisualProjectState,
  VisualStudioSeedSlide,
} from '../../components/visual-studio/types.ts';
import { analyzeBrandPresence } from '../../../server/onboardingBrandAnalysis.ts';
import { enqueueNicheLearningJob } from '../../../server/nicheLearner.ts';

const BOOTSTRAP_COOLDOWN_MS = 24 * 60 * 60 * 1000;
const liveBootstrapCooldownMap = new Map<string, number>();

export function resetBootstrapCooldownForTests(): void {
  liveBootstrapCooldownMap.clear();
}

export const FOUR_HANDS_TOOL_NAMES = [
  'radar_search_and_filter',
  'reel_deep_inspect',
  'vault_manage',
  'channels_manage',
  'sfx_match_and_search',
  'hooks_rank_and_adapt',
  'studio_workspace_manage',
  'studio_multiformat_draft',
  'board_manage',
  'timeline_manage',
  'image_notes_manage',
  'creator_intelligence_read',
  'radar_taste_calibrate',
  'niche_and_onboarding_engine',
  'memory_and_preferences',
  'ui_pilot_command',
] as const;

export type FourHandsToolName = (typeof FOUR_HANDS_TOOL_NAMES)[number];

export const FOUR_HANDS_TOOL_NAME_SET = new Set<string>(FOUR_HANDS_TOOL_NAMES);

export const DISCOVERY_FOUR_HANDS_TOOL_NAMES: readonly FourHandsToolName[] = [
  'radar_search_and_filter',
  'reel_deep_inspect',
  'hooks_rank_and_adapt',
  'creator_intelligence_read',
  'ui_pilot_command',
] as const;

export const ADVANCED_ONLY_FOUR_HANDS_TOOL_NAMES: readonly FourHandsToolName[] = [
  'channels_manage',
  'studio_multiformat_draft',
  'board_manage',
] as const;

const ADVANCED_ONLY_FOUR_HANDS_TOOL_SET = new Set<string>(ADVANCED_ONLY_FOUR_HANDS_TOOL_NAMES);
const DISCOVERY_FOUR_HANDS_TOOL_SET = new Set<string>(DISCOVERY_FOUR_HANDS_TOOL_NAMES);

export const CORE_LOOP_FOUR_HANDS_TOOL_NAMES: readonly FourHandsToolName[] =
  FOUR_HANDS_TOOL_NAMES.filter((name) => !ADVANCED_ONLY_FOUR_HANDS_TOOL_SET.has(name));

/**
 * Returns the exact Four-Hands FunctionDeclaration subset for the active workspace mode:
 * - Discovery mode: 5 read/pilot tools
 * - Core Loop mode (`advancedMode === false`): 13 Discover -> Vault -> Script -> Shoot + Onboarding tools
 * - Advanced Studios mode (`advancedMode === true`): all 16 tools
 */
export function getFourHandsToolDeclarations(options?: {
  advancedMode?: boolean;
  isDiscoveryMode?: boolean;
}): FunctionDeclaration[] {
  if (options?.isDiscoveryMode) {
    return FOUR_HANDS_TOOL_DECLARATIONS.filter((t) =>
      DISCOVERY_FOUR_HANDS_TOOL_SET.has(String(t.name || ''))
    );
  }
  if (options?.advancedMode === false) {
    return FOUR_HANDS_TOOL_DECLARATIONS.filter(
      (t) => !ADVANCED_ONLY_FOUR_HANDS_TOOL_SET.has(String(t.name || ''))
    );
  }
  return FOUR_HANDS_TOOL_DECLARATIONS;
}

export interface FourHandsActionReceipt {
  id: string;
  toolName: FourHandsToolName;
  label: string;
  detail?: string;
  targetView: 'aiboard' | 'home' | 'studio' | 'visual-studio' | 'radar' | 'vault' | 'sounds';
  subTarget?: 'sfx' | 'lab';
  tabName?: string;
  groupName?: string;
  itemId?: string;
  shortcode?: string;
  searchQuery?: string;
  cached?: boolean;
  domainEvent: EcosystemDomainEvent | null;
  createdItem?: Record<string, unknown>;
  scriptBlueprint?: ScriptBlueprint;
  visualProject?: Record<string, unknown>;
  foundReels?: Array<{
    shortcode: string;
    title: string;
    creator_handle: string;
    views: number | null;
    outlier_score: number | null;
    thumb_url?: string | null;
  }>;
  undoMeta?: {
    kind: string;
    entityId?: string;
    previousPayload?: Record<string, unknown> | null;
  };
}

export interface FourHandsExecutionDeps {
  serveVideoRadarV2Feed?: typeof serveVideoRadarV2Feed;
  runUniversalReelSearch?: typeof runUniversalReelSearch;
  ensureReelTranscript?: typeof ensureReelTranscript;
  analyzeReelWithAi?: typeof analyzeReelWithAi;
  listUserVaultShortcodes?: typeof listUserVaultShortcodes;
  saveUserVaultReel?: typeof saveUserVaultReel;
  removeUserVaultReel?: typeof removeUserVaultReel;
  trackUserChannel?: typeof trackUserChannel;
  untrackUserChannel?: typeof untrackUserChannel;
  matchSfxForCues?: typeof matchSfxForCues;
  rankHookBankForBrief?: typeof rankHookBankForBrief;
  listStudioRecordsByCollections?: typeof listStudioRecordsByCollections;
  getStudioRecordPayload?: typeof getStudioRecordPayload;
  upsertStudioRecord?: typeof upsertStudioRecord;
  listTimelineItemsForUser?: typeof listTimelineItemsForUser;
  insertTimelineItemForUser?: typeof insertTimelineItemForUser;
  listImageNotesService?: typeof listImageNotesService;
  updateImageNoteService?: typeof updateImageNoteService;
  deleteImageNoteService?: typeof deleteImageNoteService;
  getRadarTasteProfile?: typeof getRadarTasteProfile;
  recordRadarFeedback?: typeof recordRadarFeedback;
  recomputeTasteProfile?: typeof recomputeTasteProfile;
  retrieveViralPatternContext?: typeof retrieveViralPatternContext;
  executeIsolatedGoogleSearchGrounding?: typeof executeIsolatedGoogleSearchGrounding;
  invalidateBrainCache?: typeof invalidateBrainCache;
  analyzeBrandPresence?: typeof analyzeBrandPresence;
  enqueueNicheLearningJob?: typeof enqueueNicheLearningJob;
  listActiveEpisodicMemories?: typeof listActiveEpisodicMemories;
  distillAndPersistPerformanceRules?: typeof distillAndPersistPerformanceRules;
  queryAudioTracks?: (params: {
    q?: string;
    limit?: number;
    supabase?: SupabaseClient | null;
  }) => Promise<Array<Record<string, any>>>;
  nowIso?: () => string;
}

export interface FourHandsExecutionContext {
  /** Strictly server-verified actor id from resolveBrainRequestIdentity — NEVER from LLM args. */
  userId: string;
  /** Strictly server-verified profile id (defaults to 'default') — NEVER from LLM args. */
  profileId: string;
  /** True when user is a signed-in Supabase/Firebase user rather than an anonymous guest. */
  isAuthenticated?: boolean;
  /** Raw user prompt text for script write-intent safety checks. */
  userPromptText: string;
  /** Optional creator niche/DNA context for search & ranking tools. */
  niche?: string;
  dnaEnvelopeBlock?: string;
  activeViewContext?: CopilotActiveViewContext | null;
  workspaceSnapshotData?: Record<string, any> | null;
  visualKit?: VisualKitSummary | null;
  creatorMemoryStore?: CreatorMemoryStore | null;
  confirmedActionIds?: Set<string>;
  supabase?: SupabaseClient | null;
  onDomainEvent?: (event: EcosystemDomainEventPayload) => void;
  onUiCommand?: (command: AgentUiCommand) => void;
  deps?: FourHandsExecutionDeps;
}

export interface FourHandsToolExecutionResult {
  toolName: FourHandsToolName;
  ok: boolean;
  response: Record<string, unknown>;
  receipt?: FourHandsActionReceipt;
  structuredMutation?: CopilotStructuredMutation;
  pendingConfirmation?: CopilotPendingConfirmation;
  preferenceProposal?: BrainPreferenceProposal;
  clientAction?: Record<string, unknown>;
  domainEvents?: EcosystemDomainEventPayload[];
  uiCommands?: AgentUiCommand[];
  webSources?: Array<{ title: string; uri: string }>;
  /** Server-side undo ledger entries produced by this tool execution (recorded under one batch_id per turn). */
  ledgerMutations?: AgentLedgerMutationInput[];
}

/**
 * Exactly 16 lean, orthogonal, server-authoritative Four-Hands tool declarations.
 * Every tool scopes writes/reads strictly to the server-verified (userId, profileId).
 */
export const FOUR_HANDS_TOOL_DECLARATIONS: FunctionDeclaration[] = [
  {
    name: 'radar_search_and_filter',
    description:
      'Searches the warm VideoRadar V2 pool with strict minViews, videoFormat, scope, and sortOrder filters (<350ms, 0 ScrapeCreators credits by default). Set allowLiveFallback=true ONLY if warm pool has 0 matches and the user explicitly asks to discover fresh external reels.',
    parameters: {
      type: Type.OBJECT,
      properties: {
        query: { type: Type.STRING, description: 'Optional topic, niche keyword, or @handle.' },
        scope: {
          type: Type.STRING,
          description: 'Pool scope: "for_you" (default), "adjacent", "all", "tracked", or "trending".',
        },
        minViews: {
          type: Type.NUMBER,
          description: 'Strict minimum view threshold (e.g., 10000, 25000, 100000, 500000).',
        },
        videoFormat: {
          type: Type.STRING,
          description:
            'Strict video format filter: "all", "talking_head", "cinematic_broll", "voiceover_broll", "pov_day_in_life", "before_after", "tutorial_breakdown", "storytelling_minidoc", "split_screen_comparison", "listicle_tips", or "skit_character".',
        },
        sortOrder: {
          type: Type.STRING,
          description: 'Sort order: "fresh_mix", "views", "outlier_score", "posted_at", or "engagement_rate".',
        },
        unseenOnly: { type: Type.BOOLEAN, description: 'Prefer unseen reels when true.' },
        tasteWeighted: { type: Type.BOOLEAN, description: 'Apply user Radar Taste DNA weights (default true).' },
        allowLiveFallback: {
          type: Type.BOOLEAN,
          description: 'Allow at most 1 bounded live discovery fetch if warm pool returns 0 matches (default false).',
        },
        limit: { type: Type.NUMBER, description: 'Max reels to return (1-12, default 6).' },
      },
    },
  },
  {
    name: 'reel_deep_inspect',
    description:
      'Cache-first inspection of an Instagram Reel by shortcode or URL. Returns cached transcript and/or 6-part viral breakdown from global_reels.',
    parameters: {
      type: Type.OBJECT,
      properties: {
        shortcodeOrUrl: { type: Type.STRING, description: 'Instagram Reel shortcode or URL.' },
        mode: {
          type: Type.STRING,
          description: '"transcript_only" for fast transcript lookup, or "full_breakdown" for full tactical analysis.',
        },
      },
      required: ['shortcodeOrUrl'],
    },
  },
  {
    name: 'vault_manage',
    description:
      'Reads or manages the signed-in user’s private saved Reel Vault (user_vault_reels) including pre-computed dna_adapt_prep_json blueprints (zero real-time video analysis). Actions: "list" (Auto-Read), "get_prep" (Auto-Read pre-analyzed adaptation blueprint), "save" (Auto-Write), or "remove" (Confirm required unless confirmed=true).',
    parameters: {
      type: Type.OBJECT,
      properties: {
        action: { type: Type.STRING, description: '"list", "get_prep", "save", or "remove".' },
        shortcode: { type: Type.STRING, description: 'Reel shortcode for get_prep/save/remove.' },
        query: { type: Type.STRING, description: 'Optional filter keyword for list.' },
        limit: { type: Type.NUMBER, description: 'Max saved reels to return (default 12).' },
        confirmed: { type: Type.BOOLEAN, description: 'Set true only after user explicitly confirms removal.' },
      },
      required: ['action'],
    },
  },
  {
    name: 'channels_manage',
    description:
      'Lists tracked competitor channels & outlier reels, or tracks/untracks a creator handle. "list"/"outliers" (Auto-Read), "track" (Auto-Write), "untrack" (Confirm).',
    parameters: {
      type: Type.OBJECT,
      properties: {
        action: { type: Type.STRING, description: '"list", "outliers", "track", or "untrack".' },
        handle: { type: Type.STRING, description: 'Instagram creator handle (with or without @).' },
        limit: { type: Type.NUMBER, description: 'Max channels or outlier reels to return (default 10).' },
        confirmed: { type: Type.BOOLEAN, description: 'Set true only after user confirms untrack.' },
      },
      required: ['action'],
    },
  },
  {
    name: 'sfx_match_and_search',
    description:
      'Fast zero-LLM audio & SFX search across R2-backed sfx_library AND Sounds global_audio_tracks (<250ms). When attachToScriptId is passed, persists matched audioDirection, beat-level audioOrCutCue, and sfxCueIds directly onto the target script in studio_records (100% Undoable).',
    parameters: {
      type: Type.OBJECT,
      properties: {
        cues: {
          type: Type.ARRAY,
          items: { type: Type.STRING },
          description: 'List of beat/edit sound cues (e.g. ["camera shutter", "riser before reveal", "punchy whoosh"]).',
        },
        query: { type: Type.STRING, description: 'Single keyword, track vibe, or mood query if cues array is omitted.' },
        category: { type: Type.STRING, description: 'Optional SFX category filter.' },
        limitPerCue: { type: Type.NUMBER, description: 'Matches per cue (1-4, default 2).' },
        attachToScriptId: {
          type: Type.STRING,
          description: 'Optional script ID to persist matched SFX cues & audioDirection onto.',
        },
      },
    },
  },
  {
    name: 'hooks_rank_and_adapt',
    description:
      'Searches the curated Vault Hook Bank and optionally ranks the strongest hooks for a creator brief or topic.',
    parameters: {
      type: Type.OBJECT,
      properties: {
        topic: { type: Type.STRING, description: 'Video topic, angle, or creator brief.' },
        category: { type: Type.STRING, description: 'Optional hook category filter.' },
        searchQuery: { type: Type.STRING, description: 'Optional keyword query.' },
        limit: { type: Type.NUMBER, description: 'Max hooks to return (default 6).' },
      },
      required: ['topic'],
    },
  },
  {
    name: 'studio_workspace_manage',
    description:
      'Reads, creates, or updates Script Studio scripts, visual blueprints, and Quick Notes. Supports full beats, shot cues, imageNoteIds, beat-level sfxCueIds, and sendToFilmingMode=true. Automatically enforces write-intent and shot/edited/posted overwrite protection.',
    parameters: {
      type: Type.OBJECT,
      properties: {
        action: { type: Type.STRING, description: '"list", "read", "create", or "update".' },
        entityType: {
          type: Type.STRING,
          description: '"script" (default), "blueprint" (read/list), or "note" (Quick Notes).',
        },
        id: { type: Type.STRING, description: 'Record ID for read or update.' },
        query: { type: Type.STRING, description: 'Optional title/keyword filter for list.' },
        title: { type: Type.STRING, description: 'Script or Quick Note title.' },
        content: { type: Type.STRING, description: 'Note body text when entityType="note".' },
        targetLength: { type: Type.STRING, description: 'e.g. "45s" or "60s".' },
        episodeGoal: { type: Type.STRING, description: 'Single clear viewer takeaway or CTA goal.' },
        productionFormat: { type: Type.STRING, description: 'One of the supported production formats.' },
        audioDirection: { type: Type.STRING, description: 'Music, pacing, and SFX direction.' },
        imageNoteIds: {
          type: Type.ARRAY,
          items: { type: Type.STRING },
          description: 'Optional user_image_notes IDs linked to this script.',
        },
        sendToFilmingMode: {
          type: Type.BOOLEAN,
          description: 'When true, immediately opens this script in Studio Filming Mode.',
        },
        beats: {
          type: Type.ARRAY,
          items: {
            type: Type.OBJECT,
            properties: {
              beatNumber: { type: Type.NUMBER },
              timeRange: { type: Type.STRING },
              onScreenText: { type: Type.STRING },
              spokenLine: { type: Type.STRING },
              visualCue: { type: Type.STRING },
              bRollIdeas: { type: Type.STRING },
              cameraAndFraming: { type: Type.STRING },
              actionAndLighting: { type: Type.STRING },
              audioOrCutCue: { type: Type.STRING },
              sfxCueIds: { type: Type.ARRAY, items: { type: Type.STRING } },
            },
          },
          description: 'Structured script beats.',
        },
        confirmed: {
          type: Type.BOOLEAN,
          description: 'Set true only when user explicitly confirmed overwriting a shot/edited/posted script.',
        },
      },
      required: ['action'],
    },
  },
  {
    name: 'studio_multiformat_draft',
    description:
      'Drafts structured Visual Story Studio decks ("visual_story" / "visual_studio"), Carousels ("carousel"), IG Story sequences ("stories"), or Visual Blueprint remixes ("blueprint_remix") directly into Studio. Automatically inherits Creator DNA Visual Kit colors & fonts and supports 1-tap Undo.',
    parameters: {
      type: Type.OBJECT,
      properties: {
        format: {
          type: Type.STRING,
          description: '"visual_story", "visual_studio", "carousel", "stories", or "blueprint_remix".',
        },
        title: { type: Type.STRING, description: 'Asset or Visual Deck title.' },
        subtitle: { type: Type.STRING, description: 'Optional carousel subtitle or remix concept.' },
        aspectRatio: {
          type: Type.STRING,
          description: 'For visual_story/visual_studio: "9:16", "4:5", or "1:1" (defaults to Creator DNA Visual Kit).',
        },
        tastePack: {
          type: Type.STRING,
          description:
            'Optional taste pack preset: "brand-kit", "night-cinema", "raw-documentary", "clean-tech", "sport-performance", "editorial-magazine", "warm-minimalist".',
        },
        linkedScriptId: { type: Type.STRING, description: 'Optional linked Script ID for visual_story teaser decks.' },
        projectId: { type: Type.STRING, description: 'Optional existing Visual Studio project ID to update.' },
        blueprintId: { type: Type.STRING, description: 'Existing blueprint ID for blueprint_remix.' },
        slides: {
          type: Type.ARRAY,
          items: {
            type: Type.OBJECT,
            properties: {
              slideNumber: { type: Type.NUMBER },
              role: { type: Type.STRING },
              eyebrow: { type: Type.STRING },
              headline: { type: Type.STRING },
              subheadline: { type: Type.STRING },
              body: { type: Type.STRING },
              visualCue: { type: Type.STRING },
              layoutPreset: { type: Type.STRING, description: '"single", "split", "contact3", or "polaroid".' },
              moodNote: { type: Type.STRING },
              cta: { type: Type.STRING },
            },
          },
        },
        frames: {
          type: Type.ARRAY,
          items: {
            type: Type.OBJECT,
            properties: {
              frameNumber: { type: Type.NUMBER },
              frameRole: { type: Type.STRING },
              onScreenText: { type: Type.STRING },
              spokenOrVisualDirection: { type: Type.STRING },
              interactiveSticker: { type: Type.STRING },
            },
          },
        },
        sceneUpdates: {
          type: Type.ARRAY,
          items: {
            type: Type.OBJECT,
            properties: {
              sceneNumber: { type: Type.NUMBER },
              yourRecreation: { type: Type.STRING },
              onScreenText: { type: Type.STRING },
              spokenLine: { type: Type.STRING },
            },
          },
        },
      },
      required: ['format', 'title'],
    },
  },
  {
    name: 'board_manage',
    description:
      'Reads or mutates Strategy Board cards in strategy_board_items (profile-scoped). Actions: "list" (Auto-Read), "pin"/"group"/"move" (Auto-Write), "delete" (Confirm).',
    parameters: {
      type: Type.OBJECT,
      properties: {
        action: { type: Type.STRING, description: '"list", "pin", "group", "move", or "delete".' },
        boardId: { type: Type.STRING, description: 'Board ID (defaults to "default-board").' },
        itemId: { type: Type.STRING, description: 'Card ID for group/move/delete.' },
        itemType: { type: Type.STRING, description: '"reel", "breakdown", "script", or "note".' },
        title: { type: Type.STRING, description: 'Card title for pin.' },
        body: { type: Type.STRING, description: 'Card summary/notes body.' },
        groupName: { type: Type.STRING, description: 'Group/section label (e.g. "Hooks", "Campaign").' },
        refShortcode: { type: Type.STRING, description: 'Optional reel shortcode reference.' },
        posX: { type: Type.NUMBER, description: 'Canvas X coordinate.' },
        posY: { type: Type.NUMBER, description: 'Canvas Y coordinate.' },
        confirmed: { type: Type.BOOLEAN, description: 'Set true only after user confirms deletion.' },
      },
      required: ['action'],
    },
  },
  {
    name: 'timeline_manage',
    description:
      'Reads or mutates the creator’s Timeline & Content Schedule in timeline_items (profile-scoped). Actions: "list" (Auto-Read), "add"/"schedule"/"move" (Auto-Write), "delete" (Confirm).',
    parameters: {
      type: Type.OBJECT,
      properties: {
        action: { type: Type.STRING, description: '"list", "add", "schedule", "move", or "delete".' },
        itemId: { type: Type.STRING, description: 'Timeline item ID for schedule/move/delete.' },
        tabName: { type: Type.STRING, description: 'Timeline tab (e.g. "Upcoming", "Filming", "Next Week").' },
        itemType: { type: Type.STRING, description: '"reel", "transcript", "script", "task", or "note".' },
        title: { type: Type.STRING, description: 'Timeline item title.' },
        notes: { type: Type.STRING, description: 'Optional scheduling notes.' },
        scheduledDate: { type: Type.STRING, description: 'Optional ISO date (YYYY-MM-DD).' },
        refShortcode: { type: Type.STRING, description: 'Optional reel shortcode.' },
        status: { type: Type.STRING, description: '"active", "done", or "archived".' },
        confirmed: { type: Type.BOOLEAN, description: 'Set true only after user confirms deletion.' },
      },
      required: ['action'],
    },
  },
  {
    name: 'image_notes_manage',
    description:
      'Reads, updates/attaches, or deletes visual Image Notes in user_image_notes (profile-scoped). Actions: "list" (Auto-Read), "attach"/"update" (Auto-Write), "delete" (Confirm).',
    parameters: {
      type: Type.OBJECT,
      properties: {
        action: { type: Type.STRING, description: '"list", "attach", "update", or "delete".' },
        noteId: { type: Type.STRING, description: 'Image note UUID for attach/update/delete.' },
        targetType: { type: Type.STRING, description: '"standalone", "script", "storyboard", or "idea".' },
        targetId: { type: Type.STRING, description: 'Target script/storyboard ID when attaching.' },
        targetLabel: { type: Type.STRING, description: 'Human-readable target title.' },
        noteText: { type: Type.STRING, description: 'Updated visual note caption/annotation.' },
        tags: { type: Type.ARRAY, items: { type: Type.STRING }, description: 'Optional tags.' },
        confirmed: { type: Type.BOOLEAN, description: 'Set true only after user confirms deletion.' },
      },
      required: ['action'],
    },
  },
  {
    name: 'creator_intelligence_read',
    description:
      'Reads cross-app creator intelligence in parallel: Radar Taste DNA, Niche Playbook & Viral Patterns, Production Pipeline counts, Instagram Pulse metrics, and optional live web search.',
    parameters: {
      type: Type.OBJECT,
      properties: {
        includeTaste: { type: Type.BOOLEAN, description: 'Include user_radar_taste summary (default true).' },
        includePlaybook: { type: Type.BOOLEAN, description: 'Include niche playbook & viral patterns (default true).' },
        includePipeline: { type: Type.BOOLEAN, description: 'Include Studio pipeline counts (default true).' },
        includePulse: { type: Type.BOOLEAN, description: 'Include Instagram Pulse metrics (default true).' },
        topic: { type: Type.STRING, description: 'Optional topic to query viral patterns against.' },
        liveWebQuery: {
          type: Type.STRING,
          description: 'Optional live Google Search query ONLY when current external facts/trends are needed.',
        },
      },
    },
  },
  {
    name: 'radar_taste_calibrate',
    description:
      'Calibrates the user’s VideoRadar Taste DNA (user_radar_taste) from natural language preferences (e.g. more cinematic B-Roll, fewer talking heads) and refreshes Brain context cache.',
    parameters: {
      type: Type.OBJECT,
      properties: {
        signal: {
          type: Type.STRING,
          description: '"more_like_this", "less_like_this", "save", or "hide".',
        },
        format: { type: Type.STRING, description: 'Preferred or avoided video format (e.g. "broll_cinematic").' },
        style: { type: Type.STRING, description: 'Optional editing style or pacing.' },
        topic: { type: Type.STRING, description: 'Optional topic or cluster keyword.' },
        shortcode: { type: Type.STRING, description: 'Optional reference reel shortcode.' },
      },
      required: ['signal'],
    },
  },
  {
    name: 'niche_and_onboarding_engine',
    description:
      'Checks background Niche Learning job progress (action="status", Auto-Read) OR launches the First-60-Seconds Starter War Room / Onboarding Autopilot (action="bootstrap_workspace"): warm-DB-first seeding of top 3 niche reels to Vault, "First 3 Video Ideas" cluster to Strategy Board, and "Shoot #1 Tonight" to Timeline in one undoable batch. Live handle scraping requires an authenticated user, explicit confirmation, and respects a 24h cooldown.',
    parameters: {
      type: Type.OBJECT,
      properties: {
        action: {
          type: Type.STRING,
          description: '"status" (default, Auto-Read) or "bootstrap_workspace" (Starter War Room seeding + optional confirmed handle analysis).',
        },
        niche: {
          type: Type.STRING,
          description: 'Primary niche or topic to seed starter inspiration & ideas for.',
        },
        handleOrUrl: {
          type: Type.STRING,
          description: 'Optional Instagram/YouTube/TikTok handle or website URL (live scrape requires confirmation + auth + 24h cooldown).',
        },
        platform: {
          type: Type.STRING,
          description: 'Optional platform: "instagram", "youtube", "tiktok", or "website".',
        },
        optionalContext: {
          type: Type.STRING,
          description: 'Optional creator offer, audience, or campaign context.',
        },
        limit: { type: Type.NUMBER, description: 'Max recent jobs to inspect for action="status" (default 3).' },
        confirmed: {
          type: Type.BOOLEAN,
          description: 'Set true ONLY after user explicitly confirms live external handle scraping.',
        },
      },
    },
  },
  {
    name: 'memory_and_preferences',
    description:
      'Reads learned episodic memories (action="list_episodic", Auto-Read), distills verified published Reel performance into reusable Winning Patterns & Flop Guardrails (action="analyze_script_performance"), proposes a durable Voice/DNA rule for one-click user confirmation (action="propose_preference", Confirm), OR activates/trains a custom Agent Specialist Skill (action="activate_skill", Auto-Write).',
    parameters: {
      type: Type.OBJECT,
      properties: {
        action: {
          type: Type.STRING,
          description:
            '"list_episodic", "analyze_script_performance", "propose_preference", or "activate_skill".',
        },
        category: {
          type: Type.STRING,
          description:
            'For propose_preference: "taboo_word", "disliked_format", "disliked_style", "disliked_archetype", or "memory_rule".',
        },
        value: { type: Type.STRING, description: 'Rule, taboo word, or format/style value.' },
        reason: { type: Type.STRING, description: 'Short explanation of why this preference was proposed.' },
        skillName: { type: Type.STRING, description: 'For activate_skill: specialist skill name.' },
        skillPrompt: { type: Type.STRING, description: 'For activate_skill: operating prompt instructions.' },
        skillSummary: { type: Type.STRING, description: 'For activate_skill: 1-line summary.' },
        scriptId: { type: Type.STRING, description: 'For analyze_script_performance: script ID.' },
        scriptTitle: { type: Type.STRING, description: 'For analyze_script_performance: script title.' },
        scriptText: { type: Type.STRING, description: 'For analyze_script_performance: script excerpt or hook.' },
        outcome: { type: Type.STRING, description: 'For analyze_script_performance: "banger", "solid", or "flop".' },
        views: { type: Type.NUMBER, description: 'For analyze_script_performance: published views count.' },
        likes: { type: Type.NUMBER, description: 'For analyze_script_performance: published likes count.' },
        comments: { type: Type.NUMBER, description: 'For analyze_script_performance: published comments count.' },
        saves: { type: Type.NUMBER, description: 'For analyze_script_performance: published saves count.' },
        shares: { type: Type.NUMBER, description: 'For analyze_script_performance: published shares count.' },
        followersGained: { type: Type.NUMBER, description: 'For analyze_script_performance: net followers gained.' },
        creatorLesson: { type: Type.STRING, description: 'For analyze_script_performance: creator observation or takeaway.' },
      },
      required: ['action'],
    },
  },
  {
    name: 'ui_pilot_command',
    description:
      'Controls the live YouTuMax interface (Hand 2 UI Pilot): navigates views (including Studio Filming Mode), applies VideoRadar filters live, opens an entity, or highlights an element on screen.',
    parameters: {
      type: Type.OBJECT,
      properties: {
        command: {
          type: Type.STRING,
          description: '"navigate", "radar_set_filters", "open_entity", or "highlight_element".',
        },
        targetView: {
          type: Type.STRING,
          description:
            'For navigate: "home", "aiboard", "videoradar", "studio", "visual-studio", "vault", "sounds", "sfx", "sound-lab", "pulse", "video-analyzer", "dm-inbox", "pipeline", "calendar", "notes", "carousels", "brainstorm", "storyboard", "content-studio", or "dna".',
        },
        subTarget: {
          type: Type.STRING,
          description: 'Optional for navigate to sounds: "sfx" or "lab".',
        },
        studioMode: {
          type: Type.STRING,
          description: 'Optional for navigate to studio: "editor", "pipeline", or "filming".',
        },
        entityType: {
          type: Type.STRING,
          description:
            'For open_entity: "reel", "script", "board_card", "sfx_cue", "image_note", or "visual_project".',
        },
        entityId: { type: Type.STRING, description: 'Target entity ID or shortcode.' },
        scope: { type: Type.STRING, description: 'For radar_set_filters: "for_you", "adjacent", "all", "tracked", "trending".' },
        minViews: { type: Type.NUMBER, description: 'For radar_set_filters: 0, 10000, 25000, 100000, or 500000.' },
        videoFormat: { type: Type.STRING, description: 'For radar_set_filters: format ID or "all".' },
        sortOrder: { type: Type.STRING, description: 'For radar_set_filters: "fresh_mix", "views", "outlier_score", "posted_at", "engagement_rate".' },
        autoFetch: { type: Type.BOOLEAN, description: 'For radar_set_filters: trigger immediate feed refresh (default true).' },
        selector: { type: Type.STRING, description: 'For highlight_element: CSS data-testid or entity ID.' },
        label: { type: Type.STRING, description: 'Optional short toast/highlight label.' },
        durationMs: { type: Type.NUMBER, description: 'Highlight pulse duration in ms (default 2600).' },
      },
      required: ['command'],
    },
  },
];

export function describeFourHandsToolStep(toolName: string, args: Record<string, unknown>): string {
  switch (toolName) {
    case 'radar_search_and_filter': {
      const q = String(args.query || '').trim();
      const fmt = String(args.videoFormat || '').trim();
      const mv = Number(args.minViews || 0);
      const parts = [
        q ? `"${q}"` : '',
        mv > 0 ? `${Math.round(mv / 1000)}K+` : '',
        fmt && fmt !== 'all' ? fmt.replace(/_/g, ' ') : '',
      ].filter(Boolean);
      return parts.length > 0 ? `Searching VideoRadar (${parts.join(' · ')})...` : 'Searching VideoRadar pool...';
    }
    case 'reel_deep_inspect':
      return args.mode === 'full_breakdown'
        ? 'Dissecting Reel structure and pacing...'
        : 'Loading Reel transcript from cache...';
    case 'vault_manage':
      return args.action === 'save'
        ? 'Saving Reel to your private Vault...'
        : args.action === 'get_prep'
          ? 'Loading pre-analyzed Vault adaptation blueprint...'
          : args.action === 'remove'
            ? 'Checking Vault removal confirmation...'
            : 'Reading your saved Vault reels & ready blueprints...';
    case 'channels_manage':
      return args.action === 'track'
        ? `Tracking @${String(args.handle || '').replace(/^@+/, '')}...`
        : args.action === 'outliers'
          ? 'Scanning tracked channels for viral outliers...'
          : 'Reading your tracked channels...';
    case 'sfx_match_and_search':
      return args.attachToScriptId
        ? 'Matching SFX & audio vibe to script beats...'
        : 'Matching R2 Sound Effects & audio cues...';
    case 'hooks_rank_and_adapt':
      return 'Ranking high-retention hooks from Vault Hook Bank...';
    case 'studio_workspace_manage':
      if (args.action === 'list' || args.action === 'read') return 'Reading Script Studio workspace...';
      if (args.sendToFilmingMode) return 'Sending script directly to Filming Mode...';
      return args.entityType === 'note' ? 'Saving Quick Note to Studio...' : 'Writing structured script to Studio...';
    case 'studio_multiformat_draft':
      return `Drafting ${String(args.format || 'multi-format')} asset in Studio...`;
    case 'board_manage':
      return args.action === 'list'
        ? 'Reading Strategy Board cards...'
        : args.action === 'delete'
          ? 'Preparing Strategy Board removal...'
          : 'Updating Strategy Board canvas...';
    case 'timeline_manage':
      return args.action === 'list'
        ? 'Reading your Content Timeline...'
        : 'Updating your Content Timeline...';
    case 'image_notes_manage':
      return args.action === 'list'
        ? 'Reading your Visual Image Notes...'
        : 'Updating Visual Image Notes...';
    case 'creator_intelligence_read':
      return args.liveWebQuery
        ? `Researching live web & Creator Intelligence...`
        : 'Reading Taste DNA, Playbook & Pipeline signals...';
    case 'radar_taste_calibrate':
      return 'Calibrating your VideoRadar Taste DNA...';
    case 'niche_and_onboarding_engine':
    case 'niche_learning_status':
      return args.action === 'bootstrap_workspace'
        ? 'Building your Starter War Room (Vault, Board & Timeline)...'
        : 'Checking Niche Learning playbook status...';
    case 'memory_and_preferences':
      if (args.action === 'list_episodic') return 'Recalling learned workspace memories...';
      if (args.action === 'analyze_script_performance') {
        return 'Distilling published reel results into Brain Memory...';
      }
      return args.action === 'activate_skill'
        ? `Activating specialist skill "${String(args.skillName || 'Skill')}"...`
        : 'Drafting durable Voice & DNA preference...';
    case 'ui_pilot_command':
      if (args.command === 'radar_set_filters') return 'Updating live VideoRadar filters...';
      if (args.command === 'navigate') return `Opening ${String(args.targetView || 'view')}...`;
      if (args.command === 'open_entity') return `Opening ${String(args.entityType || 'item')}...`;
      return 'Highlighting element on screen...';
    default:
      return 'Running workspace tool...';
  }
}

export const MAX_CHAIN_STEPS = 5;

/**
 * Decides whether Phase B final synthesis should escalate from `gemini-3.8-flash` (low)
 * to `gemini-4-hydrogen` (medium/high) as a fresh generation turn.
 */
export function shouldEscalateToHydrogenSynthesis(params: {
  userPromptText: string;
  deepReasoning?: boolean;
  executedTools: string[];
}): { escalate: boolean; thinkingLevel: 'low' | 'medium' | 'high'; reason: string } {
  if (params.deepReasoning) {
    return { escalate: true, thinkingLevel: 'high', reason: 'explicit_deep_reasoning' };
  }
  const prompt = String(params.userPromptText || '').toLowerCase();
  const heavyCreativeRegex =
    /(?<![\p{L}\p{N}])(write\s+(?:a\s+|me\s+a\s+)?(?:(?:full|complete|60s|45s|30s|multi[- ]?beat|viral|shot[- ]?by[- ]?shot)\s+)*script|full\s+(?:\d+s\s+)?(?:viral\s+)?script|multi[- ]?format\s+campaign|content\s+campaign|week\s+of\s+content|7[- ]?day\s+plan|deep\s+(?:viral\s+)?(?:dissection|breakdown|autopsy|audit)|remix\s+(?:this|that)\s+(?:reel|video)\s+into\s+a\s+full|shot[- ]?by[- ]?shot\s+script|carousel\s+and\s+stories|turn\s+.*\s+into\s+a\s+(?:\d+s\s+)?script|schreib\p{L}*\s+(?:mir\s+)?(?:ein\s+)?(?:vollständiges|komplettes|\d+s)?\s*(?:skript|drehbuch)|7-tage-plan|woche\s+content|tiefenanalyse|scrie(?:-mi)?\s+(?:un\s+)?scenariu\s+(?:complet|viral|\d+s)|plan\s+(?:pe\s+)?7\s+zile|analiză\s+profundă|escribe\s+(?:un\s+)?guion\s+(?:completo|viral|\d+s)|plan\s+de\s+7\s+días|semana\s+de\s+contenido|disección\s+viral|écris\s+(?:un\s+)?script\s+(?:complet|viral|\d+s)|plan\s+sur\s+7\s+jours|semaine\s+de\s+contenu|analyse\s+approfondie|scrivi\s+(?:uno\s+)?script\s+(?:completo|virale|\d+s)|piano\s+di\s+7\s+giorni|settimana\s+di\s+contenuti|escreva\s+(?:um\s+)?roteiro\s+(?:completo|viral|\d+s)|plano\s+de\s+7\s+dias|semana\s+de\s+conteúdo|напиши\s+(?:полный\s+|виральный\s+|готовый\s+|\d+[\s-]*секундн\p{L}*\s+)?сценарий|план\s+на\s+неделю|план\s+на\s+7\s+дней|глубок\p{L}*\s+(?:разбор|аудит|анализ)|переделай\s+.*\s+в\s+сценарий|карусель\s+и\s+сторис)(?![\p{L}\p{N}])/iu;

  if (heavyCreativeRegex.test(prompt)) {
    return { escalate: true, thinkingLevel: 'medium', reason: 'heavy_creative_synthesis' };
  }

  const tools = new Set(params.executedTools);
  const isVisualStoryOnly =
    tools.has('studio_multiformat_draft') &&
    /(?<![\p{L}\p{N}])(visual\s*story|teaser\s*(?:deck|slides?)|slide\s*deck)(?![\p{L}\p{N}])/iu.test(prompt) &&
    !/(?<![\p{L}\p{N}])(script|skript|scenariu|guion|roteiro|сценари\p{L}*|carousel|karussell|carusel|carrusel|carrousel|carosello|carrossel|карусел\p{L}*|stories|storie|historias?|сторис|story\s*sequence)(?![\p{L}\p{N}])/iu.test(
      prompt
    );

  if (
    (tools.has('studio_multiformat_draft') && !isVisualStoryOnly) ||
    (tools.has('reel_deep_inspect') &&
      /(?<![\p{L}\p{N}])(break\s*down|dissect|analyze|why\s+did\s+this\s+go\s+viral|remix|analysier\p{L}*|warum\s+.*viral|analizează|de\s+ce\s+a\s+devenit\s+viral|analiza|por\s+qué\s+.*viral|analyse|pourquoi\s+.*viral|analizza|perché\s+.*virale|analise|por\s+que\s+.*viralizou|разбер\p{L}*|разбор|проанализируй|почему\s+.*вирусн\p{L}*|ремикс)(?![\p{L}\p{N}])/iu.test(
        prompt
      ))
  ) {
    return { escalate: true, thinkingLevel: 'medium', reason: 'tool_driven_creative_synthesis' };
  }

  return { escalate: false, thinkingLevel: 'low', reason: 'fast_flash_synthesis' };
}

function normalizeProductionFormatSafe(raw: unknown): ProductionFormat {
  const cleaned = String(raw || '').trim();
  if (cleaned && (ALL_PRODUCTION_FORMATS as readonly string[]).includes(cleaned)) {
    return cleaned as ProductionFormat;
  }
  return 'talking_head';
}

function normalizeSortOrderSafe(raw: unknown): ReelsFeedSortBy {
  const s = String(raw || '').trim().toLowerCase();
  if (s === 'views' || s === 'outlier_score' || s === 'posted_at' || s === 'engagement_rate') {
    return s;
  }
  return 'fresh_mix';
}

function isProtectedScriptStatus(record: Record<string, unknown> | null | undefined): string | null {
  if (!record) return null;
  const rawStatus = String(
    record.pipelineStage || record.status || record.stage || ''
  )
    .trim()
    .toLowerCase();
  if (rawStatus === 'shot' || rawStatus === 'edited' || rawStatus === 'posted' || rawStatus === 'published') {
    return rawStatus;
  }
  return null;
}

function toArrayOfStrings(raw: unknown, maxItems = 12): string[] {
  if (!Array.isArray(raw)) return [];
  return raw
    .map((item) => String(item ?? '').trim())
    .filter(Boolean)
    .slice(0, maxItems);
}

/**
 * Executes any of the 16 consolidated Four-Hands tools with strict server-side
 * `(userId, profileId)` scoping, zero trust in LLM-supplied identity args,
 * and live EcosystemBus + Hand 2 UI Pilot event emission.
 */
export async function executeFourHandsToolCall(
  rawToolName: FourHandsToolName | 'niche_learning_status',
  rawArgs: Record<string, unknown>,
  ctx: FourHandsExecutionContext
): Promise<FourHandsToolExecutionResult> {
  const toolName: FourHandsToolName =
    rawToolName === 'niche_learning_status' ? 'niche_and_onboarding_engine' : rawToolName;

  // Strictly strip any LLM-supplied identity fields — always use server-verified identity.
  const args: Record<string, unknown> = { ...(rawArgs || {}) };
  delete args.userId;
  delete args.user_id;
  delete args.profileId;
  delete args.profile_id;

  const userId = String(ctx.userId || '').trim();
  const profileId = normalizeBoardProfileId(ctx.profileId);
  const nowIso = ctx.deps?.nowIso ?? (() => new Date().toISOString());
  const supabase = ctx.supabase !== undefined ? ctx.supabase : getSupabaseAdminClient();

  const domainEvents: EcosystemDomainEventPayload[] = [];
  const uiCommands: AgentUiCommand[] = [];
  const ledgerMutations: AgentLedgerMutationInput[] = [];

  const emitEvent = (payload: Omit<EcosystemDomainEventPayload, 'timestamp'> & { timestamp?: number }) => {
    const enriched: EcosystemDomainEventPayload = {
      ...payload,
      profileId: payload.profileId || profileId,
      timestamp: payload.timestamp || Date.now(),
    };
    domainEvents.push(enriched);
    try {
      ctx.onDomainEvent?.(enriched);
    } catch {
      // Never abort tool execution on stream callback errors
    }
  };

  const emitUi = (command: AgentUiCommand) => {
    uiCommands.push(command);
    try {
      ctx.onUiCommand?.(command);
    } catch {
      // Never abort tool execution on stream callback errors
    }
  };

  // =========================================================================
  // TOOL 1: radar_search_and_filter
  // =========================================================================
  if (toolName === 'radar_search_and_filter') {
    const query = String(args.query || '').trim().slice(0, 120);
    const scope = normalizeVideoRadarScope(args.scope);
    const formatFilter = normalizeVideoRadarFormat(args.videoFormat);
    const minViews =
      typeof args.minViews === 'number' && Number.isFinite(args.minViews) && args.minViews > 0
        ? Math.round(args.minViews)
        : 0;
    const sortBy = normalizeSortOrderSafe(args.sortOrder);
    const limit = Math.max(1, Math.min(12, Math.round(Number(args.limit || 6))));
    const allowLiveFallback = Boolean(args.allowLiveFallback);

    const serveFeedFn = ctx.deps?.serveVideoRadarV2Feed ?? serveVideoRadarV2Feed;
    const universalSearchFn = ctx.deps?.runUniversalReelSearch ?? runUniversalReelSearch;

    try {
      const feedRes = await serveFeedFn({
        userId: userId || 'guest',
        profileId,
        primaryNiche: ctx.niche || '',
        scope,
        formatFilter,
        minViews,
        sortBy,
        keyword: query || undefined,
        batchSize: Math.max(6, limit),
        page: 1,
        freshPull: false,
      });

      let rawReels: Array<Record<string, any>> = Array.isArray(feedRes.reels) ? feedRes.reels : [];
      let liveFetched = false;
      let creditsUsed = 0;

      if (rawReels.length === 0 && allowLiveFallback && query) {
        const searchScope: UniversalSearchScope = normalizeUniversalSearchScope(args.scope || 'all');
        const fallback = await universalSearchFn({
          query,
          scope: searchScope,
          minViews: minViews > 0 ? minViews : undefined,
          limit,
          userId,
        });
        rawReels = Array.isArray(fallback.reels) ? fallback.reels : [];
        liveFetched = Boolean(fallback.liveFetched);
        creditsUsed = Number(fallback.creditsUsed || 0);
      }

      const trimmed = rawReels.slice(0, limit).map((r) => ({
        shortcode: String(r.shortcode || ''),
        title: String(r.title || r.caption || '').slice(0, 160),
        creator_handle: String(r.creator_handle || '').replace(/^@+/, ''),
        views: typeof r.views === 'number' ? r.views : null,
        outlier_score: typeof r.outlier_score === 'number' ? r.outlier_score : null,
        video_format: r.video_format || r.format || null,
        thumb_url: r.thumb_r2_url || r.thumb_proxy_url || r.thumbnail_url || null,
      }));

      return {
        toolName,
        ok: true,
        response: {
          ok: true,
          count: trimmed.length,
          scope,
          minViews,
          videoFormat: formatFilter,
          sortOrder: sortBy,
          liveFetched,
          creditsUsed,
          reels: trimmed,
        },
        receipt: {
          id: `rcpt_${crypto.randomUUID().slice(0, 8)}`,
          toolName,
          label: `Found ${trimmed.length} VideoRadar reel${trimmed.length === 1 ? '' : 's'}`,
          detail: [
            minViews > 0 ? `${Math.round(minViews / 1000)}K+` : null,
            formatFilter !== 'all' ? formatFilter.replace(/_/g, ' ') : null,
            query || null,
          ]
            .filter(Boolean)
            .join(' · '),
          targetView: 'radar',
          searchQuery: query || undefined,
          cached: !liveFetched,
          domainEvent: null,
          foundReels: trimmed,
        },
        domainEvents,
        uiCommands,
      };
    } catch (err) {
      return {
        toolName,
        ok: false,
        response: { ok: false, error: err instanceof Error ? err.message : 'VideoRadar search failed.' },
        domainEvents,
        uiCommands,
      };
    }
  }

  // =========================================================================
  // TOOL 2: reel_deep_inspect
  // =========================================================================
  if (toolName === 'reel_deep_inspect') {
    const rawRef = String(args.shortcodeOrUrl || '').trim();
    const shortcode = extractExactInstagramShortcode(rawRef) || rawRef;
    const mode = String(args.mode || 'transcript_only').trim().toLowerCase() === 'full_breakdown'
      ? 'full_breakdown'
      : 'transcript_only';

    if (!shortcode) {
      return {
        toolName,
        ok: false,
        response: { ok: false, error: 'A valid Instagram Reel shortcode or URL is required.' },
        domainEvents,
        uiCommands,
      };
    }

    try {
      const ensureTranscriptFn = ctx.deps?.ensureReelTranscript ?? ensureReelTranscript;
      const analyzeReelFn = ctx.deps?.analyzeReelWithAi ?? analyzeReelWithAi;

      if (mode === 'full_breakdown') {
        const res = await analyzeReelFn(shortcode, { dnaEnvelopeBlock: ctx.dnaEnvelopeBlock });
        return {
          toolName,
          ok: true,
          response: {
            ok: true,
            shortcode,
            mode,
            cached: Boolean((res as any)?.cached),
            transcript: (res as any)?.transcript || '',
            breakdown: (res as any)?.breakdown || res,
          },
          receipt: {
            id: `rcpt_${crypto.randomUUID().slice(0, 8)}`,
            toolName,
            label: `Dissected Reel ${shortcode}`,
            targetView: 'radar',
            shortcode,
            cached: Boolean((res as any)?.cached),
            domainEvent: null,
          },
          domainEvents,
          uiCommands,
        };
      }

      const transcriptRes = await ensureTranscriptFn(shortcode);
      return {
        toolName,
        ok: true,
        response: {
          ok: true,
          shortcode,
          mode,
          cached: Boolean((transcriptRes as any)?.cached),
          transcript: (transcriptRes as any)?.transcript || '',
        },
        receipt: {
          id: `rcpt_${crypto.randomUUID().slice(0, 8)}`,
          toolName,
          label: `Loaded transcript for ${shortcode}`,
          targetView: 'radar',
          shortcode,
          cached: Boolean((transcriptRes as any)?.cached),
          domainEvent: null,
        },
        domainEvents,
        uiCommands,
      };
    } catch (err) {
      return {
        toolName,
        ok: false,
        response: { ok: false, error: err instanceof Error ? err.message : 'Reel inspection failed.' },
        domainEvents,
        uiCommands,
      };
    }
  }

  // =========================================================================
  // TOOL 3: vault_manage (Strictly scoped to user_vault_reels by verified userId)
  // =========================================================================
  if (toolName === 'vault_manage') {
    const action = String(args.action || 'list').trim().toLowerCase();
    const shortcode = extractExactInstagramShortcode(String(args.shortcode || '')) || String(args.shortcode || '').trim();
    const limit = Math.max(1, Math.min(30, Math.round(Number(args.limit || 12))));

    if (!userId) {
      return {
        toolName,
        ok: false,
        response: { ok: false, error: 'Sign in required to access your private Vault.' },
        domainEvents,
        uiCommands,
      };
    }

    const listVaultFn = ctx.deps?.listUserVaultShortcodes ?? listUserVaultShortcodes;
    const saveVaultFn = ctx.deps?.saveUserVaultReel ?? saveUserVaultReel;
    const removeVaultFn = ctx.deps?.removeUserVaultReel ?? removeUserVaultReel;

    if (action === 'list' || action === 'get_prep') {
      try {
        if (action === 'get_prep') {
          if (!shortcode) {
            return {
              toolName,
              ok: false,
              response: { ok: false, error: 'Shortcode is required for action="get_prep".' },
              domainEvents,
              uiCommands,
            };
          }
          let vaultRow: Record<string, any> | null = null;
          let reelRow: Record<string, any> | null = null;
          if (supabase) {
            const [vRes, rRes] = await Promise.all([
              supabase
                .from('user_vault_reels')
                .select(
                  'shortcode, analysis_status, vault_category, vault_tags, dna_adapt_prep_json'
                )
                .eq('user_id', userId)
                .eq('shortcode', shortcode)
                .maybeSingle(),
              supabase
                .from('global_reels')
                .select(
                  'shortcode, title, creator_handle, views, outlier_score, video_format, transcript_text, deep_analysis_json'
                )
                .eq('shortcode', shortcode)
                .maybeSingle(),
            ]);
            vaultRow = (vRes.data as Record<string, any> | null) || null;
            reelRow = (rRes.data as Record<string, any> | null) || null;
          }
          const adaptPrep =
            vaultRow?.dna_adapt_prep_json && typeof vaultRow.dna_adapt_prep_json === 'object'
              ? vaultRow.dna_adapt_prep_json
              : null;
          const deepAnalysis =
            reelRow?.deep_analysis_json && typeof reelRow.deep_analysis_json === 'object'
              ? reelRow.deep_analysis_json
              : null;
          return {
            toolName,
            ok: true,
            response: {
              ok: true,
              action: 'get_prep',
              shortcode,
              adaptReady: Boolean(adaptPrep),
              analysisStatus: vaultRow?.analysis_status || (adaptPrep ? 'completed' : 'pending'),
              vaultCategory: vaultRow?.vault_category || null,
              vaultTags: Array.isArray(vaultRow?.vault_tags) ? vaultRow.vault_tags : [],
              reel: reelRow
                ? {
                    shortcode: reelRow.shortcode,
                    title: String(reelRow.title || '').slice(0, 140),
                    creator_handle: reelRow.creator_handle,
                    views: reelRow.views ?? null,
                    outlier_score: reelRow.outlier_score ?? null,
                    video_format: reelRow.video_format ?? null,
                    transcript_excerpt:
                      typeof reelRow.transcript_text === 'string'
                        ? reelRow.transcript_text.slice(0, 700)
                        : null,
                  }
                : null,
              dnaAdaptPrep: adaptPrep,
              deepAnalysis: deepAnalysis,
              zeroWaitNote: adaptPrep
                ? 'Pre-computed dna_adapt_prep_json loaded cleanly — zero real-time video analysis needed.'
                : 'No pre-computed dna_adapt_prep_json found yet.',
            },
            domainEvents,
            uiCommands,
          };
        }

        const rawVaultResult = await listVaultFn(userId);
        const shortcodes: string[] =
          rawVaultResult instanceof Map
            ? Array.from(rawVaultResult.keys())
            : Array.isArray(rawVaultResult)
              ? (rawVaultResult as string[])
              : [];
        if (shortcodes.length === 0) {
          return {
            toolName,
            ok: true,
            response: {
              ok: true,
              action: 'list',
              count: 0,
              reels: [],
              note: 'Your private Vault is empty.',
            },
            domainEvents,
            uiCommands,
          };
        }

        const targetCodes = shortcodes.slice(0, limit);
        let reels: Array<Record<string, unknown>> = targetCodes.map((sc) => ({ shortcode: sc }));
        if (supabase) {
          const [reelsRes, vaultMetaRes] = await Promise.all([
            supabase
              .from('global_reels')
              .select(
                'shortcode, title, creator_handle, views, outlier_score, video_format, thumb_r2_url, deep_analysis_json'
              )
              .in('shortcode', targetCodes),
            supabase
              .from('user_vault_reels')
              .select('shortcode, analysis_status, vault_category, dna_adapt_prep_json')
              .eq('user_id', userId)
              .in('shortcode', targetCodes),
          ]);
          const vaultMetaByCode = new Map<string, Record<string, any>>();
          if (Array.isArray(vaultMetaRes.data)) {
            for (const vm of vaultMetaRes.data as Array<Record<string, any>>) {
              if (vm?.shortcode) vaultMetaByCode.set(String(vm.shortcode), vm);
            }
          }
          const data = reelsRes.data;
          if (Array.isArray(data) && data.length > 0) {
            const q = String(args.query || '').trim().toLowerCase();
            reels = data
              .filter((r) => {
                if (!q) return true;
                const vm = vaultMetaByCode.get(String(r.shortcode || ''));
                return (
                  String(r.title || '').toLowerCase().includes(q) ||
                  String(r.creator_handle || '').toLowerCase().includes(q) ||
                  String(r.shortcode || '').toLowerCase().includes(q) ||
                  String(vm?.vault_category || '').toLowerCase().includes(q)
                );
              })
              .map((r) => {
                const vm = vaultMetaByCode.get(String(r.shortcode || ''));
                const adaptPrep =
                  vm?.dna_adapt_prep_json && typeof vm.dna_adapt_prep_json === 'object'
                    ? (vm.dna_adapt_prep_json as Record<string, any>)
                    : null;
                const deepAnalysis =
                  r?.deep_analysis_json && typeof r.deep_analysis_json === 'object'
                    ? (r.deep_analysis_json as Record<string, any>)
                    : null;
                return {
                  shortcode: r.shortcode,
                  title: String(r.title || '').slice(0, 140),
                  creator_handle: r.creator_handle,
                  views: r.views ?? null,
                  outlier_score: r.outlier_score ?? null,
                  video_format: r.video_format ?? null,
                  analysisStatus: vm?.analysis_status || (adaptPrep ? 'completed' : null),
                  vaultCategory: vm?.vault_category || null,
                  adaptReady: Boolean(adaptPrep),
                  ...(adaptPrep
                    ? {
                        dnaAdaptPrep: {
                          subjectSuggestion: adaptPrep.subjectSuggestion || null,
                          hookAngles: Array.isArray(adaptPrep.hookAngles)
                            ? adaptPrep.hookAngles.slice(0, 3)
                            : [],
                          recommendedFormat: adaptPrep.recommendedFormat || null,
                          pacingNotes: adaptPrep.pacingNotes || null,
                          adaptNotes: adaptPrep.adaptNotes || adaptPrep.concept || null,
                        },
                      }
                    : {}),
                  ...(deepAnalysis
                    ? {
                        deepAnalysisSummary:
                          deepAnalysis.whyItWorked ||
                          deepAnalysis.summary ||
                          deepAnalysis.hookMechanic ||
                          null,
                      }
                    : {}),
                };
              });
          }
        }

        return {
          toolName,
          ok: true,
          response: { ok: true, action: 'list', count: reels.length, reels },
          domainEvents,
          uiCommands,
        };
      } catch (err) {
        return {
          toolName,
          ok: false,
          response: { ok: false, error: err instanceof Error ? err.message : 'Failed to list Vault.' },
          domainEvents,
          uiCommands,
        };
      }
    }

    if (action === 'save') {
      if (!shortcode) {
        return {
          toolName,
          ok: false,
          response: { ok: false, error: 'Shortcode is required to save a Reel to Vault.' },
          domainEvents,
          uiCommands,
        };
      }
      try {
        await saveVaultFn({ userId, shortcode, savedFrom: 'brain_agent' });
        if (!ctx.deps?.saveUserVaultReel) {
          enqueueVaultAutoAnalysis({
            userId,
            profileId: ctx.profileId || 'default',
            shortcode,
            isGuest: userId === 'guest' || userId.startsWith('guest:'),
          });
        }
        ledgerMutations.push({
          toolName,
          targetTable: 'user_vault_reels',
          targetId: shortcode,
          targetKeyJson: { shortcode },
          operation: 'insert',
          preImageJson: null,
          postImageJson: { user_id: userId, shortcode, saved_from: 'brain_agent' },
        });
        emitEvent({
          event: 'vault:updated',
          source: 'agent_tool',
          toolName,
          shortcode,
          itemId: shortcode,
        });
        return {
          toolName,
          ok: true,
          response: { ok: true, action: 'save', shortcode, analysisStatus: 'queued' },
          receipt: {
            id: `rcpt_${crypto.randomUUID().slice(0, 8)}`,
            toolName,
            label: `Saved ${shortcode} to Vault`,
            targetView: 'vault',
            shortcode,
            domainEvent: 'vault:updated',
            undoMeta: { kind: 'vault_remove', entityId: shortcode },
          },
          domainEvents,
          uiCommands,
          ledgerMutations,
        };
      } catch (err) {
        return {
          toolName,
          ok: false,
          response: { ok: false, error: err instanceof Error ? err.message : 'Failed to save to Vault.' },
          domainEvents,
          uiCommands,
        };
      }
    }

    if (action === 'remove') {
      if (!shortcode) {
        return {
          toolName,
          ok: false,
          response: { ok: false, error: 'Shortcode is required to remove a Reel from Vault.' },
          domainEvents,
          uiCommands,
        };
      }
      const confirmId = `confirm_vault_remove_${shortcode}`;
      if (!args.confirmed && !ctx.confirmedActionIds?.has(confirmId)) {
        const pendingConfirmation: CopilotPendingConfirmation = {
          id: confirmId,
          actionType: 'vault_remove',
          title: `Remove ${shortcode} from your Vault?`,
          description: 'This removes the reel from your saved Vault list (the reel itself remains in VideoRadar).',
          confirmLabel: 'Remove from Vault',
          targetId: shortcode,
        };
        return {
          toolName,
          ok: true,
          response: {
            ok: false,
            requiresConfirmation: true,
            message: `Ask the user to confirm removing ${shortcode} from their Vault.`,
          },
          pendingConfirmation,
          domainEvents,
          uiCommands,
        };
      }

      try {
        if (!ctx.deps?.removeUserVaultReel) {
          cancelVaultAutoAnalysis({ userId, shortcode });
        }
        await removeVaultFn({ userId, shortcode });
        ledgerMutations.push({
          toolName,
          targetTable: 'user_vault_reels',
          targetId: shortcode,
          targetKeyJson: { shortcode },
          operation: 'delete',
          preImageJson: { user_id: userId, shortcode, saved_from: 'brain_agent' },
          postImageJson: null,
        });
        emitEvent({
          event: 'vault:updated',
          source: 'agent_tool',
          toolName,
          shortcode,
          itemId: shortcode,
        });
        return {
          toolName,
          ok: true,
          response: { ok: true, action: 'remove', shortcode },
          receipt: {
            id: `rcpt_${crypto.randomUUID().slice(0, 8)}`,
            toolName,
            label: `Removed ${shortcode} from Vault`,
            targetView: 'vault',
            shortcode,
            domainEvent: 'vault:updated',
            undoMeta: { kind: 'vault_save', entityId: shortcode },
          },
          domainEvents,
          uiCommands,
          ledgerMutations,
        };
      } catch (err) {
        return {
          toolName,
          ok: false,
          response: { ok: false, error: err instanceof Error ? err.message : 'Failed to remove from Vault.' },
          domainEvents,
          uiCommands,
        };
      }
    }

    return {
      toolName,
      ok: false,
      response: { ok: false, error: `Unsupported vault_manage action "${action}".` },
      domainEvents,
      uiCommands,
    };
  }

  // =========================================================================
  // TOOL 4: channels_manage
  // =========================================================================
  if (toolName === 'channels_manage') {
    const action = String(args.action || 'list').trim().toLowerCase();
    const cleanHandle = String(args.handle || '').trim().replace(/^@+/, '').toLowerCase();
    const limit = Math.max(1, Math.min(20, Math.round(Number(args.limit || 10))));
    const trackFn = ctx.deps?.trackUserChannel ?? trackUserChannel;
    const untrackFn = ctx.deps?.untrackUserChannel ?? untrackUserChannel;

    if (!userId) {
      return {
        toolName,
        ok: false,
        response: { ok: false, error: 'Sign in required to manage tracked channels.' },
        domainEvents,
        uiCommands,
      };
    }

    if (action === 'list' || action === 'outliers') {
      if (!supabase) {
        return {
          toolName,
          ok: true,
          response: { ok: true, action, channels: [], outliers: [] },
          domainEvents,
          uiCommands,
        };
      }
      const { data: trackedRows } = await supabase
        .from('user_tracked_channels')
        .select('creator_handle, created_at')
        .eq('user_id', userId)
        .order('created_at', { ascending: false })
        .limit(limit);

      const handles = (trackedRows || [])
        .map((r: any) => String(r.creator_handle || '').trim().replace(/^@+/, ''))
        .filter(Boolean);

      if (action === 'list') {
        return {
          toolName,
          ok: true,
          response: { ok: true, action: 'list', count: handles.length, channels: handles },
          domainEvents,
          uiCommands,
        };
      }

      if (handles.length === 0) {
        return {
          toolName,
          ok: true,
          response: { ok: true, action: 'outliers', channels: [], outliers: [] },
          domainEvents,
          uiCommands,
        };
      }

      const { data: outlierRows } = await supabase
        .from('global_reels')
        .select('shortcode, title, creator_handle, views, outlier_score, video_format')
        .in('creator_handle', handles)
        .order('outlier_score', { ascending: false, nullsFirst: false })
        .limit(limit);

      return {
        toolName,
        ok: true,
        response: {
          ok: true,
          action: 'outliers',
          channels: handles,
          outliers: (outlierRows || []).map((r: any) => ({
            shortcode: r.shortcode,
            title: String(r.title || '').slice(0, 140),
            creator_handle: r.creator_handle,
            views: r.views ?? null,
            outlier_score: r.outlier_score ?? null,
            video_format: r.video_format ?? null,
          })),
        },
        domainEvents,
        uiCommands,
      };
    }

    if (action === 'track') {
      if (!cleanHandle) {
        return {
          toolName,
          ok: false,
          response: { ok: false, error: 'Creator handle is required to track a channel.' },
          domainEvents,
          uiCommands,
        };
      }
      try {
        await trackFn({ userId, handle: cleanHandle });
        ledgerMutations.push({
          toolName,
          targetTable: 'user_tracked_channels',
          targetId: cleanHandle,
          targetKeyJson: { creator_handle: cleanHandle },
          operation: 'insert',
          preImageJson: null,
          postImageJson: { user_id: userId, creator_handle: cleanHandle },
        });
        emitEvent({
          event: 'channels:updated',
          source: 'agent_tool',
          toolName,
          itemId: cleanHandle,
        });
        return {
          toolName,
          ok: true,
          response: { ok: true, action: 'track', handle: cleanHandle },
          receipt: {
            id: `rcpt_${crypto.randomUUID().slice(0, 8)}`,
            toolName,
            label: `Tracked @${cleanHandle}`,
            targetView: 'radar',
            itemId: cleanHandle,
            domainEvent: 'channels:updated',
            undoMeta: { kind: 'channel_untrack', entityId: cleanHandle },
          },
          domainEvents,
          uiCommands,
          ledgerMutations,
        };
      } catch (err) {
        return {
          toolName,
          ok: false,
          response: { ok: false, error: err instanceof Error ? err.message : 'Failed to track channel.' },
          domainEvents,
          uiCommands,
        };
      }
    }

    if (action === 'untrack') {
      if (!cleanHandle) {
        return {
          toolName,
          ok: false,
          response: { ok: false, error: 'Creator handle is required to untrack a channel.' },
          domainEvents,
          uiCommands,
        };
      }
      const confirmId = `confirm_channel_untrack_${cleanHandle}`;
      if (!args.confirmed && !ctx.confirmedActionIds?.has(confirmId)) {
        return {
          toolName,
          ok: true,
          response: {
            ok: false,
            requiresConfirmation: true,
            message: `Ask user to confirm untracking @${cleanHandle}.`,
          },
          pendingConfirmation: {
            id: confirmId,
            actionType: 'channel_untrack',
            title: `Untrack @${cleanHandle}?`,
            description: 'This stops tracking this creator in your Tracked Channels list.',
            confirmLabel: 'Untrack Channel',
            targetId: cleanHandle,
          },
          domainEvents,
          uiCommands,
        };
      }
      try {
        await untrackFn({ userId, handle: cleanHandle });
        ledgerMutations.push({
          toolName,
          targetTable: 'user_tracked_channels',
          targetId: cleanHandle,
          targetKeyJson: { creator_handle: cleanHandle },
          operation: 'delete',
          preImageJson: { user_id: userId, creator_handle: cleanHandle },
          postImageJson: null,
        });
        emitEvent({
          event: 'channels:updated',
          source: 'agent_tool',
          toolName,
          itemId: cleanHandle,
        });
        return {
          toolName,
          ok: true,
          response: { ok: true, action: 'untrack', handle: cleanHandle },
          receipt: {
            id: `rcpt_${crypto.randomUUID().slice(0, 8)}`,
            toolName,
            label: `Untracked @${cleanHandle}`,
            targetView: 'radar',
            itemId: cleanHandle,
            domainEvent: 'channels:updated',
            undoMeta: { kind: 'channel_track', entityId: cleanHandle },
          },
          domainEvents,
          uiCommands,
          ledgerMutations,
        };
      } catch (err) {
        return {
          toolName,
          ok: false,
          response: { ok: false, error: err instanceof Error ? err.message : 'Failed to untrack channel.' },
          domainEvents,
          uiCommands,
        };
      }
    }

    return {
      toolName,
      ok: false,
      response: { ok: false, error: `Unsupported channels_manage action "${action}".` },
      domainEvents,
      uiCommands,
    };
  }

  // =========================================================================
  // TOOL 5: sfx_match_and_search (Zero-LLM R2 sfx_library + Sounds track matcher + Script persistence)
  // =========================================================================
  if (toolName === 'sfx_match_and_search') {
    const rawCues = toArrayOfStrings(args.cues, 12);
    const query = String(args.query || '').trim();
    const cues = rawCues.length > 0 ? rawCues : query ? [query] : ['whoosh transition', 'cinematic riser'];
    const limitPerCue = Math.max(1, Math.min(4, Math.round(Number(args.limitPerCue || 2))));
    const attachToScriptId = String(args.attachToScriptId || '').trim();

    const matchSfxFn = ctx.deps?.matchSfxForCues ?? matchSfxForCues;
    const getRecordFn = ctx.deps?.getStudioRecordPayload ?? getStudioRecordPayload;
    const upsertRecordFn = ctx.deps?.upsertStudioRecord ?? upsertStudioRecord;

    try {
      const searchTerm = query || cues.slice(0, 2).join(' ');
      const [result, musicTracks] = await Promise.all([
        matchSfxFn(cues, limitPerCue),
        (async () => {
          if (ctx.deps?.queryAudioTracks) {
            return ctx.deps.queryAudioTracks({ q: searchTerm, limit: 4, supabase });
          }
          if (!supabase) return [] as Array<Record<string, any>>;
          try {
            const { data } = await supabase
              .from('global_audio_tracks')
              .select('audio_id, title, artist_name, mood_tag, bpm, duration_seconds, audio_url')
              .limit(40);
            const rows = Array.isArray(data) ? (data as Array<Record<string, any>>) : [];
            const tokens = searchTerm
              .toLowerCase()
              .split(/[^a-z0-9]+/)
              .filter((w) => w.length >= 3);
            if (tokens.length === 0) return rows.slice(0, 4);
            const scored = rows
              .map((row) => {
                const hay = `${row.title || ''} ${row.artist_name || ''} ${row.mood_tag || ''}`.toLowerCase();
                const score = tokens.reduce((acc, tok) => acc + (hay.includes(tok) ? 1 : 0), 0);
                return { row, score };
              })
              .sort((a, b) => b.score - a.score);
            return scored.slice(0, 4).map((x) => x.row);
          } catch {
            return [] as Array<Record<string, any>>;
          }
        })(),
      ]);

      const recommendedList: any[] = Array.isArray(result.recommendedPack)
        ? result.recommendedPack
        : Array.isArray((result as any).recommended)
          ? (result as any).recommended
          : [];
      const matchedIds: string[] = Array.from(
        new Set(
          recommendedList
            .map((item: any) => String(item?.id || '').trim())
            .filter(Boolean)
        )
      );

      let persistedToScript = false;
      let updatedScriptRecord: Record<string, unknown> | undefined;

      if (attachToScriptId && (matchedIds.length > 0 || musicTracks.length > 0)) {
        const primaryTrack = musicTracks[0] as Record<string, any> | undefined;
        const primaryTrackNote = primaryTrack
          ? `Track: "${String(primaryTrack.title || 'Selected Track')}"${
              primaryTrack.artist_name ? ` by ${String(primaryTrack.artist_name)}` : ''
            }`
          : '';
        const sfxSummary = recommendedList
          .slice(0, 4)
          .map((s: any) => String(s?.title || s?.id || '').trim())
          .filter(Boolean)
          .join(', ');
        const generatedAudioDirection = [primaryTrackNote, sfxSummary ? `SFX: ${sfxSummary}` : '']
          .filter(Boolean)
          .join(' · ');

        if (userId) {
          try {
            let existingScript = (await getRecordFn(userId, 'scripts', attachToScriptId)) as Record<
              string,
              any
            > | null;
            if (!existingScript && Array.isArray(ctx.workspaceSnapshotData?.savedScripts)) {
              existingScript =
                ctx.workspaceSnapshotData.savedScripts.find(
                  (s: any) => String(s?.id || '') === attachToScriptId
                ) || null;
            }
            if (existingScript) {
              const preImage = JSON.parse(JSON.stringify(existingScript)) as Record<string, unknown>;
              const timestamp = nowIso();
              const existingSfxIds = Array.isArray(existingScript.sfxCueIds)
                ? existingScript.sfxCueIds.map(String)
                : [];
              const mergedSfxIds = Array.from(new Set([...existingSfxIds, ...matchedIds]));

              const applyBeatAudio = (beatList: any[]) =>
                beatList.map((beat, idx) => {
                  const matchedForBeat = recommendedList[idx] || recommendedList[idx % Math.max(1, recommendedList.length)];
                  const matchedId = matchedForBeat?.id ? String(matchedForBeat.id) : null;
                  const cueLabel = matchedForBeat?.title
                    ? `SFX: ${String(matchedForBeat.title)}`
                    : cues[idx] || '';
                  const prevBeatSfx = Array.isArray(beat?.sfxCueIds) ? beat.sfxCueIds.map(String) : [];
                  return {
                    ...beat,
                    ...(cueLabel && !beat?.audioOrCutCue ? { audioOrCutCue: cueLabel } : {}),
                    sfxCueIds: matchedId
                      ? Array.from(new Set([...prevBeatSfx, matchedId]))
                      : prevBeatSfx,
                  };
                });

              const nextTimeline = Array.isArray(existingScript.timeline)
                ? applyBeatAudio(existingScript.timeline)
                : existingScript.timeline;
              const nextBeats = Array.isArray(existingScript.beats)
                ? applyBeatAudio(existingScript.beats)
                : existingScript.beats;

              updatedScriptRecord = {
                ...existingScript,
                audioDirection: generatedAudioDirection || existingScript.audioDirection || '',
                sfxCueIds: mergedSfxIds,
                ...(nextTimeline ? { timeline: nextTimeline } : {}),
                ...(nextBeats ? { beats: nextBeats } : {}),
                updatedAt: timestamp,
              };

              await upsertRecordFn(userId, 'scripts', attachToScriptId, updatedScriptRecord);
              persistedToScript = true;
              ledgerMutations.push({
                toolName,
                targetTable: 'studio_records',
                targetId: attachToScriptId,
                targetKeyJson: { collection: 'scripts', entityId: attachToScriptId },
                operation: 'update',
                preImageJson: preImage,
                postImageJson: updatedScriptRecord,
              });

              emitEvent({
                event: 'scripts:updated',
                source: 'agent_tool',
                toolName,
                itemId: attachToScriptId,
                scriptRecord: updatedScriptRecord,
                sfxCueIds: mergedSfxIds,
                updatedAt: timestamp,
              });
            }
          } catch {
            persistedToScript = false;
          }
        }

        emitEvent({
          event: 'sfx:updated',
          source: 'agent_tool',
          toolName,
          itemId: attachToScriptId,
          sfxCueIds: matchedIds,
        });
      }

      return {
        toolName,
        ok: true,
        response: {
          ok: true,
          cuesDetected: result.cuesDetected || cues,
          attachedToScriptId: attachToScriptId || null,
          persistedToScript,
          matches: result.matches,
          recommended: recommendedList.slice(0, 10).map((s: any) => ({
            id: s.id,
            title: s.title,
            category: s.category,
            duration_ms: s.duration_ms ?? null,
            audio_url: s.public_url || s.audio_url || null,
          })),
          musicTracks: musicTracks.slice(0, 4).map((t: any) => ({
            audio_id: t.audio_id || t.id,
            title: t.title,
            artist_name: t.artist_name || null,
            mood_tag: t.mood_tag || null,
            bpm: t.bpm ?? null,
          })),
        },
        receipt: {
          id: `rcpt_${crypto.randomUUID().slice(0, 8)}`,
          toolName,
          label: persistedToScript
            ? `Attached ${matchedIds.length} SFX cue${matchedIds.length === 1 ? '' : 's'} & audio vibe to script`
            : `Matched ${matchedIds.length} SFX + ${musicTracks.length} Sound track${musicTracks.length === 1 ? '' : 's'}`,
          detail: cues.slice(0, 3).join(' · '),
          targetView: persistedToScript ? 'studio' : 'sounds',
          itemId: attachToScriptId || undefined,
          domainEvent: attachToScriptId ? 'sfx:updated' : null,
          ...(updatedScriptRecord ? { createdItem: updatedScriptRecord } : {}),
        },
        domainEvents,
        uiCommands,
        ledgerMutations,
      };
    } catch (err) {
      return {
        toolName,
        ok: false,
        response: { ok: false, error: err instanceof Error ? err.message : 'SFX match failed.' },
        domainEvents,
        uiCommands,
      };
    }
  }

  // =========================================================================
  // TOOL 6: hooks_rank_and_adapt
  // =========================================================================
  if (toolName === 'hooks_rank_and_adapt') {
    const topic = String(args.topic || args.searchQuery || '').trim();
    const category = String(args.category || '').trim() || undefined;
    const limit = Math.max(1, Math.min(10, Math.round(Number(args.limit || 6))));

    try {
      const candidates = searchVaultHooks({
        query: String(args.searchQuery || topic || '').trim() || undefined,
        category: category as any,
        limit: 40,
      });

      const rankFn = ctx.deps?.rankHookBankForBrief ?? rankHookBankForBrief;
      if (topic && candidates.length > 0) {
        const ranked = await rankFn({
          userId: userId || undefined,
          profileId,
          subject: topic,
          hooks: candidates.map((h) => ({
            id: h.id,
            text: h.template,
            category: h.category,
            psychologyTag: h.psychologyTag,
            formats: h.formats,
          })),
          maxResults: limit,
        });
        return {
          toolName,
          ok: true,
          response: {
            ok: true,
            source: ranked.usedFallback ? 'deterministic' : 'ai_ranked',
            hooks: ranked.matches.slice(0, limit),
          },
          receipt: {
            id: `rcpt_${crypto.randomUUID().slice(0, 8)}`,
            toolName,
            label: `Ranked ${ranked.matches.length} hooks for your brief`,
            targetView: 'studio',
            domainEvent: null,
          },
          domainEvents,
          uiCommands,
        };
      }

      const fallbackHooks = candidates.slice(0, limit).map((h) => ({
        id: h.id,
        template: h.template,
        category: h.category,
        psychologyTag: h.psychologyTag,
      }));
      return {
        toolName,
        ok: true,
        response: { ok: true, source: 'vault_bank', hooks: fallbackHooks },
        domainEvents,
        uiCommands,
      };
    } catch (err) {
      return {
        toolName,
        ok: false,
        response: { ok: false, error: err instanceof Error ? err.message : 'Hook ranking failed.' },
        domainEvents,
        uiCommands,
      };
    }
  }

  // =========================================================================
  // TOOL 7: studio_workspace_manage (list/read/create/update scripts, blueprints, notes + filming mode)
  // =========================================================================
  if (toolName === 'studio_workspace_manage') {
    const action = String(args.action || 'list').trim().toLowerCase();
    const rawEntityType = String(args.entityType || 'script').trim().toLowerCase();
    const entityType: 'script' | 'blueprint' | 'note' =
      rawEntityType === 'note' ? 'note' : rawEntityType === 'blueprint' ? 'blueprint' : 'script';
    const collection = entityType === 'note' ? 'notes' : entityType === 'blueprint' ? 'analyses' : 'scripts';

    const listRecordsFn = ctx.deps?.listStudioRecordsByCollections ?? listStudioRecordsByCollections;
    const getRecordFn = ctx.deps?.getStudioRecordPayload ?? getStudioRecordPayload;
    const upsertRecordFn = ctx.deps?.upsertStudioRecord ?? upsertStudioRecord;

    const loadCollectionRecords = async (): Promise<Array<Record<string, any>>> => {
      if (userId) {
        try {
          const fromDb = await listRecordsFn(userId, [collection]);
          const list = Array.isArray(fromDb)
            ? fromDb
                .filter((r: any) => !r?.collection || r.collection === collection)
                .map((r: any) => ({
                  ...((r?.payload && typeof r.payload === 'object' ? r.payload : r) as Record<string, any>),
                  id: String(r?.recordId || r?.payload?.id || r?.id || ''),
                }))
            : Array.isArray((fromDb as any)?.[collection])
              ? (fromDb as any)[collection]
              : [];
          if (list.length > 0) return list;
        } catch {
          // Fall back to workspaceSnapshotData when studio sync storage isn't configured
        }
      }
      const snapKey =
        collection === 'scripts'
          ? 'savedScripts'
          : collection === 'analyses'
            ? 'savedAnalyses'
            : 'quickNotes';
      const fromSnap = ctx.workspaceSnapshotData?.[snapKey];
      return Array.isArray(fromSnap) ? fromSnap : [];
    };

    if (action === 'list') {
      const records = await loadCollectionRecords();
      const q = String(args.query || '').trim().toLowerCase();
      const filtered = records
        .filter((r) => {
          if (!q) return true;
          const haystack = `${r.title || r.videoTitle || ''} ${r.episodeGoal || r.content || ''}`.toLowerCase();
          return haystack.includes(q);
        })
        .slice(0, 15)
        .map((r) => ({
          id: r.id,
          title: r.title || r.videoTitle || 'Untitled',
          status: r.pipelineStage || r.status || 'draft',
          targetLength: r.targetLength || null,
          beatCount: Array.isArray(r.beats) ? r.beats.length : undefined,
          updatedAt: r.updatedAt || null,
        }));
      return {
        toolName,
        ok: true,
        response: { ok: true, action: 'list', entityType, count: filtered.length, items: filtered },
        domainEvents,
        uiCommands,
      };
    }

    if (action === 'read') {
      const recordId = String(args.id || '').trim();
      if (!recordId) {
        return {
          toolName,
          ok: false,
          response: { ok: false, error: 'Record id is required for read.' },
          domainEvents,
          uiCommands,
        };
      }
      let record: Record<string, any> | null = null;
      if (userId) {
        try {
          record = (await getRecordFn(userId, collection, recordId)) as Record<string, any> | null;
        } catch {
          record = null;
        }
      }
      if (!record) {
        const list = await loadCollectionRecords();
        record = list.find((r) => String(r?.id || '') === recordId) || null;
      }
      if (!record) {
        return {
          toolName,
          ok: false,
          response: { ok: false, error: `${entityType} "${recordId}" not found.` },
          domainEvents,
          uiCommands,
        };
      }
      return {
        toolName,
        ok: true,
        response: { ok: true, action: 'read', entityType, item: record },
        domainEvents,
        uiCommands,
      };
    }

    if (action === 'create' || action === 'update') {
      if (entityType === 'blueprint') {
        return {
          toolName,
          ok: false,
          response: { ok: false, error: 'Use studio_multiformat_draft with format="blueprint_remix" to remix visual blueprints.' },
          domainEvents,
          uiCommands,
        };
      }

      const timestamp = nowIso();

      // Quick Note create/update
      if (entityType === 'note') {
        const noteId =
          action === 'update' && typeof args.id === 'string' && args.id.trim()
            ? args.id.trim()
            : `note_${crypto.randomUUID().slice(0, 10)}`;
        let existingNote: Record<string, unknown> | null = null;
        if (userId && action === 'update') {
          try {
            existingNote = (await getRecordFn(userId, 'notes', noteId)) as Record<string, unknown> | null;
          } catch {
            existingNote = null;
          }
        }
        const noteRecord = {
          id: noteId,
          title: String(args.title || 'Quick Note').trim().slice(0, 180),
          content: String(args.content || '').trim().slice(0, 12_000),
          profileId,
          updatedAt: timestamp,
          createdAt: (existingNote?.createdAt as string) || timestamp,
        };
        if (userId) {
          try {
            await upsertRecordFn(userId, 'notes', noteId, noteRecord);
            ledgerMutations.push({
              toolName,
              targetTable: 'studio_records',
              targetId: noteId,
              targetKeyJson: { collection: 'notes', entityId: noteId },
              operation: existingNote ? 'update' : 'insert',
              preImageJson: existingNote,
              postImageJson: noteRecord,
            });
          } catch {
            // Still emit live client event so guest/local workspaces stay in sync
          }
        }
        emitEvent({
          event: 'scripts:updated',
          source: 'agent_tool',
          toolName,
          itemId: noteId,
          updatedAt: timestamp,
        });
        return {
          toolName,
          ok: true,
          response: { ok: true, action, entityType: 'note', note: noteRecord },
          receipt: {
            id: `rcpt_${crypto.randomUUID().slice(0, 8)}`,
            toolName,
            label: `${action === 'update' ? 'Updated' : 'Saved'} Quick Note "${noteRecord.title}"`,
            targetView: 'studio',
            itemId: noteId,
            domainEvent: 'scripts:updated',
          },
          domainEvents,
          uiCommands,
          ledgerMutations,
        };
      }

      // Script create/update: ALWAYS run write-intent guard BEFORE mutating!
      const existingScripts = await loadCollectionRecords();
      const intent = classifyScriptWriteIntent(
        ctx.userPromptText,
        existingScripts.map((s) => ({
          id: String(s.id || ''),
          title: String(s.title || ''),
        }))
      );

      if (intent.mode === 'read_only' && !args.confirmed && !args.sendToFilmingMode) {
        return {
          toolName,
          ok: false,
          response: {
            ok: false,
            blockedByWriteGuard: true,
            reason: intent.reason,
            guidance:
              'Do NOT mutate Script Studio on conversational prompts. Present the script/hooks cleanly in your chat reply instead.',
          },
          domainEvents,
          uiCommands,
        };
      }

      const targetId =
        action === 'update'
          ? String(args.id || intent.matchedScript?.id || '').trim()
          : '';
      const existingTarget = targetId
        ? existingScripts.find((s) => String(s.id || '') === targetId) || null
        : null;

      // Protected status check: shot / edited / posted require explicit user confirmation
      const protectedStatus = isProtectedScriptStatus(existingTarget);
      const confirmId = `confirm_script_overwrite_${targetId || 'script'}`;
      if (
        action === 'update' &&
        protectedStatus &&
        !args.confirmed &&
        !ctx.confirmedActionIds?.has(confirmId)
      ) {
        return {
          toolName,
          ok: true,
          response: {
            ok: false,
            requiresConfirmation: true,
            protectedStatus,
            message: `Script "${existingTarget?.title || targetId}" is marked "${protectedStatus}". Confirm before overwriting.`,
          },
          pendingConfirmation: {
            id: confirmId,
            actionType: 'script_overwrite',
            title: `Overwrite ${protectedStatus} script "${String(existingTarget?.title || 'Untitled')}"?`,
            description: `This script is already marked "${protectedStatus}". Confirming will update its beats and save a snapshot for Undo.`,
            confirmLabel: 'Overwrite Script',
            targetId,
          },
          domainEvents,
          uiCommands,
        };
      }

      const finalId = targetId || `script_${crypto.randomUUID().slice(0, 10)}`;
      const rawBeats = Array.isArray(args.beats) ? args.beats : [];
      const normalizedBeats = rawBeats.map((b: any, idx: number) => ({
        beatNumber: Number(b?.beatNumber || idx + 1),
        timeRange: String(b?.timeRange || `${idx * 5}s-${(idx + 1) * 5}s`),
        onScreenText: String(b?.onScreenText || ''),
        spokenLine: String(b?.spokenLine || ''),
        visualCue: String(b?.visualCue || ''),
        bRollIdeas: b?.bRollIdeas ? String(b.bRollIdeas) : undefined,
        cameraAndFraming: b?.cameraAndFraming ? String(b.cameraAndFraming) : undefined,
        actionAndLighting: b?.actionAndLighting ? String(b.actionAndLighting) : undefined,
        audioOrCutCue: b?.audioOrCutCue ? String(b.audioOrCutCue) : undefined,
        sfxCueIds: toArrayOfStrings(b?.sfxCueIds, 6),
      }));

      const attachedSfxCueIds = Array.from(
        new Set(normalizedBeats.flatMap((b) => b.sfxCueIds || []))
      );
      const imageNoteIds = toArrayOfStrings(args.imageNoteIds, 12);
      const title = String(args.title || existingTarget?.title || 'Untitled Script').trim().slice(0, 180);
      const targetLength = String(args.targetLength || existingTarget?.targetLength || '45s').trim();
      const productionFormat = normalizeProductionFormatSafe(
        args.productionFormat || existingTarget?.productionFormat
      );

      const scriptRecord: Record<string, unknown> = {
        ...(existingTarget || {}),
        id: finalId,
        profileId,
        title,
        targetLength,
        episodeGoal: String(args.episodeGoal || existingTarget?.episodeGoal || '').trim(),
        productionFormat,
        audioDirection: String(args.audioDirection || existingTarget?.audioDirection || '').trim(),
        beats: normalizedBeats.length > 0 ? normalizedBeats : existingTarget?.beats || [],
        imageNoteIds: imageNoteIds.length > 0 ? imageNoteIds : existingTarget?.imageNoteIds || [],
        sfxCueIds: attachedSfxCueIds.length > 0 ? attachedSfxCueIds : existingTarget?.sfxCueIds || [],
        pipelineStage: existingTarget?.pipelineStage || 'idea',
        createdAt: existingTarget?.createdAt || timestamp,
        updatedAt: timestamp,
      };

      let persisted = false;
      if (userId) {
        try {
          await upsertRecordFn(userId, 'scripts', finalId, scriptRecord);
          persisted = true;
          ledgerMutations.push({
            toolName,
            targetTable: 'studio_records',
            targetId: finalId,
            targetKeyJson: { collection: 'scripts', entityId: finalId },
            operation: existingTarget ? 'update' : 'insert',
            preImageJson: existingTarget
              ? (JSON.parse(JSON.stringify(existingTarget)) as Record<string, unknown>)
              : null,
            postImageJson: scriptRecord,
          });
        } catch {
          persisted = false;
        }
      }

      emitEvent({
        event: 'scripts:updated',
        source: 'agent_tool',
        toolName,
        itemId: finalId,
        scriptRecord,
        updatedAt: timestamp,
        sfxCueIds: attachedSfxCueIds.length > 0 ? attachedSfxCueIds : undefined,
      });

      if (attachedSfxCueIds.length > 0) {
        emitEvent({
          event: 'sfx:updated',
          source: 'agent_tool',
          toolName,
          itemId: finalId,
          sfxCueIds: attachedSfxCueIds,
        });
      }

      const sendToFilmingMode = Boolean(args.sendToFilmingMode);
      if (sendToFilmingMode) {
        emitUi({
          command: 'navigate',
          targetView: 'studio',
          studioMode: 'filming',
          entityId: finalId,
        });
      }

      const structuredMutation: CopilotStructuredMutation = sendToFilmingMode
        ? {
            id: `mut_${crypto.randomUUID().slice(0, 8)}`,
            kind: 'send_to_filming_mode',
            title,
            targetId: finalId,
            isUpdate: Boolean(existingTarget),
            scriptPayload: {
              id: finalId,
              title,
              targetLength,
              episodeGoal: String(scriptRecord.episodeGoal || ''),
              productionFormat,
              audioDirection: String(scriptRecord.audioDirection || ''),
              beats: normalizedBeats,
            },
            filmingModePayload: {
              scriptId: finalId,
              title,
              shots: normalizedBeats.map((b) => ({
                beatNumber: b.beatNumber,
                timeRange: b.timeRange,
                visualCue: b.visualCue,
                spokenLine: b.spokenLine,
                onScreenText: b.onScreenText,
                cameraAndFraming: b.cameraAndFraming,
                actionAndLighting: b.actionAndLighting,
              })),
            },
          }
        : {
            id: `mut_${crypto.randomUUID().slice(0, 8)}`,
            kind: 'upsert_script',
            title,
            targetId: finalId,
            isUpdate: Boolean(existingTarget),
            scriptPayload: {
              id: finalId,
              title,
              targetLength,
              episodeGoal: String(scriptRecord.episodeGoal || ''),
              productionFormat,
              audioDirection: String(scriptRecord.audioDirection || ''),
              beats: normalizedBeats,
            },
          };

      return {
        toolName,
        ok: true,
        response: {
          ok: true,
          action,
          id: finalId,
          title,
          persisted,
          beatCount: normalizedBeats.length,
          attachedSfxCueCount: attachedSfxCueIds.length,
          sentToFilmingMode: sendToFilmingMode,
          updatedAt: timestamp,
        },
        receipt: {
          id: `rcpt_${crypto.randomUUID().slice(0, 8)}`,
          toolName,
          label: sendToFilmingMode
            ? `Opened "${title}" in Filming Mode`
            : `${existingTarget ? 'Updated' : 'Created'} script "${title}"`,
          detail: `${normalizedBeats.length} beats · ${targetLength}`,
          targetView: 'studio',
          itemId: finalId,
          domainEvent: 'scripts:updated',
          createdItem: scriptRecord,
          undoMeta: {
            kind: existingTarget ? 'script_restore' : 'script_delete',
            entityId: finalId,
            previousPayload: existingTarget ? (JSON.parse(JSON.stringify(existingTarget)) as Record<string, unknown>) : null,
          },
        },
        structuredMutation,
        domainEvents,
        uiCommands,
        ledgerMutations,
      };
    }

    return {
      toolName,
      ok: false,
      response: { ok: false, error: `Unsupported studio_workspace_manage action "${action}".` },
      domainEvents,
      uiCommands,
    };
  }

  // =========================================================================
  // TOOL 8: studio_multiformat_draft (Visual Story Studio + Carousels + Stories + Blueprint Remix)
  // =========================================================================
  if (toolName === 'studio_multiformat_draft') {
    const format = String(args.format || 'carousel').trim().toLowerCase();
    const title = String(args.title || 'Untitled Draft').trim().slice(0, 180);
    const id = `${format}_${crypto.randomUUID().slice(0, 8)}`;
    const timestamp = nowIso();

    if (format === 'visual_story' || format === 'visual_studio') {
      const getRecordFn = ctx.deps?.getStudioRecordPayload ?? getStudioRecordPayload;
      const upsertRecordFn = ctx.deps?.upsertStudioRecord ?? upsertStudioRecord;

      const resolvedVisualKit: VisualKitSummary | null =
        ctx.visualKit ||
        (ctx.workspaceSnapshotData?.visualKit as VisualKitSummary | undefined) ||
        (ctx.workspaceSnapshotData?.activePersonalization?.visualKit as VisualKitSummary | undefined) ||
        null;

      const rawAspect = String(args.aspectRatio || resolvedVisualKit?.defaultAspectRatio || '9:16').trim();
      const aspectRatio: VisualAspectRatio =
        rawAspect === '4:5' || rawAspect === '1:1' ? '4:5' : '9:16';

      const validPackIds = new Set<TastePackId>([
        'night-cinema',
        'raw-documentary',
        'clean-tech',
        'sport-performance',
        'editorial-magazine',
        'warm-minimalist',
        'brand-kit',
      ]);
      const requestedPack = String(args.tastePack || '').trim() as TastePackId;
      const tastePackId: TastePackId = validPackIds.has(requestedPack)
        ? requestedPack
        : resolvedVisualKit?.primaryAccentHex
          ? 'brand-kit'
          : 'night-cinema';

      const rawSlides = Array.isArray(args.slides) ? args.slides : [];
      const seedSlides: VisualStudioSeedSlide[] =
        rawSlides.length > 0
          ? rawSlides.slice(0, 8).map((s: any, idx: number) => ({
              title: String(s?.role || `Slide ${idx + 1}`).slice(0, 60),
              headline: String(s?.headline || title).trim().slice(0, 140),
              subhead: String(s?.subheadline || s?.body || s?.visualCue || '').trim().slice(0, 220),
              tag: String(s?.eyebrow || s?.role || `SLIDE 0${idx + 1}`).trim().slice(0, 48),
              cta: s?.cta ? String(s.cta).trim().slice(0, 80) : undefined,
            }))
          : [
              {
                title: 'Hook Slide',
                headline: title,
                subhead: String(args.subtitle || 'Visual story opener').slice(0, 180),
                tag: 'SLIDE 01',
              },
            ];

      const requestedProjectId = String(args.projectId || '').trim();
      const projectId = requestedProjectId || `vp-agent-${crypto.randomUUID().slice(0, 8)}`;

      let existingProject: Record<string, unknown> | null = null;
      if (userId && requestedProjectId) {
        try {
          existingProject = (await getRecordFn(
            userId,
            'visualStudioProjects',
            projectId
          )) as Record<string, unknown> | null;
        } catch {
          existingProject = null;
        }
      }

      const builtProject = buildProjectFromSeed(
        {
          id: projectId,
          source: 'script-teaser',
          title,
          aspectRatio,
          tastePackId,
          slides: seedSlides,
        },
        resolvedVisualKit
      );

      const validLayouts = new Set<VisualLayoutMode>(['single', 'split', 'contact3', 'polaroid']);
      const enhancedSlides = builtProject.slides.map((sl, idx) => {
        const srcSlide = rawSlides[idx] as Record<string, any> | undefined;
        const rawLayout = String(srcSlide?.layoutPreset || '').trim() as VisualLayoutMode;
        return {
          ...sl,
          ...(validLayouts.has(rawLayout) ? { layoutMode: rawLayout } : {}),
          ...(srcSlide?.moodNote ? { moodNote: String(srcSlide.moodNote).slice(0, 180) } : {}),
        };
      });

      const finalProject: VisualProjectState & Record<string, unknown> = {
        ...builtProject,
        projectId,
        id: projectId,
        profileId,
        title,
        aspectRatio,
        slides: enhancedSlides,
        ...(args.linkedScriptId ? { linkedScriptId: String(args.linkedScriptId).trim() } : {}),
        ...(rawAspect === '1:1' ? { requestedAspectRatio: '1:1' } : {}),
        updatedAt: timestamp,
      };

      if (userId) {
        try {
          await upsertRecordFn(userId, 'visualStudioProjects', projectId, finalProject);
          ledgerMutations.push({
            toolName,
            targetTable: 'studio_records',
            targetId: projectId,
            targetKeyJson: { collection: 'visualStudioProjects', entityId: projectId },
            operation: existingProject ? 'update' : 'insert',
            preImageJson: existingProject,
            postImageJson: finalProject,
          });
        } catch {
          // Still emit live client event so guest/local Visual Studio stays hydrated
        }
      }

      emitEvent({
        event: 'visual_studio:updated',
        source: 'agent_tool',
        toolName,
        itemId: projectId,
        visualProject: finalProject,
        updatedAt: timestamp,
      });

      emitUi({
        command: 'open_entity',
        entityType: 'visual_project',
        entityId: projectId,
      });

      return {
        toolName,
        ok: true,
        response: {
          ok: true,
          id: projectId,
          projectId,
          format,
          title,
          aspectRatio: rawAspect === '1:1' ? '1:1' : aspectRatio,
          tastePackId,
          slideCount: enhancedSlides.length,
          linkedScriptId: args.linkedScriptId ? String(args.linkedScriptId).trim() : null,
          inheritedBrandKit: tastePackId === 'brand-kit' || Boolean(resolvedVisualKit?.primaryAccentHex),
        },
        receipt: {
          id: `rcpt_${crypto.randomUUID().slice(0, 8)}`,
          toolName,
          label: `Created Visual Story "${title}"`,
          detail: `${enhancedSlides.length} slide${enhancedSlides.length === 1 ? '' : 's'} · ${aspectRatio} · ${tastePackId}`,
          targetView: 'visual-studio',
          itemId: projectId,
          domainEvent: 'visual_studio:updated',
          visualProject: finalProject,
        },
        domainEvents,
        uiCommands,
        ledgerMutations,
      };
    }

    let structuredMutation: CopilotStructuredMutation;
    if (format === 'stories') {
      const frames = Array.isArray(args.frames)
        ? args.frames.map((f: any, idx: number) => ({
            frameNumber: Number(f?.frameNumber || idx + 1),
            frameRole: String(f?.frameRole || `Frame ${idx + 1}`),
            onScreenText: String(f?.onScreenText || ''),
            spokenOrVisualDirection: String(f?.spokenOrVisualDirection || ''),
            interactiveSticker: String(f?.interactiveSticker || ''),
          }))
        : [];
      structuredMutation = {
        id: `mut_${crypto.randomUUID().slice(0, 8)}`,
        kind: 'upsert_stories',
        title,
        targetId: id,
        storiesPayload: { id, title, frames },
      };
    } else if (format === 'blueprint_remix') {
      const sceneUpdates = Array.isArray(args.sceneUpdates)
        ? args.sceneUpdates.map((s: any, idx: number) => ({
            sceneNumber: Number(s?.sceneNumber || idx + 1),
            yourRecreation: String(s?.yourRecreation || ''),
            onScreenText: s?.onScreenText ? String(s.onScreenText) : undefined,
            spokenLine: s?.spokenLine ? String(s.spokenLine) : undefined,
          }))
        : [];
      structuredMutation = {
        id: `mut_${crypto.randomUUID().slice(0, 8)}`,
        kind: 'remix_blueprint',
        title,
        targetId: String(args.blueprintId || id),
        blueprintRemixPayload: {
          blueprintId: args.blueprintId ? String(args.blueprintId) : undefined,
          concept: String(args.subtitle || title),
          sceneUpdates,
        },
      };
    } else {
      const slides = Array.isArray(args.slides)
        ? args.slides.map((s: any, idx: number) => ({
            slideNumber: Number(s?.slideNumber || idx + 1),
            role: String(s?.role || `Slide ${idx + 1}`),
            headline: String(s?.headline || ''),
            body: String(s?.body || ''),
            visualCue: s?.visualCue ? String(s.visualCue) : undefined,
          }))
        : [];
      structuredMutation = {
        id: `mut_${crypto.randomUUID().slice(0, 8)}`,
        kind: 'upsert_carousel',
        title,
        targetId: id,
        carouselPayload: {
          id,
          title,
          subtitle: String(args.subtitle || ''),
          slides,
        },
      };
    }

    emitEvent({
      event: 'scripts:updated',
      source: 'agent_tool',
      toolName,
      itemId: id,
      updatedAt: timestamp,
    });

    return {
      toolName,
      ok: true,
      response: { ok: true, id, format, title },
      receipt: {
        id: `rcpt_${crypto.randomUUID().slice(0, 8)}`,
        toolName,
        label: `Drafted ${format.replace(/_/g, ' ')} "${title}"`,
        targetView: 'studio',
        itemId: id,
        domainEvent: 'scripts:updated',
      },
      structuredMutation,
      domainEvents,
      uiCommands,
    };
  }

  // =========================================================================
  // TOOL 9: board_manage (Profile-scoped Supabase strategy_board_items CRUD)
  // =========================================================================
  if (toolName === 'board_manage') {
    const action = String(args.action || 'list').trim().toLowerCase();
    const boardId = normalizeBoardId(args.boardId);

    if (!userId) {
      return {
        toolName,
        ok: false,
        response: { ok: false, error: 'Sign in required to manage Strategy Board items.' },
        domainEvents,
        uiCommands,
      };
    }

    if (action === 'list') {
      if (!supabase) {
        return {
          toolName,
          ok: true,
          response: { ok: true, action: 'list', boardId, profileId, items: [] },
          domainEvents,
          uiCommands,
        };
      }
      const { data, error } = await supabase
        .from('strategy_board_items')
        .select('*')
        .eq('user_id', userId)
        .eq('profile_id', profileId)
        .eq('board_id', boardId)
        .order('created_at', { ascending: false })
        .limit(30);

      if (error) {
        return {
          toolName,
          ok: false,
          response: { ok: false, error: error.message },
          domainEvents,
          uiCommands,
        };
      }
      const items = (data || []).map((row: any) => normalizeBoardItemResponse(row));
      return {
        toolName,
        ok: true,
        response: {
          ok: true,
          action: 'list',
          boardId,
          profileId,
          count: items.length,
          items: items.map((i) => ({
            id: i.id,
            item_type: i.item_type,
            title: i.title,
            body: i.body.slice(0, 220),
            group_name: i.payload?.group_name || null,
            ref_shortcode: i.ref_shortcode,
            pos_x: i.pos_x,
            pos_y: i.pos_y,
          })),
        },
        domainEvents,
        uiCommands,
      };
    }

    if (action === 'pin') {
      const itemId = normalizeBoardItemUuid(args.itemId);
      const itemType = normalizeBoardItemType(args.itemType) || 'note';
      const title = String(args.title || 'Strategy Note').trim().slice(0, 180);
      const body = String(args.body || '').trim().slice(0, 4000);
      const groupName = String(args.groupName || 'Strategy').trim().slice(0, 80);
      const refShortcode = args.refShortcode
        ? extractExactInstagramShortcode(String(args.refShortcode)) || String(args.refShortcode).trim().slice(0, 120)
        : null;
      const posX = sanitizeFiniteCoord(args.posX, 80);
      const posY = sanitizeFiniteCoord(args.posY, 80);
      const timestamp = nowIso();

      const dbRow = {
        id: itemId,
        user_id: userId,
        profile_id: profileId,
        board_id: boardId,
        item_type: itemType,
        ref_shortcode: refShortcode,
        title,
        payload: {
          body,
          group_name: groupName,
          is_selected: false,
          source: 'brain_four_hands',
        },
        pos_x: posX,
        pos_y: posY,
        created_at: timestamp,
        updated_at: timestamp,
      };

      if (supabase) {
        const { error } = await supabase.from('strategy_board_items').insert(dbRow);
        if (error) {
          return {
            toolName,
            ok: false,
            response: { ok: false, error: error.message },
            domainEvents,
            uiCommands,
          };
        }
      }

      ledgerMutations.push({
        toolName,
        targetTable: 'strategy_board_items',
        targetId: itemId,
        targetKeyJson: { id: itemId, board_id: boardId, profile_id: profileId },
        operation: 'insert',
        preImageJson: null,
        postImageJson: dbRow,
      });

      emitEvent({
        event: 'board:updated',
        source: 'agent_tool',
        toolName,
        itemId,
        groupName,
        shortcode: refShortcode || undefined,
        highlightIds: [itemId],
      });

      return {
        toolName,
        ok: true,
        response: { ok: true, action: 'pin', id: itemId, boardId, profileId, title, groupName },
        receipt: {
          id: `rcpt_${crypto.randomUUID().slice(0, 8)}`,
          toolName,
          label: `Pinned "${title}" to Strategy Board`,
          detail: groupName,
          targetView: 'aiboard',
          groupName,
          itemId,
          shortcode: refShortcode || undefined,
          domainEvent: 'board:updated',
          createdItem: normalizeBoardItemResponse(dbRow) as unknown as Record<string, unknown>,
          undoMeta: { kind: 'board_delete', entityId: itemId },
        },
        domainEvents,
        uiCommands,
        ledgerMutations,
      };
    }

    if (action === 'group' || action === 'move') {
      const itemId = String(args.itemId || '').trim();
      if (!itemId) {
        return {
          toolName,
          ok: false,
          response: { ok: false, error: 'itemId is required to group or move a Strategy Board card.' },
          domainEvents,
          uiCommands,
        };
      }
      if (!supabase) {
        return {
          toolName,
          ok: false,
          response: { ok: false, error: 'Strategy Board storage is unavailable.' },
          domainEvents,
          uiCommands,
        };
      }
      const { data: existing, error: fetchErr } = await supabase
        .from('strategy_board_items')
        .select('*')
        .eq('id', itemId)
        .eq('user_id', userId)
        .eq('profile_id', profileId)
        .maybeSingle();

      if (fetchErr || !existing) {
        return {
          toolName,
          ok: false,
          response: { ok: false, error: 'Strategy Board card not found for this profile.' },
          domainEvents,
          uiCommands,
        };
      }

      const nextPayload = {
        ...(existing.payload && typeof existing.payload === 'object' ? existing.payload : {}),
        ...(args.groupName ? { group_name: String(args.groupName).trim().slice(0, 80) } : {}),
        ...(args.body !== undefined ? { body: String(args.body).trim().slice(0, 4000) } : {}),
      };
      const patch: Record<string, unknown> = {
        payload: nextPayload,
        updated_at: nowIso(),
      };
      if (args.posX !== undefined) patch.pos_x = sanitizeFiniteCoord(args.posX, existing.pos_x ?? 80);
      if (args.posY !== undefined) patch.pos_y = sanitizeFiniteCoord(args.posY, existing.pos_y ?? 80);
      if (args.title) patch.title = String(args.title).trim().slice(0, 180);

      const { error: updateErr } = await supabase
        .from('strategy_board_items')
        .update(patch)
        .eq('id', itemId)
        .eq('user_id', userId)
        .eq('profile_id', profileId);

      if (updateErr) {
        return {
          toolName,
          ok: false,
          response: { ok: false, error: updateErr.message },
          domainEvents,
          uiCommands,
        };
      }

      ledgerMutations.push({
        toolName,
        targetTable: 'strategy_board_items',
        targetId: itemId,
        targetKeyJson: { id: itemId, profile_id: profileId },
        operation: 'update',
        preImageJson: existing as Record<string, unknown>,
        postImageJson: { ...(existing as Record<string, unknown>), ...patch },
      });

      emitEvent({
        event: 'board:updated',
        source: 'agent_tool',
        toolName,
        itemId,
        groupName: String(nextPayload.group_name || ''),
        highlightIds: [itemId],
      });

      return {
        toolName,
        ok: true,
        response: { ok: true, action, itemId, profileId },
        receipt: {
          id: `rcpt_${crypto.randomUUID().slice(0, 8)}`,
          toolName,
          label: action === 'group' ? `Grouped board card` : `Moved board card`,
          targetView: 'aiboard',
          itemId,
          domainEvent: 'board:updated',
        },
        domainEvents,
        uiCommands,
        ledgerMutations,
      };
    }

    if (action === 'delete') {
      const itemId = String(args.itemId || '').trim();
      if (!itemId) {
        return {
          toolName,
          ok: false,
          response: { ok: false, error: 'itemId is required to delete a Strategy Board card.' },
          domainEvents,
          uiCommands,
        };
      }
      const confirmId = `confirm_board_delete_${itemId}`;
      if (!args.confirmed && !ctx.confirmedActionIds?.has(confirmId)) {
        return {
          toolName,
          ok: true,
          response: {
            ok: false,
            requiresConfirmation: true,
            message: 'Ask the user to confirm deleting this Strategy Board card.',
          },
          pendingConfirmation: {
            id: confirmId,
            actionType: 'board_delete',
            title: 'Delete Strategy Board card?',
            description: 'This permanently removes the selected card from your Strategy Board.',
            confirmLabel: 'Delete Card',
            targetId: itemId,
          },
          domainEvents,
          uiCommands,
        };
      }
      let existingBeforeDelete: Record<string, unknown> | null = null;
      if (supabase) {
        const { data: existingRow } = await supabase
          .from('strategy_board_items')
          .select('*')
          .eq('id', itemId)
          .eq('user_id', userId)
          .eq('profile_id', profileId)
          .maybeSingle();
        existingBeforeDelete = (existingRow as Record<string, unknown>) || null;

        const { error } = await supabase
          .from('strategy_board_items')
          .delete()
          .eq('id', itemId)
          .eq('user_id', userId)
          .eq('profile_id', profileId);
        if (error) {
          return {
            toolName,
            ok: false,
            response: { ok: false, error: error.message },
            domainEvents,
            uiCommands,
          };
        }
      }
      if (existingBeforeDelete) {
        ledgerMutations.push({
          toolName,
          targetTable: 'strategy_board_items',
          targetId: itemId,
          targetKeyJson: { id: itemId, profile_id: profileId },
          operation: 'delete',
          preImageJson: existingBeforeDelete,
          postImageJson: null,
        });
      }
      emitEvent({
        event: 'board:updated',
        source: 'agent_tool',
        toolName,
        itemId,
      });
      return {
        toolName,
        ok: true,
        response: { ok: true, action: 'delete', itemId },
        receipt: {
          id: `rcpt_${crypto.randomUUID().slice(0, 8)}`,
          toolName,
          label: 'Deleted Strategy Board card',
          targetView: 'aiboard',
          itemId,
          domainEvent: 'board:updated',
        },
        domainEvents,
        uiCommands,
        ledgerMutations,
      };
    }

    return {
      toolName,
      ok: false,
      response: { ok: false, error: `Unsupported board_manage action "${action}".` },
      domainEvents,
      uiCommands,
    };
  }

  // =========================================================================
  // TOOL 10: timeline_manage (Profile-scoped Supabase timeline_items CRUD)
  // =========================================================================
  if (toolName === 'timeline_manage') {
    const action = String(args.action || 'list').trim().toLowerCase();
    const listTimelineFn = ctx.deps?.listTimelineItemsForUser ?? listTimelineItemsForUser;
    const insertTimelineFn = ctx.deps?.insertTimelineItemForUser ?? insertTimelineItemForUser;

    if (!userId) {
      return {
        toolName,
        ok: false,
        response: { ok: false, error: 'Sign in required to manage Timeline items.' },
        domainEvents,
        uiCommands,
      };
    }

    if (action === 'list') {
      const res = await listTimelineFn({
        userId,
        profileId,
        tabName: args.tabName ? String(args.tabName) : undefined,
        supabase,
      });
      return {
        toolName,
        ok: true,
        response: {
          ok: true,
          action: 'list',
          profileId,
          tabs: res.tabs,
          count: res.items.length,
          items: res.items.slice(0, 25).map((item: TimelineItemRow) => ({
            id: item.id,
            tab_name: item.tab_name,
            item_type: item.item_type,
            title: item.title,
            scheduled_date: item.scheduled_date || item.scheduled_for || null,
            status: item.status,
            ref_shortcode: item.ref_shortcode,
          })),
        },
        domainEvents,
        uiCommands,
      };
    }

    if (action === 'add') {
      const tabName = normalizeTimelineTabName(args.tabName || 'Upcoming');
      const itemType = normalizeTimelineItemType(args.itemType || 'task') || 'task';
      const title = String(args.title || 'Untitled Timeline Item').trim().slice(0, 240);
      const inserted = await insertTimelineFn({
        userId,
        profileId,
        tabName,
        itemType,
        title,
        notes: args.notes ? String(args.notes) : null,
        scheduledDate: args.scheduledDate ? String(args.scheduledDate) : null,
        refShortcode: args.refShortcode ? String(args.refShortcode) : null,
        status: normalizeTimelineStatus(args.status),
        supabase,
        nowIso,
      });

      ledgerMutations.push({
        toolName,
        targetTable: 'timeline_items',
        targetId: inserted.item.id,
        targetKeyJson: { id: inserted.item.id, profile_id: profileId },
        operation: 'insert',
        preImageJson: null,
        postImageJson: inserted.item as unknown as Record<string, unknown>,
      });

      emitEvent({
        event: 'timeline:updated',
        source: 'agent_tool',
        toolName,
        tabName: inserted.item.tab_name,
        itemId: inserted.item.id,
        shortcode: inserted.item.ref_shortcode || undefined,
      });

      return {
        toolName,
        ok: true,
        response: {
          ok: true,
          action: 'add',
          storage: inserted.storage,
          item: inserted.item,
        },
        receipt: {
          id: `rcpt_${crypto.randomUUID().slice(0, 8)}`,
          toolName,
          label: `Added "${title}" to ${inserted.item.tab_name}`,
          detail: inserted.item.scheduled_date || undefined,
          targetView: 'home',
          tabName: inserted.item.tab_name,
          itemId: inserted.item.id,
          domainEvent: 'timeline:updated',
          createdItem: inserted.item as unknown as Record<string, unknown>,
          undoMeta: { kind: 'timeline_delete', entityId: inserted.item.id },
        },
        domainEvents,
        uiCommands,
        ledgerMutations,
      };
    }

    if (action === 'schedule' || action === 'move') {
      const itemId = String(args.itemId || '').trim();
      if (!itemId) {
        return {
          toolName,
          ok: false,
          response: { ok: false, error: 'itemId is required to schedule or move a Timeline item.' },
          domainEvents,
          uiCommands,
        };
      }
      if (!supabase) {
        return {
          toolName,
          ok: false,
          response: { ok: false, error: 'Timeline database is unavailable.' },
          domainEvents,
          uiCommands,
        };
      }
      const { data: existingTimeline } = await supabase
        .from('timeline_items')
        .select('*')
        .eq('id', itemId)
        .eq('user_id', userId)
        .eq('profile_id', profileId)
        .maybeSingle();

      const patch: Record<string, unknown> = { updated_at: nowIso() };
      if (args.tabName) patch.tab_name = normalizeTimelineTabName(args.tabName);
      if (args.scheduledDate) {
        patch.scheduled_for = String(args.scheduledDate).trim().slice(0, 80);
      }
      if (args.status) patch.status = normalizeTimelineStatus(args.status);
      if (args.title) patch.title = String(args.title).trim().slice(0, 240);

      const { error } = await supabase
        .from('timeline_items')
        .update(patch)
        .eq('id', itemId)
        .eq('user_id', userId)
        .eq('profile_id', profileId);

      if (error) {
        return {
          toolName,
          ok: false,
          response: { ok: false, error: error.message },
          domainEvents,
          uiCommands,
        };
      }

      if (existingTimeline) {
        ledgerMutations.push({
          toolName,
          targetTable: 'timeline_items',
          targetId: itemId,
          targetKeyJson: { id: itemId, profile_id: profileId },
          operation: 'update',
          preImageJson: existingTimeline as Record<string, unknown>,
          postImageJson: { ...(existingTimeline as Record<string, unknown>), ...patch },
        });
      }

      emitEvent({
        event: 'timeline:updated',
        source: 'agent_tool',
        toolName,
        itemId,
        tabName: args.tabName ? normalizeTimelineTabName(args.tabName) : undefined,
      });

      return {
        toolName,
        ok: true,
        response: { ok: true, action, itemId },
        receipt: {
          id: `rcpt_${crypto.randomUUID().slice(0, 8)}`,
          toolName,
          label: action === 'schedule' ? 'Rescheduled Timeline item' : 'Moved Timeline item',
          targetView: 'home',
          itemId,
          domainEvent: 'timeline:updated',
        },
        domainEvents,
        uiCommands,
        ledgerMutations,
      };
    }

    if (action === 'delete') {
      const itemId = String(args.itemId || '').trim();
      if (!itemId) {
        return {
          toolName,
          ok: false,
          response: { ok: false, error: 'itemId is required to delete a Timeline item.' },
          domainEvents,
          uiCommands,
        };
      }
      const confirmId = `confirm_timeline_delete_${itemId}`;
      if (!args.confirmed && !ctx.confirmedActionIds?.has(confirmId)) {
        return {
          toolName,
          ok: true,
          response: {
            ok: false,
            requiresConfirmation: true,
            message: 'Ask user to confirm deleting this Timeline item.',
          },
          pendingConfirmation: {
            id: confirmId,
            actionType: 'timeline_delete',
            title: 'Delete Timeline item?',
            description: 'This permanently removes this entry from your Timeline schedule.',
            confirmLabel: 'Delete Item',
            targetId: itemId,
          },
          domainEvents,
          uiCommands,
        };
      }
      let existingBeforeDelete: Record<string, unknown> | null = null;
      if (supabase) {
        const { data: existingRow } = await supabase
          .from('timeline_items')
          .select('*')
          .eq('id', itemId)
          .eq('user_id', userId)
          .eq('profile_id', profileId)
          .maybeSingle();
        existingBeforeDelete = (existingRow as Record<string, unknown>) || null;

        const { error } = await supabase
          .from('timeline_items')
          .delete()
          .eq('id', itemId)
          .eq('user_id', userId)
          .eq('profile_id', profileId);
        if (error) {
          return {
            toolName,
            ok: false,
            response: { ok: false, error: error.message },
            domainEvents,
            uiCommands,
          };
        }
      }
      if (existingBeforeDelete) {
        ledgerMutations.push({
          toolName,
          targetTable: 'timeline_items',
          targetId: itemId,
          targetKeyJson: { id: itemId, profile_id: profileId },
          operation: 'delete',
          preImageJson: existingBeforeDelete,
          postImageJson: null,
        });
      }
      emitEvent({
        event: 'timeline:updated',
        source: 'agent_tool',
        toolName,
        itemId,
      });
      return {
        toolName,
        ok: true,
        response: { ok: true, action: 'delete', itemId },
        receipt: {
          id: `rcpt_${crypto.randomUUID().slice(0, 8)}`,
          toolName,
          label: 'Deleted Timeline item',
          targetView: 'home',
          itemId,
          domainEvent: 'timeline:updated',
        },
        domainEvents,
        uiCommands,
        ledgerMutations,
      };
    }

    return {
      toolName,
      ok: false,
      response: { ok: false, error: `Unsupported timeline_manage action "${action}".` },
      domainEvents,
      uiCommands,
    };
  }

  // =========================================================================
  // TOOL 11: image_notes_manage (user_image_notes scoped by verified userId + profileId)
  // =========================================================================
  if (toolName === 'image_notes_manage') {
    const action = String(args.action || 'list').trim().toLowerCase();
    const listFn = ctx.deps?.listImageNotesService ?? listImageNotesService;
    const updateFn = ctx.deps?.updateImageNoteService ?? updateImageNoteService;
    const deleteFn = ctx.deps?.deleteImageNoteService ?? deleteImageNoteService;

    if (!userId) {
      return {
        toolName,
        ok: false,
        response: { ok: false, error: 'Sign in required to access Visual Image Notes.' },
        domainEvents,
        uiCommands,
      };
    }

    if (action === 'list') {
      const res = await listFn(userId, {
        profileId,
        targetType: args.targetType,
        targetId: args.targetId,
      });
      if (!res.body.ok) {
        return {
          toolName,
          ok: false,
          response: { ok: false, error: res.body.error },
          domainEvents,
          uiCommands,
        };
      }
      return {
        toolName,
        ok: true,
        response: {
          ok: true,
          action: 'list',
          count: res.body.notes.length,
          notes: res.body.notes.slice(0, 20).map((n) => ({
            id: n.id,
            note_text: n.note_text,
            target_type: n.target_type,
            target_id: n.target_id,
            target_label: n.target_label,
            tags: n.tags,
            image_url: n.image_url,
          })),
        },
        domainEvents,
        uiCommands,
      };
    }

    if (action === 'attach' || action === 'update') {
      const noteId = String(args.noteId || '').trim();
      if (!noteId) {
        return {
          toolName,
          ok: false,
          response: { ok: false, error: 'noteId is required to attach or update an Image Note.' },
          domainEvents,
          uiCommands,
        };
      }
      let existingNote: Record<string, unknown> | null = null;
      if (supabase) {
        const { data: existingRow } = await supabase
          .from('user_image_notes')
          .select('*')
          .eq('id', noteId)
          .eq('user_id', userId)
          .maybeSingle();
        existingNote = (existingRow as Record<string, unknown>) || null;
      }
      const res = await updateFn(userId, noteId, {
        noteText: args.noteText,
        targetType: args.targetType,
        targetId: args.targetId,
        targetLabel: args.targetLabel,
        tags: args.tags,
      });
      if (!res.body.ok) {
        return {
          toolName,
          ok: false,
          response: { ok: false, error: res.body.error },
          domainEvents,
          uiCommands,
        };
      }
      if (existingNote) {
        ledgerMutations.push({
          toolName,
          targetTable: 'user_image_notes',
          targetId: noteId,
          targetKeyJson: { id: noteId, profile_id: profileId },
          operation: 'update',
          preImageJson: existingNote,
          postImageJson: res.body.note as unknown as Record<string, unknown>,
        });
      }
      emitEvent({
        event: 'image_notes:updated',
        source: 'agent_tool',
        toolName,
        itemId: noteId,
      });
      return {
        toolName,
        ok: true,
        response: { ok: true, action, note: res.body.note },
        receipt: {
          id: `rcpt_${crypto.randomUUID().slice(0, 8)}`,
          toolName,
          label: action === 'attach' ? 'Attached Visual Image Note' : 'Updated Visual Image Note',
          targetView: 'studio',
          itemId: noteId,
          domainEvent: 'image_notes:updated',
        },
        domainEvents,
        uiCommands,
        ledgerMutations,
      };
    }

    if (action === 'delete') {
      const noteId = String(args.noteId || '').trim();
      if (!noteId) {
        return {
          toolName,
          ok: false,
          response: { ok: false, error: 'noteId is required to delete an Image Note.' },
          domainEvents,
          uiCommands,
        };
      }
      const confirmId = `confirm_image_note_delete_${noteId}`;
      if (!args.confirmed && !ctx.confirmedActionIds?.has(confirmId)) {
        return {
          toolName,
          ok: true,
          response: {
            ok: false,
            requiresConfirmation: true,
            message: 'Ask user to confirm deleting this Visual Image Note.',
          },
          pendingConfirmation: {
            id: confirmId,
            actionType: 'image_note_delete',
            title: 'Delete Visual Image Note?',
            description: 'This permanently deletes the visual reference note and its stored image.',
            confirmLabel: 'Delete Note',
            targetId: noteId,
          },
          domainEvents,
          uiCommands,
        };
      }
      let existingBeforeDelete: Record<string, unknown> | null = null;
      if (supabase) {
        const { data: existingRow } = await supabase
          .from('user_image_notes')
          .select('*')
          .eq('id', noteId)
          .eq('user_id', userId)
          .maybeSingle();
        existingBeforeDelete = (existingRow as Record<string, unknown>) || null;
      }
      const res = await deleteFn(userId, noteId);
      if (!res.body.ok) {
        return {
          toolName,
          ok: false,
          response: { ok: false, error: res.body.error },
          domainEvents,
          uiCommands,
        };
      }
      if (existingBeforeDelete) {
        ledgerMutations.push({
          toolName,
          targetTable: 'user_image_notes',
          targetId: noteId,
          targetKeyJson: { id: noteId, profile_id: profileId },
          operation: 'delete',
          preImageJson: existingBeforeDelete,
          postImageJson: null,
        });
      }
      emitEvent({
        event: 'image_notes:updated',
        source: 'agent_tool',
        toolName,
        itemId: noteId,
      });
      return {
        toolName,
        ok: true,
        response: { ok: true, action: 'delete', noteId },
        receipt: {
          id: `rcpt_${crypto.randomUUID().slice(0, 8)}`,
          toolName,
          label: 'Deleted Visual Image Note',
          targetView: 'studio',
          itemId: noteId,
          domainEvent: 'image_notes:updated',
        },
        domainEvents,
        uiCommands,
        ledgerMutations,
      };
    }

    return {
      toolName,
      ok: false,
      response: { ok: false, error: `Unsupported image_notes_manage action "${action}".` },
      domainEvents,
      uiCommands,
    };
  }

  // =========================================================================
  // TOOL 12: creator_intelligence_read (Taste + Playbook + Pipeline + Pulse + optional Web)
  // =========================================================================
  if (toolName === 'creator_intelligence_read') {
    const includeTaste = args.includeTaste !== false;
    const includePlaybook = args.includePlaybook !== false;
    const includePipeline = args.includePipeline !== false;
    const includePulse = args.includePulse !== false;
    const topic = String(args.topic || ctx.niche || '').trim();
    const liveWebQuery = String(args.liveWebQuery || '').trim();

    const getTasteFn = ctx.deps?.getRadarTasteProfile ?? getRadarTasteProfile;
    const retrievePlaybookFn = ctx.deps?.retrieveViralPatternContext ?? retrieveViralPatternContext;
    const webSearchFn =
      ctx.deps?.executeIsolatedGoogleSearchGrounding ?? executeIsolatedGoogleSearchGrounding;

    const [tasteResult, playbookResult, webResult] = await Promise.all([
      includeTaste && userId
        ? getTasteFn({ userId, profileId, supabase: supabase ?? undefined }).catch(() => null)
        : Promise.resolve(null),
      includePlaybook && userId
        ? retrievePlaybookFn({
            userId,
            profileId,
            activeNiches: ctx.niche ? [ctx.niche] : undefined,
            topicHint: topic || undefined,
          }).catch(() => null)
        : Promise.resolve(null),
      liveWebQuery
        ? webSearchFn({ query: liveWebQuery, nicheContext: ctx.niche }).catch(() => null)
        : Promise.resolve(null),
    ]);

    const snapshot = ctx.workspaceSnapshotData || {};
    let pipelineSummary: Record<string, unknown> | undefined;
    if (includePipeline) {
      const scripts = Array.isArray(snapshot.savedScripts) ? snapshot.savedScripts : [];
      const stageCounts: Record<string, number> = {};
      for (const s of scripts) {
        const stage = String(s?.pipelineStage || s?.status || 'idea').toLowerCase();
        stageCounts[stage] = (stageCounts[stage] || 0) + 1;
      }
      pipelineSummary = {
        totalScripts: scripts.length,
        stageCounts,
        recentTitles: scripts.slice(0, 6).map((s: any) => ({
          id: s.id,
          title: s.title,
          stage: s.pipelineStage || s.status || 'idea',
        })),
      };
    }

    let pulseSummary: Record<string, unknown> | undefined;
    if (includePulse) {
      const igPulse = snapshot.instagramPulse || snapshot.igPulse || null;
      const outlierInsight = igPulse ? detectPulseOutlierInsight(igPulse) : null;
      pulseSummary = igPulse
        ? {
            connected: true,
            username: igPulse.username || null,
            followersCount: igPulse.followersCount ?? null,
            outlierInsight,
          }
        : { connected: false };
    }

    const webSources = Array.isArray((webResult as any)?.sources)
      ? ((webResult as any).sources as Array<{ title: string; uri: string }>)
      : [];

    return {
      toolName,
      ok: true,
      response: {
        ok: true,
        profileId,
        tasteDna: tasteResult
          ? {
              positiveCount: tasteResult.moreLikeThisCount,
              negativeCount: tasteResult.lessLikeThisCount,
              topFormats: tasteResult.summary?.topFormats || [],
              topTopics: [...(tasteResult.summary?.topAngles || []), ...(tasteResult.summary?.topClusters || [])],
              avoidedFormats: Object.entries(tasteResult.tasteVector?.formats || {})
                .filter(([, s]) => typeof s === 'number' && s < 0)
                .map(([f]) => f),
            }
          : null,
        viralPlaybook: playbookResult
          ? {
              promptBlock: String((playbookResult as any)?.promptBlock || '').slice(0, 1800),
              patternCount: Array.isArray((playbookResult as any)?.patterns)
                ? (playbookResult as any).patterns.length
                : 0,
            }
          : null,
        pipeline: pipelineSummary,
        instagramPulse: pulseSummary,
        liveWeb: webResult
          ? {
              summary: String((webResult as any)?.summary || '').slice(0, 1400),
              sources: webSources,
            }
          : null,
      },
      webSources,
      domainEvents,
      uiCommands,
    };
  }

  // =========================================================================
  // TOOL 13: radar_taste_calibrate (Tunes user_radar_taste + invalidates Brain cache)
  // =========================================================================
  if (toolName === 'radar_taste_calibrate') {
    if (!userId) {
      return {
        toolName,
        ok: false,
        response: { ok: false, error: 'Sign in required to calibrate VideoRadar Taste DNA.' },
        domainEvents,
        uiCommands,
      };
    }

    const rawSignal = String(args.signal || 'more_like_this').trim().toLowerCase();
    const signal: 'more_like_this' | 'less_like_this' | 'remove' =
      rawSignal === 'less_like_this' || rawSignal === 'hide'
        ? 'less_like_this'
        : rawSignal === 'remove'
          ? 'remove'
          : 'more_like_this';

    const format = args.format ? normalizeVideoRadarFormat(args.format) : 'all';
    const topic = String(args.topic || '').trim();
    const style = String(args.style || '').trim();
    const shortcode = String(args.shortcode || `taste_${Date.now()}`).trim();

    const recordFeedbackFn = ctx.deps?.recordRadarFeedback ?? recordRadarFeedback;
    const recomputeFn = ctx.deps?.recomputeTasteProfile ?? recomputeTasteProfile;
    const invalidateCacheFn = ctx.deps?.invalidateBrainCache ?? invalidateBrainCache;

    try {
      let existingFeedback: Record<string, unknown> | null = null;
      if (supabase) {
        const canonicalLookup = await supabase
          .from('user_radar_feedback')
          .select('*')
          .eq('user_id', userId)
          .eq('profile_id', profileId)
          .eq('shortcode', shortcode)
          .maybeSingle();
        if (!canonicalLookup.error) {
          existingFeedback = (canonicalLookup.data as Record<string, unknown>) || null;
        } else {
          const legacyLookup = await supabase
            .from('user_radar_feedback')
            .select('*')
            .eq('user_id', userId)
            .eq('profile_id', profileId)
            .eq('video_id', shortcode)
            .maybeSingle();
          existingFeedback = (legacyLookup.data as Record<string, unknown>) || null;
        }
      }

      await recordFeedbackFn({
        userId,
        profileId,
        videoId: shortcode,
        signal,
        reelMetadata: {
          video_format: format !== 'all' ? format : undefined,
          editing_style: style || undefined,
          niche: topic || ctx.niche || undefined,
          caption: [topic, style, format !== 'all' ? format : ''].filter(Boolean).join(' '),
        } as any,
        supabase: supabase ?? undefined,
      });

      const updatedProfile = await recomputeFn({
        userId,
        profileId,
        supabase: supabase ?? undefined,
      });

      invalidateCacheFn(userId);

      ledgerMutations.push({
        toolName,
        targetTable: 'user_radar_feedback',
        targetId: shortcode,
        targetKeyJson: { profile_id: profileId, shortcode },
        operation: existingFeedback ? 'update' : 'insert',
        preImageJson: existingFeedback,
        postImageJson: {
          user_id: userId,
          profile_id: profileId,
          shortcode,
          signal,
        },
      });

      emitEvent({
        event: 'radar:updated',
        source: 'agent_tool',
        toolName,
        profileId,
      });

      return {
        toolName,
        ok: true,
        response: {
          ok: true,
          signal,
          format,
          topic,
          tasteSummary: updatedProfile?.summary || null,
        },
        receipt: {
          id: `rcpt_${crypto.randomUUID().slice(0, 8)}`,
          toolName,
          label: 'Calibrated VideoRadar Taste DNA',
          detail: [signal.replace(/_/g, ' '), format !== 'all' ? format.replace(/_/g, ' ') : topic]
            .filter(Boolean)
            .join(' · '),
          targetView: 'radar',
          domainEvent: 'radar:updated',
        },
        domainEvents,
        uiCommands,
        ledgerMutations,
      };
    } catch (err) {
      return {
        toolName,
        ok: false,
        response: { ok: false, error: err instanceof Error ? err.message : 'Taste calibration failed.' },
        domainEvents,
        uiCommands,
      };
    }
  }

  // =========================================================================
  // TOOL 14: niche_and_onboarding_engine (Status + Cost-Guarded Starter War Room Autopilot)
  // =========================================================================
  if (toolName === 'niche_and_onboarding_engine') {
    const action = String(args.action || 'status').trim().toLowerCase();

    if (action === 'bootstrap_workspace') {
      const nicheHint = String(args.niche || ctx.niche || '').trim().slice(0, 120) || 'Creator Growth';
      const handleOrUrl = String(args.handleOrUrl || '').trim().slice(0, 200);
      const platform = String(args.platform || '').trim().toLowerCase();
      const optionalContext = String(args.optionalContext || '').trim().slice(0, 600);
      const isAuthed = Boolean(ctx.isAuthenticated && userId && !userId.startsWith('guest'));
      const cooldownKey = `${userId}:${profileId}`;

      // Guardrail 1: Authenticated live handle scraping requires explicit confirmation + 24h cooldown
      let proposedBrandDna: Record<string, unknown> | null = null;
      let liveScrapeStatus: 'not_requested' | 'guest_warm_db_only' | 'cooldown_24h' | 'confirmed_and_analyzed' | 'insufficient_data' =
        'not_requested';
      let nicheLearningQueued = false;

      if (handleOrUrl) {
        if (!isAuthed) {
          // Guests ALWAYS stay strictly warm-DB-only (0 ScrapeCreators credits!)
          liveScrapeStatus = 'guest_warm_db_only';
        } else {
          // Check 24-hour cooldown (memory + Supabase niche_learning_jobs)
          const lastRunMs = liveBootstrapCooldownMap.get(cooldownKey) || 0;
          let withinCooldown = lastRunMs > 0 && Date.now() - lastRunMs < BOOTSTRAP_COOLDOWN_MS;
          if (!withinCooldown && supabase) {
            try {
              const cutoffIso = new Date(Date.now() - BOOTSTRAP_COOLDOWN_MS).toISOString();
              const { data: recentJobs } = await supabase
                .from('niche_learning_jobs')
                .select('id, created_at')
                .eq('user_id', userId)
                .eq('profile_id', profileId)
                .gte('created_at', cutoffIso)
                .limit(1);
              if (Array.isArray(recentJobs) && recentJobs.length > 0) {
                withinCooldown = true;
              }
            } catch {
              // ignore lookup failure; in-memory cooldown still enforces guard
            }
          }

          if (withinCooldown) {
            liveScrapeStatus = 'cooldown_24h';
          } else {
            const confirmId = `confirm_onboarding_live_scrape_${handleOrUrl.toLowerCase().replace(/[^a-z0-9]/g, '').slice(0, 32)}`;
            if (!args.confirmed && !ctx.confirmedActionIds?.has(confirmId)) {
              return {
                toolName,
                ok: true,
                response: {
                  ok: false,
                  requiresConfirmation: true,
                  liveScrapeCreditsUsed: 0,
                  message: `Confirm live handle analysis for "${handleOrUrl}" before running external scraping. (I will propose Brand DNA updates for your review and never overwrite confirmed DNA silently.)`,
                },
                pendingConfirmation: {
                  id: confirmId,
                  actionType: 'onboarding_live_scrape',
                  title: `Analyze ${handleOrUrl} & build Starter War Room?`,
                  description:
                    'Runs a bounded brand profile scan (24h cooldown), proposes Brand DNA updates without overwriting confirmed settings, and seeds your Vault, Strategy Board, and Timeline in one undoable batch.',
                  confirmLabel: 'Analyze & Build War Room',
                  targetId: handleOrUrl,
                },
                domainEvents,
                uiCommands,
              };
            }

            // Confirmed + Authenticated + Outside 24h cooldown
            liveBootstrapCooldownMap.set(cooldownKey, Date.now());
            const analyzeFn = ctx.deps?.analyzeBrandPresence ?? analyzeBrandPresence;
            try {
              const brandRes = await analyzeFn({
                profileId,
                platform:
                  platform === 'instagram' || platform === 'youtube' || platform === 'tiktok' || platform === 'website'
                    ? platform
                    : undefined,
                handleOrUrl,
                optionalContext,
              });
              if (brandRes.status === 200 && brandRes.body.draftProfile) {
                proposedBrandDna = brandRes.body.draftProfile as unknown as Record<string, unknown>;
                liveScrapeStatus = 'confirmed_and_analyzed';
              } else {
                liveScrapeStatus = 'insufficient_data';
              }
            } catch {
              liveScrapeStatus = 'insufficient_data';
            }

            // Fire-and-forget async niche learning enqueue (<200ms — never awaits full discovery!)
            const enqueueFn = ctx.deps?.enqueueNicheLearningJob ?? enqueueNicheLearningJob;
            const resolvedNiche = String((proposedBrandDna as any)?.primaryNiche || nicheHint).trim();
            if (resolvedNiche) {
              nicheLearningQueued = true;
              void Promise.resolve(
                enqueueFn(
                  userId,
                  profileId,
                  {
                    niche: resolvedNiche,
                    targetAudience: String((proposedBrandDna as any)?.targetAudience || ''),
                    coreOffer: String((proposedBrandDna as any)?.businessModelAndOffer || ''),
                  },
                  {
                    triggeredBy: 'brain_v2_autopilot',
                    supabaseClient: supabase ?? undefined,
                  }
                )
              ).catch(() => undefined);
            }
          }
        }
      }

      // Warm-DB-first seeding: pull top 3 matching niche reels with 0 ScrapeCreators credits!
      const effectiveNiche = String((proposedBrandDna as any)?.primaryNiche || nicheHint).trim();
      const serveFeedFn = ctx.deps?.serveVideoRadarV2Feed ?? serveVideoRadarV2Feed;
      const saveVaultFn = ctx.deps?.saveUserVaultReel ?? saveUserVaultReel;
      const insertTimelineFn = ctx.deps?.insertTimelineItemForUser ?? insertTimelineItemForUser;

      let matchedReels: Array<{
        shortcode: string;
        title: string;
        creator_handle: string;
        views: number | null;
        outlier_score: number | null;
        thumb_url?: string | null;
      }> = [];

      try {
        const feedRes = await serveFeedFn({
          userId: userId || 'guest',
          profileId,
          primaryNiche: effectiveNiche,
          scope: 'for_you',
          formatFilter: 'all',
          minViews: 0,
          sortBy: 'outlier_score',
          keyword: effectiveNiche || undefined,
          batchSize: 6,
          page: 1,
          freshPull: false,
        });
        const rawReels = Array.isArray(feedRes.reels) ? feedRes.reels : [];
        matchedReels = rawReels.slice(0, 3).map((r: any) => ({
          shortcode: String(r.shortcode || '').trim(),
          title: String(r.title || r.caption || `${effectiveNiche} Breakout Reel`).slice(0, 140),
          creator_handle: String(r.creator_handle || '').replace(/^@+/, ''),
          views: typeof r.views === 'number' ? r.views : null,
          outlier_score: typeof r.outlier_score === 'number' ? r.outlier_score : null,
          thumb_url: r.thumb_r2_url || r.thumb_proxy_url || r.thumbnail_url || null,
        })).filter((r) => Boolean(r.shortcode));
      } catch {
        matchedReels = [];
      }

      // 1) Save top 3 warm reels to user_vault_reels (all under one undo batch)
      const savedVaultShortcodes: string[] = [];
      if (userId) {
        for (const reel of matchedReels) {
          try {
            await saveVaultFn({ userId, shortcode: reel.shortcode, savedFrom: 'starter_war_room' });
            savedVaultShortcodes.push(reel.shortcode);
            ledgerMutations.push({
              toolName,
              targetTable: 'user_vault_reels',
              targetId: reel.shortcode,
              targetKeyJson: { shortcode: reel.shortcode },
              operation: 'insert',
              preImageJson: null,
              postImageJson: { user_id: userId, shortcode: reel.shortcode, saved_from: 'starter_war_room' },
            });
          } catch {
            // Continue seeding remaining items even if one reel already exists
          }
        }
      }

      // 2) Pin "First 3 Video Ideas" starter cluster onto strategy_board_items
      const boardId = 'default-board';
      const clusterGroup = 'First 3 Video Ideas';
      const timestamp = nowIso();
      const starterIdeas = [
        {
          title: matchedReels[0]
            ? `Idea #1: Remix "${matchedReels[0].title.slice(0, 72)}"`
            : `Idea #1: Contrarian ${effectiveNiche} Myth-Buster`,
          body: matchedReels[0]
            ? `Inspired by @${matchedReels[0].creator_handle || 'creator'} (${matchedReels[0].shortcode}). Open with a 2-second visual pattern interrupt and deliver 1 crisp takeaway.`
            : `Challenge the #1 mistake beginners make in ${effectiveNiche} inside the first 3 seconds.`,
          refShortcode: matchedReels[0]?.shortcode || null,
          posX: 80,
          posY: 80,
        },
        {
          title: matchedReels[1]
            ? `Idea #2: Behind-the-Scenes Breakdown (${matchedReels[1].title.slice(0, 56)})`
            : `Idea #2: 45s Step-by-Step ${effectiveNiche} Walkthrough`,
          body: matchedReels[1]
            ? `Adapt the pacing from @${matchedReels[1].creator_handle || 'creator'} (${matchedReels[1].shortcode}) into a tight 3-beat proof story.`
            : `Show real proof in frame 1, then walk through the exact 3 steps viewers can copy tonight.`,
          refShortcode: matchedReels[1]?.shortcode || null,
          posX: 400,
          posY: 80,
        },
        {
          title: matchedReels[2]
            ? `Idea #3: Authority Proof & CTA (${matchedReels[2].title.slice(0, 60)})`
            : `Idea #3: High-Retention ${effectiveNiche} Hook Test`,
          body: matchedReels[2]
            ? `Reference @${matchedReels[2].creator_handle || 'creator'} (${matchedReels[2].shortcode}) and end with one specific comment CTA.`
            : `Lead with the before/after transformation and end with a save-worthy checklist.`,
          refShortcode: matchedReels[2]?.shortcode || null,
          posX: 720,
          posY: 80,
        },
      ];

      const seededBoardIds: string[] = [];
      for (const idea of starterIdeas) {
        const itemId = normalizeBoardItemUuid(undefined);
        const dbRow = {
          id: itemId,
          user_id: userId || 'guest',
          profile_id: profileId,
          board_id: boardId,
          item_type: 'note',
          ref_shortcode: idea.refShortcode,
          title: idea.title,
          payload: {
            body: idea.body,
            group_name: clusterGroup,
            is_selected: false,
            source: 'starter_war_room',
          },
          pos_x: idea.posX,
          pos_y: idea.posY,
          created_at: timestamp,
          updated_at: timestamp,
        };
        if (supabase && userId) {
          const { error } = await supabase.from('strategy_board_items').insert(dbRow);
          if (!error) {
            seededBoardIds.push(itemId);
            ledgerMutations.push({
              toolName,
              targetTable: 'strategy_board_items',
              targetId: itemId,
              targetKeyJson: { id: itemId, board_id: boardId, profile_id: profileId },
              operation: 'insert',
              preImageJson: null,
              postImageJson: dbRow,
            });
          }
        } else {
          seededBoardIds.push(itemId);
          ledgerMutations.push({
            toolName,
            targetTable: 'strategy_board_items',
            targetId: itemId,
            targetKeyJson: { id: itemId, board_id: boardId, profile_id: profileId },
            operation: 'insert',
            preImageJson: null,
            postImageJson: dbRow,
          });
        }
      }

      // 3) Add "Shoot #1 Tonight" to timeline_items
      const todayIso = timestamp.slice(0, 10);
      let timelineItemId: string | null = null;
      if (userId) {
        try {
          const inserted = await insertTimelineFn({
            userId,
            profileId,
            tabName: 'Upcoming',
            itemType: 'task',
            title: 'Shoot #1 Tonight',
            notes: `Starter War Room — film "${starterIdeas[0].title}" for ${effectiveNiche}.`,
            scheduledDate: todayIso,
            refShortcode: matchedReels[0]?.shortcode || null,
            status: 'active',
            supabase,
            nowIso,
          });
          timelineItemId = inserted.item.id;
          ledgerMutations.push({
            toolName,
            targetTable: 'timeline_items',
            targetId: inserted.item.id,
            targetKeyJson: { id: inserted.item.id, profile_id: profileId },
            operation: 'insert',
            preImageJson: null,
            postImageJson: inserted.item as unknown as Record<string, unknown>,
          });
        } catch {
          // non-fatal if timeline write unavailable
        }
      }

      if (savedVaultShortcodes.length > 0) {
        emitEvent({
          event: 'vault:updated',
          source: 'agent_tool',
          toolName,
          profileId,
        });
      }
      if (seededBoardIds.length > 0) {
        emitEvent({
          event: 'board:updated',
          source: 'agent_tool',
          toolName,
          groupName: clusterGroup,
          highlightIds: seededBoardIds,
          profileId,
        });
      }
      if (timelineItemId) {
        emitEvent({
          event: 'timeline:updated',
          source: 'agent_tool',
          toolName,
          tabName: 'Upcoming',
          itemId: timelineItemId,
          profileId,
        });
      }

      emitUi({
        command: 'navigate',
        targetView: 'aiboard',
      });
      if (seededBoardIds[0]) {
        emitUi({
          command: 'highlight_element',
          selector: seededBoardIds[0],
          label: 'Starter War Room Ready',
          durationMs: 3200,
        });
      }

      return {
        toolName,
        ok: true,
        response: {
          ok: true,
          action: 'bootstrap_workspace',
          niche: effectiveNiche,
          warmDbFirst: true,
          liveScrapeStatus,
          nicheLearningQueued,
          proposedBrandDna,
          dnaOverwritten: false,
          seeded: {
            vaultShortcodes: savedVaultShortcodes,
            boardCluster: clusterGroup,
            boardCardCount: seededBoardIds.length,
            boardItemIds: seededBoardIds,
            timelineItemId,
            timelineTask: timelineItemId ? 'Shoot #1 Tonight' : null,
          },
          matchedReels,
        },
        receipt: {
          id: `rcpt_${crypto.randomUUID().slice(0, 8)}`,
          toolName,
          label: `Launched Starter War Room (${effectiveNiche})`,
          detail: `${savedVaultShortcodes.length} Vault reels · ${seededBoardIds.length} Board ideas · 1 Timeline shoot`,
          targetView: 'aiboard',
          groupName: clusterGroup,
          itemId: seededBoardIds[0],
          domainEvent: 'board:updated',
          foundReels: matchedReels,
        },
        domainEvents,
        uiCommands,
        ledgerMutations,
      };
    }

    // Default action: 'status' (Auto-Read)
    const limit = Math.max(1, Math.min(10, Math.round(Number(args.limit || 3))));
    if (!userId || !ctx.isAuthenticated) {
      return {
        toolName,
        ok: true,
        response: {
          ok: true,
          action: 'status',
          status: 'idle',
          jobs: [],
          note: 'Niche Learning jobs are available for signed-in workspaces.',
        },
        domainEvents,
        uiCommands,
      };
    }

    if (!supabase) {
      return {
        toolName,
        ok: true,
        response: { ok: true, action: 'status', status: 'idle', jobs: [] },
        domainEvents,
        uiCommands,
      };
    }

    const { data, error } = await supabase
      .from('niche_learning_jobs')
      .select('id, status, niche, profile_id, total_videos, completed_videos, created_at, updated_at')
      .eq('user_id', userId)
      .order('created_at', { ascending: false })
      .limit(limit);

    if (error) {
      return {
        toolName,
        ok: false,
        response: { ok: false, error: error.message },
        domainEvents,
        uiCommands,
      };
    }

    const jobs = Array.isArray(data) ? data : [];
    const latestStatus = jobs[0]?.status || 'idle';
    return {
      toolName,
      ok: true,
      response: {
        ok: true,
        action: 'status',
        status: latestStatus,
        count: jobs.length,
        jobs,
      },
      domainEvents,
      uiCommands,
    };
  }

  // =========================================================================
  // TOOL 15: memory_and_preferences (Episodic recall + Confirm Voice/DNA rules + Agent Skills)
  // =========================================================================
  if (toolName === 'memory_and_preferences') {
    const action = String(args.action || 'propose_preference').trim().toLowerCase();

    if (action === 'list_episodic') {
      const listMemoriesFn = ctx.deps?.listActiveEpisodicMemories ?? listActiveEpisodicMemories;
      const memories = userId
        ? await listMemoriesFn({ userId, profileId, supabase: supabase ?? undefined })
        : [];
      return {
        toolName,
        ok: true,
        response: {
          ok: true,
          action: 'list_episodic',
          count: memories.length,
          precedenceRule: 'Explicit Creator DNA / workspace_settings ALWAYS override episodic learned facts.',
          undoAwareness: 'All workspace write mutations in each turn are recorded in a server-side Undo batch so users can 1-tap Undo.',
          memories: memories.map((m) => ({
            id: m.id,
            category: m.category,
            fact_key: m.fact_key,
            fact_text: m.fact_text,
            confidence: m.confidence,
            expires_at: m.expires_at,
          })),
        },
        domainEvents,
        uiCommands,
      };
    }

    if (action === 'analyze_script_performance') {
      const distillFn =
        ctx.deps?.distillAndPersistPerformanceRules ?? distillAndPersistPerformanceRules;
      const perfRes = await distillFn(
        {
          userId,
          profileId,
          scriptId: args.scriptId ? String(args.scriptId).trim() : null,
          scriptTitle: String(args.scriptTitle || args.value || 'Published Reel').trim(),
          scriptText: args.scriptText ? String(args.scriptText) : null,
          outcome: String(args.outcome || 'untested'),
          views: typeof args.views === 'number' ? args.views : null,
          likes: typeof args.likes === 'number' ? args.likes : null,
          comments: typeof args.comments === 'number' ? args.comments : null,
          saves: typeof args.saves === 'number' ? args.saves : null,
          shares: typeof args.shares === 'number' ? args.shares : null,
          followersGained:
            typeof args.followersGained === 'number' ? args.followersGained : null,
          creatorLesson: args.creatorLesson ? String(args.creatorLesson) : args.reason ? String(args.reason) : null,
        },
        { supabase: supabase ?? undefined }
      );
      return {
        toolName,
        ok: perfRes.ok,
        response: {
          action: 'analyze_script_performance',
          ...perfRes,
        },
        ...(perfRes.ok && perfRes.learnedRules.length > 0
          ? {
              receipt: {
                id: `rcpt_${crypto.randomUUID().slice(0, 8)}`,
                toolName,
                label: `Learned ${perfRes.learnedRules.length} performance rule${perfRes.learnedRules.length === 1 ? '' : 's'} into Brain Memory`,
                detail: perfRes.learnedRules.map((r) => r.ruleText).join(' · ').slice(0, 120),
                targetView: 'studio' as const,
                itemId: args.scriptId ? String(args.scriptId).trim() : undefined,
                domainEvent: null,
              },
            }
          : {}),
        domainEvents,
        uiCommands,
      };
    }

    if (action === 'activate_skill') {
      const skillName = String(args.skillName || '').trim().slice(0, 80);
      const skillPrompt = String(args.skillPrompt || '').trim().slice(0, 4000);
      const skillSummary = String(args.skillSummary || '').trim().slice(0, 240);

      if (!skillName || !skillPrompt) {
        return {
          toolName,
          ok: false,
          response: { ok: false, error: 'skillName and skillPrompt are required to activate a specialist skill.' },
          domainEvents,
          uiCommands,
        };
      }

      const clientAction = {
        type: 'activate_or_train_skill',
        skillName,
        skillPrompt,
        skillSummary: skillSummary || `Specialist mode for ${skillName}`,
      };

      return {
        toolName,
        ok: true,
        response: { ok: true, action: 'activate_skill', skillName },
        clientAction,
        receipt: {
          id: `rcpt_${crypto.randomUUID().slice(0, 8)}`,
          toolName,
          label: `Activated skill "${skillName}"`,
          targetView: 'aiboard',
          domainEvent: null,
        },
        domainEvents,
        uiCommands,
      };
    }

    const proposal = normalizePreferenceProposal({
      category: args.category || 'memory_rule',
      value: args.value,
      reason: args.reason,
    });

    if (!proposal) {
      return {
        toolName,
        ok: false,
        response: {
          ok: false,
          error:
            'Provide a valid category ("taboo_word", "disliked_format", "disliked_style", "disliked_archetype", "memory_rule") and non-empty value.',
        },
        domainEvents,
        uiCommands,
      };
    }

    return {
      toolName,
      ok: true,
      response: {
        ok: true,
        action: 'propose_preference',
        requiresConfirmation: true,
        proposal,
      },
      preferenceProposal: proposal,
      domainEvents,
      uiCommands,
    };
  }

  // =========================================================================
  // TOOL 16: ui_pilot_command (Hand 2 Live UI Pilot)
  // =========================================================================
  if (toolName === 'ui_pilot_command') {
    const cmdType = String(args.command || '').trim().toLowerCase();
    let uiCmd: AgentUiCommand | null = null;
    let label = 'Updated UI view';
    let targetView: FourHandsActionReceipt['targetView'] = 'home';

    if (cmdType === 'navigate') {
      const rawView = String(args.targetView || 'home').trim().toLowerCase();
      const validViews = new Set([
        'home',
        'aiboard',
        'videoradar',
        'studio',
        'visual-studio',
        'vault',
        'sounds',
        'sfx',
        'sound-lab',
        'pulse',
        'video-analyzer',
        'dm-inbox',
        'pipeline',
        'calendar',
        'notes',
        'carousels',
        'brainstorm',
        'storyboard',
        'content-studio',
        'dna',
      ]);
      const view = (validViews.has(rawView) ? rawView : 'home') as Extract<
        AgentUiCommand,
        { command: 'navigate' }
      >['targetView'];
      const rawSubTarget = String(args.subTarget || '').trim().toLowerCase();
      const subTarget =
        rawSubTarget === 'sfx' || rawSubTarget === 'lab'
          ? (rawSubTarget as 'sfx' | 'lab')
          : undefined;
      const rawStudioMode = String(args.studioMode || '').trim().toLowerCase();
      const studioMode =
        rawStudioMode === 'filming' || rawStudioMode === 'pipeline' || rawStudioMode === 'editor'
          ? (rawStudioMode as 'editor' | 'pipeline' | 'filming')
          : undefined;
      uiCmd = {
        command: 'navigate',
        targetView: view,
        subTarget,
        studioMode,
        entityId: args.entityId ? String(args.entityId).trim() : undefined,
      };
      label = studioMode ? `Opened Studio (${studioMode} mode)` : `Navigated to ${view}`;
      targetView =
        view === 'videoradar' || view === 'pulse' || view === 'video-analyzer'
          ? 'radar'
          : view === 'sounds' || view === 'sfx' || view === 'sound-lab'
            ? 'sounds'
            : view === 'vault' || view === 'notes' || view === 'dm-inbox'
              ? 'vault'
              : view === 'aiboard' || view === 'content-studio'
                ? 'aiboard'
                : view === 'studio' ||
                    view === 'visual-studio' ||
                    view === 'carousels' ||
                    view === 'brainstorm' ||
                    view === 'storyboard'
                  ? 'studio'
                  : 'home';
    } else if (cmdType === 'radar_set_filters') {
      const minViews =
        typeof args.minViews === 'number' && Number.isFinite(args.minViews) && args.minViews >= 0
          ? Math.round(args.minViews)
          : undefined;
      const scope = args.scope ? normalizeVideoRadarScope(args.scope) : undefined;
      const videoFormat = args.videoFormat ? normalizeVideoRadarFormat(args.videoFormat) : undefined;
      const sortOrder = args.sortOrder ? normalizeSortOrderSafe(args.sortOrder) : undefined;
      uiCmd = {
        command: 'radar_set_filters',
        scope,
        minViews,
        videoFormat,
        sortOrder,
        autoFetch: args.autoFetch !== false,
      };
      const parts = [
        minViews ? `${Math.round(minViews / 1000)}K+` : null,
        videoFormat && videoFormat !== 'all' ? videoFormat.replace(/_/g, ' ') : null,
        scope || null,
      ].filter(Boolean);
      label = parts.length > 0 ? `Filtered VideoRadar (${parts.join(' · ')})` : 'Updated VideoRadar filters';
      targetView = 'radar';
    } else if (cmdType === 'open_entity') {
      const rawEntity = String(args.entityType || 'script').trim().toLowerCase();
      const validEntities = new Set([
        'reel',
        'script',
        'board_card',
        'sfx_cue',
        'image_note',
        'visual_project',
      ]);
      const entityType = (validEntities.has(rawEntity) ? rawEntity : 'script') as Extract<
        AgentUiCommand,
        { command: 'open_entity' }
      >['entityType'];
      const entityId = String(args.entityId || '').trim();
      if (!entityId) {
        return {
          toolName,
          ok: false,
          response: { ok: false, error: 'entityId is required for open_entity.' },
          domainEvents,
          uiCommands,
        };
      }
      uiCmd = { command: 'open_entity', entityType, entityId };
      label = `Opened ${entityType.replace(/_/g, ' ')}`;
      targetView =
        entityType === 'reel'
          ? 'radar'
          : entityType === 'board_card'
            ? 'aiboard'
            : entityType === 'visual_project'
              ? 'visual-studio'
              : 'studio';
    } else if (cmdType === 'highlight_element') {
      const selector = String(args.selector || args.entityId || '').trim();
      if (!selector) {
        return {
          toolName,
          ok: false,
          response: { ok: false, error: 'selector or entityId is required for highlight_element.' },
          domainEvents,
          uiCommands,
        };
      }
      uiCmd = {
        command: 'highlight_element',
        selector,
        label: args.label ? String(args.label).trim().slice(0, 80) : undefined,
        durationMs: typeof args.durationMs === 'number' ? Math.max(800, Math.min(8000, args.durationMs)) : 2600,
      };
      label = uiCmd.label || 'Highlighted item on screen';
    }

    if (!uiCmd) {
      return {
        toolName,
        ok: false,
        response: {
          ok: false,
          error: 'command must be one of: "navigate", "radar_set_filters", "open_entity", "highlight_element".',
        },
        domainEvents,
        uiCommands,
      };
    }

    emitUi(uiCmd);
    return {
      toolName,
      ok: true,
      response: { ok: true, dispatched: uiCmd },
      receipt: {
        id: `rcpt_${crypto.randomUUID().slice(0, 8)}`,
        toolName,
        label,
        targetView,
        domainEvent: null,
      },
      domainEvents,
      uiCommands,
    };
  }

  return {
    toolName,
    ok: false,
    response: { ok: false, error: `Unknown tool "${toolName}".` },
    domainEvents,
    uiCommands,
  };
}
