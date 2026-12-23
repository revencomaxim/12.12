import { Router } from 'express';
import { Type, type GoogleGenAI, type ThinkingLevel } from '@google/genai';
import {
  classifyLinkKind,
  compileCreatorAIContext,
  compileDeterministicViralInsights,
  getNichePresetMeta,
  inferNichePresetId,
  isFilmmakingNiche,
  normalizeExternalUrl,
  normalizeInstagramIdentity,
  normalizeViralVideoInsights,
  normalizeViralVideos,
  sanitizeCreatorProfilePayload,
  type CompiledAIContext,
  type CreatorAnalyzedLink,
  type CreatorProfile,
  type ViralVideoInsights,
  type ViralVideoSubmission,
} from '../utils/onboardingUtils.ts';
import {
  normalizePersonalWinnersList,
  synthesizeViralInsightsFromWinners,
} from '../utils/personalWinnersUtils.ts';
import type { SafeThinkingTier } from '../utils/aiCostOptimization.ts';
import {
  DEFAULT_MAX_HTML_BYTES,
  isSafePublicUrl,
  readResponseTextWithLimit,
  safeFetchPublicUrl,
} from '../utils/ssrfGuard.ts';
import {
  createDailyQuotaMiddleware,
  requireVerifiedUserOrGuest,
} from '../middleware/auth.ts';
import { safeStructuredCall } from '../services/aiRouter.ts';
import {
  buildAiLanguageDirective,
  getRequestUiLanguage,
  localizeServerError,
} from '../../server/requestLanguage.ts';
import type { UiLanguage } from '../i18n/supportedLanguages.ts';

interface OnboardingRouterDeps {
  getGenAIClient: () => GoogleGenAI;
  primaryModel: string;
  toSdkThinkingLevel: (model: string, tier: SafeThinkingTier) => ThinkingLevel;
}

