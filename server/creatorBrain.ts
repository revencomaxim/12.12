import type { SupabaseClient } from '@supabase/supabase-js';
import {
  buildAntiFabricationAndGroundingPrompt,
  buildCanonicalRouteManifestPrompt,
  computeSpokenRuntime,
  countSpokenWords,
  sanitizeAgentOutputHygiene,
  sanitizeTabooWordsDeterministic,
  scanTextForTabooWords,
} from './aiPolicyGates.ts';
import {
  retrieveViralPatternContext,
  type RetrieveViralPatternParams,
} from './viralPatternRetriever.ts';
import type {
  NicheLearningItemRow,
  UserNichePlaybookRow,
  ViralPatternRow,
} from '../src/types/nicheLearning.ts';
import { stripMarkdownPlainText } from '../src/utils/markdownDisplay.ts';

export type BrainTaskType =
  | 'script_studio'
  | 'brainstorm'
  | 'global_agent'
  | 'agent_board'
  | 'hook_bank'
  | 'carousels'
  | 'ig_stories'
  | 'repurpose'
  | 'storyboard'
  | 'video_analyzer'
  | 'voice_mirror';

export type ViralPatternMode = 'respect_and_debate' | 'strict_lock' | 'full_viral_remix';

export interface BrainDnaSnapshot {
  brandName: string;
  handle: string;
  primaryNiche: string;
  subNiches: string[];
  targetAudience: string;
  coreOffers: string;
  toneOfVoice: string;
  gearFormat: string;
  nle: string;
  visualVibe: string;
  contentOutputLanguage: string;
  wpm: number;
  tabooWords: string[];
  viralPatternMode: ViralPatternMode;
  filmingSlots: string[];
  publishingFrequency: string;
  creatorMemoryRules: string[];
}

export interface CreatorBrainWorkspaceSummary {
  notesCount?: number;
  scriptsCount?: number;
  recentScriptTitles?: string[];
  upcomingFilmingSlots?: string[];
}

export interface CreatorBrainContext {
  userId: string;
  profileId: string;
  taskType: BrainTaskType;
  dna: BrainDnaSnapshot;
  playbook: UserNichePlaybookRow | null;
  personalWinners: ViralPatternRow[];
  nichePatterns: NicheLearningItemRow[];
  workspaceSummary?: CreatorBrainWorkspaceSummary;
  playbookStatus: 'active' | 'empty' | 'unavailable';
}

export interface BuildBrainContextParams {
  userId: string;
  profileId: string;
  taskType: BrainTaskType;
  creatorDna?: Record<string, unknown> | null;
  formatHint?: string;
  goalHint?: string;
  workspaceSummary?: CreatorBrainContext['workspaceSummary'];
  supabaseClient?: SupabaseClient | null;
  retrieveContextFn?: (params: RetrieveViralPatternParams) => Promise<{
    playbook: UserNichePlaybookRow | null;
    personalWinners: ViralPatternRow[];
    nichePatterns: NicheLearningItemRow[];
  }>;
}

const MIN_PATTERN_VIEWS_FLOOR = 25_000;

const PROTECTED_JSON_KEYS = new Set<string>([
  'id',
  'job_id',
  'pattern_id',
  'user_id',
  'profile_id',
  'url',
  'sourceUrl',
  'source_url',
  'thumbnailUrl',
  'thumbnail_url',
  'source_shortcode',
  'shortcode',
  'handle',
  'color',
  'hex',
  'primaryColor',
  'secondaryColor',
  'primaryAccentHex',
  'secondaryAccentHex',
  'font',
  'status',
  'platform',
  'format_subtype',
  'analysis_source',
  'timestamp',
  'time',
  'createdAt',
  'created_at',
  'updatedAt',
  'updated_at',
]);

function asRecord(val: unknown): Record<string, unknown> | null {
  return val && typeof val === 'object' && !Array.isArray(val)
    ? (val as Record<string, unknown>)
    : null;
}

function cleanFullString(val: unknown): string {
  if (typeof val !== 'string') return '';
  return val.replace(/\s+/g, ' ').trim();
}

function firstNonEmptyString(...values: unknown[]): string {
  for (const val of values) {
    const cleaned = cleanFullString(val);
    if (cleaned) return cleaned;
  }
  return '';
}

function normalizeHandle(raw: unknown): string {
  const cleaned = cleanFullString(raw).replace(/^@+/, '').trim();
  if (!cleaned) return '';
  const lower = cleaned.toLowerCase();
  if (lower === 'creator' || lower === 'handle' || lower === 'username') return '';
  return cleaned;
}

