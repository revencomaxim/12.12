import type { TextHookStyle } from '../types/script.ts';

export const REQUIRED_TEXT_HOOK_STYLES: readonly TextHookStyle[] = [
  'controversial',
  'simple',
  'curious',
  'negative',
  'positive',
  'story',
] as const;

export const TEXT_HOOK_STYLE_LABELS: Record<TextHookStyle, string> = {
  controversial: 'Controversial',
  simple: 'Simple',
  curious: 'Curious',
  negative: 'Negative',
  positive: 'Positive',
  story: 'Story / Real',
};

export const DEFAULT_SCRIPT_TARGET_SECONDS = 50;
export const MIN_SCRIPT_COMPLETENESS_CAPTION_CHARS = 150;
export const RECOMMENDED_SCRIPT_CAPTION_MIN_CHARS = 250;
export const MIN_FULL_SCRIPT_OUTPUT_TOKENS = 8192;

export type ScriptCompletenessErrorCode =
  | 'MAX_TOKENS'
  | 'INVALID_JSON'
  | 'INCOMPLETE_BEATS'
  | 'INCOMPLETE_HOOKS'
  | 'INCOMPLETE_CAPTION'
  | 'INCOMPLETE_SETUP'
  | 'FALLBACK_REJECTED';

export interface ScriptCompletenessFailure {
  ok: false;
  code: ScriptCompletenessErrorCode;
  reasons: string[];
  summary: string;
}

export interface ScriptCompletenessSuccess<T = Record<string, unknown>> {
  ok: true;
  data: T;
  beatCount: number;
  hookCount: number;
  captionLength: number;
}

export type ScriptCompletenessResult<T = Record<string, unknown>> =
  | ScriptCompletenessSuccess<T>
  | ScriptCompletenessFailure;

/**
 * Strictly parses a target video duration in seconds from strings like:
 * "~50 seconds", "50s", "45-55 seconds", "1m 15s", "1.5 min", or a raw number.
 * Returns null if unparseable or below the 20s minimum so callers never silently default to 15s.
 */
export function parsePitchDurationSeconds(raw?: string | number | null): number | null {
  if (typeof raw === 'number') {
    if (!Number.isFinite(raw)) return null;
    const rounded = Math.round(raw);
    return rounded >= 20 && rounded <= 300 ? rounded : null;
  }

  if (typeof raw !== 'string') return null;
  const trimmed = raw.trim();
  if (!trimmed) return null;

  // Range like "45-55 seconds" or "45–55s"
  const rangeMatch = trimmed.match(/(\d+(?:\.\d+)?)\s*(?:-|–|—|to)\s*(\d+(?:\.\d+)?)\s*(?:s|sec|secs|second|seconds)\b/i);
  if (rangeMatch) {
    const low = Number(rangeMatch[1]);
    const high = Number(rangeMatch[2]);
    if (Number.isFinite(low) && Number.isFinite(high)) {
      const avg = Math.round((low + high) / 2);
      if (avg >= 20 && avg <= 300) return avg;
    }
  }

  // Minutes + optional seconds like "1m 15s", "1 min 30 sec", "1.5 minutes"
  const minMatch = trimmed.match(/(\d+(?:\.\d+)?)\s*(?:m|min|mins|minute|minutes)\b(?:\s*(\d+)\s*(?:s|sec|secs|second|seconds)\b)?/i);
  if (minMatch) {
    const mins = Number(minMatch[1]);
    const extraSecs = minMatch[2] ? Number(minMatch[2]) : 0;
    if (Number.isFinite(mins) && Number.isFinite(extraSecs)) {
      const total = Math.round(mins * 60 + extraSecs);
      if (total >= 20 && total <= 300) return total;
    }
  }

  // Seconds like "~50 seconds", "50s", "60 sec"
  const secMatch = trimmed.match(/~?\s*(\d+(?:\.\d+)?)\s*(?:s|sec|secs|second|seconds)\b/i);
  if (secMatch) {
    const val = Math.round(Number(secMatch[1]));
    if (Number.isFinite(val) && val >= 20 && val <= 300) return val;
  }

  // Bare numeric string like "50"
  if (/^\d{2,3}$/.test(trimmed)) {
    const val = Number(trimmed);
    if (val >= 20 && val <= 300) return val;
  }

  return null;
}

/**
 * Resolves the authoritative target duration for "Draft Full Script":
 * 1. Selected pitch's target duration (e.g. "~50 seconds" -> 50)
 * 2. Currently selected duration pill (30s / 40s / 50s / 60s / 90s)
 * 3. Style DNA target duration (if >= 20s)
 * 4. Fallback (50s — never 15s)
 */
