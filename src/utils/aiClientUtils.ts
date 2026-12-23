import {
  normalizeReasoningLevel,
  parseRetryAfterSeconds,
  type ReasoningLevel,
} from './aiCostOptimization';
import {
  CREATOR_PROFILE_HEADER,
  encodeCreatorContextHeader,
  type CompiledAIContext,
} from './onboardingUtils';
import {
  VOICE_DNA_DISABLED_HEADER,
  VOICE_DNA_HEADER,
  encodeVoiceDnaHeader,
  type VoiceDnaProfile,
} from './voiceDnaUtils';
import {
  CREATOR_MEMORY_HEADER,
  encodeCreatorMemoryHeader,
  type CreatorMemoryStore,
} from './creatorMemoryUtils';
import { recordWorkspaceAiRun } from './workspaceUsageMeter';
import { syncCreditsFromResponse } from './billingEvents';
import { getActiveUiLanguage } from '../i18n/activeUiLanguageStore';

export const REASONING_LEVEL_STORAGE_KEY = 'cutline_reasoning_level_v1';
export const REASONING_LEVEL_HEADER = 'X-AI-Reasoning-Level';
export const BYOK_GEMINI_KEY_STORAGE_KEY = 'youtumax_byok_gemini_key_v1';
export const BYOK_GEMINI_KEY_HEADER = 'X-User-Gemini-Key';
export const DEEP_REASONING_STORAGE_KEY = 'youtumax_deep_reasoning_v1';
export const DEEP_REASONING_HEADER = 'X-AI-Deep-Reasoning';
export const ACTIVE_PROFILE_ID_HEADER = 'X-Active-Profile-Id';
export const VIRAL_PATTERN_MODE_HEADER = 'X-Viral-Pattern-Mode';
export const UI_LANGUAGE_HEADER = 'X-UI-Language';
export const USER_FRIENDLY_QUOTA_NOTICE =
  'High traffic right now—please try again in 20 seconds or add your own free Gemini key in Settings';

export interface RateLimitNotice {
  message: string;
  retryAfterSeconds: number;
  expiresAt: number;
  endpoint: string;
}

type RateLimitListener = (notice: RateLimitNotice | null) => void;
type AuthTokenProvider = () => Promise<string | null>;

let activeReasoningLevel: ReasoningLevel = 'LOW';
let activeByokGeminiKey = '';
let activeDeepReasoning = false;
let activeCreatorAIContext: CompiledAIContext | null = null;
let activeVoiceDnaProfile: VoiceDnaProfile | null = null;
let activeCreatorMemoryStore: CreatorMemoryStore | null = null;
let activeRoutingProfileId = '';
let activeRoutingViralPatternMode = 'respect_debate';
let authTokenProvider: AuthTokenProvider | null = null;
let authRefreshProvider: AuthTokenProvider | null = null;
let currentRateLimitNotice: RateLimitNotice | null = null;
const rateLimitListeners = new Set<RateLimitListener>();

export const AUTH_EXPIRED_EVENT = 'youtumax:auth-expired';

export function setAiAuthRefreshProvider(provider: AuthTokenProvider | null): void {
  authRefreshProvider = provider;
}

function dispatchAuthExpiredEvent(path: string): void {
  if (typeof window === 'undefined') return;
  try {
    window.dispatchEvent(new CustomEvent(AUTH_EXPIRED_EVENT, { detail: { path } }));
  } catch {
    // ignore event errors in restricted contexts
  }
}

export function getStoredByokGeminiKey(): string {
  if (activeByokGeminiKey) return activeByokGeminiKey;
  try {
    if (typeof window !== 'undefined') {
      const raw = window.localStorage.getItem(BYOK_GEMINI_KEY_STORAGE_KEY);
      if (raw && raw.trim()) {
        activeByokGeminiKey = raw.trim();
        return activeByokGeminiKey;
      }
    }
  } catch {
    // ignore storage errors
  }
  return '';
}