function normalizeStringList(raw: unknown, limit = 30): string[] {
  const out: string[] = [];
  const seen = new Set<string>();

  const pushItem = (item: unknown) => {
    const cleaned = cleanFullString(item);
    if (!cleaned) return;
    const key = cleaned.toLowerCase();
    if (seen.has(key)) return;
    seen.add(key);
    out.push(cleaned);
  };

  if (Array.isArray(raw)) {
    for (const entry of raw) {
      if (typeof entry === 'string') {
        pushItem(entry);
      } else {
        const obj = asRecord(entry);
        if (obj && typeof obj.text === 'string') {
          pushItem(obj.text);
        }
      }
      if (out.length >= limit) break;
    }
  } else if (typeof raw === 'string') {
    for (const part of raw.split(',')) {
      pushItem(part);
      if (out.length >= limit) break;
    }
  }

  return out.slice(0, limit);
}

function normalizeBrainViralPatternMode(raw: unknown): ViralPatternMode {
  const cleaned = cleanFullString(raw).toLowerCase();
  if (cleaned === 'strict_lock') return 'strict_lock';
  if (cleaned === 'full_viral_remix') return 'full_viral_remix';
  // Accepts both 'respect_and_debate' and legacy 'respect_debate' from CreatorProfileRecord
  return 'respect_and_debate';
}

function extractGearString(
  dnaObj: Record<string, unknown> | null,
  persGear: Record<string, unknown> | null
): string {
  const explicitGear = firstNonEmptyString(
    dnaObj?.gearFormat,
    dnaObj?.cameraGear,
    dnaObj?.gearSetup,
    dnaObj?.equipment
  );
  if (explicitGear) return explicitGear;

  if (!persGear) return '';
  const parts = [
    firstNonEmptyString(persGear.cameraBody),
    firstNonEmptyString(persGear.primaryLens),
    firstNonEmptyString(persGear.secondaryLens),
    firstNonEmptyString(persGear.microphone),
    firstNonEmptyString(persGear.lightingStyle),
  ].filter(Boolean);

  const primaryFormat = firstNonEmptyString(persGear.primaryFormat).replace(/_/g, ' ');
  const summary = parts.join(' · ');
  if (summary && primaryFormat) return `${summary} (${primaryFormat})`;
  return summary || primaryFormat;
}

function extractFilmingSlots(
  dnaObj: Record<string, unknown> | null,
  persChannels: Record<string, unknown> | null
): string[] {
  const candidates: unknown[] = [];
  const rawSlots = dnaObj?.filmingSlots ?? dnaObj?.exactFilmingSlots ?? dnaObj?.upcomingFilmingSlots;
  if (Array.isArray(rawSlots)) {
    for (const slot of rawSlots) {
      if (typeof slot === 'string') {
        candidates.push(slot);
      } else {
        const obj = asRecord(slot);
        if (obj) {
          const label = firstNonEmptyString(
            obj.rawLabel,
            [obj.day, obj.time].filter(Boolean).join(' ').trim()
          );
          if (label) candidates.push(label);
        }
      }
    }
  }
  const preferredDays = dnaObj?.preferredFilmingDays ?? persChannels?.preferredFilmingDays;
  if (candidates.length === 0 && Array.isArray(preferredDays)) {
    for (const day of preferredDays) {
      if (typeof day === 'string') candidates.push(day);
    }
  }
  return normalizeStringList(candidates, 14);
}

function extractCreatorMemoryRules(dnaObj: Record<string, unknown> | null): string[] {
  if (!dnaObj) return [];
  const directRules = normalizeStringList(dnaObj.creatorMemoryRules, 24);
  if (directRules.length > 0) return directRules;

  const memoryObj = asRecord(dnaObj.creatorMemory);
  if (!memoryObj) return [];

  const combined: string[] = [];
  const appendBucket = (items: unknown, prefix: string) => {
    if (!Array.isArray(items)) return;
    for (const entry of items) {
      const text =
        typeof entry === 'string'
          ? cleanFullString(entry)
          : cleanFullString(asRecord(entry)?.text);
      if (text) combined.push(`${prefix}: ${text}`);
    }
  };
  appendBucket(memoryObj.provenPatterns, 'Proven');
  appendBucket(memoryObj.avoidList, 'Avoid');
  appendBucket(memoryObj.activeContext, 'Active');
  return normalizeStringList(combined, 24);
}

