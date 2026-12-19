/**
 * Pure formatting and deduplication helpers for clean creator-facing workspace copy.
 */

const BIO_SENTENCE_PREFIX_RE =
  /^(creator|founder|builder|educator|storyteller|home chef|coach|designer|artist|filmmaker)\s+(breaking|sharing|capturing|simplifying|teaching|helping|building|documenting|making)\b/i;

/**
 * Formats the "in <brand>'s voice" phrase for Repurpose so long Quick-Start bio
 * sentences or generic placeholders never produce awkward possessive grammar.
 */
export function formatRepurposeBrandVoice(rawBrandName?: string | null): {
  hasNamedBrand: boolean;
  displayName: string | null;
  phrase: string;
} {
  const cleaned = (rawBrandName || '').trim().replace(/\s+/g, ' ');
  if (!cleaned) {
    return { hasNamedBrand: false, displayName: null, phrase: 'your creator voice' };
  }

  const lower = cleaned.toLowerCase();
  const isGeneric =
    lower === 'your creator' ||
    lower === 'my workspace' ||
    lower === 'default workspace' ||
    lower === 'creator studio' ||
    lower === 'personal brand';

  const wordCount = cleaned.split(' ').length;
  const looksLikeSentence =
    cleaned.length > 36 ||
    wordCount > 4 ||
    /[.,;!?]/.test(cleaned) ||
    BIO_SENTENCE_PREFIX_RE.test(cleaned);

  if (isGeneric || looksLikeSentence) {
    return { hasNamedBrand: false, displayName: null, phrase: 'your creator voice' };
  }

  const possessive = /s$/i.test(cleaned) ? `${cleaned}'` : `${cleaned}'s`;
  return {
    hasNamedBrand: true,
    displayName: cleaned,
    phrase: `${possessive} voice`,
  };
}

function extractPrimaryNicheTokens(label: string): Set<string> {
  const stopWords = new Set(['and', 'the', 'for', 'with', 'craft', 'studio', 'content', 'creator']);
  return new Set(
    label
      .toLowerCase()
      .replace(/[^a-z0-9\s]/g, ' ')
      .split(/\s+/)
      .filter((tok) => tok.length >= 4 && !stopWords.has(tok))
  );
}

/**
 * Deduplicates creator niche labels so a canonical preset label like
 * "Filmmaking & Visual Craft" does not sit redundantly beside a Quick-Start
 * niche like "Filmmaking & Video". Prefers the user's explicit/custom label
 * when two entries share the same primary root topic.
 */
export function dedupeCreatorNicheLabels(
  presetLabels: readonly string[],
  customLabels: readonly string[] = []
): string[] {
  const cleanCustom = customLabels
    .map((s) => s.trim().replace(/\s+/g, ' '))
    .filter((s) => s.length >= 2);
  const cleanPresets = presetLabels
    .map((s) => s.trim().replace(/\s+/g, ' '))
    .filter((s) => s.length >= 2);

  // Build token sets from explicit/custom niches first so redundant generic preset labels are dropped
  const customTokenSets = cleanCustom.map((label) => ({
    lower: label.toLowerCase(),
    tokens: extractPrimaryNicheTokens(label),
  }));

  const keptPresets = cleanPresets.filter((preset) => {
    const pLower = preset.toLowerCase();
    const pTokens = extractPrimaryNicheTokens(preset);
    for (const c of customTokenSets) {
      if (c.lower === pLower) return false;
      // If a preset's primary leading keyword (e.g. "filmmaking", "fitness", "cooking", "beauty", "travel", "finance")
      // already appears in the explicit custom niche, drop the redundant preset label
      const pFirst = Array.from(pTokens)[0];
      if (pFirst && c.tokens.has(pFirst)) {
        return false;
      }
    }
    return true;
  });

  const result: string[] = [];
  const seenLower = new Set<string>();
  for (const label of [...keptPresets, ...cleanCustom]) {
    const key = label.toLowerCase();
    if (seenLower.has(key)) continue;
    seenLower.add(key);
    result.push(label);
  }
  return result;
}
