/**
 * Brief Co-Pilot service (`POST /api/scripts/brief-copilot`).
 *
 * Powers the interactive, zero-credit "Ask AI" Co-Pilot inside ScriptBriefInterviewModal
 * so creators adapting any VideoRadar Reel can brainstorm raw hooks, flip angles to their
 * own story, and apply structured suggestions directly into brief fields (with instant Undo)
 * BEFORE spending generation credits on the full script.
 *
 * Node 22 native ESM rule: explicit `.ts` extensions on every relative runtime import.
 */

import type { Request, Response } from 'express';
import {
  FAST_STRUCTURED_LITE_MODEL,
  executeRoutedGenerateContent,
} from '../src/services/aiRouter.ts';
import {
  buildBrainContext,
  compileBrainPromptBlock,
  type CreatorBrainContext,
} from './creatorBrain.ts';

export const BRIEF_COPILOT_MODEL = FAST_STRUCTURED_LITE_MODEL; // 'gemini-3.1-flash-lite'
export const BRIEF_COPILOT_TIMEOUT_MS = 20_000;
export const BRIEF_COPILOT_MAX_MESSAGE_CHARS = 800;
export const BRIEF_COPILOT_MAX_HISTORY_TURNS = 8;
export const BRIEF_COPILOT_MAX_FOLLOWUP_CHIPS = 3;
export const BRIEF_COPILOT_MAX_CHIP_CHARS = 32;
export const BRIEF_COPILOT_RATE_LIMIT_MAX = 20;
export const BRIEF_COPILOT_GUEST_RATE_LIMIT_MAX = 5;
export const BRIEF_COPILOT_RATE_LIMIT_WINDOW_MS = 10 * 60 * 1000; // 10 minutes
export const BRIEF_COPILOT_MAX_SERVER_CONTEXT_CHARS = 4_400; // ~1,100 tokens cap

export const VALID_BRIEF_DURATIONS = [20, 35, 45, 60, 90] as const;
export type ValidBriefDurationSec = (typeof VALID_BRIEF_DURATIONS)[number];

export const BRIEF_COPILOT_PATCH_FIELDS = [
  'expressTopic',
  'expressProof',
  'expressVideoGoal',
  'expressDeliveryFormat',
  'subject',
  'hook_angle',
  'personal_proof',
  'video_goal',
  'shoot_style',
  'storyAngleAnswer',
  'mustIncludeLine',
  'targetDurationSec',
] as const;

export type BriefCopilotPatchField = (typeof BRIEF_COPILOT_PATCH_FIELDS)[number];

export interface BriefCopilotSuggestedPatch {
  expressTopic?: string;
  expressProof?: string;
  expressVideoGoal?: string;
  expressDeliveryFormat?: string;
  subject?: string;
  hook_angle?: string;
  personal_proof?: string;
  video_goal?: string;
  shoot_style?: string;
  storyAngleAnswer?: string;
  mustIncludeLine?: string;
  targetDurationSec?: ValidBriefDurationSec;
  patchSummary?: string;
}

export interface BriefCopilotHistoryTurn {
  role: 'user' | 'assistant';
  text: string;
}

export interface BriefCopilotSourceReel {
  title?: string;
  caption?: string;
  creatorHandle?: string;
  videoFormat?: string;
  views?: number;
  outlierScore?: number;
  hook?: string;
  transcriptSnippet?: string;
}

export interface BriefCopilotCreatorDna {
  niche?: string;
  audience?: string;
  tone?: string;
  voice?: string;
  goal?: string;
}

export interface BriefCopilotContextUsed {
  hasDna: boolean;
  hasBrainMemory: boolean;
  hasChannelPulse: boolean;
}

export interface BriefCopilotRequestPayload {
  userMessage: string;
  history: BriefCopilotHistoryTurn[];
  mode: 'express' | 'advanced';
  profileId: string;
  sourceReel: BriefCopilotSourceReel | null;
  creatorDna: BriefCopilotCreatorDna | null;
  currentBrief: Record<string, string | number>;
}

