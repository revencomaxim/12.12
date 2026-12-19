import type { ScriptBlueprint } from '../types/script';

export type ScriptReviewStatus = 'pending' | 'approved' | 'changes_requested';

export type ScriptReviewCommentKind = 'note' | 'edit_request' | 'approval';

export interface ScriptReviewComment {
  id: string;
  authorName: string;
  beatId?: string;
  beatLabel?: string;
  kind: ScriptReviewCommentKind;
  body: string;
  createdAt: string;
  resolved?: boolean;
}

export interface ScriptReviewShareConfig {
  allowComments: boolean;
  allowApproval: boolean;
  showVisualCues: boolean;
  clientLabel?: string;
}

export interface ScriptReviewState {
  status: ScriptReviewStatus;
  updatedAt: string;
  reviewerName?: string;
  config: ScriptReviewShareConfig;
  comments: ScriptReviewComment[];
}

export interface ClientReviewBeatSnapshot {
  id: string;
  timeSegment: string;
  section: string;
  spokenScript: string;
  onScreenText: string;
  visualCue?: string;
}

export interface ClientReviewSnapshot {
  v: 1;
  scriptId: string;
  title: string;
  subtitle?: string;
  targetLength: string;
  goal?: string;
  caption?: string;
  beats: ClientReviewBeatSnapshot[];
  config: ScriptReviewShareConfig;
  createdAt: string;
}

export const DEFAULT_CLIENT_REVIEW_CONFIG: ScriptReviewShareConfig = {
  allowComments: true,
  allowApproval: true,
  showVisualCues: true,
  clientLabel: '',
};

const STORAGE_PREFIX = 'ytm_client_review_feedback_v1:';
const MAX_TOKEN_CHARS = 18_000;
const MAX_BEATS_IN_SNAPSHOT = 18;
const MAX_COMMENTS_STORED = 80;

function trimText(value: unknown, maxLen: number): string {
  if (typeof value !== 'string') return '';
  const cleaned = value.trim();
  return cleaned.length > maxLen ? `${cleaned.slice(0, maxLen - 1)}…` : cleaned;
}

export function createDefaultScriptReviewState(
  config?: Partial<ScriptReviewShareConfig>
): ScriptReviewState {
  return {
    status: 'pending',
    updatedAt: new Date().toISOString(),
    config: {
      allowComments: config?.allowComments ?? DEFAULT_CLIENT_REVIEW_CONFIG.allowComments,
      allowApproval: config?.allowApproval ?? DEFAULT_CLIENT_REVIEW_CONFIG.allowApproval,
      showVisualCues: config?.showVisualCues ?? DEFAULT_CLIENT_REVIEW_CONFIG.showVisualCues,
      clientLabel: trimText(config?.clientLabel ?? '', 60),
    },
    comments: [],
  };
}

