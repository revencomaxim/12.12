/**
 * Pure utilities for 100% free-tier Gemini 4 Hydrogen (`gemini-4-hydrogen`)
 * routing, LOW/MEDIUM/HIGH reasoning selection, lightweight rate limiting,
 * token-budget enforcement, and procedural cinema art rendering.
 */

export type ReasoningLevel = 'LOW' | 'MEDIUM' | 'HIGH';
export type SafeThinkingTier = ReasoningLevel;

export type AiTaskKind =
  | 'sparks'
  | 'questions'
  | 'ideas'
  | 'script-generate'
  | 'rewrite-beat'
  | 'style-analyze'
  | 'transcribe'
  | 'video-analyze'
  | 'director-tool'
  | 'director-vision'
  | 'script-learning'
  | 'carousel'
  | 'scene-director'
  | 'scene-plan'
  | 'scene-scan'
  | 'soundtrack'
  | 'storyboard-plan'
  | 'storyboard-art'
  | 'storyboard-organize'
  | 'voice-turn'
  | 'chat'
  | 'general';

/** Exclusive free-tier model locked across the entire codebase. */
export const HYDROGEN_MODEL = 'gemini-4-hydrogen' as const;

export interface ModelRoutePlan {
  primaryModel: typeof HYDROGEN_MODEL;
  primaryThinking: ReasoningLevel;
  fallbackModel: typeof HYDROGEN_MODEL;
  fallbackThinking: ReasoningLevel;
}

export const VALID_REASONING_LEVELS: readonly ReasoningLevel[] = [
  'LOW',
  'MEDIUM',
  'HIGH',
] as const;

/**
 * Default reasoning depth per task to stay well inside free-tier rate limits:
 * - Simple/fast UI tasks default to LOW.
 * - Complex multimodal / deep synthesis tasks default to MEDIUM.
 * Users can override to LOW, MEDIUM, or HIGH at any time.
 */
const COMPLEX_REASONING_TASKS = new Set<AiTaskKind>([
  'script-generate',
  'video-analyze',
  'script-learning',
  'scene-director',
  'scene-plan',
  'scene-scan',
  'director-vision',
  'style-analyze',
]);

export function normalizeReasoningLevel(
  raw: unknown,
  fallback: ReasoningLevel = 'LOW'
): ReasoningLevel {
  if (typeof raw === 'string') {
    const upper = raw.trim().toUpperCase();
    if (upper === 'LOW' || upper === 'MEDIUM' || upper === 'HIGH') {
      return upper;
    }
  }
  return fallback;
}

export function getDefaultReasoningLevelForTask(task: AiTaskKind): ReasoningLevel {
  return COMPLEX_REASONING_TASKS.has(task) ? 'MEDIUM' : 'LOW';
}

/**
 * Ensures we strictly pass LOW, MEDIUM, or HIGH to `gemini-4-hydrogen`.
 * Never returns MINIMAL (unsupported by gemini-4-hydrogen).
 */
export function getSafeThinkingTier(
  _model: string,
  requested: string | ReasoningLevel | undefined
): ReasoningLevel {
  return normalizeReasoningLevel(requested, 'LOW');
}

export interface TaskRouteOptions {
  /** Explicit user-selected reasoning level (LOW | MEDIUM | HIGH). */
  reasoningLevel?: ReasoningLevel | string | null;
  /** Legacy ecoMode flag fallback when no explicit reasoningLevel is supplied. */
  ecoMode?: boolean;
}

/**
 * Routes 100% of AI workflows exclusively to `gemini-4-hydrogen`.
 * Honors explicit user reasoning level when provided; otherwise uses
 * LOW for simple/fast UI tasks (or ecoMode=true) and MEDIUM for complex tasks.
 */