export interface BriefCopilotResponsePayload {
  ok: true;
  model: string;
  reply: string;
  suggestedPatch: BriefCopilotSuggestedPatch | null;
  followUpChips: string[];
  contextUsed: BriefCopilotContextUsed;
  latencyMs: number;
}

export class BriefCopilotError extends Error {
  readonly statusCode: number;
  readonly code: string;

  constructor(code: string, statusCode: number, message: string) {
    super(message);
    this.name = 'BriefCopilotError';
    this.code = code;
    this.statusCode = statusCode;
  }
}

const STRING_PATCH_MAX_LEN: Readonly<Record<Exclude<BriefCopilotPatchField, 'targetDurationSec'>, number>> =
  Object.freeze({
    expressTopic: 400,
    expressProof: 400,
    expressVideoGoal: 120,
    expressDeliveryFormat: 120,
    subject: 400,
    hook_angle: 320,
    personal_proof: 400,
    video_goal: 120,
    shoot_style: 120,
    storyAngleAnswer: 400,
    mustIncludeLine: 240,
  });

const ALLOWED_PATCH_FIELD_SET = new Set<string>(BRIEF_COPILOT_PATCH_FIELDS);

function cleanStr(val: unknown, maxLen: number): string {
  if (typeof val !== 'string') return '';
  return val.trim().slice(0, maxLen);
}

function cleanPositiveNum(val: unknown): number | undefined {
  const n = Number(val);
  if (!Number.isFinite(n) || n <= 0) return undefined;
  return n;
}

function snapToValidDuration(val: unknown): ValidBriefDurationSec | undefined {
  const n = Number(val);
  if (!Number.isFinite(n) || n <= 0) return undefined;
  let closest: ValidBriefDurationSec = 35;
  let minDiff = Number.POSITIVE_INFINITY;
  for (const d of VALID_BRIEF_DURATIONS) {
    const diff = Math.abs(d - n);
    if (diff < minDiff) {
      minDiff = diff;
      closest = d;
    }
  }
  return closest;
}

/**
 * Strictly validates & whitelists incoming request body for `POST /api/scripts/brief-copilot`.
 */
