import type { SupabaseClient } from '@supabase/supabase-js';
import { getSupabaseAuthAdminClient } from '../src/lib/supabaseAdmin.ts';
import { stripMarkdownPlainText } from '../src/utils/markdownDisplay.ts';
import { sanitizeTabooWordsDeterministic } from './aiPolicyGates.ts';
import {
  buildNicheSearchQueriesAndTags,
  DEFAULT_VIRAL_PATTERN_MODE,
  normalizeViralPatternMode,
  type DissectedViralPatternMechanics,
  type NicheLearningItemRow,
  type UserNichePlaybookRow,
  type ViralPatternMode,
  type ViralPatternRow,
} from '../src/types/nicheLearning.ts';

export interface RetrievedViralPatternContext {
  playbook: UserNichePlaybookRow | null;
  personalWinners: ViralPatternRow[];
  nichePatterns: NicheLearningItemRow[];
}

export interface RetrieveViralPatternParams {
  userId?: string | null;
  profileId?: string | null;
  formatHint?: string | null;
  goalHint?: string | null;
  activeNiches?: string[];
  topicHint?: string | null;
  supabaseClient?: SupabaseClient | null;
}

const MIN_GLOBAL_RETRIEVAL_VIEWS = 25_000;

function extractTopicTokens(raw?: string | null): string[] {
  if (!raw || typeof raw !== 'string') return [];
  const STOP = new Set([
    'the', 'and', 'for', 'with', 'that', 'this', 'from', 'your', 'about', 'into',
    'how', 'what', 'why', 'when', 'where', 'video', 'reel', 'script', 'hook', 'idea',
  ]);
  return Array.from(
    new Set(
      raw
        .toLowerCase()
        .replace(/[^a-z0-9\s]+/g, ' ')
        .split(/\s+/)
        .map((w) => w.trim())
        .filter((w) => w.length >= 3 && !STOP.has(w))
    )
  ).slice(0, 12);
}

function scoreTopicOverlap(tokens: string[], haystackParts: Array<unknown>): number {
  if (tokens.length === 0) return 0;
  const hay = haystackParts
    .map((p) => (Array.isArray(p) ? p.join(' ') : typeof p === 'string' ? p : ''))
    .join(' ')
    .toLowerCase();
  if (!hay.trim()) return 0;
  let score = 0;
  for (const tok of tokens) {
    if (hay.includes(tok)) score += 12;
  }
  return Math.min(36, score);
}