export function buildClientReviewSnapshot(
  script: ScriptBlueprint,
  configOverride?: Partial<ScriptReviewShareConfig>
): ClientReviewSnapshot {
  const mergedConfig: ScriptReviewShareConfig = {
    allowComments:
      configOverride?.allowComments ??
      script.reviewFeedback?.config?.allowComments ??
      DEFAULT_CLIENT_REVIEW_CONFIG.allowComments,
    allowApproval:
      configOverride?.allowApproval ??
      script.reviewFeedback?.config?.allowApproval ??
      DEFAULT_CLIENT_REVIEW_CONFIG.allowApproval,
    showVisualCues:
      configOverride?.showVisualCues ??
      script.reviewFeedback?.config?.showVisualCues ??
      DEFAULT_CLIENT_REVIEW_CONFIG.showVisualCues,
    clientLabel: trimText(
      configOverride?.clientLabel ?? script.reviewFeedback?.config?.clientLabel ?? '',
      60
    ),
  };

  const beatsSource = Array.isArray(script.timeline) ? script.timeline : [];
  const beats: ClientReviewBeatSnapshot[] = beatsSource
    .slice(0, MAX_BEATS_IN_SNAPSHOT)
    .map((beat, idx) => ({
      id: trimText(beat.id || `beat-${idx + 1}`, 48) || `beat-${idx + 1}`,
      timeSegment: trimText(beat.timeSegment || `Beat ${idx + 1}`, 24) || `Beat ${idx + 1}`,
      section: trimText(beat.section || `Beat ${idx + 1}`, 48) || `Beat ${idx + 1}`,
      spokenScript: trimText(beat.spokenScript || beat.voiceover || '', 420),
      onScreenText: trimText(beat.onScreenText || '', 160),
      ...(mergedConfig.showVisualCues && beat.visualCue
        ? { visualCue: trimText(beat.visualCue, 220) }
        : {}),
    }));

  return {
    v: 1,
    scriptId: trimText(script.id, 80) || 'shared-script',
    title: trimText(script.title || 'Untitled Script', 120) || 'Untitled Script',
    subtitle: trimText(script.subtitle || '', 140) || undefined,
    targetLength: trimText(script.targetLength || '30s', 32) || '30s',
    goal: trimText(script.goal || '', 180) || undefined,
    caption: trimText(script.caption || '', 420) || undefined,
    beats,
    config: mergedConfig,
    createdAt: new Date().toISOString(),
  };
}

function bytesToBase64Url(bytes: Uint8Array): string {
  let binary = '';
  for (let i = 0; i < bytes.length; i += 1) {
    binary += String.fromCharCode(bytes[i]);
  }
  const base64 =
    typeof btoa === 'function'
      ? btoa(binary)
      : Buffer.from(bytes).toString('base64');
  return base64.replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/g, '');
}

function base64UrlToBytes(token: string): Uint8Array | null {
  try {
    const normalized = token.replace(/-/g, '+').replace(/_/g, '/');
    const padLen = (4 - (normalized.length % 4)) % 4;
    const padded = normalized + '='.repeat(padLen);
    if (typeof atob === 'function') {
      const binary = atob(padded);
      const out = new Uint8Array(binary.length);
      for (let i = 0; i < binary.length; i += 1) {
        out[i] = binary.charCodeAt(i);
      }
      return out;
    }
    return new Uint8Array(Buffer.from(padded, 'base64'));
  } catch {
    return null;
  }
}

export function encodeClientReviewToken(snapshot: ClientReviewSnapshot): string {
  const json = JSON.stringify(snapshot);
  const bytes = new TextEncoder().encode(json);
  return bytesToBase64Url(bytes);
}

