import type { ScriptBlueprint } from '../types/script.ts';

export interface BriefDraftSnapshot {
  expressTopic: string;
  expressProof: string;
  expressVideoGoal?: string;
  expressDeliveryFormat?: string;
  expressDurationMode?: 'match_reel' | number;
  briefKeyPoints?: string[];
  updatedAt: number;
}

export function buildBriefDraftStorageKey(reelId: string): string {
  const cleanId = String(reelId || '').trim() || 'scratch';
  return `ytm_brief_draft_${cleanId}`;
}

export function saveBriefDraftToSession(
  storage: Pick<Storage, 'setItem' | 'removeItem'> | null | undefined,
  reelId: string | null | undefined,
  draft: Omit<BriefDraftSnapshot, 'updatedAt'> & { updatedAt?: number }
): boolean {
  if (!storage || !reelId) return false;
  const key = buildBriefDraftStorageKey(reelId);
  const topic = String(draft.expressTopic || '');
  const proof = String(draft.expressProof || '');
  const keyPoints = Array.isArray(draft.briefKeyPoints)
    ? draft.briefKeyPoints.map((p) => String(p || '').trim()).filter(Boolean)
    : [];

  if (!topic.trim() && !proof.trim() && keyPoints.length === 0) {
    try {
      storage.removeItem(key);
    } catch {
      // ignore storage errors
    }
    return false;
  }

  const payload: BriefDraftSnapshot = {
    expressTopic: topic,
    expressProof: proof,
    expressVideoGoal: draft.expressVideoGoal,
    expressDeliveryFormat: draft.expressDeliveryFormat,
    expressDurationMode: draft.expressDurationMode,
    briefKeyPoints: keyPoints,
    updatedAt: typeof draft.updatedAt === 'number' ? draft.updatedAt : Date.now(),
  };

  try {
    storage.setItem(key, JSON.stringify(payload));
    return true;
  } catch {
    return false;
  }
}

export function loadBriefDraftFromSession(
  storage: Pick<Storage, 'getItem'> | null | undefined,
  reelId: string | null | undefined
): BriefDraftSnapshot | null {
  if (!storage || !reelId) return null;
  try {
    const raw = storage.getItem(buildBriefDraftStorageKey(reelId));
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<BriefDraftSnapshot>;
    if (!parsed || typeof parsed !== 'object') return null;
    const expressTopic = typeof parsed.expressTopic === 'string' ? parsed.expressTopic : '';
    const expressProof = typeof parsed.expressProof === 'string' ? parsed.expressProof : '';
    const briefKeyPoints = Array.isArray(parsed.briefKeyPoints)
      ? parsed.briefKeyPoints.map((p) => String(p || '').trim()).filter(Boolean)
      : [];
    if (!expressTopic.trim() && !expressProof.trim() && briefKeyPoints.length === 0) {
      return null;
    }
    return {
      expressTopic,
      expressProof,
      expressVideoGoal:
        typeof parsed.expressVideoGoal === 'string' ? parsed.expressVideoGoal : undefined,
      expressDeliveryFormat:
        typeof parsed.expressDeliveryFormat === 'string'
          ? parsed.expressDeliveryFormat
          : undefined,
      expressDurationMode:
        parsed.expressDurationMode === 'match_reel' ||
        typeof parsed.expressDurationMode === 'number'
          ? parsed.expressDurationMode
          : undefined,
      briefKeyPoints,
      updatedAt: typeof parsed.updatedAt === 'number' ? parsed.updatedAt : Date.now(),
    };
  } catch {
    return null;
  }
}

export function clearBriefDraftFromSession(
  storage: Pick<Storage, 'removeItem'> | null | undefined,
  reelId: string | null | undefined
): void {
  if (!storage || !reelId) return;
  try {
    storage.removeItem(buildBriefDraftStorageKey(reelId));
  } catch {
    // ignore storage errors
  }
}

export function cloneScriptBlueprintForDuplicate(
  source: ScriptBlueprint,
  copySuffix = ' (Copy)',
  options?: { id?: string; nowIso?: string }
): ScriptBlueprint {
  const newId =
    options?.id ||
    (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function'
      ? crypto.randomUUID()
      : `script-${Date.now()}-${Math.random().toString(36).slice(2, 10)}`);
  const nowIso = options?.nowIso || new Date().toISOString();
  const baseTitle = String(source.title || '').trim() || 'Untitled Script';
  const normalizedSuffix = copySuffix.startsWith(' ') ? copySuffix : ` ${copySuffix}`;
  const nextTitle = baseTitle.endsWith(normalizedSuffix)
    ? baseTitle
    : `${baseTitle}${normalizedSuffix}`;

  const cloned: ScriptBlueprint = JSON.parse(JSON.stringify(source));
  cloned.id = newId;
  cloned.title = nextTitle;
  cloned.createdAt = nowIso;
  cloned.updatedAt = nowIso;
  cloned.archived = false;
  delete cloned.googleDocId;
  delete cloned.googleDocUrl;
  delete cloned.reviewFeedback;
  return cloned;
}