export function normalizeBrainDnaSnapshot(
  rawDna?: Record<string, unknown> | null
): BrainDnaSnapshot {
  const dna = asRecord(rawDna);
  const brandIdentity = asRecord(dna?.brandIdentity);
  const voiceDna = asRecord(dna?.voiceDna);
  const brandVoiceStyle = asRecord(dna?.brandVoiceStyle);
  const personalization = asRecord(dna?.personalization);
  const persIdentity = asRecord(personalization?.identityVoice);
  const persGear = asRecord(personalization?.gearFormat);
  const persChannels = asRecord(personalization?.channelsRhythm);
  const persAi = asRecord(personalization?.aiWorkspace);

  const handle = normalizeHandle(
    firstNonEmptyString(
      dna?.handle,
      dna?.instagramHandle,
      dna?.creatorHandle,
      asRecord(dna?.aiContext)?.creatorHandle
    )
  );

  const brandName =
    firstNonEmptyString(
      dna?.brandName,
      brandIdentity?.brandName,
      dna?.name,
      handle
    ) || 'Creator Studio';

  const primaryNiche = firstNonEmptyString(
    dna?.primaryNiche,
    dna?.niche,
    asRecord(dna?.radarProfile)?.nicheLabel
  );

  const subNiches = normalizeStringList(
    dna?.subNiches ?? dna?.niches ?? dna?.interestTags ?? asRecord(dna?.radarProfile)?.interestTags,
    16
  );

  const targetAudience = firstNonEmptyString(
    dna?.targetAudience,
    brandIdentity?.targetAudience,
    brandVoiceStyle?.targetAudience
  );

  const coreOffers = firstNonEmptyString(
    dna?.coreOffers,
    dna?.coreOffer,
    dna?.offer,
    brandIdentity?.coreOffers
  );

  const toneOfVoice = firstNonEmptyString(
    dna?.toneOfVoice,
    dna?.voiceTone,
    brandIdentity?.toneOfVoice,
    brandVoiceStyle?.tone,
    asRecord(dna?.aiContext)?.voiceDnaSummary
  );

  const gearFormat = extractGearString(dna, persGear);

  const nle = firstNonEmptyString(
    dna?.nle,
    dna?.editingSoftware,
    persGear?.editingSoftware
  );

  const visualVibe = firstNonEmptyString(
    dna?.visualVibe,
    dna?.visualStyle,
    brandIdentity?.visualVibe,
    asRecord(dna?.aiContext)?.visualFramingGuidance
  );

  const contentOutputLanguage =
    firstNonEmptyString(
      dna?.contentOutputLanguage,
      dna?.outputLanguage,
      persIdentity?.contentOutputLanguage
    ) || 'English';

  const rawWpm = Number(
    dna?.wpm ?? dna?.speakingPaceWpm ?? persGear?.speakingPaceWpm ?? voiceDna?.measuredWpm
  );
  const wpm = Number.isFinite(rawWpm) && rawWpm >= 60 && rawWpm <= 260 ? Math.round(rawWpm) : 150;

  const tabooWords = normalizeStringList(
    [
      ...normalizeStringList(dna?.tabooWords, 30),
      ...normalizeStringList(persIdentity?.tabooWords, 30),
      ...normalizeStringList(voiceDna?.wordsToAvoid, 30),
      ...normalizeStringList(dna?.wordsToAvoid, 30),
    ],
    30
  );

  const viralPatternMode = normalizeBrainViralPatternMode(
    dna?.viralPatternMode ?? persAi?.viralPatternMode
  );

  const filmingSlots = extractFilmingSlots(dna, persChannels);

  const weeklyGoal = Number(dna?.weeklyPostingGoal ?? persChannels?.weeklyPostingGoal);
  const publishingFrequency =
    firstNonEmptyString(dna?.publishingFrequency, dna?.weeklyCadence) ||
    (Number.isFinite(weeklyGoal) && weeklyGoal > 0 ? `${Math.round(weeklyGoal)} posts/week` : '');

  const creatorMemoryRules = extractCreatorMemoryRules(dna);

  return {
    brandName,
    handle,
    primaryNiche,
    subNiches,
    targetAudience,
    coreOffers,
    toneOfVoice,
    gearFormat,
    nle,
    visualVibe,
    contentOutputLanguage,
    wpm,
    tabooWords,
    viralPatternMode,
    filmingSlots,
    publishingFrequency,
    creatorMemoryRules,
  };
}

