import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import type { SupabaseClient } from '@supabase/supabase-js';
import { getSupabaseAdminClient } from '../reelsDatabaseService.ts';
import {
  deleteStudioRecord,
  getStudioRecordPayload,
  listStudioRecordsByCollections,
  upsertStudioRecord,
  type StudioCollectionName,
} from '../../db/studioSyncRepo.ts';
import { recomputeTasteProfile } from '../radar/radarTasteService.ts';
import { invalidateBrainCache } from '../../../server/creatorBrain.ts';
import {
  executeRoutedGenerateContent,
  TIER_2_CREATIVE_MODEL,
} from '../aiRouter.ts';
import { setBoundedMapEntry, touchBoundedMapEntry } from '../../utils/boundedMap.ts';
import { buildFallbackThreadTitle, type PersistedAgentThread } from '../../utils/copilotThreadUtils.ts';
import type { EcosystemDomainEvent } from '../../utils/ecosystemBus.ts';
import { normalizeUiLanguage, type UiLanguage } from '../../i18n/supportedLanguages.ts';

/* ============================================================================
 * TYPES & CONSTANTS
 * ========================================================================== */

export interface CloudAgentThreadHeader {
  id: string;
  user_id: string;
  profile_id: string;
  client_legacy_id?: string | null;
  title: string;
  active_skill_id?: string | null;
  context_scope?: string | null;
  quick_mode?: string | null;
  rolling_summary?: string | null;
  message_count: number;
  archived: boolean;
  created_at: string;
  updated_at: string;
}

export interface CloudAgentMessageRow {
  id: string;
  thread_id: string;
  user_id: string;
  profile_id: string;
  client_message_id?: string | null;
  role: 'user' | 'assistant';
  content: string;
  model_used?: string | null;
  steps_json?: unknown[] | null;
  receipts_json?: unknown[] | null;
  ui_commands_json?: unknown[] | null;
  pending_confirmations_json?: unknown[] | null;
  undo_batch_id?: string | null;
  created_at: string;
}

export type LedgerOperation = 'insert' | 'update' | 'delete';

export type LedgerTargetTable =
  | 'strategy_board_items'
  | 'timeline_items'
  | 'user_vault_reels'
  | 'user_tracked_channels'
  | 'user_image_notes'
  | 'user_radar_feedback'
  | 'studio_records';

export interface AgentLedgerMutationInput {
  toolName: string;
  targetTable: LedgerTargetTable;
  targetId?: string | null;
  targetKeyJson?: Record<string, unknown> | null;
  operation: LedgerOperation;
  preImageJson?: Record<string, unknown> | null;
  postImageJson?: Record<string, unknown> | null;
}

export interface AgentLedgerRow {
  id: string;
  batch_id: string;
  user_id: string;
  profile_id: string;
  thread_id?: string | null;
  step_index: number;
  tool_name: string;
  target_table: LedgerTargetTable;
  target_id?: string | null;
  target_key_json?: Record<string, unknown> | null;
  operation: LedgerOperation;
  pre_image_json?: Record<string, unknown> | null;
  post_image_json?: Record<string, unknown> | null;
  reverted_at?: string | null;
  created_at: string;
}

export interface UndoConflictItem {
  ledgerId: string;
  targetTable: string;
  targetId: string;
  reason: string;
}

export interface UndoBatchResult {
  ok: boolean;
  status?: number;
  error?: string;
  batchId: string;
  alreadyReverted: boolean;
  revertedCount: number;
  skippedConflicts: UndoConflictItem[];
  affectedDomains: EcosystemDomainEvent[];
}

export type EpisodicMemoryCategory =
  | 'creative_rejection'
  | 'workflow_preference'
  | 'shoot_schedule'
  | 'goal_commitment'
  | 'style_note'
  | 'winning_pattern'
  | 'flop_guardrail';

export interface EpisodicMemoryRow {
  id: string;
  user_id: string;
  profile_id: string;
  category: EpisodicMemoryCategory | string;
  fact_key: string;
  fact_text: string;
  confidence: number;
  source_thread_id?: string | null;
  expires_at?: string | null;
  dismissed_at?: string | null;
  created_at: string;
  updated_at: string;
}

export interface ProactiveDirectorNudge {
  id: string;
  kind:
    | 'competitor_breakout'
    | 'stalled_drafts'
    | 'taste_radar_match'
    | 'starter_war_room'
    | 'log_posted_results';
  label: string;
  detail: string;
  prompt: string;
  priority: number;
  badge?: string;
  scriptId?: string;
  navigateTarget?: {
    targetView: 'studio';
    studioMode?: 'editor';
    inspectorTab?: 'results';
    entityId?: string;
  };
}

export interface StudioUndoDeps {
  getStudioRecordPayload?: typeof getStudioRecordPayload;
  upsertStudioRecord?: typeof upsertStudioRecord;
  deleteStudioRecord?: typeof deleteStudioRecord;
  listStudioRecordsByCollections?: typeof listStudioRecordsByCollections;
  recomputeTasteProfile?: typeof recomputeTasteProfile;
  invalidateBrainCache?: typeof invalidateBrainCache;
}

const EPISODIC_CACHE_TTL_MS = 45_000;
const MAX_ACTIVE_EPISODIC_MEMORIES = 8;
const MAX_EPISODIC_PROMPT_CHARS = 1200; // <= ~300-350 tokens
const EPISODIC_EXTRACT_TIMEOUT_MS = 8_000;

interface CachedEpisodicEntry {
  expiresAt: number;
  items: EpisodicMemoryRow[];
}

const episodicMemoryCache = new Map<string, CachedEpisodicEntry>();
const PROACTIVE_NUDGE_SERVER_CACHE_TTL_MS = 30_000;
const proactiveNudgeServerCache = new Map<
  string,
  { expiresAt: number; nudges: ProactiveDirectorNudge[] }
>();

export function invalidateProactiveNudgeCache(userId?: string | null, profileId?: string | null): void {
  const uid = String(userId || '').trim();
  if (!uid) {
    proactiveNudgeServerCache.clear();
    return;
  }
  if (profileId) {
    proactiveNudgeServerCache.delete(buildEpisodicCacheKey(uid, profileId));
    return;
  }
  const prefix = `${uid}::`;
  for (const key of proactiveNudgeServerCache.keys()) {
    if (key.startsWith(prefix)) proactiveNudgeServerCache.delete(key);
  }
}

function normalizeProfileIdSafe(raw?: string | null): string {
  const clean = String(raw || '').trim().slice(0, 96);
  return clean || 'profile-primary';
}

function buildEpisodicCacheKey(userId: string, profileId: string): string {
  return `${userId.trim()}::${normalizeProfileIdSafe(profileId)}`;
}

export function invalidateEpisodicMemoryCache(userId?: string | null, profileId?: string | null): void {
  const uid = String(userId || '').trim();
  if (!uid) {
    episodicMemoryCache.clear();
    return;
  }
  if (profileId) {
    episodicMemoryCache.delete(buildEpisodicCacheKey(uid, profileId));
    return;
  }
  const prefix = `${uid}::`;
  for (const key of episodicMemoryCache.keys()) {
    if (key.startsWith(prefix)) episodicMemoryCache.delete(key);
  }
}

function isUuidLike(val: unknown): boolean {
  return typeof val === 'string' && /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(val.trim());
}

function mapTableToDomainEvent(
  table: string,
  keyJson?: Record<string, unknown> | null
): EcosystemDomainEvent | null {
  switch (table) {
    case 'strategy_board_items':
      return 'board:updated';
    case 'timeline_items':
      return 'timeline:updated';
    case 'user_vault_reels':
      return 'vault:updated';
    case 'user_tracked_channels':
      return 'channels:updated';
    case 'user_image_notes':
      return 'image_notes:updated';
    case 'user_radar_feedback':
      return 'radar:updated';
    case 'studio_records': {
      const col = String(keyJson?.collection || '').trim();
      if (col === 'visualStudioProjects') return 'visual_studio:updated';
      return 'scripts:updated';
    }
    default:
      return null;
  }
}

/* ============================================================================
 * 1. CROSS-DEVICE CLOUD THREADS & IDEMPOTENT LOCAL MIGRATION
 * ========================================================================== */