export function decodeClientReviewToken(rawToken: string | null | undefined): ClientReviewSnapshot | null {
  if (!rawToken || typeof rawToken !== 'string') return null;
  const trimmed = rawToken.trim();
  if (!trimmed || trimmed.length > MAX_TOKEN_CHARS) return null;
  if (!/^[A-Za-z0-9_-]+$/.test(trimmed)) return null;

  const bytes = base64UrlToBytes(trimmed);
  if (!bytes || bytes.length === 0) return null;

  try {
    const decodedText = new TextDecoder().decode(bytes);
    const parsed = JSON.parse(decodedText) as Partial<ClientReviewSnapshot> | null;
    if (!parsed || typeof parsed !== 'object' || parsed.v !== 1) return null;
    if (typeof parsed.scriptId !== 'string' || !parsed.scriptId.trim()) return null;
    if (typeof parsed.title !== 'string' || !parsed.title.trim()) return null;
    if (!Array.isArray(parsed.beats)) return null;

    const safeConfig: ScriptReviewShareConfig = {
      allowComments:
        typeof parsed.config?.allowComments === 'boolean'
          ? parsed.config.allowComments
          : true,
      allowApproval:
        typeof parsed.config?.allowApproval === 'boolean'
          ? parsed.config.allowApproval
          : true,
      showVisualCues:
        typeof parsed.config?.showVisualCues === 'boolean'
          ? parsed.config.showVisualCues
          : true,
      clientLabel: trimText(parsed.config?.clientLabel ?? '', 60),
    };

    const safeBeats: ClientReviewBeatSnapshot[] = parsed.beats
      .slice(0, MAX_BEATS_IN_SNAPSHOT)
      .filter((b): b is ClientReviewBeatSnapshot => Boolean(b && typeof b === 'object'))
      .map((b, idx) => ({
        id: trimText(b.id || `beat-${idx + 1}`, 48) || `beat-${idx + 1}`,
        timeSegment: trimText(b.timeSegment || `Beat ${idx + 1}`, 24) || `Beat ${idx + 1}`,
        section: trimText(b.section || `Beat ${idx + 1}`, 48) || `Beat ${idx + 1}`,
        spokenScript: trimText(b.spokenScript || '', 500),
        onScreenText: trimText(b.onScreenText || '', 200),
        ...(safeConfig.showVisualCues && typeof b.visualCue === 'string' && b.visualCue.trim()
          ? { visualCue: trimText(b.visualCue, 260) }
          : {}),
      }));

    return {
      v: 1,
      scriptId: trimText(parsed.scriptId, 80),
      title: trimText(parsed.title, 120),
      subtitle: trimText(parsed.subtitle ?? '', 140) || undefined,
      targetLength: trimText(parsed.targetLength || '30s', 32) || '30s',
      goal: trimText(parsed.goal ?? '', 180) || undefined,
      caption: trimText(parsed.caption ?? '', 460) || undefined,
      beats: safeBeats,
      config: safeConfig,
      createdAt:
        typeof parsed.createdAt === 'string' && parsed.createdAt.trim()
          ? parsed.createdAt
          : new Date().toISOString(),
    };
  } catch {
    return null;
  }
}

export function buildClientReviewShareUrl(
  baseHref: string,
  snapshot: ClientReviewSnapshot
): string {
  const token = encodeClientReviewToken(snapshot);
  try {
    const url = new URL(baseHref);
    url.search = '';
    url.hash = '';
    url.searchParams.set('review', token);
    return url.toString();
  } catch {
    return `?review=${token}`;
  }
}

export function extractReviewTokenFromSearch(search: string): string | null {
  try {
    const params = new URLSearchParams(search);
    const token = params.get('review');
    return token && token.trim() ? token.trim() : null;
  } catch {
    return null;
  }
}

export function getClientReviewStorageKey(scriptId: string): string {
  return `${STORAGE_PREFIX}${scriptId.trim() || 'default'}`;
}

export function loadClientReviewFeedback(scriptId: string): ScriptReviewState | null {
  if (typeof window === 'undefined' || !scriptId) return null;
  try {
    const raw = window.localStorage.getItem(getClientReviewStorageKey(scriptId));
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<ScriptReviewState> | null;
    if (!parsed || typeof parsed !== 'object') return null;
    const status: ScriptReviewStatus =
      parsed.status === 'approved' || parsed.status === 'changes_requested'
        ? parsed.status
        : 'pending';
    const comments: ScriptReviewComment[] = Array.isArray(parsed.comments)
      ? parsed.comments
          .filter((c): c is ScriptReviewComment => Boolean(c && typeof c === 'object' && typeof c.body === 'string'))
          .slice(0, MAX_COMMENTS_STORED)
      : [];
    return {
      status,
      updatedAt:
        typeof parsed.updatedAt === 'string' ? parsed.updatedAt : new Date().toISOString(),
      reviewerName: trimText(parsed.reviewerName ?? '', 60) || undefined,
      config: {
        allowComments: parsed.config?.allowComments ?? true,
        allowApproval: parsed.config?.allowApproval ?? true,
        showVisualCues: parsed.config?.showVisualCues ?? true,
        clientLabel: trimText(parsed.config?.clientLabel ?? '', 60),
      },
      comments,
    };
  } catch {
    return null;
  }
}