export function saveStoredByokGeminiKey(key: string): string {
  const cleaned = String(key || '').trim();
  activeByokGeminiKey = cleaned;
  try {
    if (typeof window !== 'undefined') {
      if (cleaned) {
        window.localStorage.setItem(BYOK_GEMINI_KEY_STORAGE_KEY, cleaned);
      } else {
        window.localStorage.removeItem(BYOK_GEMINI_KEY_STORAGE_KEY);
      }
    }
  } catch {
    // ignore storage errors
  }
  return activeByokGeminiKey;
}

export function clearStoredByokGeminiKey(): void {
  saveStoredByokGeminiKey('');
}

export function getStoredDeepReasoningEnabled(): boolean {
  try {
    if (typeof window !== 'undefined') {
      const raw = window.localStorage.getItem(DEEP_REASONING_STORAGE_KEY);
      if (raw !== null) {
        activeDeepReasoning = raw === 'true' || raw === '1';
        return activeDeepReasoning;
      }
    }
  } catch {
    // ignore storage errors
  }
  return activeDeepReasoning;
}

export function saveStoredDeepReasoningEnabled(enabled: boolean): boolean {
  activeDeepReasoning = Boolean(enabled);
  try {
    if (typeof window !== 'undefined') {
      window.localStorage.setItem(DEEP_REASONING_STORAGE_KEY, activeDeepReasoning ? 'true' : 'false');
    }
  } catch {
    // ignore storage errors
  }
  setActiveReasoningLevel(activeDeepReasoning ? 'MEDIUM' : 'LOW');
  return activeDeepReasoning;
}

export function setActiveCreatorAIContext(ctx: CompiledAIContext | null): void {
  activeCreatorAIContext = ctx;
}

export function getActiveCreatorAIContext(): CompiledAIContext | null {
  return activeCreatorAIContext;
}

export function setActiveVoiceDna(voiceDna: VoiceDnaProfile | null): void {
  activeVoiceDnaProfile = voiceDna;
}

export function setActiveCreatorMemory(memory: CreatorMemoryStore | null): void {
  activeCreatorMemoryStore = memory;
}

export function getActiveCreatorMemory(): CreatorMemoryStore | null {
  return activeCreatorMemoryStore;
}

export function getActiveVoiceDna(): VoiceDnaProfile | null {
  return activeVoiceDnaProfile;
}

export function setActiveProfileRoutingContext(params: {
  profileId?: string | null;
  viralPatternMode?: string | null;
}): void {
  if (typeof params.profileId === 'string') {
    activeRoutingProfileId = params.profileId.trim().slice(0, 120);
  }
  if (typeof params.viralPatternMode === 'string' && params.viralPatternMode.trim()) {
    activeRoutingViralPatternMode = params.viralPatternMode.trim();
  }
}

export function getActiveRoutingProfileId(): string {
  return activeRoutingProfileId;
}

export function setAiAuthTokenProvider(provider: AuthTokenProvider | null): void {
  authTokenProvider = provider;
}

export async function getAiAuthToken(): Promise<string | null> {
  if (!authTokenProvider) return null;
  try {
    return await authTokenProvider();
  } catch {
    return null;
  }
}

export function getActiveReasoningLevel(): ReasoningLevel {
  return activeReasoningLevel;
}

export function setActiveReasoningLevel(level: ReasoningLevel): ReasoningLevel {
  activeReasoningLevel = normalizeReasoningLevel(level, 'LOW');
  return activeReasoningLevel;
}

export function loadStoredReasoningLevel(): ReasoningLevel {
  try {
    const deep = getStoredDeepReasoningEnabled();
    if (deep) {
      activeReasoningLevel = 'MEDIUM';
      return 'MEDIUM';
    }
    const stored = window.localStorage.getItem(REASONING_LEVEL_STORAGE_KEY);
    if (stored) {
      const normalized = normalizeReasoningLevel(stored, 'LOW');
      activeReasoningLevel = normalized;
      return normalized;
    }
  } catch {
    // ignore storage errors in restricted environments
  }
  activeReasoningLevel = 'LOW';
  return 'LOW';
}