function hydrateItemMechanics(rawRow: NicheLearningItemRow): NicheLearningItemRow | null {
  if (!rawRow || rawRow.status !== 'completed') return null;
  if (rawRow.mechanics_json && typeof rawRow.mechanics_json === 'object') {
    return rawRow;
  }
  const r = rawRow as unknown as Record<string, unknown>;
  const hasFlat = Boolean(r.hook_breakdown || r.why_it_worked || r.beats_json || r.skeleton_title);
  if (!hasFlat) return null;

  const mechanics: DissectedViralPatternMechanics = {
    format_category: String(r.format_category || r.format_subtype || 'talking_head'),
    format_subtype: String(r.format_subtype || 'talking_head'),
    editing_style: typeof r.editing_style === 'string' ? r.editing_style : undefined,
    content_archetype: typeof r.content_archetype === 'string' ? r.content_archetype : undefined,
    trend_or_style_tags: Array.isArray(r.trend_or_style_tags) ? (r.trend_or_style_tags as string[]) : [],
    goal: String(r.goal || 'reach_and_saves'),
    hook_type: String(r.hook_type || 'curiosity_gap'),
    skeleton_title: String(r.skeleton_title || r.format_subtype || 'Analyzed Viral Pattern'),
    hook_breakdown:
      r.hook_breakdown && typeof r.hook_breakdown === 'object'
        ? (r.hook_breakdown as DissectedViralPatternMechanics['hook_breakdown'])
        : { spoken_line_pattern: '', on_screen_text_pattern: '', visual_interrupt: 'unverified' },
    beats_json: Array.isArray(r.beats_json)
      ? (r.beats_json as DissectedViralPatternMechanics['beats_json'])
      : [],
    retention_loops: Array.isArray(r.retention_loops) ? (r.retention_loops as string[]) : [],
    payoff_timestamp: String(r.payoff_timestamp || 'final third'),
    spoken_delivery:
      r.spoken_delivery && typeof r.spoken_delivery === 'object'
        ? (r.spoken_delivery as DissectedViralPatternMechanics['spoken_delivery'])
        : { has_speech: true, wpm: null, avg_sentence_words: null, tone: 'unverified', cadence_notes: 'unverified' },
    audio_and_sfx:
      r.audio_and_sfx && typeof r.audio_and_sfx === 'object'
        ? (r.audio_and_sfx as DissectedViralPatternMechanics['audio_and_sfx'])
        : { music_vibe: 'unverified', sfx_cues: ['unverified'] },
    visual_packaging:
      r.visual_packaging && typeof r.visual_packaging === 'object'
        ? (r.visual_packaging as DissectedViralPatternMechanics['visual_packaging'])
        : { framing: 'unverified', camera_movement: 'unverified', broll_ratio: 'unverified', color_and_lighting: 'unverified', text_and_font_style: 'unverified' },
    cta_mechanic:
      r.cta_mechanic && typeof r.cta_mechanic === 'object'
        ? (r.cta_mechanic as DissectedViralPatternMechanics['cta_mechanic'])
        : { type: 'save_or_follow', timing: 'final 3s', loop_to_start: false, cta_pattern: '' },
    why_it_worked: String(r.why_it_worked || ''),
    how_to_adapt_to_any_niche: String(r.how_to_adapt_to_any_niche || ''),
    quality_score: typeof r.quality_score === 'number' ? r.quality_score : 7,
  };
  return { ...rawRow, mechanics_json: mechanics };
}

function globalPatternToLearningItem(p: ViralPatternRow): NicheLearningItemRow {
  return {
    id: `global_${p.id}`,
    job_id: 'global_cache',
    user_id: '',
    profile_id: '',
    pattern_id: p.id,
    source_platform: 'instagram',
    source_shortcode: p.source_shortcode,
    source_url: p.source_url,
    creator_handle: p.creator_handle,
    niche_tag: p.original_niche,
    pillar_niche: p.original_niche,
    thumbnail_url: p.thumbnail_url,
    views: p.views,
    likes: p.likes,
    comments: p.comments,
    creator_median_views: p.creator_median_views,
    outlier_score: p.outlier_score,
    duration_sec: p.duration_sec,
    status: 'completed',
    from_cache: true,
    analysis_source: p.analysis_source,
    skip_reason: null,
    raw_transcript: p.raw_transcript,
    raw_caption: p.raw_caption,
    quality_score: p.quality_score,
    format_subtype: p.format_subtype,
    mechanics_json: {
      format_category: p.format_category,
      format_subtype: p.format_subtype,
      editing_style: p.editing_style ?? undefined,
      content_archetype: p.content_archetype ?? undefined,
      trend_or_style_tags: p.trend_or_style_tags || [],
      goal: p.goal,
      hook_type: p.hook_type,
      skeleton_title: p.skeleton_title,
      hook_breakdown: p.hook_breakdown,
      beats_json: p.beats_json || [],
      retention_loops: p.retention_loops || [],
      payoff_timestamp: p.payoff_timestamp,
      spoken_delivery: p.spoken_delivery,
      audio_and_sfx: p.audio_and_sfx,
      visual_packaging: p.visual_packaging,
      cta_mechanic: p.cta_mechanic,
      why_it_worked: p.why_it_worked,
      how_to_adapt_to_any_niche: p.how_to_adapt_to_any_niche,
      quality_score: p.quality_score,
    },
    created_at: p.analyzed_at,
    updated_at: p.updated_at || p.analyzed_at,
  };
}

/**
 * Retrieves the creator's personalized 30-video niche playbook + top 2 personal winners
 * + top 3 completed (non-excluded) niche learning patterns across all active profile niches,
 * lightly prioritizing the niche pillar matching `topicHint`.
 */