export async function listAgentThreads(params: {
  userId: string;
  profileId?: string | null;
  limit?: number;
  includeArchived?: boolean;
  supabase?: SupabaseClient | null;
}): Promise<{ ok: boolean; threads: CloudAgentThreadHeader[]; error?: string }> {
  const userId = String(params.userId || '').trim();
  const profileId = normalizeProfileIdSafe(params.profileId);
  const limit = Math.max(1, Math.min(60, Math.round(Number(params.limit || 30))));
  if (!userId) return { ok: true, threads: [] };

  const supabase = params.supabase !== undefined ? params.supabase : getSupabaseAdminClient();
  if (!supabase) return { ok: true, threads: [] };

  let query = supabase
    .from('agent_threads')
    .select(
      'id, user_id, profile_id, client_legacy_id, title, active_skill_id, rolling_summary, message_count, archived, created_at, updated_at'
    )
    .eq('user_id', userId)
    .eq('profile_id', profileId)
    .order('updated_at', { ascending: false })
    .limit(limit);

  if (!params.includeArchived) {
    query = query.eq('archived', false);
  }

  const { data, error } = await query;
  if (error) {
    return { ok: false, threads: [], error: error.message };
  }
  return {
    ok: true,
    threads: (Array.isArray(data) ? data : []) as CloudAgentThreadHeader[],
  };
}

export async function upsertAgentThread(params: {
  userId: string;
  profileId?: string | null;
  threadId?: string | null;
  clientLegacyId?: string | null;
  title?: string | null;
  activeSkillId?: string | null;
  rollingSummary?: string | null;
  archived?: boolean;
  supabase?: SupabaseClient | null;
}): Promise<{ ok: boolean; thread: CloudAgentThreadHeader | null; status?: number; error?: string }> {
  const userId = String(params.userId || '').trim();
  const profileId = normalizeProfileIdSafe(params.profileId);
  if (!userId) return { ok: false, thread: null, status: 401, error: 'Authentication required.' };

  const supabase = params.supabase !== undefined ? params.supabase : getSupabaseAdminClient();
  if (!supabase) return { ok: false, thread: null, status: 503, error: 'Database unavailable.' };

  const nowIso = new Date().toISOString();
  const cleanTitle =
    typeof params.title === 'string' && params.title.trim()
      ? params.title.trim().slice(0, 120)
      : undefined;

  // Update existing thread after strict ownership check
  if (params.threadId && isUuidLike(params.threadId)) {
    const { data: existing, error: fetchErr } = await supabase
      .from('agent_threads')
      .select('id, user_id, profile_id')
      .eq('id', params.threadId.trim())
      .maybeSingle();

    if (fetchErr) {
      return { ok: false, thread: null, status: 500, error: fetchErr.message };
    }
    if (!existing) {
      return { ok: false, thread: null, status: 404, error: 'Thread not found.' };
    }
    if (String((existing as any).user_id) !== userId) {
      return { ok: false, thread: null, status: 403, error: 'Forbidden: thread belongs to another user.' };
    }

    const patch: Record<string, unknown> = { updated_at: nowIso };
    if (cleanTitle !== undefined) patch.title = cleanTitle;
    if (params.activeSkillId !== undefined) patch.active_skill_id = params.activeSkillId || null;
    if (params.rollingSummary !== undefined) {
      patch.rolling_summary = params.rollingSummary ? String(params.rollingSummary).slice(0, 2400) : '';
    }
    if (typeof params.archived === 'boolean') patch.archived = params.archived;

    const { data: updated, error: updErr } = await supabase
      .from('agent_threads')
      .update(patch)
      .eq('id', params.threadId.trim())
      .eq('user_id', userId)
      .select(
        'id, user_id, profile_id, client_legacy_id, title, active_skill_id, rolling_summary, message_count, archived, created_at, updated_at'
      )
      .single();

    if (updErr) {
      return { ok: false, thread: null, status: 500, error: updErr.message };
    }
    return { ok: true, thread: updated as CloudAgentThreadHeader };
  }

  // Create new thread
  const insertRow: Record<string, unknown> = {
    user_id: userId,
    profile_id: profileId,
    title: cleanTitle || 'New Chat',
    active_skill_id: params.activeSkillId || null,
    rolling_summary: params.rollingSummary ? String(params.rollingSummary).slice(0, 2400) : '',
    message_count: 0,
    archived: false,
    created_at: nowIso,
    updated_at: nowIso,
    ...(params.clientLegacyId ? { client_legacy_id: String(params.clientLegacyId).trim().slice(0, 120) } : {}),
  };

  const { data: created, error: insErr } = await supabase
    .from('agent_threads')
    .insert(insertRow)
    .select(
      'id, user_id, profile_id, client_legacy_id, title, active_skill_id, rolling_summary, message_count, archived, created_at, updated_at'
    )
    .single();

  if (insErr) {
    return { ok: false, thread: null, status: 500, error: insErr.message };
  }
  return { ok: true, thread: created as CloudAgentThreadHeader };
}

export async function getAgentThreadMessages(params: {
  userId: string;
  threadId: string;
  limit?: number;
  before?: string | null;
  supabase?: SupabaseClient | null;
}): Promise<{
  ok: boolean;
  status?: number;
  error?: string;
  thread?: CloudAgentThreadHeader | null;
  messages: CloudAgentMessageRow[];
}> {
  const userId = String(params.userId || '').trim();
  const threadId = String(params.threadId || '').trim();
  const limit = Math.max(1, Math.min(100, Math.round(Number(params.limit || 50))));

  if (!userId) return { ok: false, status: 401, error: 'Authentication required.', messages: [] };
  if (!threadId) return { ok: false, status: 400, error: 'threadId is required.', messages: [] };

  const supabase = params.supabase !== undefined ? params.supabase : getSupabaseAdminClient();
  if (!supabase) return { ok: false, status: 503, error: 'Database unavailable.', messages: [] };

  // Strict IDOR ownership verification BEFORE reading any messages
  const { data: thread, error: threadErr } = await supabase
    .from('agent_threads')
    .select(
      'id, user_id, profile_id, client_legacy_id, title, active_skill_id, rolling_summary, message_count, archived, created_at, updated_at'
    )
    .eq('id', threadId)
    .maybeSingle();

  if (threadErr) {
    return { ok: false, status: 500, error: threadErr.message, messages: [] };
  }
  if (!thread) {
    return { ok: false, status: 404, error: 'Thread not found.', messages: [] };
  }
  if (String((thread as any).user_id) !== userId) {
    return { ok: false, status: 403, error: 'Forbidden: thread belongs to another user.', messages: [] };
  }

  let msgQuery = supabase
    .from('agent_messages')
    .select(
      'id, thread_id, user_id, profile_id, client_message_id, role, content, model_used, steps_json, receipts_json, ui_commands_json, pending_confirmations_json, undo_batch_id, created_at'
    )
    .eq('thread_id', threadId)
    .eq('user_id', userId)
    .order('created_at', { ascending: false })
    .limit(limit);

  if (params.before && !Number.isNaN(Date.parse(params.before))) {
    msgQuery = msgQuery.lt('created_at', params.before);
  }

  const { data: rows, error: msgErr } = await msgQuery;
  if (msgErr) {
    return { ok: false, status: 500, error: msgErr.message, messages: [] };
  }

  // Return chronological order oldest -> newest for chat rendering
  const ordered = (Array.isArray(rows) ? rows : []).slice().reverse() as CloudAgentMessageRow[];
  return {
    ok: true,
    thread: thread as CloudAgentThreadHeader,
    messages: ordered,
  };
}

export async function deleteAgentThread(params: {
  userId: string;
  threadId: string;
  archiveOnly?: boolean;
  supabase?: SupabaseClient | null;
}): Promise<{ ok: boolean; status?: number; error?: string; deletedId?: string }> {
  const userId = String(params.userId || '').trim();
  const threadId = String(params.threadId || '').trim();
  if (!userId) return { ok: false, status: 401, error: 'Authentication required.' };
  if (!threadId) return { ok: false, status: 400, error: 'threadId is required.' };

  const supabase = params.supabase !== undefined ? params.supabase : getSupabaseAdminClient();
  if (!supabase) return { ok: false, status: 503, error: 'Database unavailable.' };

  const { data: existing, error: fetchErr } = await supabase
    .from('agent_threads')
    .select('id, user_id')
    .eq('id', threadId)
    .maybeSingle();

  if (fetchErr) return { ok: false, status: 500, error: fetchErr.message };
  if (!existing) return { ok: false, status: 404, error: 'Thread not found.' };
  if (String((existing as any).user_id) !== userId) {
    return { ok: false, status: 403, error: 'Forbidden: cannot delete another user’s thread.' };
  }

  if (params.archiveOnly) {
    const { error: archErr } = await supabase
      .from('agent_threads')
      .update({ archived: true, updated_at: new Date().toISOString() })
      .eq('id', threadId)
      .eq('user_id', userId);
    if (archErr) return { ok: false, status: 500, error: archErr.message };
    return { ok: true, deletedId: threadId };
  }

  // Cleanly delete messages first (safe even if CASCADE is not configured) then thread
  await supabase.from('agent_messages').delete().eq('thread_id', threadId).eq('user_id', userId);
  const { error: delErr } = await supabase
    .from('agent_threads')
    .delete()
    .eq('id', threadId)
    .eq('user_id', userId);

  if (delErr) return { ok: false, status: 500, error: delErr.message };
  return { ok: true, deletedId: threadId };
}