export function resolvePitchTargetDurationSeconds(options: {
  pitchTargetLength?: string | number | null;
  selectedDurationSeconds?: number | null;
  styleTargetSeconds?: number | null;
  fallbackSeconds?: number;
}): number {
  const fromPitch = parsePitchDurationSeconds(options.pitchTargetLength);
  if (fromPitch !== null) return fromPitch;

  const fromSelected = parsePitchDurationSeconds(options.selectedDurationSeconds);
  if (fromSelected !== null) return fromSelected;

  const fromStyle = parsePitchDurationSeconds(options.styleTargetSeconds);
  if (fromStyle !== null) return fromStyle;

  const fallback = parsePitchDurationSeconds(options.fallbackSeconds);
  return fallback ?? DEFAULT_SCRIPT_TARGET_SECONDS;
}

export function normalizeTextHookStyle(rawStyle?: string | null, rawLabel?: string | null): TextHookStyle | null {
  const combined = `${String(rawStyle || '')} ${String(rawLabel || '')}`.trim().toLowerCase();
  if (!combined) return null;
  if (combined.includes('controvers')) return 'controversial';
  if (combined.includes('simple') || combined.includes('direct')) return 'simple';
  if (combined.includes('curio') || combined.includes('mystery') || combined.includes('question')) return 'curious';
  if (combined.includes('negat') || combined.includes('mistake') || combined.includes('warning') || combined.includes('pain')) return 'negative';
  if (combined.includes('posit') || combined.includes('benefit') || combined.includes('win') || combined.includes('dream')) return 'positive';
  if (combined.includes('story') || combined.includes('real') || combined.includes('personal')) return 'story';
  return null;
}

function isPlaceholderStubText(value: unknown): boolean {
  if (typeof value !== 'string') return true;
  const trimmed = value.trim();
  if (!trimmed) return true;
  return /^ready for clean retry\.?$/i.test(trimmed) || /^creator production draft\.?$/i.test(trimmed);
}

export function stripJsonMarkdownFences(raw: string): string {
  let text = String(raw || '').trim();
  if (!text) return '';
  if (text.startsWith('```')) {
    text = text.replace(/^```(?:json)?\s*/i, '').replace(/\s*```$/i, '').trim();
  }
  return text;
}

/**
 * Strict completeness gate for full script generation:
 * - Rejects MAX_TOKENS truncation and synthetic fallback payloads
 * - Requires studioSetup framingAndLighting + bRollNeeded
 * - Requires >= 4 sequential beats for any script >= 30s (>= 3 for < 30s)
 * - Requires >= 6 distinct On-Screen Text Hook Alternatives covering all 6 hook styles
 * - Requires a complete Instagram caption (>= 150 chars)
 */
