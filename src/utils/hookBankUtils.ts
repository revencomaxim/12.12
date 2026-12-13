export interface HookAdaptUiCopy {
  modalBadge: string;
  ctaLabel: string;
  loadingLabel: string;
  helperSubtitle: string;
}

/**
 * Computes exact copy for the Vault Hook Bank adaptation modal so toggling
 * "Apply Creator Voice DNA" ON vs. OFF updates the CTA, loading state, badge,
 * and helper subtext consistently with zero misleading "Voice DNA" copy when OFF.
 */
export function getHookAdaptUiCopy(
  applyVoiceDna: boolean,
  hasExistingResults = false,
): HookAdaptUiCopy {
  if (applyVoiceDna) {
    return {
      modalBadge: 'Subject & Voice DNA Adaptation Engine',
      ctaLabel: hasExistingResults ? 'Regenerate with Voice DNA' : 'Adapt with Voice DNA',
      loadingLabel: 'Adapting with Voice DNA...',
      helperSubtitle:
        'Generates 3 variations grounded in your Creator Voice DNA (Sharp Direct · High-Tension · Visual/Cinematic Twist)',
    };
  }
  return {
    modalBadge: 'Structural Hook Adaptation Engine',
    ctaLabel: hasExistingResults ? 'Regenerate Hooks' : 'Generate Hooks',
    loadingLabel: 'Generating Hooks...',
    helperSubtitle:
      'Generates 3 pure structural variations for your subject without Creator Voice DNA',
  };
}

function stripRawTemplateBrackets(input: string): string {
  return input
    .replace(/\[[^\]]*\]/g, '')
    .replace(/\s{2,}/g, ' ')
    .replace(/\s+([.,!?;:])/g, '$1')
    .trim();
}

export interface HookBankScriptMeta {
  title: string;
  goal: string;
}

/**
 * Formats a clean, human-readable Script Studio title and Episode Goal when a user
 * sends an adapted Hook Bank variation into Script Studio — stripping raw bracketed
 * template boilerplate like "Adapted from Vault Hook Bank (...): If you have [SPECIFIC TOOL]".
 */
export function formatHookBankScriptMeta(params: {
  subject: string;
  hookText?: string;
  styleLabel?: string;
  category?: string;
}): HookBankScriptMeta {
  const cleanSubject = stripRawTemplateBrackets(String(params.subject || '')).slice(0, 80);
  const cleanStyle = stripRawTemplateBrackets(String(params.styleLabel || '')).slice(0, 32);
  const cleanCategory = stripRawTemplateBrackets(String(params.category || '')).slice(0, 48);
  const cleanHook = stripRawTemplateBrackets(
    String(params.hookText || '')
      .replace(/^VISUAL:\s*/i, '')
      .replace(/\s*·\s*ON-SCREEN:.*$/i, '')
      .replace(/^["'“”]+|["'“”]+$/g, ''),
  );

  const baseTitle =
    cleanSubject.length >= 6
      ? cleanSubject.slice(0, 52).trim()
      : cleanHook.slice(0, 52).trim() || 'Short-Form Hook Concept';

  const title = cleanStyle ? `${baseTitle} — ${cleanStyle}` : baseTitle;

  const subjectPhrase = cleanSubject || baseTitle;
  const anglePhrase = cleanCategory ? `${cleanCategory.toLowerCase()} hook` : 'high-retention hook';
  const goal = `Deliver a ${anglePhrase} focused on ${subjectPhrase}, proving the payoff visually in the first 3 seconds.`;

  return { title, goal };
}

export const HOOK_BANK_PAGE_SIZE = 30;

export function sliceHookBankBatch<T>(
  filteredItems: ReadonlyArray<T>,
  visibleCount: number
): {
  visibleItems: T[];
  hasMore: boolean;
  remainingCount: number;
} {
  const safeCount = Math.max(0, Math.floor(visibleCount));
  const visibleItems = filteredItems.slice(0, safeCount);
  const remainingCount = Math.max(0, filteredItems.length - visibleItems.length);
  return {
    visibleItems,
    hasMore: remainingCount > 0,
    remainingCount,
  };
}