export interface MigrateLocalMessageInput {
  id?: string;
  clientMessageId?: string;
  role?: 'user' | 'assistant' | string;
  text?: string;
  content?: string;
  steps?: unknown[];
  actionsExecuted?: unknown[];
  pendingConfirmations?: unknown[];
  undoBatchId?: string | null;
  createdAt?: string;
}

export interface MigrateLocalThreadInput {
  id?: string;
  clientLegacyId?: string;
  title?: string;
  rollingSummary?: string;
  createdAt?: string;
  updatedAt?: string;
  messages?: MigrateLocalMessageInput[];
}

export async function migrateLocalThreadsToCloud(params: {
  userId: string;
  profileId?: string | null;
  threads: MigrateLocalThreadInput[];
  supabase?: SupabaseClient | null;
}): Promise<{
  ok: boolean;
  migratedThreads: number;
  migratedMessages: number;
  threadIdMap: Record<string, string>;
  error?: string;
}> {
  const userId = String(params.userId || '').trim();
  const profileId = normalizeProfileIdSafe(params.profileId);
  if (!userId) {
    return { ok: false, migratedThreads: 0, migratedMessages: 0, threadIdMap: {}, error: 'Authentication required.' };
  }

  const supabase = params.supabase !== undefined ? params.supabase : getSupabaseAdminClient();
  if (!supabase) {
    return { ok: false, migratedThreads: 0, migratedMessages: 0, threadIdMap: {}, error: 'Database unavailable.' };
  }

  const inputThreads = Array.isArray(params.threads) ? params.threads.slice(0, 40) : [];
  let migratedThreads = 0;
  let migratedMessages = 0;
  const threadIdMap: Record<string, string> = {};

  for (const rawThread of inputThreads) {
    if (!rawThread || typeof rawThread !== 'object') continue;
    const legacyId = String(rawThread.clientLegacyId || rawThread.id || '').trim().slice(0, 120);
    if (!legacyId) continue;
    const rawMsgs = Array.isArray(rawThread.messages) ? rawThread.messages.slice(-80) : [];
    const validMsgs = rawMsgs
      .map((m) => {
        if (!m) return null;
        const textVal = typeof m.text === 'string' ? m.text : typeof m.content === 'string' ? m.content : '';
        return {
          ...m,
          text: textVal,
          id: String(m.clientMessageId || m.id || '').trim(),
        };
      })
      .filter(
        (m): m is NonNullable<typeof m> =>
          Boolean(m && (m.role === 'user' || m.role === 'assistant') && m.text.trim())
      );
    if (validMsgs.length === 0) continue;

    const firstUserText = validMsgs.find((m) => m.role === 'user')?.text || '';
    const title =
      typeof rawThread.title === 'string' && rawThread.title.trim() && rawThread.title.trim() !== 'New Chat'
        ? rawThread.title.trim().slice(0, 120)
        : buildFallbackThreadTitle(firstUserText);

    const createdAt =
      typeof rawThread.createdAt === 'string' && !Number.isNaN(Date.parse(rawThread.createdAt))
        ? rawThread.createdAt
        : new Date().toISOString();
    const updatedAt =
      typeof rawThread.updatedAt === 'string' && !Number.isNaN(Date.parse(rawThread.updatedAt))
        ? rawThread.updatedAt
        : createdAt;

    const { data: upsertedThread, error: threadErr } = await supabase
      .from('agent_threads')
      .upsert(
        {
          user_id: userId,
          profile_id: profileId,
          client_legacy_id: legacyId,
          title,
          rolling_summary:
            typeof rawThread.rollingSummary === 'string' && rawThread.rollingSummary.trim()
              ? rawThread.rollingSummary.trim().slice(0, 2400)
              : '',
          message_count: validMsgs.length,
          archived: false,
          created_at: createdAt,
          updated_at: updatedAt,
        },
        { onConflict: 'user_id,profile_id,client_legacy_id' }
      )
      .select('id')
      .single();

    if (threadErr || !upsertedThread?.id) {
      continue;
    }

    const cloudThreadId = String(upsertedThread.id);
    threadIdMap[legacyId] = cloudThreadId;
    migratedThreads += 1;

    const msgRows = validMsgs.map((m, idx) => ({
      thread_id: cloudThreadId,
      user_id: userId,
      profile_id: profileId,
      client_message_id: String(m.id || `${legacyId}_msg_${idx}`).trim().slice(0, 120),
      role: m.role,
      content: String(m.text || '').slice(0, 24_000),
      model_used: null,
      steps_json: Array.isArray(m.steps) ? m.steps : [],
      receipts_json: Array.isArray((m as any).actionsExecuted) ? (m as any).actionsExecuted : [],
      ui_commands_json: [],
      pending_confirmations_json: Array.isArray(m.pendingConfirmations) ? m.pendingConfirmations : [],
      undo_batch_id: typeof (m as any).undoBatchId === 'string' ? (m as any).undoBatchId : null,
      created_at:
        typeof m.createdAt === 'string' && !Number.isNaN(Date.parse(m.createdAt))
          ? m.createdAt
          : new Date(Date.parse(createdAt) + idx * 1000).toISOString(),
    }));

    const { error: msgErr } = await supabase
      .from('agent_messages')
      .upsert(msgRows, { onConflict: 'thread_id,client_message_id' });

    if (!msgErr) {
      migratedMessages += msgRows.length;
    }
  }

  return {
    ok: true,
    migratedThreads,
    migratedMessages,
    threadIdMap,
  };
}

export async function persistChatTurnToCloud(params: {
  userId: string;
  profileId?: string | null;
  requestedThreadId?: string | null;
  activeSkillId?: string | null;
  userText: string;
  userClientMsgId?: string | null;
  assistantText: string;
  assistantClientMsgId?: string | null;
  modelUsed?: string | null;
  steps?: unknown[];
  receipts?: unknown[];
  uiCommands?: unknown[];
  pendingConfirmations?: unknown[];
  undoBatchId?: string | null;
  rollingSummary?: string | null;
  supabase?: SupabaseClient | null;
}): Promise<{ ok: boolean; threadId: string | null; title?: string }> {
  const userId = String(params.userId || '').trim();
  const profileId = normalizeProfileIdSafe(params.profileId);
  if (!userId) return { ok: false, threadId: null };

  const supabase = params.supabase !== undefined ? params.supabase : getSupabaseAdminClient();
  if (!supabase) return { ok: false, threadId: null };

  const now = new Date();
  const userTs = now.toISOString();
  const assistantTs = new Date(now.getTime() + 10).toISOString();
  const derivedTitle = buildFallbackThreadTitle(params.userText);

  let resolvedThreadId: string | null = null;
  let existingCount = 0;
  let existingTitle = 'New Chat';

  // 1. Resolve existing cloud thread by UUID OR client_legacy_id, verifying ownership strictly
  if (params.requestedThreadId && params.requestedThreadId.trim()) {
    const reqId = params.requestedThreadId.trim();
    if (isUuidLike(reqId)) {
      const { data: found } = await supabase
        .from('agent_threads')
        .select('id, user_id, profile_id, title, message_count')
        .eq('id', reqId)
        .eq('user_id', userId)
        .maybeSingle();
      if (found?.id) {
        resolvedThreadId = String(found.id);
        existingCount = Number((found as any).message_count || 0);
        existingTitle = String((found as any).title || 'New Chat');
      }
    } else {
      const { data: foundByLegacy } = await supabase
        .from('agent_threads')
        .select('id, user_id, profile_id, title, message_count')
        .eq('user_id', userId)
        .eq('profile_id', profileId)
        .eq('client_legacy_id', reqId.slice(0, 120))
        .maybeSingle();
      if (foundByLegacy?.id) {
        resolvedThreadId = String(foundByLegacy.id);
        existingCount = Number((foundByLegacy as any).message_count || 0);
        existingTitle = String((foundByLegacy as any).title || 'New Chat');
      }
    }
  }

  // 2. Auto-create thread if not found
  if (!resolvedThreadId) {
    const legacyId =
      params.requestedThreadId && !isUuidLike(params.requestedThreadId)
        ? params.requestedThreadId.trim().slice(0, 120)
        : null;
    const { data: created, error: createErr } = await supabase
      .from('agent_threads')
      .insert({
        user_id: userId,
        profile_id: profileId,
        ...(legacyId ? { client_legacy_id: legacyId } : {}),
        title: derivedTitle,
        active_skill_id: params.activeSkillId || null,
        rolling_summary: params.rollingSummary ? String(params.rollingSummary).slice(0, 2400) : '',
        message_count: 0,
        archived: false,
        created_at: userTs,
        updated_at: assistantTs,
      })
      .select('id, title, message_count')
      .single();

    if (createErr || !created?.id) {
      return { ok: false, threadId: null };
    }
    resolvedThreadId = String(created.id);
    existingCount = 0;
    existingTitle = String(created.title || derivedTitle);
  }

  // 3. Persist user + assistant messages
  const userClientId =
    params.userClientMsgId?.trim().slice(0, 120) || `u_${crypto.randomUUID().slice(0, 12)}`;
  const assistantClientId =
    params.assistantClientMsgId?.trim().slice(0, 120) || `a_${crypto.randomUUID().slice(0, 12)}`;

  const rowsToInsert = [
    {
      thread_id: resolvedThreadId,
      user_id: userId,
      profile_id: profileId,
      client_message_id: userClientId,
      role: 'user',
      content: String(params.userText || '').slice(0, 24_000),
      model_used: null,
      steps_json: [],
      receipts_json: [],
      ui_commands_json: [],
      pending_confirmations_json: [],
      undo_batch_id: null,
      created_at: userTs,
    },
    {
      thread_id: resolvedThreadId,
      user_id: userId,
      profile_id: profileId,
      client_message_id: assistantClientId,
      role: 'assistant',
      content: String(params.assistantText || '').slice(0, 32_000),
      model_used: params.modelUsed || null,
      steps_json: Array.isArray(params.steps) ? params.steps : [],
      receipts_json: Array.isArray(params.receipts) ? params.receipts : [],
      ui_commands_json: Array.isArray(params.uiCommands) ? params.uiCommands : [],
      pending_confirmations_json: Array.isArray(params.pendingConfirmations) ? params.pendingConfirmations : [],
      undo_batch_id: params.undoBatchId || null,
      created_at: assistantTs,
    },
  ];

  const { error: msgErr } = await supabase
    .from('agent_messages')
    .upsert(rowsToInsert, { onConflict: 'thread_id,client_message_id' });

  if (msgErr) {
    console.warn('[AgentMemory] Failed to persist chat turn messages:', msgErr.message);
  }

  // 4. Update thread metadata: message_count, rolling_summary, auto-title on message #1
  const nextTitle =
    existingCount === 0 || existingTitle === 'New Chat' ? derivedTitle : existingTitle;
  const threadPatch: Record<string, unknown> = {
    title: nextTitle,
    message_count: existingCount + 2,
    updated_at: assistantTs,
  };
  if (params.rollingSummary && params.rollingSummary.trim()) {
    threadPatch.rolling_summary = params.rollingSummary.trim().slice(0, 2400);
  }
  if (params.activeSkillId !== undefined) {
    threadPatch.active_skill_id = params.activeSkillId || null;
  }

  await supabase
    .from('agent_threads')
    .update(threadPatch)
    .eq('id', resolvedThreadId)
    .eq('user_id', userId);

  return { ok: true, threadId: resolvedThreadId, title: nextTitle };
}

