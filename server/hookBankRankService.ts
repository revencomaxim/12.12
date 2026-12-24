import { safeStructuredCall } from '../src/services/aiRouter.ts';
import { buildBrainContext, type CreatorBrainContext } from './creatorBrain.ts';
import { buildCompactBriefDnaBlock } from './scriptBriefService.ts';
import { sanitizeTabooWordsDeterministic } from './aiPolicyGates.ts';
import { stripMarkdownPlainText } from '../src/utils/markdownDisplay.ts';
import { buildAiLanguageDirective } from './requestLanguage.ts';
import type { UiLanguage } from '../src/i18n/supportedLanguages.ts';
import type {
  CompactHookBankCandidate,
  HookBankReferenceSummary,
  RankedHookBankMatch,
  RankHookBankResponse,
  ScriptBriefMode,
} from '../src/types/scriptBrief.ts';

export const HOOK_BANK_RANK_TIMEOUT_MS = 20_000;
export const MAX_HOOK_BANK_CANDIDATES = 260;
export const MAX_HOOK_BANK_AI_PROMPT_CANDIDATES = 28;
export const DEFAULT_MAX_RANKED_MATCHES = 8;

const STOPWORDS = new Set([
  'about', 'after', 'again', 'also', 'and', 'any', 'are', 'because', 'been', 'before',
  'being', 'both', 'but', 'can', 'could', 'did', 'does', 'doing', 'done', 'each',
  'even', 'every', 'for', 'from', 'get', 'getting', 'got', 'had', 'has', 'have',
  'here', 'how', 'into', 'its', 'just', 'like', 'make', 'making', 'many', 'more',
  'most', 'much', 'must', 'need', 'not', 'now', 'off', 'one', 'only', 'other', 'our',
  'out', 'over', 'own', 'reel', 'same', 'see', 'should', 'some', 'such', 'take',
  'than', 'that', 'the', 'their', 'them', 'then', 'there', 'these', 'they', 'thing',
  'things', 'this', 'those', 'through', 'time', 'too', 'use', 'using', 'very',
  'video', 'want', 'was', 'way', 'were', 'what', 'when', 'where', 'which', 'while',
  'who', 'why', 'will', 'with', 'would', 'you', 'your',
]);

export interface RankHookBankParams {
  userId?: string;
  profileId?: string;
  mode?: ScriptBriefMode;
  subject?: string;
  videoGoal?: string;
  personalProof?: string;
  currentHookDraft?: string;
  shootStyle?: string;
  referenceSummary?: HookBankReferenceSummary | null;
  creatorDna?: Record<string, unknown> | null;
  hooks: CompactHookBankCandidate[];
  maxResults?: number;
  uiLanguage?: UiLanguage | string;
}

export interface HookBankRankServiceDeps {
  buildBrainContextFn?: (params: {
    userId: string;
    profileId: string;
    topicHint?: string;
    goalHint?: string;
    creatorDna?: Record<string, unknown> | null;
  }) => Promise<CreatorBrainContext>;
  callStructuredAiFn?: (params: {
    task: 'hook-rank' | 'questions';
    prompt: string;
    reasoningOverride: 'low';
    maxOutputTokens: number;
    timeoutMs: number;
  }) => Promise<Record<string, unknown>>;
}

function cleanText(raw: unknown, maxLen = 240): string {
  if (typeof raw !== 'string') return '';
  return stripMarkdownPlainText(raw).replace(/\s+/g, ' ').trim().slice(0, maxLen);
}

function extractTokens(raw: string): string[] {
  return cleanText(raw, 2000)
    .toLowerCase()
    .replace(/[^\p{L}\p{N}\s]+/gu, ' ')
    .split(/\s+/)
    .map((w) => w.trim())
    .filter((w) => w.length >= 3 && !STOPWORDS.has(w));
}

