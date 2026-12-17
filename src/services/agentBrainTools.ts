import crypto from 'node:crypto';
import { Type, type FunctionDeclaration } from '@google/genai';
import type { SupabaseClient } from '@supabase/supabase-js';
import {
  analyzeReelWithAi,
  ensureReelTranscript,
  extractExactInstagramShortcode,
  getSupabaseAdminClient,
  runUniversalReelSearch,
} from './reelsDatabaseService.ts';
import {
  normalizeUniversalSearchScope,
  type UniversalSearchScope,
} from '../utils/universalSearchUtils.ts';
import {
  insertTimelineItemForUser,
  normalizeTimelineTabName,
  type TimelineItemRow,
} from '../routes/timelineItemsRoutes.ts';
import {
  ALL_AGENT_SCRIPT_FORMATS,
  convertTypedAgentScriptToBlueprint,
  type TypedAgentScriptPayload,
} from '../utils/agentScriptPipelineUtils.ts';
import { sanitizeSearchQuery } from '../routes/workspaceSearchRoutes.ts';
import type { AgentScriptFormat, ScriptBlueprint } from '../types/script.ts';

export const MAX_BRAIN_TOOL_CALLS = 5;

export type BrainToolName =
  | 'inspect_reel'
  | 'fetch_workspace_asset'
  | 'pin_to_board'
  | 'add_to_timeline'
  | 'write_to_script_studio'
  | 'search_videoradar';

export const BRAIN_TOOL_NAME_SET = new Set<string>([
  'inspect_reel',
  'fetch_workspace_asset',
  'pin_to_board',
  'add_to_timeline',
  'write_to_script_studio',
  'search_videoradar',
]);

export interface AgentFoundReelSummary {
  shortcode: string;
  title: string;
  creator_handle: string;
  views: number | null;
  outlier_score: number | null;
  thumb_url?: string | null;
}

export interface AgentExecutedActionReceipt {
  id: string;
  toolName: BrainToolName;
  label: string;
  detail?: string;
  targetView: 'aiboard' | 'home' | 'studio' | 'radar';
  tabName?: string;
  groupName?: string;
  itemId?: string;
  shortcode?: string;
  searchQuery?: string;
  cached?: boolean;
  domainEvent: 'board:updated' | 'timeline:updated' | 'scripts:updated' | 'vault:updated' | null;
  createdItem?: Record<string, unknown>;
  scriptBlueprint?: ScriptBlueprint;
  typedScript?: TypedAgentScriptPayload;
  foundReels?: AgentFoundReelSummary[];
}

export interface BrainToolExecutionContext {
  userId: string;
  profileId?: string;
  dnaEnvelopeBlock?: string;
  workspaceSnapshotData?: Record<string, any> | null;
  supabase?: SupabaseClient | null;
  deps?: {
    inspectTranscript?: (shortcode: string) => Promise<{ transcript: string; cached: boolean; creatorHandle?: string; title?: string }>;
    inspectBreakdown?: (
      shortcode: string,
      dnaEnvelopeBlock?: string
    ) => Promise<{
      transcript: string;
      breakdown: Record<string, unknown>;
      cached: boolean;
      creatorHandle?: string;
      title?: string;
    }>;
    searchVideoRadar?: (params: {
      query: string;
      scope: UniversalSearchScope;
      minViews?: number;
      limit?: number;
    }) => Promise<{
      reels: Array<{
        shortcode: string;
        title: string;
        creator_handle: string;
        views: number | null;
        outlier_score: number | null;
        thumb_r2_url?: string | null;
        thumb_proxy_url?: string | null;
      }>;
      cachedCount: number;
      liveFetched: boolean;
      creditsUsed: number;
    }>;
    insertTimelineItem?: typeof insertTimelineItemForUser;
    nowIso?: () => string;
  };
}

/**
 * The 5 synchronous Ecosystem Phase A ("The Brain") Gemini Function Declarations.
 */
