import type { ProductionFormat, StyleDNA, TimelineBeat } from '../types/script.ts';
import {
  buildFactualPreservationPromptRules,
  countLineWords,
  DEFAULT_SHORTFORM_WPM,
} from './scriptUtils.ts';

export type RhythmBeatCategory =
  | 'Curiosity & Open Loops'
  | 'Friction, Twist & Tension'
  | 'Pivot & Explanation'
  | 'Visual Proof & Comparison'
  | 'Momentum & Escalation'
  | 'Payoff & Punchline'
  | 'Topic-Specific Micro-Beat';

export interface RhythmCategoryDefinition {
  category: Exclude<RhythmBeatCategory, 'Topic-Specific Micro-Beat'>;
  transitionSignal: string;
  phrases: readonly string[];
}

export const MAX_RHYTHM_BEAT_WORDS = 5;

export const RHYTHM_BEAT_LIBRARY: readonly RhythmCategoryDefinition[] = [
  {
    category: 'Curiosity & Open Loops',
    transitionSignal: 'setup -> reveal, claim -> curiosity hook, premise -> test',
    phrases: [
      "Let's find out.",
      'Watch what happens.',
      'Look closely at this.',
      "Here's the crazy part.",
      'Wait until you see this.',
      'Pay close attention.',
      'Check this out.',
      "Here's what changed.",
    ],
  },
  {
    category: 'Friction, Twist & Tension',
    transitionSignal: 'setup -> twist, expectation -> reality, common advice -> trap',
    phrases: [
      'But there was a problem.',
      "But there's a catch.",
      "That's the trap.",
      'And it backfired.',
      'Not even close.',
      'Wrong.',
      "Here's where people mess up.",
      "It doesn't work.",
      'Until it broke.',
    ],
  },
  {
    category: 'Pivot & Explanation',
    transitionSignal: 'problem -> solution, confusion -> clarity, mistake -> method',
    phrases: [
      "Here's why.",
      'So do this instead.',
      "Here's the fix.",
      "It's actually simple.",
      "Let's break it down.",
      "Here's the real reason.",
      'Think about it.',
      "Here's the rule.",
    ],
  },
  {
    category: 'Visual Proof & Comparison',
    transitionSignal: 'claim -> visual proof, before -> after, setting -> frame result',
    phrases: [
      'Take a look.',
      'See the difference?',
      'Look at the numbers.',
      'Now compare the two.',
      'Instant difference.',
      'Night and day.',
      'Right there.',
      'Look at the frame.',
    ],
  },
  {
    category: 'Momentum & Escalation',
    transitionSignal: 'explanation -> escalation, step 1 -> step 2, good result -> bigger unlock',
    phrases: [
      'It gets better.',
      "And that's not all.",
      'One more thing.',
      'Now watch this.',
      "Here's the secret.",
      "Don't skip this.",
      'Even better.',
    ],
  },
  {
    category: 'Payoff & Punchline',
    transitionSignal: 'demo -> payoff, tension -> resolution, technique -> final takeaway',
    phrases: [
      'See? Much better.',
      "That's it.",
      'Game changer.',
      'Zero guesswork.',
      'Every single time.',
      'Simple as that.',
      'Problem solved.',
      'That changes everything.',
    ],
  },
] as const;

export const ALL_LIBRARY_RHYTHM_PHRASES: readonly string[] = RHYTHM_BEAT_LIBRARY.flatMap(
  (group) => group.phrases
);

const LIBRARY_CATEGORY_BY_KEY = new Map<string, RhythmBeatCategory>();
for (const group of RHYTHM_BEAT_LIBRARY) {
  for (const phrase of group.phrases) {
    LIBRARY_CATEGORY_BY_KEY.set(normalizeRhythmPhraseKey(phrase), group.category);
  }
}

export interface InjectedRhythmPhrase {
  phrase: string;
  category: RhythmBeatCategory;
  transitionType?: string;
}

export interface RhythmBeatInput {
  id: string;
  timeSegment: string;
  section: string;
  spokenScript: string;
  visualCue?: string;
  onScreenText?: string;
}

export interface RhythmBeatModelOutput {
  beatId?: string;
  beatIndex?: number;
  spokenScript?: string;
  injectedPhrases?: Array<{
    phrase?: string;
    category?: string;
    transitionType?: string;
  }>;
}

export interface ValidatedRhythmBeatResult {
  beatId: string;
  spokenScript: string;
  injectedPhrases: InjectedRhythmPhrase[];
  changed: boolean;
}