export function sanitizeHookBankCandidates(
  rawHooks: unknown
): CompactHookBankCandidate[] {
  if (!Array.isArray(rawHooks)) return [];
  const seen = new Set<string>();
  const out: CompactHookBankCandidate[] = [];

  for (const item of rawHooks) {
    if (out.length >= MAX_HOOK_BANK_CANDIDATES) break;
    if (!item || typeof item !== 'object') continue;
    const rec = item as Record<string, unknown>;
    const id = cleanText(rec.id, 80);
    const text = cleanText(rec.text ?? rec.template, 220);
    if (!id || !text || seen.has(id)) continue;
    seen.add(id);

    const category = cleanText(rec.category, 80);
    const psychologyTag = cleanText(rec.psychologyTag, 80);
    out.push({
      id,
      text,
      ...(category ? { category } : {}),
      ...(psychologyTag ? { psychologyTag } : {}),
      ...(rec.isCustom === true ? { isCustom: true } : {}),
      ...(rec.isSaved === true ? { isSaved: true } : {}),
    });
  }

  return out;
}

export function formatCompactHookCatalogForPrompt(
  hooks: readonly CompactHookBankCandidate[]
): string {
  return hooks
    .map((h) => {
      const catShort = h.category ? h.category.split('&')[0].trim() : '';
      const tagPart = [catShort, h.psychologyTag].filter(Boolean).join(' | ');
      const meta = tagPart ? ` (${tagPart})` : '';
      const badge = h.isCustom ? ' [Custom]' : h.isSaved ? ' [Saved]' : '';
      return `[${h.id}]${meta}${badge} ${h.text}`;
    })
    .join('\n');
}

/**
 * Strictly validates model-returned hook matches against the user's real Hook Bank IDs.
 * Drops any invented/unknown hookId, deduplicates, scrubs taboo words, and clamps to maxResults.
 */
export function validateAndFilterRankedMatches(
  rawMatches: unknown,
  validHooksById: ReadonlyMap<string, CompactHookBankCandidate>,
  maxResults = DEFAULT_MAX_RANKED_MATCHES,
  tabooWords: readonly string[] = []
): RankedHookBankMatch[] {
  if (!Array.isArray(rawMatches) || validHooksById.size === 0) return [];
  const limit = Math.max(1, Math.min(15, Math.round(maxResults || DEFAULT_MAX_RANKED_MATCHES)));
  const seen = new Set<string>();
  const out: RankedHookBankMatch[] = [];

  for (const item of rawMatches) {
    if (out.length >= limit) break;
    if (!item || typeof item !== 'object') continue;
    const rec = item as Record<string, unknown>;
    const candidateId = cleanText(rec.hookId ?? rec.id, 80);
    if (!candidateId || seen.has(candidateId)) continue;
    const realHook = validHooksById.get(candidateId);
    if (!realHook) continue; // Strict anti-hallucination gate: never render invented IDs

    seen.add(candidateId);
    let reason = cleanText(rec.reason ?? rec.why ?? rec.explanation, 190);
    if (!reason) {
      reason = realHook.psychologyTag
        ? `Strong ${realHook.psychologyTag.toLowerCase()} opener aligned with your topic and pacing.`
        : 'Matches your video angle and Creator DNA tone cleanly.';
    }
    if (tabooWords.length > 0) {
      reason = sanitizeTabooWordsDeterministic(reason, [...tabooWords]).text;
    }

    const rawScore = Number(rec.fitScore ?? rec.score);
    out.push({
      hookId: candidateId,
      reason,
      ...(Number.isFinite(rawScore) && rawScore > 0
        ? { fitScore: Math.max(1, Math.min(100, Math.round(rawScore))) }
        : {}),
    });
  }

  return out;
}

/**
 * Deterministic keyword, goal, reference-mechanic, and Creator DNA matcher used as
 * an instant fallback whenever AI ranking fails, times out, or returns zero valid IDs.
 */
