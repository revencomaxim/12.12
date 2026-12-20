import type { BriefScriptConcept } from '../types/scriptBrief.ts';

const BANNED_GENERIC_PHRASES: ReadonlyArray<RegExp> = [
  /most people in .+ miss this one 3-second shift/i,
  /stop copying generic .+ advice/i,
  /i tested this exact .+ breakdown this week/i,
  /\bin today'?s fast-paced world\b/i,
  /\blet'?s dive in\b/i,
  /\bgame-?changer\b/i,
  /\bsecret sauce\b/i,
  /\[insert\b/i,
  /\[your\b/i,
  /^adapt ["'“”]/i,
];

const MULTI_NICHE_DUMP_REGEX = /[^+\n]{3,}\s*\+\s*[^+\n]{3,}\s*\+\s*[^+\n]{3,}/;

function cleanLine(value: unknown, maxLen: number): string {
  if (typeof value !== 'string') return '';
  return value.replace(/\s+/g, ' ').trim().slice(0, maxLen);
}

/**
 * Extracts concept candidate arrays tolerantly from structured or raw AI responses:
 * - Strips markdown code fences if passed a JSON string
 * - Accepts direct arrays or common wrapper keys (`concepts`, `ideas`, `scriptConcepts`,
 *   `script_ideas`, `directions`, `options`, `pitches`, or nested `data` / `result` wrappers)
 */
export function extractRawConceptCandidates(rawPayload: unknown): unknown[] {
  let payload: unknown = rawPayload;
  if (typeof payload === 'string') {
    const stripped = payload
      .trim()
      .replace(/^```(?:json)?\s*/i, '')
      .replace(/\s*```$/i, '')
      .trim();
    if (!stripped) return [];
    try {
      payload = JSON.parse(stripped);
    } catch {
      const firstBrace = stripped.search(/[\[{]/);
      const lastBracket = Math.max(stripped.lastIndexOf(']'), stripped.lastIndexOf('}'));
      if (firstBrace >= 0 && lastBracket > firstBrace) {
        try {
          payload = JSON.parse(stripped.slice(firstBrace, lastBracket + 1));
        } catch {
          return [];
        }
      } else {
        return [];
      }
    }
  }

  if (Array.isArray(payload)) return payload;
  if (!payload || typeof payload !== 'object') return [];

  const rec = payload as Record<string, unknown>;
  const directKeys = [
    'concepts',
    'Concepts',
    'ideas',
    'Ideas',
    'scriptConcepts',
    'script_concepts',
    'scriptIdeas',
    'script_ideas',
    'directions',
    'pitches',
    'options',
  ];
  for (const key of directKeys) {
    if (Array.isArray(rec[key])) {
      return rec[key] as unknown[];
    }
  }

  for (const wrapperKey of ['data', 'result', 'output', 'response']) {
    const nested = rec[wrapperKey];
    if (nested && typeof nested === 'object') {
      const found = extractRawConceptCandidates(nested);
      if (found.length > 0) return found;
    }
  }

  // Last-resort case-insensitive scan for any top-level array of objects
  for (const value of Object.values(rec)) {
    if (Array.isArray(value) && value.length > 0 && typeof value[0] === 'object') {
      return value;
    }
  }

  return [];
}

function readAliasedString(rec: Record<string, unknown>, keys: readonly string[], maxLen: number): string {
  for (const key of keys) {
    const val = rec[key];
    if (typeof val === 'string' && val.trim()) {
      return cleanLine(val, maxLen);
    }
  }
  const lowerMap = new Map<string, unknown>();
  for (const [k, v] of Object.entries(rec)) {
    lowerMap.set(k.toLowerCase().replace(/[^a-z0-9]/g, ''), v);
  }
  for (const key of keys) {
    const norm = key.toLowerCase().replace(/[^a-z0-9]/g, '');
    const val = lowerMap.get(norm);
    if (typeof val === 'string' && val.trim()) {
      return cleanLine(val, maxLen);
    }
  }
  return '';
}

function readBeatOutlineArray(rec: Record<string, unknown>): string[] {
  const rawBeats =
    rec.beatOutline ??
    rec.beat_outline ??
    rec.beats ??
    rec.storyBeats ??
    rec.story_beats ??
    rec.outline;

  if (Array.isArray(rawBeats)) {
    return rawBeats
      .map((item) => {
        if (typeof item === 'string') return cleanLine(item, 140);
        if (item && typeof item === 'object' && !Array.isArray(item)) {
          const obj = item as Record<string, unknown>;
          return cleanLine(obj.text ?? obj.beat ?? obj.summary ?? obj.line ?? obj.title, 140);
        }
        return '';
      })
      .filter(Boolean)
      .slice(0, 5);
  }

  if (typeof rawBeats === 'string' && rawBeats.trim()) {
    return rawBeats
      .split(/\r?\n|\s*(?:•|\|\s*|\b[1-5][.)]\s+)/)
      .map((part) => cleanLine(part.replace(/^[-*]\s*/, ''), 140))
      .filter((part) => part.length >= 4)
      .slice(0, 5);
  }

  return [];
}

function escapeRegExp(str: string): string {
  return str.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

export interface NormalizeBriefConceptsOptions {
  referenceCreatorHandle?: string | null;
  tabooWords?: ReadonlyArray<string>;
  minConcepts?: number;
  maxConcepts?: number;
}

export interface NormalizedBriefConceptsResult {
  concepts: BriefScriptConcept[];
  rejectedReasons: string[];
}

export function containsBannedConceptBoilerplate(text: string): boolean {
  const clean = text.trim();
  if (!clean) return false;
  if (MULTI_NICHE_DUMP_REGEX.test(clean)) return true;
  return BANNED_GENERIC_PHRASES.some((pattern) => pattern.test(clean));
}

export function normalizeBriefScriptConcepts(
  rawConcepts: unknown,
  options: NormalizeBriefConceptsOptions = {}
): NormalizedBriefConceptsResult {
  const maxConcepts = Math.max(3, Math.min(6, options.maxConcepts ?? 4));
  const cleanRefHandle = String(options.referenceCreatorHandle || '')
    .replace(/^@+/, '')
    .trim();
  const refHandleRegex =
    cleanRefHandle.length >= 3
      ? new RegExp(`(?:^|[^a-z0-9_])@?${escapeRegExp(cleanRefHandle)}(?:$|[^a-z0-9_])`, 'i')
      : null;

  const tabooRegexes = (options.tabooWords || [])
    .map((w) => String(w || '').trim())
    .filter((w) => w.length >= 2)
    .map((w) => new RegExp(`\\b${escapeRegExp(w)}\\b`, 'i'));

  const list = Array.isArray(rawConcepts)
    ? rawConcepts
    : extractRawConceptCandidates(rawConcepts);
  const accepted: BriefScriptConcept[] = [];
  const rejectedReasons: string[] = [];
  const seenTitles = new Set<string>();
  const seenHooks = new Set<string>();

  for (let i = 0; i < list.length; i += 1) {
    const raw = list[i];
    if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
      rejectedReasons.push(`Concept ${i + 1} is not an object.`);
      continue;
    }
    const rec = raw as Record<string, unknown>;
    const title = readAliasedString(rec, ['title', 'conceptTitle', 'concept_title', 'headline', 'name'], 110);
    const angleTag =
      readAliasedString(rec, ['angleTag', 'angle_tag', 'angle', 'formatTag', 'format_tag', 'tag'], 48) ||
      `Angle ${accepted.length + 1}`;
    const premise = readAliasedString(
      rec,
      ['premise', 'corePremise', 'core_premise', 'summary', 'about', 'description', 'pitch'],
      340
    );
    const openingHook = readAliasedString(
      rec,
      ['openingHook', 'opening_hook', 'hook', 'hookPreview', 'hook_preview', 'opener'],
      200
    );
    const whyItWorks = readAliasedString(
      rec,
      ['whyItWorks', 'why_it_works', 'whyItFits', 'why_it_fits', 'dnaReason', 'rationale'],
      240
    );
    const visualHookIdea = readAliasedString(
      rec,
      ['visualHookIdea', 'visual_hook_idea', 'openingVisual', 'opening_visual', 'visualHook', 'visual_hook'],
      180
    );
    const beatOutline = readBeatOutlineArray(rec);

    if (!title || title.length < 6) {
      rejectedReasons.push(`Concept ${i + 1} is missing a concrete title.`);
      continue;
    }
    if (!premise || premise.length < 18) {
      rejectedReasons.push(`Concept "${title}" is missing a clear premise.`);
      continue;
    }
    if (!openingHook || openingHook.length < 10) {
      rejectedReasons.push(`Concept "${title}" is missing an opening hook preview.`);
      continue;
    }
    if (beatOutline.length < 2) {
      rejectedReasons.push(`Concept "${title}" must include at least 2 story beats.`);
      continue;
    }

    const combinedText = [title, angleTag, premise, openingHook, whyItWorks, visualHookIdea, ...beatOutline]
      .filter(Boolean)
      .join(' ');

    if (containsBannedConceptBoilerplate(combinedText)) {
      rejectedReasons.push(`Concept "${title}" contained generic boilerplate or concatenated niche copy.`);
      continue;
    }

    if (refHandleRegex && refHandleRegex.test(combinedText)) {
      rejectedReasons.push(`Concept "${title}" leaked reference creator handle @${cleanRefHandle}.`);
      continue;
    }

    const hitTaboo = tabooRegexes.find((rx) => rx.test(combinedText));
    if (hitTaboo) {
      rejectedReasons.push(`Concept "${title}" used a forbidden creator taboo word.`);
      continue;
    }

    const titleKey = title.toLowerCase();
    const hookKey = openingHook.toLowerCase();
    if (seenTitles.has(titleKey) || seenHooks.has(hookKey)) {
      rejectedReasons.push(`Concept "${title}" duplicated an earlier concept title or opening hook.`);
      continue;
    }

    seenTitles.add(titleKey);
    seenHooks.add(hookKey);

    accepted.push({
      id: cleanLine(rec.id, 64) || `concept-${accepted.length + 1}`,
      angleTag,
      title,
      premise,
      openingHook,
      beatOutline,
      whyItWorks: whyItWorks || 'Pairs your brief angle with a scroll-stopping retention rhythm.',
      ...(visualHookIdea ? { visualHookIdea } : {}),
    });

    if (accepted.length >= maxConcepts) break;
  }

  return {
    concepts: accepted,
    rejectedReasons,
  };
}

export function formatSelectedConceptPromptBlock(
  concept: BriefScriptConcept | null | undefined,
  refinementNote?: string | null
): string {
  if (!concept) return '';
  const title = cleanLine(concept.title, 120);
  const premise = cleanLine(concept.premise, 360);
  const openingHook = cleanLine(concept.openingHook, 220);
  const angleTag = cleanLine(concept.angleTag, 60);
  const whyItWorks = cleanLine(concept.whyItWorks, 260);
  const visualHookIdea = cleanLine(concept.visualHookIdea, 200);
  const beats = Array.isArray(concept.beatOutline)
    ? concept.beatOutline.map((b) => cleanLine(b, 150)).filter(Boolean).slice(0, 5)
    : [];
  const cleanNote = cleanLine(refinementNote || '', 320);

  if (!title && !premise && !openingHook) return '';

  const lines: string[] = [
    'LOCKED CHOSEN SCRIPT CONCEPT (HIGHEST PRIORITY — DEVELOP THIS EXACT CHOSEN IDEA INTO THE COMPLETE BEAT-BY-BEAT SCRIPT):',
  ];
  if (angleTag) lines.push(`- Chosen Angle: ${angleTag}`);
  if (title) lines.push(`- Chosen Concept Title: ${title}`);
  if (premise) lines.push(`- Core Premise (What This Video Is About): ${premise}`);
  if (openingHook) {
    lines.push(
      `- Chosen Opening Hook Direction (anchor Beat 1 spoken/on-screen hook tightly to this exact angle): "${openingHook}"`
    );
  }
  if (visualHookIdea) {
    lines.push(`- Opening Visual Shot Direction: ${visualHookIdea}`);
  }
  if (beats.length > 0) {
    lines.push('- Approved Story Beat Progression (follow this exact narrative arc across the script beats):');
    beats.forEach((beat, idx) => {
      lines.push(`  ${idx + 1}. ${beat}`);
    });
  }
  if (whyItWorks) {
    lines.push(`- Strategic Rationale: ${whyItWorks}`);
  }
  if (cleanNote) {
    lines.push(`- Creator Final Tweak Request (MUST incorporate): "${cleanNote}"`);
  }

  return lines.join('\n');
}

export function sanitizeAvoidConceptTitles(raw: unknown): string[] {
  if (!Array.isArray(raw)) return [];
  const seen = new Set<string>();
  const out: string[] = [];
  for (const item of raw) {
    const clean = cleanLine(item, 120);
    if (!clean) continue;
    const key = clean.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    out.push(clean);
    if (out.length >= 12) break;
  }
  return out;
}