export async function buildBrainContext(
  params: BuildBrainContextParams
): Promise<CreatorBrainContext> {
  const userId = cleanFullString(params.userId);
  const profileId = cleanFullString(params.profileId) || 'profile-primary';
  const dna = normalizeBrainDnaSnapshot(params.creatorDna);
  const workspaceSummary = params.workspaceSummary;

  const retrieveFn = params.retrieveContextFn || retrieveViralPatternContext;

  try {
    const retrieved = await retrieveFn({
      userId,
      profileId,
      formatHint: params.formatHint,
      goalHint: params.goalHint,
      supabaseClient: params.supabaseClient,
    });

    const playbook = retrieved?.playbook || null;
    const personalWinners = Array.isArray(retrieved?.personalWinners)
      ? retrieved.personalWinners
      : [];
    const rawNichePatterns = Array.isArray(retrieved?.nichePatterns)
      ? retrieved.nichePatterns
      : [];
    const nichePatterns = rawNichePatterns.filter((item) => {
      if (item.views === undefined || item.views === null) return true;
      return Number(item.views) >= MIN_PATTERN_VIEWS_FLOOR;
    });

    const hasLearnedData =
      Boolean(playbook) || personalWinners.length > 0 || nichePatterns.length > 0;

    return {
      userId,
      profileId,
      taskType: params.taskType,
      dna,
      playbook,
      personalWinners,
      nichePatterns,
      ...(workspaceSummary ? { workspaceSummary } : {}),
      playbookStatus: hasLearnedData ? 'active' : 'empty',
    };
  } catch (err) {
    console.warn('[creatorBrain] Playbook retrieval failed, degrading gracefully:', err);
    return {
      userId,
      profileId,
      taskType: params.taskType,
      dna,
      playbook: null,
      personalWinners: [],
      nichePatterns: [],
      ...(workspaceSummary ? { workspaceSummary } : {}),
      playbookStatus: 'unavailable',
    };
  }
}

function scrubPromptLine(text: unknown, tabooWords: string[], maxLen = 220): string {
  const plain = stripMarkdownPlainText(typeof text === 'string' ? text : '');
  if (!plain) return '';
  const safe =
    tabooWords.length > 0 ? sanitizeTabooWordsDeterministic(plain, tabooWords).text : plain;
  return safe.slice(0, maxLen).trim();
}

