import { eq } from 'drizzle-orm';
import { db, isCloudSqlConfigured, withTransientDbRetry } from '../src/db/index.ts';
import { workspaceSettings } from '../src/db/schema.ts';
import { upsertWorkspaceSettings } from '../src/db/studioSyncRepo.ts';
import { getUserProfile, upsertUserProfile } from '../src/db/userProfilesRepo.ts';
import {
  VIDEO_CONTENT_ARCHETYPES,
  VIDEO_DELIVERY_FORMATS,
  VIDEO_EDITING_STYLES,
  normalizeContentArchetype,
  normalizeEditingStyle,
  normalizeVideoFormat,
} from './videoTaxonomy.ts';
import {
  createEmptyCreatorMemoryStore,
  sanitizeCreatorMemoryStore,
  type CreatorMemoryRule,
  type CreatorMemoryStore,
} from '../src/utils/creatorMemoryUtils.ts';
import { stripMarkdownPlainText } from '../src/utils/markdownDisplay.ts';

export type BrainPreferenceCategory =
  | 'taboo_word'
  | 'disliked_format'
  | 'disliked_style'
  | 'disliked_archetype'
  | 'memory_rule';

export interface BrainPreferenceProposal {
  id: string;
  category: BrainPreferenceCategory;
  value: string;
  displayLabel: string;
  reason?: string;
}

export interface ProfileBrainPreferencesSnapshot {
  tabooWords: string[];
  dislikedFormats: string[];
  dislikedStyles: string[];
  dislikedArchetypes: string[];
  creatorMemoryRules: string[];
  creatorMemory?: CreatorMemoryStore;
}

export const BRAIN_PREFERENCE_CATEGORIES: readonly BrainPreferenceCategory[] = [
  'taboo_word',
  'disliked_format',
  'disliked_style',
  'disliked_archetype',
  'memory_rule',
] as const;

export const BRAIN_PREFERENCE_CATEGORY_LABELS: Record<BrainPreferenceCategory, string> = {
  taboo_word: 'Taboo Word',
  disliked_format: 'Avoid Format',
  disliked_style: 'Avoid Style',
  disliked_archetype: 'Avoid Archetype',
  memory_rule: 'Creative Rule',
};

const VALID_CATEGORIES = new Set<string>(BRAIN_PREFERENCE_CATEGORIES);

const FORMAT_LABELS = new Map<string, string>(
  VIDEO_DELIVERY_FORMATS.map((f) => [f.id, f.label])
);
const STYLE_LABELS = new Map<string, string>(
  VIDEO_EDITING_STYLES.map((s) => [s.id, s.label])
);
const ARCHETYPE_LABELS = new Map<string, string>(
  VIDEO_CONTENT_ARCHETYPES.map((a) => [a.id, a.label])
);

export function getVideoFormatLabel(id: string): string {
  const norm = normalizeVideoFormat(id);
  if (norm && FORMAT_LABELS.has(norm)) return FORMAT_LABELS.get(norm)!;
  return id;
}

export function getEditingStyleLabel(id: string): string {
  const norm = normalizeEditingStyle(id);
  if (norm && STYLE_LABELS.has(norm)) return STYLE_LABELS.get(norm)!;
  return id;
}

export function getContentArchetypeLabel(id: string): string {
  const norm = normalizeContentArchetype(id);
  if (norm && ARCHETYPE_LABELS.has(norm)) return ARCHETYPE_LABELS.get(norm)!;
  return id;
}

function cleanText(raw: unknown, maxLen: number): string {
  if (typeof raw !== 'string') return '';
  return stripMarkdownPlainText(raw)
    .replace(/[\u0000-\u001F\u007F]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, maxLen);
}

function dedupeStringsCaseInsensitive(items: unknown, limit: number, maxLen = 160): string[] {
  if (!Array.isArray(items)) return [];
  const out: string[] = [];
  const seen = new Set<string>();
  for (const item of items) {
    const cleaned = cleanText(item, maxLen);
    if (!cleaned) continue;
    const key = cleaned.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    out.push(cleaned);
    if (out.length >= limit) break;
  }
  return out;
}

function buildDeterministicProposalId(category: BrainPreferenceCategory, value: string): string {
  const slug = value
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '_')
    .replace(/^_+|_+$/g, '')
    .slice(0, 32);
  return `pref_${category}_${slug || 'item'}`;
}