export function parseBriefCopilotRequest(rawBody: unknown): BriefCopilotRequestPayload {
  const body =
    rawBody && typeof rawBody === 'object' && !Array.isArray(rawBody)
      ? (rawBody as Record<string, unknown>)
      : {};

  const userMessage = cleanStr(body.userMessage, BRIEF_COPILOT_MAX_MESSAGE_CHARS);
  if (!userMessage) {
    throw new BriefCopilotError('INVALID_INPUT', 400, 'Please enter a message for Ask AI.');
  }

  const mode: 'express' | 'advanced' = body.mode === 'advanced' ? 'advanced' : 'express';

  const rawHistory = Array.isArray(body.history) ? body.history : [];
  const history: BriefCopilotHistoryTurn[] = [];
  for (const item of rawHistory.slice(-BRIEF_COPILOT_MAX_HISTORY_TURNS)) {
    if (!item || typeof item !== 'object' || Array.isArray(item)) continue;
    const rec = item as Record<string, unknown>;
    const role = rec.role === 'assistant' ? 'assistant' : rec.role === 'user' ? 'user' : null;
    const text = cleanStr(rec.text, 1000);
    if (role && text) {
      history.push({ role, text });
    }
  }

  let sourceReel: BriefCopilotSourceReel | null = null;
  if (body.sourceReel && typeof body.sourceReel === 'object' && !Array.isArray(body.sourceReel)) {
    const r = body.sourceReel as Record<string, unknown>;
    sourceReel = {
      ...(cleanStr(r.title, 200) ? { title: cleanStr(r.title, 200) } : {}),
      ...(cleanStr(r.caption, 800) ? { caption: cleanStr(r.caption, 800) } : {}),
      ...(cleanStr(r.creatorHandle, 80) ? { creatorHandle: cleanStr(r.creatorHandle, 80) } : {}),
      ...(cleanStr(r.videoFormat, 80) ? { videoFormat: cleanStr(r.videoFormat, 80) } : {}),
      ...(cleanPositiveNum(r.views) !== undefined ? { views: Math.round(cleanPositiveNum(r.views)!) } : {}),
      ...(cleanPositiveNum(r.outlierScore) !== undefined
        ? { outlierScore: Number(cleanPositiveNum(r.outlierScore)!.toFixed(2)) }
        : {}),
      ...(cleanStr(r.hook, 320) ? { hook: cleanStr(r.hook, 320) } : {}),
      ...(cleanStr(r.transcriptSnippet, 900)
        ? { transcriptSnippet: cleanStr(r.transcriptSnippet, 900) }
        : {}),
    };
  }

  let creatorDna: BriefCopilotCreatorDna | null = null;
  if (body.creatorDna && typeof body.creatorDna === 'object' && !Array.isArray(body.creatorDna)) {
    const d = body.creatorDna as Record<string, unknown>;
    creatorDna = {
      ...(cleanStr(d.niche, 180) ? { niche: cleanStr(d.niche, 180) } : {}),
      ...(cleanStr(d.audience, 180) ? { audience: cleanStr(d.audience, 180) } : {}),
      ...(cleanStr(d.tone, 180) ? { tone: cleanStr(d.tone, 180) } : {}),
      ...(cleanStr(d.voice, 180) ? { voice: cleanStr(d.voice, 180) } : {}),
      ...(cleanStr(d.goal, 180) ? { goal: cleanStr(d.goal, 180) } : {}),
    };
  }

  const currentBrief: Record<string, string | number> = {};
  if (body.currentBrief && typeof body.currentBrief === 'object' && !Array.isArray(body.currentBrief)) {
    const b = body.currentBrief as Record<string, unknown>;
    for (const key of BRIEF_COPILOT_PATCH_FIELDS) {
      if (key === 'targetDurationSec') {
        const dur = snapToValidDuration(b[key]);
        if (dur !== undefined) currentBrief[key] = dur;
      } else {
        const val = cleanStr(b[key], STRING_PATCH_MAX_LEN[key]);
        if (val) currentBrief[key] = val;
      }
    }
  }

  const rawProfileId = cleanStr(body.profileId, 120);
  const profileId = rawProfileId || 'default';

  return { userMessage, history, mode, profileId, sourceReel, creatorDna, currentBrief };
}

/**
 * Strips any unknown/non-whitelisted keys from the model's `suggestedPatch` so untrusted
 * or hallucinated keys can NEVER pollute ScriptBriefInterviewModal form state.
 */
export function sanitizeBriefSuggestedPatch(
  rawPatch: unknown
): BriefCopilotSuggestedPatch | null {
  if (!rawPatch || typeof rawPatch !== 'object' || Array.isArray(rawPatch)) return null;
  const rec = rawPatch as Record<string, unknown>;
  const cleaned: BriefCopilotSuggestedPatch = {};
  let fieldCount = 0;

  for (const [key, rawVal] of Object.entries(rec)) {
    if (!ALLOWED_PATCH_FIELD_SET.has(key)) continue;
    if (key === 'targetDurationSec') {
      const dur = snapToValidDuration(rawVal);
      if (dur !== undefined) {
        cleaned.targetDurationSec = dur;
        fieldCount += 1;
      }
    } else {
      const typedKey = key as Exclude<BriefCopilotPatchField, 'targetDurationSec'>;
      const val = cleanStr(rawVal, STRING_PATCH_MAX_LEN[typedKey]);
      if (val) {
        cleaned[typedKey] = val;
        fieldCount += 1;
      }
    }
  }

  if (fieldCount === 0) return null;

  const rawSummary = cleanStr(rec.patchSummary, 100);
  if (rawSummary) {
    cleaned.patchSummary = rawSummary;
  } else {
    const labels: Record<BriefCopilotPatchField, string> = {
      expressTopic: 'topic',
      expressProof: 'proof / mood',
      expressVideoGoal: 'goal',
      expressDeliveryFormat: 'delivery',
      subject: 'idea',
      hook_angle: 'opening hook',
      personal_proof: 'personal proof',
      video_goal: 'goal',
      shoot_style: 'delivery',
      storyAngleAnswer: 'story angle',
      mustIncludeLine: 'must-include line',
      targetDurationSec: 'duration',
    };
    const changed = BRIEF_COPILOT_PATCH_FIELDS.filter((k) => cleaned[k] !== undefined).map(
      (k) => labels[k]
    );
    cleaned.patchSummary = `Updates ${changed.slice(0, 3).join(' + ')}`;
  }

  return cleaned;
}