/* ============================================================================
 * 2. SERVER-SIDE TRANSACTIONAL UNDO LEDGER (`agent_action_ledger`)
 * ========================================================================== */

export function createUndoBatchId(): string {
  return `batch_${Date.now().toString(36)}_${crypto.randomUUID().slice(0, 8)}`;
}

export async function recordActionLedgerBatch(params: {
  batchId: string;
  userId: string;
  profileId?: string | null;
  threadId?: string | null;
  entries: AgentLedgerMutationInput[];
  supabase?: SupabaseClient | null;
}): Promise<{ ok: boolean; recordedCount: number; batchId: string; error?: string }> {
  const userId = String(params.userId || '').trim();
  const profileId = normalizeProfileIdSafe(params.profileId);
  const batchId = String(params.batchId || '').trim();
  const entries = Array.isArray(params.entries) ? params.entries : [];

  if (!userId || !batchId || entries.length === 0) {
    return { ok: true, recordedCount: 0, batchId };
  }

  const supabase = params.supabase !== undefined ? params.supabase : getSupabaseAdminClient();
  if (!supabase) {
    return { ok: false, recordedCount: 0, batchId, error: 'Database unavailable.' };
  }

  const nowIso = new Date().toISOString();
  const rows = entries.map((entry, idx) => ({
    batch_id: batchId,
    user_id: userId,
    profile_id: profileId,
    thread_id: params.threadId && isUuidLike(params.threadId) ? params.threadId : null,
    step_index: idx,
    tool_name: entry.toolName,
    target_table: entry.targetTable,
    target_id: entry.targetId ? String(entry.targetId).slice(0, 160) : null,
    target_key_json: entry.targetKeyJson ?? null,
    operation: entry.operation,
    pre_image_json: entry.preImageJson ?? null,
    post_image_json: entry.postImageJson ?? null,
    reverted_at: null,
    created_at: nowIso,
  }));

  const { error } = await supabase.from('agent_action_ledger').insert(rows);
  if (error) {
    console.warn('[AgentUndoLedger] Failed to insert ledger batch:', error.message);
    return { ok: false, recordedCount: 0, batchId, error: error.message };
  }
  invalidateProactiveNudgeCache(userId, profileId);
  return { ok: true, recordedCount: rows.length, batchId };
}

function isRowModifiedAfterLedger(currentUpdatedAt: unknown, ledgerCreatedAt: string): boolean {
  if (typeof currentUpdatedAt !== 'string' || !currentUpdatedAt.trim()) return false;
  const currentMs = Date.parse(currentUpdatedAt);
  const ledgerMs = Date.parse(ledgerCreatedAt);
  if (Number.isNaN(currentMs) || Number.isNaN(ledgerMs)) return false;
  // Allow 1.5s tolerance for DB trigger clock skew between entity write and ledger insert
  return currentMs > ledgerMs + 1500;
}