function formatPlaybookSliceForTask(context: CreatorBrainContext): string[] {
  const { playbook, personalWinners, nichePatterns, taskType, dna } = context;
  const taboo = dna.tabooWords;
  const lines: string[] = [];

  if (context.playbookStatus !== 'active') {
    lines.push(
      `LEARNED NICHE PLAYBOOK STATUS: ${context.playbookStatus.toUpperCase()} (rely strictly on verified Creator DNA and source facts).`
    );
    return lines;
  }

  const pb = playbook;

  const includeFullFormats =
    taskType === 'brainstorm' ||
    taskType === 'global_agent' ||
    taskType === 'agent_board' ||
    taskType === 'video_analyzer';

  const includeHooks =
    taskType === 'script_studio' ||
    taskType === 'brainstorm' ||
    taskType === 'global_agent' ||
    taskType === 'hook_bank' ||
    taskType === 'carousels' ||
    taskType === 'repurpose';

  const includeStructure = taskType === 'script_studio';

  const includeRetention =
    taskType === 'script_studio' ||
    taskType === 'global_agent' ||
    taskType === 'agent_board' ||
    taskType === 'ig_stories' ||
    taskType === 'storyboard' ||
    taskType === 'video_analyzer';

  const includeVisualRules = taskType === 'carousels' || taskType === 'storyboard';

  const includeDelivery =
    taskType === 'script_studio' ||
    taskType === 'ig_stories' ||
    taskType === 'video_analyzer' ||
    taskType === 'voice_mirror';

  const includeCtas =
    taskType === 'script_studio' ||
    taskType === 'agent_board' ||
    taskType === 'carousels' ||
    taskType === 'ig_stories' ||
    taskType === 'repurpose';

  const includeAntiPatterns =
    taskType === 'script_studio' ||
    taskType === 'brainstorm' ||
    taskType === 'global_agent' ||
    taskType === 'agent_board' ||
    taskType === 'hook_bank' ||
    taskType === 'carousels' ||
    taskType === 'repurpose' ||
    taskType === 'video_analyzer';

  const includePersonalWinners =
    taskType === 'script_studio' ||
    taskType === 'brainstorm' ||
    taskType === 'global_agent' ||
    taskType === 'hook_bank' ||
    taskType === 'voice_mirror';

  if (pb) {
    lines.push(
      `LEARNED ${pb.videos_analyzed || 30}-VIDEO PLAYBOOK SLICE (MECHANICS ONLY — ZERO OTHER-NICHE NOUNS):`
    );

    if (includeFullFormats && pb.top_formats?.length) {
      const formatted = pb.top_formats
        .slice(0, 3)
        .map((f) => `${f.format_subtype} (${scrubPromptLine(f.why_it_wins, taboo, 90)})`)
        .join(' | ');
      if (formatted) lines.push(`- Top Formats: ${formatted}`);
    }

    if (includeStructure && pb.personalized_script_structure?.length) {
      const steps = pb.personalized_script_structure
        .slice(0, 6)
        .map((s) => `${s.time_window} ${s.role}: ${scrubPromptLine(s.instruction, taboo, 100)}`)
        .join(' -> ');
      if (steps) lines.push(`- Script Structure: ${steps}`);
    }

    if (includeHooks && pb.winning_hook_patterns?.length) {
      const hooks = pb.winning_hook_patterns
        .slice(0, 3)
        .map((h) => `[${h.hook_type}] ${scrubPromptLine(h.spoken_template, taboo, 110)}`)
        .join(' | ');
      if (hooks) lines.push(`- Winning Hook Mechanics: ${hooks}`);
    }

    if (includeRetention && pb.retention_rules?.length) {
      const retention = pb.retention_rules
        .slice(0, 4)
        .map((r) => scrubPromptLine(r, taboo, 110))
        .filter(Boolean)
        .join(' ; ');
      if (retention) lines.push(`- Retention Mechanics: ${retention}`);
    }

    if (includeVisualRules && pb.visual_and_text_rules?.length) {
      const visual = pb.visual_and_text_rules
        .slice(0, 4)
        .map((r) => scrubPromptLine(r, taboo, 110))
        .filter(Boolean)
        .join(' ; ');
      if (visual) lines.push(`- Visual & Text Rules: ${visual}`);
    }

    if (includeDelivery && pb.spoken_delivery_profile) {
      const d = pb.spoken_delivery_profile;
      const pacing = [
        d.target_wpm_range ? `WPM ${scrubPromptLine(d.target_wpm_range, taboo, 40)}` : '',
        d.sentence_rhythm ? scrubPromptLine(d.sentence_rhythm, taboo, 90) : '',
        d.tone_alignment ? scrubPromptLine(d.tone_alignment, taboo, 90) : '',
      ]
        .filter(Boolean)
        .join(' | ');
      if (pacing) lines.push(`- Spoken Delivery Profile: ${pacing}`);
    }

    if (includeCtas && pb.cta_playbook?.length) {
      const ctas = pb.cta_playbook
        .slice(0, 3)
        .map((c) => `[${c.cta_type} · ${c.timing}] ${scrubPromptLine(c.pattern, taboo, 100)}`)
        .join(' | ');
      if (ctas) lines.push(`- CTA Playbook: ${ctas}`);
    }

    if (includeAntiPatterns && pb.anti_patterns?.length) {
      const anti = pb.anti_patterns
        .slice(0, 3)
        .map((a) => scrubPromptLine(a, taboo, 100))
        .filter(Boolean)
        .join(' ; ');
      if (anti) lines.push(`- Anti-Patterns to Avoid: ${anti}`);
    }
  }

  if (includePersonalWinners && personalWinners.length > 0) {
    lines.push('PERSONAL WINNERS (CREATOR PROVEN HITS — HIGHEST WEIGHT):');
    personalWinners.slice(0, 2).forEach((w, idx) => {
      const hookLine = scrubPromptLine(
        w.hook_breakdown?.spoken_line_pattern || w.skeleton_title,
        taboo,
        120
      );
      const why = scrubPromptLine(w.why_it_worked, taboo, 120);
      lines.push(`${idx + 1}. [${w.format_subtype}] Hook: ${hookLine} | Why: ${why}`);
    });
  }

  if ((taskType === 'script_studio' || taskType === 'hook_bank') && nichePatterns.length > 0) {
    lines.push('REUSABLE STRUCTURAL SKELETONS (>= 25K VIEWS, MECHANICS ONLY):');
    nichePatterns.slice(0, 2).forEach((item, idx) => {
      const m = item.mechanics_json;
      if (!m) return;
      const hook = scrubPromptLine(m.hook_breakdown?.spoken_line_pattern || '', taboo, 90);
      lines.push(
        `${idx + 1}. [${m.format_subtype}] ${scrubPromptLine(m.skeleton_title, taboo, 80)} | Hook: ${hook} | Payoff: ${m.payoff_timestamp}`
      );
    });
  }

  return lines;
}

