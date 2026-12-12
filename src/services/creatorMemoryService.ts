import { Type } from '@google/genai';
import {
  safeStructuredCall,
  type ExecuteRoutedGenerateContentOptions,
} from './aiRouter.ts';
import {
  MAX_CREATOR_MEMORY_RULES,
  MAX_CREATOR_MEMORY_WORDS,
  countCreatorMemoryRules,
  mergeCreatorMemoryDeterministic,
  sanitizeCreatorMemoryStore,
  type CreatorMemoryRule,
  type CreatorMemorySignalInput,
  type CreatorMemoryStore,
} from '../utils/creatorMemoryUtils.ts';

export interface MergeCreatorMemoryOptions {
  currentMemory: CreatorMemoryStore | null | undefined;
  newSignals: CreatorMemorySignalInput[];
  byokApiKey?: string;
  skipAiMerge?: boolean;
  invokeModelFn?: ExecuteRoutedGenerateContentOptions['invokeModelFn'];
}

export interface MergeCreatorMemoryResult {
  memory: CreatorMemoryStore;
  usedAi: boolean;
  repaired: boolean;
  modelUsed?: string;
  replacedConflicts: string[];
}

function collectRuleTextSet(store: CreatorMemoryStore): Set<string> {
  const set = new Set<string>();
  for (const r of [...store.provenPatterns, ...store.avoidList, ...store.activeContext]) {
    const key = String(r?.text || '').trim().toLowerCase();
    if (key) set.add(key);
  }
  return set;
}

function computeReplacedConflicts(
  before: CreatorMemoryStore,
  after: CreatorMemoryStore
): string[] {
  const afterSet = collectRuleTextSet(after);
  const removed: string[] = [];
  const seen = new Set<string>();
  for (const r of [...before.provenPatterns, ...before.avoidList, ...before.activeContext]) {
    const text = String(r?.text || '').trim();
    const key = text.toLowerCase();
    if (!key || afterSet.has(key) || seen.has(key)) continue;
    seen.add(key);
    removed.push(text);
  }
  return removed;
}

const CREATOR_MEMORY_MERGE_SCHEMA: Record<string, unknown> = {
  type: Type.OBJECT,
  properties: {
    provenPatterns: {
      type: Type.ARRAY,
      items: {
        type: Type.OBJECT,
        properties: {
          text: { type: Type.STRING },
          pinned: { type: Type.BOOLEAN },
          source: { type: Type.STRING },
          priority: { type: Type.INTEGER },
        },
        required: ['text'],
      },
    },
    avoidList: {
      type: Type.ARRAY,
      items: {
        type: Type.OBJECT,
        properties: {
          text: { type: Type.STRING },
          pinned: { type: Type.BOOLEAN },
          source: { type: Type.STRING },
          priority: { type: Type.INTEGER },
        },
        required: ['text'],
      },
    },
    activeContext: {
      type: Type.ARRAY,
      items: {
        type: Type.OBJECT,
        properties: {
          text: { type: Type.STRING },
          pinned: { type: Type.BOOLEAN },
          source: { type: Type.STRING },
          priority: { type: Type.INTEGER },
        },
        required: ['text'],
      },
    },
  },
  required: ['provenPatterns', 'avoidList', 'activeContext'],
};

/**
 * Smart asynchronous Creator Brain merger:
 * - Pre-resolves explicit conflicts deterministically so the latest user preference wins cleanly.
 * - When existing memory has > 4 rules (or complex Bright Data insights arrive), uses Tier 3 (`creator-memory-merge`)
 *   via `safeStructuredCall` to condense overlapping patterns and prune low-priority items within 20 rules / 400 words.
 * - Falls back seamlessly to `mergeCreatorMemoryDeterministic` if AI is unavailable or offline.
 */