export function saveClientReviewFeedback(scriptId: string, state: ScriptReviewState): void {
  if (typeof window === 'undefined' || !scriptId) return;
  try {
    const bounded: ScriptReviewState = {
      ...state,
      comments: state.comments.slice(0, MAX_COMMENTS_STORED),
      updatedAt: state.updatedAt || new Date().toISOString(),
    };
    window.localStorage.setItem(getClientReviewStorageKey(scriptId), JSON.stringify(bounded));
  } catch {
    // ignore storage quota restrictions
  }
}

export function mergeClientReviewStates(
  scriptState?: ScriptReviewState | null,
  localState?: ScriptReviewState | null
): ScriptReviewState {
  if (!scriptState && !localState) return createDefaultScriptReviewState();
  if (!scriptState && localState) return localState;
  if (scriptState && !localState) return scriptState;

  const a = scriptState!;
  const b = localState!;
  const useLocalMeta = Date.parse(b.updatedAt || '') >= Date.parse(a.updatedAt || '');

  const commentMap = new Map<string, ScriptReviewComment>();
  for (const item of [...a.comments, ...b.comments]) {
    const existing = commentMap.get(item.id);
    if (!existing) {
      commentMap.set(item.id, item);
    } else {
      commentMap.set(item.id, {
        ...existing,
        ...item,
        resolved: Boolean(existing.resolved || item.resolved),
      });
    }
  }

  const mergedComments = Array.from(commentMap.values())
    .sort((x, y) => Date.parse(y.createdAt || '') - Date.parse(x.createdAt || ''))
    .slice(0, MAX_COMMENTS_STORED);

  return {
    status: useLocalMeta ? b.status : a.status,
    reviewerName: (useLocalMeta ? b.reviewerName : a.reviewerName) || a.reviewerName || b.reviewerName,
    updatedAt: useLocalMeta ? b.updatedAt : a.updatedAt,
    config: {
      ...a.config,
      ...b.config,
    },
    comments: mergedComments,
  };
}

export function addClientReviewComment(
  state: ScriptReviewState,
  input: {
    authorName: string;
    body: string;
    kind: ScriptReviewCommentKind;
    beatId?: string;
    beatLabel?: string;
  }
): ScriptReviewState {
  const cleanedBody = trimText(input.body, 500);
  if (!cleanedBody) return state;

  const now = new Date().toISOString();
  const comment: ScriptReviewComment = {
    id: `rev-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
    authorName: trimText(input.authorName || 'Client Reviewer', 60) || 'Client Reviewer',
    beatId: input.beatId ? trimText(input.beatId, 48) : undefined,
    beatLabel: input.beatLabel ? trimText(input.beatLabel, 64) : undefined,
    kind: input.kind,
    body: cleanedBody,
    createdAt: now,
    resolved: false,
  };

  return {
    ...state,
    reviewerName: comment.authorName,
    status:
      input.kind === 'edit_request' && state.status === 'pending'
        ? 'changes_requested'
        : state.status,
    updatedAt: now,
    comments: [comment, ...state.comments].slice(0, MAX_COMMENTS_STORED),
  };
}

export function resolveClientReviewComment(
  state: ScriptReviewState,
  commentId: string,
  resolved: boolean
): ScriptReviewState {
  return {
    ...state,
    updatedAt: new Date().toISOString(),
    comments: state.comments.map((comment) =>
      comment.id === commentId ? { ...comment, resolved } : comment
    ),
  };
}

export function setClientReviewDecision(
  state: ScriptReviewState,
  status: ScriptReviewStatus,
  reviewerName?: string
): ScriptReviewState {
  const now = new Date().toISOString();
  const cleanedReviewer = trimText(reviewerName ?? state.reviewerName ?? '', 60) || undefined;
  return {
    ...state,
    status,
    reviewerName: cleanedReviewer,
    updatedAt: now,
  };
}
