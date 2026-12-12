import crypto from 'node:crypto';
import {
  executeRoutedGenerateContent,
  recordAiRouterCacheHit,
  TIER_3_UTILITY_MODEL,
} from './aiRouter.ts';
import { runWithPersistentAiCache } from '../db/aiCacheRepo.ts';

export const CHAT_VERBATIM_WINDOW = 10;
export const MAX_CHAT_MESSAGE_CHARS = 3500;
export const MAX_ROLLING_SUMMARY_CHARS = 2200; // ~320-350 words max
const CHAT_SUMMARY_TTL_MS = 24 * 60 * 60 * 1000;

export interface ChatTurnInput {
  role?: string;
  text?: string;
}

export interface NormalizedChatTurn {
  role: 'user' | 'model';
  text: string;
}

export interface ChatHistoryWindowSplit {
  olderMessages: NormalizedChatTurn[];
  recentMessages: NormalizedChatTurn[];
  needsSummary: boolean;
}

export function normalizeChatTurns(history: unknown): NormalizedChatTurn[] {
  if (!Array.isArray(history)) return [];
  const out: NormalizedChatTurn[] = [];
  for (const item of history) {
    if (!item || typeof item !== 'object') continue;
    const rawRole = (item as ChatTurnInput).role;
    const rawText = String((item as ChatTurnInput).text ?? '').trim();
    if (!rawText) continue;
    out.push({
      role: rawRole === 'user' ? 'user' : 'model',
      text: rawText.slice(0, MAX_CHAT_MESSAGE_CHARS),
    });
  }
  return out;
}

/**
 * Enforces the sliding window budget: keeps at most the last `windowSize` (default 10)
 * messages verbatim and slices all older turns out for rolling summarization.
 */
export function splitChatHistoryWindow(
  history: unknown,
  windowSize = CHAT_VERBATIM_WINDOW
): ChatHistoryWindowSplit {
  const normalized = normalizeChatTurns(history);
  const safeWindow = Math.max(1, Math.min(10, Math.round(windowSize)));
  if (normalized.length <= safeWindow) {
    return {
      olderMessages: [],
      recentMessages: normalized,
      needsSummary: false,
    };
  }
  const splitIndex = normalized.length - safeWindow;
  return {
    olderMessages: normalized.slice(0, splitIndex),
    recentMessages: normalized.slice(splitIndex),
    needsSummary: true,
  };
}

export function buildDeterministicFallbackSummary(
  olderMessages: NormalizedChatTurn[],
  existingRollingSummary?: string
): string {
  const seedLines: string[] = [];
  if (existingRollingSummary && existingRollingSummary.trim()) {
    seedLines.push(existingRollingSummary.trim().slice(0, 900));
  }
  for (const m of olderMessages.slice(-8)) {
    const prefix = m.role === 'user' ? 'Creator' : 'Assistant';
    const compact = m.text.replace(/\s+/g, ' ').slice(0, 180);
    seedLines.push(`- ${prefix}: ${compact}`);
  }
  return seedLines.join('\n').slice(0, MAX_ROLLING_SUMMARY_CHARS);
}

export interface SummarizeOlderChatTurnsParams {
  olderMessages: NormalizedChatTurn[];
  existingRollingSummary?: string;
  threadKey?: string;
  byokApiKey?: string;
  /** Optional deterministic hook for tests (bypasses network). */
  invokeModelFn?: (args: {
    apiKey: string;
    model: string;
    thinkingLevel: string;
    requestParams: Record<string, unknown>;
  }) => Promise<any>;
}

export interface SummarizeOlderChatTurnsResult {
  rollingSummary: string;
  summarizedCount: number;
  cached: boolean;
  modelUsed: string;
}

/**
 * Compresses turns older than the 10-message sliding window into a fixed-size ~250-350 word
 * `rollingSummary` using Tier 3 (`gemini-3.5-flash-lite` / minimal thinking), backed by `ai_cache`.
 */