export async function mergeCreatorMemory(
  options: MergeCreatorMemoryOptions
): Promise<MergeCreatorMemoryResult> {
  const sanitizedCurrent = sanitizeCreatorMemoryStore(options.currentMemory);
  const incomingSignals = Array.isArray(options.newSignals)
    ? options.newSignals.filter((s) => s && typeof s.text === 'string' && s.text.trim().length > 0)
    : [];

  if (incomingSignals.length === 0) {
    return {
      memory: sanitizedCurrent,
      usedAi: false,
      repaired: false,
      replacedConflicts: [],
    };
  }

  // Always apply deterministic conflict resolution + sanitization first as baseline & fallback
  const deterministicMerged = mergeCreatorMemoryDeterministic({
    currentMemory: sanitizedCurrent,
    newSignals: incomingSignals,
  });

  const existingCount = countCreatorMemoryRules(sanitizedCurrent);
  const hasBrightDataSignals = incomingSignals.some((s) => s.source === 'bright_data');
  const shouldUseTier3Condense =
    !options.skipAiMerge &&
    (existingCount + incomingSignals.length >= 6 || hasBrightDataSignals);

  if (!shouldUseTier3Condense) {
    return {
      memory: deterministicMerged,
      usedAi: false,
      repaired: false,
      replacedConflicts: computeReplacedConflicts(sanitizedCurrent, deterministicMerged),
    };
  }

  const compactCurrent = {
    provenPatterns: sanitizedCurrent.provenPatterns.map((r) => ({
      text: r.text,
      pinned: Boolean(r.pinned),
      source: r.source || 'user',
      priority: r.priority ?? 50,
    })),
    avoidList: sanitizedCurrent.avoidList.map((r) => ({
      text: r.text,
      pinned: Boolean(r.pinned),
      source: r.source || 'user',
      priority: r.priority ?? 50,
    })),
    activeContext: sanitizedCurrent.activeContext.map((r) => ({
      text: r.text,
      pinned: Boolean(r.pinned),
      source: r.source || 'settings',
      priority: r.priority ?? 50,
    })),
  };

  const mergePrompt = [
    'You maintain a concise, conflict-free "Creator Brain" memory store.',
    `HARD LIMITS: Max ${MAX_CREATOR_MEMORY_RULES} total rules across all 3 arrays and <= ${MAX_CREATOR_MEMORY_WORDS} total words.`,
    'RULES:',
    '1. Merge & deduplicate overlapping patterns into sharp, concise 6–18 word takeaways.',
    '2. RESOLVE CONTRADICTIONS: When an INCOMING SIGNAL conflicts with an older rule (e.g., "Never use emojis" vs "Always use emojis", or updated Camera Gear / Goal), ALWAYS REMOVE the older conflicting rule and keep ONLY the newer preference.',
    '3. Keep pinned=true rules protected unless directly contradicted by a newer explicit user preference.',
    '4. Preserve singleton prefixes in activeContext ("Camera Gear: ...", "Primary Pillars: ...", "Current Goal: ...").',
    '5. When close to the 20-rule or 400-word cap, prune lowest-priority unpinned items first.',
    `CURRENT MEMORY:\n${JSON.stringify(compactCurrent)}`,
    `INCOMING SIGNALS (NEWEST / HIGHEST AUTHORITY):\n${JSON.stringify(incomingSignals)}`,
  ].join('\n\n');

  const safeResult = await safeStructuredCall<Partial<CreatorMemoryStore>>({
    task: 'creator-memory-merge',
    contents: mergePrompt,
    responseSchema: CREATOR_MEMORY_MERGE_SCHEMA,
    byokApiKey: options.byokApiKey,
    skipCreatorContext: true,
    backoffDelayMs: 0,
    invokeModelFn: options.invokeModelFn,
    validate: (parsed) => {
      const obj = parsed as Record<string, unknown>;
      if (
        !Array.isArray(obj.provenPatterns) ||
        !Array.isArray(obj.avoidList) ||
        !Array.isArray(obj.activeContext)
      ) {
        return {
          ok: false,
          errors: ['provenPatterns, avoidList, and activeContext must all be arrays.'],
        };
      }
      const total =
        obj.provenPatterns.length + obj.avoidList.length + obj.activeContext.length;
      if (total === 0 && incomingSignals.length > 0) {
        return {
          ok: false,
          errors: ['Merged memory dropped every incoming signal unexpectedly.'],
        };
      }
      return { ok: true };
    },
    buildFallback: () => deterministicMerged,
  });

  if (safeResult.usedFallback) {
    return {
      memory: deterministicMerged,
      usedAi: false,
      repaired: false,
      modelUsed: safeResult.modelUsed,
      replacedConflicts: computeReplacedConflicts(sanitizedCurrent, deterministicMerged),
    };
  }

  // Re-run deterministic conflict protection over AI output so newer explicit incoming user preferences are guaranteed never overridden
  const aiSanitized = sanitizeCreatorMemoryStore({
    provenPatterns: (safeResult.data.provenPatterns || []) as CreatorMemoryRule[],
    avoidList: (safeResult.data.avoidList || []) as CreatorMemoryRule[],
    activeContext: (safeResult.data.activeContext || []) as CreatorMemoryRule[],
    version: (sanitizedCurrent.version || 1) + 1,
    updatedAtIso: new Date().toISOString(),
  });

  const explicitIncoming = incomingSignals.filter(
    (s) => s.source === 'user' || s.source === 'settings'
  );
  const finalStore =
    explicitIncoming.length > 0
      ? mergeCreatorMemoryDeterministic({
          currentMemory: aiSanitized,
          newSignals: explicitIncoming,
        })
      : aiSanitized;

  return {
    memory: finalStore,
    usedAi: true,
    repaired: safeResult.repaired,
    modelUsed: safeResult.modelUsed,
    replacedConflicts: computeReplacedConflicts(sanitizedCurrent, finalStore),
  };
}