export function validateGeneratedScriptCompleteness<T extends Record<string, unknown> = Record<string, unknown>>(
  payload: unknown,
  options: {
    targetDurationSeconds: number;
    finishReason?: string | null;
  }
): ScriptCompletenessResult<T> {
  const finishReason = String(options.finishReason || '').trim().toUpperCase();
  if (finishReason === 'MAX_TOKENS') {
    return {
      ok: false,
      code: 'MAX_TOKENS',
      reasons: ['Response hit MAX_TOKENS and was truncated mid-generation.'],
      summary: 'MAX_TOKENS: Script generation was cut off before finishing all beats and hooks.',
    };
  }

  if (!payload || typeof payload !== 'object' || Array.isArray(payload)) {
    return {
      ok: false,
      code: 'INVALID_JSON',
      reasons: ['Root response must be a valid JSON object.'],
      summary: 'INVALID_JSON: Model did not return a valid script JSON object.',
    };
  }

  const obj = payload as Record<string, unknown>;
  if (obj._structuredFallback === true) {
    const rawReason =
      typeof obj._failureReason === 'string' && obj._failureReason.trim()
        ? obj._failureReason.trim()
        : 'Fallback stub rejected.';
    return {
      ok: false,
      code: rawReason.includes('MAX_TOKENS') ? 'MAX_TOKENS' : 'FALLBACK_REJECTED',
      reasons: [rawReason],
      summary: rawReason,
    };
  }

  const targetSec = resolvePitchTargetDurationSeconds({
    selectedDurationSeconds: options.targetDurationSeconds,
    fallbackSeconds: DEFAULT_SCRIPT_TARGET_SECONDS,
  });
  const minRequiredBeats = targetSec >= 30 ? 4 : 3;

  const rawTimeline = Array.isArray(obj.timeline)
    ? obj.timeline
    : Array.isArray(obj.beats)
      ? obj.beats
      : [];
  const validBeats = rawTimeline.filter((item) => {
    if (!item || typeof item !== 'object') return false;
    const beat = item as Record<string, unknown>;
    const spoken = typeof beat.spokenScript === 'string' ? beat.spokenScript.trim() : '';
    const section = typeof beat.section === 'string' ? beat.section.trim() : '';
    const visual = typeof beat.visualCue === 'string' ? beat.visualCue.trim() : '';
    return (
      !isPlaceholderStubText(spoken) &&
      spoken.length >= 4 &&
      !isPlaceholderStubText(section) &&
      !isPlaceholderStubText(visual)
    );
  });

  const rawHooks = Array.isArray(obj.textHooks)
    ? obj.textHooks
    : Array.isArray(obj.hooks)
      ? obj.hooks
      : [];
  const validHooks = rawHooks.filter((item) => {
    if (!item || typeof item !== 'object') return false;
    const hook = item as Record<string, unknown>;
    const text = typeof hook.text === 'string' ? hook.text.trim() : '';
    return !isPlaceholderStubText(text) && text.length >= 3;
  });

  const coveredStyles = new Set<TextHookStyle>();
  for (const item of validHooks) {
    const hook = item as Record<string, unknown>;
    const style = normalizeTextHookStyle(
      typeof hook.style === 'string' ? hook.style : null,
      typeof hook.label === 'string' ? hook.label : null
    );
    if (style) coveredStyles.add(style);
  }
  const missingHookStyles = REQUIRED_TEXT_HOOK_STYLES.filter((s) => !coveredStyles.has(s));

  const captionStr = typeof obj.caption === 'string' ? obj.caption.trim() : '';
  const captionValid =
    !isPlaceholderStubText(captionStr) && captionStr.length >= MIN_SCRIPT_COMPLETENESS_CAPTION_CHARS;

  const setup =
    obj.studioSetup && typeof obj.studioSetup === 'object'
      ? (obj.studioSetup as Record<string, unknown>)
      : null;
  const setupValid = Boolean(
    setup &&
      !isPlaceholderStubText(setup.framingAndLighting) &&
      !isPlaceholderStubText(setup.bRollNeeded)
  );

  const reasons: string[] = [];
  let primaryCode: ScriptCompletenessErrorCode | null = null;

  if (validBeats.length < minRequiredBeats) {
    primaryCode = primaryCode ?? 'INCOMPLETE_BEATS';
    reasons.push(
      `Only ${validBeats.length} beat${validBeats.length === 1 ? '' : 's'} generated (need at least ${minRequiredBeats} sequential beats for a ~${targetSec}s script).`
    );
  }

  if (validHooks.length < 6 || missingHookStyles.length > 0) {
    primaryCode = primaryCode ?? 'INCOMPLETE_HOOKS';
    if (validHooks.length < 6) {
      reasons.push(
        `Only ${validHooks.length} hook alternative${validHooks.length === 1 ? '' : 's'} generated (need all 6 styles).`
      );
    } else {
      reasons.push(
        `Missing required hook style(s): ${missingHookStyles.map((s) => TEXT_HOOK_STYLE_LABELS[s].toUpperCase()).join(', ')}.`
      );
    }
  }

  if (!captionValid) {
    primaryCode = primaryCode ?? 'INCOMPLETE_CAPTION';
    reasons.push(
      `Instagram caption is too short (${captionStr.length} chars; need at least ${MIN_SCRIPT_COMPLETENESS_CAPTION_CHARS} chars).`
    );
  }

  if (!setupValid) {
    primaryCode = primaryCode ?? 'INCOMPLETE_SETUP';
    reasons.push('Studio Setup (framingAndLighting and bRollNeeded) is missing or incomplete.');
  }

  if (primaryCode) {
    return {
      ok: false,
      code: primaryCode,
      reasons,
      summary: `${primaryCode}: ${reasons.join(' ')}`,
    };
  }

  return {
    ok: true,
    data: obj as T,
    beatCount: validBeats.length,
    hookCount: validHooks.length,
    captionLength: captionStr.length,
  };
}

/**
 * Parses raw Gemini JSON text and applies the strict completeness gate.
 * Never silently accepts truncated/repaired partial JSON fragments.
 */
export function parseAndValidateGeneratedScriptText<
  T extends Record<string, unknown> = Record<string, unknown>