export async function retrieveViralPatternContext(
  params: RetrieveViralPatternParams
): Promise<RetrievedViralPatternContext> {
  const userId = String(params.userId || '').trim();
  const profileId = String(params.profileId || 'profile-primary').trim() || 'profile-primary';
  const supabase: SupabaseClient | null =
    params.supabaseClient !== undefined ? params.supabaseClient : getSupabaseAuthAdminClient();

  if (!supabase || !userId) {
    return { playbook: null, personalWinners: [], nichePatterns: [] };
  }

  try {
    const queryPersonalWinners = async () => {
      const primaryRes = await supabase
        .from('viral_patterns')
        .select('*')
        .eq('scope', 'personal')
        .eq('user_id', userId)
        .eq('profile_id', profileId)
        .eq('is_active', true)
        .order('quality_score', { ascending: false })
        .order('outlier_score', { ascending: false, nullsFirst: false })
        .limit(6);

      if (!primaryRes.error && Array.isArray(primaryRes.data) && primaryRes.data.length > 0) {
        return primaryRes;
      }

      // Legacy column fallback (`owner_user_id` / `owner_profile_id`) only if `user_id` failed with missing-column
      const errMsg = String(primaryRes.error?.message || '');
      const isMissingCol =
        primaryRes.error?.code === '42703' ||
        primaryRes.error?.code === 'PGRST204' ||
        /does not exist|schema cache|unknown column/i.test(errMsg);
      if (isMissingCol) {
        return supabase
          .from('viral_patterns')
          .select('*')
          .eq('scope', 'personal')
          .eq('owner_user_id', userId)
          .eq('owner_profile_id', profileId)
          .eq('is_active', true)
          .order('quality_score', { ascending: false })
          .order('outlier_score', { ascending: false, nullsFirst: false })
          .limit(6);
      }

      return primaryRes;
    };

    const activeNichesClean = Array.isArray(params.activeNiches)
      ? params.activeNiches.map((n) => String(n || '').trim()).filter(Boolean).slice(0, 4)
      : [];
    const combinedNicheTags = Array.from(
      new Set(
        activeNichesClean.flatMap((n) => buildNicheSearchQueriesAndTags(n).nicheTags)
      )
    ).slice(0, 24);

    const [playbookRes, personalRes, itemsRes, globalRes] = await Promise.all([
      supabase
        .from('user_niche_playbooks')
        .select('*')
        .eq('user_id', userId)
        .eq('profile_id', profileId)
        .maybeSingle(),
      queryPersonalWinners(),
      supabase
        .from('niche_learning_items')
        .select('*')
        .eq('user_id', userId)
        .eq('profile_id', profileId)
        .eq('status', 'completed')
        .order('quality_score', { ascending: false, nullsFirst: false })
        .order('outlier_score', { ascending: false, nullsFirst: false })
        .limit(18),
      combinedNicheTags.length > 0
        ? supabase
            .from('viral_patterns')
            .select('*')
            .eq('scope', 'global')
            .eq('is_active', true)
            .gte('views', MIN_GLOBAL_RETRIEVAL_VIEWS)
            .overlaps('niche_tags', combinedNicheTags)
            .order('quality_score', { ascending: false })
            .order('outlier_score', { ascending: false, nullsFirst: false })
            .limit(12)
        : Promise.resolve({ data: [] as ViralPatternRow[], error: null }),
    ]);

    const playbook = (playbookRes.data as UserNichePlaybookRow | null) || null;
    const rawPersonal = (personalRes.data || []) as ViralPatternRow[];
    const hydratedProfileItems = ((itemsRes.data || []) as NicheLearningItemRow[])
      .map(hydrateItemMechanics)
      .filter((item): item is NicheLearningItemRow => Boolean(item));

    const seenShortcodes = new Set(
      hydratedProfileItems
        .map((it) => String(it.source_shortcode || '').trim().toLowerCase())
        .filter(Boolean)
    );
    const rawGlobalItems = ((globalRes.data || []) as ViralPatternRow[])
      .filter((p) => {
        if (Number(p.views || 0) < MIN_GLOBAL_RETRIEVAL_VIEWS) return false;
        const code = String(p.source_shortcode || '').trim().toLowerCase();
        if (!code || seenShortcodes.has(code)) return false;
        seenShortcodes.add(code);
        return true;
      })
      .map(globalPatternToLearningItem);

    const combinedItems = [...hydratedProfileItems, ...rawGlobalItems];

    const formatHint = String(params.formatHint || '').trim().toLowerCase();
    const goalHint = String(params.goalHint || '').trim().toLowerCase();
    const topicTokens = extractTopicTokens(params.topicHint || params.goalHint || '');

    const scoreCandidate = (item: {
      format_subtype?: string | null;
      goal?: string | null;
      quality_score?: number | null;
      outlier_score?: number | null;
      pillarTexts?: Array<unknown>;
    }) => {
      let score = (Number(item.quality_score) || 0) * 10 + Math.min(20, Number(item.outlier_score) || 0);
      if (formatHint && item.format_subtype && item.format_subtype.toLowerCase().includes(formatHint)) {
        score += 18;
      }
      if (goalHint && item.goal && item.goal.toLowerCase().includes(goalHint)) {
        score += 10;
      }
      if (topicTokens.length > 0 && item.pillarTexts) {
        score += scoreTopicOverlap(topicTokens, item.pillarTexts);
      }
      return score;
    };

    const personalWinners = [...rawPersonal]
      .sort(
        (a, b) =>
          scoreCandidate({
            format_subtype: b.format_subtype,
            goal: b.goal,
            quality_score: b.quality_score,
            outlier_score: b.outlier_score,
            pillarTexts: [b.original_niche, b.niche_tags, b.skeleton_title],
          }) -
          scoreCandidate({
            format_subtype: a.format_subtype,
            goal: a.goal,
            quality_score: a.quality_score,
            outlier_score: a.outlier_score,
            pillarTexts: [a.original_niche, a.niche_tags, a.skeleton_title],
          })
      )
      .slice(0, 2);

    const nichePatterns = [...combinedItems]
      .sort(
        (a, b) =>
          scoreCandidate({
            format_subtype: b.format_subtype || b.mechanics_json?.format_subtype,
            goal: b.mechanics_json?.goal,
            quality_score: b.quality_score,
            outlier_score: b.outlier_score,
            pillarTexts: [b.pillar_niche, b.niche_tag, b.mechanics_json?.skeleton_title],
          }) -
          scoreCandidate({
            format_subtype: a.format_subtype || a.mechanics_json?.format_subtype,
            goal: a.mechanics_json?.goal,
            quality_score: a.quality_score,
            outlier_score: a.outlier_score,
            pillarTexts: [a.pillar_niche, a.niche_tag, a.mechanics_json?.skeleton_title],
          })
      )
      .slice(0, 3);

    return {
      playbook,
      personalWinners,
      nichePatterns,
    };
  } catch (err) {
    console.warn('[viralPatternRetriever] Non-fatal retrieval error:', err);
    return { playbook: null, personalWinners: [], nichePatterns: [] };
  }
}