export function getModelRouteForTask(
  task: AiTaskKind,
  options: TaskRouteOptions = {}
): ModelRoutePlan {
  const hasExplicitLevel =
    typeof options.reasoningLevel === 'string' &&
    ['LOW', 'MEDIUM', 'HIGH'].includes(options.reasoningLevel.trim().toUpperCase());

  const resolvedLevel: ReasoningLevel = hasExplicitLevel
    ? normalizeReasoningLevel(options.reasoningLevel, 'LOW')
    : options.ecoMode
      ? 'LOW'
      : getDefaultReasoningLevelForTask(task);

  const fallbackLevel: ReasoningLevel =
    resolvedLevel === 'HIGH' ? 'MEDIUM' : 'LOW';

  return {
    primaryModel: HYDROGEN_MODEL,
    primaryThinking: resolvedLevel,
    fallbackModel: HYDROGEN_MODEL,
    fallbackThinking: fallbackLevel,
  };
}

export function getChatThinkingTierForModel(
  _model: string,
  reasoningLevel: ReasoningLevel = 'LOW'
): ReasoningLevel {
  return normalizeReasoningLevel(reasoningLevel, 'LOW');
}

/**
 * Safe output token caps calibrated for `gemini-4-hydrogen`.
 * Note: `maxOutputTokens` includes BOTH internal thinking tokens and visible
 * response tokens, so MEDIUM and HIGH allocate generous thinking headroom
 * so reasoning never starves or truncates structured JSON / prose replies.
 */
export function getMaxOutputTokensForTask(
  task: AiTaskKind,
  reasoningLevelOrEco: ReasoningLevel | boolean = 'LOW'
): number {
  const level: ReasoningLevel =
    typeof reasoningLevelOrEco === 'boolean'
      ? reasoningLevelOrEco
        ? 'LOW'
        : 'MEDIUM'
      : normalizeReasoningLevel(reasoningLevelOrEco, 'LOW');

  const baseCaps: Record<AiTaskKind, number> = {
    sparks: 1600,
    questions: 2400,
    ideas: 4200,
    'script-generate': 6000,
    'rewrite-beat': 2200,
    'style-analyze': 3200,
    transcribe: 2000,
    'video-analyze': 6800,
    'director-tool': 4200,
    'director-vision': 4000,
    'script-learning': 3600,
    carousel: 4800,
    'scene-director': 6000,
    'scene-plan': 6000,
    'scene-scan': 5200,
    soundtrack: 3400,
    'storyboard-plan': 4200,
    'storyboard-art': 2400,
    'storyboard-organize': 3200,
    'voice-turn': 2000,
    chat: 2600,
    general: 3200,
  };

  const base = baseCaps[task] ?? 3200;
  if (level === 'HIGH') {
    return Math.max(16384, Math.round(base * 3.5));
  }
  if (level === 'MEDIUM') {
    return Math.max(base + 2048, Math.round(base * 1.45));
  }
  return Math.round(base * 0.9);
}

/**
 * Returns the `maxOutputTokens` value to send in Gemini `config`.
 * On `HIGH` reasoning, returns `undefined` so internal thinking tokens
 * (which count toward `maxOutputTokens`) never starve or truncate the final output.
 */
export function resolveEffectiveMaxOutputTokens(
  task: AiTaskKind,
  reasoningLevelOrEco: ReasoningLevel | boolean = 'LOW',
  minOutputTokens?: number
): number | undefined {
  const level: ReasoningLevel =
    typeof reasoningLevelOrEco === 'boolean'
      ? reasoningLevelOrEco
        ? 'LOW'
        : 'MEDIUM'
      : normalizeReasoningLevel(reasoningLevelOrEco, 'LOW');

  if (level === 'HIGH') {
    return undefined;
  }

  const taskCap = getMaxOutputTokensForTask(task, level);
  return minOutputTokens !== undefined ? Math.max(taskCap, minOutputTokens) : taskCap;
}

export interface ChatBudgetConfig {
  model: typeof HYDROGEN_MODEL;
  thinkingTier: ReasoningLevel;
  maxMessages: number;
  maxCharsPerMessage: number;
  maxTotalChars: number;
  maxOutputTokens: number;
  /** Undefined on HIGH so deep reasoning tokens never chop off the chat reply. */
  effectiveMaxOutputTokens?: number;
}