>(
  rawText: string,
  options: {
    targetDurationSeconds: number;
    finishReason?: string | null;
  }
): ScriptCompletenessResult<T> {
  const finishReason = String(options.finishReason || '').trim().toUpperCase();
  if (finishReason === 'MAX_TOKENS') {
    return {
      ok: false,
      code: 'MAX_TOKENS',
      reasons: ['Response hit MAX_TOKENS and was truncated mid-JSON.'],
      summary: 'MAX_TOKENS: Script generation hit the output token limit before completing.',
    };
  }

  const stripped = stripJsonMarkdownFences(rawText);
  if (!stripped) {
    return {
      ok: false,
      code: 'INVALID_JSON',
      reasons: ['Model returned an empty response.'],
      summary: 'INVALID_JSON: Model returned an empty response instead of script JSON.',
    };
  }

  let parsed: unknown;
  try {
    parsed = JSON.parse(stripped);
  } catch (err) {
    const detail = err instanceof Error ? err.message : 'Syntax error';
    return {
      ok: false,
      code: 'INVALID_JSON',
      reasons: [`Invalid JSON returned by model (${detail}).`],
      summary: `INVALID_JSON: Model returned malformed JSON (${detail}).`,
    };
  }

  return validateGeneratedScriptCompleteness<T>(parsed, options);
}

/**
 * Normalizes the 6 text hook options so each has canonical style + label metadata.
 */
export function normalizeSixTextHooks(
  rawHooks: unknown
): Array<{ id: string; style: TextHookStyle; label: string; text: string }> {
  if (!Array.isArray(rawHooks)) return [];
  const usedStyles = new Set<TextHookStyle>();
  const out: Array<{ id: string; style: TextHookStyle; label: string; text: string }> = [];

  for (let i = 0; i < rawHooks.length; i += 1) {
    const item = rawHooks[i];
    if (!item || typeof item !== 'object') continue;
    const h = item as Record<string, unknown>;
    const text = typeof h.text === 'string' ? h.text.trim() : '';
    if (!text) continue;

    let style = normalizeTextHookStyle(
      typeof h.style === 'string' ? h.style : null,
      typeof h.label === 'string' ? h.label : null
    );
    if (!style || usedStyles.has(style)) {
      style = REQUIRED_TEXT_HOOK_STYLES.find((s) => !usedStyles.has(s)) ?? style ?? 'simple';
    }
    usedStyles.add(style);

    out.push({
      id: typeof h.id === 'string' && h.id.trim() ? h.id.trim() : `hook-${style}-${i + 1}`,
      style,
      label: TEXT_HOOK_STYLE_LABELS[style],
      text,
    });
  }

  return out;
}

/**
 * Builds the stricter retry prompt for the single automatic retry pass
 * when Attempt 1 fails the completeness gate or returns truncated/invalid JSON.
 */
export function buildStrictScriptRetryPrompt(
  basePrompt: string,
  failure: { code: ScriptCompletenessErrorCode; reasons: string[] },
  targetDurationSeconds: number
): string {
  const targetSec = resolvePitchTargetDurationSeconds({
    selectedDurationSeconds: targetDurationSeconds,
    fallbackSeconds: DEFAULT_SCRIPT_TARGET_SECONDS,
  });
  return [
    basePrompt,
    '',
    '=== CRITICAL RETRY CORRECTION (PREVIOUS RESPONSE REJECTED) ===',
    `Previous attempt failed with ${failure.code}: ${failure.reasons.join(' | ')}`,
    'You MUST fix ALL issues and return ONE complete, valid JSON object with:',
    `1. timeline: 5 to 7 sequential beats (NEVER 1–3 beats!) whose durations sum to ~${targetSec} seconds, mapping EVERY pitch section (Contrarian Hook Angle, Split-Screen Visual Proof, Why It\'s Original to You, Secret Sauce Twist, Next-Episode Bridge). Beat 1 Visual Hook MUST be crisp (3–5s / ~8–12 spoken words).`,
    '2. textHooks: EXACTLY 6 distinct On-Screen Text Hook Alternatives covering all 6 styles: "controversial" (Controversial), "simple" (Simple), "curious" (Curious), "negative" (Negative), "positive" (Positive), and "story" (Story / Real).',
    `3. caption: A complete, paste-ready Instagram caption (hook line + bulleted takeaways + CTA + 4–6 relevant hashtags) of AT LEAST ${RECOMMENDED_SCRIPT_CAPTION_MIN_CHARS} characters.`,
    '4. studioSetup: Complete framingAndLighting and bRollNeeded.',
    'Keep wording tight and concrete so the full JSON completes cleanly well under the token limit.',
  ].join('\n');
}