export function scoreAndRankHookBankDeterministic(params: {
  hooks: readonly CompactHookBankCandidate[];
  subject?: string;
  videoGoal?: string;
  personalProof?: string;
  currentHookDraft?: string;
  referenceSummary?: HookBankReferenceSummary | null;
  primaryNiche?: string;
  toneOfVoice?: string;
  maxResults?: number;
}): RankedHookBankMatch[] {
  const {
    hooks,
    subject = '',
    videoGoal = '',
    personalProof = '',
    currentHookDraft = '',
    referenceSummary = null,
    primaryNiche = '',
    toneOfVoice = '',
    maxResults = DEFAULT_MAX_RANKED_MATCHES,
  } = params;

  if (hooks.length === 0) return [];
  const limit = Math.max(
    1,
    Math.min(MAX_HOOK_BANK_AI_PROMPT_CANDIDATES, Math.round(maxResults || DEFAULT_MAX_RANKED_MATCHES))
  );

  const subjectTokens = new Set(extractTokens(`${subject} ${personalProof} ${currentHookDraft}`));
  const refTokens = new Set(
    extractTokens(
      `${referenceSummary?.hookMechanic || ''} ${referenceSummary?.whyItWorked || ''} ${
        referenceSummary?.title || ''
      } ${referenceSummary?.caption || ''} ${(referenceSummary?.beatRhythm || []).join(' ')}`
    )
  );
  const dnaTokens = new Set(extractTokens(`${primaryNiche} ${toneOfVoice}`));
  const goalLower = videoGoal.toLowerCase();
  const subjectLower = `${subject} ${personalProof} ${currentHookDraft}`.toLowerCase();
  const refLower = `${referenceSummary?.hookMechanic || ''} ${referenceSummary?.whyItWorked || ''}`.toLowerCase();

  const scored = hooks.map((hook, index) => {
    const hay = `${hook.text} ${hook.category || ''} ${hook.psychologyTag || ''}`.toLowerCase();
    const hookTokens = extractTokens(hay);
    let score = 10;
    const reasons: string[] = [];

    let subjectOverlap = 0;
    for (const tok of hookTokens) {
      if (subjectTokens.has(tok)) subjectOverlap += 1;
    }
    if (subjectOverlap > 0) {
      score += Math.min(28, subjectOverlap * 9);
      reasons.push('aligns directly with your topic wording');
    }

    let refOverlap = 0;
    for (const tok of hookTokens) {
      if (refTokens.has(tok)) refOverlap += 1;
    }
    if (refOverlap > 0) {
      score += Math.min(18, refOverlap * 6);
      reasons.push('mirrors the reference video’s scroll-stop angle');
    }

    let dnaOverlap = 0;
    for (const tok of hookTokens) {
      if (dnaTokens.has(tok)) dnaOverlap += 1;
    }
    if (dnaOverlap > 0) {
      score += Math.min(12, dnaOverlap * 4);
    }

    // Goal-to-category fit
    if (goalLower.includes('attract') || goalLower.includes('reach')) {
      if (
        hay.includes('contrarian') ||
        hay.includes('curiosity') ||
        hay.includes('mistake') ||
        hay.includes('visual')
      ) {
        score += 14;
        reasons.push('built for broad scroll-stopping reach');
      }
    } else if (goalLower.includes('position') || goalLower.includes('expertise')) {
      if (
        hay.includes('blueprint') ||
        hay.includes('speed-teach') ||
        hay.includes('proof-first') ||
        hay.includes('framework')
      ) {
        score += 14;
        reasons.push('positions authority fast in the opening line');
      }
    } else if (goalLower.includes('nurture') || goalLower.includes('trust')) {
      if (hay.includes('storytelling') || hay.includes('identity') || hay.includes('relatable')) {
        score += 14;
        reasons.push('opens with relatable story-led trust');
      }
    } else if (goalLower.includes('discussion') || goalLower.includes('spark')) {
      if (hay.includes('contrarian') || hay.includes('myth') || hay.includes('identity')) {
        score += 14;
        reasons.push('triggers debate and comment replies');
      }
    }

    // Intent cues from subject/proof/reference mechanic
    if (
      (subjectLower.includes('mistake') ||
        subjectLower.includes('stop') ||
        subjectLower.includes('wrong') ||
        refLower.includes('mistake')) &&
      (hay.includes('mistake') || hay.includes('negative') || hay.includes('stop'))
    ) {
      score += 12;
      reasons.push('matches your mistake-callout angle');
    }
    if (
      (subjectLower.includes('before') ||
        subjectLower.includes('after') ||
        subjectLower.includes('result') ||
        subjectLower.includes('proof') ||
        personalProof.trim().length > 8) &&
      (hay.includes('proof-first') || hay.includes('experiment') || hay.includes('result'))
    ) {
      score += 11;
      reasons.push('front-loads your concrete proof early');
    }
    if (
      (subjectLower.includes('story') ||
        subjectLower.includes('quit') ||
        subjectLower.includes('years') ||
        refLower.includes('story')) &&
      hay.includes('storytelling')
    ) {
      score += 11;
      reasons.push('fits a personal story arc cleanly');
    }
    if (
      (subjectLower.includes('step') ||
        subjectLower.includes('workflow') ||
        subjectLower.includes('system') ||
        subjectLower.includes('guide')) &&
      (hay.includes('blueprint') || hay.includes('speed-teach'))
    ) {
      score += 11;
      reasons.push('frames a tight actionable breakdown');
    }

    if (hook.isCustom) {
      score += 8;
      reasons.push('from your custom Hook Bank');
    } else if (hook.isSaved) {
      score += 5;
      reasons.push('from your saved Hook Bank');
    }

    const focusLabel = subject
      ? `your "${cleanText(subject, 48)}" angle`
      : referenceSummary?.hookMechanic
        ? `the "${cleanText(referenceSummary.hookMechanic, 44)}" reference structure`
        : primaryNiche
          ? `your ${primaryNiche} voice`
          : 'this script structure';

    const uniqueReasons = Array.from(new Set(reasons)).slice(0, 2);
    const reasonText =
      uniqueReasons.length > 0
        ? `Strong fit for ${focusLabel} — ${uniqueReasons.join(' and ')}.`
        : `Proven ${hook.psychologyTag || 'opening'} pattern adaptable to ${focusLabel}.`;

    return {
      hookId: hook.id,
      score,
      index,
      category: hook.category || '',
      reason: reasonText.slice(0, 190),
    };
  });

  scored.sort((a, b) => b.score - a.score || a.index - b.index);

  // Preserve category diversity among top picks when scores are close
  const selected: RankedHookBankMatch[] = [];
  const categoryCount = new Map<string, number>();

  const maxPerCategory = limit > 15 ? Math.max(6, Math.ceil(limit / 6)) : 2;
  for (const item of scored) {
    if (selected.length >= limit) break;
    const catUsed = categoryCount.get(item.category) || 0;
    if (item.category && catUsed >= maxPerCategory && scored.length > limit * 2) {
      continue;
    }
    categoryCount.set(item.category, catUsed + 1);
    selected.push({
      hookId: item.hookId,
      reason: item.reason,
      fitScore: Math.max(55, Math.min(98, Math.round(item.score))),
    });
  }

  // Fill any remaining slots if diversity cap skipped too many
  if (selected.length < limit) {
    const pickedIds = new Set(selected.map((s) => s.hookId));
    for (const item of scored) {
      if (selected.length >= limit) break;
      if (pickedIds.has(item.hookId)) continue;
      pickedIds.add(item.hookId);
      selected.push({
        hookId: item.hookId,
        reason: item.reason,
        fitScore: Math.max(55, Math.min(98, Math.round(item.score))),
      });
    }
  }

  return selected;
}