function scrubPromptLine(text: string, tabooWords: string[], maxLen = 220): string {
  const plain = stripMarkdownPlainText(text);
  if (!plain) return '';
  if (tabooWords.length === 0) return plain.slice(0, maxLen).trim();
  return sanitizeTabooWordsDeterministic(plain, tabooWords).text.slice(0, maxLen).trim();
}

export interface BuildViralPatternPromptParams {
  context: RetrievedViralPatternContext;
  mode?: ViralPatternMode | string | null;
  contentOutputLanguage?: string | null;
  tabooWords?: string[] | null;
  surface: 'script_studio' | 'brainstorm' | 'global_agent' | 'board_chat';
}

/**
 * Formats retrieved personal winners + 30-video niche playbook + Style Lock ("Respect First, Debate Second")
 * into a prompt-ready instruction block for Script Studio, Brainstorm, Global AI Agent, and AI Agent Board.
 */
export function buildViralPatternPromptSection(params: BuildViralPatternPromptParams): string {
  const mode = normalizeViralPatternMode(params.mode ?? DEFAULT_VIRAL_PATTERN_MODE);
  const tabooWords = Array.isArray(params.tabooWords)
    ? params.tabooWords.map((w) => String(w || '').trim()).filter(Boolean)
    : [];
  const language = String(params.contentOutputLanguage || 'English').trim() || 'English';
  const { playbook, personalWinners, nichePatterns } = params.context;

  const hasAnyLearning =
    Boolean(playbook) || personalWinners.length > 0 || nichePatterns.length > 0;

  if (!hasAnyLearning && mode === 'strict_lock') {
    return `VIRAL PATTERN STYLE LOCK (STRICT LOCK):
- Follow the creator's preferred script structure, active Reference Blueprint, saved gear, tone of voice, target language (${language}), and taboo words verbatim. Zero unrequested structural pushback.`;
  }

  const lines: string[] = [];

  lines.push(`VIRAL PATTERN ENGINE & STYLE LOCK (MODE: ${mode.toUpperCase()}):`);
  lines.push(
    `HARD PREFERENCE BOUNDARY (NON-NEGOTIABLE):
- NEVER silently override the creator's active Reference Blueprint, saved camera/audio gear, tone of voice, output language (${language}), or taboo words.
- NEVER leak original creator brand names or unrelated \`original_niche\` nouns from global patterns into the creator's script—transfer ONLY the structural retention mechanics.`
  );

  if (mode === 'respect_debate') {
    const debateInstruction =
      params.surface === 'script_studio' || params.surface === 'brainstorm'
        ? `- RESPECT FIRST, DEBATE SECOND: Write the primary script/pitches strictly honoring the creator's preferred structure, blueprint, gear, tone, and language first. When relevant, include a concise 2–3 sentence Creative Director Check (strictly in ${language}, obeying all taboo words) diagnosing ONE real structural friction point against their 30-video playbook (e.g., delayed payoff or missing mid-video visual reset) and asking if they want to keep their version or test an alternate cut.`
        : `- RESPECT FIRST, DEBATE SECOND: Deliver the primary answer/draft strictly in the creator's preferred style, Reference Blueprint, gear, tone, and language first. Then append a concise 2–3 sentence "Creative Director Check:" (strictly in ${language}, zero taboo words) that diagnoses ONE concrete retention friction point citing their personal winners or 30-video playbook and ASKS whether they want to keep their version or test an alternate cut. Keep conversational drafting READ-ONLY (never auto-save or overwrite open scripts).`;
    lines.push(debateInstruction);
  } else if (mode === 'strict_lock') {
    lines.push(
      `- STRICT LOCK: Follow the creator's preferred script structure and active Reference Blueprint verbatim with ZERO structural pushback, critique, or alternate-cut debate unless the creator explicitly asks for a critique.`
    );
  } else {
    lines.push(
      `- FULL VIRAL REMIX: You may actively restructure hook timing, beat pacing, and visual resets around the highest-performing matching pattern from the creator's personal winners and 30-video niche playbook below, while still strictly obeying their saved gear, tone, language (${language}), and taboo words.`
    );
  }

  if (playbook) {
    const formatsSummary = (playbook.top_formats || [])
      .slice(0, 3)
      .map((f) => `${f.format_subtype} (${scrubPromptLine(f.why_it_wins, tabooWords, 90)})`)
      .join(' | ');
    const hooksSummary = (playbook.winning_hook_patterns || [])
      .slice(0, 3)
      .map((h) => `[${h.hook_type}] ${scrubPromptLine(h.spoken_template, tabooWords, 110)}`)
      .join(' | ');
    const retentionSummary = (playbook.retention_rules || [])
      .slice(0, 4)
      .map((r) => scrubPromptLine(r, tabooWords, 120))
      .join(' ; ');
    const antiSummary = (playbook.anti_patterns || [])
      .slice(0, 3)
      .map((a) => scrubPromptLine(a, tabooWords, 110))
      .join(' ; ');

    lines.push(
      `PERSONALIZED ${playbook.videos_analyzed || 30}-VIDEO NICHE PLAYBOOK (${scrubPromptLine(playbook.niche_label, tabooWords, 80)}):`
    );
    if (formatsSummary) lines.push(`- Top Formats: ${formatsSummary}`);
    if (hooksSummary) lines.push(`- Winning 0–3s Hooks: ${hooksSummary}`);
    if (retentionSummary) lines.push(`- Retention Rules: ${retentionSummary}`);
    if (antiSummary) lines.push(`- Anti-Patterns to Avoid: ${antiSummary}`);
  }

  if (personalWinners.length > 0) {
    lines.push(`TOP PERSONAL WINNERS (CREATOR'S OWN PROVEN HITS — HIGHEST WEIGHT):`);
    personalWinners.forEach((w, idx) => {
      const outlier = w.outlier_score ? ` (${w.outlier_score}x outlier)` : '';
      lines.push(
        `${idx + 1}. [${w.format_subtype}]${outlier} Hook: ${scrubPromptLine(
          w.hook_breakdown?.spoken_line_pattern || w.skeleton_title,
          tabooWords,
          130
        )} | Why: ${scrubPromptLine(w.why_it_worked, tabooWords, 140)} | Formula: ${scrubPromptLine(
          w.how_to_adapt_to_any_niche,
          tabooWords,
          140
        )}`
      );
    });
  }

  if (nichePatterns.length > 0) {
    lines.push(`MATCHING NICHE STRUCTURAL SKELETONS (MECHANICS ONLY — DO NOT COPY SOURCE NOUNS):`);
    nichePatterns.forEach((item, idx) => {
      const m = item.mechanics_json;
      if (!m) return;
      const outlier = item.outlier_score ? ` · ${item.outlier_score}x` : '';
      const beatsShort = (m.beats_json || [])
        .slice(0, 4)
        .map((b) => `${b.time} ${b.role}: ${scrubPromptLine(b.mechanic, tabooWords, 70)}`)
        .join(' -> ');
      lines.push(
        `${idx + 1}. [${m.format_subtype} · Q${m.quality_score}/10${outlier}] ${scrubPromptLine(
          m.skeleton_title,
          tabooWords,
          100
        )} | Hook: ${scrubPromptLine(m.hook_breakdown?.spoken_line_pattern || '', tabooWords, 100)} | Beats: ${beatsShort} | Payoff: ${m.payoff_timestamp}`
      );
    });
  }

  return lines.join('\n');
}