function buildTaskBehaviorContract(context: CreatorBrainContext): string {
  const { taskType, dna } = context;
  const modeRule =
    dna.viralPatternMode === 'strict_lock'
      ? 'STYLE LOCK (STRICT LOCK): Follow the creator’s active blueprint/structure verbatim with zero unsolicited structural critique.'
      : dna.viralPatternMode === 'full_viral_remix'
        ? 'STYLE LOCK (FULL VIRAL REMIX): Freely adapt hook timing, beat pacing, and visual resets around top winning structures while obeying saved gear, tone, language, and taboo words.'
        : 'STYLE LOCK (RESPECT & DEBATE): Honor the creator’s structure, tone, and gear first; when useful, append a concise 2–3 sentence Creative Director Check noting one structural improvement option.';

  switch (taskType) {
    case 'script_studio':
      return [
        'TASK CONTRACT — SCRIPT STUDIO:',
        `- ${modeRule}`,
        '- Separate spoken dialogue cleanly from visual/delivery cues so spoken runtime is accurately verifiable.',
        '- Never overwrite creator preferences or inject unowned camera gear.',
      ].join('\n');

    case 'brainstorm':
      return [
        'TASK CONTRACT — BRAINSTORM:',
        '- Match the creator’s exact Tone of Voice and saved gear without forcing aggressive contrarian framing.',
        '- NEVER use clichéd "secret sauce" phrasing or invent unrelated niche concepts.',
      ].join('\n');

    case 'global_agent':
      return [
        'TASK CONTRACT — GLOBAL AI AGENT:',
        `- ${modeRule}`,
        '- Obey exact requested item counts (1 item = 1 item, zero bonus structures/hooks).',
        '- Conversational drafting is READ-ONLY by default unless explicit persistence is triggered.',
        '- Cite ONLY verified workspace items present in WORKSPACE SNAPSHOT.',
        buildCanonicalRouteManifestPrompt(),
      ].join('\n');

    case 'agent_board':
      return [
        'TASK CONTRACT — AI AGENT BOARD:',
        '- Cite ONLY verified workspace titles, notes, and connected board cards.',
        '- Clearly distinguish verified workspace facts from new creative suggestions.',
        buildCanonicalRouteManifestPrompt(),
      ].join('\n');

    case 'hook_bank':
      return [
        'TASK CONTRACT — HOOK BANK:',
        '- Ground every hook adaptation strictly in the creator’s real niche, topic, and Core Offers.',
        '- Never invent transformation metrics, fake ROI percentages, or unverified backstories.',
      ].join('\n');

    case 'carousels':
      return [
        'TASK CONTRACT — CAROUSELS:',
        '- Strictly obey the exact requested slide count.',
        `- Use ONLY the active handle (${dna.handle ? `@${dna.handle}` : 'creator’s active handle'}) in watermarks/footers.`,
        '- Apply non-filmmaking emoji hygiene and never leak camera gear clichés unless relevant.',
      ].join('\n');

    case 'ig_stories':
      return [
        'TASK CONTRACT — QUICK IG STORIES:',
        '- Write in native conversational IG Story pacing (short, natural human frames).',
        '- Zero hardcoded acquisition-funnel or spammy DM-growth boilerplate unless explicitly part of the creator’s saved offer.',
      ].join('\n');

    case 'repurpose':
      return [
        'TASK CONTRACT — REPURPOSE:',
        '- STRICT SOURCE GROUNDING: Adapt ONLY facts, steps, claims, and timelines explicitly present in the creator’s source script.',
        '- NEVER invent extra steps, prep/cure times, or unsupported claims when converting across platforms.',
      ].join('\n');

    case 'storyboard':
      return [
        'TASK CONTRACT — STORYBOARD:',
        `- STRICT GEAR & NLE CONSTRAINT: Design shots strictly for "${dna.gearFormat || 'creator’s saved gear'}" and editing workflows for "${dna.nle || 'saved NLE'}".`,
        '- If the setup is phone-only or minimal, keep framing mobile/static—NEVER invent cinema focal lengths, motorized sliders, or unowned cameras.',
      ].join('\n');

    case 'video_analyzer':
      return [
        'TASK CONTRACT — VIDEO ANALYZER:',
        '- Benchmark ONLY real extracted frames, timings, and spoken transcripts against the learned playbook.',
        '- NEVER fabricate scenes, visual cuts, color grading, or lighting when frames or transcript are missing.',
      ].join('\n');

    case 'voice_mirror':
      return [
        'TASK CONTRACT — VOICE MIRROR:',
        '- Match the exact facts, sentence rhythm, and vocabulary of the creator’s pasted sample.',
        '- NEVER shift topics, invent failure stories, or claim a measured WPM without timed audio verification.',
      ].join('\n');
  }
}

