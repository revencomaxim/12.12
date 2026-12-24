import { Type } from '@google/genai';
import { createRoutedGenAIClient } from './aiRouter.ts';
import { safeFetchPublicUrl } from '../utils/ssrfGuard.ts';
import { isAllowedMediaSourceHost } from './r2Media.ts';
import {
  ALL_REFERENCE_VIDEO_FORMATS,
  buildCreatorNervousSystemContext,
  formatNervousSystemPrompt,
  sanitizeInspirationAnalysisResult,
  type CreatorNervousSystemContext,
  type InspirationAnalysisResult,
  type InspirationReelInput,
} from '../utils/creatorNervousSystem.ts';
import { buildAiLanguageDirective } from '../../server/requestLanguage.ts';
import type { UiLanguage } from '../i18n/supportedLanguages.ts';

const MAX_THUMBNAIL_BYTES = 4 * 1024 * 1024;
const ANALYZER_MODEL = 'gemini-4-hydrogen';

async function fetchSafeThumbnailInlinePart(
  rawUrl?: string
): Promise<{ inlineData: { mimeType: string; data: string } } | null> {
  if (!rawUrl || typeof rawUrl !== 'string') return null;
  const trimmed = rawUrl.trim();
  if (!/^https:\/\//i.test(trimmed)) return null;

  try {
    const parsed = new URL(trimmed);
    if (!isAllowedMediaSourceHost(parsed.hostname)) {
      return null;
    }

    const { response } = await safeFetchPublicUrl(trimmed, {
      allowedHostCheck: isAllowedMediaSourceHost,
      maxRedirects: 4,
      timeoutMs: 6000,
      headers: {
        Accept: 'image/jpeg,image/png,image/webp,image/*;q=0.8',
      },
    });
    if (!response.ok) return null;

    const contentType = String(response.headers.get('content-type') || '').split(';')[0].trim().toLowerCase();
    if (!contentType.startsWith('image/')) return null;

    const declaredLength = Number(response.headers.get('content-length') || 0);
    if (declaredLength > MAX_THUMBNAIL_BYTES) return null;

    const arrayBuf = await response.arrayBuffer();
    if (arrayBuf.byteLength === 0 || arrayBuf.byteLength > MAX_THUMBNAIL_BYTES) return null;

    return {
      inlineData: {
        mimeType: contentType,
        data: Buffer.from(arrayBuf).toString('base64'),
      },
    };
  } catch {
    return null;
  }
}

export function normalizeCreatorDnaInput(raw: unknown): CreatorNervousSystemContext {
  if (raw && typeof raw === 'object') {
    const obj = raw as Record<string, unknown>;
    if (typeof obj.brandName === 'string' && Array.isArray(obj.missingBusinessFields)) {
      const missingFields = obj.missingBusinessFields.filter(
        (f): f is CreatorNervousSystemContext['missingBusinessFields'][number] =>
          f === 'businessSummary' ||
          f === 'offer' ||
          f === 'niche' ||
          f === 'targetAudience' ||
          f === 'voiceAndTone'
      );
      return {
        brandName: String(obj.brandName || 'Creator Studio').slice(0, 80),
        creatorHandle: typeof obj.creatorHandle === 'string' ? obj.creatorHandle.slice(0, 60) : '',
        businessSummary: typeof obj.businessSummary === 'string' ? obj.businessSummary.slice(0, 400) : '',
        offer: typeof obj.offer === 'string' ? obj.offer.slice(0, 300) : '',
        niche: typeof obj.niche === 'string' ? obj.niche.slice(0, 160) : '',
        targetAudience: typeof obj.targetAudience === 'string' ? obj.targetAudience.slice(0, 280) : '',
        voiceAndTone: typeof obj.voiceAndTone === 'string' ? obj.voiceAndTone.slice(0, 340) : '',
        contentPillars: Array.isArray(obj.contentPillars)
          ? obj.contentPillars.filter((x): x is string => typeof x === 'string').map((s) => s.slice(0, 80)).slice(0, 6)
          : [],
        channelPulseHighlights: Array.isArray(obj.channelPulseHighlights)
          ? obj.channelPulseHighlights.filter((x): x is string => typeof x === 'string').map((s) => s.slice(0, 140)).slice(0, 4)
          : [],
        missingBusinessFields: missingFields,
      };
    }
    return buildCreatorNervousSystemContext(raw as never, null, null);
  }
  return buildCreatorNervousSystemContext(null, null, null);
}

export async function analyzeInspirationReel(params: {
  reel: InspirationReelInput;
  creatorDna?: unknown;
  uiLanguage?: UiLanguage;
  contentLanguage?: string;
}): Promise<InspirationAnalysisResult> {
  const dnaCtx = normalizeCreatorDnaInput(params.creatorDna);
  const { reel } = params;
  const languageDirective = buildAiLanguageDirective({
    uiLanguage: params.uiLanguage ?? 'en',
    contentLanguage: params.contentLanguage,
    scope: 'chat_and_coaching',
  });

  const thumbnailCandidate =
    (reel.remoteThumbnailUrl && /^https:\/\//i.test(reel.remoteThumbnailUrl)
      ? reel.remoteThumbnailUrl
      : '') ||
    (reel.thumbnailUrl && /^https:\/\//i.test(reel.thumbnailUrl) ? reel.thumbnailUrl : '');

  const imagePart = await fetchSafeThumbnailInlinePart(thumbnailCandidate);

  const reelFacts = [
    `Reference Title: ${(reel.title || 'Untitled Reel').slice(0, 200)}`,
    `Creator Handle: ${reel.creatorHandle ? `@${reel.creatorHandle.replace(/^@/, '')}` : 'Unknown'}`,
    typeof reel.views === 'number' && reel.views > 0 ? `Views: ${reel.views.toLocaleString()}` : '',
    typeof reel.likes === 'number' && reel.likes > 0 ? `Likes: ${reel.likes.toLocaleString()}` : '',
    typeof reel.outlierScore === 'number' && reel.outlierScore > 0
      ? `Outlier Score: ${reel.outlierScore.toFixed(1)}x`
      : '',
    reel.caption ? `Caption:\n${reel.caption.slice(0, 1600)}` : 'Caption: (none)',
    reel.transcript
      ? `Spoken Transcript:\n${reel.transcript.slice(0, 2400)}`
      : 'Spoken Transcript: (NONE — pay close attention to whether this is a silent text-overlay, split-screen, or cinematic B-roll Reel!)',
    reel.beatSheet ? `Existing Beat Sheet / Breakdown:\n${reel.beatSheet.slice(0, 1400)}` : '',
    imagePart ? 'Visual Thumbnail Attached: Inspect the frame carefully for split-screen dual layouts, on-screen text overlays, POV/cinematic B-roll, screen demos, or talking-head framing.' : '',
  ]
    .filter(Boolean)
    .join('\n');

  const dnaBlock = formatNervousSystemPrompt(dnaCtx);

  const prompt = `You are a sharp, empathetic short-form video strategist and creative partner inside YouTuMax AI Agent.
Analyze the reference Instagram Reel below AND connect it to the creator's DNA & business.

CRITICAL FORMAT DETECTION RULES:
1. Identify the video's TRUE visual/content format from ONLY these enum values:
   - "talking_head": Creator speaks directly to camera (spoken transcript present or direct-to-camera monologue).
   - "silent_text_overlay": Silent / music-only B-roll or lifestyle/action clip with punchy on-screen text overlays and NO spoken talking-head monologue.
   - "split_screen_dual_scene": Side-by-side or top/bottom dual-version split-screen (e.g., Version A vs Version B, Expectation vs Reality, Beginner vs Pro, Left vs Right scene).
   - "cinematic_pov_broll": Cinematic POV, aesthetic visual storytelling, moody framing/lighting cuts with concise emotional text or minimal VO.
   - "tutorial_screen_demo": Step-by-step tutorial, software/screen walkthrough, or hands-on physical demo.
   - "skit_dialogue": Multi-character skit or scripted back-and-forth dialogue.
2. NEVER assume talking_head if there is no spoken transcript or if the thumbnail/caption shows a split-screen, text-overlay B-roll, or visual POV!
3. For "split_screen_dual_scene", your visualAndSceneStructure MUST explicitly describe Left Screen (Scene A) vs. Right Screen (Scene B) mechanics and synchronized text overlays.
4. For "silent_text_overlay", set hasSpokenDialogue=false and detail shot cadence, on-screen text timing, and audio/beat sync.
5. Write an encouraging, punchy, scannable "interviewPrompt" that the AI Agent will immediately post in chat:
   - Summarize in 2-3 crisp bullets WHY the reference worked and its exact detected format.
   - Briefly connect it to the creator's business/niche/offer from their Creator DNA.
   - Invite the creator to drop their raw, messy, unfiltered thoughts ("don't worry about wording or structure — just brain-dump your angle, story, or offer idea").
   - If Missing DNA Fields are listed (${dnaCtx.missingBusinessFields.length > 0 ? dnaCtx.missingBusinessFields.join(', ') : 'none'}), gently include 1–2 quick optional questions about their business/offer/audience so you can tailor it and save it to their Creator DNA.
   - NEVER use the word "Copilot". Always act as their AI Agent partner.

LANGUAGE RULE:
${languageDirective}

REFERENCE REEL DATA:
${reelFacts}

${dnaBlock}`;

  try {
    const ai = createRoutedGenAIClient('board-synthesis');
    const contents = imagePart
      ? [{ role: 'user' as const, parts: [imagePart, { text: prompt }] }]
      : prompt;

    const response = await ai.models.generateContent({
      model: ANALYZER_MODEL,
      contents,
      config: {
        responseMimeType: 'application/json',
        responseSchema: {
          type: Type.OBJECT,
          properties: {
            detectedFormat: {
              type: Type.STRING,
              enum: ALL_REFERENCE_VIDEO_FORMATS,
            },
            formatLabel: { type: Type.STRING },
            hasSpokenDialogue: { type: Type.BOOLEAN },
            whyItWorked: {
              type: Type.ARRAY,
              items: { type: Type.STRING },
            },
            hookBreakdown: {
              type: Type.OBJECT,
              properties: {
                visualHook: { type: Type.STRING },
                textOrSpokenHook: { type: Type.STRING },
                whyItStopsScroll: { type: Type.STRING },
              },
              required: ['visualHook', 'textOrSpokenHook', 'whyItStopsScroll'],
            },
            visualAndSceneStructure: {
              type: Type.ARRAY,
              items: { type: Type.STRING },
            },
            ctaAndPayoff: { type: Type.STRING },
            dnaConnectionAngle: { type: Type.STRING },
            interviewPrompt: { type: Type.STRING },
          },
          required: [
            'detectedFormat',
            'formatLabel',
            'hasSpokenDialogue',
            'whyItWorked',
            'hookBreakdown',
            'visualAndSceneStructure',
            'ctaAndPayoff',
            'dnaConnectionAngle',
            'interviewPrompt',
          ],
        },
      },
    });

    const rawText = (response.text || '').trim();
    const parsed = rawText ? JSON.parse(rawText) : {};
    return sanitizeInspirationAnalysisResult(parsed, reel, dnaCtx);
  } catch (err) {
    console.error('[studio/analyze-inspiration] Gemini analysis failed:', err);
    throw err;
  }
}
