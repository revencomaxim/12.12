import express, { type Request, type Response, type Router } from 'express';
import { Type } from '@google/genai';
import type { AiRouterTask } from '../services/aiRouter.ts';
import {
  buildAiLanguageDirective,
  buildAiLanguageFinalReminder,
  getRequestUiLanguage,
} from '../../server/requestLanguage.ts';

export interface VoiceFidelityBeatInput {
  id: string;
  section?: string;
  timeSegment?: string;
  spokenScript?: string;
  voiceover?: string;
  onScreenText?: string;
  visualCue?: string;
}

export interface VoiceFidelityBeatRewrite {
  beatId: string;
  section: string;
  before: string;
  after: string;
  reason: string;
}

export interface VoiceFidelityResponse {
  summary: string;
  voiceScoreBefore: number;
  voiceScoreAfter: number;
  clichesRemoved: string[];
  beatRewrites: VoiceFidelityBeatRewrite[];
  targetField: 'spokenScript' | 'voiceover' | 'onScreenText';
}

export interface ScriptFidelityRouterDependencies {
  generateStructuredJson: (params: {
    prompt: string;
    task: AiRouterTask;
    ecoMode?: boolean;
    responseSchema: Record<string, unknown>;
  }) => Promise<unknown>;
  formatErrorMessage: (err: unknown) => { status: number; message: string };
  resolveBrainBlock?: (req: Request, formatHint: string, goalHint: string) => Promise<{
    brainBlock: string;
    applyPolicy?: <T>(data: T) => T;
    toneOfVoice?: string;
    bannedWords?: string[];
  }>;
}