export const ECOSYSTEM_BRAIN_TOOL_DECLARATIONS: FunctionDeclaration[] = [
  {
    name: 'inspect_reel',
    description:
      'Inspects an Instagram Reel by shortcode or URL. Checks Supabase cache first (0 credits if cached). Use mode="transcript_only" when the user only wants the transcript; use mode="full_breakdown" for full 6-part tactical analysis.',
    parameters: {
      type: Type.OBJECT,
      properties: {
        shortcode_or_url: {
          type: Type.STRING,
          description: 'Instagram Reel shortcode (e.g. DAbc123XYZ) or full Instagram Reel URL.',
        },
        mode: {
          type: Type.STRING,
          description: 'Either "transcript_only" or "full_breakdown".',
        },
      },
      required: ['shortcode_or_url', 'mode'],
    },
  },
  {
    name: 'fetch_workspace_asset',
    description:
      'Searches ONLY the user’s own Supabase workspace tables and saved local library (0 external API calls) for Reels, templates, scripts, hooks, board items, or timeline items.',
    parameters: {
      type: Type.OBJECT,
      properties: {
        asset_type: {
          type: Type.STRING,
          description:
            'One of: "reel", "template", "script", "hook", "board_item", "timeline_item".',
        },
        query: {
          type: Type.STRING,
          description: 'Search keyword or phrase (may be empty to fetch most recent items).',
        },
      },
      required: ['asset_type', 'query'],
    },
  },
  {
    name: 'pin_to_board',
    description:
      'Pins a Reel, breakdown, transcript, script, or strategy note directly into public.strategy_board_items so it appears live on the user’s AI Agent Board.',
    parameters: {
      type: Type.OBJECT,
      properties: {
        group_name: {
          type: Type.STRING,
          description: 'Board group/section name (e.g., "Hooks", "Inspiration", "Active Scripts").',
        },
        item_type: {
          type: Type.STRING,
          description: 'One of: "reel", "breakdown", "transcript", "script", "note".',
        },
        title: {
          type: Type.STRING,
          description: 'Concise card title.',
        },
        ref_shortcode: {
          type: Type.STRING,
          description: 'Optional Instagram Reel shortcode when pinning a Reel or its transcript/breakdown.',
        },
        payload: {
          type: Type.OBJECT,
          description: 'Structured details (body, transcript, hook, notes, creator_handle, etc.).',
          properties: {
            body: { type: Type.STRING },
            transcript: { type: Type.STRING },
            notes: { type: Type.STRING },
            creator_handle: { type: Type.STRING },
            hook: { type: Type.STRING },
          },
        },
      },
      required: ['group_name', 'item_type', 'title'],
    },
  },
  {
    name: 'add_to_timeline',
    description:
      'Adds a Reel, transcript, script, task, or note directly to Schedule & Focus → Timeline (public.timeline_items). Automatically creates any custom tab_name (e.g. "Inspiration") if it does not exist yet.',
    parameters: {
      type: Type.OBJECT,
      properties: {
        tab_name: {
          type: Type.STRING,
          description: 'Timeline tab name (e.g., "Upcoming", "Inspiration", "Hooks to Film").',
        },
        item_type: {
          type: Type.STRING,
          description: 'One of: "reel", "transcript", "script", "task", "note".',
        },
        title: {
          type: Type.STRING,
          description: 'Concise timeline item title.',
        },
        ref_shortcode: {
          type: Type.STRING,
          description: 'Optional Instagram Reel shortcode for inline video/transcript preview.',
        },
        scheduled_for: {
          type: Type.STRING,
          description: 'Optional ISO date (YYYY-MM-DD) or schedule label.',
        },
        payload: {
          type: Type.OBJECT,
          description: 'Structured item details (transcript, notes, breakdown, creator_handle, script_id, etc.).',
          properties: {
            transcript: { type: Type.STRING },
            notes: { type: Type.STRING },
            breakdown: { type: Type.STRING },
            creator_handle: { type: Type.STRING },
            script_id: { type: Type.STRING },
          },
        },
      },
      required: ['tab_name', 'item_type', 'title'],
    },
  },
  {
    name: 'write_to_script_studio',
    description:
      'Saves a complete, format-safe script directly into Script Studio preserving 100% of full_spoken_script verbatim. NEVER turns a talking_head script into a silent cinematic shot list.',
    parameters: {
      type: Type.OBJECT,
      properties: {
        title: {
          type: Type.STRING,
          description: 'Script title.',
        },
        format: {
          type: Type.STRING,
          description:
            'EXACT delivery format: "talking_head" | "voiceover_broll" | "hybrid" | "cinematic_shot_list".',
        },
        full_spoken_script: {
          type: Type.STRING,
          description:
            'The complete, verbatim spoken script text (must be preserved 100% verbatim for talking_head, voiceover_broll, and hybrid scripts).',
        },
        sections: {
          type: Type.ARRAY,
          description: 'Ordered timecoded script sections.',
          items: {
            type: Type.OBJECT,
            properties: {
              heading: { type: Type.STRING },
              timecode: { type: Type.STRING },
              spoken: { type: Type.STRING },
              visual: { type: Type.STRING },
              audio: { type: Type.STRING },
              onScreenText: { type: Type.STRING },
            },
            required: ['heading'],
          },
        },
      },
      required: ['title', 'format', 'full_spoken_script'],
    },
  },
  {
    name: 'search_videoradar',
    description:
      'Searches VideoRadar Reels across ANY topic, niche, brand, @creator, #hashtag, or Instagram audio link/ID. Queries cached Supabase global_reels first (0 credits) and makes at most 1 cached ScrapeCreators lookup (cache_max_age=7d) ONLY if local matches < 4. Does not alter Brand DNA.',
    parameters: {
      type: Type.OBJECT,
      properties: {
        query: {
          type: Type.STRING,
          description: 'Topic, brand, @creator handle, #hashtag, or audio ID/URL.',
        },
        scope: {
          type: Type.STRING,
          description: 'One of: "auto", "topic", "creator", "hashtag", "audio". Defaults to "auto".',
        },
        min_views: {
          type: Type.NUMBER,
          description: 'Optional minimum view count filter.',
        },
        limit: {
          type: Type.NUMBER,
          description: 'Max Reels to return (1-12, default 6).',
        },
      },
      required: ['query'],
    },
  },
];