export function sanitizeFollowUpChips(rawChips: unknown): string[] {
  if (!Array.isArray(rawChips)) return [];
  const out: string[] = [];
  const seen = new Set<string>();
  for (const item of rawChips) {
    if (typeof item !== 'string') continue;
    let chip = item.replace(/\s+/g, ' ').trim();
    if (!chip) continue;
    if (chip.length > BRIEF_COPILOT_MAX_CHIP_CHARS) {
      chip = chip.slice(0, BRIEF_COPILOT_MAX_CHIP_CHARS).replace(/\s+\S*$/, '').trim() ||
        chip.slice(0, BRIEF_COPILOT_MAX_CHIP_CHARS);
    }
    const lower = chip.toLowerCase();
    if (seen.has(lower)) continue;
    seen.add(lower);
    out.push(chip);
    if (out.length >= BRIEF_COPILOT_MAX_FOLLOWUP_CHIPS) break;
  }
  return out;
}

export interface SlidingRateLimitResult {
  allowed: boolean;
  remaining: number;
  retryAfterSeconds: number;
}

export class BriefCopilotRateLimiter {
  private readonly maxRequests: number;
  private readonly windowMs: number;
  private readonly hitsByUser = new Map<string, number[]>();

  constructor(
    maxRequests = BRIEF_COPILOT_RATE_LIMIT_MAX,
    windowMs = BRIEF_COPILOT_RATE_LIMIT_WINDOW_MS
  ) {
    this.maxRequests = maxRequests;
    this.windowMs = windowMs;
  }

  check(userKey: string, nowMs = Date.now()): SlidingRateLimitResult {
    const key = userKey.trim() || 'anon';
    const cutoff = nowMs - this.windowMs;
    const prev = (this.hitsByUser.get(key) || []).filter((ts) => ts > cutoff);

    if (prev.length >= this.maxRequests) {
      this.hitsByUser.set(key, prev);
      const oldest = prev[0] ?? nowMs;
      const retryAfterSeconds = Math.max(1, Math.ceil((oldest + this.windowMs - nowMs) / 1000));
      return { allowed: false, remaining: 0, retryAfterSeconds };
    }

    prev.push(nowMs);
    this.hitsByUser.set(key, prev);

    // Opportunistic bounded eviction so memory stays tiny
    if (this.hitsByUser.size > 2000) {
      for (const [k, list] of this.hitsByUser.entries()) {
        const fresh = list.filter((ts) => ts > cutoff);
        if (fresh.length === 0) this.hitsByUser.delete(k);
        else this.hitsByUser.set(k, fresh);
      }
    }

    return {
      allowed: true,
      remaining: Math.max(0, this.maxRequests - prev.length),
      retryAfterSeconds: 0,
    };
  }

  reset(): void {
    this.hitsByUser.clear();
  }
}

export const defaultBriefCopilotRateLimiter = new BriefCopilotRateLimiter(
  BRIEF_COPILOT_RATE_LIMIT_MAX,
  BRIEF_COPILOT_RATE_LIMIT_WINDOW_MS
);

export const defaultBriefCopilotGuestIpLimiter = new BriefCopilotRateLimiter(
  BRIEF_COPILOT_GUEST_RATE_LIMIT_MAX,
  BRIEF_COPILOT_RATE_LIMIT_WINDOW_MS
);