export async function summarizeOlderChatTurns(
  params: SummarizeOlderChatTurnsParams
): Promise<SummarizeOlderChatTurnsResult> {
  const older = params.olderMessages ?? [];
  const existing = typeof params.existingRollingSummary === 'string'
    ? params.existingRollingSummary.trim().slice(0, MAX_ROLLING_SUMMARY_CHARS)
    : '';

  if (older.length === 0) {
    return {
      rollingSummary: existing,
      summarizedCount: 0,
      cached: false,
      modelUsed: 'none',
    };
  }

  const olderDigest = older
    .map((m, idx) => `${idx + 1}. [${m.role.toUpperCase()}]: ${m.text.slice(0, 500)}`)
    .join('\n');

  const threadSeed =
    typeof params.threadKey === 'string' && params.threadKey.trim()
      ? params.threadKey.trim().slice(0, 120)
      : 'default-thread';

  const normalizedInput = {
    threadSeed,
    existingDigest: existing
      ? crypto.createHash('sha256').update(existing).digest('hex').slice(0, 16)
      : '',
    olderDigestHash: crypto.createHash('sha256').update(olderDigest).digest('hex'),
    count: older.length,
  };

  try {
    const cacheRes = await runWithPersistentAiCache<{ summary: string }>({
      taskType: 'chat-summarize',
      normalizedInput,
      promptVersion: 'chat-summary-v1',
      voiceDnaVersion: 'vdna:na',
      ttlMs: CHAT_SUMMARY_TTL_MS,
      modelUsedHint: TIER_3_UTILITY_MODEL,
      execute: async () => {
        const prompt = `Compress the earlier conversation turns below into a concise, factual rolling memory summary (strictly 180-320 words max).
Preserve ONLY essential context needed to continue smoothly:
1. Creator niche, brand details, offers, audience, or constraints mentioned
2. Concrete creative decisions, chosen angles, script/carousel titles, hooks, or feedback given
3. Any unresolved tasks, commitments, or explicit preferences

Do NOT include pleasantries, markdown headers taller than bullets, or speculative facts.

${existing ? `PRIOR SUMMARY TO FOLD IN:\n${existing}\n\n` : ''}EARLIER TURNS TO COMPRESS (${older.length} messages):
${olderDigest.slice(0, 10000)}`;

        const res = await executeRoutedGenerateContent({
          task: 'chat-summarize',
          byokApiKey: params.byokApiKey,
          backoffDelayMs: 0,
          invokeModelFn: params.invokeModelFn,
          params: {
            contents: prompt,
            config: {
              systemInstruction:
                'You are a compact conversation memory summarizer. Output plain, high-signal bullet points only (under 320 words).',
            },
          },
        });
        const text = String((res.response as any)?.text || '').trim();
        const summary = text
          ? text.slice(0, MAX_ROLLING_SUMMARY_CHARS)
          : buildDeterministicFallbackSummary(older, existing);
        return {
          data: { summary },
          modelUsed: res.modelUsed,
        };
      },
    });

    if (cacheRes.cached) {
      recordAiRouterCacheHit({
        byokApiKey: params.byokApiKey,
        task: 'chat-summarize',
        modelUsed: cacheRes.modelUsed,
      });
    }

    return {
      rollingSummary: cacheRes.data?.summary || buildDeterministicFallbackSummary(older, existing),
      summarizedCount: older.length,
      cached: cacheRes.cached,
      modelUsed: cacheRes.modelUsed,
    };
  } catch {
    return {
      rollingSummary: buildDeterministicFallbackSummary(older, existing),
      summarizedCount: older.length,
      cached: false,
      modelUsed: 'fallback',
    };
  }
}

export interface PrefixCachedChatPromptInput {
  staticSystemInstruction: string;
  creatorProfileBlock?: string;
  voiceDnaBlock?: string;
  activeProjectContextBlock?: string;
  rollingSummary?: string;
  recentMessages?: NormalizedChatTurn[];
  volatileTurnContextBlock?: string;
  userMessage: string;
  attachmentInlineData?: { mimeType: string; data: string } | null;
}

export interface PrefixCachedChatPromptOutput {
  systemInstruction: string;
  contents: Array<{ role: 'user' | 'model'; parts: Array<Record<string, unknown>> }>;
}

/**
 * Enforces strict static-to-volatile prefix caching ordering on chat prompts:
 *   1. Static system instructions (byte-for-byte identical across calls)
 *   2. Creator profile & Voice DNA block
 *   3. Active project / workspace snapshot context
 *   4. Rolling summary (when thread > 10 turns)
 *   5. Last 8-10 verbatim messages
 *   6. Volatile UI/schedule/screen context + Latest user message LAST
 */
export function composePrefixCachedChatPrompt(
  input: PrefixCachedChatPromptInput
): PrefixCachedChatPromptOutput {
  const staticBlocks = [
    input.staticSystemInstruction.trim(),
    input.creatorProfileBlock?.trim(),
    input.voiceDnaBlock?.trim(),
    input.activeProjectContextBlock?.trim(),
  ].filter((b): b is string => Boolean(b && b.length > 0));

  const systemInstruction = staticBlocks.join('\n\n');

  const contents: Array<{ role: 'user' | 'model'; parts: Array<Record<string, unknown>> }> = [];

  if (input.rollingSummary && input.rollingSummary.trim()) {
    contents.push({
      role: 'user',
      parts: [
        {
          text: `[EARLIER CONVERSATION SUMMARY]\n${input.rollingSummary.trim().slice(0, MAX_ROLLING_SUMMARY_CHARS)}`,
        },
      ],
    });
    contents.push({
      role: 'model',
      parts: [
        {
          text: 'Understood. Continuing seamlessly with that earlier context in mind.',
        },
      ],
    });
  }

  for (const msg of input.recentMessages ?? []) {
    contents.push({
      role: msg.role,
      parts: [{ text: msg.text }],
    });
  }

  const userParts: Array<Record<string, unknown>> = [];
  if (input.attachmentInlineData) {
    userParts.push({
      inlineData: {
        mimeType: input.attachmentInlineData.mimeType,
        data: input.attachmentInlineData.data,
      },
    });
  }

  const volatilePrefix = input.volatileTurnContextBlock?.trim();
  const finalUserText = volatilePrefix
    ? `[LIVE TURN CONTEXT]\n${volatilePrefix}\n\n[USER MESSAGE]\n${input.userMessage}`
    : input.userMessage;

  userParts.push({ text: finalUserText });
  contents.push({
    role: 'user',
    parts: userParts,
  });

  return {
    systemInstruction,
    contents,
  };
}