/**
 * Convenience helper for Express route handlers: resolves `(userId, profileId, mode)` and returns
 * a ready-to-inject prompt section (never throws, returns '' cleanly when no context & default).
 */
export async function resolveViralPatternPromptForRequest(params: {
  userId?: string | null;
  profileId?: string | null;
  viralPatternMode?: ViralPatternMode | string | null;
  formatHint?: string | null;
  goalHint?: string | null;
  contentOutputLanguage?: string | null;
  tabooWords?: string[] | null;
  surface: 'script_studio' | 'brainstorm' | 'global_agent' | 'board_chat';
  supabaseClient?: SupabaseClient | null;
}): Promise<{ promptBlock: string; mode: ViralPatternMode; context: RetrievedViralPatternContext }> {
  const mode = normalizeViralPatternMode(params.viralPatternMode);
  const context = await retrieveViralPatternContext({
    userId: params.userId,
    profileId: params.profileId,
    formatHint: params.formatHint,
    goalHint: params.goalHint,
    supabaseClient: params.supabaseClient,
  });

  const hasContext =
    Boolean(context.playbook) ||
    context.personalWinners.length > 0 ||
    context.nichePatterns.length > 0;

  if (!hasContext && mode === 'respect_debate') {
    return { promptBlock: '', mode, context };
  }

  const promptBlock = buildViralPatternPromptSection({
    context,
    mode,
    contentOutputLanguage: params.contentOutputLanguage,
    tabooWords: params.tabooWords,
    surface: params.surface,
  });

  return { promptBlock, mode, context };
}