const BRIEF_COPILOT_SYSTEM_INSTRUCTION = `You are a sharp, raw, high-retention short-form video director sitting beside the creator while they build their Reel brief.

RULES:
- NO generic motivational clichés, NO corporate filler, NO robotic intros like "Here are 5 amazing ideas!" or "Great question!".
- Write tight, concrete, filmable coaching (2–5 sentences or crisp short bullets).
- Anchor EVERY suggestion directly to the reference Reel's visual/hook mechanics + the creator's actual niche/audience/tone.
- When you propose concrete text for the creator's brief, include a \`suggestedPatch\` containing ONLY the exact valid fields that should change (omit fields you are not changing).
- Valid \`express\` mode patch keys: expressTopic, expressProof, expressVideoGoal, expressDeliveryFormat, targetDurationSec.
- Valid \`advanced\` mode patch keys: subject, hook_angle, personal_proof, video_goal, shoot_style, storyAngleAnswer, mustIncludeLine, targetDurationSec.
- \`targetDurationSec\` must be one of: 20, 35, 45, 60, 90.
- Include a crisp \`patchSummary\` (under 60 chars, e.g. "Updates topic + proof detail").
- Provide 2–3 short tappable \`followUpChips\` (STRICTLY <= 32 characters each, e.g. "Make hook punchier", "Swap to contrarian take", "Cut to 20s pacing").
- Respond strictly with valid JSON matching the schema.`;

const BRIEF_COPILOT_RESPONSE_SCHEMA = {
  type: 'OBJECT',
  properties: {
    reply: { type: 'STRING' },
    suggestedPatch: {
      type: 'OBJECT',
      nullable: true,
      properties: {
        expressTopic: { type: 'STRING' },
        expressProof: { type: 'STRING' },
        expressVideoGoal: { type: 'STRING' },
        expressDeliveryFormat: { type: 'STRING' },
        subject: { type: 'STRING' },
        hook_angle: { type: 'STRING' },
        personal_proof: { type: 'STRING' },
        video_goal: { type: 'STRING' },
        shoot_style: { type: 'STRING' },
        storyAngleAnswer: { type: 'STRING' },
        mustIncludeLine: { type: 'STRING' },
        targetDurationSec: { type: 'INTEGER' },
        patchSummary: { type: 'STRING' },
      },
    },
    followUpChips: {
      type: 'ARRAY',
      items: { type: 'STRING' },
    },
  },
  required: ['reply', 'followUpChips'],
};

export function buildBriefCopilotPrompt(
  input: BriefCopilotRequestPayload,
  serverBrainPromptBlock?: string
): string {
  const sections: string[] = [
    `MODE: ${input.mode}`,
    `SOURCE REEL: ${input.sourceReel ? JSON.stringify(input.sourceReel) : 'None (original concept)'}`,
    `CREATOR DNA: ${input.creatorDna ? JSON.stringify(input.creatorDna) : 'Not set'}`,
    `CURRENT BRIEF FIELDS: ${JSON.stringify(input.currentBrief)}`,
  ];

  const trimmedServerBlock = (serverBrainPromptBlock || '').trim();
  if (trimmedServerBlock) {
    const capped =
      trimmedServerBlock.length > BRIEF_COPILOT_MAX_SERVER_CONTEXT_CHARS
        ? `${trimmedServerBlock.slice(0, BRIEF_COPILOT_MAX_SERVER_CONTEXT_CHARS)}\n[…context truncated for speed]`
        : trimmedServerBlock;
    sections.push(`SERVER CREATOR BRAIN V2 & CHANNEL PULSE:\n${capped}`);
  }

  if (input.history.length > 0) {
    const formattedHistory = input.history
      .map((t) => `${t.role === 'user' ? 'CREATOR' : 'DIRECTOR'}: ${t.text}`)
      .join('\n');
    sections.push(`RECENT CONVERSATION:\n${formattedHistory}`);
  }

  sections.push(`CREATOR MESSAGE: ${input.userMessage}`);
  sections.push('Return strict JSON with { reply, suggestedPatch, followUpChips }.');
  return sections.join('\n\n');
}