async function defaultCallStructuredRankAi(params: {
  task: 'hook-rank' | 'questions';
  prompt: string;
  reasoningOverride: 'low';
  maxOutputTokens: number;
  timeoutMs: number;
}): Promise<Record<string, unknown>> {
  const result = await safeStructuredCall<Record<string, unknown>>({
    task: params.task,
    contents: params.prompt,
    reasoningOverride: params.reasoningOverride,
    maxOutputTokens: params.maxOutputTokens,
    timeoutMs: params.timeoutMs,
    skipCreatorContext: true,
    throwOnQuotaOrAuthError: true,
    buildFallback: () => ({}),
    validate: (parsed) => {
      if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
        return { ok: false, errors: ['Expected a JSON object response.'] };
      }
      return { ok: true };
    },
  });

  if (!result.ok || result.usedFallback) {
    throw new Error(result.failureReason || 'Hook Bank ranking returned an invalid response.');
  }
  return result.data;
}

/**
 * Ranks the user's Hook Bank (~210+ hooks) in real time against their current Q1-Q4 answers,
 * Reference Video Blueprint summary, and Creator DNA.
 * Strictly validates returned hookIds and falls back deterministically on error/timeout.
 */
export async function rankHookBankForBrief(
  params: RankHookBankParams,
  deps: HookBankRankServiceDeps = {}
): Promise<RankHookBankResponse> {
  const hooks = sanitizeHookBankCandidates(params.hooks);
  const maxResults = Math.max(
    1,
    Math.min(12, Math.round(params.maxResults || DEFAULT_MAX_RANKED_MATCHES))
  );

  const subject = cleanText(params.subject, 360);
  const videoGoal = cleanText(params.videoGoal, 140);
  const personalProof = cleanText(params.personalProof, 300);
  const currentHookDraft = cleanText(params.currentHookDraft, 240);
  const shootStyle = cleanText(params.shootStyle, 120);
  const hasSubjectContext = Boolean(subject || videoGoal || personalProof || currentHookDraft);

  if (hooks.length === 0) {
    return {
      ok: true,
      matches: [],
      usedFallback: false,
      hasSubjectContext,
      evaluatedCount: 0,
    };
  }

  const validHooksById = new Map<string, CompactHookBankCandidate>();
  for (const h of hooks) {
    validHooksById.set(h.id, h);
  }

  const userId = cleanText(params.userId, 128) || 'local-user';
  const profileId = cleanText(params.profileId, 120) || 'default';
  const creatorDnaInput =
    params.creatorDna && typeof params.creatorDna === 'object' && !Array.isArray(params.creatorDna)
      ? params.creatorDna
      : null;

  let brainCtx: CreatorBrainContext | null = null;
  const isGuestOrLocal =
    userId === 'local-user' ||
    userId.startsWith('guest') ||
    userId.startsWith('anon');
  try {
    if (deps.buildBrainContextFn) {
      brainCtx = await deps.buildBrainContextFn({
        userId,
        profileId,
        topicHint: subject || cleanText(params.referenceSummary?.title, 120),
        goalHint: videoGoal || subject,
        creatorDna: creatorDnaInput,
      });
    } else if (!isGuestOrLocal) {
      brainCtx = await Promise.race<CreatorBrainContext | null>([
        buildBrainContext({
          userId,
          profileId,
          taskType: 'script_studio',
          topicHint: subject || cleanText(params.referenceSummary?.title, 120),
          goalHint: videoGoal || subject,
          creatorDna: creatorDnaInput,
        }),
        new Promise<null>((resolve) => setTimeout(() => resolve(null), 450)),
      ]);
    }
  } catch {
    brainCtx = null;
  }

  const tabooWords = brainCtx?.dna?.tabooWords || [];
  const primaryNiche =
    brainCtx?.dna?.primaryNiche ||
    cleanText(creatorDnaInput?.primaryNiche ?? creatorDnaInput?.niche, 120);
  const toneOfVoice =
    brainCtx?.dna?.toneOfVoice ||
    cleanText(creatorDnaInput?.toneOfVoice ?? creatorDnaInput?.voiceTone, 180);

  const dnaBlock = brainCtx
    ? buildCompactBriefDnaBlock(brainCtx)
    : primaryNiche || toneOfVoice
      ? `ACTIVE CREATOR DNA:\n- Primary Niche: ${primaryNiche || 'Creator Content'}\n- Tone: ${toneOfVoice || 'Direct, practical'}`
      : 'ACTIVE CREATOR DNA: Direct, practical short-form creator.';

  const refSummary = params.referenceSummary || null;
  const refLines: string[] = [];
  if (refSummary) {
    if (refSummary.hookMechanic) {
      refLines.push(`- Reference Hook Mechanic: ${cleanText(refSummary.hookMechanic, 180)}`);
    }
    if (refSummary.whyItWorked) {
      refLines.push(`- Why Reference Worked: ${cleanText(refSummary.whyItWorked, 240)}`);
    }
    if (Array.isArray(refSummary.beatRhythm) && refSummary.beatRhythm.length > 0) {
      refLines.push(`- Beat Flow: ${refSummary.beatRhythm.slice(0, 6).join(' -> ')}`);
    }
    if (refSummary.title) {
      refLines.push(`- Reference Title: ${cleanText(refSummary.title, 160)}`);
    }
    if (refSummary.caption) {
      refLines.push(`- Reference Caption Excerpt: ${cleanText(refSummary.caption, 320)}`);
    }
  }

  const contextLines: string[] = [
    `CURRENT SCRIPT BRIEF CONTEXT (${
      hasSubjectContext
        ? 'RANK FOR THIS EXACT SUBJECT, GOAL, PROOF & DNA'
        : 'Q1–Q3 EMPTY — RANK FROM REFERENCE VIDEO STRUCTURE & CREATOR DNA'
    }):`,
    `- Q1 Subject / Core Take: ${subject || '(not filled yet)'}`,
    `- Q2 Video Goal: ${videoGoal || '(not selected yet)'}`,
    `- Q3 Proof / Example: ${personalProof || '(none yet)'}`,
    ...(currentHookDraft ? [`- Current Q4 Hook Draft: ${currentHookDraft}`] : []),
    ...(shootStyle ? [`- Shoot Format: ${shootStyle}`] : []),
  ];

  // Pre-filter large Hook Banks (e.g. 260 hooks) deterministically down to top 50 high-signal
  // candidates before building the Vertex AI prompt to cut token cost & tail latency.
  const promptHooks: CompactHookBankCandidate[] =
    hooks.length > MAX_HOOK_BANK_AI_PROMPT_CANDIDATES
      ? scoreAndRankHookBankDeterministic({
          hooks,
          subject,
          videoGoal,
          personalProof,
          currentHookDraft,
          referenceSummary: refSummary,
          primaryNiche,
          toneOfVoice,
          maxResults: MAX_HOOK_BANK_AI_PROMPT_CANDIDATES,
        })
          .map((m) => validHooksById.get(m.hookId))
          .filter((h): h is CompactHookBankCandidate => Boolean(h))
      : hooks;

  const compactCatalog = formatCompactHookCatalogForPrompt(promptHooks);

  const hookLangDirective = buildAiLanguageDirective({
    uiLanguage: params.uiLanguage || 'en',
    contentLanguage: brainCtx?.dna?.contentOutputLanguage,
    scope: 'chat_and_coaching',
  });

  const prompt = `You are a sharp Short-Form Hook Strategist selecting the best-fitting opening hook templates from the user's Hook Bank.
${hookLangDirective}

${dnaBlock}

${contextLines.join('\n')}

${refLines.length > 0 ? `REFERENCE VIDEO SUMMARY (STRUCTURE/VIBE ONLY — NEVER COPY REFERENCE TOPIC OR HANDLE):\n${refLines.join('\n')}` : ''}

USER'S HOOK BANK (${promptHooks.length} SHORTLISTED HOOKS FROM ${hooks.length} TOTAL — ONLY PICK EXACT IDs FROM THIS LIST):
${compactCatalog}

RULES:
1. Pick the top ${maxResults} best-matching hooks ordered from #1 strongest fit down.
2. STRICT ID RULE: Every "hookId" MUST match an exact bracketed ID from the Hook Bank list above (e.g. "vh-001"). NEVER invent, alter, or guess an ID.
3. For each pick, write a crisp, specific 1-sentence "reason" (10–22 words) explaining WHY this hook pattern fits THIS creator's subject/proof/goal, Creator DNA, or reference beat structure.
4. Prefer diverse psychology angles across the top picks (avoid repeating the exact same formula 5 times).
5. ZERO taboo words${tabooWords.length > 0 ? ` (Banned: ${tabooWords.join(', ')})` : ''}.

Return ONLY valid JSON (no markdown fences, no commentary):
{
  "matches": [
    { "hookId": "exact_id_from_list", "reason": "Specific 1-sentence reason this hook fits the topic, DNA, and reference structure.", "fitScore": 95 }
  ]
}`;

  const callAi = deps.callStructuredAiFn || defaultCallStructuredRankAi;

  try {
    const rawResult = await callAi({
      task: 'hook-rank',
      prompt,
      reasoningOverride: 'low',
      maxOutputTokens: 650,
      timeoutMs: HOOK_BANK_RANK_TIMEOUT_MS,
    });

    const rawMatches = Array.isArray(rawResult.matches)
      ? rawResult.matches
      : Array.isArray(rawResult.recommendations)
        ? rawResult.recommendations
        : Array.isArray(rawResult.hooks)
          ? rawResult.hooks
          : [];

    const validated = validateAndFilterRankedMatches(
      rawMatches,
      validHooksById,
      maxResults,
      tabooWords
    );

    if (validated.length > 0) {
      return {
        ok: true,
        matches: validated,
        usedFallback: false,
        hasSubjectContext,
        evaluatedCount: hooks.length,
        promptCandidateCount: promptHooks.length,
      };
    }

    // AI returned 0 valid hook IDs -> fall back cleanly to deterministic matcher with explicit warning
    const fallbackMatches = scoreAndRankHookBankDeterministic({
      hooks,
      subject,
      videoGoal,
      personalProof,
      currentHookDraft,
      referenceSummary: refSummary,
      primaryNiche,
      toneOfVoice,
      maxResults,
    });
    const fallbackReason = 'AI response contained zero valid Hook Bank IDs';
    console.warn(`[hookBankRankService] Falling back to deterministic ranking: ${fallbackReason}`);
    return {
      ok: true,
      matches: fallbackMatches,
      usedFallback: true,
      hasSubjectContext,
      evaluatedCount: hooks.length,
      promptCandidateCount: promptHooks.length,
      warning: fallbackReason,
      fallbackReason,
      notice: 'Matched locally by topic & hook psychology — click Re-rank to retry AI ranking.',
    };
  } catch (err) {
    const fallbackMatches = scoreAndRankHookBankDeterministic({
      hooks,
      subject,
      videoGoal,
      personalProof,
      currentHookDraft,
      referenceSummary: refSummary,
      primaryNiche,
      toneOfVoice,
      maxResults,
    });
    const shortErr =
      err instanceof Error && err.message.trim()
        ? err.message.trim().slice(0, 120)
        : 'AI ranking unavailable';
    console.warn(`[hookBankRankService] AI ranking failed, using deterministic fallback: ${shortErr}`);
    return {
      ok: true,
      matches: fallbackMatches,
      usedFallback: true,
      hasSubjectContext,
      evaluatedCount: hooks.length,
      promptCandidateCount: promptHooks.length,
      warning: `AI hook ranking failed (${shortErr}); showing deterministic fallback matches.`,
      fallbackReason: shortErr,
      notice: `Showing smart keyword & psychology matches (${shortErr}).`,
    };
  }
}