export function describeBrainToolStep(toolName: string, args: Record<string, unknown>): string {
  switch (toolName) {
    case 'inspect_reel': {
      const mode = String(args.mode || 'transcript_only');
      const target = String(args.shortcode_or_url || '').slice(0, 42);
      return mode === 'full_breakdown'
        ? `Analyzing Reel ${target || '(cached check)'}`
        : `Transcribing Reel ${target || '(cached check)'}`;
    }
    case 'fetch_workspace_asset':
      return `Searching local workspace ${String(args.asset_type || 'assets')}${args.query ? ` for "${String(args.query).slice(0, 32)}"` : ''}`;
    case 'pin_to_board':
      return `Pinning "${String(args.title || 'Card').slice(0, 36)}" to Board → ${String(args.group_name || 'Board')}`;
    case 'add_to_timeline':
      return `Adding "${String(args.title || 'Item').slice(0, 36)}" to Timeline → ${normalizeTimelineTabName(args.tab_name)}`;
    case 'write_to_script_studio':
      return `Saving "${String(args.title || 'Script').slice(0, 36)}" to Script Studio`;
    case 'search_videoradar':
      return `Searching VideoRadar for "${String(args.query || '').slice(0, 36)}"`;
    default:
      return `Running ${toolName.replace(/_/g, ' ')}`;
  }
}

function normalizeBrainScriptFormat(raw: unknown): AgentScriptFormat {
  const cleaned = String(raw || '')
    .trim()
    .toLowerCase() as AgentScriptFormat;
  return ALL_AGENT_SCRIPT_FORMATS.includes(cleaned) ? cleaned : 'talking_head';
}

function sanitizePlainObj(raw: unknown): Record<string, unknown> {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return {};
  return raw as Record<string, unknown>;
}

/**
 * Executes one of the 5 synchronous Ecosystem Brain tools.
 */