function decodeHtmlEntities(input: string): string {
  return input
    .replace(/&amp;/gi, '&')
    .replace(/&quot;/gi, '"')
    .replace(/&#39;|&apos;/gi, "'")
    .replace(/&lt;/gi, '<')
    .replace(/&gt;/gi, '>')
    .replace(/\s+/g, ' ')
    .trim();
}

async function inspectExternalLinkSafely(rawUrl: string): Promise<CreatorAnalyzedLink> {
  const normalized = normalizeExternalUrl(rawUrl);
  const kind = classifyLinkKind(normalized);
  if (!normalized) {
    return {
      url: rawUrl,
      kind: 'other',
      status: 'fallback',
      summary: 'Invalid or unsupported URL format.',
    };
  }

  const safeUrl = await isSafePublicUrl(normalized);
  if (!safeUrl) {
    return {
      url: normalized,
      kind,
      status: 'fallback',
      summary: 'Skipped private or non-public host.',
    };
  }

  try {
    const { response: res, finalUrl } = await safeFetchPublicUrl(safeUrl.toString(), {
      method: 'GET',
      timeoutMs: 4000,
      maxRedirects: 2,
      headers: {
        'User-Agent': 'Mozilla/5.0 (compatible; YouTuMaxCreatorOS/1.0)',
        Accept: 'text/html,application/xhtml+xml;q=0.9,text/plain;q=0.8',
      },
    });

    if (!res.ok) {
      return {
        url: normalized,
        kind,
        status: 'fallback',
        title: finalUrl.hostname,
        summary: `Connected ${finalUrl.hostname} (public metadata restricted; calibrated from creator brief).`,
      };
    }

    const contentType = (res.headers.get('content-type') || '').toLowerCase();
    if (!contentType.includes('text/html') && !contentType.includes('text/plain')) {
      return {
        url: normalized,
        kind,
        status: 'fallback',
        title: finalUrl.hostname,
        summary: `Verified ${finalUrl.hostname} link.`,
      };
    }

    const rawText = (await readResponseTextWithLimit(res, Math.min(256 * 1024, DEFAULT_MAX_HTML_BYTES))).slice(0, 80_000);
    const titleMatch = rawText.match(/<title[^>]*>([\s\S]*?)<\/title>/i);
    const ogTitleMatch = rawText.match(
      /<meta[^>]+property=["']og:title["'][^>]+content=["']([^"']+)["']/i
    );
    const descMatch =
      rawText.match(/<meta[^>]+name=["']description["'][^>]+content=["']([^"']+)["']/i) ||
      rawText.match(/<meta[^>]+property=["']og:description["'][^>]+content=["']([^"']+)["']/i);
    const h1Matches = Array.from(rawText.matchAll(/<h1[^>]*>([\s\S]*?)<\/h1>/gi))
      .map((m) => decodeHtmlEntities(m[1].replace(/<[^>]+>/g, ' ')))
      .filter((s) => s.length >= 3 && s.length <= 140)
      .slice(0, 3);

    const title = decodeHtmlEntities(
      (ogTitleMatch?.[1] || titleMatch?.[1] || safeUrl.hostname).slice(0, 140)
    );
    const desc = decodeHtmlEntities((descMatch?.[1] || '').slice(0, 280));
    const signals = [title, ...h1Matches].filter(Boolean).slice(0, 4);

    if (!desc && h1Matches.length === 0 && !titleMatch) {
      return {
        url: normalized,
        kind,
        status: 'fallback',
        title: safeUrl.hostname,
        summary: `Verified ${safeUrl.hostname}; limited public text available.`,
      };
    }

    return {
      url: normalized,
      kind,
      status: 'inspected',
      title,
      summary: desc || h1Matches.join(' · ') || `Inspected ${title}`,
      signals,
    };
  } catch {
    return {
      url: normalized,
      kind,
      status: 'fallback',
      title: safeUrl.hostname,
      summary: `Registered ${safeUrl.hostname} (timed out or blocked public scraping; using creator brief).`,
    };
  }
}

export function buildOnboardingAnalyzeViralPrompt(params: {
  nicheLabel: string;
  occupationsSkills: string[];
  videosPromptBlock: string;
  uiLanguage?: UiLanguage;
  contentLanguage?: string | null;
}): string {
  const langDirective = buildAiLanguageDirective({
    uiLanguage: params.uiLanguage ?? 'en',
    contentLanguage: params.contentLanguage,
    scope: 'all_fields',
  });
  return `You are a Viral Content Strategist reverse-engineering a creator's own past top-performing videos so their workspace builds directly on what ALREADY resonated with their audience.

${langDirective}

CREATOR DOMAIN:
- Niches / Industries: ${params.nicheLabel}
${params.occupationsSkills.length > 0 ? `- Occupations & Skills: ${params.occupationsSkills.join(', ')}` : ''}

SUBMITTED TOP-PERFORMING / VIRAL VIDEOS:
${params.videosPromptBlock}

Extract actionable, concrete patterns strictly grounded in the submitted videos above (NEVER fabricate metrics or invent details not present).
Return JSON with:
- summary: 2 concise sentences explaining what specifically drove outsized reach/engagement across these winners.
- provenHooks: 2–4 specific hook structures or exact opening patterns extracted from these winners.
- pacingPatterns: 2–4 pacing, format, or storytelling rhythm rules that made them hold retention.
- winningTopics: 2–4 core subject pillars or angles their audience clearly craves.
- audienceTriggers: 2–4 psychological triggers (curiosity, myth-busting, proof, debate, save utility) activated by these posts.
- repeatableFormula: 1 crisp sentence summarizing the repeatable blueprint to scale next.`;
}

export function buildOnboardingSynthesizePrompt(params: {
  baseProfile: CreatorProfile;
  presetLabel: string;
  selectedNichesList: string[];
  occupationsList: string[];
  businessModelsList: string[];
  brandVoicesList: string[];
  includesFilmmaking: boolean;
  viralBlock: string;
  linksBlock: string;
  uiLanguage?: UiLanguage;
  contentLanguage?: string | null;
}): string {
  const {
    baseProfile,
    presetLabel,
    selectedNichesList,
    occupationsList,
    businessModelsList,
    brandVoicesList,
    includesFilmmaking,
    viralBlock,
    linksBlock,
  } = params;
  const langDirective = buildAiLanguageDirective({
    uiLanguage: params.uiLanguage ?? 'en',
    contentLanguage: params.contentLanguage,
    scope: 'all_fields',
  });

  return `You are a Principal Brand & Content Strategist synthesizing a deep, nuanced Creator Operating Profile.
Go FAR beyond keyword stuffing: thoughtfully synthesize HOW this creator's multiple niches, occupations/skills, brand voices, business models, goals, and past viral winners reinforce each other naturally.

${langDirective}

CREATOR MULTI-DIMENSIONAL PROFILE:
- Instagram Handle: ${baseProfile.instagramHandle || '(not provided yet)'}
- Combined Niches / Industries: ${selectedNichesList.join(' + ')} (Primary category: ${presetLabel})
- Occupations & Skill Stack: ${occupationsList.length > 0 ? occupationsList.join(' + ') : '(not specified — do NOT invent any job title or credential)'}
- Business Models: ${businessModelsList.join(' + ')}
- Brand Voices & Tone Blend: ${brandVoicesList.length > 0 ? brandVoicesList.join(' + ') : '(not specified — stay warm, clear, and domain-authentic)'}
- Speaking & Writing Cadence: ${baseProfile.brandVoiceStyle.speakingCadence || '(not specified — keep pacing natural to the niche)'}
- Primary Growth Objective: ${baseProfile.aiContext.primaryGoalLabel}
- Target Milestone: ${baseProfile.targetFollowersMilestone}
- Weekly Publishing Cadence: ${baseProfile.weeklyCadence}
- Target Audience: ${baseProfile.brandVoiceStyle.targetAudience || '(not specified — infer gently from the niche only)'}
- Core Offer / Monetization: ${baseProfile.brandVoiceStyle.coreOffer || '(not specified — do NOT invent agency retainers, courses, or paid offers)'}
- Current #1 Content Bottleneck: ${baseProfile.aiContext.bottleneckLabel}
${
  baseProfile.brandVoiceStyle.writingSample
    ? `- Creator Writing / Script Sample:\n"""${baseProfile.brandVoiceStyle.writingSample.slice(0, 700)}"""`
    : ''
}

${viralBlock}

INSPECTED LINKS & SIGNALS:
${linksBlock}

CRITICAL SYNTHESIS & STRICT GROUNDING RULES:
1. STRICT FACTUAL GROUNDING: Base EVERY sentence strictly on the user-provided niche, skills, audience, offer, tone, and constraints above. NEVER invent biographical details, job titles, or credentials (e.g., never call someone an "elementary educator", "former agency owner", or "coach" unless they explicitly entered it). NEVER fabricate unsupported statistical claims or dramatic percentages (e.g., "cutting lifespan in half", "92% fail") unless the user provided that exact stat.
2. TONE FIDELITY: Match ONLY the user's selected brand voices. Do NOT default to "contrarian", "sharp", or aggressive debate framing unless the user explicitly selected a contrarian tone.
3. Write a cohesive \`strategicBlendNarrative\` (2–3 natural sentences) explaining how their unique intersection of niches, skills, and voices creates a natural content edge—never awkwardly listing keywords and never fabricating unprovided offers.
4. Every word, hook angle, visual idea, and retention rule MUST be 100% native to "${selectedNichesList.join(' + ')}".
5. ${
    !includesFilmmaking
      ? 'STRICTLY FORBIDDEN: Never mention camera shutter speed, 24fps/60fps, DaVinci Resolve, lighting kits, or gym filmmaking because filmmaking is NOT one of the creator’s selected industries.'
      : 'Filmmaking IS part of this creator’s identity: blend practical visual craft naturally with their other selected industries and skills.'
  }
6. If proven viral patterns are provided above, build the 3 \`viralHookAngles\` directly on top of those proven audience triggers and hooks!
7. Zero robotic AI buzzwords ("unlock", "elevate", "game-changer", "delve", "tapestry").`;
}

async function analyzeViralWinnersWithAI(
  deps: OnboardingRouterDeps,
  videos: ViralVideoSubmission[],
  nicheLabel: string,
  occupationsSkills: string[],
  uiLanguage: UiLanguage = 'en'
): Promise<{ insights: ViralVideoInsights | null; usedGemini: boolean }> {
  if (!videos || videos.length === 0) {
    return { insights: null, usedGemini: false };
  }

  // Optionally inspect public metadata for any submitted video links
  const linkPreviews = await Promise.all(
    videos.slice(0, 4).map(async (v) => {
      if (!v.url) return null;
      return inspectExternalLinkSafely(v.url);
    })
  );

  const videosPromptBlock = videos
    .slice(0, 5)
    .map((v, idx) => {
      const preview = linkPreviews[idx];
      return [
        `WINNER #${idx + 1}: "${v.title}"`,
        v.url ? `URL: ${v.url}` : '',
        preview?.status === 'inspected' && preview.summary
          ? `Inspected Page Metadata: ${preview.title || ''} — ${preview.summary}`
          : '',
        v.viewsLabel ? `Reported Performance / Views: ${v.viewsLabel}` : '',
        v.format ? `Format: ${v.format}` : '',
        v.engagementNotes ? `Why it worked / Engagement notes: ${v.engagementNotes}` : '',
        v.scriptOrNotes ? `Script / Transcript / Notes:\n"""${v.scriptOrNotes.slice(0, 900)}"""` : '',
      ]
        .filter(Boolean)
        .join('\n');
    })
    .join('\n\n');

  const deterministicFallback = compileDeterministicViralInsights(videos, nicheLabel);

  try {
    const prompt = buildOnboardingAnalyzeViralPrompt({
      nicheLabel,
      occupationsSkills,
      videosPromptBlock,
      uiLanguage,
    });

    const viralSchema: Record<string, unknown> = {
      type: Type.OBJECT,
      properties: {
        summary: { type: Type.STRING },
        provenHooks: { type: Type.ARRAY, items: { type: Type.STRING } },
        pacingPatterns: { type: Type.ARRAY, items: { type: Type.STRING } },
        winningTopics: { type: Type.ARRAY, items: { type: Type.STRING } },
        audienceTriggers: { type: Type.ARRAY, items: { type: Type.STRING } },
        repeatableFormula: { type: Type.STRING },
      },
      required: [
        'summary',
        'provenHooks',
        'pacingPatterns',
        'winningTopics',
        'audienceTriggers',
        'repeatableFormula',
      ],
    };

    const safeRes = await safeStructuredCall<Record<string, unknown>>({
      task: 'onboarding-viral',
      contents: prompt,
      responseSchema: viralSchema,
      skipCreatorContext: true,
      validate: (parsed) => {
        const obj = parsed as Record<string, unknown>;
        if (!obj || typeof obj !== 'object' || Array.isArray(obj)) {
          return { ok: false, errors: ['Viral analysis payload must be a JSON object.'] };
        }
        if (typeof obj.summary !== 'string' || !obj.summary.trim()) {
          return { ok: false, errors: ['Missing required summary string.'] };
        }
        return { ok: true };
      },
      buildFallback: () => deterministicFallback as unknown as Record<string, unknown>,
    });

    if (!safeRes.usedFallback) {
      const normalized = normalizeViralVideoInsights({
        ...safeRes.data,
        analyzedAt: new Date().toISOString(),
      });
      if (normalized) {
        return { insights: normalized, usedGemini: true };
      }
    }
  } catch (err) {
    console.warn('analyzeViralWinnersWithAI fell back to deterministic extraction:', err);
  }

  return {
    insights: deterministicFallback,
    usedGemini: false,
  };
}

export function createOnboardingRouter(deps: OnboardingRouterDeps) {
  const router = Router();
  const aiQuotaGuard = createDailyQuotaMiddleware('ai');

  router.post('/analyze-viral', requireVerifiedUserOrGuest, aiQuotaGuard, async (req, res) => {
    const uiLang = getRequestUiLanguage(req);
    try {
      const body = (req.body ?? {}) as Record<string, unknown>;
      const videos = normalizeViralVideos(body.viralVideos);
      if (videos.length === 0) {
        return res.status(400).json(
          localizeServerError(
            'INVALID_INPUT',
            uiLang,
            'Add at least one top-performing video (title, link, script, or notes) to analyze.'
          )
        );
      }
      const nicheLabel =
        typeof body.niche === 'string' && body.niche.trim()
          ? body.niche.trim().slice(0, 180)
          : 'your niche';
      const skills = Array.isArray(body.occupationsSkills)
        ? body.occupationsSkills.filter((s): s is string => typeof s === 'string').slice(0, 8)
        : [];

      const { insights, usedGemini } = await analyzeViralWinnersWithAI(
        deps,
        videos,
        nicheLabel,
        skills,
        uiLang
      );

      return res.json({
        ok: true,
        usedGemini,
        viralVideos: videos,
        viralVideoInsights: insights,
      });
    } catch (err) {
      console.error('onboarding/analyze-viral error:', err);
      return res.status(500).json(
        localizeServerError(
          'ONBOARDING_WINNER_ANALYZE_FAILED',
          uiLang,
          'Could not analyze your top-performing videos right now. Please try again.'
        )
      );
    }
  });

  router.post('/synthesize', requireVerifiedUserOrGuest, aiQuotaGuard, async (req, res) => {
    const uiLang = getRequestUiLanguage(req);
    try {
      const body = (req.body ?? {}) as Record<string, unknown>;
      const rawHandle = typeof body.instagramHandle === 'string' ? body.instagramHandle : '';
      const rawUrl = typeof body.instagramUrl === 'string' ? body.instagramUrl : '';
      const ig = normalizeInstagramIdentity(rawHandle || rawUrl);

      const rawLinks: string[] = [];
      if (ig.url) rawLinks.push(ig.url);
      if (Array.isArray(body.referenceLinks)) {
        for (const item of body.referenceLinks.slice(0, 4)) {
          if (typeof item === 'string' && item.trim()) {
            const norm = normalizeExternalUrl(item);
            if (norm && !rawLinks.includes(norm)) {
              rawLinks.push(norm);
            }
          }
        }
      }

      const inspectedLinks = await Promise.all(
        rawLinks.slice(0, 5).map((url) => inspectExternalLinkSafely(url))
      );

      const baseProfile = sanitizeCreatorProfilePayload({
        ...body,
        instagramHandle: ig.handle,
        instagramUrl: ig.url,
        analyzedLinks: inspectedLinks,
      });

      // Run viral video extraction pass if user submitted top videos and hasn't already analyzed them
      const submittedProvenWinners = normalizePersonalWinnersList(
        body.provenWinners ?? baseProfile.provenWinners,
        8
      );
      let resolvedViralInsights: ViralVideoInsights | null =
        baseProfile.viralVideoInsights ||
        (submittedProvenWinners.length > 0
          ? synthesizeViralInsightsFromWinners(submittedProvenWinners, baseProfile.niche)
          : null);
      const submittedViralVideos = baseProfile.viralVideos || [];
      const alreadyHasAiInsights = Boolean(
        body.viralVideoInsights &&
          typeof body.viralVideoInsights === 'object' &&
          (body.viralVideoInsights as Record<string, unknown>).summary
      );
      if (submittedViralVideos.length > 0 && !alreadyHasAiInsights && submittedProvenWinners.length === 0) {
        const viralRes = await analyzeViralWinnersWithAI(
          deps,
          submittedViralVideos,
          baseProfile.niche,
          baseProfile.occupationsSkills || [],
          uiLang
        );
        if (viralRes.insights) {
          resolvedViralInsights = viralRes.insights;
        }
      }

      const preset = getNichePresetMeta(
        baseProfile.nichePresetId || inferNichePresetId(baseProfile.niche)
      );

      let synthesizedContext: CompiledAIContext = compileCreatorAIContext(
        {
          instagramHandle: baseProfile.instagramHandle,
          instagramUrl: baseProfile.instagramUrl,
          niche: baseProfile.niche,
          nichePresetId: baseProfile.nichePresetId,
          niches: baseProfile.niches,
          selectedNichePresetIds: baseProfile.selectedNichePresetIds,
          customNiches: baseProfile.customNiches,
          occupationsSkills: baseProfile.occupationsSkills,
          businessType: baseProfile.businessType,
          businessModels: baseProfile.businessModels,
          brandVoices: baseProfile.brandVoices,
          primaryGrowthObjective: baseProfile.primaryGrowthObjective,
          targetFollowersMilestone: baseProfile.targetFollowersMilestone,
          weeklyCadence: baseProfile.weeklyCadence,
          brandVoiceStyle: baseProfile.brandVoiceStyle,
          currentBottleneck: baseProfile.currentBottleneck,
          analyzedLinks: inspectedLinks,
          viralVideos: submittedViralVideos,
          viralVideoInsights: resolvedViralInsights,
        },
        baseProfile.aiContext
      );
      let usedGemini = false;

      try {
        const linksBlock =
          inspectedLinks.length > 0
            ? inspectedLinks
                .map(
                  (l, idx) =>
                    `${idx + 1}. [${l.kind.toUpperCase()} - ${l.status}] ${l.url}${
                      l.title ? ` | Title: ${l.title}` : ''
                    }${l.summary ? ` | Signal: ${l.summary}` : ''}`
                )
                .join('\n')
            : '(No external links provided — calibrate purely from the creator answers.)';

        const selectedNichesList =
          baseProfile.niches && baseProfile.niches.length > 0
            ? baseProfile.niches
            : baseProfile.aiContext.selectedNiches || [baseProfile.niche];
        const occupationsList = baseProfile.occupationsSkills || [];
        const businessModelsList = baseProfile.businessModels || [baseProfile.aiContext.businessTypeLabel];
        const brandVoicesList =
          baseProfile.brandVoices && baseProfile.brandVoices.length > 0
            ? baseProfile.brandVoices
            : baseProfile.brandVoiceStyle.toneAttributes;

        const includesFilmmaking = isFilmmakingNiche(
          baseProfile.niche,
          baseProfile.selectedNichePresetIds || [baseProfile.nichePresetId]
        );

        const provenWinnersDetailBlock =
          submittedProvenWinners.length > 0
            ? [
                'ANALYZED PERSONAL WINNERS (DIRECT EVIDENCE FROM CREATOR TOP PERFORMERS):',
                ...submittedProvenWinners.slice(0, 4).map((w, idx) =>
                  [
                    `${idx + 1}. "${w.title}" [${w.platform} · ${w.formatSubtype} · ${w.analysisSource}]`,
                    w.views !== null ? `Views: ${w.views.toLocaleString()}` : '',
                    w.outlierScore !== null ? `Outlier: ${w.outlierScore}x` : '',
                    w.hookBreakdown.spokenLinePattern
                      ? `Hook Pattern: ${w.hookBreakdown.spokenLinePattern}`
                      : '',
                    w.whyItWorked ? `Why It Worked: ${w.whyItWorked}` : '',
                    w.repeatableFormula ? `Repeatable Formula: ${w.repeatableFormula}` : '',
                  ]
                    .filter(Boolean)
                    .join(' | ')
                ),
              ].join('\n')
            : '';

        const viralBlock =
          resolvedViralInsights || provenWinnersDetailBlock
            ? [
                provenWinnersDetailBlock,
                resolvedViralInsights
                  ? [
                      'PROVEN PAST VIRAL / TOP-PERFORMING VIDEO PATTERNS:',
                      `- Summary: ${resolvedViralInsights.summary}`,
                      `- Proven Hooks: ${resolvedViralInsights.provenHooks.join(' | ')}`,
                      `- Pacing Patterns: ${resolvedViralInsights.pacingPatterns.join(' | ')}`,
                      `- Winning Topics: ${resolvedViralInsights.winningTopics.join(' | ')}`,
                      `- Audience Triggers: ${resolvedViralInsights.audienceTriggers.join(' | ')}`,
                      `- Repeatable Formula: ${resolvedViralInsights.repeatableFormula}`,
                    ].join('\n')
                  : '',
              ]
                .filter(Boolean)
                .join('\n\n')
            : '(Creator has not submitted past viral videos yet — design fresh breakout angles from scratch.)';

        const synthesisPrompt = buildOnboardingSynthesizePrompt({
          baseProfile,
          presetLabel: preset.label,
          selectedNichesList,
          occupationsList,
          businessModelsList,
          brandVoicesList,
          includesFilmmaking,
          viralBlock,
          linksBlock,
          uiLanguage: uiLang,
        });

        const synthesisSchema: Record<string, unknown> = {
          type: Type.OBJECT,
          properties: {
            strategicBlendNarrative: { type: Type.STRING },
            positioningStatement: { type: Type.STRING },
            voiceDnaSummary: { type: Type.STRING },
            retentionRule: { type: Type.STRING },
            ctaPlaybook: { type: Type.STRING },
            visualFramingGuidance: { type: Type.STRING },
            signaturePhrases: {
              type: Type.ARRAY,
              items: { type: Type.STRING },
            },
            viralHookAngles: {
              type: Type.ARRAY,
              items: {
                type: Type.OBJECT,
                properties: {
                  id: { type: Type.STRING },
                  title: { type: Type.STRING },
                  hookLine: { type: Type.STRING },
                  whyItWorks: { type: Type.STRING },
                  visualIdea: { type: Type.STRING },
                },
                required: ['id', 'title', 'hookLine', 'whyItWorks', 'visualIdea'],
              },
            },
          },
          required: [
            'strategicBlendNarrative',
            'positioningStatement',
            'voiceDnaSummary',
            'retentionRule',
            'ctaPlaybook',
            'visualFramingGuidance',
            'signaturePhrases',
            'viralHookAngles',
          ],
        };

        const safeSynthesis = await safeStructuredCall<Partial<CompiledAIContext>>({
          task: 'onboarding-synthesis',
          contents: synthesisPrompt,
          responseSchema: synthesisSchema,
          skipCreatorContext: true,
          validate: (parsed) => {
            const obj = parsed as Record<string, unknown>;
            if (!obj || typeof obj !== 'object' || Array.isArray(obj)) {
              return { ok: false, errors: ['Synthesis payload must be a JSON object.'] };
            }
            if (typeof obj.positioningStatement !== 'string' || !obj.positioningStatement.trim()) {
              return { ok: false, errors: ['Missing required positioningStatement.'] };
            }
            return { ok: true };
          },
          buildFallback: () => ({}),
        });

        if (!safeSynthesis.usedFallback) {
          synthesizedContext = compileCreatorAIContext(
            {
              instagramHandle: baseProfile.instagramHandle,
              instagramUrl: baseProfile.instagramUrl,
              niche: baseProfile.niche,
              nichePresetId: baseProfile.nichePresetId,
              niches: baseProfile.niches,
              selectedNichePresetIds: baseProfile.selectedNichePresetIds,
              customNiches: baseProfile.customNiches,
              occupationsSkills: baseProfile.occupationsSkills,
              businessType: baseProfile.businessType,
              businessModels: baseProfile.businessModels,
              brandVoices: baseProfile.brandVoices,
              primaryGrowthObjective: baseProfile.primaryGrowthObjective,
              targetFollowersMilestone: baseProfile.targetFollowersMilestone,
              weeklyCadence: baseProfile.weeklyCadence,
              brandVoiceStyle: baseProfile.brandVoiceStyle,
              currentBottleneck: baseProfile.currentBottleneck,
              analyzedLinks: inspectedLinks,
              viralVideos: submittedViralVideos,
              viralVideoInsights: resolvedViralInsights,
            },
            safeSynthesis.data
          );
          usedGemini = true;
        }
      } catch (aiErr) {
        console.warn('Onboarding Gemini synthesis fell back to deterministic compilation:', aiErr);
      }

      const finalProfile: CreatorProfile = {
        ...baseProfile,
        analyzedLinks: inspectedLinks,
        viralVideos: submittedViralVideos,
        provenWinners: submittedProvenWinners,
        viralVideoInsights: resolvedViralInsights,
        hasViralVideos: Boolean(
          baseProfile.hasViralVideos ||
            submittedProvenWinners.length > 0 ||
            submittedViralVideos.length > 0
        ),
        aiContext: synthesizedContext,
        updatedAt: new Date().toISOString(),
      };

      return res.json({
        ok: true,
        usedGemini,
        analyzedLinks: inspectedLinks,
        viralVideoInsights: resolvedViralInsights,
        aiContext: synthesizedContext,
        profile: finalProfile,
      });
    } catch (err) {
      console.error('onboarding/synthesize error:', err);
      return res.status(500).json(
        localizeServerError(
          'ONBOARDING_SYNTHESIZE_FAILED',
          uiLang,
          'Could not synthesize creator profile. Please try again.'
        )
      );
    }
  });

  return router;
}
