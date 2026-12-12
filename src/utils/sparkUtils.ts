import { LOCAL_SPARK_BANK } from '../data/localSparkBank';
import type { IdeaNote, ScriptBlueprint } from '../types/script';

const GYM_SPECIFIC_SPARK_REGEX =
  /\b(gym|dumbbell|barbell|kettlebell|squat\s*rack|deadlift|bench\s*press|push\s*day|pull\s*day|leg\s*day|hyrox|sled|turf|chalk|weight\s*plates|treadmill|cable\s*machine|smith\s*machine|workout|bicep|tricep|lat\s*pulldown|basic[\s-]*fit|mcfit)\b/i;

export const NON_GYM_LOCAL_SPARK_BANK: readonly string[] = LOCAL_SPARK_BANK.filter(
  (spark) => !GYM_SPECIFIC_SPARK_REGEX.test(spark)
);

export const SPARK_REFRESH_INTERVAL_MS = 4 * 60 * 60 * 1000; // 4 hours
export const LOCAL_SPARK_BANK_SIZE = NON_GYM_LOCAL_SPARK_BANK.length;

export const DEFAULT_STARTER_SPARKS: string[] = NON_GYM_LOCAL_SPARK_BANK.slice(0, 4);

export interface CachedStarterSparks {
  sparks: string[];
  generatedAt: string;
  source?: 'local' | 'vault' | 'gemini';
  localCursor?: number;
  vaultCursor?: number;
}

/**
 * Picks 4 distinct sparks sequentially from the 1,000-spark local bank (wrapping smoothly).
 * Because LOCAL_SPARK_BANK is interleaved 4-by-4 across Camera, Solo Gym/Travel, Lighting/Color,
 * and Sound/Retention, every 4-spark slice covers all 4 pillars at $0 / 0 tokens.
 */
export function pickLocalSparksBatch(
  cursor: number,
  bank: readonly string[] = NON_GYM_LOCAL_SPARK_BANK,
  count = 4
): { sparks: string[]; nextCursor: number } {
  const len = bank.length;
  if (len === 0) {
    return { sparks: DEFAULT_STARTER_SPARKS, nextCursor: 0 };
  }
  const safeStart = ((Math.floor(cursor) % len) + len) % len;
  const sparks: string[] = [];
  for (let i = 0; i < Math.min(count, len); i++) {
    sparks.push(bank[(safeStart + i) % len]);
  }
  return {
    sparks,
    nextCursor: (safeStart + count) % len,
  };
}

/**
 * Synthesizes a rich, deduplicated pool of zero-token idea sparks directly from the creator's
 * Reference Vault (prioritizing auto-vaulted Banger scripts, then reference blueprints, plus active notes).
 */
export function buildVaultSparksPool(
  vaultScripts: readonly ScriptBlueprint[],
  ideaNotes: readonly IdeaNote[] = []
): string[] {
  const pool: string[] = [];
  const seen = new Set<string>();

  const pushUnique = (raw: string) => {
    const cleaned = raw.replace(/\s+/g, ' ').trim();
    if (cleaned.length < 16) return;
    const key = cleaned.toLowerCase().slice(0, 64);
    if (seen.has(key)) return;
    seen.add(key);
    pool.push(cleaned.slice(0, 178));
  };

  // 1. Auto-vaulted Banger scripts first — remix proven winners into fresh sequels & angles
  const bangers = vaultScripts.filter((s) => s.performanceLog?.outcome === 'banger');
  for (const script of bangers) {
    const hook = script.timeline[0]?.onScreenText?.trim() || script.title.trim();
    const lesson = script.performanceLog?.lesson?.trim();
    if (lesson) {
      pushUnique(
        `Proven Banger sequel to "${script.title}": build a fresh 40s breakdown repeating what worked (${lesson}).`
      );
    } else {
      pushUnique(
        `Proven Banger sequel to "${script.title}": take the winning "${hook}" angle and flip it for a fresh real-world scenario.`
      );
    }
    if (script.goal?.trim()) {
      pushUnique(
        `Banger spin-off (${script.category}): ${script.goal.trim()} — shoot a contrarian 3-step visual proof version.`
      );
    }
  }

  // 2. Reference Vault blueprints — fresh solo-creator remixes grounded in proven structure
  const refs = vaultScripts.filter((s) => s.performanceLog?.outcome !== 'banger');
  for (const ref of refs) {
    const hookText = ref.timeline[0]?.onScreenText?.trim();
    const visualHook = ref.timeline[0]?.visualCue?.trim();
    pushUnique(
      `Vault remix of "${ref.title}" (${ref.category}): adapt the "${hookText || ref.subtitle || ref.title}" hook to a real shoot or workflow mistake you caught this week.`
    );
    if (visualHook && visualHook.length > 14) {
      pushUnique(
        `Visual spin-off from "${ref.title}": open with "${visualHook.slice(0, 78)}" then reveal your 3-step fix.`
      );
    }
  }

  // 3. Active Idea Notes (optional extra fuel from the creator's own vault of thoughts)
  for (const note of ideaNotes) {
    if (note.status === 'implemented') continue;
    const text = (note.content || note.title || '').trim();
    if (text.length >= 18) {
      pushUnique(`From your Idea Notes: ${text}`);
    }
  }

  return pool.length > 0 ? pool : [...NON_GYM_LOCAL_SPARK_BANK];
}