export function persistReasoningLevel(level: ReasoningLevel): ReasoningLevel {
  const normalized = setActiveReasoningLevel(level);
  try {
    window.localStorage.setItem(REASONING_LEVEL_STORAGE_KEY, normalized);
  } catch {
    // ignore storage errors
  }
  return normalized;
}

/**
 * Reconciles cloud workspace settings with the active local reasoning level.
 * Preserves explicit cloud `reasoningLevel` ('LOW' | 'MEDIUM' | 'HIGH') when present,
 * and avoids snapping a local 'HIGH' selection back to 'MEDIUM' when syncing against
 * legacy workspace docs that only store boolean `ultraEcoMode`.
 */
export function resolveCloudReasoningLevel(
  currentLevel: ReasoningLevel,
  cloudReasoningLevel: unknown,
  cloudUltraEcoMode: boolean
): ReasoningLevel {
  if (
    cloudReasoningLevel === 'LOW' ||
    cloudReasoningLevel === 'MEDIUM' ||
    cloudReasoningLevel === 'HIGH'
  ) {
    return cloudReasoningLevel;
  }
  if (cloudUltraEcoMode) {
    return 'LOW';
  }
  return currentLevel === 'HIGH' ? 'HIGH' : 'MEDIUM';
}

export async function getActiveAuthToken(): Promise<string | null> {
  if (!authTokenProvider) return null;
  try {
    return await authTokenProvider();
  } catch {
    return null;
  }
}

export function getCurrentRateLimitNotice(): RateLimitNotice | null {
  return currentRateLimitNotice;
}

export function subscribeRateLimitEvents(listener: RateLimitListener): () => void {
  rateLimitListeners.add(listener);
  return () => {
    rateLimitListeners.delete(listener);
  };
}

export function notifyRateLimitExceeded(
  endpoint: string,
  retryAfterSeconds: number,
  message?: string,
  now = Date.now()
): RateLimitNotice {
  const safeSeconds = Math.max(2, Math.min(120, Math.ceil(retryAfterSeconds || 20)));
  const notice: RateLimitNotice = {
    endpoint,
    retryAfterSeconds: safeSeconds,
    expiresAt: now + safeSeconds * 1000,
    message:
      message ||
      `Free-tier rate limit reached. Cooling down for ${safeSeconds}s before retrying.`,
  };
  currentRateLimitNotice = notice;
  for (const listener of rateLimitListeners) {
    listener(notice);
  }
  return notice;
}

export function clearRateLimitNotice(): void {
  currentRateLimitNotice = null;
  for (const listener of rateLimitListeners) {
    listener(null);
  }
}

/**
 * Endpoints that invoke Gemini 4 Hydrogen and should receive:
 * 1) X-AI-Reasoning-Level header,
 * 2) Frontend duplicate-click debouncing,
 * 3) Graceful HTTP 429 cooldown interception.
 */
export function isAiApiEndpoint(url: string, method = 'GET'): boolean {
  if (method.toUpperCase() !== 'POST') return false;
  const pathname = url.split('?')[0];
  if (!pathname.startsWith('/api/')) return false;

  // Exclude non-AI utility / chunk upload / Google OAuth endpoints
  const nonAiPrefixes = [
    '/api/health',
    '/api/video/upload-chunk',
    '/api/notes/upload-image',
    '/api/google/',
    '/api/docs/',
    '/api/reels/feed',
    '/api/reels/load-more',
    '/api/reels/seen',
    '/api/reels/universal-search',
    '/api/admin/niche-learning',
    '/api/niche-learning',
    '/api/admin/sfx',
    '/api/sfx',
    '/api/image-notes',
  ];
  if (nonAiPrefixes.some((prefix) => pathname.startsWith(prefix))) {
    return false;
  }
  if (pathname.startsWith('/api/video/jobs/') && (pathname.endsWith('/chunk') || pathname.endsWith('/init'))) {
    return false;
  }
  return true;
}

export interface DebounceCheckResult {
  allowed: boolean;
  retryAfterMs: number;
}

