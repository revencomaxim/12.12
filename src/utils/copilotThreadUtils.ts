import type {
  CopilotAgentStepEvent,
  CopilotPendingConfirmation,
} from './copilotAgentUtils.ts';
import type { CopilotQuickModeId } from './todayHqUtils.ts';
import type { CopilotContextScope } from './copilotDiscoveryUtils.ts';
import type { CopilotStructuredMutation } from '../services/copilotCrossAppAgent.ts';
import type {
  CopilotWorkspaceAction,
  ReferenceVideoItem,
  WebCitation,
} from '../types/aiBoard.ts';
import type { ReasoningLevel } from '../types/script.ts';
import type { BrainPreferenceProposal } from '../constants/brainPreferences.ts';

export interface PersistedAgentMessage {
  id: string;
  role: 'user' | 'assistant';
  text: string;
  imageDataUrl?: string;
  reasoningLevel?: ReasoningLevel;
  executedActions?: CopilotWorkspaceAction[];
  steps?: CopilotAgentStepEvent[];
  mutations?: CopilotStructuredMutation[];
  pendingConfirmations?: CopilotPendingConfirmation[];
  proposedPreferences?: BrainPreferenceProposal[];
  committedPreferences?: BrainPreferenceProposal[];
  preferenceCardState?: 'pending' | 'saved' | 'dismissed' | 'undone';
  citations?: WebCitation[];
  discoveredVideos?: ReferenceVideoItem[];
  resolvedContextMode?: 'discovery' | 'workspace';
  undoBatchId?: string;
  undoActionCount?: number;
  undone?: boolean;
  undoConflictNotice?: string;
  createdAt: string;
  isStreaming?: boolean;
  wasStopped?: boolean;
  suppressActionCards?: boolean;
}

export interface PersistedAgentThread {
  id: string;
  cloudThreadId?: string;
  userId: string;
  title: string;
  autoTitled?: boolean;
  contextScope: CopilotContextScope;
  quickMode?: CopilotQuickModeId;
  rollingSummary?: string;
  messageCount?: number;
  messages: PersistedAgentMessage[];
  createdAt: string;
  updatedAt: string;
}

export type ThreadDateBucket = 'Today' | 'Yesterday' | 'Previous 7 Days' | 'Older';

export const AGENT_THREADS_STORAGE_PREFIX = 'ytm:v3:';
export const AGENT_ACTIVE_THREAD_PREFIX = 'ytm:v3:';
export const MAX_PERSISTED_THREADS_PER_USER = 40;
export const MAX_PERSISTED_MESSAGES_PER_THREAD = 80;

export function normalizeAgentUserId(rawUid?: string | null): string {
  const clean = String(rawUid || '')
    .trim()
    .replace(/[^a-zA-Z0-9._-]/g, '_')
    .slice(0, 96);
  return clean || 'guest';
}

export function normalizeAgentProfileId(rawProfileId?: string | null): string {
  const clean = String(rawProfileId || '')
    .trim()
    .replace(/[^a-zA-Z0-9._-]/g, '_')
    .slice(0, 96);
  return clean || 'default';
}

export function buildAgentThreadsStorageKey(
  userId?: string | null,
  profileId?: string | null
): string {
  return `ytm:v3:${normalizeAgentUserId(userId)}:${normalizeAgentProfileId(profileId)}:agent_threads`;
}

export function buildAgentActiveThreadStorageKey(
  userId?: string | null,
  profileId?: string | null
): string {
  return `ytm:v3:${normalizeAgentUserId(userId)}:${normalizeAgentProfileId(profileId)}:agent_active_thread`;
}

export function buildAgentMigrationFlagKey(
  userId?: string | null,
  profileId?: string | null
): string {
  return `migrated_v1:${normalizeAgentUserId(userId)}:${normalizeAgentProfileId(profileId)}`;
}