/**
 * Advances to the next 4 sparks directly from the creator's Vault pool at 0 AI tokens.
 */
export function advanceVaultSparksCache(
  currentVaultCursor: number | undefined,
  vaultPool: readonly string[],
  nowMs: number = Date.now(),
  currentLocalCursor?: number
): CachedStarterSparks {
  const effectivePool = vaultPool.length >= 4 ? vaultPool : [...vaultPool, ...NON_GYM_LOCAL_SPARK_BANK];
  const cursor =
    typeof currentVaultCursor === 'number' && Number.isFinite(currentVaultCursor)
      ? currentVaultCursor
      : 0;
  const { sparks, nextCursor } = pickLocalSparksBatch(cursor, effectivePool, 4);
  return {
    sparks,
    generatedAt: new Date(nowMs).toISOString(),
    source: 'vault',
    localCursor: currentLocalCursor,
    vaultCursor: nextCursor,
  };
}

/**
 * Computes the deterministic initial 4-hour time-slot batch from the 1,000-spark local bank
 * so brand-new loads start immediately with 0 Gemini API calls.
 */
export function getInitialLocalSparks(
  nowMs: number = Date.now(),
  bank: readonly string[] = NON_GYM_LOCAL_SPARK_BANK
): CachedStarterSparks {
  const totalSlots = Math.max(1, Math.floor(bank.length / 4));
  const slot = Math.floor(nowMs / SPARK_REFRESH_INTERVAL_MS) % totalSlots;
  const cursor = slot * 4;
  const { sparks, nextCursor } = pickLocalSparksBatch(cursor, bank, 4);
  return {
    sparks,
    generatedAt: new Date(nowMs).toISOString(),
    source: 'local',
    localCursor: nextCursor,
  };
}

/**
 * Advances to the next 4 sparks in the non-gym local bank (used for 100% free 4-hour auto-rotations).
 */
export function advanceLocalSparksCache(
  currentCursor: number | undefined,
  nowMs: number = Date.now(),
  bank: readonly string[] = NON_GYM_LOCAL_SPARK_BANK
): CachedStarterSparks {
  const cursor = typeof currentCursor === 'number' && Number.isFinite(currentCursor)
    ? currentCursor
    : (Math.floor(nowMs / SPARK_REFRESH_INTERVAL_MS) % Math.max(1, Math.floor(bank.length / 4))) * 4;
  const { sparks, nextCursor } = pickLocalSparksBatch(cursor, bank, 4);
  return {
    sparks,
    generatedAt: new Date(nowMs).toISOString(),
    source: 'local',
    localCursor: nextCursor,
  };
}

/**
 * Returns true if the cached starter sparks are missing, invalid, or older than 4 hours.
 */
export function isSparksCacheStale(
  generatedAt: string | null | undefined,
  nowMs: number = Date.now(),
  intervalMs: number = SPARK_REFRESH_INTERVAL_MS
): boolean {
  if (!generatedAt) return true;
  const parsed = Date.parse(generatedAt);
  if (!Number.isFinite(parsed)) return true;
  return nowMs - parsed >= intervalMs;
}

/**
 * Formats a concise human countdown until the next automatic 4-hour spark refresh.
 */
export function formatNextSparkRefresh(
  generatedAt: string | null | undefined,
  nowMs: number = Date.now(),
  intervalMs: number = SPARK_REFRESH_INTERVAL_MS
): string {
  if (!generatedAt) return 'Auto-rotates every 4h (Free)';
  const parsed = Date.parse(generatedAt);
  if (!Number.isFinite(parsed)) return 'Auto-rotates every 4h (Free)';
  const remainingMs = intervalMs - (nowMs - parsed);
  if (remainingMs <= 60_000) return 'Rotating soon';
  const totalMinutes = Math.ceil(remainingMs / 60_000);
  const hours = Math.floor(totalMinutes / 60);
  const mins = totalMinutes % 60;
  if (hours > 0 && mins > 0) return `Next free rotate in ${hours}h ${mins}m`;
  if (hours > 0) return `Next free rotate in ${hours}h`;
  return `Next free rotate in ${mins}m`;
}

/**
 * Ensures we always have exactly 4 clean, distinct, non-empty spark ideas.
 */
export function sanitizeSparksList(
  raw: unknown,
  fallback: string[] = DEFAULT_STARTER_SPARKS
): string[] {
  const cleaned: string[] = [];
  const seen = new Set<string>();

  if (Array.isArray(raw)) {
    for (const item of raw) {
      if (typeof item !== 'string') continue;
      const text = item.replace(/\s+/g, ' ').trim();
      if (text.length < 12) continue;
      const key = text.toLowerCase();
      if (seen.has(key)) continue;
      seen.add(key);
      cleaned.push(text.slice(0, 180));
      if (cleaned.length === 4) break;
    }
  }

  for (const fb of fallback) {
    if (cleaned.length >= 4) break;
    const key = fb.toLowerCase();
    if (!seen.has(key)) {
      seen.add(key);
      cleaned.push(fb);
    }
  }

  return cleaned.slice(0, 4);
}