export interface ValidatedRhythmPassResult {
  beats: ValidatedRhythmBeatResult[];
  totalInjected: number;
  changedBeatCount: number;
  summary: string;
}

export function normalizeRhythmPhraseKey(phrase: string): string {
  return phrase
    .toLowerCase()
    .replace(/[’‘`]/g, "'")
    .replace(/[^\p{L}\p{N}'\s]/gu, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

export function countRhythmWords(phrase: string): number {
  const cleaned = phrase.replace(/[’‘]/g, "'").trim();
  if (!cleaned) return 0;
  return cleaned.split(/\s+/).filter((token) => /[\p{L}\p{N}]/u.test(token)).length;
}

export function resolveRhythmCategory(
  phrase: string,
  claimedCategory?: string
): RhythmBeatCategory {
  const fromLibrary = LIBRARY_CATEGORY_BY_KEY.get(normalizeRhythmPhraseKey(phrase));
  if (fromLibrary) return fromLibrary;

  const trimmed = (claimedCategory || '').trim().toLowerCase();
  for (const group of RHYTHM_BEAT_LIBRARY) {
    if (group.category.toLowerCase() === trimmed) {
      return group.category;
    }
  }
  if (trimmed.includes('curiosity') || trimmed.includes('open loop')) {
    return 'Curiosity & Open Loops';
  }
  if (trimmed.includes('friction') || trimmed.includes('twist') || trimmed.includes('tension')) {
    return 'Friction, Twist & Tension';
  }
  if (trimmed.includes('pivot') || trimmed.includes('explanation')) {
    return 'Pivot & Explanation';
  }
  if (trimmed.includes('visual') || trimmed.includes('proof') || trimmed.includes('comparison')) {
    return 'Visual Proof & Comparison';
  }
  if (trimmed.includes('momentum') || trimmed.includes('escalation')) {
    return 'Momentum & Escalation';
  }
  if (trimmed.includes('payoff') || trimmed.includes('punchline')) {
    return 'Payoff & Punchline';
  }
  return 'Topic-Specific Micro-Beat';
}

export function splitIntoSentences(text: string): string[] {
  const normalized = text.replace(/\s+/g, ' ').trim();
  if (!normalized) return [];
  const matches = normalized.match(/[^.!?]+[.!?]+|[^.!?]+$/g);
  return (matches || []).map((s) => s.trim()).filter(Boolean);
}

/**
 * Checks if two short (<= 5 word) rhythm sentences appear immediately back-to-back.
 */
export function hasConsecutiveShortRhythmSentences(
  text: string,
  injectedPhraseKeys?: Set<string>
): boolean {
  const sentences = splitIntoSentences(text);
  for (let i = 0; i < sentences.length - 1; i += 1) {
    const currWords = countRhythmWords(sentences[i]);
    const nextWords = countRhythmWords(sentences[i + 1]);
    if (currWords > 0 && currWords <= MAX_RHYTHM_BEAT_WORDS && nextWords > 0 && nextWords <= MAX_RHYTHM_BEAT_WORDS) {
      if (!injectedPhraseKeys || injectedPhraseKeys.size === 0) {
        return true;
      }
      const currKey = normalizeRhythmPhraseKey(sentences[i]);
      const nextKey = normalizeRhythmPhraseKey(sentences[i + 1]);
      if (injectedPhraseKeys.has(currKey) && injectedPhraseKeys.has(nextKey)) {
        return true;
      }
    }
  }
  return false;
}

function escapeRegExp(str: string): string {
  return str.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function buildFlexiblePhraseRegex(phrase: string): RegExp {
  const trimmed = phrase.trim();
  const escaped = escapeRegExp(trimmed)
    .replace(/['’‘]/g, "['’‘]")
    .replace(/\\ /g, '\\s+');
  return new RegExp(escaped, 'i');
}

function removePhraseFromText(text: string, phrase: string): string {
  const re = buildFlexiblePhraseRegex(phrase);
  return text
    .replace(re, '')
    .replace(/\s+([,.!?;:])/g, '$1')
    .replace(/\s{2,}/g, ' ')
    .trim();
}

/**
 * Extracts numeric facts (numbers, percentages, measurements, frame rates, focal lengths, ISO, Kelvin, etc.)
 * so we never lose core technical accuracy during a rhythm rewrite.
 */
export function extractCriticalNumericTokens(text: string): string[] {
  const matches = text.match(/\b\d+(?:[.,:/-]\d+)*(?:\s?(?:%|k|K|mm|fps|Hz|s|sec|ms|dB|W|lm|stops?|px|p|bit|GB|MB))?\b/gi);
  if (!matches) return [];
  const seen = new Set<string>();
  const out: string[] = [];
  for (const m of matches) {
    const key = m.toLowerCase().replace(/\s+/g, '');
    if (!seen.has(key)) {
      seen.add(key);
      out.push(m);
    }
  }
  return out;
}

export function buildRhythmLibraryPromptBlock(): string {
  return RHYTHM_BEAT_LIBRARY.map(
    (group) =>
      `- **${group.category}** (${group.transitionSignal}):\n  ${group.phrases.map((p) => `"${p}"`).join(' · ')}`
  ).join('\n');
}

export interface BuildRhythmPassPromptParams {
  title: string;
  targetDurationSeconds?: number;
  productionFormat?: ProductionFormat;
  beats: RhythmBeatInput[];
  styleDNA?: Partial<StyleDNA> | null;
  voiceDnaWpm?: number;
}

export function buildRhythmPassSystemInstruction(): string {
  return `You are an elite short-form retention script doctor performing an **"Add Rhythm & Liveness"** spoken cadence pass.

================================================================
1. CONTEXT-FIRST ANALYSIS RULE (NON-NEGOTIABLE)
================================================================
- Before inserting ANY short rhythm beat between two lines, you MUST analyze the exact narrative relationship between Sentence A and Sentence B:
  * setup -> twist
  * problem -> solution
  * claim -> visual proof
  * explanation -> escalation
  * demo -> payoff
- Select a rhythm beat ONLY from the category that genuinely matches that transition — NEVER drop in a generic phrase just to fill space.
- Keep every inserted rhythm beat strictly **1 to 5 words max** to preserve the alternating **Long -> Short (<=5 words)** spoken cadence.
- **NEVER repeat the same rhythm phrase twice** anywhere in a single script.
- **NEVER stack two short rhythm beats back-to-back** (always surround a short rhythm beat with longer substantive lines, or place it as a crisp pivot between two fuller ideas).
- You may EITHER pick the best natural fit from the Categorized Rhythm Beat Library below OR craft a sharper, **topic-specific 2–5 word micro-beat** that fits the exact subject matter (e.g., "Kill the overhead light.", "Drop the exposure.", "Two lights. Zero clutter.") whenever that hits harder.
- Aim for natural human restraint: inject 1 rhythm beat into the beats where a true transition exists (typically 3 to 6 total across the whole script; leave a beat untouched with injectedPhrases: [] if no genuine transition needs one).

================================================================
2. CATEGORIZED RHYTHM BEAT LIBRARY
================================================================
${buildRhythmLibraryPromptBlock()}

================================================================
3. FACTUAL, TECHNICAL & WORD-COUNT PRESERVATION
================================================================
- Keep EVERY core technical fact, number, gear model, camera/lighting setting, measurement, and substantive claim 100% intact. Do NOT invent new numbers or drop existing numbers.
- Trim tiny verbal filler if needed so adding short rhythm beats keeps the total spoken word count tightly aligned with the script's target word range.
- If a beat currently has no spoken line (pure visual beat), leave spokenScript empty and injectedPhrases as [].
- Note for DaVinci Resolve edit sync: every 1–5 word rhythm beat you inject will also be flagged as a prime candidate for a subtle 112%–118% punch-in cut, so make each injected phrase punchy, clean, and exact.`;
}

export function buildRhythmPassUserPrompt(params: BuildRhythmPassPromptParams): string {
  const {
    title,
    targetDurationSeconds,
    productionFormat = 'talking_head',
    beats,
    styleDNA,
    voiceDnaWpm,
  } = params;

  const originalTotalWords = beats.reduce((sum, b) => sum + countLineWords(b.spokenScript), 0);
  const effectiveWpm =
    typeof voiceDnaWpm === 'number' && Number.isFinite(voiceDnaWpm) && voiceDnaWpm >= 90 && voiceDnaWpm <= 220
      ? Math.round(voiceDnaWpm)
      : DEFAULT_SHORTFORM_WPM;
  const targetWordFloor = Math.max(20, Math.round(originalTotalWords * 0.9));
  const targetWordCeiling = Math.max(targetWordFloor + 15, Math.round(originalTotalWords * 1.12));

  const originalCombinedText = beats.map((b) => `${b.section}: ${b.spokenScript}`).join('\n');
  const factualLockRules = buildFactualPreservationPromptRules(originalCombinedText);

  const beatsText = beats
    .map(
      (b, idx) =>
        `[Beat ${idx + 1} | beatId: "${b.id}" | ${b.timeSegment || ''} | ${b.section}]\n` +
        `Spoken: ${b.spokenScript || '(No spoken line)'}` +
        (b.visualCue ? `\nVisual: ${b.visualCue}` : '') +
        (b.onScreenText ? `\nOn-Screen Text: ${b.onScreenText}` : '')
    )
    .join('\n\n');

  const voiceStyleNote = styleDNA?.voiceTone
    ? `CREATOR VOICE TONE: ${styleDNA.voiceTone}${styleDNA.pacingFormula ? ` | PACING: ${styleDNA.pacingFormula}` : ''}`
    : 'CREATOR VOICE TONE: Direct, human, cinematic creator talking to camera — zero corporate fluff.';

  return `VIDEO TITLE: "${title || 'Untitled Script'}"
FORMAT: ${productionFormat}${targetDurationSeconds ? ` | TARGET DURATION: ~${Math.round(targetDurationSeconds)}s` : ''}
SPEAKING RATE: ~${effectiveWpm} WPM | CURRENT TOTAL SPOKEN WORDS: ${originalTotalWords} words (keep total rewritten spoken words within ${targetWordFloor}–${targetWordCeiling} words)
${voiceStyleNote}
${factualLockRules ? `\n${factualLockRules}\n` : ''}
================================================================
OUTPUT REQUIREMENTS
================================================================
Return strict JSON with:
- "summary": concise 1-sentence overview of the cadence transitions added.
- "beats": array containing EVERY beat in the exact original order (${beats.length} items), each with:
  * "beatId": exact matching beatId string
  * "beatIndex": 0-based index
  * "spokenScript": the full updated spoken text for this beat (with any newly inserted rhythm beats woven cleanly into the text)
  * "injectedPhrases": array of ONLY the newly added 1–5 word rhythm phrases in this beat (each with "phrase" verbatim as it appears in spokenScript, "category" from the 6 library categories or "Topic-Specific Micro-Beat", and "transitionType" like "setup -> twist" or "claim -> visual proof").

CURRENT SCRIPT BEATS:
${beatsText}`;
}

export function buildRhythmPassPrompt(params: BuildRhythmPassPromptParams): string {
  return `${buildRhythmPassSystemInstruction()}\n\n${buildRhythmPassUserPrompt(params)}`;
}

/**
 * Validates and cleans Gemini's rhythm-pass output:
 * - Enforces strict 1–5 word cap on every injected rhythm phrase
 * - Enforces zero duplicate injected rhythm phrases across the entire script
 * - Prevents two short <=5-word injected rhythm phrases from stacking back-to-back
 * - Verifies every reported injected phrase actually appears verbatim in the rewritten spokenScript
 * - Guards against dropping critical numeric facts from a beat
 */
export function sanitizeAndValidateRhythmPassResult(params: {
  originalBeats: RhythmBeatInput[];
  modelBeats: RhythmBeatModelOutput[];
  summary?: string;
}): ValidatedRhythmPassResult {
  const { originalBeats, modelBeats, summary } = params;
  const usedPhraseKeys = new Set<string>();
  let totalInjected = 0;
  let changedBeatCount = 0;

  const validatedBeats: ValidatedRhythmBeatResult[] = originalBeats.map((orig, idx) => {
    const origSpoken = (orig.spokenScript || '').trim();
    if (!origSpoken) {
      return {
        beatId: orig.id,
        spokenScript: orig.spokenScript || '',
        injectedPhrases: [],
        changed: false,
      };
    }

    const matched =
      modelBeats.find((b) => typeof b?.beatId === 'string' && b.beatId === orig.id) ||
      modelBeats.find((b) => Number(b?.beatIndex) === idx) ||
      modelBeats[idx];

    let candidateSpoken =
      typeof matched?.spokenScript === 'string' && matched.spokenScript.trim().length > 0
        ? matched.spokenScript.trim()
        : origSpoken;

    // Guard: if critical technical numbers were dropped from the original beat, revert that beat safely
    const origNumbers = extractCriticalNumericTokens(origSpoken);
    if (origNumbers.length > 0) {
      const normalizedCand = candidateSpoken.toLowerCase().replace(/\s+/g, '');
      const lostNumber = origNumbers.some(
        (num) => !normalizedCand.includes(num.toLowerCase().replace(/\s+/g, ''))
      );
      if (lostNumber) {
        return {
          beatId: orig.id,
          spokenScript: origSpoken,
          injectedPhrases: [],
          changed: false,
        };
      }
    }

    const rawInjected = Array.isArray(matched?.injectedPhrases) ? matched.injectedPhrases : [];
    const acceptedInjected: InjectedRhythmPhrase[] = [];
    const beatAcceptedKeys = new Set<string>();

    for (const item of rawInjected) {
      const phrase = typeof item?.phrase === 'string' ? item.phrase.trim() : '';
      if (!phrase) continue;

      const wordCount = countRhythmWords(phrase);
      if (wordCount < 1 || wordCount > MAX_RHYTHM_BEAT_WORDS) {
        continue;
      }

      const key = normalizeRhythmPhraseKey(phrase);
      if (!key) continue;

      // Never repeat the same rhythm phrase twice across the script
      if (usedPhraseKeys.has(key)) {
        // Strip the repeated phrase if it wasn't in the original line
        if (!buildFlexiblePhraseRegex(phrase).test(origSpoken)) {
          candidateSpoken = removePhraseFromText(candidateSpoken, phrase);
        }
        continue;
      }

      // Must actually appear in the rewritten spokenScript
      const phraseRegex = buildFlexiblePhraseRegex(phrase);
      const matchInText = candidateSpoken.match(phraseRegex);
      if (!matchInText) {
        continue;
      }
      const exactMatchedPhrase = matchInText[0].trim();

      // Prevent stacking two injected short rhythm phrases directly back-to-back
      const prospectiveKeys = new Set(beatAcceptedKeys);
      prospectiveKeys.add(key);
      if (
        beatAcceptedKeys.size > 0 &&
        hasConsecutiveShortRhythmSentences(candidateSpoken, prospectiveKeys)
      ) {
        if (!buildFlexiblePhraseRegex(exactMatchedPhrase).test(origSpoken)) {
          candidateSpoken = removePhraseFromText(candidateSpoken, exactMatchedPhrase);
        }
        continue;
      }

      usedPhraseKeys.add(key);
      beatAcceptedKeys.add(key);
      acceptedInjected.push({
        phrase: exactMatchedPhrase,
        category: resolveRhythmCategory(exactMatchedPhrase, item?.category),
        transitionType:
          typeof item?.transitionType === 'string' && item.transitionType.trim()
            ? item.transitionType.trim().slice(0, 60)
            : undefined,
      });
    }

    // If model didn't populate injectedPhrases but clearly inserted a library phrase that wasn't in original
    if (acceptedInjected.length === 0 && candidateSpoken !== origSpoken) {
      for (const libPhrase of ALL_LIBRARY_RHYTHM_PHRASES) {
        const key = normalizeRhythmPhraseKey(libPhrase);
        if (usedPhraseKeys.has(key)) continue;
        const re = buildFlexiblePhraseRegex(libPhrase);
        if (!re.test(origSpoken)) {
          const m = candidateSpoken.match(re);
          if (m) {
            const matchedPhrase = m[0].trim();
            usedPhraseKeys.add(key);
            acceptedInjected.push({
              phrase: matchedPhrase,
              category: resolveRhythmCategory(matchedPhrase),
            });
            break;
          }
        }
      }
    }

    // Guard against empty rewrite after duplicate stripping
    if (!candidateSpoken.trim()) {
      candidateSpoken = origSpoken;
    }

    const changed = candidateSpoken !== origSpoken;
    if (changed) changedBeatCount += 1;
    totalInjected += acceptedInjected.length;

    return {
      beatId: orig.id,
      spokenScript: candidateSpoken,
      injectedPhrases: acceptedInjected,
      changed,
    };
  });

  const cleanSummary =
    typeof summary === 'string' && summary.trim().length > 0
      ? summary.trim().slice(0, 320)
      : totalInjected > 0
        ? `Injected ${totalInjected} context-matched rhythm ${totalInjected === 1 ? 'beat' : 'beats'} across ${changedBeatCount} script ${changedBeatCount === 1 ? 'section' : 'sections'}.`
        : 'Script rhythm is already tight — no filler beats added.';

  return {
    beats: validatedBeats,
    totalInjected,
    changedBeatCount,
    summary: cleanSummary,
  };
}

/**
 * Extracts prime short (<=5 words) rhythm micro-beats from a beat's spoken text for
 * DaVinci Resolve Gravity subtle 112%-118% punch-in targeting.
 */
export function detectShortRhythmPunchInCandidates(
  spokenScript: string,
  explicitRhythmPhrases?: string[]
): string[] {
  const text = (spokenScript || '').trim();
  if (!text) return [];

  const results: string[] = [];
  const seenKeys = new Set<string>();

  const pushIfValid = (phrase: string) => {
    const trimmed = phrase.trim();
    if (!trimmed) return;
    const words = countRhythmWords(trimmed);
    if (words < 1 || words > MAX_RHYTHM_BEAT_WORDS) return;
    const key = normalizeRhythmPhraseKey(trimmed);
    if (!key || seenKeys.has(key)) return;
    const match = text.match(buildFlexiblePhraseRegex(trimmed));
    if (!match) return;
    seenKeys.add(key);
    results.push(match[0].trim());
  };

  // 1. Prioritize explicitly injected rhythm phrases stored on the beat
  if (Array.isArray(explicitRhythmPhrases)) {
    for (const p of explicitRhythmPhrases) {
      if (typeof p === 'string') pushIfValid(p);
    }
  }

  // 2. Also detect any standalone short (<=5 words) sentences in the beat
  const sentences = splitIntoSentences(text);
  for (const sentence of sentences) {
    const words = countRhythmWords(sentence);
    if (words >= 1 && words <= MAX_RHYTHM_BEAT_WORDS) {
      pushIfValid(sentence);
    }
  }

  return results.slice(0, 4);
}

export interface RhythmHighlightSegment {
  text: string;
  highlighted: boolean;
  category?: string;
}

/**
 * Splits a spoken line into normal and highlighted segments for rendering inline
 * rhythm phrase highlights inside script beat cards.
 */
export function segmentTextWithRhythmHighlights(
  text: string,
  phrases: ReadonlyArray<{ phrase: string; category?: string }>
): RhythmHighlightSegment[] {
  if (!text || phrases.length === 0) {
    return text ? [{ text, highlighted: false }] : [];
  }

  interface MatchRange {
    start: number;
    end: number;
    category?: string;
  }

  const ranges: MatchRange[] = [];
  for (const item of phrases) {
    const phrase = item.phrase?.trim();
    if (!phrase) continue;
    const re = buildFlexiblePhraseRegex(phrase);
    const m = re.exec(text);
    if (m && typeof m.index === 'number') {
      const start = m.index;
      const end = start + m[0].length;
      const overlaps = ranges.some((r) => !(end <= r.start || start >= r.end));
      if (!overlaps) {
        ranges.push({ start, end, category: item.category });
      }
    }
  }

  if (ranges.length === 0) {
    return [{ text, highlighted: false }];
  }

  ranges.sort((a, b) => a.start - b.start);

  const segments: RhythmHighlightSegment[] = [];
  let cursor = 0;
  for (const range of ranges) {
    if (range.start > cursor) {
      segments.push({ text: text.slice(cursor, range.start), highlighted: false });
    }
    segments.push({
      text: text.slice(range.start, range.end),
      highlighted: true,
      category: range.category,
    });
    cursor = range.end;
  }
  if (cursor < text.length) {
    segments.push({ text: text.slice(cursor), highlighted: false });
  }

  return segments;
}

/**
 * Helper to gather rhythm punch-in cues across a timeline for Gravity Edit Prompt sync.
 */
export function collectTimelineRhythmPunchInCues(
  timeline: TimelineBeat[],
  productionFormat?: ProductionFormat
): Array<{ beatNumber: number; section: string; phrases: string[] }> {
  const cues: Array<{ beatNumber: number; section: string; phrases: string[] }> = [];
  for (let i = 0; i < timeline.length; i += 1) {
    const beat = timeline[i];
    const spoken =
      productionFormat === 'voiceover_broll'
        ? (beat.voiceover || beat.spokenScript || '').trim()
        : (beat.spokenScript || '').trim();
    if (!spoken) continue;
    const explicit = Array.isArray(beat.rhythmPhrases) ? beat.rhythmPhrases : [];
    if (explicit.length === 0) continue;
    const verified = detectShortRhythmPunchInCandidates(spoken, explicit).filter((cand) =>
      explicit.some((e) => normalizeRhythmPhraseKey(e) === normalizeRhythmPhraseKey(cand))
    );
    if (verified.length > 0) {
      cues.push({
        beatNumber: i + 1,
        section: (beat.section || '').trim() || `Beat ${i + 1}`,
        phrases: verified,
      });
    }
  }
  return cues;
}
