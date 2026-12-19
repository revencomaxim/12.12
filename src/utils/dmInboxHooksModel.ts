import type { ProductionFormat, ScriptBlueprint } from '../types/script';
import type { VaultHookCategory, VaultHookItem } from '../data/vaultHookBank';
import type { DmCommandMode, DmInboxItem, DmTailoredConceptItem } from '../components/InstagramDmInboxView';
import {
  classifyScriptHookPattern,
  extractPrimaryHookText,
  formatCompactMetric,
} from './performancePlaybookModel';

export type ReusableHookSource = 'dm_pattern' | 'dm_hook' | 'winning_script' | 'vault' | 'custom';
export type ReusableHookSourceFilter = 'all' | 'pinned' | 'dm' | 'winning' | 'vault';

export interface ReusableIdeaHookItem {
  id: string;
  text: string;
  title: string;
  source: ReusableHookSource;
  sourceLabel: string;
  category: string;
  productionFormat: ProductionFormat;
  badgeText?: string;
  metricLabel?: string;
  sourceUrl?: string | null;
  createdAt?: string;
  dmItemId?: string;
  scriptId?: string;
  conceptRef?: DmTailoredConceptItem;
}

export interface DmGrowthCommandPreset {
  id: DmCommandMode;
  command: string;
  label: string;
  description: string;
  sampleDm: string;
  outputLabel: string;
}

export interface DmReplyAutomationTemplate {
  id: string;
  triggerKeyword: string;
  goal: string;
  publicReplyHint: string;
  dmReplyBody: string;
}

export interface DmInboxSummaryMetrics {
  totalDmItems: number;
  readyDmCount: number;
  processingDmCount: number;
  reusableHooksCount: number;
  winningHooksCount: number;
  pinnedCount: number;
  extractedPatternsCount: number;
}

const PINNED_HOOKS_STORAGE_PREFIX = 'ytm_dm_pinned_hooks_v1_';

export function loadPinnedDmHookIds(userId: string): string[] {
  if (typeof window === 'undefined' || !window.localStorage) return [];
  try {
    const raw = window.localStorage.getItem(`${PINNED_HOOKS_STORAGE_PREFIX}${userId || 'local'}`);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed.filter((x): x is string => typeof x === 'string') : [];
  } catch {
    return [];
  }
}

export function savePinnedDmHookIds(userId: string, ids: string[]): void {
  if (typeof window === 'undefined' || !window.localStorage) return;
  try {
    const unique = Array.from(new Set(ids.filter(Boolean))).slice(0, 200);
    window.localStorage.setItem(
      `${PINNED_HOOKS_STORAGE_PREFIX}${userId || 'local'}`,
      JSON.stringify(unique)
    );
  } catch {
    // Ignore storage quota errors in restricted preview contexts
  }
}