/**
 * Pure frontend request debouncer that blocks accidental rapid double-clicks
 * on identical AI endpoints within the cooldown window.
 */
export class AiRequestDebouncer {
  private readonly lastTriggerByKey = new Map<string, number>();
  private readonly inFlightKeys = new Set<string>();
  private readonly minIntervalMs: number;

  constructor(minIntervalMs = 700) {
    this.minIntervalMs = Math.max(0, minIntervalMs);
  }

  buildKey(endpoint: string, bodySignature = ''): string {
    return `${endpoint.split('?')[0]}::${bodySignature.slice(0, 240)}`;
  }

  tryAcquire(key: string, now = Date.now()): DebounceCheckResult {
    if (this.inFlightKeys.has(key)) {
      return { allowed: false, retryAfterMs: this.minIntervalMs };
    }
    const last = this.lastTriggerByKey.get(key);
    if (last !== undefined && now - last < this.minIntervalMs) {
      return {
        allowed: false,
        retryAfterMs: Math.max(50, this.minIntervalMs - (now - last)),
      };
    }
    this.lastTriggerByKey.set(key, now);
    this.inFlightKeys.add(key);

    if (this.lastTriggerByKey.size > 120) {
      const cutoff = now - Math.max(this.minIntervalMs * 10, 10_000);
      for (const [k, ts] of this.lastTriggerByKey.entries()) {
        if (ts < cutoff && !this.inFlightKeys.has(k)) {
          this.lastTriggerByKey.delete(k);
        }
      }
    }

    return { allowed: true, retryAfterMs: 0 };
  }

  release(key: string): void {
    this.inFlightKeys.delete(key);
  }

  reset(): void {
    this.lastTriggerByKey.clear();
    this.inFlightKeys.clear();
  }
}

const sharedDebouncer = new AiRequestDebouncer(650);

export interface AiFetchOptions {
  fetchImpl?: typeof fetch;
  debouncer?: AiRequestDebouncer;
  disableAutoRetry?: boolean;
}

/**
 * Explicit fetch wrapper for Gemini 4 Hydrogen API routes.
 * Never mutates `window.fetch` (safe in getter-only iframe/sandboxed Windows).
 * Automatically:
 * - sends the active LOW / MEDIUM / HIGH reasoning level header,
 * - debounces accidental rapid duplicate clicks,
 * - transparently retries short transient 429/503 responses so Hydrogen Free feels seamless,
 * - surfaces clean HTTP 429 cooldown banners only on longer upstream pauses.
 */