export function resolveChatBudgetConfig(
  _requestedModel: unknown,
  reasoningLevelOrEco: ReasoningLevel | boolean = 'LOW'
): ChatBudgetConfig {
  const level: ReasoningLevel =
    typeof reasoningLevelOrEco === 'boolean'
      ? reasoningLevelOrEco
        ? 'LOW'
        : 'MEDIUM'
      : normalizeReasoningLevel(reasoningLevelOrEco, 'LOW');

  if (level === 'LOW') {
    return {
      model: HYDROGEN_MODEL,
      thinkingTier: 'LOW',
      maxMessages: 8,
      maxCharsPerMessage: 1200,
      maxTotalChars: 7500,
      maxOutputTokens: 2400,
      effectiveMaxOutputTokens: 2400,
    };
  }

  if (level === 'HIGH') {
    return {
      model: HYDROGEN_MODEL,
      thinkingTier: 'HIGH',
      maxMessages: 12,
      maxCharsPerMessage: 2000,
      maxTotalChars: 14000,
      maxOutputTokens: 16384,
      effectiveMaxOutputTokens: undefined,
    };
  }

  return {
    model: HYDROGEN_MODEL,
    thinkingTier: 'MEDIUM',
    maxMessages: 10,
    maxCharsPerMessage: 1600,
    maxTotalChars: 10500,
    maxOutputTokens: 4800,
    effectiveMaxOutputTokens: 4800,
  };
}

/**
 * Collapses redundant whitespace and blank lines to reduce prompt token count.
 */
