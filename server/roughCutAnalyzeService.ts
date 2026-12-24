import { Type } from '@google/genai';
import {
  TIER_2_CREATIVE_MODEL,
  executeRoutedGenerateContent,
  stripMarkdownCodeFences,
  type ExecuteRoutedGenerateContentOptions,
} from '../src/services/aiRouter.ts';
import { stripMarkdownPlainText } from '../src/utils/markdownDisplay.ts';
import { buildAiLanguageDirective } from './requestLanguage.ts';
import type { UiLanguage } from '../src/i18n/supportedLanguages.ts';

export const ROUGH_CUT_ALIGN_TIMEOUT_MS = 35_000;
/** Base64 ceiling matching <= 15 MB HTTP payload budget for extracted 16kHz/12kHz mono WAV */
export const MAX_ROUGH_CUT_AUDIO_BASE64_BYTES = 15 * 1024 * 1024;

export interface RoughCutBeatInput {
  index: number;
  label: string;
  spokenText: string;
}

export interface RoughCutExistingSilence {
  startSec: number;
  endSec: number;
}

export type RoughCutAiSegmentKind = 'keep' | 'retake' | 'filler';

export interface RoughCutAiSegment {
  startSec: number;
  endSec: number;
  text: string;
  kind: RoughCutAiSegmentKind;
  matchedBeatIndex?: number;
  reason?: string;
}

export interface AnalyzeRoughCutParams {
  audioBase64: string;
  mimeType: string;
  durationSec: number;
  scriptTitle: string;
  beats: RoughCutBeatInput[];
  existingSilences?: RoughCutExistingSilence[];
  uiLanguage?: UiLanguage | string;
  contentLanguage?: string;
}

export interface RoughCutCaptionWord {
  word: string;
  startSec: number;
  endSec: number;
}

export interface RoughCutCaptionCue {
  id: string;
  startSec: number;
  endSec: number;
  text: string;
  words?: RoughCutCaptionWord[];
}

export interface AnalyzeRoughCutResult {
  ok: boolean;
  segments: RoughCutAiSegment[];
  captionCues?: RoughCutCaptionCue[];
  bestTakeSummary: string;
  missingBeats: number[];
  modelUsed?: string;
  error?: string;
  fallbackToLocalSilence?: boolean;
}

export interface AnalyzeRoughCutDeps {
  invokeModelFn?: ExecuteRoutedGenerateContentOptions['invokeModelFn'];
  timeoutMs?: number;
  provider?: 'vertex_ai' | 'ai_studio';
}

function cleanText(raw: unknown, maxLen = 320): string {
  if (typeof raw !== 'string') return '';
  return stripMarkdownPlainText(raw).replace(/\s+/g, ' ').trim().slice(0, maxLen);
}

function clampTime(val: unknown, maxSec: number): number {
  const num = Number(val);
  if (!Number.isFinite(num)) return 0;
  return Math.round(Math.max(0, Math.min(maxSec, num)) * 1000) / 1000;
}

function normalizeAiSegmentKind(raw: unknown): RoughCutAiSegmentKind {
  const norm = String(raw || '').trim().toLowerCase();
  if (norm === 'retake') return 'retake';
  if (norm === 'filler') return 'filler';
  return 'keep';
}

function extractTextFromRoutedResponse(response: any): string {
  if (!response) return '';
  if (typeof response.text === 'string') return response.text;
  if (typeof response.text === 'function') {
    try {
      return String(response.text() || '');
    } catch {
      return '';
    }
  }
  const partText = response.candidates?.[0]?.content?.parts
    ?.map((p: any) => (typeof p?.text === 'string' ? p.text : ''))
    .join('');
  return typeof partText === 'string' ? partText : '';
}

/**
 * Aligns a lightweight 16kHz/12kHz mono voice recording to active Script Studio beats
 * via Vertex AI gemini-3.8-flash (low thinking, strict 35s AbortController timeout).
 * Returns structured `fallbackToLocalSilence: true` on any AI error or timeout.
 */