export function buildFallbackThreadTitle(
  firstUserPrompt: string,
  fallbackTitle: string = 'New Chat'
): string {
  const cleaned = (firstUserPrompt || '')
    .replace(/```[\s\S]*?```/g, ' ')
    .replace(/https?:\/\/\S+/g, ' ')
    .replace(/@\[([^\]]+)\]/g, '$1')
    .replace(/[^\p{L}\p{N}\s'-]/gu, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  if (!cleaned) return fallbackTitle;
  const words = cleaned.split(' ').filter(Boolean);
  const short = words.slice(0, 5).join(' ');
  return short.length > 48 ? `${short.slice(0, 45).trimEnd()}…` : short;
}

export function createNewAgentThread(params: {
  userId?: string | null;
  profileId?: string | null;
  contextScope?: CopilotContextScope;
  quickMode?: CopilotQuickModeId;
  nowIso?: string;
  title?: string;
}): PersistedAgentThread {
  const nowIso = params.nowIso || new Date().toISOString();
  const uid = normalizeAgentUserId(params.userId);
  return {
    id: `agent-thread-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
    userId: uid,
    title: params.title?.trim() || 'New Chat',
    autoTitled: false,
    contextScope: params.contextScope || 'auto',
    ...(params.quickMode ? { quickMode: params.quickMode } : {}),
    messages: [],
    createdAt: nowIso,
    updatedAt: nowIso,
  };
}

export function sanitizeThreadForStorage(thread: PersistedAgentThread): PersistedAgentThread {
  const cleanMsgs = (thread.messages || [])
    .filter((m) => m && (m.role === 'user' || m.role === 'assistant'))
    .slice(-MAX_PERSISTED_MESSAGES_PER_THREAD)
    .map((m) => ({
      id: m.id,
      role: m.role,
      text: String(m.text || '').slice(0, 18000),
      ...(m.reasoningLevel ? { reasoningLevel: m.reasoningLevel } : {}),
      ...(m.executedActions?.length ? { executedActions: m.executedActions } : {}),
      ...(m.mutations?.length ? { mutations: m.mutations } : {}),
      ...(m.citations?.length ? { citations: m.citations.slice(0, 8) } : {}),
      ...(m.discoveredVideos?.length ? { discoveredVideos: m.discoveredVideos.slice(0, 8) } : {}),
      ...(m.proposedPreferences?.length
        ? { proposedPreferences: m.proposedPreferences.slice(0, 3) }
        : {}),
      ...(m.committedPreferences?.length
        ? { committedPreferences: m.committedPreferences.slice(0, 5) }
        : {}),
      ...(m.preferenceCardState ? { preferenceCardState: m.preferenceCardState } : {}),
      ...(m.resolvedContextMode ? { resolvedContextMode: m.resolvedContextMode } : {}),
      ...(m.undoBatchId ? { undoBatchId: String(m.undoBatchId).slice(0, 80) } : {}),
      ...(typeof m.undoActionCount === 'number' && m.undoActionCount > 0
        ? { undoActionCount: m.undoActionCount }
        : {}),
      ...(m.undone ? { undone: true } : {}),
      ...(m.undoConflictNotice ? { undoConflictNotice: String(m.undoConflictNotice).slice(0, 260) } : {}),
      ...(m.wasStopped ? { wasStopped: true } : {}),
      createdAt: m.createdAt || new Date().toISOString(),
    }));

  return {
    id: String(thread.id),
    ...(thread.cloudThreadId ? { cloudThreadId: String(thread.cloudThreadId).slice(0, 80) } : {}),
    userId: normalizeAgentUserId(thread.userId),
    title: String(thread.title || 'New Chat').slice(0, 80),
    autoTitled: Boolean(thread.autoTitled),
    contextScope:
      thread.contextScope === 'discovery' || thread.contextScope === 'workspace'
        ? thread.contextScope
        : 'auto',
    ...(thread.quickMode ? { quickMode: thread.quickMode } : {}),
    ...(thread.rollingSummary ? { rollingSummary: String(thread.rollingSummary).slice(0, 2400) } : {}),
    ...(typeof thread.messageCount === 'number' ? { messageCount: thread.messageCount } : {}),
    messages: cleanMsgs,
    createdAt: thread.createdAt || new Date().toISOString(),
    updatedAt: thread.updatedAt || new Date().toISOString(),
  };
}

export function loadAgentThreadsFromStorage(
  userId?: string | null,
  storageOrProfile?: Pick<Storage, 'getItem'> | string | null,
  storageOverride?: Pick<Storage, 'getItem'> | null
): PersistedAgentThread[] {
  const profileId = typeof storageOrProfile === 'string' ? storageOrProfile : null;
  const store =
    (typeof storageOrProfile === 'object' && storageOrProfile !== null
      ? storageOrProfile
      : storageOverride) ?? (typeof window !== 'undefined' ? window.localStorage : null);
  if (!store) return [];
  try {
    const key = buildAgentThreadsStorageKey(userId, profileId);
    const raw = store.getItem(key);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    const normalizedUid = normalizeAgentUserId(userId);
    return parsed
      .filter((item) => item && typeof item === 'object' && item.id)
      .map((item) => sanitizeThreadForStorage({ ...(item as PersistedAgentThread), userId: normalizedUid }))
      .sort((a, b) => String(b.updatedAt).localeCompare(String(a.updatedAt)))
      .slice(0, MAX_PERSISTED_THREADS_PER_USER);
  } catch {
    return [];
  }
}

export function saveAgentThreadsToStorage(
  userId: string | null | undefined,
  threads: PersistedAgentThread[],
  activeThreadId?: string | null,
  storageOrProfile?: Pick<Storage, 'setItem'> | string | null,
  storageOverride?: Pick<Storage, 'setItem'> | null
): void {
  const profileId = typeof storageOrProfile === 'string' ? storageOrProfile : null;
  const store =
    (typeof storageOrProfile === 'object' && storageOrProfile !== null
      ? storageOrProfile
      : storageOverride) ?? (typeof window !== 'undefined' ? window.localStorage : null);
  if (!store) return;
  try {
    const normalizedUid = normalizeAgentUserId(userId);
    const clean = threads
      .map((t) => sanitizeThreadForStorage({ ...t, userId: normalizedUid }))
      .sort((a, b) => String(b.updatedAt).localeCompare(String(a.updatedAt)))
      .slice(0, MAX_PERSISTED_THREADS_PER_USER);
    store.setItem(buildAgentThreadsStorageKey(normalizedUid, profileId), JSON.stringify(clean));
    if (activeThreadId) {
      store.setItem(buildAgentActiveThreadStorageKey(normalizedUid, profileId), activeThreadId);
    }
  } catch {
    // ignore storage quota errors
  }
}

export function loadActiveAgentThreadId(
  userId?: string | null,
  storageOrProfile?: Pick<Storage, 'getItem'> | string | null,
  storageOverride?: Pick<Storage, 'getItem'> | null
): string | null {
  const profileId = typeof storageOrProfile === 'string' ? storageOrProfile : null;
  const store =
    (typeof storageOrProfile === 'object' && storageOrProfile !== null
      ? storageOrProfile
      : storageOverride) ?? (typeof window !== 'undefined' ? window.localStorage : null);
  if (!store) return null;
  try {
    return store.getItem(buildAgentActiveThreadStorageKey(userId, profileId));
  } catch {
    return null;
  }
}

export function getThreadDateBucket(
  isoDate: string,
  nowDate: Date = new Date()
): ThreadDateBucket {
  const target = new Date(isoDate);
  if (Number.isNaN(target.getTime())) return 'Older';

  const startOfToday = new Date(nowDate.getFullYear(), nowDate.getMonth(), nowDate.getDate()).getTime();
  const startOfTarget = new Date(target.getFullYear(), target.getMonth(), target.getDate()).getTime();
  const diffDays = Math.floor((startOfToday - startOfTarget) / (24 * 60 * 60 * 1000));

  if (diffDays <= 0) return 'Today';
  if (diffDays === 1) return 'Yesterday';
  if (diffDays <= 7) return 'Previous 7 Days';
  return 'Older';
}

export function groupThreadsByDateBucket(
  threads: PersistedAgentThread[],
  searchQuery = '',
  nowDate: Date = new Date()
): Array<{ bucket: ThreadDateBucket; threads: PersistedAgentThread[] }> {
  const q = searchQuery.trim().toLowerCase();
  const filtered = q
    ? threads.filter((t) => {
        if (t.title.toLowerCase().includes(q)) return true;
        return t.messages.some((m) => m.text.toLowerCase().includes(q));
      })
    : threads;

  const sorted = [...filtered].sort((a, b) =>
    String(b.updatedAt).localeCompare(String(a.updatedAt))
  );

  const buckets: Record<ThreadDateBucket, PersistedAgentThread[]> = {
    Today: [],
    Yesterday: [],
    'Previous 7 Days': [],
    Older: [],
  };

  for (const t of sorted) {
    const bucket = getThreadDateBucket(t.updatedAt || t.createdAt, nowDate);
    buckets[bucket].push(t);
  }

  const order: ThreadDateBucket[] = ['Today', 'Yesterday', 'Previous 7 Days', 'Older'];
  return order
    .filter((b) => buckets[b].length > 0)
    .map((b) => ({ bucket: b, threads: buckets[b] }));
}