export function stripLeadingBulletMarkers(raw: string): string {
  return String(raw || '')
    .replace(/^[\s•●▪◦‣⁃\-*—–]+/u, '')
    .replace(/\s+/g, ' ')
    .trim();
}

export function deduplicateMindmapBullets(lines: string[], maxItems = 4): string[] {
  const seen = new Set<string>();
  const out: string[] = [];
  for (const raw of lines) {
    const clean = stripLeadingBulletMarkers(raw);
    if (!clean) continue;
    const key = clean.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    out.push(clean);
    if (out.length >= maxItems) break;
  }
  return out;
}

export function filterNonDuplicateHighlights(
  content: string | null | undefined,
  highlights: string[] | null | undefined
): string[] {
  if (!Array.isArray(highlights) || highlights.length === 0) return [];
  const contentNormSet = new Set(
    String(content || '')
      .split(/\r?\n/)
      .map((line) => stripLeadingBulletMarkers(line).toLowerCase())
      .filter(Boolean)
  );
  const fullContentNorm = stripLeadingBulletMarkers(String(content || '')).toLowerCase();
  const seen = new Set<string>();
  const result: string[] = [];
  for (const item of highlights) {
    const clean = stripLeadingBulletMarkers(item);
    if (!clean) continue;
    const key = clean.toLowerCase();
    if (seen.has(key)) continue;
    if (contentNormSet.has(key)) continue;
    if (fullContentNorm && fullContentNorm.includes(key)) continue;
    seen.add(key);
    result.push(clean);
  }
  return result;
}

function parseHexToHsl(hex: string): { h: number; s: number; l: number } | null {
  const clean = hex.replace(/^#/, '').trim();
  if (!/^[0-9a-f]{6}$/i.test(clean)) return null;
  const r = parseInt(clean.slice(0, 2), 16) / 255;
  const g = parseInt(clean.slice(2, 4), 16) / 255;
  const b = parseInt(clean.slice(4, 6), 16) / 255;
  const max = Math.max(r, g, b);
  const min = Math.min(r, g, b);
  const l = (max + min) / 2;
  if (max === min) return { h: 0, s: 0, l };
  const d = max - min;
  const s = l > 0.5 ? d / (2 - max - min) : d / (max + min);
  let h = 0;
  if (max === r) h = ((g - b) / d + (g < b ? 6 : 0)) * 60;
  else if (max === g) h = ((b - r) / d + 2) * 60;
  else h = ((r - g) / d + 4) * 60;
  return { h, s, l };
}

export function sanitizeObsidianBoardAccentColor(color?: string | null): string {
  const raw = String(color || '').trim();
  if (!raw) return '#2A2D35';
  const hsl = parseHexToHsl(raw);
  if (hsl && hsl.s >= 0.35 && hsl.h >= 18 && hsl.h <= 64) {
    return '#2A2D35';
  }
  const rgbMatch = raw.match(/rgba?\(\s*(\d+)\s*,\s*(\d+)\s*,\s*(\d+)/i);
  if (rgbMatch) {
    const r = Number(rgbMatch[1]);
    const g = Number(rgbMatch[2]);
    const b = Number(rgbMatch[3]);
    if (r >= 200 && g >= 115 && g <= 220 && b <= 110) {
      return '#2A2D35';
    }
  }
  return raw;
}

const STALE_BOARD_ONBOARDING_RE = /Next Step\s*→|AI Suggest Next|at the top of the board/i;

export function sanitizeLegacyBoardOnboardingCopy(
  text?: string | null,
  replacement?: string
): string {
  const raw = String(text || '');
  if (!raw || !STALE_BOARD_ONBOARDING_RE.test(raw)) return raw;
  if (replacement) return replacement;
  return raw
    .replace(
      /Click\s+\*{0,2}"?Next Step\s*→"?\*{0,2}\s+or\s+\*{0,2}"?AI Suggest Next"?\*{0,2}\s*(?:at the top of the board)?[^.\n]*\.?/gi,
      'Use the bottom toolbar to add notes, links, or media, click Mindmap on any card to expand branches, or message the AI Agent card directly.'
    )
    .replace(
      /["']?Next Step\s*→["']?\s*(?:or|\/)\s*["']?AI Suggest Next["']?/gi,
      'Mindmap or the bottom toolbar'
    )
    .replace(/Next Step\s*→/gi, 'Mindmap')
    .replace(/AI Suggest Next/gi, 'Mindmap');
}