export function extractCopilotJsonObject(rawText: string): Record<string, unknown> {
  const trimmed = rawText.trim();
  if (!trimmed) {
    throw new BriefCopilotError('UPSTREAM_EMPTY', 503, 'Ask AI returned an empty reply. Please retry.');
  }
  const fenceStripped = trimmed
    .replace(/^```(?:json)?\s*/i, '')
    .replace(/\s*```$/, '')
    .trim();
  try {
    const parsed = JSON.parse(fenceStripped);
    if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
      return parsed as Record<string, unknown>;
    }
  } catch {
    const firstBrace = fenceStripped.indexOf('{');
    const lastBrace = fenceStripped.lastIndexOf('}');
    if (firstBrace >= 0 && lastBrace > firstBrace) {
      try {
        const sliced = JSON.parse(fenceStripped.slice(firstBrace, lastBrace + 1));
        if (sliced && typeof sliced === 'object' && !Array.isArray(sliced)) {
          return sliced as Record<string, unknown>;
        }
      } catch {
        // fall through
      }
    }
  }
  // If model returned plain prose unexpectedly, surface it cleanly without crashing
  return { reply: fenceStripped.slice(0, 1200), suggestedPatch: null, followUpChips: [] };
}

export interface BriefCopilotServiceDeps {
  modelCaller?: (prompt: string, systemInstruction: string) => Promise<string>;
  rateLimiter?: BriefCopilotRateLimiter;
  guestIpRateLimiter?: BriefCopilotRateLimiter;
  loadBrainContextFn?: (params: {
    userId: string;
    profileId: string;
    creatorDna?: Record<string, unknown> | null;
    topicHint?: string;
  }) => Promise<CreatorBrainContext | null>;
  nowMs?: () => number;
  isGuest?: boolean;
  clientIp?: string;
  profileIdOverride?: string;
}

function normalizeClientIp(rawIp: unknown, forwardedHeader?: unknown): string {
  if (typeof forwardedHeader === 'string' && forwardedHeader.trim()) {
    const first = forwardedHeader.split(',')[0]?.trim();
    if (first) return first.slice(0, 64);
  }
  if (Array.isArray(forwardedHeader) && typeof forwardedHeader[0] === 'string') {
    const first = forwardedHeader[0].split(',')[0]?.trim();
    if (first) return first.slice(0, 64);
  }
  if (typeof rawIp === 'string' && rawIp.trim()) {
    return rawIp.trim().slice(0, 64);
  }
  return 'unknown-ip';
}

function computeBriefCopilotContextUsed(
  brainCtx: CreatorBrainContext | null,
  clientDna: BriefCopilotCreatorDna | null
): BriefCopilotContextUsed {
  const hasDna = Boolean(
    brainCtx?.dna?.primaryNiche ||
      brainCtx?.dna?.targetAudience ||
      brainCtx?.dna?.toneOfVoice ||
      brainCtx?.dna?.coreOffers ||
      clientDna?.niche ||
      clientDna?.audience ||
      clientDna?.tone
  );
  const hasBrainMemory = Boolean(
    (brainCtx?.episodicMemories?.length ?? 0) > 0 ||
      (brainCtx?.verifiedPerformanceRules?.length ?? 0) > 0 ||
      (brainCtx?.voicePlaybookRules?.length ?? 0) > 0 ||
      (brainCtx?.dna?.creatorMemoryRules?.length ?? 0) > 0 ||
      brainCtx?.playbookStatus === 'active' ||
      brainCtx?.radarTasteSummary
  );
  const hasChannelPulse = Boolean((brainCtx?.channelPulseSummary?.topReels?.length ?? 0) > 0);
  return { hasDna, hasBrainMemory, hasChannelPulse };
}