export const AI_CLICHE_PATTERNS: ReadonlyArray<{ label: string; regex: RegExp }> = [
  { label: "let's dive in", regex: /\blet['’]?s\s+dive\s+(?:right\s+)?in(?:to)?\b/gi },
  { label: 'game-changer', regex: /\bgame[- ]changer\b/gi },
  { label: 'unlock', regex: /\bunlock(?:ing)?\s+(?:the\s+)?(?:secret|potential|power)\b/gi },
  { label: 'level up', regex: /\blevel\s+up\b/gi },
  { label: 'delve into', regex: /\bdelve\s+into\b/gi },
  { label: "in today's video", regex: /\bin\s+today['’]?s\s+(?:video|reel|episode)\b/gi },
  { label: 'without further ado', regex: /\bwithout\s+further\s+ado\b/gi },
  { label: 'supercharge', regex: /\bsupercharge\b/gi },
  { label: "here's the secret", regex: /\bhere['’]?s\s+the\s+secret\b/gi },
  { label: 'at the end of the day', regex: /\bat\s+the\s+end\s+of\s+the\s+day\b/gi },
];

export function detectAiClichesInText(text: string): string[] {
  const found = new Set<string>();
  const source = String(text || '');
  for (const item of AI_CLICHE_PATTERNS) {
    item.regex.lastIndex = 0;
    if (item.regex.test(source)) {
      found.add(item.label);
    }
  }
  return Array.from(found);
}

function clampScore(value: unknown, fallback: number): number {
  const num = typeof value === 'number' ? value : Number(value);
  if (!Number.isFinite(num)) return fallback;
  return Math.max(0, Math.min(100, Math.round(num)));
}

function resolveTargetField(
  productionFormat: string,
  timeline: VoiceFidelityBeatInput[]
): 'spokenScript' | 'voiceover' | 'onScreenText' {
  if (productionFormat === 'voiceover_broll') {
    const hasVo = timeline.some((b) => Boolean(String(b.voiceover || '').trim()));
    return hasVo ? 'voiceover' : 'spokenScript';
  }
  if (productionFormat === 'text_over_broll') {
    return 'onScreenText';
  }
  const hasSpoken = timeline.some((b) => Boolean(String(b.spokenScript || '').trim()));
  if (hasSpoken) return 'spokenScript';
  const hasVo = timeline.some((b) => Boolean(String(b.voiceover || '').trim()));
  if (hasVo) return 'voiceover';
  return 'onScreenText';
}

export function createScriptFidelityRouter(deps: ScriptFidelityRouterDependencies): Router {
  const router = express.Router();

  /**
   * POST /api/scripts/voice-fidelity-pass
   * Audits spoken/voiceover lines against the creator's Voice DNA, strips robotic AI clichés,
   * and returns a reviewable before/after diff without silently overwriting the script.
   */
  router.post('/api/scripts/voice-fidelity-pass', async (req: Request, res: Response) => {
    try {
      const body = (req.body ?? {}) as Record<string, unknown>;
      const script = body.script as
        | {
            title?: string;
            subtitle?: string;
            productionFormat?: string;
            timeline?: VoiceFidelityBeatInput[];
          }
        | undefined;

      if (!script || !Array.isArray(script.timeline) || script.timeline.length === 0) {
        return res.status(400).json({
          error: 'A script with at least one timeline beat is required for Voice DNA fidelity check.',
        });
      }

      const productionFormat =
        typeof body.productionFormat === 'string' && body.productionFormat.trim()
          ? body.productionFormat.trim()
          : typeof script.productionFormat === 'string' && script.productionFormat.trim()
            ? script.productionFormat.trim()
            : 'talking_head';

      const targetField = resolveTargetField(productionFormat, script.timeline);
      const editableBeats = script.timeline
        .slice(0, 24)
        .map((beat, idx) => {
          const text =
            targetField === 'voiceover'
              ? String(beat.voiceover || beat.spokenScript || '').trim()
              : targetField === 'onScreenText'
                ? String(beat.onScreenText || '').trim()
                : String(beat.spokenScript || beat.voiceover || '').trim();
          return {
            id: String(beat.id || `beat-${idx + 1}`),
            section: String(beat.section || `Beat ${idx + 1}`).trim(),
            timeSegment: String(beat.timeSegment || '').trim(),
            text,
          };
        })
        .filter((b) => b.text.length > 0);

      if (editableBeats.length === 0) {
        return res.status(400).json({
          error: 'This script has no spoken lines or on-screen text to tune to your voice yet.',
        });
      }

      const styleDNA = (body.styleDNA ?? {}) as Record<string, unknown>;
      const voiceDna = (body.voiceDna ?? {}) as Record<string, unknown>;
      const voiceSamplesRaw = Array.isArray(body.voiceSamples)
        ? body.voiceSamples
        : Array.isArray(voiceDna.signaturePhrases)
          ? voiceDna.signaturePhrases
          : [];
      const voiceSamples = voiceSamplesRaw
        .map((s) => String(s || '').trim())
        .filter(Boolean)
        .slice(0, 8);

      const bannedFromBody = Array.isArray(body.bannedWords)
        ? body.bannedWords
        : Array.isArray(voiceDna.tabooWords)
          ? voiceDna.tabooWords
          : [];

      const brainResolved = deps.resolveBrainBlock
        ? await deps.resolveBrainBlock(
            req,
            productionFormat,
            'voice fidelity pass — strip AI cliches and sound like creator'
          )
        : { brainBlock: '' };

      const bannedWords = Array.from(
        new Set([
          ...bannedFromBody.map((w) => String(w || '').trim()).filter(Boolean),
          ...(brainResolved.bannedWords || []),
        ])
      ).slice(0, 20);

      const toneLabel =
        String(styleDNA.voiceTone || voiceDna.tone || brainResolved.toneOfVoice || '').trim() ||
        'direct, conversational, human, zero fluff';
      const cadenceLabel =
        String(voiceDna.cadence || styleDNA.sentenceStyle || '').trim() ||
        'short spoken sentences with natural contractions and punchy pauses';

      const allText = editableBeats.map((b) => b.text).join('\n');
      const detectedCliches = detectAiClichesInText(allText);

      const uiLanguage = getRequestUiLanguage(req);
      const contentLanguage =
        typeof body.contentOutputLanguage === 'string' ? body.contentOutputLanguage : undefined;
      const langDirective = buildAiLanguageDirective({
        uiLanguage,
        contentLanguage,
        scope: 'script_and_content',
      });
      const finalReminder = buildAiLanguageFinalReminder({
        uiLanguage,
        contentLanguage,
        scope: 'script_and_content',
      });

      const prompt = `${langDirective}

You are a ruthless Voice DNA Script Editor. Your ONLY job is to make this creator's script sound 100% spoken by a real human in THEIR voice — NOT written by an LLM.

${brainResolved.brainBlock ? `${brainResolved.brainBlock}\n` : ''}
CREATOR VOICE DNA:
- Tone: ${toneLabel}
- Spoken Cadence: ${cadenceLabel}
${voiceSamples.length > 0 ? `- Signature Phrases / Real Spoken Examples: ${voiceSamples.map((s) => `"${s}"`).join(' | ')}` : ''}
${bannedWords.length > 0 ? `- Strictly Banned / Taboo Words (NEVER use): ${bannedWords.join(', ')}` : ''}
${detectedCliches.length > 0 ? `- AI Clichés Already Detected to Eliminate: ${detectedCliches.join(', ')}` : ''}

STRICT RULES:
1. Preserve the core idea, structure, and approximate word count (±15%) of every beat so shoot timing stays tight.
2. Eliminate generic AI filler ("let's dive in", "game-changer", "unlock", "level up", "here's the secret", "in today's video", robotic transitions, corporate buzzwords).
3. Use natural spoken contractions ("don't", "it's", "you're") and concrete, direct phrasing the creator would actually say out loud to camera.
4. ONLY include a beat in \`beatRewrites\` if you materially improved its voice authenticity. Keep exact \`beatId\` values from the input.
5. Score \`voiceScoreBefore\` and \`voiceScoreAfter\` honestly (0-100).

SCRIPT: ${String(script.title || 'Untitled Script').trim()}
FORMAT: ${productionFormat} (editing field: ${targetField})

BEATS:
${editableBeats
  .map(
    (b) =>
      `- beatId: "${b.id}" | section: "${b.section}" | time: "${b.timeSegment}"\n  current: ${JSON.stringify(b.text)}`
  )
  .join('\n')}${finalReminder ? `\n\n${finalReminder}` : ''}`;

      const rawParsed = (await deps.generateStructuredJson({
        prompt,
        task: 'voice-dna-preview',
        ecoMode: Boolean(body.ecoMode),
        responseSchema: {
          type: Type.OBJECT,
          properties: {
            summary: { type: Type.STRING },
            voiceScoreBefore: { type: Type.NUMBER },
            voiceScoreAfter: { type: Type.NUMBER },
            clichesRemoved: {
              type: Type.ARRAY,
              items: { type: Type.STRING },
            },
            beatRewrites: {
              type: Type.ARRAY,
              items: {
                type: Type.OBJECT,
                properties: {
                  beatId: { type: Type.STRING },
                  section: { type: Type.STRING },
                  after: { type: Type.STRING },
                  reason: { type: Type.STRING },
                },
                required: ['beatId', 'after', 'reason'],
              },
            },
          },
          required: ['summary', 'voiceScoreBefore', 'voiceScoreAfter', 'clichesRemoved', 'beatRewrites'],
        },
      })) as Record<string, unknown>;

      const policyParsed = brainResolved.applyPolicy
        ? (brainResolved.applyPolicy(rawParsed) as Record<string, unknown>)
        : rawParsed;

      const beatLookup = new Map(editableBeats.map((b) => [b.id, b]));
      const rawRewrites = Array.isArray(policyParsed?.beatRewrites)
        ? (policyParsed.beatRewrites as Array<Record<string, unknown>>)
        : [];

      const cleanedRewrites: VoiceFidelityBeatRewrite[] = [];
      const seenBeatIds = new Set<string>();
      for (const item of rawRewrites) {
        const beatId = String(item?.beatId || '').trim();
        const original = beatLookup.get(beatId);
        if (!original || seenBeatIds.has(beatId)) continue;
        const afterText = String(item?.after || '').trim();
        if (!afterText || afterText === original.text) continue;
        seenBeatIds.add(beatId);
        cleanedRewrites.push({
          beatId,
          section: String(item?.section || original.section).trim() || original.section,
          before: original.text,
          after: afterText,
          reason: String(item?.reason || 'Tightened spoken phrasing to match Voice DNA.').trim(),
        });
      }

      const rawCliches = Array.isArray(policyParsed?.clichesRemoved)
        ? (policyParsed.clichesRemoved as unknown[])
            .map((c) => String(c || '').trim())
            .filter(Boolean)
        : [];
      const clichesRemoved = Array.from(new Set([...detectedCliches, ...rawCliches])).slice(0, 8);

      const voiceScoreBefore = clampScore(policyParsed?.voiceScoreBefore, detectedCliches.length > 0 ? 64 : 76);
      const voiceScoreAfter = Math.max(
        voiceScoreBefore,
        clampScore(policyParsed?.voiceScoreAfter, cleanedRewrites.length > 0 ? 91 : voiceScoreBefore)
      );

      const payload: VoiceFidelityResponse = {
        summary:
          String(policyParsed?.summary || '').trim() ||
          (cleanedRewrites.length > 0
            ? `Rewrote ${cleanedRewrites.length} beat${cleanedRewrites.length === 1 ? '' : 's'} to sound more natural and closer to your spoken Voice DNA.`
            : 'Your script already reads cleanly in your natural spoken cadence.'),
        voiceScoreBefore,
        voiceScoreAfter,
        clichesRemoved,
        beatRewrites: cleanedRewrites,
        targetField,
      };

      return res.json(payload);
    } catch (err) {
      const { status, message } = deps.formatErrorMessage(err);
      return res.status(status).json({ error: message });
    }
  });

  return router;
}