export function normalizePreferenceProposal(
  raw: unknown
): BrainPreferenceProposal | null {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null;
  const obj = raw as Record<string, unknown>;
  const rawCategory = String(obj.category || '').trim().toLowerCase();
  if (!VALID_CATEGORIES.has(rawCategory)) return null;
  const category = rawCategory as BrainPreferenceCategory;

  const rawValue = cleanText(obj.value, 160);
  if (!rawValue) return null;

  let finalCategory: BrainPreferenceCategory = category;
  let finalValue = rawValue;
  let defaultDisplayLabel = rawValue;

  if (category === 'taboo_word') {
    finalValue = rawValue.replace(/^["'“”‘’]+|["'“”‘’]+$/g, '').trim().slice(0, 48);
    if (!finalValue) return null;
    defaultDisplayLabel = `Avoid word: "${finalValue}"`;
  } else if (category === 'disliked_format') {
    const norm = normalizeVideoFormat(rawValue);
    if (norm) {
      finalValue = norm;
      defaultDisplayLabel = getVideoFormatLabel(norm);
    } else {
      finalCategory = 'memory_rule';
      finalValue = rawValue.toLowerCase().startsWith('avoid')
        ? rawValue.slice(0, 160)
        : `Avoid script/video format: ${rawValue}`.slice(0, 160);
      defaultDisplayLabel = finalValue;
    }
  } else if (category === 'disliked_style') {
    const norm = normalizeEditingStyle(rawValue);
    if (norm) {
      finalValue = norm;
      defaultDisplayLabel = getEditingStyleLabel(norm);
    } else {
      finalCategory = 'memory_rule';
      finalValue = rawValue.toLowerCase().startsWith('avoid')
        ? rawValue.slice(0, 160)
        : `Avoid editing style: ${rawValue}`.slice(0, 160);
      defaultDisplayLabel = finalValue;
    }
  } else if (category === 'disliked_archetype') {
    const norm = normalizeContentArchetype(rawValue);
    if (norm) {
      finalValue = norm;
      defaultDisplayLabel = getContentArchetypeLabel(norm);
    } else {
      finalCategory = 'memory_rule';
      finalValue = rawValue.toLowerCase().startsWith('avoid')
        ? rawValue.slice(0, 160)
        : `Avoid content archetype: ${rawValue}`.slice(0, 160);
      defaultDisplayLabel = finalValue;
    }
  } else {
    // memory_rule
    finalValue = rawValue.slice(0, 160);
    defaultDisplayLabel = finalValue;
  }

  const explicitLabel = cleanText(obj.displayLabel, 120);
  const displayLabel =
    finalCategory === 'disliked_format' ||
    finalCategory === 'disliked_style' ||
    finalCategory === 'disliked_archetype'
      ? defaultDisplayLabel
      : explicitLabel || defaultDisplayLabel;

  const reason = cleanText(obj.reason, 140) || undefined;
  const id =
    cleanText(obj.id, 64) || buildDeterministicProposalId(finalCategory, finalValue);

  return {
    id,
    category: finalCategory,
    value: finalValue,
    displayLabel,
    ...(reason ? { reason } : {}),
  };
}

export interface ExistingPreferencesFilterContext {
  tabooWords?: string[];
  dislikedFormats?: string[];
  dislikedStyles?: string[];
  dislikedArchetypes?: string[];
  creatorMemoryRules?: string[];
}

export function isPreferenceAlreadySaved(
  proposal: BrainPreferenceProposal,
  existing?: ExistingPreferencesFilterContext | null
): boolean {
  if (!existing) return false;
  const valLower = proposal.value.toLowerCase();

  if (proposal.category === 'taboo_word') {
    return (existing.tabooWords || []).some((w) => w.trim().toLowerCase() === valLower);
  }
  if (proposal.category === 'disliked_format') {
    return (existing.dislikedFormats || []).some(
      (f) => (normalizeVideoFormat(f) || f.trim().toLowerCase()) === valLower
    );
  }
  if (proposal.category === 'disliked_style') {
    return (existing.dislikedStyles || []).some(
      (s) => (normalizeEditingStyle(s) || s.trim().toLowerCase()) === valLower
    );
  }
  if (proposal.category === 'disliked_archetype') {
    return (existing.dislikedArchetypes || []).some(
      (a) => (normalizeContentArchetype(a) || a.trim().toLowerCase()) === valLower
    );
  }
  if (proposal.category === 'memory_rule') {
    const cleanNeedle = valLower.replace(/^(avoid|proven|active):\s*/i, '').trim();
    return (existing.creatorMemoryRules || []).some((r) => {
      const cleanHay = r.trim().toLowerCase().replace(/^(avoid|proven|active):\s*/i, '').trim();
      return cleanHay === cleanNeedle || cleanHay.includes(cleanNeedle);
    });
  }
  return false;
}

export function sanitizeAndDedupeProposals(
  rawList: unknown[],
  existing?: ExistingPreferencesFilterContext | null,
  maxItems = 3
): BrainPreferenceProposal[] {
  const out: BrainPreferenceProposal[] = [];
  const seen = new Set<string>();

  for (const item of rawList) {
    const normalized = normalizePreferenceProposal(item);
    if (!normalized) continue;
    const dedupeKey = `${normalized.category}:${normalized.value.toLowerCase()}`;
    if (seen.has(dedupeKey)) continue;
    if (isPreferenceAlreadySaved(normalized, existing)) continue;
    seen.add(dedupeKey);
    out.push(normalized);
    if (out.length >= maxItems) break;
  }

  return out;
}

const ONE_OFF_LOCAL_EDIT_PATTERNS = [
  /\b(?:make|change|shorten|rewrite|tweak|fix|edit)\s+(?:line|sentence|beat|frame|slide|hook|shot|word|paragraph)\s+\d+/i,
  /\b(?:change|switch)\s+(?:this|the)\s+(?:topic|subject|title|example)\s+to\b/i,
  /\bfor\s+this\s+(?:one|video|draft|post|script|reel)\s+only\b/i,
  /\bjust\s+for\s+this\s+(?:one|video|draft|post|script)\b/i,
];

/**
 * Conservative, anti-spam detector for durable user preferences/dislikes in chat.
 * Ignores one-off local edits and already-saved profile preferences.
 * Never writes to DB — only produces structured proposals for confirm-to-save.
 */
export function detectDurablePreferenceProposals(
  userMessage: string,
  existing?: ExistingPreferencesFilterContext | null
): BrainPreferenceProposal[] {
  const text = String(userMessage || '').trim();
  if (text.length < 8) return [];

  // Skip diagnostic questions asking what is currently saved
  if (/^(?:what|which|list|show)\b.*\b(?:taboo|avoid|disliked|memory|saved|rules?)\b/i.test(text)) {
    return [];
  }

  // Skip purely local one-off edits unless user explicitly says "never / always / in general / hate"
  const hasDurableSignal =
    /\b(?:never|always|hate|can't\s+stand|cannot\s+stand|dislike|don't\s+like|do\s+not\s+like|stop\s+using|avoid\s+using|no\s+more|ban\s+the\s+word|remember\s+that)\b/i.test(
      text
    );
  if (!hasDurableSignal) return [];

  if (
    ONE_OFF_LOCAL_EDIT_PATTERNS.some((re) => re.test(text)) &&
    !/\b(?:never|always|in\s+general|from\s+now\s+on|remember\s+that)\b/i.test(text)
  ) {
    return [];
  }

  const rawProposals: BrainPreferenceProposal[] = [];

  // 1. Taboo words / phrases ("never use the word 'hustle'", "don't say game-changer", "ban the phrase crush it")
  const tabooPatterns = [
    /\b(?:never\s+(?:use|say|write|include)|don't\s+(?:ever\s+)?(?:use|say)|do\s+not\s+(?:use|say)|stop\s+(?:using|saying)|ban|hate)\s+(?:the\s+)?(?:word|phrase|term)s?\s*["'“”]?([^"'“”.,;!?\n]{2,42})["'“”]?/gi,
    /\b(?:never\s+say|never\s+use|stop\s+saying)\s+["'“”]([^"'“”.,;!?\n]{2,42})["'“”]/gi,
  ];
  for (const re of tabooPatterns) {
    let m: RegExpExecArray | null;
    while ((m = re.exec(text)) !== null) {
      const candidate = cleanText(m[1], 48)
        .replace(/\b(?:anymore|again|in\s+my\s+scripts?|please)\b.*$/i, '')
        .trim();
      if (candidate.length >= 2 && candidate.split(/\s+/).length <= 5) {
        const norm = normalizePreferenceProposal({
          category: 'taboo_word',
          value: candidate,
          displayLabel: `Avoid word: "${candidate}"`,
          reason: 'Requested to never use this word/phrase',
        });
        if (norm) rawProposals.push(norm);
      }
    }
  }

  // 2. Disliked video formats / editing styles / archetypes when paired with dislike/avoid phrasing
  const dislikeContext =
    /\b(?:hate|dislike|don't\s+like|do\s+not\s+like|can't\s+stand|cannot\s+stand|stop\s+(?:making|giving|writing|using|suggesting)|no\s+more|avoid|never\s+(?:give|write|make|use|suggest))\b/i.test(
      text
    );
  if (dislikeContext) {
    const formatMatchers: Array<{ id: string; re: RegExp }> = [
      { id: 'talking_head', re: /\btalking[\s-]?head\b/i },
      { id: 'first_person_pov', re: /\b(?:first[\s-]?person\s+pov|hands\s+pov)\b/i },
      { id: 'faceless_broll_text', re: /\b(?:faceless|b[\s-]?roll\s*\+\s*(?:minimal\s+)?text)\b/i },
      { id: 'screen_recording', re: /\bscreen[\s-]?recording(?:s)?\b/i },
      { id: 'green_screen', re: /\bgreen[\s-]?screen\b/i },
      { id: 'split_screen', re: /\bsplit[\s-]?screen\b/i },
      { id: 'handheld_vlog', re: /\b(?:handheld\s+vlog|day[\s-]?in[\s-]?the[\s-]?life|vlogs?)\b/i },
      { id: 'before_after', re: /\bbefore[\s-]?(?:and|&)[\s-]?after\b/i },
      { id: 'skit_roleplay', re: /\b(?:comedy\s+skits?|skits?|roleplay)\b/i },
      { id: 'street_interview', re: /\b(?:street\s+interviews?|vox\s+pop)\b/i },
      { id: 'silent_text_loop', re: /\bsilent\s+text\s+loops?\b/i },
      { id: 'episodic_series', re: /\bepisodic\s+series\b/i },
    ];
    for (const fm of formatMatchers) {
      if (fm.re.test(text)) {
        const norm = normalizePreferenceProposal({
          category: 'disliked_format',
          value: fm.id,
          reason: 'Expressed dislike for this video/script format',
        });
        if (norm) rawProposals.push(norm);
      }
    }

    const styleMatchers: Array<{ id: string; re: RegExp }> = [
      { id: 'fast_cut_retention', re: /\bfast[\s-]?cut(?:\s+(?:edits?|editing|retention|style))?\b/i },
      { id: 'quiet_minimalist', re: /\b(?:quiet\s+minimalist|minimalist\s+(?:edits?|style))\b/i },
      { id: 'aesthetic_montage', re: /\b(?:aesthetic\s+montage|montage\s+edits?)\b/i },
      { id: 'mini_doc', re: /\b(?:mini[\s-]?doc|documentary\s+style)\b/i },
      { id: 'whiteboard_explainer', re: /\bwhiteboard\s+(?:explainer|style)\b/i },
      { id: 'raw_native_phone', re: /\b(?:raw\s+unpolished|native\s+phone\s+style|lo[\s-]?fi\s+style)\b/i },
      { id: 'night_moody', re: /\b(?:night\s+moody|moody\s+dark\s+style)\b/i },
    ];
    for (const sm of styleMatchers) {
      if (sm.re.test(text)) {
        const norm = normalizePreferenceProposal({
          category: 'disliked_style',
          value: sm.id,
          reason: 'Expressed dislike for this editing/visual style',
        });
        if (norm) rawProposals.push(norm);
      }
    }

    const archetypeMatchers: Array<{ id: string; re: RegExp }> = [
      { id: 'quick_fix', re: /\b30[\s-]?second\s+quick\s+fix\b/i },
      { id: 'myth_busting', re: /\b(?:myth[\s-]?busting|hot[\s-]?take(?:\s+hooks?)?)\b/i },
      { id: 'micro_tutorial', re: /\b(?:micro[\s-]?tutorials?|step[\s-]?by[\s-]?step\s+tutorials?)\b/i },
      { id: 'listicle_ranking', re: /\b(?:listicles?|tier[\s-]?list|ranking\s+videos?)\b/i },
      { id: 'behind_the_scenes', re: /\bbehind[\s-]?the[\s-]?scenes\s+(?:process|scripts?)\b/i },
      { id: 'case_study', re: /\bcase\s+stud(?:y|ies)\b/i },
      { id: 'challenge_experiment', re: /\b(?:challenge\s+videos?|experiment\s+videos?)\b/i },
    ];
    for (const am of archetypeMatchers) {
      if (am.re.test(text)) {
        const norm = normalizePreferenceProposal({
          category: 'disliked_archetype',
          value: am.id,
          reason: 'Expressed dislike for this content archetype',
        });
        if (norm) rawProposals.push(norm);
      }
    }
  }

  // 3. Explicit durable memory rules when nothing specific above matched (e.g., "remember that I prefer...", "always keep hooks under 3 seconds", "I don't like clickbait hooks")
  if (rawProposals.length === 0) {
    const explicitRuleMatch = text.match(
      /\b(?:remember\s+(?:that\s+)?|always\s+(?:keep|use|start|write|frame|open|end)\s+|never\s+(?:start|open|end|use|write|include|suggest)\s+)([^.!?\n]{6,130})/i
    );
    if (explicitRuleMatch?.[0]) {
      const cleanedRule = cleanText(
        explicitRuleMatch[0].replace(/^remember\s+(?:that\s+)?/i, ''),
        150
      );
      if (cleanedRule.length >= 10) {
        const ruleText = cleanedRule.charAt(0).toUpperCase() + cleanedRule.slice(1);
        const norm = normalizePreferenceProposal({
          category: 'memory_rule',
          value: ruleText,
          displayLabel: ruleText,
          reason: 'Durable creative rule shared in chat',
        });
        if (norm) rawProposals.push(norm);
      }
    } else if (
      /\b(?:i\s+(?:hate|dislike|don't\s+like|do\s+not\s+like))\s+([^.!?\n]{5,90})/i.test(text)
    ) {
      const m = text.match(
        /\b(?:i\s+(?:hate|dislike|don't\s+like|do\s+not\s+like))\s+([^.!?\n]{5,90})/i
      );
      const target = cleanText(m?.[1] || '', 90);
      // Skip vague deictics like "this" or "this script type" unless the LLM supplies concrete context
      if (
        target.length >= 6 &&
        !/^(?:this|that|it|these|those)(?:\s+(?:one|line|part|sentence|draft))?$/i.test(target)
      ) {
        const ruleText = `Avoid ${target}`.slice(0, 150);
        const norm = normalizePreferenceProposal({
          category: 'memory_rule',
          value: ruleText,
          displayLabel: ruleText,
          reason: 'Expressed dislike in chat',
        });
        if (norm) rawProposals.push(norm);
      }
    }
  }

  return sanitizeAndDedupeProposals(rawProposals, existing, 3);
}

/**
 * Strips any hidden `<brain_preference_proposals>[...]</brain_preference_proposals>` block
 * emitted by the model so raw JSON/IDs NEVER leak into visible chat prose, and parses valid proposals.
 */
export function extractAndStripPreferenceProposalBlock(
  replyText: string,
  existing?: ExistingPreferencesFilterContext | null
): { cleanText: string; proposals: BrainPreferenceProposal[] } {
  const text = String(replyText || '');
  const extractedRaw: unknown[] = [];

  const cleanText = text
    .replace(
      /<brain_preference_proposals>\s*([\s\S]*?)\s*<\/brain_preference_proposals>/gi,
      (_match, jsonBody: string) => {
        try {
          const parsed = JSON.parse(String(jsonBody || '').trim());
          if (Array.isArray(parsed)) {
            extractedRaw.push(...parsed);
          } else if (parsed && typeof parsed === 'object') {
            extractedRaw.push(parsed);
          }
        } catch {
          // Malformed model JSON is stripped silently without leaking into prose
        }
        return '';
      }
    )
    .replace(/\n{3,}/g, '\n\n')
    .trim();

  const proposals = sanitizeAndDedupeProposals(extractedRaw, existing, 3);
  return { cleanText, proposals };
}

/**
 * Detects whether a user's follow-up message is an explicit affirmative confirmation
 * to save pending preference proposals from the previous assistant turn.
 */
export function isAffirmativePreferenceConfirmation(
  userMessage: string,
  pendingProposals?: unknown[]
): boolean {
  if (!Array.isArray(pendingProposals) || pendingProposals.length === 0) return false;
  const clean = String(userMessage || '')
    .trim()
    .toLowerCase()
    .replace(/[.!?]+$/g, '')
    .trim();
  if (!clean || clean.length > 90) return false;

  // Reject explicit negatives or caveats
  if (/\b(?:no|nope|nah|don't|do not|cancel|dismiss|skip|never\s*mind|wait|not\s+now)\b/i.test(clean)) {
    return false;
  }

  return (
    /^(?:yes|yeah|yep|yup|sure|ok|okay|please|definitely|absolutely|go\s+ahead|do\s+it|save\s+it|save\s+them|save\s+to\s+brain|yes\s+please|yes,?\s+save(?:\s+it|\s+them|\s+that|\s+those|\s+to\s+brain)?|sure,?\s+save(?:\s+it|\s+them|\s+that|\s+those)?|yeah,?\s+save(?:\s+it|\s+them|\s+that|\s+those)?|please\s+save(?:\s+it|\s+them|\s+that|\s+those)?|add\s+(?:it|them)\s+to\s+(?:my\s+)?brain)$/i.test(
      clean
    ) ||
    /\b(?:yes|sure|yeah|yep|please)\b.*\b(?:save|remember|add)\b.*\b(?:brain|dna|profile|preference|rule|it|them|that|those)\b/i.test(
      clean
    )
  );
}

/**
 * Pure reducer applying committed preference proposals onto a profile's preference snapshot.
 * Used by both server persistence and unit tests.
 */
export function applyPreferenceProposalsToSnapshot(
  current: ProfileBrainPreferencesSnapshot,
  rawProposals: unknown[]
): {
  savedCount: number;
  appliedProposals: BrainPreferenceProposal[];
  updatedPreferences: ProfileBrainPreferencesSnapshot;
} {
  const normalizedList = sanitizeAndDedupeProposals(rawProposals, null, 5);

  const tabooWords = [...dedupeStringsCaseInsensitive(current.tabooWords, 30, 48)];
  const dislikedFormats = [...dedupeStringsCaseInsensitive(current.dislikedFormats, 20, 64)];
  const dislikedStyles = [...dedupeStringsCaseInsensitive(current.dislikedStyles, 20, 64)];
  const dislikedArchetypes = [...dedupeStringsCaseInsensitive(current.dislikedArchetypes, 20, 64)];
  const creatorMemory: CreatorMemoryStore = sanitizeCreatorMemoryStore(
    current.creatorMemory || createEmptyCreatorMemoryStore()
  );

  const existingMemoryRuleTexts = [
    ...dedupeStringsCaseInsensitive(current.creatorMemoryRules, 24, 160),
    ...creatorMemory.avoidList.map((r) => r.text),
    ...creatorMemory.provenPatterns.map((r) => r.text),
    ...creatorMemory.activeContext.map((r) => r.text),
  ];

  const appliedProposals: BrainPreferenceProposal[] = [];
  const nowIso = new Date().toISOString();

  for (const proposal of normalizedList) {
    const valLower = proposal.value.toLowerCase();

    if (proposal.category === 'taboo_word') {
      if (!tabooWords.some((w) => w.toLowerCase() === valLower)) {
        tabooWords.push(proposal.value);
        appliedProposals.push(proposal);
      }
      continue;
    }

    if (proposal.category === 'disliked_format') {
      const norm = normalizeVideoFormat(proposal.value);
      if (norm) {
        if (!dislikedFormats.some((f) => (normalizeVideoFormat(f) || f.toLowerCase()) === norm)) {
          dislikedFormats.push(norm);
          appliedProposals.push({ ...proposal, value: norm, displayLabel: getVideoFormatLabel(norm) });
        }
      } else {
        const fallbackRule = `Avoid script/video format: ${proposal.value}`.slice(0, 160);
        if (!existingMemoryRuleTexts.some((r) => r.toLowerCase() === fallbackRule.toLowerCase())) {
          const newRule: CreatorMemoryRule = {
            id: `pref-rule-${Date.now()}-${appliedProposals.length + 1}`,
            category: 'avoidList',
            memoryGroup: 'rules_preferences',
            text: fallbackRule,
            source: 'user',
            priority: 85,
            updatedAtIso: nowIso,
          };
          creatorMemory.avoidList = [newRule, ...creatorMemory.avoidList].slice(0, 20);
          existingMemoryRuleTexts.push(fallbackRule);
          appliedProposals.push({
            ...proposal,
            category: 'memory_rule',
            value: fallbackRule,
            displayLabel: fallbackRule,
          });
        }
      }
      continue;
    }

    if (proposal.category === 'disliked_style') {
      const norm = normalizeEditingStyle(proposal.value);
      if (norm) {
        if (!dislikedStyles.some((s) => (normalizeEditingStyle(s) || s.toLowerCase()) === norm)) {
          dislikedStyles.push(norm);
          appliedProposals.push({ ...proposal, value: norm, displayLabel: getEditingStyleLabel(norm) });
        }
      } else {
        const fallbackRule = `Avoid editing style: ${proposal.value}`.slice(0, 160);
        if (!existingMemoryRuleTexts.some((r) => r.toLowerCase() === fallbackRule.toLowerCase())) {
          const newRule: CreatorMemoryRule = {
            id: `pref-rule-${Date.now()}-${appliedProposals.length + 1}`,
            category: 'avoidList',
            memoryGroup: 'rules_preferences',
            text: fallbackRule,
            source: 'user',
            priority: 85,
            updatedAtIso: nowIso,
          };
          creatorMemory.avoidList = [newRule, ...creatorMemory.avoidList].slice(0, 20);
          existingMemoryRuleTexts.push(fallbackRule);
          appliedProposals.push({
            ...proposal,
            category: 'memory_rule',
            value: fallbackRule,
            displayLabel: fallbackRule,
          });
        }
      }
      continue;
    }

    if (proposal.category === 'disliked_archetype') {
      const norm = normalizeContentArchetype(proposal.value);
      if (norm) {
        if (!dislikedArchetypes.some((a) => (normalizeContentArchetype(a) || a.toLowerCase()) === norm)) {
          dislikedArchetypes.push(norm);
          appliedProposals.push({
            ...proposal,
            value: norm,
            displayLabel: getContentArchetypeLabel(norm),
          });
        }
      } else {
        const fallbackRule = `Avoid content archetype: ${proposal.value}`.slice(0, 160);
        if (!existingMemoryRuleTexts.some((r) => r.toLowerCase() === fallbackRule.toLowerCase())) {
          const newRule: CreatorMemoryRule = {
            id: `pref-rule-${Date.now()}-${appliedProposals.length + 1}`,
            category: 'avoidList',
            memoryGroup: 'rules_preferences',
            text: fallbackRule,
            source: 'user',
            priority: 85,
            updatedAtIso: nowIso,
          };
          creatorMemory.avoidList = [newRule, ...creatorMemory.avoidList].slice(0, 20);
          existingMemoryRuleTexts.push(fallbackRule);
          appliedProposals.push({
            ...proposal,
            category: 'memory_rule',
            value: fallbackRule,
            displayLabel: fallbackRule,
          });
        }
      }
      continue;
    }

    // memory_rule
    const ruleText = cleanText(proposal.value, 160);
    if (!ruleText) continue;
    const isDuplicate = existingMemoryRuleTexts.some(
      (r) =>
        r.toLowerCase().replace(/^(avoid|proven|active):\s*/i, '').trim() ===
        ruleText.toLowerCase().replace(/^(avoid|proven|active):\s*/i, '').trim()
    );
    if (!isDuplicate) {
      const isAvoid = /^(?:avoid|never|don't|do not|no\s+|stop\s+)/i.test(ruleText);
      const newRule: CreatorMemoryRule = {
        id: `pref-rule-${Date.now()}-${appliedProposals.length + 1}`,
        category: isAvoid ? 'avoidList' : 'provenPatterns',
        memoryGroup: 'rules_preferences',
        text: ruleText,
        source: 'user',
        priority: 85,
        updatedAtIso: nowIso,
      };
      if (isAvoid) {
        creatorMemory.avoidList = [newRule, ...creatorMemory.avoidList].slice(0, 20);
      } else {
        creatorMemory.provenPatterns = [newRule, ...creatorMemory.provenPatterns].slice(0, 20);
      }
      existingMemoryRuleTexts.push(ruleText);
      appliedProposals.push({ ...proposal, value: ruleText, displayLabel: ruleText });
    }
  }

  creatorMemory.updatedAtIso = nowIso;
  const flattenedMemoryRules = dedupeStringsCaseInsensitive(
    [
      ...creatorMemory.provenPatterns.map((r) => r.text),
      ...creatorMemory.avoidList.map((r) => r.text),
      ...creatorMemory.activeContext.map((r) => r.text),
    ],
    24,
    160
  );

  return {
    savedCount: appliedProposals.length,
    appliedProposals,
    updatedPreferences: {
      tabooWords: tabooWords.slice(0, 30),
      dislikedFormats: dislikedFormats.slice(0, 20),
      dislikedStyles: dislikedStyles.slice(0, 20),
      dislikedArchetypes: dislikedArchetypes.slice(0, 20),
      creatorMemoryRules: flattenedMemoryRules,
      creatorMemory,
    },
  };
}

/**
 * Pure reducer removing a single preference from a profile's preference snapshot.
 */
export function removePreferenceFromSnapshot(
  current: ProfileBrainPreferencesSnapshot,
  category: BrainPreferenceCategory,
  rawValue: string
): ProfileBrainPreferencesSnapshot {
  const target = cleanText(rawValue, 160);
  const targetLower = target.toLowerCase();

  let tabooWords = dedupeStringsCaseInsensitive(current.tabooWords, 30, 48);
  let dislikedFormats = dedupeStringsCaseInsensitive(current.dislikedFormats, 20, 64);
  let dislikedStyles = dedupeStringsCaseInsensitive(current.dislikedStyles, 20, 64);
  let dislikedArchetypes = dedupeStringsCaseInsensitive(current.dislikedArchetypes, 20, 64);
  const creatorMemory: CreatorMemoryStore = sanitizeCreatorMemoryStore(
    current.creatorMemory || createEmptyCreatorMemoryStore()
  );

  if (category === 'taboo_word') {
    tabooWords = tabooWords.filter((w) => w.toLowerCase() !== targetLower);
  } else if (category === 'disliked_format') {
    const normTarget = normalizeVideoFormat(target) || targetLower;
    dislikedFormats = dislikedFormats.filter(
      (f) => (normalizeVideoFormat(f) || f.toLowerCase()) !== normTarget
    );
  } else if (category === 'disliked_style') {
    const normTarget = normalizeEditingStyle(target) || targetLower;
    dislikedStyles = dislikedStyles.filter(
      (s) => (normalizeEditingStyle(s) || s.toLowerCase()) !== normTarget
    );
  } else if (category === 'disliked_archetype') {
    const normTarget = normalizeContentArchetype(target) || targetLower;
    dislikedArchetypes = dislikedArchetypes.filter(
      (a) => (normalizeContentArchetype(a) || a.toLowerCase()) !== normTarget
    );
  } else if (category === 'memory_rule') {
    const stripPrefix = (s: string) =>
      s.trim().toLowerCase().replace(/^(avoid|proven|active):\s*/i, '').trim();
    const cleanTarget = stripPrefix(target);
    const matches = (r: CreatorMemoryRule) =>
      r.text.toLowerCase() === targetLower || stripPrefix(r.text) === cleanTarget;
    creatorMemory.provenPatterns = creatorMemory.provenPatterns.filter((r) => !matches(r));
    creatorMemory.avoidList = creatorMemory.avoidList.filter((r) => !matches(r));
    creatorMemory.activeContext = creatorMemory.activeContext.filter((r) => !matches(r));
    creatorMemory.updatedAtIso = new Date().toISOString();
  }

  const flattenedMemoryRules = dedupeStringsCaseInsensitive(
    [
      ...creatorMemory.provenPatterns.map((r) => r.text),
      ...creatorMemory.avoidList.map((r) => r.text),
      ...creatorMemory.activeContext.map((r) => r.text),
    ],
    24,
    160
  );

  return {
    tabooWords,
    dislikedFormats,
    dislikedStyles,
    dislikedArchetypes,
    creatorMemoryRules: flattenedMemoryRules,
    creatorMemory,
  };
}

function asRecord(val: unknown): Record<string, unknown> | null {
  return val && typeof val === 'object' && !Array.isArray(val)
    ? (val as Record<string, unknown>)
    : null;
}

function extractSnapshotFromProfileRecord(
  profileRec: Record<string, unknown> | null,
  settingsPayload: Record<string, unknown> | null
): ProfileBrainPreferencesSnapshot {
  const pers = asRecord(profileRec?.personalization) || asRecord(settingsPayload?.personalization);
  const idVoice = asRecord(pers?.identityVoice);
  const aiWs = asRecord(pers?.aiWorkspace);

  const tabooWords = dedupeStringsCaseInsensitive(
    [
      ...(Array.isArray(idVoice?.tabooWords) ? idVoice.tabooWords : []),
      ...(Array.isArray(profileRec?.tabooWords) ? profileRec.tabooWords : []),
    ],
    30,
    48
  );

  const dislikedFormats = dedupeStringsCaseInsensitive(
    [
      ...(Array.isArray(profileRec?.dislikedFormats) ? profileRec.dislikedFormats : []),
      ...(Array.isArray(aiWs?.dislikedFormats) ? aiWs.dislikedFormats : []),
    ],
    20,
    64
  );

  const dislikedStyles = dedupeStringsCaseInsensitive(
    [
      ...(Array.isArray(profileRec?.dislikedStyles) ? profileRec.dislikedStyles : []),
      ...(Array.isArray(aiWs?.dislikedStyles) ? aiWs.dislikedStyles : []),
    ],
    20,
    64
  );

  const dislikedArchetypes = dedupeStringsCaseInsensitive(
    [
      ...(Array.isArray(profileRec?.dislikedArchetypes) ? profileRec.dislikedArchetypes : []),
      ...(Array.isArray(aiWs?.dislikedArchetypes) ? aiWs.dislikedArchetypes : []),
    ],
    20,
    64
  );

  const rawMem = profileRec?.creatorMemory ?? settingsPayload?.creatorMemory;
  const creatorMemory = sanitizeCreatorMemoryStore(rawMem || createEmptyCreatorMemoryStore());

  const creatorMemoryRules = dedupeStringsCaseInsensitive(
    [
      ...creatorMemory.provenPatterns.map((r) => r.text),
      ...creatorMemory.avoidList.map((r) => r.text),
      ...creatorMemory.activeContext.map((r) => r.text),
    ],
    24,
    160
  );

  return {
    tabooWords,
    dislikedFormats,
    dislikedStyles,
    dislikedArchetypes,
    creatorMemoryRules,
    creatorMemory,
  };
}

/**
 * Loads, mutates, and persists the active (userId, profileId) Creator DNA preferences
 * inside `workspace_settings` (and mirrors active profile `creatorMemory` to `user_profiles` when applicable).
 */
export async function mutateServerProfileBrainPreferences(params: {
  userId: string;
  profileId: string;
  mode: 'commit' | 'remove';
  proposals?: unknown[];
  removeCategory?: BrainPreferenceCategory;
  removeValue?: string;
  clientBaseline?: Partial<ProfileBrainPreferencesSnapshot>;
}): Promise<{
  persistedToDb: boolean;
  savedCount: number;
  appliedProposals: BrainPreferenceProposal[];
  updatedPreferences: ProfileBrainPreferencesSnapshot;
}> {
  const cleanUserId = cleanText(params.userId, 128);
  const cleanProfileId = cleanText(params.profileId, 96) || 'profile-primary';

  // Fallback when DB is unconfigured or guest user has no persistent DB uid
  if (!cleanUserId || !isCloudSqlConfigured()) {
    const baseline: ProfileBrainPreferencesSnapshot = {
      tabooWords: dedupeStringsCaseInsensitive(params.clientBaseline?.tabooWords, 30, 48),
      dislikedFormats: dedupeStringsCaseInsensitive(params.clientBaseline?.dislikedFormats, 20, 64),
      dislikedStyles: dedupeStringsCaseInsensitive(params.clientBaseline?.dislikedStyles, 20, 64),
      dislikedArchetypes: dedupeStringsCaseInsensitive(params.clientBaseline?.dislikedArchetypes, 20, 64),
      creatorMemoryRules: dedupeStringsCaseInsensitive(params.clientBaseline?.creatorMemoryRules, 24, 160),
      creatorMemory: sanitizeCreatorMemoryStore(
        params.clientBaseline?.creatorMemory || createEmptyCreatorMemoryStore()
      ),
    };
    if (params.mode === 'commit') {
      const res = applyPreferenceProposalsToSnapshot(baseline, params.proposals || []);
      return {
        persistedToDb: false,
        savedCount: res.savedCount,
        appliedProposals: res.appliedProposals,
        updatedPreferences: res.updatedPreferences,
      };
    }
    const updated = removePreferenceFromSnapshot(
      baseline,
      params.removeCategory || 'memory_rule',
      params.removeValue || ''
    );
    return {
      persistedToDb: false,
      savedCount: 0,
      appliedProposals: [],
      updatedPreferences: updated,
    };
  }

  const rows = await withTransientDbRetry(
    () =>
      db
        .select({ payload: workspaceSettings.payload })
        .from(workspaceSettings)
        .where(eq(workspaceSettings.userUid, cleanUserId))
        .limit(1),
    'brainPreferences:loadSettings'
  );

  const settingsPayload: Record<string, unknown> = {
    ...(asRecord(rows[0]?.payload) || {}),
  };
  const profilesCollection: Record<string, unknown> = {
    ...(asRecord(settingsPayload.creatorProfiles) || {}),
  };
  const rawProfiles: Record<string, unknown>[] = Array.isArray(profilesCollection.profiles)
    ? profilesCollection.profiles
        .map((p) => asRecord(p))
        .filter((p): p is Record<string, unknown> => Boolean(p))
    : [];

  let targetIdx = rawProfiles.findIndex(
    (p) => cleanText(p.id, 96) === cleanProfileId
  );
  if (targetIdx < 0 && (cleanProfileId === 'profile-primary' || cleanProfileId === 'default')) {
    const activeFromSettings = cleanText(profilesCollection.activeProfileId, 96);
    if (activeFromSettings) {
      targetIdx = rawProfiles.findIndex((p) => cleanText(p.id, 96) === activeFromSettings);
    }
    if (targetIdx < 0 && rawProfiles.length > 0) {
      targetIdx = 0;
    }
  }

  const nowIso = new Date().toISOString();
  let targetProfile: Record<string, unknown>;
  if (targetIdx >= 0) {
    targetProfile = { ...rawProfiles[targetIdx] };
  } else {
    targetProfile = {
      id: cleanProfileId,
      name: 'Creator Studio',
      createdAt: nowIso,
      updatedAt: nowIso,
    };
    rawProfiles.push(targetProfile);
    targetIdx = rawProfiles.length - 1;
  }

  const existingSnapshot = extractSnapshotFromProfileRecord(targetProfile, settingsPayload);

  let savedCount = 0;
  let appliedProposals: BrainPreferenceProposal[] = [];
  let updatedPreferences: ProfileBrainPreferencesSnapshot;

  if (params.mode === 'commit') {
    const res = applyPreferenceProposalsToSnapshot(existingSnapshot, params.proposals || []);
    savedCount = res.savedCount;
    appliedProposals = res.appliedProposals;
    updatedPreferences = res.updatedPreferences;
  } else {
    updatedPreferences = removePreferenceFromSnapshot(
      existingSnapshot,
      params.removeCategory || 'memory_rule',
      params.removeValue || ''
    );
  }

  const prevPers = asRecord(targetProfile.personalization) || {};
  const prevIdVoice = asRecord(prevPers.identityVoice) || {};
  const prevAiWs = asRecord(prevPers.aiWorkspace) || {};

  targetProfile.personalization = {
    ...prevPers,
    identityVoice: {
      ...prevIdVoice,
      tabooWords: updatedPreferences.tabooWords,
    },
    aiWorkspace: {
      ...prevAiWs,
      dislikedFormats: updatedPreferences.dislikedFormats,
      dislikedStyles: updatedPreferences.dislikedStyles,
      dislikedArchetypes: updatedPreferences.dislikedArchetypes,
    },
  };
  targetProfile.dislikedFormats = updatedPreferences.dislikedFormats;
  targetProfile.dislikedStyles = updatedPreferences.dislikedStyles;
  targetProfile.dislikedArchetypes = updatedPreferences.dislikedArchetypes;
  targetProfile.creatorMemory = updatedPreferences.creatorMemory;
  targetProfile.updatedAt = nowIso;

  rawProfiles[targetIdx] = targetProfile;
  profilesCollection.profiles = rawProfiles;
  if (!profilesCollection.activeProfileId) {
    profilesCollection.activeProfileId = cleanText(targetProfile.id, 96) || cleanProfileId;
  }
  profilesCollection.updatedAt = nowIso;

  settingsPayload.creatorProfiles = profilesCollection;
  // Also keep top-level active settings mirror in sync if this is the active profile
  if (cleanText(profilesCollection.activeProfileId, 96) === cleanText(targetProfile.id, 96)) {
    const topPers = asRecord(settingsPayload.personalization) || {};
    const topIdVoice = asRecord(topPers.identityVoice) || {};
    const topAiWs = asRecord(topPers.aiWorkspace) || {};
    settingsPayload.personalization = {
      ...topPers,
      identityVoice: {
        ...topIdVoice,
        tabooWords: updatedPreferences.tabooWords,
      },
      aiWorkspace: {
        ...topAiWs,
        dislikedFormats: updatedPreferences.dislikedFormats,
        dislikedStyles: updatedPreferences.dislikedStyles,
        dislikedArchetypes: updatedPreferences.dislikedArchetypes,
      },
    };
    settingsPayload.creatorMemory = updatedPreferences.creatorMemory;
  }
  settingsPayload.updatedAt = nowIso;

  await upsertWorkspaceSettings(cleanUserId, settingsPayload);

  // Mirror creatorMemory to user_profiles when this is the active profile (non-fatal)
  if (cleanText(profilesCollection.activeProfileId, 96) === cleanText(targetProfile.id, 96)) {
    try {
      const existingUserProfile = await getUserProfile(cleanUserId);
      if (existingUserProfile) {
        await upsertUserProfile(cleanUserId, {
          ...existingUserProfile,
          aiContext: {
            ...existingUserProfile.aiContext,
            creatorMemory: updatedPreferences.creatorMemory,
          },
        });
      }
    } catch {
      // Non-fatal mirror
    }
  }

  return {
    persistedToDb: true,
    savedCount,
    appliedProposals,
    updatedPreferences,
  };
}

/**
 * Builds the concise conversational preference-detection instructions for Global AI Agent
 * and AI Agent Board so they propose durable preferences without silent writes or JSON leakage.
 */
export function buildConversationalPreferenceDetectionPrompt(params: {
  mode: 'global_agent' | 'agent_board';
  profileName?: string;
  existing: ExistingPreferencesFilterContext;
  committedJustNow?: BrainPreferenceProposal[];
}): string {
  const { mode, profileName, existing, committedJustNow } = params;
  const profileLabel = profileName ? `"${profileName}"` : 'this profile';

  const formatList = VIDEO_DELIVERY_FORMATS.map((f) => `${f.id} (${f.label})`).join(', ');
  const styleList = VIDEO_EDITING_STYLES.map((s) => `${s.id} (${s.label})`).join(', ');
  const archetypeList = VIDEO_CONTENT_ARCHETYPES.map((a) => `${a.id} (${a.label})`).join(', ');

  const alreadySavedLines: string[] = [];
  if (existing.tabooWords?.length) {
    alreadySavedLines.push(`- Already saved Taboo Words: ${existing.tabooWords.join(', ')}`);
  }
  if (existing.dislikedFormats?.length) {
    alreadySavedLines.push(`- Already saved Disliked Formats: ${existing.dislikedFormats.join(', ')}`);
  }
  if (existing.dislikedStyles?.length) {
    alreadySavedLines.push(`- Already saved Disliked Styles: ${existing.dislikedStyles.join(', ')}`);
  }
  if (existing.dislikedArchetypes?.length) {
    alreadySavedLines.push(`- Already saved Disliked Archetypes: ${existing.dislikedArchetypes.join(', ')}`);
  }

  const lines: string[] = [
    'CONVERSATIONAL CREATOR BRAIN LEARNING (CONFIRM-TO-SAVE — ZERO SILENT WRITES):',
  ];

  if (committedJustNow && committedJustNow.length > 0) {
    lines.push(
      `- CONFIRMED JUST NOW: The user just confirmed saving these preference(s) to ${profileLabel}'s Creator Brain: ${committedJustNow
        .map((p) => `${BRAIN_PREFERENCE_CATEGORY_LABELS[p.category]}: "${p.displayLabel}"`)
        .join('; ')}. Confirm briefly and clearly what was saved, and let them know they can Undo or edit it anytime in Creator DNA.`
    );
  }

  lines.push(
    `- Whenever the user expresses a DURABLE, general preference or dislike about a word/phrase they never want used ("taboo_word"), a video/script format they dislike ("disliked_format"), an editing/visual style they dislike ("disliked_style"), a content archetype/hook style they dislike ("disliked_archetype"), or a recurring creative rule ("memory_rule"):`,
    `  1. Acknowledge it naturally in your reply and ask one short, direct confirmation question (e.g., "Want me to save 'avoid fast-cut edits' and 'never use hustle' to ${profileLabel}'s Creator Brain so all tools remember?").`,
    mode === 'global_agent'
      ? '  2. Call the read-only `propose_brain_preferences` tool with up to 3 structured items (NEVER silently mutate Creator DNA or Creator Memory without confirmation). NEVER print raw JSON or internal taxonomy IDs in visible chat text.'
      : '  2. Append a hidden tag at the very end of your response (it is stripped before showing the user) with up to 3 structured items: <brain_preference_proposals>[{"category":"disliked_style","value":"fast_cut_retention","displayLabel":"Fast-Cut Retention Edit","reason":"User dislikes fast-cut edits"}]</brain_preference_proposals>. NEVER mention this tag or print raw JSON/IDs in your visible prose.',
    `- Canonical Format IDs: ${formatList}`,
    `- Canonical Editing Style IDs: ${styleList}`,
    `- Canonical Archetype IDs: ${archetypeList}`,
    '- ANTI-SPAM GUARD: NEVER propose saving one-off local edits (e.g., "make sentence 2 shorter", "change this topic to coffee") and NEVER propose anything already saved below. Max 3 proposals per turn.',
    ...alreadySavedLines,
  );

  return lines.join('\n');
}
