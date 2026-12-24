import type { VaultHookItem } from '../data/vaultHookBank';
import type {
  BriefReferenceBlueprint,
  BriefReferenceReelInput,
  CompactHookBankCandidate,
  HookBankReferenceSummary,
  RankedHookBankMatch,
} from '../types/scriptBrief';

export const HOOK_BANK_CLIENT_TIMEOUT_MS = 22_000;

export interface BriefHookRankContextInput {
  subject?: string;
  videoGoal?: string;
  personalProof?: string;
  currentHookDraft?: string;
  shootStyle?: string;
}

export interface ResolvedRecommendedHook {
  hook: VaultHookItem;
  reason: string;
  fitScore?: number;
}

export function buildCompactHookBankCandidates(
  allHooks: readonly VaultHookItem[],
  savedIds: ReadonlySet<string>
): CompactHookBankCandidate[] {
  return allHooks.map((h) => ({
    id: h.id,
    text: h.template,
    category: h.category,
    psychologyTag: h.psychologyTag,
    ...(h.isCustom ? { isCustom: true } : {}),
    ...(savedIds.has(h.id) ? { isSaved: true } : {}),
  }));
}

export function buildHookBankReferenceSummary(
  referenceReel?: BriefReferenceReelInput | null,
  referenceBlueprint?: BriefReferenceBlueprint | null
): HookBankReferenceSummary | null {
  if (!referenceReel && !referenceBlueprint) return null;
  const summary: HookBankReferenceSummary = {};
  if (referenceReel?.creatorHandle) {
    summary.creatorHandle = String(referenceReel.creatorHandle).replace(/^@+/, '').trim().slice(0, 80);
  }
  if (referenceReel?.title) {
    summary.title = String(referenceReel.title).trim().slice(0, 180);
  }
  if (referenceReel?.caption) {
    summary.caption = String(referenceReel.caption).trim().slice(0, 360);
  }
  if (referenceBlueprint?.hook?.mechanicType || referenceBlueprint?.hookMechanic) {
    summary.hookMechanic = String(
      referenceBlueprint.hook?.mechanicType || referenceBlueprint.hookMechanic
    )
      .trim()
      .slice(0, 180);
  }
  if (referenceBlueprint?.whyItWorked) {
    summary.whyItWorked = String(referenceBlueprint.whyItWorked).trim().slice(0, 260);
  }
  if (Array.isArray(referenceBlueprint?.beatRhythm) && referenceBlueprint.beatRhythm.length > 0) {
    summary.beatRhythm = referenceBlueprint.beatRhythm.slice(0, 6);
  }
  return Object.keys(summary).length > 0 ? summary : null;
}

export function buildHookBankContextSignature(params: {
  briefContext?: BriefHookRankContextInput | null;
  referenceSummary?: HookBankReferenceSummary | null;
  primaryNiche?: string;
  hookCount: number;
}): string {
  const ctx = params.briefContext || {};
  return JSON.stringify([
    String(ctx.subject || '').trim(),
    String(ctx.videoGoal || '').trim(),
    String(ctx.personalProof || '').trim(),
    String(ctx.currentHookDraft || '').trim(),
    String(ctx.shootStyle || '').trim(),
    String(params.referenceSummary?.hookMechanic || '').trim(),
    String(params.referenceSummary?.title || '').trim(),
    String(params.primaryNiche || '').trim(),
    params.hookCount,
  ]);
}

/**
 * Client-side anti-hallucination guard: filters any unknown hookId out and pairs each
 * valid ranked match with its exact VaultHookItem.
 */
export function resolveValidRankedHooks(
  matches: readonly RankedHookBankMatch[] | null | undefined,
  allHooks: readonly VaultHookItem[]
): ResolvedRecommendedHook[] {
  if (!Array.isArray(matches) || matches.length === 0 || allHooks.length === 0) return [];
  const byId = new Map<string, VaultHookItem>();
  for (const h of allHooks) {
    byId.set(h.id, h);
  }
  const seen = new Set<string>();
  const resolved: ResolvedRecommendedHook[] = [];
  for (const match of matches) {
    const id = typeof match?.hookId === 'string' ? match.hookId.trim() : '';
    if (!id || seen.has(id)) continue;
    const hook = byId.get(id);
    if (!hook) continue;
    seen.add(id);
    resolved.push({
      hook,
      reason:
        typeof match.reason === 'string' && match.reason.trim()
          ? match.reason.trim()
          : `Strong ${hook.psychologyTag.toLowerCase()} opener for this video.`,
      ...(typeof match.fitScore === 'number' ? { fitScore: match.fitScore } : {}),
    });
  }
  return resolved;
}