export async function analyzeRoughCutAudio(
  params: AnalyzeRoughCutParams,
  deps: AnalyzeRoughCutDeps = {}
): Promise<AnalyzeRoughCutResult> {
  const cleanAudioBase64 = String(params.audioBase64 || '')
    .replace(/^data:[^;]+;base64,/, '')
    .trim();

  if (!cleanAudioBase64 || cleanAudioBase64.length < 120) {
    throw new Error('INVALID_AUDIO_PAYLOAD: Extracted mono audio is empty or too short.');
  }
  if (Buffer.byteLength(cleanAudioBase64, 'utf8') > MAX_ROUGH_CUT_AUDIO_BASE64_BYTES) {
    throw new Error('PAYLOAD_TOO_LARGE: Extracted audio exceeds 15 MB limit.');
  }

  const mimeType =
    typeof params.mimeType === 'string' && /^audio\/(wav|x-wav|mpeg|mp3|webm|ogg|mp4|aac)$/i.test(params.mimeType.trim())
      ? params.mimeType.trim().toLowerCase()
      : 'audio/wav';

  const durationSec = Math.max(
    0.5,
    Math.min(1800, Number.isFinite(params.durationSec) ? Number(params.durationSec) : 60)
  );
  const scriptTitle = cleanText(params.scriptTitle, 140) || 'Untitled Script';

  const beats = (Array.isArray(params.beats) ? params.beats : [])
    .slice(0, 24)
    .map((b, idx) => ({
      index: Number.isFinite(Number(b?.index)) ? Math.max(1, Math.round(Number(b.index))) : idx + 1,
      label: cleanText(b?.label, 80) || `Beat ${idx + 1}`,
      spokenText: cleanText(b?.spokenText, 500),
    }));

  const validBeatIndices = new Set(beats.map((b) => b.index));

  const existingSilences = (Array.isArray(params.existingSilences) ? params.existingSilences : [])
    .slice(0, 80)
    .map((s) => ({
      startSec: clampTime(s?.startSec, durationSec),
      endSec: clampTime(s?.endSec, durationSec),
    }))
    .filter((s) => s.endSec - s.startSec > 0.05);

  const beatsBlock =
    beats.length > 0
      ? beats
          .map(
            (b) =>
              `Beat ${b.index} (${b.label}): "${b.spokenText || '(no written dialogue — rely on beat context)'}"`
          )
          .join('\n')
      : 'No explicit script beats provided — transcribe cleanly, keep strongest delivery per thought, and flag false starts or repeated takes as retake.';

  const silenceHintBlock =
    existingSilences.length > 0
      ? `\nLOCAL DEAD-AIR SILENCES ALREADY DETECTED (avoid placing active speech across these gaps):\n${existingSilences
          .slice(0, 30)
          .map((s) => `- ${s.startSec.toFixed(2)}s -> ${s.endSec.toFixed(2)}s`)
          .join('\n')}`
      : '';

  const langDirective = buildAiLanguageDirective({
    uiLanguage: params.uiLanguage || 'en',
    contentLanguage: params.contentLanguage,
    scope: 'script_and_content',
  });

  const prompt = `You are a precision short-form video rough-cut editor aligning a creator's recorded voice track (total duration ${durationSec.toFixed(2)}s) against their written script.
${langDirective}
Preserve the exact spoken language of the audio in transcriptions and captionCues; write bestTakeSummary and segment reasons in the UI language.

SCRIPT TITLE: ${scriptTitle}
SCRIPT BEATS:
${beatsBlock}${silenceHintBlock}

INSTRUCTIONS:
1. Transcribe the spoken takes sequentially with accurate startSec and endSec timestamps in [0, ${durationSec.toFixed(2)}].
2. Match each spoken take to its corresponding Script Beat index (1..${Math.max(1, beats.length)}). Omit matchedBeatIndex for ad-lib chatter that doesn't match a beat.
3. CRITICAL TAKE-SELECTION RULE: If the creator stumbles, restarts a sentence, says "wait let me redo that", pauses mid-line and repeats the same Beat, mark the earlier failed/weaker attempt(s) as kind="retake" and mark ONLY the cleanest final delivery of that Beat as kind="keep".
4. Mark isolated hesitation crutches ("um", "uh", "like", "you know", false cough/throat clear) cleanly as kind="filler" with concise reason.
5. Also output compact timed captionCues for the spoken kept segments (each cue strictly 2-5 short punchy words, with startSec/endSec matching the spoken words).
6. List missingBeats (sorted beat indices from 1..${Math.max(1, beats.length)} that have zero kept/spoken coverage in the audio).
7. Return 1 crisp bestTakeSummary sentence describing what was kept vs cut.

Return strictly JSON matching the schema.`;

  const responseSchema: Record<string, unknown> = {
    type: Type.OBJECT,
    properties: {
      segments: {
        type: Type.ARRAY,
        items: {
          type: Type.OBJECT,
          properties: {
            startSec: { type: Type.NUMBER },
            endSec: { type: Type.NUMBER },
            text: { type: Type.STRING },
            kind: { type: Type.STRING, enum: ['keep', 'retake', 'filler'] },
            matchedBeatIndex: { type: Type.INTEGER },
            reason: { type: Type.STRING },
          },
          required: ['startSec', 'endSec', 'text', 'kind'],
        },
      },
      captionCues: {
        type: Type.ARRAY,
        items: {
          type: Type.OBJECT,
          properties: {
            id: { type: Type.STRING },
            startSec: { type: Type.NUMBER },
            endSec: { type: Type.NUMBER },
            text: { type: Type.STRING },
            words: {
              type: Type.ARRAY,
              items: {
                type: Type.OBJECT,
                properties: {
                  word: { type: Type.STRING },
                  startSec: { type: Type.NUMBER },
                  endSec: { type: Type.NUMBER },
                },
                required: ['word', 'startSec', 'endSec'],
              },
            },
          },
          required: ['startSec', 'endSec', 'text'],
        },
      },
      bestTakeSummary: { type: Type.STRING },
      missingBeats: {
        type: Type.ARRAY,
        items: { type: Type.INTEGER },
      },
    },
    required: ['segments', 'bestTakeSummary', 'missingBeats'],
  };

  const timeoutMs = deps.timeoutMs ?? ROUGH_CUT_ALIGN_TIMEOUT_MS;
  const controller = new AbortController();
  const timer = setTimeout(() => {
    controller.abort(new Error(`AI alignment timed out after ${Math.round(timeoutMs / 1000)}s`));
  }, timeoutMs);

  try {
    const routed = await executeRoutedGenerateContent({
      task: 'sparks',
      ...(deps.provider ? { provider: deps.provider } : {}),
      singleModelProbe: {
        model: TIER_2_CREATIVE_MODEL,
        thinkingLevel: 'low',
      },
      reasoningOverride: 'minimal',
      timeoutMs,
      signal: controller.signal,
      invokeModelFn: deps.invokeModelFn,
      params: {
        contents: {
          parts: [
            { inlineData: { mimeType, data: cleanAudioBase64 } },
            { text: prompt },
          ],
        },
        config: {
          __skipCreatorContext: true,
          responseMimeType: 'application/json',
          responseSchema,
          maxOutputTokens: 3072,
        },
      },
    });

    const rawText = extractTextFromRoutedResponse(routed.response);
    const cleanedJson = stripMarkdownCodeFences(rawText);
    if (!cleanedJson) {
      return {
        ok: false,
        segments: [],
        bestTakeSummary: '',
        missingBeats: [],
        error: 'AI returned an empty alignment response. Local silence cuts remain active.',
        fallbackToLocalSilence: true,
      };
    }

    const parsed = JSON.parse(cleanedJson) as Record<string, unknown>;
    const rawSegments = Array.isArray(parsed.segments)
      ? (parsed.segments as Array<Record<string, unknown>>)
      : [];

    const segments: RoughCutAiSegment[] = rawSegments
      .map((s) => {
        const startSec = clampTime(s?.startSec, durationSec);
        const endSec = clampTime(s?.endSec, durationSec);
        const rawBeatIdx = Number(s?.matchedBeatIndex);
        const matchedBeatIndex =
          Number.isInteger(rawBeatIdx) && (validBeatIndices.size === 0 || validBeatIndices.has(rawBeatIdx))
            ? rawBeatIdx
            : undefined;
        return {
          startSec,
          endSec: Math.max(startSec, endSec),
          text: cleanText(s?.text, 300),
          kind: normalizeAiSegmentKind(s?.kind),
          ...(matchedBeatIndex !== undefined ? { matchedBeatIndex } : {}),
          ...(cleanText(s?.reason, 120) ? { reason: cleanText(s?.reason, 120) } : {}),
        };
      })
      .filter((s) => s.endSec - s.startSec > 0.04)
      .sort((a, b) => a.startSec - b.startSec);

    const rawMissing = Array.isArray(parsed.missingBeats)
      ? parsed.missingBeats
          .map((n) => Math.round(Number(n)))
          .filter((n) => Number.isInteger(n) && (validBeatIndices.size === 0 || validBeatIndices.has(n)))
      : [];
    const missingBeats = Array.from(new Set(rawMissing)).sort((a, b) => a - b);

    const rawCues = Array.isArray(parsed.captionCues)
      ? (parsed.captionCues as Array<Record<string, unknown>>)
      : [];

    let captionCues: RoughCutCaptionCue[] = rawCues
      .slice(0, 220)
      .map((c, idx): RoughCutCaptionCue | null => {
        const startSec = clampTime(c?.startSec, durationSec);
        const endSec = Math.max(startSec, clampTime(c?.endSec, durationSec));
        const text = cleanText(c?.text, 100);
        if (!text || endSec - startSec <= 0.04) return null;
        const words = Array.isArray(c?.words)
          ? (c.words as Array<Record<string, unknown>>)
              .slice(0, 8)
              .map((w): RoughCutCaptionWord | null => {
                const word = cleanText(w?.word, 36);
                const ws = clampTime(w?.startSec, durationSec);
                const we = Math.max(ws, clampTime(w?.endSec, durationSec));
                return word && we > ws ? { word, startSec: ws, endSec: we } : null;
              })
              .filter((w): w is RoughCutCaptionWord => Boolean(w))
          : undefined;
        return {
          id: cleanText(c?.id, 36) || `ai-cue-${idx}`,
          startSec,
          endSec,
          text,
          ...(words && words.length > 0 ? { words } : {}),
        };
      })
      .filter((c): c is RoughCutCaptionCue => Boolean(c))
      .sort((a, b) => a.startSec - b.startSec);

    // Deterministic fallback 2-5 word cue chunking from kept segments if AI omitted captionCues
    if (captionCues.length === 0) {
      const synthesized: RoughCutCaptionCue[] = [];
      segments
        .filter((s) => s.kind === 'keep' && s.text.trim())
        .forEach((seg, segIdx) => {
          const words = seg.text.trim().split(/\s+/).filter(Boolean);
          if (words.length === 0) return;
          const totalDur = Math.max(0.2, seg.endSec - seg.startSec);
          const groups: string[][] = [];
          for (let i = 0; i < words.length; i += 4) {
            const chunk = words.slice(i, i + 4);
            if (chunk.length === 1 && groups.length > 0 && groups[groups.length - 1].length >= 3) {
              const moved = groups[groups.length - 1].pop()!;
              groups.push([moved, ...chunk]);
            } else if (chunk.length === 1 && groups.length > 0) {
              groups[groups.length - 1].push(chunk[0]);
            } else {
              groups.push(chunk);
            }
          }
          let cursor = 0;
          groups.forEach((gw, gi) => {
            const cs = Math.round((seg.startSec + (cursor / words.length) * totalDur) * 1000) / 1000;
            const nextCursor = cursor + gw.length;
            const ce = Math.round((seg.startSec + (nextCursor / words.length) * totalDur) * 1000) / 1000;
            const cueDur = Math.max(0.08, ce - cs);
            synthesized.push({
              id: `ai-cue-${segIdx}-${gi}`,
              startSec: cs,
              endSec: Math.max(cs + 0.08, ce),
              text: gw.join(' '),
              words: gw.map((w, wi) => ({
                word: w,
                startSec: Math.round((cs + (wi / gw.length) * cueDur) * 1000) / 1000,
                endSec: Math.round((cs + ((wi + 1) / gw.length) * cueDur) * 1000) / 1000,
              })),
            });
            cursor = nextCursor;
          });
        });
      captionCues = synthesized;
    }

    const bestTakeSummary =
      cleanText(parsed.bestTakeSummary, 240) ||
      `Aligned ${segments.filter((s) => s.kind === 'keep').length} kept takes and flagged ${
        segments.filter((s) => s.kind !== 'keep').length
      } retakes/fillers.`;

    return {
      ok: true,
      segments,
      captionCues,
      bestTakeSummary,
      missingBeats,
      modelUsed: routed.modelUsed,
    };
  } catch (err) {
    const errMsg = err instanceof Error ? err.message : String(err || '');
    const isAbort = /abort|timeout/i.test(errMsg);
    return {
      ok: false,
      segments: [],
      bestTakeSummary: '',
      missingBeats: [],
      error: isAbort
        ? 'AI take alignment timed out — local silence cuts remain ready to preview and export.'
        : 'AI take alignment is temporarily unavailable — local silence cuts remain ready to preview and export.',
      fallbackToLocalSilence: true,
    };
  } finally {
    clearTimeout(timer);
  }
}