export async function revertActionLedgerBatch(params: {
  batchId: string;
  userId: string;
  force?: boolean;
  supabase?: SupabaseClient | null;
  studioDeps?: StudioUndoDeps;
}): Promise<UndoBatchResult> {
  const userId = String(params.userId || '').trim();
  const batchId = String(params.batchId || '').trim();
  const force = Boolean(params.force);

  if (!userId) {
    return {
      ok: false,
      status: 401,
      error: 'Authentication required.',
      batchId,
      alreadyReverted: false,
      revertedCount: 0,
      skippedConflicts: [],
      affectedDomains: [],
    };
  }
  if (!batchId) {
    return {
      ok: false,
      status: 400,
      error: 'batchId is required.',
      batchId,
      alreadyReverted: false,
      revertedCount: 0,
      skippedConflicts: [],
      affectedDomains: [],
    };
  }

  const supabase = params.supabase !== undefined ? params.supabase : getSupabaseAdminClient();
  if (!supabase) {
    return {
      ok: false,
      status: 503,
      error: 'Database unavailable.',
      batchId,
      alreadyReverted: false,
      revertedCount: 0,
      skippedConflicts: [],
      affectedDomains: [],
    };
  }

  // Verify ownership strictly by (user_id, batch_id)
  const { data: allBatchRows, error: fetchErr } = await supabase
    .from('agent_action_ledger')
    .select('*')
    .eq('user_id', userId)
    .eq('batch_id', batchId)
    .order('step_index', { ascending: false })
    .order('created_at', { ascending: false });

  if (fetchErr) {
    return {
      ok: false,
      status: 500,
      error: fetchErr.message,
      batchId,
      alreadyReverted: false,
      revertedCount: 0,
      skippedConflicts: [],
      affectedDomains: [],
    };
  }

  const rows = (Array.isArray(allBatchRows) ? allBatchRows : []) as AgentLedgerRow[];
  if (rows.length === 0) {
    return {
      ok: false,
      status: 404,
      error: 'Undo batch not found for your account.',
      batchId,
      alreadyReverted: false,
      revertedCount: 0,
      skippedConflicts: [],
      affectedDomains: [],
    };
  }

  const pendingRows = rows.filter((r) => !r.reverted_at);
  if (pendingRows.length === 0) {
    // Strictly idempotent double-click protection
    return {
      ok: true,
      batchId,
      alreadyReverted: true,
      revertedCount: 0,
      skippedConflicts: [],
      affectedDomains: [],
    };
  }

  // Ensure strict reverse order: step_index DESC, created_at DESC
  pendingRows.sort((a, b) => {
    if (b.step_index !== a.step_index) return b.step_index - a.step_index;
    return String(b.created_at || '').localeCompare(String(a.created_at || ''));
  });

  const getStudioFn = params.studioDeps?.getStudioRecordPayload ?? getStudioRecordPayload;
  const upsertStudioFn = params.studioDeps?.upsertStudioRecord ?? upsertStudioRecord;
  const deleteStudioFn = params.studioDeps?.deleteStudioRecord ?? deleteStudioRecord;
  const recomputeTasteFn = params.studioDeps?.recomputeTasteProfile ?? recomputeTasteProfile;
  const invalidateBrainFn = params.studioDeps?.invalidateBrainCache ?? invalidateBrainCache;

  const skippedConflicts: UndoConflictItem[] = [];
  const affectedDomainSet = new Set<EcosystemDomainEvent>();
  const revertedRowIds: string[] = [];
  let tasteNeedsRecomputeProfileId: string | null = null;

  for (const row of pendingRows) {
    const table = row.target_table;
    const op = row.operation;
    const targetId = String(row.target_id || '').trim();
    const keyJson = (row.target_key_json && typeof row.target_key_json === 'object'
      ? row.target_key_json
      : {}) as Record<string, unknown>;
    const pre = row.pre_image_json && typeof row.pre_image_json === 'object' ? row.pre_image_json : null;

    let reverted = false;

    try {
      // A) Entity-level atomic rollback for `studio_records` (scripts, notes, etc.)
      if (table === 'studio_records') {
        const collection = String(keyJson.collection || 'scripts') as StudioCollectionName;
        const entityId = String(keyJson.entityId || targetId || '').trim();
        if (!entityId) continue;

        if (op === 'insert') {
          await deleteStudioFn(userId, collection, entityId);
          reverted = true;
        } else if (op === 'update' && pre) {
          const currentEntity = await getStudioFn(userId, collection, entityId);
          const currentUpdatedAt = (currentEntity as Record<string, unknown> | null)?.updatedAt;
          if (!force && isRowModifiedAfterLedger(currentUpdatedAt, row.created_at)) {
            skippedConflicts.push({
              ledgerId: row.id,
              targetTable: table,
              targetId: entityId,
              reason: 'Script/note was edited manually after the AI change. Kept your latest edit.',
            });
            continue;
          }
          await upsertStudioFn(userId, collection, entityId, pre);
          reverted = true;
        } else if (op === 'delete' && pre) {
          await upsertStudioFn(userId, collection, entityId, pre);
          reverted = true;
        }
      }
      // B) Composite-key Vault table (`user_vault_reels`)
      else if (table === 'user_vault_reels') {
        const shortcode = String(keyJson.shortcode || targetId || '').trim();
        if (!shortcode) continue;
        if (op === 'insert') {
          const { error } = await supabase
            .from('user_vault_reels')
            .delete()
            .eq('user_id', userId)
            .eq('shortcode', shortcode);
          if (!error) reverted = true;
        } else if (op === 'delete') {
          const { error } = await supabase.from('user_vault_reels').upsert(
            {
              user_id: userId,
              shortcode,
              saved_from: String(pre?.saved_from || 'undo_restore'),
            },
            { onConflict: 'user_id,shortcode' }
          );
          if (!error) reverted = true;
        }
      }
      // C) Composite-key Tracked Channels (`user_tracked_channels`)
      else if (table === 'user_tracked_channels') {
        const handle = String(keyJson.creator_handle || targetId || '').trim();
        if (!handle) continue;
        if (op === 'insert') {
          const { error } = await supabase
            .from('user_tracked_channels')
            .delete()
            .eq('user_id', userId)
            .eq('creator_handle', handle);
          if (!error) reverted = true;
        } else if (op === 'delete') {
          const { error } = await supabase.from('user_tracked_channels').upsert(
            {
              user_id: userId,
              creator_handle: handle,
            },
            { onConflict: 'user_id,creator_handle' }
          );
          if (!error) reverted = true;
        }
      }
      // D) Composite-key Radar Feedback (`user_radar_feedback`)
      else if (table === 'user_radar_feedback') {
        const videoId = String(keyJson.video_id || targetId || '').trim();
        const rowProfileId = String(keyJson.profile_id || row.profile_id || 'profile-primary').trim();
        if (!videoId) continue;
        if (op === 'insert') {
          const { error } = await supabase
            .from('user_radar_feedback')
            .delete()
            .eq('user_id', userId)
            .eq('profile_id', rowProfileId)
            .eq('video_id', videoId);
          if (!error) {
            reverted = true;
            tasteNeedsRecomputeProfileId = rowProfileId;
          }
        } else if ((op === 'update' || op === 'delete') && pre) {
          const { error } = await supabase
            .from('user_radar_feedback')
            .upsert(
              { ...pre, user_id: userId, profile_id: rowProfileId, video_id: videoId },
              { onConflict: 'user_id,profile_id,video_id' }
            );
          if (!error) {
            reverted = true;
            tasteNeedsRecomputeProfileId = rowProfileId;
          }
        }
      }
      // E) Standard single-PK tables (`strategy_board_items`, `timeline_items`, `user_image_notes`)
      else if (
        table === 'strategy_board_items' ||
        table === 'timeline_items' ||
        table === 'user_image_notes'
      ) {
        if (!targetId) continue;
        if (op === 'insert') {
          if (!force) {
            const { data: currentRow } = await supabase
              .from(table)
              .select('id, updated_at')
              .eq('id', targetId)
              .eq('user_id', userId)
              .maybeSingle();

            if (
              currentRow &&
              isRowModifiedAfterLedger((currentRow as any).updated_at, row.created_at)
            ) {
              skippedConflicts.push({
                ledgerId: row.id,
                targetTable: table,
                targetId,
                reason: `Item in ${table} was edited manually after the AI created it. Kept your manual edit.`,
              });
              continue;
            }
          }
          const { error } = await supabase
            .from(table)
            .delete()
            .eq('id', targetId)
            .eq('user_id', userId);
          if (!error) reverted = true;
        } else if (op === 'update' && pre) {
          const { data: currentRow } = await supabase
            .from(table)
            .select('id, updated_at')
            .eq('id', targetId)
            .eq('user_id', userId)
            .maybeSingle();

          if (
            !force &&
            currentRow &&
            isRowModifiedAfterLedger((currentRow as any).updated_at, row.created_at)
          ) {
            skippedConflicts.push({
              ledgerId: row.id,
              targetTable: table,
              targetId,
              reason: `Item in ${table} was edited manually after the AI update. Kept your manual edit.`,
            });
            continue;
          }

          const restorePatch = { ...pre };
          delete restorePatch.id;
          delete restorePatch.user_id;
          const { error } = await supabase
            .from(table)
            .update({ ...restorePatch, updated_at: new Date().toISOString() })
            .eq('id', targetId)
            .eq('user_id', userId);
          if (!error) reverted = true;
        } else if (op === 'delete' && pre) {
          const { error } = await supabase
            .from(table)
            .upsert({ ...pre, id: targetId, user_id: userId });
          if (!error) reverted = true;
        }
      }
    } catch (err) {
      console.warn(`[AgentUndoLedger] Failed reverting ${table}:${targetId}:`, err);
    }

    if (reverted) {
      revertedRowIds.push(row.id);
      const domEvent = mapTableToDomainEvent(table, keyJson);
      if (domEvent) affectedDomainSet.add(domEvent);
    }
  }

  if (tasteNeedsRecomputeProfileId) {
    try {
      await recomputeTasteFn({
        userId,
        profileId: tasteNeedsRecomputeProfileId,
        supabase,
      });
      invalidateBrainFn(userId);
    } catch {
      // Best-effort recompute
    }
  }

  const nowIso = new Date().toISOString();
  if (revertedRowIds.length > 0) {
    await supabase
      .from('agent_action_ledger')
      .update({ reverted_at: nowIso })
      .in('id', revertedRowIds)
      .eq('user_id', userId);
    invalidateProactiveNudgeCache(userId);
  }

  return {
    ok: true,
    batchId,
    alreadyReverted: false,
    revertedCount: revertedRowIds.length,
    skippedConflicts,
    affectedDomains: Array.from(affectedDomainSet),
  };
}

/* ============================================================================
 * 3. SELF-IMPROVING EPISODIC MEMORY (ASYNC, BOUNDED, PREFIX-CACHE-SAFE)
 * ========================================================================== */