function normalizeHookKey(text: string): string {
  return text
    .toLowerCase()
    .replace(/[^\p{L}\p{N}\s]+/gu, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

export function buildDmGrowthCommandPresets(botHandle: string): DmGrowthCommandPreset[] {
  const safeHandle = (botHandle || 'youtumaxapp').replace(/^@+/, '').trim() || 'youtumaxapp';
  return [
    {
      id: 'default',
      command: 'share reel',
      label: 'Full Breakdown + 3 Concepts',
      description: 'Forward any public Reel with no extra word to get 3 tailored shoot concepts.',
      sampleDm: `Send Reel to @${safeHandle}`,
      outputLabel: '3 Tailored Concepts',
    },
    {
      id: 'hook',
      command: 'hook',
      label: '5 Brand-Adapted Hooks',
      description: 'Add the word "hook" in the DM note to extract the template + 5 niche openers.',
      sampleDm: 'hook — adapt for my audience',
      outputLabel: '5 Hooks + Pattern',
    },
    {
      id: 'lighting',
      command: 'lighting',
      label: 'Lighting & Gear Breakdown',
      description: 'Add "lighting" to dissect key light direction, lens depth, palette, and solo gear.',
      sampleDm: 'lighting — replicate solo',
      outputLabel: 'Look & Gear Sheet',
    },
    {
      id: 'board',
      command: 'board',
      label: 'Auto-Build 3-Zone Board',
      description: 'Add "board" to spin the Reel into a 3-zone Strategy Board ready for filming.',
      sampleDm: 'board — weekly sprint',
      outputLabel: 'Strategy Board',
    },
  ];
}

export const DM_REPLY_AUTOMATION_TEMPLATES: readonly DmReplyAutomationTemplate[] = [
  {
    id: 'tpl-blueprint',
    triggerKeyword: 'BLUEPRINT',
    goal: 'Comment-to-DM Lead Magnet',
    publicReplyHint: 'Reply to comment: "Sent! Check your DM requests 👀"',
    dmReplyBody:
      'Hey! Here is the exact 3-step breakdown I mentioned in the Reel:\n1) Lead with the tension in the first 2 seconds\n2) Cut every filler frame before the proof\n3) End with a save-worthy summary\nWant the full script template?',
  },
  {
    id: 'tpl-hooks',
    triggerKeyword: 'HOOKS',
    goal: 'Save & Share Booster',
    publicReplyHint: 'Reply to comment: "Just dropped the hook list in your DMs!"',
    dmReplyBody:
      'Thanks for commenting! Here are my 3 highest-converting hook starters right now:\n• "Stop making this mistake if you want [result]"\n• "Unpopular truth about [topic] nobody shares"\n• "I tested [X] for 7 days — here is what actually moved the needle"',
  },
  {
    id: 'tpl-gear',
    triggerKeyword: 'SETUP',
    goal: 'Gear & Creator Trust Builder',
    publicReplyHint: 'Reply to comment: "Sent the exact camera + lighting setup!"',
    dmReplyBody:
      'Here is my simple solo setup from the video:\n• Camera at eye level, 1–2 steps from the window\n• One soft key light 45° off-axis + dark wall behind\n• Lapel mic close to chest for crisp voice presence\nLet me know which part you are upgrading first!',
  },
  {
    id: 'tpl-collab',
    triggerKeyword: 'START',
    goal: 'Warm Lead Qualification',
    publicReplyHint: 'Reply to comment: "Sending a quick question in DMs!"',
    dmReplyBody:
      'Appreciate you reaching out! Quick question so I send the right resource — what is the #1 bottleneck slowing your content right now: hooks, filming consistency, or turning views into clients?',
  },
];

export function buildReusableHooksAndIdeas(params: {
  dmItems: DmInboxItem[];
  scripts?: ScriptBlueprint[];
  savedVaultHooks?: VaultHookItem[];
  customVaultHooks?: VaultHookItem[];
}): ReusableIdeaHookItem[] {
  const { dmItems, scripts = [], savedVaultHooks = [], customVaultHooks = [] } = params;
  const results: ReusableIdeaHookItem[] = [];
  const seenTextKeys = new Set<string>();

  const pushUnique = (item: ReusableIdeaHookItem) => {
    const cleanText = (item.text || '').replace(/\s+/g, ' ').trim();
    if (!cleanText || cleanText.length < 4) return;
    const key = normalizeHookKey(cleanText);
    if (!key || seenTextKeys.has(key)) return;
    seenTextKeys.add(key);
    results.push({ ...item, text: cleanText });
  };

  // 1. Winning / Breakout & logged script hooks first (proven results!)
  const activeScripts = scripts.filter((s) => !s.archived);
  const winningScripts = [...activeScripts]
    .filter((s) => s.performanceLog?.outcome === 'banger' || s.performanceLog?.outcome === 'solid')
    .sort((a, b) => {
      const aBanger = a.performanceLog?.outcome === 'banger' ? 1 : 0;
      const bBanger = b.performanceLog?.outcome === 'banger' ? 1 : 0;
      if (bBanger !== aBanger) return bBanger - aBanger;
      return (b.performanceLog?.views || 0) - (a.performanceLog?.views || 0);
    });

  for (const script of winningScripts) {
    const hookText = extractPrimaryHookText(script);
    const isBreakout = script.performanceLog?.outcome === 'banger';
    const views = script.performanceLog?.views;
    const saves = script.performanceLog?.saves;
    const metricParts: string[] = [];
    if (typeof views === 'number' && views > 0) metricParts.push(`${formatCompactMetric(views)} views`);
    if (typeof saves === 'number' && saves > 0) metricParts.push(`${formatCompactMetric(saves)} saves`);

    pushUnique({
      id: `win-script-${script.id}`,
      text: hookText,
      title: script.title || 'Winning Script',
      source: 'winning_script',
      sourceLabel: isBreakout ? 'Breakout Hook' : 'Proven Script',
      category: classifyScriptHookPattern(script),
      productionFormat: script.productionFormat || 'talking_head',
      badgeText: isBreakout ? 'Breakout' : 'Solid',
      metricLabel: metricParts.join(' · ') || undefined,
      scriptId: script.id,
      createdAt: script.performanceLog?.loggedAt || script.updatedAt,
    });
  }

  // 2. DM Extracted Structural Hook Patterns + Adapted Hooks + Concept Hooks
  for (const dm of dmItems) {
    if (dm.archived) continue;
    const pattern = dm.extracted_hook_template_json;
    if (pattern?.template) {
      pushUnique({
        id: `dm-pattern-${dm.id}`,
        text: pattern.template,
        title: dm.sender_note || dm.blueprint_summary_json?.hookMechanic || 'DM Hook Pattern',
        source: 'dm_pattern',
        sourceLabel: 'DM Pattern',
        category: pattern.category || 'DM Extracted',
        productionFormat: pattern.formats?.[0] || dm.blueprint_summary_json?.formatDetected || 'talking_head',
        badgeText: pattern.psychologyTag || 'Template',
        sourceUrl: dm.source_url,
        createdAt: dm.created_at,
        dmItemId: dm.id,
      });
    }

    if (Array.isArray(dm.adapted_hooks_json)) {
      dm.adapted_hooks_json.forEach((line, idx) => {
        pushUnique({
          id: `dm-adapted-${dm.id}-${idx}`,
          text: line,
          title: dm.tailored_concepts_json?.[0]?.title || dm.sender_note || `DM Hook #${idx + 1}`,
          source: 'dm_hook',
          sourceLabel: 'DM Adapted',
          category: 'Hook Mode',
          productionFormat: dm.blueprint_summary_json?.formatDetected || 'talking_head',
          sourceUrl: dm.source_url,
          createdAt: dm.created_at,
          dmItemId: dm.id,
        });
      });
    }

    if (Array.isArray(dm.tailored_concepts_json)) {
      dm.tailored_concepts_json.forEach((concept, idx) => {
        if (!concept?.hook) return;
        pushUnique({
          id: `dm-concept-${dm.id}-${concept.id || idx}`,
          text: concept.hook,
          title: concept.title || `Concept ${idx + 1}`,
          source: 'dm_hook',
          sourceLabel: 'DM Concept',
          category: concept.productionFormat === 'cinematic_visual' ? 'Visual Hook' : 'Tailored Hook',
          productionFormat: concept.productionFormat || 'talking_head',
          sourceUrl: dm.source_url,
          createdAt: dm.created_at,
          dmItemId: dm.id,
          conceptRef: concept,
        });
      });
    }
  }

  // 3. Custom Vault Hooks created/saved by the user
  for (const hook of customVaultHooks) {
    pushUnique({
      id: `custom-vault-${hook.id}`,
      text: hook.template,
      title: hook.psychologyTag || hook.category,
      source: 'custom',
      sourceLabel: 'Saved Custom',
      category: hook.category,
      productionFormat: hook.formats?.[0] || 'talking_head',
      badgeText: hook.psychologyTag,
      createdAt: hook.createdAt,
    });
  }

  // 4. Bookmarked Vault Hook Bank items
  for (const hook of savedVaultHooks) {
    pushUnique({
      id: `vault-${hook.id}`,
      text: hook.template,
      title: hook.psychologyTag || hook.category,
      source: 'vault',
      sourceLabel: 'Hook Bank',
      category: hook.category,
      productionFormat: hook.formats?.[0] || 'talking_head',
      badgeText: hook.psychologyTag,
    });
  }

  return results;
}

export function filterDmInboxItems(
  items: DmInboxItem[],
  options: { query?: string; modeFilter?: 'all' | DmCommandMode }
): DmInboxItem[] {
  const q = (options.query || '').trim().toLowerCase();
  const modeFilter = options.modeFilter || 'all';

  return items.filter((item) => {
    const itemMode: DmCommandMode = item.command_mode || 'default';
    if (modeFilter !== 'all' && itemMode !== modeFilter) return false;
    if (!q) return true;

    const haystacks: string[] = [
      item.sender_note || '',
      item.source_url || '',
      item.blueprint_summary_json?.hookMechanic || '',
      item.blueprint_summary_json?.whyItWorked || '',
      item.blueprint_summary_json?.pacingNotes || '',
      item.extracted_hook_template_json?.template || '',
      item.extracted_hook_template_json?.psychologyTag || '',
      ...(Array.isArray(item.adapted_hooks_json) ? item.adapted_hooks_json : []),
      ...(Array.isArray(item.tailored_concepts_json)
        ? item.tailored_concepts_json.flatMap((c) => [c.title || '', c.hook || '', c.angleSummary || ''])
        : []),
    ];
    return haystacks.some((s) => s.toLowerCase().includes(q));
  });
}

export function filterReusableHooks(
  items: ReusableIdeaHookItem[],
  options: { query?: string; sourceFilter?: ReusableHookSourceFilter; pinnedIds?: string[] }
): ReusableIdeaHookItem[] {
  const q = (options.query || '').trim().toLowerCase();
  const sourceFilter = options.sourceFilter || 'all';
  const pinnedSet = new Set(options.pinnedIds || []);

  const filtered = items.filter((item) => {
    const isPinned = pinnedSet.has(item.id);
    if (sourceFilter === 'pinned' && !isPinned) return false;
    if (sourceFilter === 'dm' && item.source !== 'dm_pattern' && item.source !== 'dm_hook') {
      return false;
    }
    if (sourceFilter === 'winning' && item.source !== 'winning_script') return false;
    if (sourceFilter === 'vault' && item.source !== 'vault' && item.source !== 'custom') {
      return false;
    }
    if (!q) return true;
    return (
      item.text.toLowerCase().includes(q) ||
      item.title.toLowerCase().includes(q) ||
      item.category.toLowerCase().includes(q) ||
      (item.badgeText || '').toLowerCase().includes(q) ||
      item.sourceLabel.toLowerCase().includes(q)
    );
  });

  // Float pinned items to top while preserving relative priority order
  return [...filtered].sort((a, b) => {
    const aPin = pinnedSet.has(a.id) ? 1 : 0;
    const bPin = pinnedSet.has(b.id) ? 1 : 0;
    return bPin - aPin;
  });
}

export function buildConceptFromReusableHook(item: ReusableIdeaHookItem): DmTailoredConceptItem {
  if (item.conceptRef) return item.conceptRef;
  return {
    id: `reused-${item.id}`,
    title: item.title && item.title.length > 3 ? item.title : item.text.slice(0, 56),
    productionFormat: item.productionFormat || 'talking_head',
    hook: item.text,
    angleSummary: `Reused from ${item.sourceLabel} (${item.category}). Tighten Beat 2 with one concrete proof example and end with a single save or comment CTA.`,
    beats: [
      {
        id: `${item.id}-b1`,
        label: 'Hook',
        timing: '0-3s',
        visualDirection: 'Tight eye-level opener with zero warm-up.',
        audioOrDialogue: item.text,
        onScreenText: item.text.slice(0, 48),
      },
      {
        id: `${item.id}-b2`,
        label: 'Tension / Proof',
        timing: '3-15s',
        visualDirection: 'Show concrete before/after or rapid visual proof.',
        audioOrDialogue: 'Here is why this matters and the exact shift that flips the outcome.',
      },
      {
        id: `${item.id}-b3`,
        label: 'Action Steps',
        timing: '15-35s',
        visualDirection: 'Fast cuts every 2-3 seconds with crisp text callouts.',
        audioOrDialogue: 'Break down the 2-3 practical moves your viewer can execute today.',
      },
      {
        id: `${item.id}-b4`,
        label: 'CTA',
        timing: '35-42s',
        visualDirection: 'Hold eye contact and point to comment/save overlay.',
        audioOrDialogue: 'Save this for your next shoot and comment your niche for part two.',
      },
    ],
  };
}

export function computeDmInboxSummaryMetrics(params: {
  dmItems: DmInboxItem[];
  reusableHooks: ReusableIdeaHookItem[];
  pinnedIds: string[];
}): DmInboxSummaryMetrics {
  const activeDms = params.dmItems.filter((d) => !d.archived);
  const pinnedSet = new Set(params.pinnedIds);
  return {
    totalDmItems: activeDms.length,
    readyDmCount: activeDms.filter((d) => d.status === 'ready').length,
    processingDmCount: activeDms.filter((d) => d.status === 'processing').length,
    reusableHooksCount: params.reusableHooks.length,
    winningHooksCount: params.reusableHooks.filter((h) => h.source === 'winning_script').length,
    pinnedCount: params.reusableHooks.filter((h) => pinnedSet.has(h.id)).length,
    extractedPatternsCount: activeDms.filter((d) => Boolean(d.extracted_hook_template_json?.template))
      .length,
  };
}

export function makeCustomVaultHookRecord(params: {
  text: string;
  category?: VaultHookCategory;
  psychologyTag?: string;
}): VaultHookItem {
  const clean = params.text.trim();
  return {
    id: `dm-custom-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
    category: params.category || 'Curiosity Gap & Open Loop',
    template: clean,
    formats: ['talking_head', 'voiceover_broll'],
    psychologyTag: params.psychologyTag || 'Quick Save',
    isCustom: true,
    createdAt: new Date().toISOString(),
  };
}