export async function aiFetch(
  input: RequestInfo | URL,
  init?: RequestInit,
  options?: AiFetchOptions
): Promise<Response> {
  const nativeFetch =
    options?.fetchImpl ??
    ((req: RequestInfo | URL, reqInit?: RequestInit) => globalThis.fetch(req, reqInit));
  const debouncer = options?.debouncer ?? sharedDebouncer;

  const rawUrl =
    typeof input === 'string'
      ? input
      : input instanceof URL
        ? input.pathname + input.search
        : input.url;

  let urlPath = rawUrl;
  try {
    if (typeof window !== 'undefined' && rawUrl.startsWith(window.location.origin)) {
      urlPath = rawUrl.slice(window.location.origin.length);
    }
  } catch {
    // keep rawUrl
  }

  const method = (
    init?.method ||
    (typeof input !== 'string' && !(input instanceof URL) ? input.method : 'GET') ||
    'GET'
  ).toUpperCase();

  if (!isAiApiEndpoint(urlPath, method)) {
    if (urlPath.startsWith('/api/')) {
      const headers = new Headers(
        init?.headers || (typeof input !== 'string' && !(input instanceof URL) ? input.headers : undefined)
      );
      const byokKey = getStoredByokGeminiKey();
      if (byokKey && !headers.has(BYOK_GEMINI_KEY_HEADER)) {
        headers.set(BYOK_GEMINI_KEY_HEADER, byokKey);
      }
      if (getStoredDeepReasoningEnabled() && !headers.has(DEEP_REASONING_HEADER)) {
        headers.set(DEEP_REASONING_HEADER, '1');
      }
      if (!headers.has(UI_LANGUAGE_HEADER)) {
        headers.set(UI_LANGUAGE_HEADER, getActiveUiLanguage());
      }
      if (!headers.has('Authorization') && authTokenProvider) {
        try {
          const token = await authTokenProvider();
          if (token) {
            headers.set('Authorization', `Bearer ${token}`);
          }
        } catch {
          // Proceed without auth header
        }
      }
      let nonAiRes = await nativeFetch(input, { ...init, headers });
      if (nonAiRes.status === 401 && authRefreshProvider) {
        try {
          const freshToken = await authRefreshProvider();
          if (freshToken) {
            headers.set('Authorization', `Bearer ${freshToken}`);
            nonAiRes = await nativeFetch(input, { ...init, headers });
          }
        } catch {
          // keep original 401 response
        }
      }
      if (nonAiRes.status === 401) {
        dispatchAuthExpiredEvent(urlPath);
      }
      void syncCreditsFromResponse(nonAiRes);
      return nonAiRes;
    }
    return nativeFetch(input, init);
  }

  const cleanPathname = urlPath.split('?')[0];
  const skipDebounce =
    cleanPathname.startsWith('/api/scripts/brief-questions') ||
    cleanPathname.startsWith('/api/scripts/generate-concepts-from-brief') ||
    cleanPathname.startsWith('/api/scripts/generate-from-brief');

  const bodySignature = typeof init?.body === 'string' ? init.body : '';
  const debounceKey = debouncer.buildKey(urlPath, bodySignature);

  if (!skipDebounce) {
    const guard = debouncer.tryAcquire(debounceKey);

    if (!guard.allowed) {
      const waitSec = Math.max(1, Math.ceil(guard.retryAfterMs / 1000));
      return new Response(
        JSON.stringify({
          error: 'Request already in progress—please wait a moment before clicking again.',
          code: 'DEBOUNCED_DUPLICATE',
          retryAfterSeconds: waitSec,
        }),
        {
          status: 429,
          headers: {
            'Content-Type': 'application/json',
            'Retry-After': String(waitSec),
          },
        }
      );
    }
  }

  const headers = new Headers(
    init?.headers || (typeof input !== 'string' && !(input instanceof URL) ? input.headers : undefined)
  );
  if (!headers.has(REASONING_LEVEL_HEADER)) {
    headers.set(REASONING_LEVEL_HEADER, getActiveReasoningLevel());
  }
  const byokKey = getStoredByokGeminiKey();
  if (byokKey && !headers.has(BYOK_GEMINI_KEY_HEADER)) {
    headers.set(BYOK_GEMINI_KEY_HEADER, byokKey);
  }
  if (getStoredDeepReasoningEnabled() && !headers.has(DEEP_REASONING_HEADER)) {
    headers.set(DEEP_REASONING_HEADER, '1');
  }
  if (!headers.has(UI_LANGUAGE_HEADER)) {
    headers.set(UI_LANGUAGE_HEADER, getActiveUiLanguage());
  }
  if (!headers.has(CREATOR_PROFILE_HEADER) && activeCreatorAIContext) {
    const encoded = encodeCreatorContextHeader(activeCreatorAIContext);
    if (encoded) {
      headers.set(CREATOR_PROFILE_HEADER, encoded);
    }
  }
  if (!headers.has(VOICE_DNA_HEADER) && !headers.has(VOICE_DNA_DISABLED_HEADER) && activeVoiceDnaProfile) {
    if (activeVoiceDnaProfile.enabled) {
      const encodedVoice = encodeVoiceDnaHeader(activeVoiceDnaProfile);
      if (encodedVoice) {
        headers.set(VOICE_DNA_HEADER, encodedVoice);
      }
    } else {
      headers.set(VOICE_DNA_DISABLED_HEADER, '1');
    }
  }
  if (!headers.has(CREATOR_MEMORY_HEADER) && activeCreatorMemoryStore) {
    const encodedMemory = encodeCreatorMemoryHeader(activeCreatorMemoryStore);
    if (encodedMemory) {
      headers.set(CREATOR_MEMORY_HEADER, encodedMemory);
    }
  }
  if (!headers.has(ACTIVE_PROFILE_ID_HEADER) && activeRoutingProfileId) {
    headers.set(ACTIVE_PROFILE_ID_HEADER, activeRoutingProfileId);
  }
  if (!headers.has(VIRAL_PATTERN_MODE_HEADER) && activeRoutingViralPatternMode) {
    headers.set(VIRAL_PATTERN_MODE_HEADER, activeRoutingViralPatternMode);
  }
  if (!headers.has('Authorization') && authTokenProvider) {
    try {
      const token = await authTokenProvider();
      if (token) {
        headers.set('Authorization', `Bearer ${token}`);
      }
    } catch {
      // Proceed without auth header (guest / unauthenticated fallback)
    }
  }

  try {
    const maxRetries = options?.disableAutoRetry ? 0 : 1;
    let response = await nativeFetch(input, {
      ...init,
      headers,
    });

    if (response.status === 401 && authRefreshProvider) {
      try {
        const freshToken = await authRefreshProvider();
        if (freshToken) {
          headers.set('Authorization', `Bearer ${freshToken}`);
          response = await nativeFetch(input, {
            ...init,
            headers,
          });
        }
      } catch {
        // keep original 401 response
      }
    }
    if (response.status === 401) {
      dispatchAuthExpiredEvent(urlPath);
    }

    for (let retryAttempt = 0; retryAttempt < maxRetries; retryAttempt++) {
      if (response.status !== 429 && response.status !== 503) {
        break;
      }
      const cloned = response.clone();
      let errorMsg = '';
      let bodyRetryAfter: number | undefined;
      try {
        const parsed = (await cloned.json()) as { error?: string; retryAfterSeconds?: number };
        errorMsg = typeof parsed?.error === 'string' ? parsed.error : '';
        if (typeof parsed?.retryAfterSeconds === 'number') {
          bodyRetryAfter = parsed.retryAfterSeconds;
        }
      } catch {
        // ignore non-json bodies
      }
      const retrySeconds = parseRetryAfterSeconds(
        bodyRetryAfter ?? response.headers.get('Retry-After'),
        errorMsg,
        response.status === 503 ? 2 : 20
      );
      if (retrySeconds > 10) {
        break;
      }
      await new Promise((r) => setTimeout(r, Math.max(400, retrySeconds * 1000)));
      response = await nativeFetch(input, {
        ...init,
        headers,
      });
    }

    if (response.ok) {
      void syncCreditsFromResponse(response);
      if (currentRateLimitNotice) {
        clearRateLimitNotice();
      }
      recordWorkspaceAiRun();
      if (typeof window !== 'undefined') {
        try {
          window.dispatchEvent(new CustomEvent('youtumax:usage-updated'));
        } catch {
          // ignore event dispatch errors in restricted contexts
        }
      }
      return response;
    }

    if (response.status === 429) {
      const cloned = response.clone();
      let errorMsg = '';
      let bodyRetryAfter: number | undefined;
      try {
        const parsed = (await cloned.json()) as { error?: string; retryAfterSeconds?: number };
        errorMsg = typeof parsed?.error === 'string' ? parsed.error : '';
        if (typeof parsed?.retryAfterSeconds === 'number') {
          bodyRetryAfter = parsed.retryAfterSeconds;
        }
      } catch {
        // ignore non-json 429 bodies
      }

      const retrySeconds = parseRetryAfterSeconds(
        bodyRetryAfter ?? response.headers.get('Retry-After'),
        errorMsg,
        20
      );
      notifyRateLimitExceeded(
        urlPath.split('?')[0],
        retrySeconds,
        errorMsg || USER_FRIENDLY_QUOTA_NOTICE
      );
    }

    // Always sync X-Credits-Remaining / X-Credits-Refunded / 402 / 403 on ALL non-2xx responses too
    void syncCreditsFromResponse(response);

    return response;
  } finally {
    debouncer.release(debounceKey);
  }
}