export function compileBrainPromptBlock(context: CreatorBrainContext): string {
  const { dna } = context;

  const universalManners = [
    'YOUTUMAX CREATOR BRAIN — UNIVERSAL OPERATING RULES:',
    '1. IMMUTABLE USER TRUTH > PLAYBOOK: Saved Creator DNA (gear, NLE, tone, core offers, output language, filming slots, taboo words) ALWAYS overrides learned playbook heuristics.',
    '2. ZERO OTHER-NICHE LEAKAGE: Transfer ONLY structural pacing, hooks, and retention mechanics from the playbook—never copy external brands, products, or niche nouns.',
    `3. STRICT LANGUAGE & TABOO PURITY: Write strictly in ${dna.contentOutputLanguage} (zero unrequested English translations).${
      dna.tabooWords.length > 0
        ? ` NEVER output any taboo phrase or variant: ${dna.tabooWords.join(', ')}.`
        : ''
    }`,
    buildAntiFabricationAndGroundingPrompt(),
  ].join('\n');

  const dnaLines: string[] = ['ACTIVE CREATOR DNA SNAPSHOT (IMMUTABLE SOURCE OF TRUTH):'];
  if (dna.brandName) dnaLines.push(`- Brand: ${dna.brandName}`);
  if (dna.handle) dnaLines.push(`- Handle: @${dna.handle}`);
  if (dna.primaryNiche) dnaLines.push(`- Primary Niche: ${dna.primaryNiche}`);
  if (dna.subNiches.length > 0) dnaLines.push(`- Sub-Niches: ${dna.subNiches.join(', ')}`);
  if (dna.targetAudience) dnaLines.push(`- Target Audience: ${dna.targetAudience}`);
  if (dna.coreOffers) dnaLines.push(`- Core Offers: ${dna.coreOffers}`);
  if (dna.toneOfVoice) dnaLines.push(`- Tone of Voice: ${dna.toneOfVoice}`);
  if (dna.gearFormat) dnaLines.push(`- Saved Gear & Format: ${dna.gearFormat}`);
  if (dna.nle) dnaLines.push(`- Editing Software (NLE): ${dna.nle}`);
  if (dna.visualVibe) dnaLines.push(`- Visual Vibe: ${dna.visualVibe}`);
  dnaLines.push(`- Output Language: ${dna.contentOutputLanguage}`);
  dnaLines.push(`- Speaking Pace: ${dna.wpm} WPM`);
  if (dna.publishingFrequency) dnaLines.push(`- Publishing Cadence: ${dna.publishingFrequency}`);
  if (dna.filmingSlots.length > 0) dnaLines.push(`- Filming Slots: ${dna.filmingSlots.join(', ')}`);
  if (dna.creatorMemoryRules.length > 0) {
    const cleanRules = dna.creatorMemoryRules
      .map((r) => scrubPromptLine(r, dna.tabooWords, 180))
      .filter(Boolean)
      .slice(0, 12);
    if (cleanRules.length > 0) {
      dnaLines.push(`- Creator Memory Rules: ${cleanRules.join(' | ')}`);
    }
  }

  const workspaceLines: string[] = [];
  if (context.workspaceSummary) {
    const ws = context.workspaceSummary;
    const summaryParts: string[] = [];
    if (typeof ws.notesCount === 'number') summaryParts.push(`Notes=${ws.notesCount}`);
    if (typeof ws.scriptsCount === 'number') summaryParts.push(`Scripts=${ws.scriptsCount}`);
    if (ws.recentScriptTitles?.length) {
      summaryParts.push(`RecentScripts=[${ws.recentScriptTitles.slice(0, 6).join(', ')}]`);
    }
    if (ws.upcomingFilmingSlots?.length) {
      summaryParts.push(`UpcomingSlots=[${ws.upcomingFilmingSlots.slice(0, 6).join(', ')}]`);
    }
    if (summaryParts.length > 0) {
      workspaceLines.push(`WORKSPACE SNAPSHOT: ${summaryParts.join(' | ')}`);
    }
  }

  const taskContract = buildTaskBehaviorContract(context);
  const playbookSlice = formatPlaybookSliceForTask(context).join('\n');

  return [
    universalManners,
    dnaLines.join('\n'),
    workspaceLines.join('\n'),
    taskContract,
    playbookSlice,
  ]
    .filter(Boolean)
    .join('\n\n');
}