export function normalizeEpisodicFactKey(raw: string): string {
  const clean = String(raw || '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '_')
    .replace(/^_+|_+$/g, '')
    .slice(0, 72);
  return clean || 'general_note';
}

export async function listActiveEpisodicMemories(params: {
  userId: string;
  profileId?: string | null;
  limit?: number;
  bypassCache?: boolean;
  supabase?: SupabaseClient | null;
}): Promise<EpisodicMemoryRow[]> {
  const userId = String(params.userId || '').trim();
  const profileId = normalizeProfileIdSafe(params.profileId);
  const limit = Math.max(1, Math.min(MAX_ACTIVE_EPISODIC_MEMORIES, Math.round(Number(params.limit || MAX_ACTIVE_EPISODIC_MEMORIES))));
  if (!userId) return [];

  const cacheKey = buildEpisodicCacheKey(userId, profileId);
  const now = Date.now();
  if (!params.bypassCache) {
    const cached = touchBoundedMapEntry(episodicMemoryCache, cacheKey);
    if (cached && cached.expiresAt > now) {
      return cached.items.slice(0, limit);
    }
  }

  const supabase = params.supabase !== undefined ? params.supabase : getSupabaseAdminClient();
  if (!supabase) return [];

  const { data, error } = await supabase
    .from('agent_episodic_memories')
    .select(
      'id, user_id, profile_id, category, fact_key, fact_text, confidence, source_thread_id, expires_at, dismissed_at, created_at, updated_at'
    )
    .eq('user_id', userId)
    .eq('profile_id', profileId)
    .is('dismissed_at', null)
    .order('confidence', { ascending: false })
    .order('updated_at', { ascending: false })
    .limit(MAX_ACTIVE_EPISODIC_MEMORIES * 2);

  if (error || !Array.isArray(data)) return [];

  const nowMs = Date.now();
  const active = (data as EpisodicMemoryRow[])
    .filter((row) => {
      if (row.dismissed_at) return false;
      if (
        row.category === 'script_rule' ||
        row.category === 'golden_exemplar' ||
        String(row.fact_key || '').startsWith('sp_')
      ) {
        return false;
      }
      if (row.expires_at) {
        const expMs = Date.parse(row.expires_at);
        if (!Number.isNaN(expMs) && expMs <= nowMs) return false;
      }
      return Boolean(row.fact_text && row.fact_text.trim());
    })
    .slice(0, MAX_ACTIVE_EPISODIC_MEMORIES);

  setBoundedMapEntry(
    episodicMemoryCache,
    cacheKey,
    { expiresAt: nowMs + EPISODIC_CACHE_TTL_MS, items: active },
    250
  );

  return active.slice(0, limit);
}

export async function dismissEpisodicMemory(params: {
  userId: string;
  profileId?: string | null;
  memoryId: string;
  supabase?: SupabaseClient | null;
}): Promise<{ ok: boolean; status?: number; error?: string }> {
  const userId = String(params.userId || '').trim();
  const memoryId = String(params.memoryId || '').trim();
  if (!userId) return { ok: false, status: 401, error: 'Authentication required.' };
  if (!memoryId) return { ok: false, status: 400, error: 'memoryId is required.' };

  const supabase = params.supabase !== undefined ? params.supabase : getSupabaseAdminClient();
  if (!supabase) return { ok: false, status: 503, error: 'Database unavailable.' };

  const { data: existing, error: fetchErr } = await supabase
    .from('agent_episodic_memories')
    .select('id, user_id, profile_id')
    .eq('id', memoryId)
    .maybeSingle();

  if (fetchErr) return { ok: false, status: 500, error: fetchErr.message };
  if (!existing) return { ok: false, status: 404, error: 'Memory not found.' };
  if (String((existing as any).user_id) !== userId) {
    return { ok: false, status: 403, error: 'Forbidden: cannot dismiss another user’s memory.' };
  }

  const nowIso = new Date().toISOString();
  const { error } = await supabase
    .from('agent_episodic_memories')
    .update({ dismissed_at: nowIso, updated_at: nowIso })
    .eq('id', memoryId)
    .eq('user_id', userId);

  if (error) return { ok: false, status: 500, error: error.message };

  invalidateEpisodicMemoryCache(userId, (existing as any).profile_id || params.profileId);
  invalidateBrainCache(userId, (existing as any).profile_id || params.profileId);
  return { ok: true };
}

/**
 * Formats active episodic memories into a compact `<= 350 token` block meant strictly for
 * the VOLATILE TURN CONTEXT (AFTER the static Prefix-Cached System Head) so Vertex implicit
 * prefix caching stays hot and explicit Creator DNA / Workspace Settings ALWAYS take precedence.
 */
export function formatEpisodicMemoriesPromptBlock(memories: EpisodicMemoryRow[]): string {
  if (!Array.isArray(memories) || memories.length === 0) return '';
  const header =
    'RECENT EPISODIC CREATOR NOTES & VERIFIED PERFORMANCE RULES (apply winning patterns, avoid flop guardrails; explicit Creator DNA & Workspace Settings ALWAYS override on any contradiction):';
  const lines: string[] = [header];
  let totalChars = header.length;

  for (const m of memories.slice(0, MAX_ACTIVE_EPISODIC_MEMORIES)) {
    const rawCat = String(m.category || 'note');
    const tag =
      rawCat === 'winning_pattern'
        ? 'WINNING PATTERN'
        : rawCat === 'flop_guardrail'
          ? 'FLOP GUARDRAIL'
          : rawCat;
    const line = `- [${tag}] ${String(m.fact_text || '').trim().slice(0, 180)}`;
    if (totalChars + line.length + 1 > MAX_EPISODIC_PROMPT_CHARS) break;
    lines.push(line);
    totalChars += line.length + 1;
  }

  return lines.length > 1 ? lines.join('\n') : '';
}

/**
 * Cheap deterministic gate (<1ms) so background episodic extraction ONLY fires on
 * high-signal turns (creative rejections, concrete shoot schedules/goals, workflow rules).
 */
export function shouldExtractEpisodicMemory(userMessage: string): boolean {
  const msg = String(userMessage || '').trim();
  if (msg.length < 18 || msg.length > 2200) return false;
  return /\b(hate|don'?t\s+like|stop\s+using|never\s+(?:use|want)|avoid|remember\s+that|too\s+(?:cringy|cheesy|long|salesy|generic)|prefer|always\s+want|i\s+(?:film|shoot)\s+(?:on|every)|shooting\s+(?:on|every|this|next|tomorrow|tonight)|shoot\s+day|posting\s+(?:every|\d+x)|my\s+goal\s+is|launching\s+(?:on|in|next)|batch\s+film|keep\s+my\s+(?:hooks|scripts|videos))\b/i.test(
    msg
  );
}

export interface ExtractedEpisodicFact {
  category: EpisodicMemoryCategory;
  factKey: string;
  factText: string;
  confidence: number;
  ttlDays: number;
}

export async function extractAndUpsertEpisodicMemories(params: {
  userId: string;
  profileId?: string | null;
  threadId?: string | null;
  userMessage: string;
  assistantReply?: string;
  supabase?: SupabaseClient | null;
  invokeAiFn?: (prompt: string, signal: AbortSignal) => Promise<string>;
}): Promise<{ ok: boolean; upsertedCount: number; facts: ExtractedEpisodicFact[] }> {
  const userId = String(params.userId || '').trim();
  const profileId = normalizeProfileIdSafe(params.profileId);
  if (!userId || !shouldExtractEpisodicMemory(params.userMessage)) {
    return { ok: true, upsertedCount: 0, facts: [] };
  }

  const supabase = params.supabase !== undefined ? params.supabase : getSupabaseAdminClient();
  if (!supabase) return { ok: false, upsertedCount: 0, facts: [] };

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), EPISODIC_EXTRACT_TIMEOUT_MS);

  const extractionPrompt = `Extract at most 2 concise, high-signal episodic memory facts from this creator's message (only concrete rejections, workflow preferences, or shoot schedules/goals — NEVER extract generic questions or sensitive PII).
Return STRICT JSON array only: [{"category":"creative_rejection"|"workflow_preference"|"shoot_schedule"|"goal_commitment"|"style_note","fact_key":"short_snake_key","fact_text":"<=140 chars concise fact","confidence":0.85}]
If no durable high-signal fact exists, return [].

CREATOR MESSAGE:
${params.userMessage.slice(0, 800)}`;

  try {
    let rawJsonText = '';
    if (params.invokeAiFn) {
      rawJsonText = await params.invokeAiFn(extractionPrompt, controller.signal);
    } else {
      const res = await executeRoutedGenerateContent({
        task: 'query-extract',
        singleModelProbe: { model: TIER_2_CREATIVE_MODEL, thinkingLevel: 'low' },
        timeoutMs: EPISODIC_EXTRACT_TIMEOUT_MS,
        signal: controller.signal,
        params: {
          contents: [{ role: 'user', parts: [{ text: extractionPrompt }] }],
          config: {
            __skipCreatorContext: true,
            responseMimeType: 'application/json',
          },
        },
      });
      const parts = (res.response as any)?.candidates?.[0]?.content?.parts;
      rawJsonText = Array.isArray(parts)
        ? parts.map((p: any) => p?.text || '').join('')
        : String((res.response as any)?.text || '');
    }

    const cleaned = rawJsonText
      .trim()
      .replace(/^```(?:json)?\s*/i, '')
      .replace(/\s*```$/i, '')
      .trim();
    if (!cleaned || cleaned === '[]') {
      return { ok: true, upsertedCount: 0, facts: [] };
    }

    const parsed = JSON.parse(cleaned);
    const arr = Array.isArray(parsed) ? parsed : [];
    const validCategories = new Set<EpisodicMemoryCategory>([
      'creative_rejection',
      'workflow_preference',
      'shoot_schedule',
      'goal_commitment',
      'style_note',
    ]);

    const normalizedFacts: ExtractedEpisodicFact[] = [];
    const seenKeys = new Set<string>();

    for (const item of arr.slice(0, 2)) {
      if (!item || typeof item !== 'object') continue;
      const rawCat = String((item as any).category || 'workflow_preference').trim() as EpisodicMemoryCategory;
      const category: EpisodicMemoryCategory = validCategories.has(rawCat)
        ? rawCat
        : 'workflow_preference';
      const factText = String((item as any).fact_text || (item as any).factText || '')
        .trim()
        .slice(0, 160);
      if (factText.length < 8) continue;

      const factKey = normalizeEpisodicFactKey(
        String((item as any).fact_key || (item as any).factKey || `${category}_${factText.slice(0, 40)}`)
      );
      if (seenKeys.has(factKey)) continue;
      seenKeys.add(factKey);

      const rawConf = Number((item as any).confidence);
      const confidence = Number.isFinite(rawConf)
        ? Math.max(0.5, Math.min(1, Math.round(rawConf * 100) / 100))
        : 0.8;
      const ttlDays =
        category === 'shoot_schedule' || category === 'goal_commitment' ? 30 : 90;

      normalizedFacts.push({ category, factKey, factText, confidence, ttlDays });
    }

    if (normalizedFacts.length === 0) {
      return { ok: true, upsertedCount: 0, facts: [] };
    }

    const nowMs = Date.now();
    const nowIso = new Date(nowMs).toISOString();
    const upsertRows = normalizedFacts.map((f) => ({
      user_id: userId,
      profile_id: profileId,
      category: f.category,
      fact_key: f.factKey,
      fact_text: f.factText,
      confidence: f.confidence,
      source_thread_id: params.threadId && isUuidLike(params.threadId) ? params.threadId : null,
      expires_at: new Date(nowMs + f.ttlDays * 86_400_000).toISOString(),
      dismissed_at: null,
      updated_at: nowIso,
    }));

    const { error } = await supabase
      .from('agent_episodic_memories')
      .upsert(upsertRows, { onConflict: 'user_id,profile_id,fact_key' });

    if (error) {
      console.warn('[EpisodicMemory] Upsert skipped:', error.message);
      return { ok: false, upsertedCount: 0, facts: normalizedFacts };
    }

    invalidateEpisodicMemoryCache(userId, profileId);
    invalidateBrainCache(userId, profileId);
    return { ok: true, upsertedCount: upsertRows.length, facts: normalizedFacts };
  } catch {
    return { ok: false, upsertedCount: 0, facts: [] };
  } finally {
    clearTimeout(timer);
  }
}

