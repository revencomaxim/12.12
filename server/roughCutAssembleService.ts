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

export const ROUGH_CUT_ASSEMBLE_TIMEOUT_MS = 35_000;
export const MAX_ROUGH_CUT_ASSEMBLE_PAYLOAD_BYTES = 15 * 1024 * 1024;
export const MAX_ASSEMBLE_CLIPS = 16;

export interface AssembleBeatInput {
  index: number;
  label: string;
  spokenText: string;
}

export interface AssembleClipInput {
  clipId: string;
  fileName: string;
  durationSec: number;
  role: 'auto' | 'talking_head' | 'broll';
  speechSegments: Array<{ startSec: number; endSec: number }>;
  audioBase64?: string;
  mimeType?: string;
}

export interface AssembleRoughCutParams {
  scriptTitle: string;
  beats: AssembleBeatInput[];
  clips: AssembleClipInput[];
  uiLanguage?: UiLanguage | string;
  contentLanguage?: string;
}

export interface AssembledSegmentOutput {
  clipId: string;
  startSec: number;
  endSec: number;
  kind: 'keep' | 'retake' | 'filler';
  matchedBeatIndex?: number;
  text?: string;
  reason?: string;
}

export interface AssembledBrollOverlayOutput {
  id: string;
  clipId: string;
  sourceStartSec: number;
  sourceEndSec: number;
  timelineStartSec: number;
  timelineEndSec: number;
  targetBeatIndex?: number;
  reason: string;
}

export interface AssembleRoughCutResult {
  ok: boolean;
  assembledSegments: AssembledSegmentOutput[];
  brollOverlays: AssembledBrollOverlayOutput[];
  assemblySummary: string;
  missingBeats: number[];
  modelUsed?: string;
  error?: string;
  fallbackToLocal?: boolean;
}

export interface AssembleRoughCutDeps {
  invokeModelFn?: ExecuteRoutedGenerateContentOptions['invokeModelFn'];
  timeoutMs?: number;
  provider?: 'vertex_ai' | 'ai_studio';
}

function cleanText(raw: unknown, maxLen = 280): string {
  if (typeof raw !== 'string') return '';
  return stripMarkdownPlainText(raw).replace(/\s+/g, ' ').trim().slice(0, maxLen);
}

function clampTime(val: unknown, maxSec: number): number {
  const num = Number(val);
  if (!Number.isFinite(num)) return 0;
  return Math.round(Math.max(0, Math.min(maxSec, num)) * 1000) / 1000;
}