export async function executeBrainToolCall(
  toolName: BrainToolName,
  rawArgs: Record<string, unknown>,
  ctx: BrainToolExecutionContext
): Promise<{
  toolResponse: Record<string, unknown>;
  receipt?: AgentExecutedActionReceipt;
  stepLabel: string;
}> {
  const args = sanitizePlainObj(rawArgs);
  const supabase = ctx.supabase !== undefined ? ctx.supabase : getSupabaseAdminClient();
  const nowIso = ctx.deps?.nowIso ?? (() => new Date().toISOString());

  switch (toolName) {
    case 'inspect_reel': {
      const rawInput = String(args.shortcode_or_url || '').trim();
      const shortcode = extractExactInstagramShortcode(rawInput);
      const mode =
        String(args.mode || '').trim().toLowerCase() === 'full_breakdown'
          ? 'full_breakdown'
          : 'transcript_only';

      if (!shortcode) {
        return {
          stepLabel: 'Could not resolve Reel shortcode',
          toolResponse: {
            ok: false,
            error: 'Provide a valid Instagram Reel shortcode or URL.',
          },
        };
      }

      // 1. ZERO-WASTE CHECK: Read Supabase `global_reels` first before invoking any external/AI pipeline
      let cachedRow: Record<string, unknown> | null = null;
      if (supabase) {
        try {
          const { data } = await supabase
            .from('global_reels')
            .select('shortcode, title, creator_handle, caption, views, outlier_score, transcript, ai_breakdown, thumb_r2_url')
            .eq('shortcode', shortcode)
            .limit(1)
            .maybeSingle();
          if (data && typeof data === 'object') {
            cachedRow = data as Record<string, unknown>;
          }
        } catch {
          // Non-fatal; proceed to pipeline
        }
      }

      const cachedHandle =
        typeof cachedRow?.creator_handle === 'string' && cachedRow.creator_handle.trim()
          ? `@${cachedRow.creator_handle.replace(/^@/, '').trim()}`
          : '';
      const cachedTitle =
        typeof cachedRow?.title === 'string' && cachedRow.title.trim()
          ? cachedRow.title.trim()
          : '';
      const cachedTranscript =
        typeof cachedRow?.transcript === 'string' ? cachedRow.transcript.trim() : '';
      const cachedBreakdown =
        cachedRow?.ai_breakdown && typeof cachedRow.ai_breakdown === 'object'
          ? (cachedRow.ai_breakdown as Record<string, unknown>)
          : null;

      if (mode === 'transcript_only') {
        if (cachedTranscript) {
          const label = `Transcribed ${cachedHandle || shortcode} (cached)`;
          return {
            stepLabel: label,
            toolResponse: {
              ok: true,
              cached: true,
              mode: 'transcript_only',
              shortcode,
              creator_handle: cachedHandle,
              title: cachedTitle || `Reel ${shortcode}`,
              transcript: cachedTranscript,
            },
            receipt: {
              id: `receipt-inspect-${shortcode}-${Date.now()}`,
              toolName: 'inspect_reel',
              label: `Transcribed ${cachedHandle || shortcode}`,
              detail: 'Loaded instantly from Supabase cache (0 credits)',
              targetView: 'radar',
              shortcode,
              cached: true,
              domainEvent: null,
            },
          };
        }

        const trResult = ctx.deps?.inspectTranscript
          ? await ctx.deps.inspectTranscript(shortcode)
          : await (async () => {
              const res = await ensureReelTranscript(shortcode);
              return {
                transcript: res.transcript,
                cached: res.cached,
                creatorHandle: res.reel?.creator_handle || undefined,
                title: res.reel?.title || undefined,
              };
            })();

        const resolvedHandle = trResult.creatorHandle
          ? `@${trResult.creatorHandle.replace(/^@/, '').trim()}`
          : cachedHandle || shortcode;

        return {
          stepLabel: `Transcribed ${resolvedHandle}`,
          toolResponse: {
            ok: true,
            cached: trResult.cached,
            mode: 'transcript_only',
            shortcode,
            creator_handle: resolvedHandle,
            title: trResult.title || cachedTitle || `Reel ${shortcode}`,
            transcript: trResult.transcript || '(No spoken audio transcript detected in this Reel.)',
          },
          receipt: {
            id: `receipt-inspect-${shortcode}-${Date.now()}`,
            toolName: 'inspect_reel',
            label: `Transcribed ${resolvedHandle}`,
            detail: trResult.cached ? 'Cached transcript' : 'Extracted via R2-first pipeline',
            targetView: 'radar',
            shortcode,
            cached: trResult.cached,
            domainEvent: null,
          },
        };
      }

      // mode === 'full_breakdown'
      if (cachedBreakdown && Object.keys(cachedBreakdown).length > 0) {
        const label = `Analyzed ${cachedHandle || shortcode} (cached)`;
        return {
          stepLabel: label,
          toolResponse: {
            ok: true,
            cached: true,
            mode: 'full_breakdown',
            shortcode,
            creator_handle: cachedHandle,
            title: cachedTitle || `Reel ${shortcode}`,
            transcript: cachedTranscript,
            ai_breakdown: cachedBreakdown,
          },
          receipt: {
            id: `receipt-analyze-${shortcode}-${Date.now()}`,
            toolName: 'inspect_reel',
            label: `Analyzed ${cachedHandle || shortcode}`,
            detail: 'Loaded cached breakdown from Supabase (0 credits)',
            targetView: 'radar',
            shortcode,
            cached: true,
            domainEvent: null,
          },
        };
      }

      const fullResult = ctx.deps?.inspectBreakdown
        ? await ctx.deps.inspectBreakdown(shortcode, ctx.dnaEnvelopeBlock)
        : await (async () => {
            const res = await analyzeReelWithAi(shortcode, {
              force: false,
              dnaEnvelopeBlock: ctx.dnaEnvelopeBlock,
            });
            return {
              transcript: res.reel?.transcript || '',
              breakdown: res.breakdown as unknown as Record<string, unknown>,
              cached: res.cached,
              creatorHandle: res.reel?.creator_handle || undefined,
              title: res.reel?.title || undefined,
            };
          })();

      const resolvedHandle = fullResult.creatorHandle
        ? `@${fullResult.creatorHandle.replace(/^@/, '').trim()}`
        : cachedHandle || shortcode;

      return {
        stepLabel: `Analyzed ${resolvedHandle}`,
        toolResponse: {
          ok: true,
          cached: fullResult.cached,
          mode: 'full_breakdown',
          shortcode,
          creator_handle: resolvedHandle,
          title: fullResult.title || cachedTitle || `Reel ${shortcode}`,
          transcript: fullResult.transcript,
          ai_breakdown: fullResult.breakdown,
        },
        receipt: {
          id: `receipt-analyze-${shortcode}-${Date.now()}`,
          toolName: 'inspect_reel',
          label: `Analyzed ${resolvedHandle}`,
          detail: fullResult.cached ? 'Cached 6-part breakdown' : 'Brand-DNA tactical breakdown ready',
          targetView: 'radar',
          shortcode,
          cached: fullResult.cached,
          domainEvent: null,
        },
      };
    }

    case 'fetch_workspace_asset': {
      const assetType = String(args.asset_type || 'reel').trim().toLowerCase();
      const query = sanitizeSearchQuery(args.query || '');
      const matches: Array<Record<string, unknown>> = [];
      let storeStatus: 'ok' | 'error' = 'ok';
      let storeError: string | undefined;

      // Strictly query internal Supabase tables ONLY (0 external ScrapeCreators calls!)
      if (supabase) {
        try {
          if (assetType === 'reel') {
            let q = supabase
              .from('global_reels')
              .select('shortcode, title, creator_handle, views, outlier_score, caption, transcript, media_unavailable')
              .gt('views', 0)
              .order('outlier_score', { ascending: false, nullsFirst: false })
              .limit(10);
            if (query) {
              q = q.or(`title.ilike.%${query}%,creator_handle.ilike.%${query}%,shortcode.ilike.%${query}%`);
            }
            const { data, error } = await q;
            if (error) {
              storeStatus = 'error';
              storeError = `Failed reading saved reels: ${error.message}`;
            } else if (Array.isArray(data)) {
              for (const row of data as Array<Record<string, unknown>>) {
                if (row.media_unavailable === true) continue;
                matches.push({
                  type: 'reel',
                  shortcode: row.shortcode,
                  title: row.title || `Reel ${row.shortcode}`,
                  creator_handle: row.creator_handle,
                  views: row.views,
                  has_transcript: Boolean(row.transcript),
                });
                if (matches.length >= 8) break;
              }
            }
          } else if (assetType === 'board_item' && ctx.userId) {
            let q = supabase
              .from('strategy_board_items')
              .select('id, board_id, item_type, title, body, ref_id')
              .eq('user_id', ctx.userId)
              .order('updated_at', { ascending: false })
              .limit(8);
            if (query) {
              q = q.or(`title.ilike.%${query}%,body.ilike.%${query}%`);
            }
            const { data, error } = await q;
            if (error) {
              storeStatus = 'error';
              storeError = `Failed reading board items: ${error.message}`;
            } else if (Array.isArray(data)) {
              for (const row of data) matches.push({ type: 'board_item', ...(row as object) });
            }
          } else if (assetType === 'timeline_item' && ctx.userId) {
            let q = supabase
              .from('timeline_items')
              .select('*')
              .eq('user_id', ctx.userId)
              .order('created_at', { ascending: false })
              .limit(8);
            if (query) {
              q = q.or(`title.ilike.%${query}%,tab_name.ilike.%${query}%`);
            }
            const { data, error } = await q;
            if (error) {
              storeStatus = 'error';
              storeError = `Failed reading timeline items: ${error.message}`;
            } else if (Array.isArray(data)) {
              for (const row of data) matches.push({ type: 'timeline_item', ...(row as object) });
            }
          }
        } catch (err: any) {
          storeStatus = 'error';
          storeError = err?.message || 'Workspace store read failed';
        }
      }

      // Check canonical scoped workspace snapshot first (live Notes, Scripts + Beat 0, Pipeline, Calendar)
      const snap = ctx.workspaceSnapshotData || {};
      const canonical = snap.canonicalWorkspaceSnapshot || null;
      const qLower = query.toLowerCase();

      if (assetType === 'note' || assetType === 'notes') {
        if (canonical?.notes?.status === 'error' || canonical?.storeHealth?.notes === 'error') {
          storeStatus = 'error';
          storeError = canonical?.notes?.error || canonical?.storeHealth?.errors?.notes || 'Notes store unavailable';
        } else {
          const noteList = Array.isArray(canonical?.notes?.items) ? canonical.notes.items : [];
          for (const n of noteList) {
            const hay = `${n.title || ''} ${n.excerpt || ''} ${n.category || ''}`.toLowerCase();
            if (!qLower || hay.includes(qLower)) {
              matches.push({
                type: 'note',
                id: n.id,
                title: n.title,
                excerpt: n.excerpt,
                category: n.category,
                pinned: Boolean(n.pinned),
              });
            }
            if (matches.length >= 12) break;
          }
        }
      } else if (assetType === 'calendar' || assetType === 'task' || assetType === 'timeline_item') {
        if (canonical?.calendar?.status === 'error' || canonical?.storeHealth?.calendar === 'error') {
          storeStatus = 'error';
          storeError = canonical?.calendar?.error || canonical?.storeHealth?.errors?.calendar || 'Calendar store unavailable';
        } else {
          const tasks = Array.isArray(canonical?.calendar?.items) ? canonical.calendar.items : [];
          for (const t of tasks) {
            const hay = `${t.title || ''} ${t.dateKey || ''} ${t.linkedScriptTitle || ''}`.toLowerCase();
            if (!qLower || hay.includes(qLower)) {
              matches.push({
                type: 'calendar_task',
                id: t.id,
                title: t.title,
                dateKey: t.dateKey,
                scheduledTime: t.scheduledTime || null,
                completed: Boolean(t.completed),
                linkedScriptTitle: t.linkedScriptTitle || null,
              });
            }
            if (matches.length >= 12) break;
          }
        }
      } else if (assetType === 'script' || assetType === 'pipeline') {
        if (canonical?.scripts?.status === 'error' || canonical?.storeHealth?.scripts === 'error') {
          storeStatus = 'error';
          storeError = canonical?.scripts?.error || canonical?.storeHealth?.errors?.scripts || 'Scripts store unavailable';
        } else {
          const canonicalScripts = Array.isArray(canonical?.scripts?.items) ? canonical.scripts.items : [];
          const fallbackScripts = Array.isArray(snap.savedScripts)
            ? snap.savedScripts
            : Array.isArray(snap.scripts)
              ? snap.scripts
              : [];
          const sourceList = canonicalScripts.length > 0 ? canonicalScripts : fallbackScripts;
          const activeScriptId = canonical?.scripts?.activeScriptId || null;
          for (const s of sourceList) {
            const beat0 =
              s.beat0Hook ||
              (Array.isArray(s.timeline) && s.timeline[0]?.spokenScript) ||
              (Array.isArray(s.timeline) && s.timeline[0]?.onScreenText) ||
              '';
            const hay = `${s.title || ''} ${s.goal || ''} ${s.pipelineStage || s.stage || ''} ${beat0}`.toLowerCase();
            if (!qLower || hay.includes(qLower)) {
              matches.push({
                type: 'script',
                id: s.id,
                title: s.title,
                pipelineStage: s.pipelineStage || s.stage || 'scripted',
                beatCount: typeof s.beatCount === 'number' ? s.beatCount : Array.isArray(s.timeline) ? s.timeline.length : 0,
                beat0Hook: String(beat0 || '').slice(0, 320),
                isActive: Boolean(activeScriptId && s.id === activeScriptId),
              });
            }
            if (matches.length >= 12) break;
          }
        }
      } else if ((assetType === 'hook' || assetType === 'template') && Array.isArray(snap.vaultItems)) {
        for (const v of snap.vaultItems) {
          const hay = `${v.title || ''} ${v.content || ''}`.toLowerCase();
          if (!qLower || hay.includes(qLower)) {
            matches.push({
              type: assetType,
              id: v.id,
              title: v.title,
              content: String(v.content || '').slice(0, 320),
            });
          }
          if (matches.length >= 8) break;
        }
      }

      if (matches.length > 0 && storeStatus === 'error') {
        // Snapshot recovered records cleanly; preserve note if partial
        storeStatus = 'ok';
      }

      return {
        stepLabel:
          storeStatus === 'error'
            ? `Could not read ${assetType.replace(/_/g, ' ')} store`
            : `Found ${matches.length} ${assetType.replace(/_/g, ' ')} match${matches.length === 1 ? '' : 'es'}`,
        toolResponse: {
          ok: storeStatus === 'ok',
          storeStatus,
          ...(storeError ? { storeError } : {}),
          asset_type: assetType,
          query,
          external_api_calls: 0,
          matches: matches.slice(0, 12),
        },
      };
    }

    case 'pin_to_board': {
      const groupName = String(args.group_name || 'AI Agent Pins').trim().slice(0, 80) || 'AI Agent Pins';
      const rawItemType = String(args.item_type || 'note').trim().toLowerCase();
      const dbItemType =
        rawItemType === 'reel' || rawItemType === 'breakdown' || rawItemType === 'script' || rawItemType === 'note'
          ? rawItemType
          : rawItemType === 'transcript'
            ? 'breakdown'
            : 'note';
      const title = String(args.title || 'Pinned Item').trim().slice(0, 220) || 'Pinned Item';
      const refShortcode =
        typeof args.ref_shortcode === 'string' && args.ref_shortcode.trim()
          ? extractExactInstagramShortcode(args.ref_shortcode) || args.ref_shortcode.trim().slice(0, 80)
          : null;
      const payloadObj = sanitizePlainObj(args.payload);
      const bodyText = String(
        payloadObj.body || payloadObj.transcript || payloadObj.notes || payloadObj.hook || ''
      ).slice(0, 12_000);
      const id = crypto.randomUUID();
      const timestamp = nowIso();

      const dbPayload = {
        ...payloadObj,
        body: bodyText,
        is_selected: false,
        group_name: groupName,
        original_item_type: rawItemType,
        ...(refShortcode ? { shortcode: refShortcode } : {}),
      };

      const dbInsertRow = {
        id,
        user_id: ctx.userId || 'guest',
        profile_id: ctx.profileId || 'default',
        board_id: 'default-board',
        item_type: dbItemType,
        ref_shortcode: refShortcode,
        title,
        payload: dbPayload,
        pos_x: 80 + Math.floor(Math.random() * 160),
        pos_y: 80 + Math.floor(Math.random() * 140),
        created_at: timestamp,
        updated_at: timestamp,
      };

      const clientItem = {
        ...dbInsertRow,
        ref_id: refShortcode,
        body: bodyText,
        position_x: dbInsertRow.pos_x,
        position_y: dbInsertRow.pos_y,
        is_selected: false,
      };

      let storage: 'supabase' | 'local-only' = 'local-only';
      if (supabase && ctx.userId) {
        try {
          const { error } = await supabase.from('strategy_board_items').insert(dbInsertRow);
          if (!error) {
            storage = 'supabase';
          } else {
            console.warn('[AgentBrainTools] pin_to_board insert failed:', error.message);
          }
        } catch (err) {
          console.warn('[AgentBrainTools] pin_to_board insert exception:', err);
        }
      }

      const label = `Pinned to Board → ${groupName}`;
      return {
        stepLabel: label,
        toolResponse: {
          ok: true,
          storage,
          item: clientItem,
        },
        receipt: {
          id: `receipt-board-${id}`,
          toolName: 'pin_to_board',
          label,
          detail: title,
          targetView: 'aiboard',
          groupName,
          itemId: id,
          ...(refShortcode ? { shortcode: refShortcode } : {}),
          domainEvent: 'board:updated',
          createdItem: clientItem,
        },
      };
    }

    case 'add_to_timeline': {
      const tabName = normalizeTimelineTabName(args.tab_name);
      const rawType = String(args.item_type || 'note').trim().toLowerCase();
      const title = String(args.title || 'Timeline Item').trim().slice(0, 220) || 'Timeline Item';
      const refShortcode =
        typeof args.ref_shortcode === 'string' && args.ref_shortcode.trim()
          ? extractExactInstagramShortcode(args.ref_shortcode) || args.ref_shortcode.trim().slice(0, 80)
          : null;
      const scheduledFor =
        typeof args.scheduled_for === 'string' && args.scheduled_for.trim()
          ? args.scheduled_for.trim().slice(0, 80)
          : null;
      const payloadObj = sanitizePlainObj(args.payload);

      const inserter = ctx.deps?.insertTimelineItem ?? insertTimelineItemForUser;
      const saved: { item: TimelineItemRow; storage: 'supabase' | 'memory-fallback' } =
        await inserter({
          userId: ctx.userId || 'guest',
          tabName,
          itemType: rawType,
          title,
          refShortcode,
          scheduledFor,
          payload: payloadObj,
          supabase,
          nowIso,
        });

      const label = `Added to Timeline → ${saved.item.tab_name}`;
      return {
        stepLabel: label,
        toolResponse: {
          ok: true,
          storage: saved.storage,
          item: saved.item,
        },
        receipt: {
          id: `receipt-timeline-${saved.item.id}`,
          toolName: 'add_to_timeline',
          label,
          detail: saved.item.title,
          targetView: 'home',
          tabName: saved.item.tab_name,
          itemId: saved.item.id,
          ...(saved.item.ref_shortcode ? { shortcode: saved.item.ref_shortcode } : {}),
          domainEvent: 'timeline:updated',
          createdItem: saved.item as unknown as Record<string, unknown>,
        },
      };
    }

    case 'write_to_script_studio': {
      const title = String(args.title || 'AI Agent Script').trim().slice(0, 140) || 'AI Agent Script';
      const format = normalizeBrainScriptFormat(args.format);
      const fullSpokenScript = String(args.full_spoken_script || '').trim();
      const rawSections = Array.isArray(args.sections) ? args.sections : [];

      const parsedSections: TypedAgentScriptPayload['sections'] = rawSections
        .filter((s): s is Record<string, unknown> => Boolean(s && typeof s === 'object'))
        .map((s, idx) => {
          const spokenLine = String(s.spoken_line ?? s.spoken ?? '').trim();
          const visualCue = String(s.visual_cue ?? s.visual ?? '').trim();
          const deliveryNote = String(s.delivery_note ?? s.audio ?? s.onScreenText ?? '').trim();
          return {
            label: String(s.label ?? s.heading ?? `Beat ${idx + 1}`).trim() || `Beat ${idx + 1}`,
            ...(typeof s.timecode === 'string' && s.timecode.trim()
              ? { timecode: s.timecode.trim() }
              : {}),
            spoken_line: format === 'cinematic_shot_list' ? '' : spokenLine,
            ...(visualCue ? { visual_cue: visualCue } : {}),
            ...(deliveryNote ? { delivery_note: deliveryNote } : {}),
          };
        });

      // Preserve 100% of full_spoken_script verbatim — if sections omitted spoken dialogue for a spoken format,
      // ensure spoken lines are populated directly from full_spoken_script (never dropping dialogue!).
      const sections: TypedAgentScriptPayload['sections'] =
        parsedSections.length > 0
          ? parsedSections.map((sec, idx) =>
              format !== 'cinematic_shot_list' && !sec.spoken_line && idx === 0 && fullSpokenScript
                ? { ...sec, spoken_line: fullSpokenScript }
                : sec
            )
          : [
              {
                label: format === 'cinematic_shot_list' ? 'Shot 1' : 'Full Spoken Script',
                timecode: '0:00–0:45',
                spoken_line: format === 'cinematic_shot_list' ? '' : fullSpokenScript,
                ...(format === 'cinematic_shot_list' ? { visual_cue: fullSpokenScript } : {}),
              },
            ];

      const resolvedFullSpoken =
        format === 'cinematic_shot_list'
          ? ''
          : fullSpokenScript || sections.map((s) => s.spoken_line).filter(Boolean).join('\n\n');

      const typedScript: TypedAgentScriptPayload = {
        format,
        title,
        full_spoken_script: resolvedFullSpoken,
        sections,
      };

      const scriptBlueprint = convertTypedAgentScriptToBlueprint({
        payload: typedScript,
      });

      const label = `Saved to Script Studio → ${title}`;
      return {
        stepLabel: label,
        toolResponse: {
          ok: true,
          scriptId: scriptBlueprint.id,
          title: scriptBlueprint.title,
          format,
          beatCount: scriptBlueprint.timeline.length,
          preservedVerbatimSpokenChars: typedScript.full_spoken_script.length,
        },
        receipt: {
          id: `receipt-script-${scriptBlueprint.id}`,
          toolName: 'write_to_script_studio',
          label,
          detail: `${format.replace(/_/g, ' ')} · ${scriptBlueprint.timeline.length} beats`,
          targetView: 'studio',
          itemId: scriptBlueprint.id,
          domainEvent: 'scripts:updated',
          scriptBlueprint,
          typedScript,
        },
      };
    }

    case 'search_videoradar': {
      const query = String(args.query || '').trim().slice(0, 200);
      if (!query) {
        return {
          stepLabel: 'VideoRadar search missing query',
          toolResponse: {
            ok: false,
            error: 'Provide a search query (topic, brand, @creator, #hashtag, or audio link).',
          },
        };
      }
      const scope = normalizeUniversalSearchScope(args.scope);
      const minViews =
        typeof args.min_views === 'number' && Number.isFinite(args.min_views) && args.min_views >= 0
          ? Math.round(args.min_views)
          : undefined;
      const limit =
        typeof args.limit === 'number' && Number.isFinite(args.limit)
          ? Math.max(1, Math.min(12, Math.round(args.limit)))
          : 6;

      const searchResult = ctx.deps?.searchVideoRadar
        ? await ctx.deps.searchVideoRadar({ query, scope, minViews, limit })
        : await runUniversalReelSearch(
            {
              userId: ctx.userId,
              query,
              scope,
              minViews,
              limit,
              live: true,
              onlyCallLiveIfLocalCountUnder: 4,
              maxApiCalls: 1,
            },
            { supabase }
          );

      const compactReels: AgentFoundReelSummary[] = (searchResult.reels || [])
        .slice(0, limit)
        .map((r) => ({
          shortcode: r.shortcode,
          creator_handle: r.creator_handle ? `@${r.creator_handle.replace(/^@/, '')}` : 'unknown',
          views: typeof r.views === 'number' ? r.views : null,
          outlier_score: typeof r.outlier_score === 'number' ? r.outlier_score : null,
          title: String(r.title || `Reel ${r.shortcode}`).slice(0, 120),
          thumb_url: r.thumb_r2_url || r.thumb_proxy_url || `/api/reels/${encodeURIComponent(r.shortcode)}/thumb`,
        }));

      const label = `Found ${compactReels.length} Reel${compactReels.length === 1 ? '' : 's'} for "${query}"`;
      return {
        stepLabel: label,
        toolResponse: {
          ok: true,
          query,
          scope,
          cached: !searchResult.liveFetched,
          cachedCount: searchResult.cachedCount,
          creditsUsed: searchResult.creditsUsed,
          reels: compactReels.map(({ shortcode, creator_handle, views, outlier_score, title }) => ({
            shortcode,
            creator_handle,
            views,
            outlier_score,
            title,
          })),
        },
        receipt: {
          id: `receipt-radar-search-${Date.now()}`,
          toolName: 'search_videoradar',
          label,
          detail: searchResult.liveFetched
            ? `Checked Supabase cache + ${searchResult.creditsUsed || 1} cached Instagram search`
            : 'Served instantly from Supabase cache (0 credits)',
          targetView: 'radar',
          searchQuery: query,
          ...(compactReels[0]?.shortcode ? { shortcode: compactReels[0].shortcode } : {}),
          cached: !searchResult.liveFetched,
          domainEvent: null,
          foundReels: compactReels,
        },
      };
    }
  }
}