/* ============================================================================
 * 4. ZERO-TOKEN PROACTIVE DIRECTOR NUDGES (`GET /api/copilot/proactive-nudges`)
 *    100% deterministic — ZERO Vertex AI calls, ZERO ScrapeCreators calls!
 * ========================================================================== */

const proactiveNudgeLocaleCache = new Map<UiLanguage, Record<string, string>>();

function getProactiveNudgeCopy(lang: UiLanguage): Record<string, string> {
  const existing = proactiveNudgeLocaleCache.get(lang);
  if (existing) return existing;
  try {
    const filePath = path.resolve(process.cwd(), 'src', 'i18n', 'locales', lang, 'board.json');
    const raw = fs.readFileSync(filePath, 'utf8');
    const parsed = JSON.parse(raw);
    const dict =
      parsed && typeof parsed.proactiveNudges === 'object' && parsed.proactiveNudges
        ? (parsed.proactiveNudges as Record<string, string>)
        : {};
    proactiveNudgeLocaleCache.set(lang, dict);
    return dict;
  } catch {
    proactiveNudgeLocaleCache.set(lang, {});
    return {};
  }
}

function formatProactiveNudgeStr(
  dict: Record<string, string>,
  key: string,
  fallback: string,
  vars?: Record<string, string | number>
): string {
  const template = typeof dict[key] === 'string' && dict[key].trim() ? dict[key] : fallback;
  if (!vars) return template;
  return template.replace(/\{\{(\w+)\}\}/g, (_, k) =>
    vars[k] !== undefined ? String(vars[k]) : `{{${k}}}`
  );
}