export function compactPromptWhitespace(prompt: string): string {
  return prompt
    .replace(/[ \t]+\n/g, '\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

export interface ChatHistoryItem {
  role: string;
  text: string;
}

export interface TrimChatHistoryOptions {
  maxMessages?: number;
  maxCharsPerMessage?: number;
  maxTotalChars?: number;
}

export function trimChatHistoryForBudget(
  history: ChatHistoryItem[],
  options: TrimChatHistoryOptions = {}
): ChatHistoryItem[] {
  const maxMessages = options.maxMessages ?? 10;
  const maxCharsPerMessage = options.maxCharsPerMessage ?? 1600;
  const maxTotalChars = options.maxTotalChars ?? 10000;

  if (!Array.isArray(history) || history.length === 0) return [];

  const recent = history.slice(-maxMessages);
  const keptReversed: ChatHistoryItem[] = [];
  let totalChars = 0;

  for (let i = recent.length - 1; i >= 0; i--) {
    const item = recent[i];
    const cleanText = String(item.text || '').trim().slice(0, maxCharsPerMessage);
    if (!cleanText) continue;

    if (keptReversed.length > 0 && totalChars + cleanText.length > maxTotalChars) {
      break;
    }

    keptReversed.push({
      role: item.role === 'model' ? 'model' : 'user',
      text: cleanText,
    });
    totalChars += cleanText.length;
  }

  return keptReversed.reverse();
}

export function buildCompactCacheKey(parts: Array<string | number | boolean | null | undefined>): string {
  return parts
    .map((p) => String(p ?? '').trim().toLowerCase().replace(/\s+/g, ' '))
    .join('|');
}

interface CacheEntry<T> {
  value: T;
  expiresAt: number;
  createdAtIso: string;
}

/**
 * Lightweight bounded in-memory TTL cache to avoid duplicate API charges for
 * repeated requests with identical parameters.
 */
export class ResponseTtlCache<T> {
  private readonly store = new Map<string, CacheEntry<T>>();
  private readonly maxEntries: number;

  constructor(maxEntries = 100) {
    this.maxEntries = Math.max(1, maxEntries);
  }

  get(key: string, now = Date.now()): { value: T; createdAtIso: string } | null {
    const entry = this.store.get(key);
    if (!entry) return null;
    if (entry.expiresAt <= now) {
      this.store.delete(key);
      return null;
    }
    this.store.delete(key);
    this.store.set(key, entry);
    return { value: entry.value, createdAtIso: entry.createdAtIso };
  }

  set(key: string, value: T, ttlMs: number, now = Date.now()): void {
    if (ttlMs <= 0) return;
    if (this.store.has(key)) {
      this.store.delete(key);
    }
    this.store.set(key, {
      value,
      expiresAt: now + ttlMs,
      createdAtIso: new Date(now).toISOString(),
    });

    while (this.store.size > this.maxEntries) {
      const oldestKey = this.store.keys().next().value;
      if (oldestKey === undefined) break;
      this.store.delete(oldestKey);
    }
  }

  size(): number {
    return this.store.size;
  }
}

export interface RateLimitCheckResult {
  allowed: boolean;
  retryAfterSeconds: number;
  remainingInMinute: number;
  reason?: 'burst' | 'window';
}

export interface SlidingWindowRateLimiterOptions {
  /** Max requests allowed in the rolling minute window (free-tier safe default: 14). */
  maxPerWindow?: number;
  /** Rolling window duration in ms (default: 60_000ms). */
  windowMs?: number;
  /** Max rapid burst requests allowed in burstWindowMs (default: 4). */
  maxBurst?: number;
  /** Rapid burst window in ms (default: 5_000ms). */
  burstWindowMs?: number;
}

/**
 * Lightweight sliding-window rate limiter for Express AI routes to protect
 * Gemini 4 Hydrogen free-tier RPM limits against accidental spam.
 */
export class SlidingWindowRateLimiter {
  private readonly buckets = new Map<string, number[]>();
  private readonly maxPerWindow: number;
  private readonly windowMs: number;
  private readonly maxBurst: number;
  private readonly burstWindowMs: number;

  constructor(options: SlidingWindowRateLimiterOptions = {}) {
    this.maxPerWindow = Math.max(1, options.maxPerWindow ?? 14);
    this.windowMs = Math.max(1000, options.windowMs ?? 60_000);
    this.maxBurst = Math.max(1, options.maxBurst ?? 4);
    this.burstWindowMs = Math.max(500, options.burstWindowMs ?? 5_000);
  }

  check(key: string, now = Date.now()): RateLimitCheckResult {
    const existing = this.buckets.get(key) ?? [];
    const windowCutoff = now - this.windowMs;
    const recent = existing.filter((ts) => ts > windowCutoff);

    const burstCutoff = now - this.burstWindowMs;
    const burstHits = recent.filter((ts) => ts > burstCutoff);

    if (burstHits.length >= this.maxBurst) {
      const oldestBurst = burstHits[0];
      const retryAfterSeconds = Math.max(
        1,
        Math.ceil((oldestBurst + this.burstWindowMs - now) / 1000)
      );
      this.buckets.set(key, recent);
      return {
        allowed: false,
        retryAfterSeconds,
        remainingInMinute: Math.max(0, this.maxPerWindow - recent.length),
        reason: 'burst',
      };
    }

    if (recent.length >= this.maxPerWindow) {
      const oldestWindow = recent[0];
      const retryAfterSeconds = Math.max(
        1,
        Math.ceil((oldestWindow + this.windowMs - now) / 1000)
      );
      this.buckets.set(key, recent);
      return {
        allowed: false,
        retryAfterSeconds,
        remainingInMinute: 0,
        reason: 'window',
      };
    }

    recent.push(now);
    this.buckets.set(key, recent);

    // Opportunistic cleanup to keep memory bounded
    if (this.buckets.size > 500) {
      for (const [bucketKey, timestamps] of this.buckets.entries()) {
        const active = timestamps.filter((ts) => ts > windowCutoff);
        if (active.length === 0) {
          this.buckets.delete(bucketKey);
        } else {
          this.buckets.set(bucketKey, active);
        }
      }
    }

    return {
      allowed: true,
      retryAfterSeconds: 0,
      remainingInMinute: Math.max(0, this.maxPerWindow - recent.length),
    };
  }

  reset(key?: string): void {
    if (key) {
      this.buckets.delete(key);
    } else {
      this.buckets.clear();
    }
  }
}

/**
 * Extracts a safe retry delay in seconds from Retry-After header or error text.
 */
export function parseRetryAfterSeconds(
  retryAfterHeader: string | number | null | undefined,
  errorText?: string,
  fallbackSeconds = 20
): number {
  if (typeof retryAfterHeader === 'number' && Number.isFinite(retryAfterHeader) && retryAfterHeader > 0) {
    return Math.min(120, Math.ceil(retryAfterHeader));
  }
  if (typeof retryAfterHeader === 'string' && retryAfterHeader.trim()) {
    const parsed = Number(retryAfterHeader.trim());
    if (Number.isFinite(parsed) && parsed > 0) {
      return Math.min(120, Math.ceil(parsed));
    }
  }
  if (typeof errorText === 'string') {
    const match = errorText.match(/(?:retry\s*(?:in|after)\s*|wait\s*)(\d+(?:\.\d+)?)\s*s/i);
    if (match) {
      const sec = Number(match[1]);
      if (Number.isFinite(sec) && sec > 0) {
        return Math.min(120, Math.ceil(sec));
      }
    }
  }
  return fallbackSeconds;
}

export interface ConceptArtDirection {
  shotLabel: string;
  locationLabel: string;
  cameraSpec: string;
  lightingCue: string;
  foregroundCue: string;
  compositionType: 'wide' | 'close-up' | 'low-angle' | 'overhead' | 'silhouette' | 'detail';
  primaryHex: string;
  accentHex: string;
  shadowHex: string;
  lightOriginX: number;
  lightOriginY: number;
  subjectX: number;
  subjectY: number;
}

function escapeXml(str: string): string {
  return String(str || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;');
}

function sanitizeHexColor(hex: string | undefined, fallback: string): string {
  if (typeof hex === 'string' && /^#[0-9a-fA-F]{6}$/.test(hex.trim())) {
    return hex.trim();
  }
  return fallback;
}

/**
 * Renders a crisp 9:16 cinema lighting & framing concept board SVG from
 * `gemini-4-hydrogen` art-direction JSON (zero image-generation API cost).
 */
export function buildSvgConceptArtDataUrl(art: ConceptArtDirection): string {
  const bg = sanitizeHexColor(art.shadowHex, '#080D11');
  const primary = sanitizeHexColor(art.primaryHex, '#1B3A46');
  const accent = sanitizeHexColor(art.accentHex, '#38bdf8');
  const lx = Math.max(10, Math.min(90, Number(art.lightOriginX) || 26)) * 3.6;
  const ly = Math.max(8, Math.min(75, Number(art.lightOriginY) || 22)) * 6.4;
  const sx = Math.max(22, Math.min(78, Number(art.subjectX) || 50)) * 3.6;
  const sy = Math.max(32, Math.min(74, Number(art.subjectY) || 54)) * 6.4;

  const isClose = art.compositionType === 'close-up' || art.compositionType === 'detail';
  const isLow = art.compositionType === 'low-angle';
  const isOverhead = art.compositionType === 'overhead';

  const subjectScale = isClose ? 1.45 : isLow ? 1.15 : 0.9;
  const horizonY = isLow ? 470 : isOverhead ? 210 : 375;

  const title = escapeXml((art.shotLabel || 'CINEMA FRAME STUDY').slice(0, 44));
  const loc = escapeXml((art.locationLabel || 'ARCHITECTURAL SET').slice(0, 38));
  const cam = escapeXml((art.cameraSpec || '24mm · 24fps · 1/50').slice(0, 44));
  const light = escapeXml((art.lightingCue || 'Key + Rim Contrast').slice(0, 52));
  const fg = escapeXml((art.foregroundCue || 'Clean foreground depth').slice(0, 52));

  const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 360 640" width="360" height="640">
  <defs>
    <linearGradient id="bgGrad" x1="0" y1="0" x2="0" y2="1">
      <stop offset="0%" stop-color="${bg}"/>
      <stop offset="58%" stop-color="${primary}" stop-opacity="0.48"/>
      <stop offset="100%" stop-color="#040709"/>
    </linearGradient>
    <radialGradient id="keyLight" cx="${(lx / 360).toFixed(2)}" cy="${(ly / 640).toFixed(2)}" r="0.65">
      <stop offset="0%" stop-color="${accent}" stop-opacity="0.58"/>
      <stop offset="45%" stop-color="${primary}" stop-opacity="0.22"/>
      <stop offset="100%" stop-color="${bg}" stop-opacity="0"/>
    </radialGradient>
    <radialGradient id="rimGlow" cx="${(sx / 360).toFixed(2)}" cy="${((sy - 40) / 640).toFixed(2)}" r="0.34">
      <stop offset="0%" stop-color="${accent}" stop-opacity="0.45"/>
      <stop offset="100%" stop-color="${bg}" stop-opacity="0"/>
    </radialGradient>
  </defs>
  <rect width="360" height="640" fill="url(#bgGrad)"/>
  <rect width="360" height="640" fill="url(#keyLight)"/>
  <!-- Architectural perspective lines -->
  <g stroke="${primary}" stroke-opacity="0.32" stroke-width="1">
    <line x1="0" y1="${horizonY}" x2="360" y2="${horizonY}"/>
    <line x1="0" y1="640" x2="${sx}" y2="${horizonY}"/>
    <line x1="360" y1="640" x2="${sx}" y2="${horizonY}"/>
    <line x1="0" y1="0" x2="${sx}" y2="${horizonY}"/>
    <line x1="360" y1="0" x2="${sx}" y2="${horizonY}"/>
    <rect x="28" y="88" width="304" height="444" fill="none" stroke-dasharray="4 6" stroke-opacity="0.22"/>
  </g>
  <!-- Rule of thirds guides -->
  <g stroke="#F1F5F6" stroke-opacity="0.09" stroke-width="1">
    <line x1="120" y1="48" x2="120" y2="560"/>
    <line x1="240" y1="48" x2="240" y2="560"/>
    <line x1="20" y1="213" x2="340" y2="213"/>
    <line x1="20" y1="426" x2="340" y2="426"/>
  </g>
  <!-- Practical light beam cone -->
  <polygon points="${lx},${ly} ${Math.max(10, sx - 90)},${sy + 140} ${Math.min(350, sx + 95)},${sy + 140}" fill="${accent}" fill-opacity="0.09"/>
  <circle cx="${lx}" cy="${ly}" r="14" fill="${accent}" fill-opacity="0.85"/>
  <circle cx="${lx}" cy="${ly}" r="34" fill="${accent}" fill-opacity="0.18"/>
  <!-- Subject silhouette block -->
  <rect width="360" height="640" fill="url(#rimGlow)"/>
  <g transform="translate(${sx}, ${sy}) scale(${subjectScale})">
    <ellipse cx="0" cy="118" rx="64" ry="14" fill="#000000" fill-opacity="0.55"/>
    <circle cx="0" cy="-64" r="24" fill="#0B1216" stroke="${accent}" stroke-opacity="0.65" stroke-width="2"/>
    <path d="M-42,108 L-34,-24 C-32,-38 -16,-44 0,-44 C16,-44 32,-38 34,-24 L42,108 Z" fill="#0A1014" stroke="${primary}" stroke-width="2"/>
    <path d="M-34,-24 C-32,-38 -16,-44 0,-44" fill="none" stroke="${accent}" stroke-width="2.5" stroke-opacity="0.85"/>
  </g>
  <!-- Viewfinder corners -->
  <g stroke="#2BB3C0" stroke-width="2" fill="none" stroke-opacity="0.75">
    <path d="M22 44 V22 H44"/>
    <path d="M316 22 H338 V44"/>
    <path d="M22 508 V530 H44"/>
    <path d="M316 530 H338 V508"/>
  </g>
  <!-- Top HUD bar -->
  <rect x="20" y="20" width="320" height="32" rx="4" fill="#070B0E" fill-opacity="0.78"/>
  <text x="32" y="40" fill="#2BB3C0" font-family="monospace" font-size="10" font-weight="700">9:16 BLOCKING · ${loc}</text>
  <!-- Bottom Art Direction Plate -->
  <rect x="16" y="538" width="328" height="86" rx="6" fill="#070B0E" fill-opacity="0.9" stroke="#1E2E37"/>
  <text x="28" y="558" fill="#F1F5F6" font-family="sans-serif" font-size="12" font-weight="700">${title}</text>
  <text x="28" y="576" fill="${accent}" font-family="monospace" font-size="10">${cam}</text>
  <text x="28" y="594" fill="#A2B3BC" font-family="sans-serif" font-size="10">LIGHT: ${light}</text>
  <text x="28" y="611" fill="#7D939E" font-family="sans-serif" font-size="10">FG: ${fg}</text>
</svg>`;

  const base64 =
    typeof Buffer !== 'undefined'
      ? Buffer.from(svg, 'utf-8').toString('base64')
      : btoa(unescape(encodeURIComponent(svg)));

  return `data:image/svg+xml;base64,${base64}`;
}

/**
 * Extracts and deduplicates all configured Gemini API keys from server env vars
 * (`GEMINI_API_KEY`, comma/newline separated `GEMINI_API_KEYS`, and `GEMINI_API_KEY_1..10`)
 * for seamless free-tier round-robin & automatic 429 failover.
 */
export function parseGeminiApiKeyPool(
  env: Record<string, string | undefined>
): string[] {
  const candidates: string[] = [];
  const pushRaw = (raw: string | undefined) => {
    if (!raw || typeof raw !== 'string') return;
    for (const part of raw.split(/[,;\n\r\s]+/)) {
      const cleaned = part.trim();
      if (!cleaned || cleaned === 'MY_GEMINI_API_KEY') continue;
      if (!candidates.includes(cleaned)) {
        candidates.push(cleaned);
      }
    }
  };

  pushRaw(env.GEMINI_API_KEY);
  pushRaw(env.GEMINI_API_KEYS);
  for (let i = 1; i <= 10; i++) {
    pushRaw(env[`GEMINI_API_KEY_${i}`]);
  }
  pushRaw(env.GOOGLE_API_KEY);
  pushRaw(env.API_KEY);
  return candidates;
}

/**
 * Round-robin Gemini API key pool with automatic per-key temporary 429 cooldown
 * so bursts seamlessly rotate across keys without blocking free-tier workflows.
 */
export class GeminiKeyPool {
  private readonly cooldownUntil = new Map<string, number>();
  private readonly keys: string[];
  private cursor = 0;

  constructor(keys: string[]) {
    this.keys = keys;
  }

  size(): number {
    return this.keys.length;
  }

  hasKeys(): boolean {
    return this.keys.length > 0;
  }

  pickKey(now = Date.now(), exclude = new Set<string>()): string | null {
    if (this.keys.length === 0) return null;
    const total = this.keys.length;

    // 1. Prefer a healthy key not in cooldown and not excluded
    for (let offset = 0; offset < total; offset++) {
      const idx = (this.cursor + offset) % total;
      const key = this.keys[idx];
      const cooledUntil = this.cooldownUntil.get(key) ?? 0;
      if (!exclude.has(key) && cooledUntil <= now) {
        this.cursor = (idx + 1) % total;
        return key;
      }
    }

    // 2. Next prefer any non-excluded key (pick soonest cooldown expiry)
    const remaining = this.keys.filter((k) => !exclude.has(k));
    if (remaining.length > 0) {
      remaining.sort(
        (a, b) => (this.cooldownUntil.get(a) ?? 0) - (this.cooldownUntil.get(b) ?? 0)
      );
      return remaining[0];
    }

    // 3. Fallback to soonest cooldown expiry overall
    const allSorted = [...this.keys].sort(
      (a, b) => (this.cooldownUntil.get(a) ?? 0) - (this.cooldownUntil.get(b) ?? 0)
    );
    return allSorted[0] ?? null;
  }

  markRateLimited(key: string, cooldownMs = 25_000, now = Date.now()): void {
    if (!key) return;
    this.cooldownUntil.set(key, now + Math.max(1000, cooldownMs));
  }

  clearCooldown(key: string): void {
    this.cooldownUntil.delete(key);
  }
}