function stripResidualMarkdownHeadingLines(rawText: string): string {
  const codeBlocks: string[] = [];
  let protectedText = rawText.replace(/```[\s\S]*?```/g, (block) => {
    const token = `__CB_HEADING_PROTECT_${codeBlocks.length}__`;
    codeBlocks.push(block);
    return token;
  });

  protectedText = protectedText
    .split('\n')
    .map((line) => line.replace(/^\s*#{1,6}\s+/, ''))
    .join('\n');

  return protectedText.replace(
    /__CB_HEADING_PROTECT_(\d+)__/g,
    (_m, idx) => codeBlocks[Number(idx)] || ''
  );
}

export function applyBrainPolicy(
  text: string,
  context: CreatorBrainContext,
  options?: {
    allowTabooRecall?: boolean;
    stripMarkdownHeadings?: boolean;
    targetSeconds?: number;
  }
): {
  text: string;
  tabooHits: string[];
  hygieneApplied: boolean;
  spokenStats?: { words: number; estimatedSeconds: number };
} {
  const original = typeof text === 'string' ? text : '';
  const tabooWords = context.dna.tabooWords || [];
  const shouldEnforceTaboo = !options?.allowTabooRecall && tabooWords.length > 0;

  const tabooHits = shouldEnforceTaboo
    ? scanTextForTabooWords(original, tabooWords)
    : [];

  let current = original;

  if (shouldEnforceTaboo && tabooHits.length > 0) {
    current = sanitizeTabooWordsDeterministic(current, tabooWords).text;
  }

  const beforeHygiene = current;
  current = sanitizeAgentOutputHygiene(current);

  if (options?.stripMarkdownHeadings) {
    current = stripResidualMarkdownHeadingLines(current);
  }

  // Re-verify taboo purity after hygiene transformations
  if (shouldEnforceTaboo) {
    current = sanitizeTabooWordsDeterministic(current, tabooWords).text;
  }

  const hygieneApplied = current !== beforeHygiene;

  let spokenStats: { words: number; estimatedSeconds: number } | undefined;
  if (typeof options?.targetSeconds === 'number' && Number.isFinite(options.targetSeconds)) {
    const words = countSpokenWords(current);
    const metrics = computeSpokenRuntime(words, context.dna.wpm);
    spokenStats = {
      words: metrics.spokenWords,
      estimatedSeconds: metrics.actualSeconds,
    };
  }

  return {
    text: current,
    tabooHits,
    hygieneApplied,
    ...(spokenStats ? { spokenStats } : {}),
  };
}

function isPlainObject(val: unknown): val is Record<string, unknown> {
  return (
    val !== null &&
    typeof val === 'object' &&
    !Array.isArray(val) &&
    Object.prototype.toString.call(val) === '[object Object]'
  );
}

export function applyBrainPolicyToJson<T>(
  data: T,
  context: CreatorBrainContext,
  options?: { skipKeys?: string[]; stripMarkdownHeadings?: boolean }
): { data: T; tabooHits: string[]; hygieneApplied: boolean } {
  const skipSet = new Set<string>(PROTECTED_JSON_KEYS);
  if (Array.isArray(options?.skipKeys)) {
    for (const k of options.skipKeys) {
      if (typeof k === 'string' && k) skipSet.add(k);
    }
  }

  const tabooHitsSet = new Set<string>();
  let hygieneApplied = false;

  const walk = (node: unknown): unknown => {
    if (typeof node === 'string') {
      const res = applyBrainPolicy(node, context, {
        stripMarkdownHeadings: options?.stripMarkdownHeadings,
      });
      for (const hit of res.tabooHits) tabooHitsSet.add(hit);
      if (res.hygieneApplied) hygieneApplied = true;
      return res.text;
    }

    if (Array.isArray(node)) {
      return node.map((item) => walk(item));
    }

    if (isPlainObject(node)) {
      const out: Record<string, unknown> = {};
      for (const [key, val] of Object.entries(node)) {
        if (skipSet.has(key)) {
          out[key] = val;
        } else {
          out[key] = walk(val);
        }
      }
      return out;
    }

    return node;
  };

  return {
    data: walk(data) as T,
    tabooHits: Array.from(tabooHitsSet),
    hygieneApplied,
  };
}