export async function getProactiveDirectorNudges(params: {
  userId: string;
  profileId?: string | null;
  nicheHint?: string | null;
  lang?: string | null;
  supabase?: SupabaseClient | null;
  listStudioRecordsFn?: typeof listStudioRecordsByCollections;
}): Promise<{
  ok: true;
  nudges: ProactiveDirectorNudge[];
  latencyMs: number;
  aiCallsMade: 0;
  scrapeCallsMade: 0;
  aiCallsUsed: 0;
  scrapeCreatorsCallsUsed: 0;
}> {
  const startedAt = Date.now();
  const userId = String(params.userId || '').trim();
  const profileId = normalizeProfileIdSafe(params.profileId);
  const uiLang: UiLanguage = normalizeUiLanguage(params.lang || 'en');
  const nudgeCopy = getProactiveNudgeCopy(uiLang);
  const useLiveCache = params.supabase === undefined && Boolean(userId);
  const nudgeCacheKey = `${buildEpisodicCacheKey(userId, profileId)}:${uiLang}`;
  if (useLiveCache) {
    const cached = proactiveNudgeServerCache.get(nudgeCacheKey);
    if (cached && cached.expiresAt > startedAt) {
      return {
        ok: true,
        nudges: cached.nudges,
        latencyMs: Math.max(0, Date.now() - startedAt),
        aiCallsMade: 0,
        scrapeCallsMade: 0,
        aiCallsUsed: 0,
        scrapeCreatorsCallsUsed: 0,
      };
    }
  }
  const supabase = params.supabase !== undefined ? params.supabase : getSupabaseAdminClient();
  const listStudioFn = params.listStudioRecordsFn ?? listStudioRecordsByCollections;

  const nudges: ProactiveDirectorNudge[] = [];

  if (!userId || !supabase) {
    nudges.push({
      id: 'nudge_starter_war_room',
      kind: 'starter_war_room',
      label: 'Set up my Starter Workspace (3 ideas + first script)',
      detail: 'Add 3 niche-matched reels, starter board ideas, and your first shoot task',
      prompt: 'Call niche_and_onboarding_engine with action="bootstrap_workspace" right now to build my Starter War Room (seed 3 warm-DB reels, pin 3 starter video ideas to my Strategy Board, and add Shoot #1 Tonight to my Timeline).',
      priority: 100,
    });
    return {
      ok: true,
      nudges: nudges.slice(0, 3),
      latencyMs: Math.max(0, Date.now() - startedAt),
      aiCallsMade: 0,
      scrapeCallsMade: 0,
      aiCallsUsed: 0,
      scrapeCreatorsCallsUsed: 0,
    };
  }

  // Parallel lightweight DB reads (<100ms total)
  const [channelsRes, vaultRes, boardRes, timelineRes, tasteRes, scriptsRes] = await Promise.all([
    Promise.resolve(
      supabase
        .from('user_tracked_channels')
        .select('creator_handle')
        .eq('user_id', userId)
        .limit(12)
    )
      .then((r) => (Array.isArray(r.data) ? r.data : []))
      .catch(() => []),
    Promise.resolve(
      supabase
        .from('user_vault_reels')
        .select('shortcode')
        .eq('user_id', userId)
        .limit(50)
    )
      .then((r) => (Array.isArray(r.data) ? r.data : []))
      .catch(() => []),
    Promise.resolve(
      supabase
        .from('strategy_board_items')
        .select('id')
        .eq('user_id', userId)
        .eq('profile_id', profileId)
        .limit(5)
    )
      .then((r) => (Array.isArray(r.data) ? r.data : []))
      .catch(() => []),
    Promise.resolve(
      supabase
        .from('timeline_items')
        .select('id, status')
        .eq('user_id', userId)
        .eq('profile_id', profileId)
        .limit(10)
    )
      .then((r) => (Array.isArray(r.data) ? r.data : []))
      .catch(() => []),
    Promise.resolve(
      supabase
        .from('user_radar_taste')
        .select('signal_count')
        .eq('user_id', userId)
        .eq('profile_id', profileId)
        .maybeSingle()
    )
      .then((r) => r.data || null)
      .catch(() => null),
    Promise.resolve(listStudioFn(userId, ['scripts'], 15)).catch(() => []),
  ]);

  const savedShortcodes = new Set(
    vaultRes.map((r: any) => String(r?.shortcode || '').trim()).filter(Boolean)
  );
  const trackedHandles = channelsRes
    .map((r: any) => String(r?.creator_handle || '').replace(/^@+/, '').trim())
    .filter(Boolean);

  // 1. Tracked Competitor Breakout (`>= 2.0x` outlier or `>= 100K` views in `global_reels`, not yet saved)
  if (trackedHandles.length > 0) {
    try {
      const { data: breakoutReels } = await supabase
        .from('global_reels')
        .select('shortcode, creator_handle, title, views, outlier_score')
        .in('creator_handle', trackedHandles.slice(0, 10))
        .or('outlier_score.gte.2,views.gte.100000')
        .order('outlier_score', { ascending: false })
        .limit(8);

      const candidate = (Array.isArray(breakoutReels) ? breakoutReels : []).find(
        (r: any) => r?.shortcode && !savedShortcodes.has(String(r.shortcode))
      );

      if (candidate) {
        const handle = String(candidate.creator_handle || '').replace(/^@+/, '');
        const outlierNum =
          typeof candidate.outlier_score === 'number' && candidate.outlier_score >= 1.5
            ? formatProactiveNudgeStr(
                nudgeCopy,
                'outlierUnit',
                `${candidate.outlier_score.toFixed(1)}x outlier`,
                { score: candidate.outlier_score.toFixed(1) }
              )
            : formatProactiveNudgeStr(
                nudgeCopy,
                'viewsUnit',
                `${Math.round(Number(candidate.views || 0) / 1000)}K+ views`,
                { views: Math.round(Number(candidate.views || 0) / 1000) }
              );
        nudges.push({
          id: `nudge_breakout_${candidate.shortcode}`,
          kind: 'competitor_breakout',
          label: formatProactiveNudgeStr(
            nudgeCopy,
            'dissectLabel',
            `Dissect @${handle}'s ${outlierNum} & draft my version`,
            { handle, metric: outlierNum }
          ),
          detail: String(candidate.title || `Reel ${candidate.shortcode}`).slice(0, 72),
          prompt: formatProactiveNudgeStr(
            nudgeCopy,
            'dissectPrompt',
            `Dissect @${handle}'s breakout reel (${candidate.shortcode}, ${outlierNum}) and draft my adapted hook & angle in my Voice DNA.`,
            { handle, shortcode: String(candidate.shortcode), metric: outlierNum }
          ),
          priority: 100,
        });
      }
    } catch {
      // Non-fatal
    }
  }

  // 2. Stalled Pipeline Drafts OR Empty Upcoming Timeline Week
  const stalledScripts = (Array.isArray(scriptsRes) ? scriptsRes : []).filter((row) => {
    const stage = String(
      (row.payload as any)?.pipelineStage || (row.payload as any)?.status || 'idea'
    )
      .trim()
      .toLowerCase();
    return stage === 'idea' || stage === 'scripted' || stage === 'draft';
  });

  if (stalledScripts.length > 0 || timelineRes.length === 0) {
    const countLabel =
      stalledScripts.length > 0
        ? stalledScripts.length === 1
          ? formatProactiveNudgeStr(
              nudgeCopy,
              'refreshHooksSingleLabel',
              'Refresh hooks on my 1 stalled draft & schedule this week'
            )
          : formatProactiveNudgeStr(
              nudgeCopy,
              'refreshHooksLabel',
              `Refresh hooks on my ${stalledScripts.length} stalled drafts & schedule this week`,
              { count: stalledScripts.length }
            )
        : formatProactiveNudgeStr(
            nudgeCopy,
            'planShootsLabel',
            'Plan & schedule my next 3 shoots onto this week’s Timeline'
          );
    nudges.push({
      id: 'nudge_stalled_drafts',
      kind: 'stalled_drafts',
      label: countLabel,
      detail:
        stalledScripts.length > 0
          ? formatProactiveNudgeStr(
              nudgeCopy,
              'refreshHooksDetail',
              'Unblock drafts stuck in idea/scripted stage'
            )
          : formatProactiveNudgeStr(
              nudgeCopy,
              'planShootsDetail',
              'Your upcoming Timeline week is currently open'
            ),
      prompt:
        stalledScripts.length > 0
          ? formatProactiveNudgeStr(
              nudgeCopy,
              'refreshHooksPrompt',
              `Review my ${stalledScripts.length} stalled script draft${stalledScripts.length === 1 ? '' : 's'}, sharpen the opening 3-second hooks, and propose a filming schedule for this week.`,
              { count: stalledScripts.length }
            )
          : formatProactiveNudgeStr(
              nudgeCopy,
              'planShootsPrompt',
              'Look at my niche and help me schedule 3 high-impact shoots onto my Content Timeline for this week.'
            ),
      priority: 85,
    });
  }

  // 2b. Zero-token nudge for scripts marked "posted" >= 48h ago still missing post-publish results
  const POSTED_FOLLOWUP_AGE_MS = 48 * 60 * 60 * 1000;
  const nowMs = Date.now();
  const postedAwaitingResults = (Array.isArray(scriptsRes) ? scriptsRes : []).find((row) => {
    const p = (row?.payload && typeof row.payload === 'object' ? row.payload : {}) as Record<string, any>;
    const stage = String(p.pipelineStage || p.productionStage || p.status || '')
      .trim()
      .toLowerCase();
    if (stage !== 'posted') return false;

    const perf = (p.performanceLog && typeof p.performanceLog === 'object'
      ? p.performanceLog
      : null) as Record<string, any> | null;
    const outcome = String(perf?.outcome || 'untested').trim().toLowerCase();
    const hasNumericMetrics =
      Number(perf?.views || 0) > 0 ||
      Number(perf?.likes || 0) > 0 ||
      Number(perf?.comments || 0) > 0 ||
      Number(perf?.saves || 0) > 0 ||
      Number(perf?.followersGained || 0) > 0;
    if (outcome !== 'untested' || hasNumericMetrics) return false;

    const postedTs = Date.parse(
      String(p.postedAt || p.publishedAt || p.updatedAt || p.createdAt || '')
    );
    if (Number.isNaN(postedTs)) return false;
    return nowMs - postedTs >= POSTED_FOLLOWUP_AGE_MS;
  });

  if (postedAwaitingResults) {
    const p = (postedAwaitingResults.payload || {}) as Record<string, any>;
    const scriptId = String(postedAwaitingResults.recordId || p.id || '').trim();
    const scriptTitle = String(p.title || 'Untitled Script').trim().slice(0, 44);
    if (scriptId) {
      nudges.push({
        id: `nudge_log_results_${scriptId}`,
        kind: 'log_posted_results',
        badge: 'Log Results',
        scriptId,
        label: `Log results for '${scriptTitle}'`,
        detail: 'Posted 48h+ ago — paste Reel URL or metrics in the Results tab',
        prompt: `Open Script "${scriptTitle}" (${scriptId}) Results tab so I can log its published metrics and update my playbook.`,
        priority: 92,
        navigateTarget: {
          targetView: 'studio',
          studioMode: 'editor',
          inspectorTab: 'results',
          entityId: scriptId,
        },
      });
    }
  }

  // 3. Taste-Guided Radar Match OR Empty Brand-New Starter War Room
  const tasteSignalCount = Number((tasteRes as any)?.signal_count || 0);
  if (tasteSignalCount >= 3) {
    nudges.push({
      id: 'nudge_taste_radar',
      kind: 'taste_radar_match',
      label: 'Pull 5 unseen 100K+ reels matching my Radar Taste',
      detail: `Calibrated from ${tasteSignalCount} taste signals`,
      prompt: 'Filter VideoRadar to 100K+ views and pull 5 unseen reels matching my calibrated Radar Taste DNA.',
      priority: 75,
    });
  } else if (savedShortcodes.size === 0 && boardRes.length === 0) {
    nudges.push({
      id: 'nudge_starter_war_room',
      kind: 'starter_war_room',
      label: 'Set up my Starter Workspace (3 ideas + first script)',
      detail: 'One-click starter pack with Undo support',
      prompt: 'Call niche_and_onboarding_engine with action="bootstrap_workspace" right now to build my Starter War Room (seed 3 warm-DB reels, pin 3 starter video ideas to my Strategy Board, and add Shoot #1 Tonight to my Timeline).',
      priority: 95,
    });
  }

  nudges.sort((a, b) => b.priority - a.priority);
  const topNudges = nudges.slice(0, 3).map((n) => ({
    ...n,
    title: n.label,
    subtitle: n.detail,
  }));

  if (useLiveCache) {
    setBoundedMapEntry(
      proactiveNudgeServerCache,
      nudgeCacheKey,
      { expiresAt: Date.now() + PROACTIVE_NUDGE_SERVER_CACHE_TTL_MS, nudges: topNudges },
      250
    );
  }

  return {
    ok: true,
    nudges: topNudges,
    latencyMs: Math.max(0, Date.now() - startedAt),
    aiCallsMade: 0,
    scrapeCallsMade: 0,
    aiCallsUsed: 0,
    scrapeCreatorsCallsUsed: 0,
  };
}