function mapClientDnaToBrainOverrides(
  clientDna: BriefCopilotCreatorDna | null
): Record<string, unknown> | null {
  if (!clientDna) return null;
  const overrides: Record<string, unknown> = {};
  if (clientDna.niche) overrides.primaryNiche = clientDna.niche;
  if (clientDna.audience) overrides.targetAudience = clientDna.audience;
  if (clientDna.tone) overrides.toneOfVoice = clientDna.tone;
  if (clientDna.voice) overrides.visualVibe = clientDna.voice;
  if (clientDna.goal) overrides.goal = clientDna.goal;
  return Object.keys(overrides).length > 0 ? overrides : null;
}

async function defaultBriefCopilotModelCaller(
  prompt: string,
  systemInstruction: string
): Promise<string> {
  const { response } = await executeRoutedGenerateContent({
    task: 'title-tag-extract',
    modelOverride: BRIEF_COPILOT_MODEL,
    reasoningOverride: 'low',
    timeoutMs: BRIEF_COPILOT_TIMEOUT_MS,
    params: {
      model: BRIEF_COPILOT_MODEL,
      contents: prompt,
      config: {
        systemInstruction,
        responseMimeType: 'application/json',
        responseSchema: BRIEF_COPILOT_RESPONSE_SCHEMA,
        temperature: 0.65,
        maxOutputTokens: 1024,
      },
    },
  });

  const directText = typeof response?.text === 'string' ? response.text : '';
  if (directText.trim()) return directText;
  const candidateText = (
    response as { candidates?: Array<{ content?: { parts?: Array<{ text?: string }> } }> }
  )?.candidates?.[0]?.content?.parts?.[0]?.text;
  return typeof candidateText === 'string' ? candidateText : '';
}

async function defaultLoadBrainContext(params: {
  userId: string;
  profileId: string;
  creatorDna?: Record<string, unknown> | null;
  topicHint?: string;
}): Promise<CreatorBrainContext | null> {
  try {
    return await buildBrainContext({
      userId: params.userId,
      profileId: params.profileId,
      taskType: 'script_studio',
      creatorDna: params.creatorDna ?? null,
      topicHint: params.topicHint,
    });
  } catch {
    return null;
  }
}