const CLIENT_STOPWORDS = new Set([
  'about', 'after', 'also', 'and', 'are', 'but', 'can', 'for', 'from', 'get',
  'have', 'how', 'into', 'just', 'like', 'make', 'more', 'not', 'one', 'our',
  'out', 'reel', 'that', 'the', 'their', 'this', 'use', 'video', 'what', 'when',
  'why', 'will', 'with', 'you', 'your',
]);

function clientTokens(raw: string): string[] {
  return String(raw || '')
    .toLowerCase()
    .replace(/[^\p{L}\p{N}\s]+/gu, ' ')
    .split(/\s+/)
    .filter((w) => w.length >= 3 && !CLIENT_STOPWORDS.has(w));
}

/**
 * Zero-latency client-side fallback ranker so the Recommended section NEVER renders blank
 * even if the network drops or times out.
 */
export function rankHooksLocallyFallback(params: {
  allHooks: readonly VaultHookItem[];
  savedIds: ReadonlySet<string>;
  briefContext?: BriefHookRankContextInput | null;
  referenceSummary?: HookBankReferenceSummary | null;
  primaryNiche?: string;
  maxResults?: number;
}): ResolvedRecommendedHook[] {
  const {
    allHooks,
    savedIds,
    briefContext,
    referenceSummary,
    primaryNiche = '',
    maxResults = 6,
  } = params;

  if (allHooks.length === 0) return [];
  const subject = String(briefContext?.subject || '').trim();
  const goal = String(briefContext?.videoGoal || '').trim().toLowerCase();
  const proof = String(briefContext?.personalProof || '').trim();
  const refText = `${referenceSummary?.hookMechanic || ''} ${referenceSummary?.whyItWorked || ''} ${
    referenceSummary?.title || ''
  }`;
  const queryTokenSet = new Set(clientTokens(`${subject} ${proof} ${refText} ${primaryNiche}`));

  const scored = allHooks.map((hook, idx) => {
    const hay = `${hook.template} ${hook.category} ${hook.psychologyTag}`.toLowerCase();
    let score = 10;
    for (const tok of clientTokens(hay)) {
      if (queryTokenSet.has(tok)) score += 8;
    }
    if (goal.includes('attract') && (hay.includes('contrarian') || hay.includes('curiosity') || hay.includes('mistake'))) {
      score += 12;
    } else if (goal.includes('position') && (hay.includes('blueprint') || hay.includes('speed-teach') || hay.includes('proof-first'))) {
      score += 12;
    } else if (goal.includes('nurture') && (hay.includes('storytelling') || hay.includes('identity'))) {
      score += 12;
    } else if (goal.includes('discussion') && (hay.includes('contrarian') || hay.includes('identity'))) {
      score += 12;
    }
    if (hook.isCustom) score += 7;
    else if (savedIds.has(hook.id)) score += 4;

    const focus = subject
      ? `"${subject.slice(0, 44)}"`
      : referenceSummary?.hookMechanic
        ? `the "${referenceSummary.hookMechanic.slice(0, 40)}" structure`
        : primaryNiche
          ? `your ${primaryNiche} voice`
          : 'this script';

    return {
      hook,
      score,
      idx,
      reason: `${hook.psychologyTag} opener matched locally for ${focus}.`,
    };
  });

  scored.sort((a, b) => b.score - a.score || a.idx - b.idx);

  const out: ResolvedRecommendedHook[] = [];
  const catCount = new Map<string, number>();
  for (const item of scored) {
    if (out.length >= maxResults) break;
    const used = catCount.get(item.hook.category) || 0;
    if (used >= 2 && scored.length > maxResults * 2) continue;
    catCount.set(item.hook.category, used + 1);
    out.push({
      hook: item.hook,
      reason: item.reason,
      fitScore: Math.max(60, Math.min(95, item.score)),
    });
  }

  return out;
}