function normalizeKind(raw: unknown): 'keep' | 'retake' | 'filler' {
  const s = String(raw || '').trim().toLowerCase();
  if (s === 'retake') return 'retake';
  if (s === 'filler') return 'filler';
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
 * Multi-clip beat-ordered rough cut assembly + B-roll cutaway placement via Vertex AI
 * `gemini-3.8-flash` (`thinkingLevel: 'low'`, strict 35s timeout, <= 15 MB payload guard).
 */
export async function assembleRoughCutClips(
  params: AssembleRoughCutParams,
  deps: AssembleRoughCutDeps = {}
): Promise<AssembleRoughCutResult> {
  const rawClips = Array.isArray(params.clips) ? params.clips : [];
  if (rawClips.length === 0) {
    throw new Error('INVALID_CLIPS_PAYLOAD: At least one clip is required.');
  }
  if (rawClips.length > MAX_ASSEMBLE_CLIPS) {
    throw new Error(`INVALID_CLIPS_PAYLOAD: Maximum ${MAX_ASSEMBLE_CLIPS} clips per assembly.`);
  }

  let totalAudioBase64Bytes = 0;
  const sanitizedClips = rawClips.map((c, idx) => {
    const clipId = cleanText(c?.clipId, 64) || `clip-${idx}`;
    const fileName = cleanText(c?.fileName, 140) || `clip-${idx + 1}.mp4`;
    const durationSec = Math.max(0.2, Math.min(1800, Number(c?.durationSec) || 10));
    const role: 'auto' | 'talking_head' | 'broll' =
      c?.role === 'broll' || c?.role === 'talking_head' ? c.role : 'auto';
    const speechSegments = (Array.isArray(c?.speechSegments) ? c.speechSegments : [])
      .slice(0, 60)
      .map((s) => ({
        startSec: clampTime(s?.startSec, durationSec),
        endSec: clampTime(s?.endSec, durationSec),
      }))
      .filter((s) => s.endSec > s.startSec);

    const cleanB64 =
      role !== 'broll' && typeof c?.audioBase64 === 'string'
        ? c.audioBase64.replace(/^data:[^;]+;base64,/, '').trim()
        : '';
    if (cleanB64) {
      totalAudioBase64Bytes += Buffer.byteLength(cleanB64, 'utf8');
    }

    const mimeType =
      typeof c?.mimeType === 'string' &&
      /^audio\/(wav|x-wav|mpeg|mp3|webm|ogg|mp4|aac)$/i.test(c.mimeType.trim())
        ? c.mimeType.trim().toLowerCase()
        : 'audio/wav';

    return {
      clipId,
      fileName,
      durationSec,
      role,
      speechSegments,
      audioBase64: cleanB64.length >= 120 ? cleanB64 : '',
      mimeType,
    };
  });

  if (totalAudioBase64Bytes > MAX_ROUGH_CUT_ASSEMBLE_PAYLOAD_BYTES) {
    throw new Error('PAYLOAD_TOO_LARGE: Combined multi-clip audio exceeds 15 MB limit.');
  }

  const clipMap = new Map(sanitizedClips.map((c) => [c.clipId, c]));
  const brollClipIds = new Set(sanitizedClips.filter((c) => c.role === 'broll').map((c) => c.clipId));
  const scriptTitle = cleanText(params.scriptTitle, 140) || 'Untitled Script';

  const beats = (Array.isArray(params.beats) ? params.beats : [])
    .slice(0, 24)
    .map((b, idx) => ({
      index: Number.isFinite(Number(b?.index)) ? Math.max(1, Math.round(Number(b.index))) : idx + 1,
      label: cleanText(b?.label, 80) || `Beat ${idx + 1}`,
      spokenText: cleanText(b?.spokenText, 500),
    }));
  const validBeatIndices = new Set(beats.map((b) => b.index));

  const beatsBlock =
    beats.length > 0
      ? beats
          .map(
            (b) =>
              `Beat ${b.index} (${b.label}): "${b.spokenText || '(no written line — match by context)'}"`
          )
          .join('\n')
      : 'No script beats provided — pick cleanest spoken takes across clips and weave optional B-roll cutaways.';

  const clipsSummaryBlock = sanitizedClips
    .map((c) => {
      const sp =
        c.speechSegments.length > 0
          ? c.speechSegments.map((s) => `${s.startSec.toFixed(2)}-${s.endSec.toFixed(2)}s`).join(', ')
          : 'none';
      return `- clipId="${c.clipId}" | file="${c.fileName}" | role=${c.role} | duration=${c.durationSec.toFixed(
        2
      )}s | speechWindows=[${sp}] | hasAttachedAudio=${Boolean(c.audioBase64)}`;
    })
    .join('\n');

  const langDirective = buildAiLanguageDirective({
    uiLanguage: params.uiLanguage || 'en',
    contentLanguage: params.contentLanguage,
    scope: 'script_and_content',
  });

  const prompt = `You are a precision short-form multi-clip editor assembling raw talking-head takes and B-roll clips into one beat-ordered sequence.
${langDirective}
Preserve the spoken language of the audio in segment text; write assemblySummary and reasons in the UI language.

SCRIPT TITLE: ${scriptTitle}
SCRIPT BEATS:
${beatsBlock}

AVAILABLE CLIPS IN POOL:
${clipsSummaryBlock}

INSTRUCTIONS:
1. Build assembledSegments ordered strictly to follow the Script Beats from Beat 1 through Beat ${Math.max(
    1,
    beats.length
  )} (using exact clipId values from AVAILABLE CLIPS IN POOL).
2. Listen to the attached voice clips (in the same order as clips with hasAttachedAudio=true) and select ONLY the cleanest, strongest take per Beat as kind="keep". Flag stumbles/restarts as kind="retake" and filler crutches as kind="filler".
3. Ensure every startSec/endSec sits strictly within [0, clip.durationSec] for that clipId.
4. If one or more clips have role="broll", suggest crisp 2.0s–4.0s brollOverlays layered over long talking-head stretches on the assembled edited timeline (timelineStartSec/timelineEndSec within the total kept speech duration, sourceStartSec/sourceEndSec within that B-roll clip's duration).
5. Return 1 crisp assemblySummary sentence and list any missingBeats indices that have zero spoken coverage.

Return strictly JSON matching the schema.`;

  const responseSchema: Record<string, unknown> = {
    type: Type.OBJECT,
    properties: {
      assembledSegments: {
        type: Type.ARRAY,
        items: {
          type: Type.OBJECT,
          properties: {
            clipId: { type: Type.STRING },
            startSec: { type: Type.NUMBER },
            endSec: { type: Type.NUMBER },
            kind: { type: Type.STRING, enum: ['keep', 'retake', 'filler'] },
            matchedBeatIndex: { type: Type.INTEGER },
            text: { type: Type.STRING },
            reason: { type: Type.STRING },
          },
          required: ['clipId', 'startSec', 'endSec', 'kind'],
        },
      },
      brollOverlays: {
        type: Type.ARRAY,
        items: {
          type: Type.OBJECT,
          properties: {
            id: { type: Type.STRING },
            clipId: { type: Type.STRING },
            sourceStartSec: { type: Type.NUMBER },
            sourceEndSec: { type: Type.NUMBER },
            timelineStartSec: { type: Type.NUMBER },
            timelineEndSec: { type: Type.NUMBER },
            targetBeatIndex: { type: Type.INTEGER },
            reason: { type: Type.STRING },
          },
          required: [
            'clipId',
            'sourceStartSec',
            'sourceEndSec',
            'timelineStartSec',
            'timelineEndSec',
            'reason',
          ],
        },
      },
      assemblySummary: { type: Type.STRING },
      missingBeats: {
        type: Type.ARRAY,
        items: { type: Type.INTEGER },
      },
    },
    required: ['assembledSegments', 'brollOverlays', 'assemblySummary', 'missingBeats'],
  };

  const parts: Array<{ inlineData?: { mimeType: string; data: string }; text?: string }> = [];
  for (const c of sanitizedClips) {
    if (c.audioBase64) {
      parts.push({ text: `Audio track for clipId="${c.clipId}" (${c.fileName}, ${c.durationSec.toFixed(2)}s):` });
      parts.push({ inlineData: { mimeType: c.mimeType, data: c.audioBase64 } });
    }
  }
  parts.push({ text: prompt });

  const timeoutMs = deps.timeoutMs ?? ROUGH_CUT_ASSEMBLE_TIMEOUT_MS;
  const controller = new AbortController();
  const timer = setTimeout(() => {
    controller.abort(new Error(`Multi-clip assembly timed out after ${Math.round(timeoutMs / 1000)}s`));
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
        contents: { parts },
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
        assembledSegments: [],
        brollOverlays: [],
        assemblySummary: '',
        missingBeats: [],
        error: 'AI returned an empty multi-clip assembly response.',
        fallbackToLocal: true,
      };
    }

    const parsed = JSON.parse(cleanedJson) as Record<string, unknown>;
    const rawSegs = Array.isArray(parsed.assembledSegments)
      ? (parsed.assembledSegments as Array<Record<string, unknown>>)
      : [];

    const assembledSegments: AssembledSegmentOutput[] = rawSegs
      .map((s): AssembledSegmentOutput | null => {
        const clipId = cleanText(s?.clipId, 64);
        const clipMeta = clipMap.get(clipId);
        if (!clipMeta) return null;
        const startSec = clampTime(s?.startSec, clipMeta.durationSec);
        const endSec = clampTime(s?.endSec, clipMeta.durationSec);
        if (endSec - startSec <= 0.05) return null;
        const rawBeat = Number(s?.matchedBeatIndex);
        const matchedBeatIndex =
          Number.isInteger(rawBeat) && (validBeatIndices.size === 0 || validBeatIndices.has(rawBeat))
            ? rawBeat
            : undefined;
        return {
          clipId,
          startSec,
          endSec,
          kind: normalizeKind(s?.kind),
          ...(matchedBeatIndex !== undefined ? { matchedBeatIndex } : {}),
          ...(cleanText(s?.text, 260) ? { text: cleanText(s?.text, 260) } : {}),
          ...(cleanText(s?.reason, 120) ? { reason: cleanText(s?.reason, 120) } : {}),
        };
      })
      .filter((s): s is AssembledSegmentOutput => Boolean(s));

    const totalKeptTimelineSec = assembledSegments
      .filter((s) => s.kind === 'keep')
      .reduce((acc, s) => acc + (s.endSec - s.startSec), 0);

    const rawBroll = Array.isArray(parsed.brollOverlays)
      ? (parsed.brollOverlays as Array<Record<string, unknown>>)
      : [];
    const brollOverlays: AssembledBrollOverlayOutput[] = rawBroll
      .slice(0, 24)
      .map((b, idx): AssembledBrollOverlayOutput | null => {
        const clipId = cleanText(b?.clipId, 64);
        const clipMeta = clipMap.get(clipId);
        if (!clipMeta || (brollClipIds.size > 0 && !brollClipIds.has(clipId))) return null;
        const srcStart = clampTime(b?.sourceStartSec, clipMeta.durationSec);
        const srcEnd = clampTime(b?.sourceEndSec, clipMeta.durationSec);
        if (srcEnd - srcStart < 0.8) return null;
        const maxTimeline = Math.max(0.5, totalKeptTimelineSec || 600);
        const tlStart = clampTime(b?.timelineStartSec, maxTimeline);
        const tlEnd = clampTime(b?.timelineEndSec, maxTimeline);
        if (tlEnd - tlStart < 0.8) return null;
        const span = Math.min(4.0, Math.min(srcEnd - srcStart, tlEnd - tlStart));
        const rawBeat = Number(b?.targetBeatIndex);
        const targetBeatIndex =
          Number.isInteger(rawBeat) && (validBeatIndices.size === 0 || validBeatIndices.has(rawBeat))
            ? rawBeat
            : undefined;
        return {
          id: cleanText(b?.id, 40) || `broll-${idx}`,
          clipId,
          sourceStartSec: srcStart,
          sourceEndSec: Math.round((srcStart + span) * 1000) / 1000,
          timelineStartSec: tlStart,
          timelineEndSec: Math.round((tlStart + span) * 1000) / 1000,
          ...(targetBeatIndex !== undefined ? { targetBeatIndex } : {}),
          reason: cleanText(b?.reason, 140) || `B-roll cutaway (${clipMeta.fileName})`,
        };
      })
      .filter((b): b is AssembledBrollOverlayOutput => Boolean(b))
      .sort((a, b) => a.timelineStartSec - b.timelineStartSec);

    const rawMissing = Array.isArray(parsed.missingBeats)
      ? parsed.missingBeats
          .map((n) => Math.round(Number(n)))
          .filter((n) => Number.isInteger(n) && (validBeatIndices.size === 0 || validBeatIndices.has(n)))
      : [];
    const missingBeats = Array.from(new Set(rawMissing)).sort((a, b) => a - b);

    const assemblySummary =
      cleanText(parsed.assemblySummary, 240) ||
      `Assembled ${assembledSegments.filter((s) => s.kind === 'keep').length} kept takes${
        brollOverlays.length > 0 ? ` and ${brollOverlays.length} B-roll cutaways` : ''
      }.`;

    return {
      ok: true,
      assembledSegments,
      brollOverlays,
      assemblySummary,
      missingBeats,
      modelUsed: routed.modelUsed,
    };
  } catch (err) {
    const errMsg = err instanceof Error ? err.message : String(err || '');
    const isAbort = /abort|timeout/i.test(errMsg);
    return {
      ok: false,
      assembledSegments: [],
      brollOverlays: [],
      assemblySummary: '',
      missingBeats: [],
      error: isAbort
        ? 'AI multi-clip assembly timed out — fell back cleanly to local sequence assembly.'
        : 'AI multi-clip assembly unavailable — fell back cleanly to local sequence assembly.',
      fallbackToLocal: true,
    };
  } finally {
    clearTimeout(timer);
  }
}