export async function generateBriefCopilotReply(
  userId: string,
  rawBody: unknown,
  deps?: BriefCopilotServiceDeps
): Promise<BriefCopilotResponsePayload> {
  const nowFn = deps?.nowMs ?? Date.now;
  const startedAt = nowFn();
  const payload = parseBriefCopilotRequest(rawBody);
  const resolvedProfileId =
    payload.profileId && payload.profileId !== 'default'
      ? payload.profileId
      : deps?.profileIdOverride || payload.profileId || 'default';
  const isGuest = Boolean(deps?.isGuest);

  if (isGuest) {
    const guestLimiter = deps?.guestIpRateLimiter ?? defaultBriefCopilotGuestIpLimiter;
    const ipKey = `ip:${normalizeClientIp(deps?.clientIp)}`;
    const guestRate = guestLimiter.check(ipKey, startedAt);
    if (!guestRate.allowed) {
      throw new BriefCopilotError(
        'RATE_LIMITED',
        429,
        `Guest preview limit reached (${BRIEF_COPILOT_GUEST_RATE_LIMIT_MAX} messages per 10 min). Sign in for higher limits or wait ${guestRate.retryAfterSeconds}s.`
      );
    }
  } else {
    const limiter = deps?.rateLimiter ?? defaultBriefCopilotRateLimiter;
    const rate = limiter.check(userId, startedAt);
    if (!rate.allowed) {
      throw new BriefCopilotError(
        'RATE_LIMITED',
        429,
        `You hit the Ask AI fair-use limit (${BRIEF_COPILOT_RATE_LIMIT_MAX} messages per 10 min). Wait ${rate.retryAfterSeconds}s and try again.`
      );
    }
  }

  // Guests NEVER trigger DB Brain V2 / Channel Pulse hydration.
  let brainCtx: CreatorBrainContext | null = null;
  let serverBrainPromptBlock = '';
  if (!isGuest) {
    const loadBrain = deps?.loadBrainContextFn ?? defaultLoadBrainContext;
    brainCtx = await loadBrain({
      userId,
      profileId: resolvedProfileId,
      creatorDna: mapClientDnaToBrainOverrides(payload.creatorDna),
      topicHint: payload.userMessage.slice(0, 120),
    }).catch(() => null);

    if (brainCtx) {
      serverBrainPromptBlock = compileBrainPromptBlock(brainCtx, {
        structuredJsonMode: true,
        skipWorkspaceContext: true,
      });
    }
  }

  const contextUsed = isGuest
    ? {
        hasDna: Boolean(payload.creatorDna?.niche || payload.creatorDna?.audience || payload.creatorDna?.tone),
        hasBrainMemory: false,
        hasChannelPulse: false,
      }
    : computeBriefCopilotContextUsed(brainCtx, payload.creatorDna);

  const prompt = buildBriefCopilotPrompt(payload, serverBrainPromptBlock);
  const caller = deps?.modelCaller ?? defaultBriefCopilotModelCaller;

  let rawModelText: string;
  try {
    rawModelText = await caller(prompt, BRIEF_COPILOT_SYSTEM_INSTRUCTION);
  } catch (err) {
    if (err instanceof BriefCopilotError) throw err;
    throw new BriefCopilotError(
      'UPSTREAM_UNAVAILABLE',
      503,
      'Ask AI is temporarily busy. Your brief is untouched — try again in a moment.'
    );
  }

  const parsed = extractCopilotJsonObject(rawModelText);
  const reply = cleanStr(parsed.reply, 1800);
  if (!reply) {
    throw new BriefCopilotError(
      'UPSTREAM_UNAVAILABLE',
      503,
      'Ask AI returned an incomplete response. Your brief is untouched — try again.'
    );
  }

  const suggestedPatch = sanitizeBriefSuggestedPatch(parsed.suggestedPatch);
  const followUpChips = sanitizeFollowUpChips(parsed.followUpChips);

  return {
    ok: true,
    model: BRIEF_COPILOT_MODEL,
    reply,
    suggestedPatch,
    followUpChips,
    contextUsed,
    latencyMs: Math.max(0, nowFn() - startedAt),
  };
}

interface AuthedExpressRequest extends Request {
  verifiedActor?: { uid?: string; id?: string; kind?: string };
  user?: { uid?: string };
}

export async function handleBriefCopilotRequest(
  req: AuthedExpressRequest,
  res: Response,
  deps?: BriefCopilotServiceDeps
): Promise<void> {
  const userId = String(
    req.verifiedActor?.uid || req.verifiedActor?.id || req.user?.uid || ''
  ).trim();
  if (!userId) {
    res.status(401).json({
      ok: false,
      code: 'AUTH_REQUIRED',
      error: 'Please sign in to use the Ask AI Co-Pilot.',
    });
    return;
  }

  const isGuest = deps?.isGuest ?? req.verifiedActor?.kind === 'guest';
  const clientIp =
    deps?.clientIp ??
    normalizeClientIp(
      (req as { ip?: unknown }).ip,
      req.headers?.['x-forwarded-for']
    );
  const headerProfileId =
    typeof req.header === 'function'
      ? cleanStr(req.header('x-active-profile-id'), 120)
      : cleanStr(req.headers?.['x-active-profile-id'], 120);

  try {
    const result = await generateBriefCopilotReply(userId, req.body, {
      ...deps,
      isGuest,
      clientIp,
      profileIdOverride: deps?.profileIdOverride || headerProfileId || undefined,
    });
    res.setHeader('X-Credits-Deducted', '0');
    res.status(200).json(result);
  } catch (err) {
    if (err instanceof BriefCopilotError) {
      if (err.statusCode === 429) {
        res.setHeader('Retry-After', '60');
      }
      res.status(err.statusCode).json({
        ok: false,
        code: err.code,
        error: err.message,
      });
      return;
    }
    res.status(503).json({
      ok: false,
      code: 'UPSTREAM_UNAVAILABLE',
      error: 'Ask AI is temporarily unavailable. Your brief is untouched — please retry.',
    });
  }
}
