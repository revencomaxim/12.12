import { translateFromActiveLanguage } from '../i18n/activeUiLanguageStore.ts';
import { translateNicheFromActiveLanguage } from '../i18n/nicheLabels.ts';
import type { CopilotSelectedContext } from '../types/aiBoard';
import type { CreatorProfile } from './onboardingUtils';

export interface CopilotSuggestionCard {
  id: string;
  title: string;
  subtitle: string;
  prompt: string;
  iconKey: 'grid' | 'quote' | 'trend' | 'users' | 'film' | 'layers' | 'calendar';
}

export interface CopilotQuickCommand {
  id: string;
  label: string;
  prompt: string;
  testId?: string;
}

export type ResolvedCopilotSection =
  | 'canvas'
  | 'videos'
  | 'ig-pulse'
  | 'prompts'
  | 'boards'
  | 'vault'
  | 'studio'
  | 'templates'
  | 'brands'
  | 'deleted'
  | 'script-overview'
  | 'script-editor'
  | 'script-pipeline'
  | 'carousel'
  | 'brainstorm'
  | 'notes'
  | 'home'
  | 'storyboard'
  | 'scenes'
  | 'analyzer'
  | 'director'
  | 'sound'
  | 'library'
  | 'generic';

export function resolveCopilotSectionKey(activeViewLabel: string): ResolvedCopilotSection {
  const lower = (activeViewLabel || '').toLowerCase();
  if (lower.includes('video radar')) return 'videos';
  if (lower.includes('ig pulse') || lower.includes('daily ig pulse')) return 'ig-pulse';
  if (lower.includes('swipe vault')) return 'vault';
  if (lower.includes('content studio') || lower.includes('repurpose')) return 'studio';
  if (lower.includes('template')) return 'templates';
  if (lower.includes('brand') || lower.includes('voice dna')) return 'brands';
  if (lower.includes('deleted')) return 'deleted';
  if (lower.includes('prompts') && lower.includes('strategy')) return 'prompts';
  if (lower.includes('mr agent board') || lower.includes('active board')) return 'canvas';
  if (lower.includes('strategy boards · boards') || lower.includes('all boards') || lower === 'boards') return 'boards';
  if (lower.includes('script studio')) {
    if (lower.includes('pipeline')) return 'script-pipeline';
    if (lower.includes('editor')) return 'script-editor';
    return 'script-overview';
  }
  if (lower.includes('carousel')) return 'carousel';
  if (lower.includes('brainstorm')) return 'brainstorm';
  if (lower.includes('notes') || lower.includes('idea note')) return 'notes';
  if (lower.includes('today') || lower.includes('planner')) return 'home';
  if (lower.includes('storyboard')) return 'storyboard';
  if (lower.includes('scene')) return 'scenes';
  if (lower.includes('analyzer')) return 'analyzer';
  if (lower.includes('director')) return 'director';
  if (lower.includes('sound')) return 'sound';
  if (lower.includes('vault') || lower.includes('library') || lower.includes('docs')) return 'library';
  return 'generic';
}

export function buildAdaptiveQuickCommands(
  activeViewLabel: string,
  selectedContext: CopilotSelectedContext | null,
  brandName = 'Creator Studio',
  isDiscoveryMode = false
): CopilotQuickCommand[] {
  if (isDiscoveryMode) {
    return [
      {
        id: 'qc-disc-reels',
        label: translateFromActiveLanguage('board:copilotSuggestions.qc-disc-reels.label', undefined, '🔎 Scout Trending Reels'),
        prompt: translateFromActiveLanguage('board:copilotSuggestions.qc-disc-reels.prompt', undefined, 'Find 4 live playable viral Instagram Reels with striking visual hooks right now and break down their pacing.'),
        testId: 'mr-copilot-cmd-section-primary',
      },
      {
        id: 'qc-disc-hooks',
        label: translateFromActiveLanguage('board:copilotSuggestions.qc-disc-hooks.label', undefined, '⚡ Viral 0-3s Hook Patterns'),
        prompt: translateFromActiveLanguage('board:copilotSuggestions.qc-disc-hooks.prompt', undefined, 'Break down the top 5 visual and spoken 0-3s hook formulas winning on Reels and TikTok right now.'),
      },
      {
        id: 'qc-disc-edits',
        label: translateFromActiveLanguage('board:copilotSuggestions.qc-disc-edits.label', undefined, '🎞️ Breakout Edit Styles'),
        prompt: translateFromActiveLanguage('board:copilotSuggestions.qc-disc-edits.prompt', undefined, 'What short-form editing rhythms, sound cues, and B-roll transitions are driving high retention right now?'),
      },
    ];
  }

  const sec = resolveCopilotSectionKey(activeViewLabel);
  const safeBrand = brandName || 'Creator Studio';

  switch (sec) {
    case 'vault':
      return [
        {
          id: 'qc-vault-gen',
          label: translateFromActiveLanguage('board:copilotSuggestions.qc-vault-gen.label', undefined, '✨ Generate 3 Vault Swipes'),
          prompt: translateFromActiveLanguage('board:copilotSuggestions.qc-vault-gen.prompt', { v1: safeBrand }, `Generate 3 high-retention Swipe Vault hooks/formats tailored to ${safeBrand}'s niche and save them straight into my Swipe Vault.`),
          testId: 'mr-copilot-cmd-section-primary',
        },
        {
          id: 'qc-vault-board',
          label: translateFromActiveLanguage('board:copilotSuggestions.qc-vault-board.label', undefined, '🧩 Turn Vault into Board'),
          prompt: translateFromActiveLanguage('board:copilotSuggestions.qc-vault-board.prompt', { v1: safeBrand }, `Synthesize my best Swipe Vault entries into a new campaign Strategy Board for ${safeBrand}.`),
        },
      ];
    case 'studio':
      return [
        {
          id: 'qc-studio-batch',
          label: translateFromActiveLanguage('board:copilotSuggestions.qc-studio-batch.label', undefined, '🎬 Create 3 Studio Posts'),
          prompt: translateFromActiveLanguage('board:copilotSuggestions.qc-studio-batch.prompt', { v1: safeBrand }, `Draft 3 ready-to-publish Content Studio posts (hook, script beats, caption & CTA) for ${safeBrand} and add them to Content Studio.`),
          testId: 'mr-copilot-cmd-section-primary',
        },
        {
          id: 'qc-studio-sched',
          label: translateFromActiveLanguage('board:copilotSuggestions.qc-studio-sched.label', undefined, '📅 Schedule Ready Batch'),
          prompt: translateFromActiveLanguage('board:copilotSuggestions.qc-studio-sched.prompt', undefined, `Schedule my ready Content Studio posts across this coming week with clear titles and time slots.`),
        },
      ];
    case 'templates':
      return [
        {
          id: 'qc-tpl-new',
          label: translateFromActiveLanguage('board:copilotSuggestions.qc-tpl-new.label', undefined, '📐 Build Custom Template'),
          prompt: translateFromActiveLanguage('board:copilotSuggestions.qc-tpl-new.prompt', { v1: safeBrand }, `Design and save a reusable Strategy Board template specifically tailored to ${safeBrand}'s signature workflow.`),
          testId: 'mr-copilot-cmd-section-primary',
        },
        {
          id: 'qc-tpl-pick',
          label: translateFromActiveLanguage('board:copilotSuggestions.qc-tpl-pick.label', undefined, '⚡ Recommend Best Template'),
          prompt: translateFromActiveLanguage('board:copilotSuggestions.qc-tpl-pick.prompt', undefined, `Recommend the single highest-ROI board template for my current goal and outline what cards to put in it.`),
        },
      ];
    case 'brands':
      return [
        {
          id: 'qc-brand-dna',
          label: translateFromActiveLanguage('board:copilotSuggestions.qc-brand-dna.label', undefined, '🧬 Sharpen Voice DNA'),
          prompt: translateFromActiveLanguage('board:copilotSuggestions.qc-brand-dna.prompt', { v1: safeBrand }, `Audit ${safeBrand}'s Brand Voice DNA, signature phrases, and avoid-rules—highlight what makes our voice unmistakable.`),
          testId: 'mr-copilot-cmd-section-primary',
        },
        {
          id: 'qc-brand-new',
          label: translateFromActiveLanguage('board:copilotSuggestions.qc-brand-new.label', undefined, '🏷️ Spin Sub-Brand Persona'),
          prompt: translateFromActiveLanguage('board:copilotSuggestions.qc-brand-new.prompt', undefined, `Create a complementary sub-brand / series persona profile in Brands & Voice DNA for a new content pillar.`),
        },
      ];
    case 'videos':
      return [
        {
          id: 'qc-vid-scout',
          label: translateFromActiveLanguage('board:copilotSuggestions.qc-vid-scout.label', undefined, '🔎 Scout 2K+ View Reels'),
          prompt: translateFromActiveLanguage('board:copilotSuggestions.qc-vid-scout.prompt', { v1: safeBrand }, `Find 4 real playable Instagram Reels performing well in ${safeBrand}'s niche and save the best 2 directly into my Swipe Vault.`),
          testId: 'mr-copilot-cmd-section-primary',
        },
        {
          id: 'qc-vid-remix',
          label: translateFromActiveLanguage('board:copilotSuggestions.qc-vid-remix.label', undefined, '🎥 Remix Top Video'),
          prompt: (selectedContext) ? (translateFromActiveLanguage('board:copilotSuggestions.qc-vid-remix.prompt_a', { v1: selectedContext.title, v2: safeBrand }, `Remix "${selectedContext.title}" into an original 45s script in ${safeBrand}'s voice.`)) : (translateFromActiveLanguage('board:copilotSuggestions.qc-vid-remix.prompt_b', { v1: safeBrand }, `Pick the strongest hook structure from Video Radar and draft an original 45s script for ${safeBrand}.`)),
        },
      ];
    case 'ig-pulse':
      return [
        {
          id: 'qc-ig-audit',
          label: translateFromActiveLanguage('board:copilotSuggestions.qc-ig-audit.label', undefined, '📊 Diagnose Reel Views'),
          prompt: translateFromActiveLanguage('board:copilotSuggestions.qc-ig-audit.prompt', undefined, `Compare my tracked Instagram Reels performance (including verified view counts) and pinpoint the winning pattern to double down on.`),
          testId: 'mr-copilot-cmd-section-primary',
        },
        {
          id: 'qc-ig-hooks',
          label: translateFromActiveLanguage('board:copilotSuggestions.qc-ig-hooks.label', undefined, '🔥 3 Recovery Hooks'),
          prompt: translateFromActiveLanguage('board:copilotSuggestions.qc-ig-hooks.prompt', undefined, `Write 3 high-retention recovery hooks based on my latest IG Pulse metrics and save them as board ideas.`),
        },
      ];
    case 'script-editor':
    case 'script-overview':
    case 'script-pipeline':
      return [
        {
          id: 'qc-scr-hook',
          label: translateFromActiveLanguage('board:copilotSuggestions.qc-scr-hook.label', undefined, '⚡ 3 Stronger Cold Opens'),
          prompt: (selectedContext) ? (translateFromActiveLanguage('board:copilotSuggestions.qc-scr-hook.prompt_a', { v1: selectedContext.title }, `Rewrite the 0-3s cold open of "${selectedContext.title}" with 3 sharper spoken + visual hooks.`)) : (translateFromActiveLanguage('board:copilotSuggestions.qc-scr-hook.prompt_b', undefined, `Look at my active script in Script Studio and write 3 sharper 0-3s spoken + visual hooks.`)),
          testId: 'mr-copilot-cmd-section-primary',
        },
        {
          id: 'qc-scr-nextmon',
          label: translateFromActiveLanguage('board:copilotSuggestions.qc-scr-nextmon.label', undefined, '📅 Move to Next Monday'),
          prompt: (selectedContext) ? (translateFromActiveLanguage('board:copilotSuggestions.qc-scr-nextmon.prompt_a', { v1: selectedContext.title }, `For the next Monday, move "${selectedContext.title}" into next Monday on my calendar.`)) : (translateFromActiveLanguage('board:copilotSuggestions.qc-scr-nextmon.prompt_b', undefined, 'For the next Monday, move my latest script into next Monday on my calendar.')),
          testId: 'mr-copilot-cmd-next-monday',
        },
      ];
    case 'notes':
      return [
        {
          id: 'qc-notes-promote',
          label: translateFromActiveLanguage('board:copilotSuggestions.qc-notes-promote.label', undefined, '🎞️ Note → Script Draft'),
          prompt: (selectedContext) ? (translateFromActiveLanguage('board:copilotSuggestions.qc-notes-promote.prompt_a', { v1: selectedContext.title }, `Turn my note "${selectedContext.title}" into a full beat-by-beat Reel script draft.`)) : (translateFromActiveLanguage('board:copilotSuggestions.qc-notes-promote.prompt_b', undefined, `Pick my strongest pinned Idea Note and promote it into a complete Reel script draft.`)),
          testId: 'mr-copilot-cmd-section-primary',
        },
        {
          id: 'qc-notes-sprint',
          label: translateFromActiveLanguage('board:copilotSuggestions.qc-notes-sprint.label', undefined, '🗂️ Cluster Weekly Themes'),
          prompt: translateFromActiveLanguage('board:copilotSuggestions.qc-notes-sprint.prompt', undefined, `Group my scattered Idea Notes into 3 sharp weekly content pillars with hashtags.`),
        },
      ];
    case 'brainstorm':
      return [
        {
          id: 'qc-bs-save',
          label: translateFromActiveLanguage('board:copilotSuggestions.qc-bs-save.label', undefined, '⚡ Brainstorm & Save'),
          prompt: translateFromActiveLanguage('board:copilotSuggestions.qc-bs-save.prompt', { v1: safeBrand }, `Brainstorm 3 contrarian, high-retention video angles for ${safeBrand} and save them cleanly into my workspace.`),
          testId: 'mr-copilot-cmd-brainstorm',
        },
        {
          id: 'qc-bs-vault',
          label: translateFromActiveLanguage('board:copilotSuggestions.qc-bs-vault.label', undefined, '🗃️ Save Best Angle to Vault'),
          prompt: translateFromActiveLanguage('board:copilotSuggestions.qc-bs-vault.prompt', undefined, `Take our strongest brainstormed angle right now and archive its hook + format into my Swipe Vault.`),
        },
      ];
    case 'boards':
      return [
        {
          id: 'qc-boards-new',
          label: translateFromActiveLanguage('board:copilotSuggestions.qc-boards-new.label', undefined, '+ New Campaign Board'),
          prompt: translateFromActiveLanguage('board:copilotSuggestions.qc-boards-new.prompt', { v1: safeBrand }, `Create a brand-new Strategy Board for ${safeBrand}'s next campaign with Inspiration and Execution cards.`),
          testId: 'mr-copilot-cmd-section-primary',
        },
        {
          id: 'qc-boards-synth',
          label: translateFromActiveLanguage('board:copilotSuggestions.qc-boards-synth.label', undefined, 'Synthesize All Boards'),
          prompt: translateFromActiveLanguage('board:copilotSuggestions.qc-boards-synth.prompt', undefined, `Read across all my Strategy Boards and recommend the highest-upside campaign to film this week.`),
        },
      ];
    case 'prompts':
      return [
        {
          id: 'qc-prompts-gen',
          label: translateFromActiveLanguage('board:copilotSuggestions.qc-prompts-gen.label', undefined, '+ Craft 3 /Slash Prompts'),
          prompt: translateFromActiveLanguage('board:copilotSuggestions.qc-prompts-gen.prompt', { v1: safeBrand }, `Design 3 reusable /slash prompt workflows tailored specifically to ${safeBrand}'s content pipeline.`),
          testId: 'mr-copilot-cmd-section-primary',
        },
        {
          id: 'qc-prompts-skill',
          label: translateFromActiveLanguage('board:copilotSuggestions.qc-prompts-skill.label', undefined, 'Train Specialist Skill'),
          prompt: translateFromActiveLanguage('board:copilotSuggestions.qc-prompts-skill.prompt', { v1: safeBrand }, `Activate and train a custom Specialist Skill tailored to ${safeBrand}'s hooks and pacing.`),
        },
      ];
    case 'home':
      return [
        {
          id: 'qc-hq-today',
          label: translateFromActiveLanguage('board:copilotSuggestions.qc-hq-today.label', undefined, 'Top Shoot for Today'),
          prompt: translateFromActiveLanguage('board:copilotSuggestions.qc-hq-today.prompt', undefined, `Look across my Today HQ calendar, pinned notes, and active scripts—tell me the #1 piece to shoot today.`),
          testId: 'mr-copilot-cmd-section-primary',
        },
        {
          id: 'qc-hq-fill',
          label: translateFromActiveLanguage('board:copilotSuggestions.qc-hq-fill.label', undefined, 'Fill Empty Week Slots'),
          prompt: translateFromActiveLanguage('board:copilotSuggestions.qc-hq-fill.prompt', { v1: safeBrand }, `Inspect my upcoming week's calendar gaps and schedule 2 Reels + 1 Carousel for ${safeBrand}.`),
        },
      ];
    case 'carousel':
      return [
        {
          id: 'qc-car-new',
          label: translateFromActiveLanguage('board:copilotSuggestions.qc-car-new.label', undefined, '+ Build 7-Slide Deck'),
          prompt: translateFromActiveLanguage('board:copilotSuggestions.qc-car-new.prompt', { v1: safeBrand }, `Create and save a complete 7-slide Instagram Carousel draft for ${safeBrand} optimized for saves.`),
          testId: 'mr-copilot-cmd-section-primary',
        },
        {
          id: 'qc-car-hooks',
          label: translateFromActiveLanguage('board:copilotSuggestions.qc-car-hooks.label', undefined, '5 Slide-1 Headlines'),
          prompt: translateFromActiveLanguage('board:copilotSuggestions.qc-car-hooks.prompt', undefined, `Write 5 scroll-stopping Slide-1 cover headlines for my active Carousel deck.`),
        },
      ];
    case 'storyboard':
    case 'scenes':
    case 'director':
      return [
        {
          id: 'qc-prod-shots',
          label: translateFromActiveLanguage('board:copilotSuggestions.qc-prod-shots.label', undefined, '6-Shot Vertical Plan'),
          prompt: translateFromActiveLanguage('board:copilotSuggestions.qc-prod-shots.prompt', undefined, `Build a crisp 6-shot vertical filming plan (framing, lighting, movement) for my active production.`),
          testId: 'mr-copilot-cmd-section-primary',
        },
        {
          id: 'qc-prod-script',
          label: translateFromActiveLanguage('board:copilotSuggestions.qc-prod-script.label', undefined, 'Sync Plan -> Script'),
          prompt: translateFromActiveLanguage('board:copilotSuggestions.qc-prod-script.prompt', undefined, `Turn my active shot plan into a matched spoken script draft in Script Studio.`),
        },
      ];
    case 'sound':
      return [
        {
          id: 'qc-snd-cues',
          label: translateFromActiveLanguage('board:copilotSuggestions.qc-snd-cues.label', undefined, 'SFX & Pacing Markers'),
          prompt: translateFromActiveLanguage('board:copilotSuggestions.qc-snd-cues.prompt', undefined, `Annotate my active script with exact [SFX], silence drops, and music tempo cues.`),
          testId: 'mr-copilot-cmd-section-primary',
        },
        {
          id: 'qc-snd-vault',
          label: translateFromActiveLanguage('board:copilotSuggestions.qc-snd-vault.label', undefined, 'Save Audio Recipe -> Vault'),
          prompt: translateFromActiveLanguage('board:copilotSuggestions.qc-snd-vault.prompt', { v1: safeBrand }, `Save a reusable sound design & transition checklist for ${safeBrand} into Swipe Vault.`),
        },
      ];
    case 'analyzer':
      return [
        {
          id: 'qc-an-vault',
          label: translateFromActiveLanguage('board:copilotSuggestions.qc-an-vault.label', undefined, 'Archive Breakdown -> Vault'),
          prompt: translateFromActiveLanguage('board:copilotSuggestions.qc-an-vault.prompt', undefined, `Turn my latest video/script breakdown insights into a reusable hook entry in Swipe Vault.`),
          testId: 'mr-copilot-cmd-section-primary',
        },
        {
          id: 'qc-an-script',
          label: translateFromActiveLanguage('board:copilotSuggestions.qc-an-script.label', undefined, 'Apply Learnings -> Script'),
          prompt: translateFromActiveLanguage('board:copilotSuggestions.qc-an-script.prompt', undefined, `Draft a brand-new 45-second Reel script applying my latest saved script learnings.`),
        },
      ];
    case 'library':
      return [
        {
          id: 'qc-lib-audit',
          label: translateFromActiveLanguage('board:copilotSuggestions.qc-lib-audit.label', undefined, 'Rank Ready-to-Film Assets'),
          prompt: translateFromActiveLanguage('board:copilotSuggestions.qc-lib-audit.prompt', undefined, `Review my Library Vault & Pipeline and tell me the top 2 assets closest to publish-ready.`),
          testId: 'mr-copilot-cmd-section-primary',
        },
        {
          id: 'qc-lib-studio',
          label: translateFromActiveLanguage('board:copilotSuggestions.qc-lib-studio.label', undefined, 'Send Winner -> Studio'),
          prompt: translateFromActiveLanguage('board:copilotSuggestions.qc-lib-studio.prompt', undefined, `Take my strongest saved Library script and create a publish-ready Content Studio post.`),
        },
      ];
    default:
      return [
        {
          id: 'qc-wire-all',
          label: translateFromActiveLanguage('board:copilotSuggestions.qc-wire-all.label', undefined, 'Wire All Board Groups'),
          prompt: translateFromActiveLanguage('board:copilotSuggestions.qc-wire-all.prompt', undefined, 'Wire all groups and cards on my active Strategy Board into YouTuMax AI Agent and summarize how they connect.'),
          testId: 'mr-copilot-cmd-wire-all',
        },
        {
          id: 'qc-next-monday',
          label: translateFromActiveLanguage('board:copilotSuggestions.qc-next-monday.label', undefined, 'Move to Next Monday'),
          prompt: (selectedContext) ? (translateFromActiveLanguage('board:copilotSuggestions.qc-next-monday.prompt_a', { v1: selectedContext.title }, `For the next Monday, move "${selectedContext.title}" into next Monday on my calendar.`)) : (translateFromActiveLanguage('board:copilotSuggestions.qc-next-monday.prompt_b', undefined, 'For the next Monday, move my latest script into next Monday on my calendar.')),
          testId: 'mr-copilot-cmd-next-monday',
        },
        {
          id: 'qc-brainstorm',
          label: translateFromActiveLanguage('board:copilotSuggestions.qc-brainstorm.label', undefined, 'Brainstorm & Save'),
          prompt: translateFromActiveLanguage('board:copilotSuggestions.qc-brainstorm.prompt', { v1: safeBrand }, `Brainstorm 3 high-retention video ideas for ${safeBrand} based on my wired board & notes and save them.`),
          testId: 'mr-copilot-cmd-brainstorm',
        },
      ];
  }
}

export interface CopilotIdeaTabSnapshot {
  id: string;
  label: string;
  sectionLabel: string;
  variantSeed: number;
  cards: CopilotSuggestionCard[];
  createdAt: string;
}

/**
 * Generates an immutable Fresh Ideas tab snapshot for the current screen without
 * mutating or deleting the live Contextual Ideas tab. Guarantees cards differ from
 * the current Contextual Ideas baseline whenever possible.
 */
export function createFreshIdeaTabSnapshot(params: {
  existingTabs: CopilotIdeaTabSnapshot[];
  activeViewLabel: string;
  selectedContext: CopilotSelectedContext | null;
  brandName?: string;
  creatorProfile?: CreatorProfile | null;
  contextualCards?: CopilotSuggestionCard[];
  isDiscoveryMode?: boolean;
}): CopilotIdeaTabSnapshot {
  const nextNum =
    params.existingTabs.reduce((max, t) => Math.max(max, t.variantSeed), 0) + 1;
  const safeBrand = params.brandName || 'Creator Studio';
  const contextualIds = new Set((params.contextualCards || []).map((c) => c.id));
  const isDiscovery = Boolean(params.isDiscoveryMode);

  // Cycle cleanly across non-zero seeds (1, 2, 4, 5...) so Fresh #3 never collapses onto seed 0 (Contextual Ideas)
  const effectiveSeed = nextNum % 3 === 0 ? nextNum + 1 : nextNum;
  let cards = buildAdaptiveCopilotSuggestions(
    params.activeViewLabel,
    params.selectedContext,
    safeBrand,
    params.creatorProfile,
    effectiveSeed,
    isDiscovery
  );

  // If a section only had a single static pool and returned identical cards to Contextual Ideas,
  // build a fresh cross-workflow set adapted to the activeViewLabel so the new tab is genuinely fresh.
  const overlapsAll =
    cards.length > 0 &&
    contextualIds.size > 0 &&
    cards.every((c) => contextualIds.has(c.id));

  if (overlapsAll) {
    const cleanView = isDiscovery ? 'Discovery' : params.activeViewLabel || 'Workspace';
    const niche = isDiscovery
      ? 'short-form creator storytelling'
      : params.creatorProfile?.aiContext?.nicheLabel || params.creatorProfile?.niche || 'my niche';
    const angleShift = nextNum % 2 === 1 ? 'Contrarian & High-Retention' : 'Batch & Repurposing';
    cards = isDiscovery
      ? [
          {
            id: `fresh-disc-${nextNum}-reels`,
            title: 'Scout breakout IG Reels',
            subtitle: `Fresh angle set #${nextNum}`,
            prompt: 'Find 4 live playable Instagram Reels using fresh visual transitions and explain why the opening 3 seconds hold attention.',
            iconKey: 'trend',
          },
          {
            id: `fresh-disc-${nextNum}-hooks`,
            title: '5 unexpected 0-3s visual hooks',
            subtitle: 'Zero-cliche Frame-1 openers',
            prompt: 'Give me 5 fresh Frame-1 visual hook patterns currently working across high-retention Reels and Shorts.',
            iconKey: 'quote',
          },
          {
            id: `fresh-disc-${nextNum}-pacing`,
            title: 'Decode 20s rapid-cut pacing',
            subtitle: 'Cut rhythm & sound drops',
            prompt: 'Break down the exact cut cadence, audio shifts, and B-roll rhythm behind viral 20-second edits.',
            iconKey: 'film',
          },
          {
            id: `fresh-disc-${nextNum}-formats`,
            title: '3 repeatable series formats',
            subtitle: 'High-retention structures',
            prompt: 'Recommend 3 repeatable multi-episode short-form storytelling formats gaining traction right now.',
            iconKey: 'layers',
          },
          {
            id: `fresh-disc-${nextNum}-creators`,
            title: 'Cross-niche format gems',
            subtitle: 'Borrow outside your feed',
            prompt: 'Which storytelling mechanics from documentaries, sports, or design reels translate into viral short-form hooks?',
            iconKey: 'users',
          },
          {
            id: `fresh-disc-${nextNum}-carousels`,
            title: 'High-save carousel frameworks',
            subtitle: '7-slide visual structures',
            prompt: 'Compare 3 clean 7-slide carousel structures driving high saves and shares across creator niches.',
            iconKey: 'grid',
          },
        ]
      : [
          {
            id: `fresh-${nextNum}-vault`,
            title: `Generate 3 ${angleShift} Vault Swipes`,
            subtitle: `Inspired by ${cleanView.slice(0, 26)}`,
            prompt: `Based on what we're working on in ${cleanView}, generate 3 fresh ${angleShift.toLowerCase()} Swipe Vault items for ${safeBrand} (${niche}) and save them directly to Swipe Vault.`,
            iconKey: 'layers',
          },
          {
            id: `fresh-${nextNum}-hooks`,
            title: `5 unexpected 0-3s cold opens`,
            subtitle: `Fresh angle set #${nextNum}`,
            prompt: `Give me 5 completely fresh, non-obvious 0-3s cold opens tailored to ${cleanView} for ${safeBrand} in ${niche}.`,
            iconKey: 'quote',
          },
          {
            id: `fresh-${nextNum}-studio`,
            title: `Ship a Content Studio post`,
            subtitle: `Caption + hook + CTA`,
            prompt: `Turn our current focus in ${cleanView} into a publish-ready Content Studio post for ${safeBrand} and save it into Content Studio.`,
            iconKey: 'grid',
          },
          {
            id: `fresh-${nextNum}-script`,
            title: `Draft a 45s follow-up Script`,
            subtitle: `Save to Script Studio`,
            prompt: `Write a fresh 45-second Reel script inspired by ${cleanView} for ${safeBrand} and save it as a draft in Script Studio.`,
            iconKey: 'film',
          },
          {
            id: `fresh-${nextNum}-reels`,
            title: `Scout fresh live IG Reels`,
            subtitle: `New pacing references`,
            prompt: `Find 4 live playable Instagram Reels relevant to ${cleanView} and ${niche} right now so we can study fresh pacing.`,
            iconKey: 'trend',
          },
          {
            id: `fresh-${nextNum}-board`,
            title: `Add fresh angle card to Board`,
            subtitle: `Wire directly into AI Chat`,
            prompt: `Synthesize a fresh creative angle from ${cleanView} and drop it as a wired card on my active Strategy Board.`,
            iconKey: 'calendar',
          },
        ];
  }

  return {
    id: `fresh-${Date.now()}-${nextNum}`,
    label: `Fresh #${nextNum}`,
    sectionLabel: isDiscovery ? 'Discovery · Unbiased' : params.activeViewLabel || 'Workspace',
    variantSeed: nextNum,
    cards,
    createdAt: new Date().toISOString(),
  };
}

export function buildAdaptiveCopilotSuggestions(
  activeViewLabel: string,
  selectedContext: CopilotSelectedContext | null,
  brandName = 'Creator Studio',
  creatorProfile?: CreatorProfile | null,
  variantSeed = 0,
  isDiscoveryMode = false
): CopilotSuggestionCard[] {
  const variant = ((variantSeed % 3) + 3) % 3;

  if (isDiscoveryMode) {
    const discoveryPools: CopilotSuggestionCard[][] = [
      [
        {
          id: 'disc-reels-edits',
          title: translateFromActiveLanguage('board:copilotSuggestions.disc-reels-edits.title', undefined, 'Trending IG Reels edit styles'),
          subtitle: translateFromActiveLanguage('board:copilotSuggestions.disc-reels-edits.subtitle', undefined, 'Live playable visual examples'),
          prompt: translateFromActiveLanguage('board:copilotSuggestions.disc-reels-edits.prompt', undefined, 'Find 4 live playable Instagram Reels with trending visual editing styles and break down their pacing.'),
          iconKey: 'trend',
        },
        {
          id: 'disc-hooks-03',
          title: translateFromActiveLanguage('board:copilotSuggestions.disc-hooks-03.title', undefined, '5 viral 0-3s hook formulas'),
          subtitle: translateFromActiveLanguage('board:copilotSuggestions.disc-hooks-03.subtitle', undefined, 'Visual + spoken pattern breaks'),
          prompt: translateFromActiveLanguage('board:copilotSuggestions.disc-hooks-03.prompt', undefined, 'Show 5 high-retention 0-3s hook formulas working across short-form video right now with spoken examples.'),
          iconKey: 'quote',
        },
        {
          id: 'disc-tiktok-formats',
          title: translateFromActiveLanguage('board:copilotSuggestions.disc-tiktok-formats.title', undefined, 'Breakout TikTok story formats'),
          subtitle: translateFromActiveLanguage('board:copilotSuggestions.disc-tiktok-formats.subtitle', undefined, 'Live viral format research'),
          prompt: translateFromActiveLanguage('board:copilotSuggestions.disc-tiktok-formats.prompt', undefined, 'Find 4 live playable TikTok videos using standout storytelling structures and explain why viewers finish them.'),
          iconKey: 'film',
        },
        {
          id: 'disc-motion-broll',
          title: translateFromActiveLanguage('board:copilotSuggestions.disc-motion-broll.title', undefined, 'Cinematic B-roll & match cuts'),
          subtitle: translateFromActiveLanguage('board:copilotSuggestions.disc-motion-broll.subtitle', undefined, 'High-craft visual pacing'),
          prompt: translateFromActiveLanguage('board:copilotSuggestions.disc-motion-broll.prompt', undefined, 'Break down how viral short-form creators use match cuts, speed ramps, and lighting shifts to hold attention.'),
          iconKey: 'layers',
        },
        {
          id: 'disc-creators-study',
          title: translateFromActiveLanguage('board:copilotSuggestions.disc-creators-study.title', undefined, 'Standout visual storytellers'),
          subtitle: translateFromActiveLanguage('board:copilotSuggestions.disc-creators-study.subtitle', undefined, 'Fresh format benchmarks'),
          prompt: translateFromActiveLanguage('board:copilotSuggestions.disc-creators-study.prompt', undefined, 'What emerging short-form storytelling signatures are gaining traction without clickbait right now?'),
          iconKey: 'users',
        },
        {
          id: 'disc-carousel-trends',
          title: translateFromActiveLanguage('board:copilotSuggestions.disc-carousel-trends.title', undefined, 'High-save carousel templates'),
          subtitle: translateFromActiveLanguage('board:copilotSuggestions.disc-carousel-trends.subtitle', undefined, 'Clean slide-by-slide pacing'),
          prompt: translateFromActiveLanguage('board:copilotSuggestions.disc-carousel-trends.prompt', undefined, 'Break down 3 clean Instagram Carousel storytelling structures driving high saves and shares right now.'),
          iconKey: 'grid',
        },
      ],
      [
        {
          id: 'disc-v1-audio',
          title: translateFromActiveLanguage('board:copilotSuggestions.disc-v1-audio.title', undefined, 'Audio-led hook transitions'),
          subtitle: translateFromActiveLanguage('board:copilotSuggestions.disc-v1-audio.subtitle', undefined, 'Sound design & silence drops'),
          prompt: translateFromActiveLanguage('board:copilotSuggestions.disc-v1-audio.prompt', undefined, 'Analyze how viral Reels use silence drops, foley hits, and beat switches in the first 3 seconds.'),
          iconKey: 'trend',
        },
        {
          id: 'disc-v1-ytshorts',
          title: translateFromActiveLanguage('board:copilotSuggestions.disc-v1-ytshorts.title', undefined, 'Scout breakout YouTube Shorts'),
          subtitle: translateFromActiveLanguage('board:copilotSuggestions.disc-v1-ytshorts.subtitle', undefined, 'Live retention benchmarks'),
          prompt: translateFromActiveLanguage('board:copilotSuggestions.disc-v1-ytshorts.prompt', undefined, 'Find 4 live playable YouTube Shorts with strong narrative payoff and break down their arc.'),
          iconKey: 'film',
        },
        {
          id: 'disc-v1-framing',
          title: translateFromActiveLanguage('board:copilotSuggestions.disc-v1-framing.title', undefined, 'Frame-1 curiosity overlays'),
          subtitle: translateFromActiveLanguage('board:copilotSuggestions.disc-v1-framing.subtitle', undefined, 'Silent scroller stoppers'),
          prompt: translateFromActiveLanguage('board:copilotSuggestions.disc-v1-framing.prompt', undefined, 'Give 6 crisp <=6-word Frame-1 on-screen text formulas that stop silent mobile scrollers.'),
          iconKey: 'quote',
        },
        {
          id: 'disc-v1-docu',
          title: translateFromActiveLanguage('board:copilotSuggestions.disc-v1-docu.title', undefined, 'Mini-doc 30s pacing map'),
          subtitle: translateFromActiveLanguage('board:copilotSuggestions.disc-v1-docu.subtitle', undefined, 'Hook -> tension -> reveal'),
          prompt: translateFromActiveLanguage('board:copilotSuggestions.disc-v1-docu.prompt', undefined, 'Map a high-retention 30-second mini-documentary cut structure with exact beat timings.'),
          iconKey: 'layers',
        },
        {
          id: 'disc-v1-cross',
          title: translateFromActiveLanguage('board:copilotSuggestions.disc-v1-cross.title', undefined, 'Cross-niche viral mechanics'),
          subtitle: translateFromActiveLanguage('board:copilotSuggestions.disc-v1-cross.subtitle', undefined, 'Architecture, food & sport'),
          prompt: translateFromActiveLanguage('board:copilotSuggestions.disc-v1-cross.prompt', undefined, 'Extract 3 visual storytelling mechanics from cinema or sports edits that work in any creator niche.'),
          iconKey: 'users',
        },
        {
          id: 'disc-v1-loop',
          title: translateFromActiveLanguage('board:copilotSuggestions.disc-v1-loop.title', undefined, 'Seamless ending loop tricks'),
          subtitle: translateFromActiveLanguage('board:copilotSuggestions.disc-v1-loop.subtitle', undefined, 'Boost replay rate cleanly'),
          prompt: translateFromActiveLanguage('board:copilotSuggestions.disc-v1-loop.prompt', undefined, 'Show 4 clean audio-visual loop techniques that increase replay rate without feeling gimmicky.'),
          iconKey: 'grid',
        },
      ],
      [
        {
          id: 'disc-v2-contrarian',
          title: translateFromActiveLanguage('board:copilotSuggestions.disc-v2-contrarian.title', undefined, 'Contrarian opener blueprints'),
          subtitle: translateFromActiveLanguage('board:copilotSuggestions.disc-v2-contrarian.subtitle', undefined, 'Stand out in crowded feeds'),
          prompt: translateFromActiveLanguage('board:copilotSuggestions.disc-v2-contrarian.prompt', undefined, 'Break down 5 contrarian opening lines that challenge conventional advice without sounding clickbaity.'),
          iconKey: 'quote',
        },
        {
          id: 'disc-v2-gym-broll',
          title: translateFromActiveLanguage('board:copilotSuggestions.disc-v2-gym-broll.title', undefined, 'Scout cinematic solo B-roll'),
          subtitle: translateFromActiveLanguage('board:copilotSuggestions.disc-v2-gym-broll.subtitle', undefined, 'Live playable visual refs'),
          prompt: translateFromActiveLanguage('board:copilotSuggestions.disc-v2-gym-broll.prompt', undefined, 'Find 4 live playable Instagram Reels showcasing clean solo filmmaking B-roll and dynamic camera movement.'),
          iconKey: 'trend',
        },
        {
          id: 'disc-v2-aroll',
          title: translateFromActiveLanguage('board:copilotSuggestions.disc-v2-aroll.title', undefined, 'A-roll vs B-roll cut ratios'),
          subtitle: translateFromActiveLanguage('board:copilotSuggestions.disc-v2-aroll.subtitle', undefined, 'Optimal retention rhythm'),
          prompt: translateFromActiveLanguage('board:copilotSuggestions.disc-v2-aroll.prompt', undefined, 'Compare 60/40 vs rapid-cut B-roll ratios in 25-second educational Reels and when each wins.'),
          iconKey: 'film',
        },
        {
          id: 'disc-v2-series',
          title: translateFromActiveLanguage('board:copilotSuggestions.disc-v2-series.title', undefined, 'Episodic series hooks'),
          subtitle: translateFromActiveLanguage('board:copilotSuggestions.disc-v2-series.subtitle', undefined, 'Build bingeable arcs'),
          prompt: translateFromActiveLanguage('board:copilotSuggestions.disc-v2-series.prompt', undefined, 'Break down how top short-form creators structure episodic series so viewers subscribe for Part 2.'),
          iconKey: 'layers',
        },
        {
          id: 'disc-v2-cta',
          title: translateFromActiveLanguage('board:copilotSuggestions.disc-v2-cta.title', undefined, 'Zero-cringe save triggers'),
          subtitle: translateFromActiveLanguage('board:copilotSuggestions.disc-v2-cta.subtitle', undefined, 'Natural ending payoffs'),
          prompt: translateFromActiveLanguage('board:copilotSuggestions.disc-v2-cta.prompt', undefined, 'Share 4 subtle end-of-video payoff lines that earn saves and shares organically.'),
          iconKey: 'users',
        },
        {
          id: 'disc-v2-lighting',
          title: translateFromActiveLanguage('board:copilotSuggestions.disc-v2-lighting.title', undefined, 'Moody practical light setups'),
          subtitle: translateFromActiveLanguage('board:copilotSuggestions.disc-v2-lighting.subtitle', undefined, 'High-contrast frame craft'),
          prompt: translateFromActiveLanguage('board:copilotSuggestions.disc-v2-lighting.prompt', undefined, 'Compare 3 minimal practical lighting setups that make talking-head Reels look cinematic immediately.'),
          iconKey: 'grid',
        },
      ],
    ];
    return discoveryPools[variant];
  }

  const safeBrand = brandName || 'Creator Studio';
  const nicheLabel =
    creatorProfile?.aiContext?.nicheLabel || creatorProfile?.niche || 'my niche';
  const nicheShort = nicheLabel.slice(0, 34);
  const bottleneck = creatorProfile?.aiContext?.bottleneckLabel || 'opening hooks & retention';
  const hasViralDNA = Boolean(
    creatorProfile?.viralVideoInsights &&
      (creatorProfile.viralVideoInsights.provenHooks.length > 0 ||
        creatorProfile.viralVideoInsights.winningTopics.length > 0)
  );
  const section = resolveCopilotSectionKey(activeViewLabel);

  // 1. Item-specific deep selection always takes priority when user clicked a specific video/script/carousel/card
  if (selectedContext?.kind === 'video') {
    if (variant === 1) {
      return [
        {
          id: 'vid-v1-vault',
          title: translateFromActiveLanguage('board:copilotSuggestions.vid-v1-vault.title', undefined, 'Archive hook into Swipe Vault'),
          subtitle: translateFromActiveLanguage('board:copilotSuggestions.vid-v1-vault.subtitle', undefined, 'Save structured breakdown'),
          prompt: translateFromActiveLanguage('board:copilotSuggestions.vid-v1-vault.prompt', { v1: selectedContext.title }, `Analyze "${selectedContext.title}" and save its hook formula, visual cadence, and remake notes directly into my Swipe Vault.`),
          iconKey: 'layers',
        },
        {
          id: 'vid-v1-studio',
          title: translateFromActiveLanguage('board:copilotSuggestions.vid-v1-studio.title', undefined, 'Create Content Studio post'),
          subtitle: translateFromActiveLanguage('board:copilotSuggestions.vid-v1-studio.subtitle', undefined, 'Ready-to-ship remake'),
          prompt: translateFromActiveLanguage('board:copilotSuggestions.vid-v1-studio.prompt', { v1: selectedContext.title, v2: safeBrand }, `Turn "${selectedContext.title}" into an original Content Studio post (hook + caption + CTA) for ${safeBrand} and save it in Content Studio.`),
          iconKey: 'film',
        },
        {
          id: 'vid-v1-shots',
          title: translateFromActiveLanguage('board:copilotSuggestions.vid-v1-shots.title', undefined, 'Shot-by-shot camera breakdown'),
          subtitle: translateFromActiveLanguage('board:copilotSuggestions.vid-v1-shots.subtitle', undefined, 'Lighting & pacing rhythm'),
          prompt: translateFromActiveLanguage('board:copilotSuggestions.vid-v1-shots.prompt', { v1: selectedContext.title, v2: safeBrand }, `Map every camera angle, cut timing, and visual transition in "${selectedContext.title}" so ${safeBrand} can film a remake cleanly.`),
          iconKey: 'grid',
        },
        {
          id: 'vid-v1-series',
          title: translateFromActiveLanguage('board:copilotSuggestions.vid-v1-series.title', undefined, 'Spin into 3-episode series'),
          subtitle: translateFromActiveLanguage('board:copilotSuggestions.vid-v1-series.subtitle', undefined, 'Part 1, 2 & 3 concepts'),
          prompt: translateFromActiveLanguage('board:copilotSuggestions.vid-v1-series.prompt', { v1: selectedContext.title, v2: nicheLabel }, `Expand the premise of "${selectedContext.title}" into a 3-part Reels mini-series for ${nicheLabel}.`),
          iconKey: 'calendar',
        },
        {
          id: 'vid-v1-contrarian',
          title: translateFromActiveLanguage('board:copilotSuggestions.vid-v1-contrarian.title', undefined, 'Flip into contrarian take'),
          subtitle: translateFromActiveLanguage('board:copilotSuggestions.vid-v1-contrarian.subtitle', undefined, 'Challenge common advice'),
          prompt: translateFromActiveLanguage('board:copilotSuggestions.vid-v1-contrarian.prompt', { v1: selectedContext.title, v2: safeBrand }, `Give me 3 contrarian counter-arguments or plot-twist opens inspired by "${selectedContext.title}" for ${safeBrand}.`),
          iconKey: 'quote',
        },
        {
          id: 'vid-v1-sound',
          title: translateFromActiveLanguage('board:copilotSuggestions.vid-v1-sound.title', undefined, 'Audio & cut-hit timing'),
          subtitle: translateFromActiveLanguage('board:copilotSuggestions.vid-v1-sound.subtitle', undefined, 'Music & SFX pacing plan'),
          prompt: translateFromActiveLanguage('board:copilotSuggestions.vid-v1-sound.prompt', { v1: safeBrand, v2: selectedContext.title }, `Break down what music tempo, ambient room tone, and SFX hits would elevate a ${safeBrand} remake of "${selectedContext.title}".`),
          iconKey: 'trend',
        },
      ];
    }
    if (variant === 2) {
      return [
        {
          id: 'vid-v2-board',
          title: translateFromActiveLanguage('board:copilotSuggestions.vid-v2-board.title', undefined, 'Drop teardown card to Board'),
          subtitle: translateFromActiveLanguage('board:copilotSuggestions.vid-v2-board.subtitle', undefined, 'Add to Inspiration group'),
          prompt: translateFromActiveLanguage('board:copilotSuggestions.vid-v2-board.prompt', { v1: selectedContext.title }, `Create a structured Strategy Board inspiration card summarizing the retention triggers of "${selectedContext.title}" inside my Inspiration group.`),
          iconKey: 'grid',
        },
        {
          id: 'vid-v2-coldopen',
          title: translateFromActiveLanguage('board:copilotSuggestions.vid-v2-coldopen.title', undefined, 'Write 5 Frame-1 overlays'),
          subtitle: translateFromActiveLanguage('board:copilotSuggestions.vid-v2-coldopen.subtitle', undefined, 'Stop silent scrollers'),
          prompt: translateFromActiveLanguage('board:copilotSuggestions.vid-v2-coldopen.prompt', { v1: safeBrand, v2: selectedContext.title }, `Write 5 punchy <=7-word Frame-1 screen text overlays for a ${safeBrand} remake of "${selectedContext.title}".`),
          iconKey: 'quote',
        },
        {
          id: 'vid-v2-cta',
          title: translateFromActiveLanguage('board:copilotSuggestions.vid-v2-cta.title', undefined, 'Save-trigger caption & CTA'),
          subtitle: translateFromActiveLanguage('board:copilotSuggestions.vid-v2-cta.subtitle', undefined, 'Turn views to follows'),
          prompt: translateFromActiveLanguage('board:copilotSuggestions.vid-v2-cta.prompt', { v1: selectedContext.title, v2: nicheLabel }, `Write a high-save Instagram caption + pinned comment for a remake of "${selectedContext.title}" in ${nicheLabel}.`),
          iconKey: 'users',
        },
        {
          id: 'vid-v2-live',
          title: translateFromActiveLanguage('board:copilotSuggestions.vid-v2-live.title', undefined, 'Scout 4 higher-tension Reels'),
          subtitle: translateFromActiveLanguage('board:copilotSuggestions.vid-v2-live.subtitle', { v1: nicheShort }, `Live in ${nicheShort}`),
          prompt: translateFromActiveLanguage('board:copilotSuggestions.vid-v2-live.prompt', { v1: nicheLabel, v2: selectedContext.title }, `Find 4 live playable Reels in ${nicheLabel} that combine "${selectedContext.title}" energy with stronger 0-3s visual proof.`),
          iconKey: 'trend',
        },
        {
          id: 'vid-v2-script',
          title: translateFromActiveLanguage('board:copilotSuggestions.vid-v2-script.title', undefined, '20-sec ultra-tight remake'),
          subtitle: translateFromActiveLanguage('board:copilotSuggestions.vid-v2-script.subtitle', undefined, 'Zero-fluff spoken beats'),
          prompt: translateFromActiveLanguage('board:copilotSuggestions.vid-v2-script.prompt', { v1: selectedContext.title, v2: safeBrand }, `Draft an ultra-tight 20-second Reel script inspired by "${selectedContext.title}" tailored to ${safeBrand}.`),
          iconKey: 'film',
        },
        {
          id: 'vid-v2-car',
          title: translateFromActiveLanguage('board:copilotSuggestions.vid-v2-car.title', undefined, '6-slide educational deck'),
          subtitle: translateFromActiveLanguage('board:copilotSuggestions.vid-v2-car.subtitle', undefined, 'Carousel adaptation'),
          prompt: translateFromActiveLanguage('board:copilotSuggestions.vid-v2-car.prompt', { v1: selectedContext.title }, `Convert "${selectedContext.title}" into a 6-slide Instagram Carousel and save it as a draft.`),
          iconKey: 'layers',
        },
      ];
    }
    return [
      {
        id: 'vid-hook',
        title: translateFromActiveLanguage('board:copilotSuggestions.vid-hook.title', undefined, 'Deconstruct this hook'),
        subtitle: translateFromActiveLanguage('board:copilotSuggestions.vid-hook.subtitle', undefined, 'First 3 seconds & pacing'),
        prompt: translateFromActiveLanguage('board:copilotSuggestions.vid-hook.prompt', { v1: selectedContext.title, v2: safeBrand, v3: nicheLabel }, `Break down the exact 0-3s hook, visual pacing, and retention beats of "${selectedContext.title}" and show how ${safeBrand} can adapt it for ${nicheLabel}.`),
        iconKey: 'quote',
      },
      {
        id: 'vid-similar',
        title: translateFromActiveLanguage('board:copilotSuggestions.vid-similar.title', undefined, 'Find similar IG Reels'),
        subtitle: translateFromActiveLanguage('board:copilotSuggestions.vid-similar.subtitle', undefined, 'Live playable references'),
        prompt: translateFromActiveLanguage('board:copilotSuggestions.vid-similar.prompt', { v1: selectedContext.title, v2: nicheLabel }, `Find 4 playable Instagram Reels similar in style and concept to "${selectedContext.title}" tailored for ${nicheLabel}.`),
        iconKey: 'trend',
      },
      {
        id: 'vid-script',
        title: translateFromActiveLanguage('board:copilotSuggestions.vid-script.title', { v1: safeBrand }, `Remix for ${safeBrand}`),
        subtitle: translateFromActiveLanguage('board:copilotSuggestions.vid-script.subtitle', undefined, 'Beat-by-beat short script'),
        prompt: translateFromActiveLanguage('board:copilotSuggestions.vid-script.prompt', { v1: selectedContext.title, v2: safeBrand, v3: nicheLabel }, `Turn "${selectedContext.title}" into an original 45-second Instagram Reel script in ${safeBrand}'s voice with spoken hook + visual cues for ${nicheLabel}.`),
        iconKey: 'film',
      },
      {
        id: 'vid-carousel',
        title: translateFromActiveLanguage('board:copilotSuggestions.vid-carousel.title', undefined, 'Convert to Carousel'),
        subtitle: translateFromActiveLanguage('board:copilotSuggestions.vid-carousel.subtitle', undefined, '7-slide swipe deck outline'),
        prompt: translateFromActiveLanguage('board:copilotSuggestions.vid-carousel.prompt', { v1: selectedContext.title, v2: safeBrand }, `Adapt the core thesis from "${selectedContext.title}" into a high-save 7-slide Instagram Carousel for ${safeBrand}.`),
        iconKey: 'layers',
      },
      {
        id: 'vid-angle',
        title: translateFromActiveLanguage('board:copilotSuggestions.vid-angle.title', undefined, '3 Contrarian angles'),
        subtitle: translateFromActiveLanguage('board:copilotSuggestions.vid-angle.subtitle', undefined, 'Stand out in the feed'),
        prompt: translateFromActiveLanguage('board:copilotSuggestions.vid-angle.prompt', { v1: selectedContext.title, v2: nicheLabel }, `Give me 3 stronger, more contrarian story angles inspired by "${selectedContext.title}" for ${nicheLabel} that avoid generic cliches.`),
        iconKey: 'grid',
      },
      {
        id: 'vid-creators',
        title: translateFromActiveLanguage('board:copilotSuggestions.vid-creators.title', undefined, 'Creators to study next'),
        subtitle: translateFromActiveLanguage('board:copilotSuggestions.vid-creators.subtitle', { v1: nicheShort }, `Winning in ${nicheShort}`),
        prompt: translateFromActiveLanguage('board:copilotSuggestions.vid-creators.prompt', { v1: safeBrand, v2: nicheLabel, v3: selectedContext.title }, `What creator formats and storytelling signatures should ${safeBrand} study next in ${nicheLabel} based on "${selectedContext.title}"?`),
        iconKey: 'users',
      },
    ];
  }

  if (selectedContext?.kind === 'carousel') {
    const coverPool: CopilotSuggestionCard[][] = [
      [
        {
          id: 'car-hook',
          title: translateFromActiveLanguage('board:copilotSuggestions.car-hook.title', undefined, 'Sharpen Slide 1 hook'),
          subtitle: translateFromActiveLanguage('board:copilotSuggestions.car-hook.subtitle', undefined, '5 scroll-stopping covers'),
          prompt: translateFromActiveLanguage('board:copilotSuggestions.car-hook.prompt', { v1: selectedContext.title, v2: safeBrand }, `Rewrite Slide 1 of "${selectedContext.title}" into 5 sharper, scroll-stopping cover headlines for ${safeBrand}.`),
          iconKey: 'quote',
        },
        {
          id: 'car-reel',
          title: translateFromActiveLanguage('board:copilotSuggestions.car-reel.title', undefined, 'Turn deck into a Reel'),
          subtitle: translateFromActiveLanguage('board:copilotSuggestions.car-reel.subtitle', undefined, '45s vertical adaptation'),
          prompt: translateFromActiveLanguage('board:copilotSuggestions.car-reel.prompt', { v1: selectedContext.title, v2: nicheLabel }, `Convert the carousel deck "${selectedContext.title}" into a high-retention 45-second Instagram Reel script with visual cues tailored to ${nicheLabel}.`),
          iconKey: 'film',
        },
        {
          id: 'car-inspo',
          title: translateFromActiveLanguage('board:copilotSuggestions.car-inspo.title', undefined, 'Find matching IG Reels'),
          subtitle: translateFromActiveLanguage('board:copilotSuggestions.car-inspo.subtitle', undefined, 'Live visual references'),
          prompt: translateFromActiveLanguage('board:copilotSuggestions.car-inspo.prompt', { v1: selectedContext.title }, `Find live playable Instagram Reels on the same topic as "${selectedContext.title}" for pacing inspiration.`),
          iconKey: 'trend',
        },
        {
          id: 'car-tighten',
          title: translateFromActiveLanguage('board:copilotSuggestions.car-tighten.title', undefined, 'Tighten slide flow'),
          subtitle: translateFromActiveLanguage('board:copilotSuggestions.car-tighten.subtitle', undefined, 'Cut fluff & boost saves'),
          prompt: translateFromActiveLanguage('board:copilotSuggestions.car-tighten.prompt', { v1: selectedContext.title }, `Audit the slide-by-slide flow of "${selectedContext.title}" and tighten every weak transition so viewers swipe to the last slide.`),
          iconKey: 'layers',
        },
        {
          id: 'car-caption',
          title: translateFromActiveLanguage('board:copilotSuggestions.car-caption.title', undefined, 'Write caption + CTA'),
          subtitle: translateFromActiveLanguage('board:copilotSuggestions.car-caption.subtitle', undefined, 'Save & share trigger'),
          prompt: translateFromActiveLanguage('board:copilotSuggestions.car-caption.prompt', { v1: selectedContext.title, v2: safeBrand }, `Write an Instagram caption and pinned first comment for "${selectedContext.title}" designed to drive saves and DMs for ${safeBrand}.`),
          iconKey: 'grid',
        },
        {
          id: 'car-plan',
          title: translateFromActiveLanguage('board:copilotSuggestions.car-plan.title', undefined, 'Build Part 2 follow-up'),
          subtitle: translateFromActiveLanguage('board:copilotSuggestions.car-plan.subtitle', undefined, 'Series momentum'),
          prompt: translateFromActiveLanguage('board:copilotSuggestions.car-plan.prompt', { v1: selectedContext.title }, `Design a Part 2 sequel concept and publish timing for "${selectedContext.title}".`),
          iconKey: 'calendar',
        },
      ],
      [
        {
          id: 'car-v1-tension',
          title: translateFromActiveLanguage('board:copilotSuggestions.car-v1-tension.title', undefined, 'Add slide-to-slide curiosity'),
          subtitle: translateFromActiveLanguage('board:copilotSuggestions.car-v1-tension.subtitle', undefined, 'Stop mid-deck drop-off'),
          prompt: translateFromActiveLanguage('board:copilotSuggestions.car-v1-tension.prompt', { v1: selectedContext.title }, `Rewrite the transition lines between slides 2->6 of "${selectedContext.title}" so every slide creates an open loop into the next.`),
          iconKey: 'layers',
        },
        {
          id: 'car-v1-studio',
          title: translateFromActiveLanguage('board:copilotSuggestions.car-v1-studio.title', undefined, 'Queue in Content Studio'),
          subtitle: translateFromActiveLanguage('board:copilotSuggestions.car-v1-studio.subtitle', undefined, 'Publish-ready post package'),
          prompt: translateFromActiveLanguage('board:copilotSuggestions.car-v1-studio.prompt', { v1: selectedContext.title }, `Turn "${selectedContext.title}" into a publish-ready Content Studio post with caption, hashtags, and CTA.`),
          iconKey: 'grid',
        },
        {
          id: 'car-v1-visuals',
          title: translateFromActiveLanguage('board:copilotSuggestions.car-v1-visuals.title', undefined, 'Art direction per slide'),
          subtitle: translateFromActiveLanguage('board:copilotSuggestions.car-v1-visuals.subtitle', undefined, 'Typography & contrast cues'),
          prompt: translateFromActiveLanguage('board:copilotSuggestions.car-v1-visuals.prompt', { v1: selectedContext.title }, `Specify clean visual hierarchy, contrast zones, and photo/frame pairing for each slide of "${selectedContext.title}".`),
          iconKey: 'film',
        },
        {
          id: 'car-v1-vault',
          title: translateFromActiveLanguage('board:copilotSuggestions.car-v1-vault.title', undefined, 'Save hook to Swipe Vault'),
          subtitle: translateFromActiveLanguage('board:copilotSuggestions.car-v1-vault.subtitle', undefined, 'Archive reusable angle'),
          prompt: translateFromActiveLanguage('board:copilotSuggestions.car-v1-vault.prompt', { v1: selectedContext.title }, `Extract the core swipe framework from "${selectedContext.title}" and save it into my Swipe Vault.`),
          iconKey: 'quote',
        },
        {
          id: 'car-v1-dm',
          title: translateFromActiveLanguage('board:copilotSuggestions.car-v1-dm.title', undefined, 'Keyword DM funnel CTA'),
          subtitle: translateFromActiveLanguage('board:copilotSuggestions.car-v1-dm.subtitle', undefined, 'Turn savers into leads'),
          prompt: translateFromActiveLanguage('board:copilotSuggestions.car-v1-dm.prompt', { v1: selectedContext.title }, `Write 3 high-converting final-slide DM / comment triggers tailored to "${selectedContext.title}".`),
          iconKey: 'users',
        },
        {
          id: 'car-v1-sched',
          title: translateFromActiveLanguage('board:copilotSuggestions.car-v1-sched.title', undefined, 'Schedule optimal slot'),
          subtitle: translateFromActiveLanguage('board:copilotSuggestions.car-v1-sched.subtitle', undefined, 'Lock publish date'),
          prompt: translateFromActiveLanguage('board:copilotSuggestions.car-v1-sched.prompt', { v1: selectedContext.title }, `Schedule "${selectedContext.title}" on my calendar for the best day this coming week.`),
          iconKey: 'calendar',
        },
      ],
    ];
    return coverPool[variant % coverPool.length];
  }

  if (selectedContext?.kind === 'script') {
    const scriptPool: CopilotSuggestionCard[][] = [
      [
        {
          id: 'scr-hook',
          title: translateFromActiveLanguage('board:copilotSuggestions.scr-hook.title', undefined, 'Upgrade 0-3s hook'),
          subtitle: translateFromActiveLanguage('board:copilotSuggestions.scr-hook.subtitle', undefined, '3 stronger cold opens'),
          prompt: translateFromActiveLanguage('board:copilotSuggestions.scr-hook.prompt', { v1: selectedContext.title, v2: safeBrand }, `Rewrite the opening 3 seconds of "${selectedContext.title}" into 3 stronger visual + spoken cold opens for ${safeBrand}.`),
          iconKey: 'quote',
        },
        {
          id: 'scr-reels',
          title: translateFromActiveLanguage('board:copilotSuggestions.scr-reels.title', undefined, 'Find visual IG Reels'),
          subtitle: translateFromActiveLanguage('board:copilotSuggestions.scr-reels.subtitle', undefined, 'Live pacing inspiration'),
          prompt: translateFromActiveLanguage('board:copilotSuggestions.scr-reels.prompt', { v1: selectedContext.title, v2: nicheLabel }, `Find 4 playable Instagram Reels that match the topic and pacing of "${selectedContext.title}" in ${nicheLabel}.`),
          iconKey: 'trend',
        },
        {
          id: 'scr-car',
          title: translateFromActiveLanguage('board:copilotSuggestions.scr-car.title', undefined, 'Repurpose to Carousel'),
          subtitle: translateFromActiveLanguage('board:copilotSuggestions.scr-car.subtitle', undefined, '7-slide visual summary'),
          prompt: translateFromActiveLanguage('board:copilotSuggestions.scr-car.prompt', { v1: selectedContext.title }, `Turn my script "${selectedContext.title}" into a tight 7-slide Instagram Carousel outline.`),
          iconKey: 'layers',
        },
        {
          id: 'scr-audit',
          title: translateFromActiveLanguage('board:copilotSuggestions.scr-audit.title', undefined, 'Retention beat audit'),
          subtitle: translateFromActiveLanguage('board:copilotSuggestions.scr-audit.subtitle', undefined, 'Spot drop-off moments'),
          prompt: translateFromActiveLanguage('board:copilotSuggestions.scr-audit.prompt', { v1: selectedContext.title }, `Audit "${selectedContext.title}" for pacing dead zones and suggest exact pattern interrupts every 4-6 seconds.`),
          iconKey: 'film',
        },
        {
          id: 'scr-shoot',
          title: translateFromActiveLanguage('board:copilotSuggestions.scr-shoot.title', undefined, 'Recording & visual plan'),
          subtitle: translateFromActiveLanguage('board:copilotSuggestions.scr-shoot.subtitle', undefined, 'Props, visuals & cues'),
          prompt: translateFromActiveLanguage('board:copilotSuggestions.scr-shoot.prompt', { v1: selectedContext.title }, `Create a fast, practical recording checklist with visual proof cues and on-screen text beats for "${selectedContext.title}".`),
          iconKey: 'grid',
        },
        {
          id: 'scr-cal',
          title: translateFromActiveLanguage('board:copilotSuggestions.scr-cal.title', undefined, 'Prep launch checklist'),
          subtitle: translateFromActiveLanguage('board:copilotSuggestions.scr-cal.subtitle', undefined, 'Caption & posting plan'),
          prompt: translateFromActiveLanguage('board:copilotSuggestions.scr-cal.prompt', { v1: selectedContext.title }, `Create a posting checklist, cover text, and caption for launching "${selectedContext.title}" on Instagram Reels.`),
          iconKey: 'calendar',
        },
      ],
      [
        {
          id: 'scr-v1-punch',
          title: translateFromActiveLanguage('board:copilotSuggestions.scr-v1-punch.title', undefined, 'Trim script by 20%'),
          subtitle: translateFromActiveLanguage('board:copilotSuggestions.scr-v1-punch.subtitle', undefined, 'Tighter breath & cadence'),
          prompt: translateFromActiveLanguage('board:copilotSuggestions.scr-v1-punch.prompt', { v1: selectedContext.title, v2: safeBrand }, `Tighten "${selectedContext.title}" by cutting filler words while keeping ${safeBrand}'s authentic voice intact.`),
          iconKey: 'film',
        },
        {
          id: 'scr-v1-broll',
          title: translateFromActiveLanguage('board:copilotSuggestions.scr-v1-broll.title', undefined, 'B-Roll & lighting cues'),
          subtitle: translateFromActiveLanguage('board:copilotSuggestions.scr-v1-broll.subtitle', undefined, 'Exact shot list'),
          prompt: translateFromActiveLanguage('board:copilotSuggestions.scr-v1-broll.prompt', { v1: selectedContext.title }, `Generate a shot-by-shot B-roll, framing, and lighting direction table for "${selectedContext.title}".`),
          iconKey: 'grid',
        },
        {
          id: 'scr-v1-sound',
          title: translateFromActiveLanguage('board:copilotSuggestions.scr-v1-sound.title', undefined, 'SFX & music drop beats'),
          subtitle: translateFromActiveLanguage('board:copilotSuggestions.scr-v1-sound.subtitle', undefined, 'Rhythm every 3 seconds'),
          prompt: translateFromActiveLanguage('board:copilotSuggestions.scr-v1-sound.prompt', { v1: selectedContext.title }, `Add music tempo shifts, silence beats, and SFX cues onto "${selectedContext.title}".`),
          iconKey: 'trend',
        },
        {
          id: 'scr-v1-studio',
          title: translateFromActiveLanguage('board:copilotSuggestions.scr-v1-studio.title', undefined, 'Send to Repurpose'),
          subtitle: translateFromActiveLanguage('board:copilotSuggestions.scr-v1-studio.subtitle', undefined, 'Create multi-platform post'),
          prompt: translateFromActiveLanguage('board:copilotSuggestions.scr-v1-studio.prompt', { v1: selectedContext.title }, `Create a Repurpose post package (IG Reel caption + Shorts title + CTA) from "${selectedContext.title}".`),
          iconKey: 'layers',
        },
        {
          id: 'scr-v1-move',
          title: translateFromActiveLanguage('board:copilotSuggestions.scr-v1-move.title', undefined, 'Move to next Monday'),
          subtitle: translateFromActiveLanguage('board:copilotSuggestions.scr-v1-move.subtitle', undefined, 'Reschedule shoot date'),
          prompt: translateFromActiveLanguage('board:copilotSuggestions.scr-v1-move.prompt', { v1: selectedContext.title }, `For next Monday, move "${selectedContext.title}" into next Monday on my calendar.`),
          iconKey: 'calendar',
        },
        {
          id: 'scr-v1-sequel',
          title: translateFromActiveLanguage('board:copilotSuggestions.scr-v1-sequel.title', undefined, 'Pitch Part 2 follow-up'),
          subtitle: translateFromActiveLanguage('board:copilotSuggestions.scr-v1-sequel.subtitle', undefined, 'Hook comments to return'),
          prompt: translateFromActiveLanguage('board:copilotSuggestions.scr-v1-sequel.prompt', { v1: selectedContext.title }, `Write a natural cliffhanger CTA and Part 2 script premise following "${selectedContext.title}".`),
          iconKey: 'users',
        },
      ],
    ];
    return scriptPool[variant % scriptPool.length];
  }

  if (selectedContext?.kind === 'calendar-task') {
    return [
      {
        id: 'cal-hook',
        title: translateFromActiveLanguage('board:copilotSuggestions.cal-hook.title', undefined, 'Prep hooks for this slot'),
        subtitle: translateFromActiveLanguage('board:copilotSuggestions.cal-hook.subtitle', undefined, 'Ready to record fast'),
        prompt: translateFromActiveLanguage('board:copilotSuggestions.cal-hook.prompt', { v1: selectedContext.title }, `Write 5 punchy opening hooks for my scheduled post "${selectedContext.title}" so I can record it cleanly.`),
        iconKey: 'quote',
      },
      {
        id: 'cal-reels',
        title: translateFromActiveLanguage('board:copilotSuggestions.cal-reels.title', undefined, 'Find trending Reels'),
        subtitle: translateFromActiveLanguage('board:copilotSuggestions.cal-reels.subtitle', undefined, 'References for this post'),
        prompt: translateFromActiveLanguage('board:copilotSuggestions.cal-reels.prompt', { v1: selectedContext.title }, `Find playable Instagram Reels related to "${selectedContext.title}" so I can study pacing before recording.`),
        iconKey: 'trend',
      },
      {
        id: 'cal-pack',
        title: translateFromActiveLanguage('board:copilotSuggestions.cal-pack.title', undefined, 'Multiply across formats'),
        subtitle: translateFromActiveLanguage('board:copilotSuggestions.cal-pack.subtitle', undefined, 'Reel + Carousel + CTA'),
        prompt: translateFromActiveLanguage('board:copilotSuggestions.cal-pack.prompt', { v1: selectedContext.title }, `Turn my scheduled item "${selectedContext.title}" into a Reel outline plus a companion Carousel angle.`),
        iconKey: 'layers',
      },
      {
        id: 'cal-caption',
        title: translateFromActiveLanguage('board:copilotSuggestions.cal-caption.title', undefined, 'Caption & pinned CTA'),
        subtitle: translateFromActiveLanguage('board:copilotSuggestions.cal-caption.subtitle', undefined, 'Publish-ready copy'),
        prompt: translateFromActiveLanguage('board:copilotSuggestions.cal-caption.prompt', { v1: selectedContext.title }, `Write a tight Instagram caption and pinned comment CTA for "${selectedContext.title}".`),
        iconKey: 'grid',
      },
      {
        id: 'cal-check',
        title: translateFromActiveLanguage('board:copilotSuggestions.cal-check.title', undefined, 'Pre-publish QA check'),
        subtitle: translateFromActiveLanguage('board:copilotSuggestions.cal-check.subtitle', undefined, 'Don’t miss a beat'),
        prompt: translateFromActiveLanguage('board:copilotSuggestions.cal-check.prompt', { v1: selectedContext.title }, `Give me a tight 5-point pre-publish checklist for "${selectedContext.title}".`),
        iconKey: 'calendar',
      },
      {
        id: 'cal-next',
        title: translateFromActiveLanguage('board:copilotSuggestions.cal-next.title', undefined, 'Plan next day’s follow-up'),
        subtitle: translateFromActiveLanguage('board:copilotSuggestions.cal-next.subtitle', undefined, 'Keep audience momentum'),
        prompt: translateFromActiveLanguage('board:copilotSuggestions.cal-next.prompt', { v1: selectedContext.title }, `Suggest the smartest follow-up post to schedule right after "${selectedContext.title}".`),
        iconKey: 'users',
      },
    ];
  }

  if (
    selectedContext?.kind === 'board-card' ||
    selectedContext?.kind === 'board-group' ||
    selectedContext?.kind === 'note'
  ) {
    if (variant === 1) {
      return [
        {
          id: 'node-broll',
          title: translateFromActiveLanguage('board:copilotSuggestions.node-broll.title', undefined, 'Build B-Roll & shot list'),
          subtitle: translateFromActiveLanguage('board:copilotSuggestions.node-broll.subtitle', undefined, 'Exact camera & lighting plan'),
          prompt: translateFromActiveLanguage('board:copilotSuggestions.node-broll.prompt', { v1: selectedContext.title, v2: safeBrand }, `Generate a 6-shot vertical B-roll & lighting plan from "${selectedContext.title}" for ${safeBrand}.`),
          iconKey: 'film',
        },
        {
          id: 'node-story',
          title: translateFromActiveLanguage('board:copilotSuggestions.node-story.title', undefined, 'Deepen the story arc'),
          subtitle: translateFromActiveLanguage('board:copilotSuggestions.node-story.subtitle', undefined, 'Tension -> payoff beats'),
          prompt: translateFromActiveLanguage('board:copilotSuggestions.node-story.prompt', { v1: selectedContext.title, v2: safeBrand }, `Restructure "${selectedContext.title}" into an emotional Hook -> Friction -> Shift -> Takeaway story arc for ${safeBrand}.`),
          iconKey: 'layers',
        },
        {
          id: 'node-sound',
          title: translateFromActiveLanguage('board:copilotSuggestions.node-sound.title', undefined, 'Match music & pacing'),
          subtitle: translateFromActiveLanguage('board:copilotSuggestions.node-sound.subtitle', undefined, 'Audio mood & cut hits'),
          prompt: translateFromActiveLanguage('board:copilotSuggestions.node-sound.prompt', { v1: selectedContext.title, v2: nicheLabel }, `Recommend sonic atmosphere, music tempo, and cut timing for "${selectedContext.title}" to elevate ${nicheLabel}.`),
          iconKey: 'trend',
        },
        {
          id: 'node-critique',
          title: translateFromActiveLanguage('board:copilotSuggestions.node-critique.title', undefined, 'Brutal hook stress-test'),
          subtitle: translateFromActiveLanguage('board:copilotSuggestions.node-critique.subtitle', undefined, 'Fix weak 0-3s drop-offs'),
          prompt: translateFromActiveLanguage('board:copilotSuggestions.node-critique.prompt', { v1: selectedContext.title }, `Critique "${selectedContext.title}" ruthlessly and give me 5 higher-tension 0-3s opening hooks.`),
          iconKey: 'quote',
        },
        {
          id: 'node-series',
          title: translateFromActiveLanguage('board:copilotSuggestions.node-series.title', undefined, 'Spin into 3-part series'),
          subtitle: translateFromActiveLanguage('board:copilotSuggestions.node-series.subtitle', undefined, 'Multi-day episode arc'),
          prompt: translateFromActiveLanguage('board:copilotSuggestions.node-series.prompt', { v1: selectedContext.title }, `Turn "${selectedContext.title}" into a connected 3-episode Reels series so viewers follow for Part 2 & Part 3.`),
          iconKey: 'calendar',
        },
        {
          id: 'node-vault',
          title: translateFromActiveLanguage('board:copilotSuggestions.node-vault.title', undefined, 'Save this into Swipe Vault'),
          subtitle: translateFromActiveLanguage('board:copilotSuggestions.node-vault.subtitle', undefined, 'Archive winning angle'),
          prompt: translateFromActiveLanguage('board:copilotSuggestions.node-vault.prompt', { v1: selectedContext.title, v2: safeBrand }, `Refine "${selectedContext.title}" and save it cleanly into my Swipe Vault for ${safeBrand}.`),
          iconKey: 'users',
        },
      ];
    }
    if (variant === 2) {
      return [
        {
          id: 'node-tele',
          title: translateFromActiveLanguage('board:copilotSuggestions.node-tele.title', undefined, 'Teleprompter-ready lines'),
          subtitle: translateFromActiveLanguage('board:copilotSuggestions.node-tele.subtitle', undefined, 'Spoken breath-paced copy'),
          prompt: translateFromActiveLanguage('board:copilotSuggestions.node-tele.prompt', { v1: selectedContext.title, v2: safeBrand }, `Rewrite "${selectedContext.title}" as clean, spoken-aloud Teleprompter lines with [BEAT] & [CUT] cues for ${safeBrand}.`),
          iconKey: 'film',
        },
        {
          id: 'node-contrarian',
          title: translateFromActiveLanguage('board:copilotSuggestions.node-contrarian.title', undefined, 'Contrarian point of view'),
          subtitle: translateFromActiveLanguage('board:copilotSuggestions.node-contrarian.subtitle', undefined, 'Challenge niche cliches'),
          prompt: translateFromActiveLanguage('board:copilotSuggestions.node-contrarian.prompt', { v1: selectedContext.title, v2: nicheLabel }, `Give me 3 bold contrarian angles based on "${selectedContext.title}" tailored to ${nicheLabel}.`),
          iconKey: 'quote',
        },
        {
          id: 'node-visual',
          title: translateFromActiveLanguage('board:copilotSuggestions.node-visual.title', undefined, 'Thumb-stopping cover text'),
          subtitle: translateFromActiveLanguage('board:copilotSuggestions.node-visual.subtitle', undefined, '5 Frame-1 text overlays'),
          prompt: translateFromActiveLanguage('board:copilotSuggestions.node-visual.prompt', { v1: selectedContext.title }, `Write 5 punchy <=6-word Frame-1 text overlays & thumbnails to pair with "${selectedContext.title}".`),
          iconKey: 'grid',
        },
        {
          id: 'node-wire',
          title: translateFromActiveLanguage('board:copilotSuggestions.node-wire.title', undefined, 'Connect with whole board'),
          subtitle: translateFromActiveLanguage('board:copilotSuggestions.node-wire.subtitle', undefined, 'Cross-card synthesis'),
          prompt: translateFromActiveLanguage('board:copilotSuggestions.node-wire.prompt', { v1: selectedContext.title }, `Wire "${selectedContext.title}" with the rest of my Strategy Board groups and propose the unified campaign concept.`),
          iconKey: 'layers',
        },
        {
          id: 'node-batch',
          title: translateFromActiveLanguage('board:copilotSuggestions.node-batch.title', undefined, 'Fast shoot checklist'),
          subtitle: translateFromActiveLanguage('board:copilotSuggestions.node-batch.subtitle', undefined, 'Record 3 variations today'),
          prompt: translateFromActiveLanguage('board:copilotSuggestions.node-batch.prompt', { v1: selectedContext.title }, `Turn "${selectedContext.title}" into a 30-minute filming plan with 3 hook variations I can shoot back-to-back.`),
          iconKey: 'calendar',
        },
        {
          id: 'node-studio',
          title: translateFromActiveLanguage('board:copilotSuggestions.node-studio.title', undefined, 'Create Content Studio post'),
          subtitle: translateFromActiveLanguage('board:copilotSuggestions.node-studio.subtitle', undefined, 'Caption + CTA ready'),
          prompt: translateFromActiveLanguage('board:copilotSuggestions.node-studio.prompt', { v1: selectedContext.title, v2: safeBrand }, `Turn "${selectedContext.title}" into a ready-to-publish Content Studio post for ${safeBrand}.`),
          iconKey: 'trend',
        },
      ];
    }
    return [
      {
        id: 'node-read',
        title: translateFromActiveLanguage('board:copilotSuggestions.node-read.title', undefined, 'Synthesize this item'),
        subtitle: translateFromActiveLanguage('board:copilotSuggestions.node-read.subtitle', undefined, 'Core angle & takeaways'),
        prompt: translateFromActiveLanguage('board:copilotSuggestions.node-read.prompt', { v1: selectedContext.title, v2: safeBrand }, `Summarize the sharpest creative thesis inside "${selectedContext.title}" and suggest the highest-leverage next step for ${safeBrand}.`),
        iconKey: 'grid',
      },
      {
        id: 'node-reels',
        title: translateFromActiveLanguage('board:copilotSuggestions.node-reels.title', undefined, 'Find matching IG Reels'),
        subtitle: translateFromActiveLanguage('board:copilotSuggestions.node-reels.subtitle', undefined, 'Live playable inspiration'),
        prompt: translateFromActiveLanguage('board:copilotSuggestions.node-reels.prompt', { v1: selectedContext.title }, `Look into "${selectedContext.title}" and find me real playable Instagram Reels that fit this exact idea.`),
        iconKey: 'trend',
      },
      {
        id: 'node-hook',
        title: translateFromActiveLanguage('board:copilotSuggestions.node-hook.title', undefined, 'Find the strongest hook'),
        subtitle: translateFromActiveLanguage('board:copilotSuggestions.node-hook.subtitle', undefined, 'From this exact context'),
        prompt: translateFromActiveLanguage('board:copilotSuggestions.node-hook.prompt', { v1: selectedContext.title, v2: safeBrand }, `Extract 5 scroll-stopping 0-3s opening hooks directly from "${selectedContext.title}" tailored to ${safeBrand}.`),
        iconKey: 'quote',
      },
      {
        id: 'node-script',
        title: translateFromActiveLanguage('board:copilotSuggestions.node-script.title', undefined, 'Draft a 45s Reel script'),
        subtitle: translateFromActiveLanguage('board:copilotSuggestions.node-script.subtitle', undefined, 'Beat-by-beat blueprint'),
        prompt: translateFromActiveLanguage('board:copilotSuggestions.node-script.prompt', { v1: selectedContext.title, v2: safeBrand }, `Turn "${selectedContext.title}" into a ready-to-record 45-second Instagram Reel script in ${safeBrand}'s voice.`),
        iconKey: 'film',
      },
      {
        id: 'node-car',
        title: translateFromActiveLanguage('board:copilotSuggestions.node-car.title', undefined, 'Turn into a Carousel'),
        subtitle: translateFromActiveLanguage('board:copilotSuggestions.node-car.subtitle', undefined, '7-slide swipe structure'),
        prompt: translateFromActiveLanguage('board:copilotSuggestions.node-car.prompt', { v1: selectedContext.title, v2: safeBrand }, `Transform "${selectedContext.title}" into a clean 7-slide Instagram Carousel outline for ${safeBrand}.`),
        iconKey: 'layers',
      },
      {
        id: 'node-creators',
        title: translateFromActiveLanguage('board:copilotSuggestions.node-creators.title', undefined, 'Formats to study next'),
        subtitle: translateFromActiveLanguage('board:copilotSuggestions.node-creators.subtitle', { v1: nicheShort }, `Winning in ${nicheShort}`),
        prompt: translateFromActiveLanguage('board:copilotSuggestions.node-creators.prompt', { v1: safeBrand, v2: selectedContext.title }, `What breakout Instagram Reels formats should ${safeBrand} combine with "${selectedContext.title}"?`),
        iconKey: 'users',
      },
    ];
  }

  // 2. Deep Section-Adaptive Suggestion Pools for EVERY Strategy Board sub-section & Studio Tab!
  switch (section) {
    case 'videos': {
      const pools: CopilotSuggestionCard[][] = [
        [
          {
            id: 'radar-scout-2k',
            title: translateFromActiveLanguage('board:copilotSuggestions.radar-scout-2k.title', undefined, 'Scout 2K+ View IG Reels'),
            subtitle: translateFromActiveLanguage('board:copilotSuggestions.radar-scout-2k.subtitle', { v1: nicheShort }, `Live in ${nicheShort}`),
            prompt: translateFromActiveLanguage('board:copilotSuggestions.radar-scout-2k.prompt', { v1: nicheLabel }, `Search live for playable Instagram Reels in ${nicheLabel} with strong hooks, explain their visual formulas, and save the top 2 into my Swipe Vault.`),
            iconKey: 'trend',
          },
          {
            id: 'radar-patterns',
            title: translateFromActiveLanguage('board:copilotSuggestions.radar-patterns.title', undefined, 'Extract winning hook patterns'),
            subtitle: translateFromActiveLanguage('board:copilotSuggestions.radar-patterns.subtitle', undefined, 'Across top Radar videos'),
            prompt: translateFromActiveLanguage('board:copilotSuggestions.radar-patterns.prompt', { v1: safeBrand }, `Analyze the opening 0-3s patterns across top videos in Video Radar and show what works best for ${safeBrand}.`),
            iconKey: 'quote',
          },
          {
            id: 'radar-vault-save',
            title: translateFromActiveLanguage('board:copilotSuggestions.radarVaultSaveTitle', undefined, 'Curate 3 Swipes to Vault'),
            subtitle: translateFromActiveLanguage('board:copilotSuggestions.radarVaultSaveSubtitle', undefined, 'Build reusable swipe library'),
            prompt: translateFromActiveLanguage(
              'board:copilotSuggestions.radarVaultSavePrompt',
              { niche: translateNicheFromActiveLanguage(nicheLabel) },
              `Identify 3 breakout formats from Video Radar for ${nicheLabel} and save their breakdowns into my Swipe Vault.`
            ),
            iconKey: 'layers',
          },
          {
            id: 'radar-remake',
            title: translateFromActiveLanguage('board:copilotSuggestions.radar-remake.title', undefined, 'Turn outlier into 45s Script'),
            subtitle: translateFromActiveLanguage('board:copilotSuggestions.radar-remake.subtitle', { v1: safeBrand }, `In ${safeBrand}'s Voice DNA`),
            prompt: translateFromActiveLanguage('board:copilotSuggestions.radar-remake.prompt', { v1: safeBrand }, `Take the strongest storytelling formula in Video Radar and draft a 45-second Reel script tailored to ${safeBrand}.`),
            iconKey: 'film',
          },
          {
            id: 'radar-board-card',
            title: translateFromActiveLanguage('board:copilotSuggestions.radar-board-card.title', undefined, 'Send reference to Agent Board'),
            subtitle: translateFromActiveLanguage('board:copilotSuggestions.radar-board-card.subtitle', undefined, 'Drop into Inspiration group'),
            prompt: translateFromActiveLanguage('board:copilotSuggestions.radar-board-card.prompt', { v1: safeBrand }, `Create a high-leverage Inspiration card on my Strategy Board combining the best pacing trick in Video Radar for ${safeBrand}.`),
            iconKey: 'grid',
          },
          {
            id: 'radar-creators',
            title: translateFromActiveLanguage('board:copilotSuggestions.radar-creators.title', undefined, 'Underrated creators to watch'),
            subtitle: translateFromActiveLanguage('board:copilotSuggestions.radar-creators.subtitle', undefined, 'Fresh formatting benchmarks'),
            prompt: translateFromActiveLanguage('board:copilotSuggestions.radar-creators.prompt', { v1: nicheLabel }, `Which emerging creators in ${nicheLabel} use clean pacing and high retention without clickbait?`),
            iconKey: 'users',
          },
        ],
        [
          {
            id: 'radar-v1-cut',
            title: translateFromActiveLanguage('board:copilotSuggestions.radar-v1-cut.title', undefined, 'Cut-frequency & B-roll study'),
            subtitle: translateFromActiveLanguage('board:copilotSuggestions.radar-v1-cut.subtitle', undefined, 'Retention every 3 seconds'),
            prompt: translateFromActiveLanguage('board:copilotSuggestions.radar-v1-cut.prompt', { v1: nicheLabel }, `Break down how top ${nicheLabel} Reels layer A-roll, B-roll, and text overlays in the first 8 seconds.`),
            iconKey: 'film',
          },
          {
            id: 'radar-v1-lowview',
            title: translateFromActiveLanguage('board:copilotSuggestions.radar-v1-lowview.title', undefined, 'Why good videos underperform'),
            subtitle: translateFromActiveLanguage('board:copilotSuggestions.radar-v1-lowview.subtitle', undefined, 'Fix silent packaging traps'),
            prompt: translateFromActiveLanguage('board:copilotSuggestions.radar-v1-lowview.prompt', { v1: nicheLabel, v2: safeBrand }, `Compare high-view vs low-view Reel packaging in ${nicheLabel} so ${safeBrand} avoids weak Frame-1 thumbnails.`),
            iconKey: 'trend',
          },
          {
            id: 'radar-v1-carousel',
            title: translateFromActiveLanguage('board:copilotSuggestions.radar-v1-carousel.title', undefined, 'Adapt Reel thesis to Carousel'),
            subtitle: translateFromActiveLanguage('board:copilotSuggestions.radar-v1-carousel.subtitle', undefined, '7-slide visual breakdown'),
            prompt: translateFromActiveLanguage('board:copilotSuggestions.radar-v1-carousel.prompt', { v1: nicheLabel }, `Convert a winning Video Radar concept in ${nicheLabel} into a saveable 7-slide Carousel draft.`),
            iconKey: 'layers',
          },
          {
            id: 'radar-v1-contrarian',
            title: translateFromActiveLanguage('board:copilotSuggestions.radar-v1-contrarian.title', undefined, 'Counter-programming angles'),
            subtitle: translateFromActiveLanguage('board:copilotSuggestions.radar-v1-contrarian.subtitle', undefined, 'Flip saturated trends'),
            prompt: translateFromActiveLanguage('board:copilotSuggestions.radar-v1-contrarian.prompt', { v1: nicheLabel, v2: safeBrand }, `Spot overused cliches in ${nicheLabel} Videos right now and pitch 3 fresher counter-angles for ${safeBrand}.`),
            iconKey: 'quote',
          },
          {
            id: 'radar-v1-studio',
            title: translateFromActiveLanguage('board:copilotSuggestions.radar-v1-studio.title', undefined, 'Queue remake in Studio'),
            subtitle: translateFromActiveLanguage('board:copilotSuggestions.radar-v1-studio.subtitle', undefined, 'Full caption + post draft'),
            prompt: translateFromActiveLanguage('board:copilotSuggestions.radar-v1-studio.prompt', { v1: safeBrand }, `Create a ready Content Studio post remaking a proven Video Radar angle in ${safeBrand}'s voice.`),
            iconKey: 'grid',
          },
          {
            id: 'radar-v1-batch',
            title: translateFromActiveLanguage('board:copilotSuggestions.radar-v1-batch.title', undefined, 'Weekend shoot sprint plan'),
            subtitle: translateFromActiveLanguage('board:copilotSuggestions.radar-v1-batch.subtitle', undefined, '3 proven formats at once'),
            prompt: translateFromActiveLanguage('board:copilotSuggestions.radar-v1-batch.prompt', undefined, `Schedule a weekend filming plan adapting 3 distinct Video Radar formats onto my calendar.`),
            iconKey: 'calendar',
          },
        ],
        [
          {
            id: 'radar-v2-hookdb',
            title: translateFromActiveLanguage('board:copilotSuggestions.radar-v2-hookdb.title', undefined, 'Build Visual Hook Matrix'),
            subtitle: translateFromActiveLanguage('board:copilotSuggestions.radar-v2-hookdb.subtitle', undefined, '6 Frame-1 setups'),
            prompt: translateFromActiveLanguage('board:copilotSuggestions.radar-v2-hookdb.prompt', { v1: nicheLabel }, `Create 6 distinct Frame-1 visual openings tailored to ${nicheLabel} and save them as a card on my active Strategy Board.`),
            iconKey: 'grid',
          },
          {
            id: 'radar-v2-sound',
            title: translateFromActiveLanguage('board:copilotSuggestions.radar-v2-sound.title', undefined, 'Sonic & pacing teardown'),
            subtitle: translateFromActiveLanguage('board:copilotSuggestions.radar-v2-sound.subtitle', undefined, 'Audio shifts & voiceover'),
            prompt: translateFromActiveLanguage('board:copilotSuggestions.radar-v2-sound.prompt', { v1: nicheLabel }, `Analyze how vocal cadence and sound transitions double completion rates on top ${nicheLabel} Reels.`),
            iconKey: 'trend',
          },
          {
            id: 'radar-v2-tele',
            title: translateFromActiveLanguage('board:copilotSuggestions.radar-v2-tele.title', undefined, '3 Teleprompter scripts fast'),
            subtitle: translateFromActiveLanguage('board:copilotSuggestions.radar-v2-tele.subtitle', undefined, 'Spoken breath-paced drafts'),
            prompt: translateFromActiveLanguage('board:copilotSuggestions.radar-v2-tele.prompt', undefined, `Write 3 short spoken-first Reel cold opens modeled after high-retention Video Radar hits.`),
            iconKey: 'film',
          },
          {
            id: 'radar-v2-vault',
            title: translateFromActiveLanguage('board:copilotSuggestions.radar-v2-vault.title', undefined, 'Save 3 Hooks into Vault'),
            subtitle: translateFromActiveLanguage('board:copilotSuggestions.radar-v2-vault.subtitle', undefined, 'Instant library expansion'),
            prompt: translateFromActiveLanguage('board:copilotSuggestions.radar-v2-vault.prompt', { v1: nicheLabel }, `Generate 3 proven Video Radar hook templates for ${nicheLabel} and save them directly into my Swipe Vault.`),
            iconKey: 'layers',
          },
          {
            id: 'radar-v2-comments',
            title: translateFromActiveLanguage('board:copilotSuggestions.radar-v2-comments.title', undefined, 'Comment-bait vs save-bait'),
            subtitle: translateFromActiveLanguage('board:copilotSuggestions.radar-v2-comments.subtitle', undefined, 'Algorithmic signal mix'),
            prompt: translateFromActiveLanguage('board:copilotSuggestions.radar-v2-comments.prompt', { v1: nicheLabel }, `Show how top videos in ${nicheLabel} engineer saves vs shares in their final 5 seconds.`),
            iconKey: 'users',
          },
          {
            id: 'radar-v2-cta',
            title: translateFromActiveLanguage('board:copilotSuggestions.radar-v2-cta.title', undefined, '5 non-cringe ending CTAs'),
            subtitle: translateFromActiveLanguage('board:copilotSuggestions.radar-v2-cta.subtitle', undefined, 'Natural story bridges'),
            prompt: translateFromActiveLanguage('board:copilotSuggestions.radar-v2-cta.prompt', { v1: safeBrand }, `Write 5 ending CTA lines that feel native to ${safeBrand}'s storytelling without sounding promotional.`),
            iconKey: 'quote',
          },
        ],
      ];
      return pools[variant];
    }

    case 'vault': {
      const pools: CopilotSuggestionCard[][] = [
        [
          {
            id: 'vault-gen-3',
            title: translateFromActiveLanguage('board:copilotSuggestions.vault-gen-3.title', undefined, 'Generate 3 new Vault Swipes'),
            subtitle: translateFromActiveLanguage('board:copilotSuggestions.vault-gen-3.subtitle', { v1: nicheShort }, `Tailored to ${nicheShort}`),
            prompt: translateFromActiveLanguage('board:copilotSuggestions.vault-gen-3.prompt', { v1: safeBrand, v2: nicheLabel }, `Generate 3 fresh, high-converting Swipe Vault entries (a hook, a video breakdown, and a carousel structure) for ${safeBrand} in ${nicheLabel} and save them directly to my Swipe Vault.`),
            iconKey: 'layers',
          },
          {
            id: 'vault-patterns',
            title: translateFromActiveLanguage('board:copilotSuggestions.vault-patterns.title', undefined, 'Audit Swipe Vault patterns'),
            subtitle: translateFromActiveLanguage('board:copilotSuggestions.vault-patterns.subtitle', undefined, 'Find gaps in saved refs'),
            prompt: translateFromActiveLanguage('board:copilotSuggestions.vault-patterns.prompt', { v1: safeBrand }, `Read every item currently in my Swipe Vault, summarize the dominant storytelling patterns, and point out missing hook categories for ${safeBrand}.`),
            iconKey: 'grid',
          },
          {
            id: 'vault-to-board',
            title: translateFromActiveLanguage('board:copilotSuggestions.vault-to-board.title', undefined, 'Launch Campaign Board from Vault'),
            subtitle: translateFromActiveLanguage('board:copilotSuggestions.vault-to-board.subtitle', undefined, 'Synthesize into 1 new board'),
            prompt: translateFromActiveLanguage('board:copilotSuggestions.vault-to-board.prompt', { v1: safeBrand }, `Synthesize my strongest Swipe Vault items into a dedicated new Strategy Board campaign for ${safeBrand}.`),
            iconKey: 'film',
          },
          {
            id: 'vault-to-studio',
            title: translateFromActiveLanguage('board:copilotSuggestions.vault-to-studio.title', undefined, 'Turn Vault picks into Studio posts'),
            subtitle: translateFromActiveLanguage('board:copilotSuggestions.vault-to-studio.subtitle', undefined, '3 ready multi-channel drafts'),
            prompt: translateFromActiveLanguage('board:copilotSuggestions.vault-to-studio.prompt', { v1: safeBrand }, `Pick 2 swipes from my Swipe Vault and turn them into ready-to-publish Content Studio posts for ${safeBrand}.`),
            iconKey: 'calendar',
          },
          {
            id: 'vault-live-fill',
            title: translateFromActiveLanguage('board:copilotSuggestions.vault-live-fill.title', undefined, 'Scout live Reels for Vault'),
            subtitle: translateFromActiveLanguage('board:copilotSuggestions.vault-live-fill.subtitle', undefined, 'Fresh external benchmarks'),
            prompt: translateFromActiveLanguage('board:copilotSuggestions.vault-live-fill.prompt', { v1: nicheLabel }, `Find 4 real playable Instagram Reels in ${nicheLabel} worth archiving and save the strongest ones to my Swipe Vault.`),
            iconKey: 'trend',
          },
          {
            id: 'vault-hooks',
            title: translateFromActiveLanguage('board:copilotSuggestions.vault-hooks.title', undefined, 'Remix Vault hooks x10'),
            subtitle: translateFromActiveLanguage('board:copilotSuggestions.vault-hooks.subtitle', undefined, 'In your Brand Voice DNA'),
            prompt: translateFromActiveLanguage('board:copilotSuggestions.vault-hooks.prompt', { v1: safeBrand }, `Rewrite the opening lines from my Swipe Vault into 10 original hooks strictly matching ${safeBrand}'s Voice DNA.`),
            iconKey: 'quote',
          },
        ],
        [
          {
            id: 'vault-v1-pack',
            title: translateFromActiveLanguage('board:copilotSuggestions.vault-v1-pack.title', undefined, 'Build Niche Hook Vault Pack'),
            subtitle: translateFromActiveLanguage('board:copilotSuggestions.vault-v1-pack.subtitle', undefined, 'Save 4 contrarian hooks'),
            prompt: translateFromActiveLanguage('board:copilotSuggestions.vault-v1-pack.prompt', { v1: safeBrand, v2: nicheLabel }, `Create and save 4 contrarian 0-3s hook entries directly into my Swipe Vault for ${safeBrand} (${nicheLabel}).`),
            iconKey: 'quote',
          },
          {
            id: 'vault-v1-carousel-swipes',
            title: translateFromActiveLanguage('board:copilotSuggestions.vault-v1-carousel-swipes.title', undefined, 'Add 2 Carousel Swipes to Vault'),
            subtitle: translateFromActiveLanguage('board:copilotSuggestions.vault-v1-carousel-swipes.subtitle', undefined, 'High-save deck structures'),
            prompt: translateFromActiveLanguage('board:copilotSuggestions.vault-v1-carousel-swipes.prompt', { v1: nicheLabel }, `Generate 2 proven 7-slide Carousel swipe blueprints for ${nicheLabel} and save them into my Swipe Vault.`),
            iconKey: 'layers',
          },
          {
            id: 'vault-v1-script',
            title: translateFromActiveLanguage('board:copilotSuggestions.vault-v1-script.title', undefined, 'Vault -> Full 45s Script'),
            subtitle: translateFromActiveLanguage('board:copilotSuggestions.vault-v1-script.subtitle', undefined, 'Promote top swipe now'),
            prompt: translateFromActiveLanguage('board:copilotSuggestions.vault-v1-script.prompt', { v1: safeBrand }, `Select the highest-upside item in my Swipe Vault and write a complete 45-second Reel script draft for ${safeBrand}.`),
            iconKey: 'film',
          },
          {
            id: 'vault-v1-cluster',
            title: translateFromActiveLanguage('board:copilotSuggestions.vault-v1-cluster.title', undefined, 'Group swipes into 3 pillars'),
            subtitle: translateFromActiveLanguage('board:copilotSuggestions.vault-v1-cluster.subtitle', undefined, 'Series architecture'),
            prompt: translateFromActiveLanguage('board:copilotSuggestions.vault-v1-cluster.prompt', { v1: safeBrand }, `Organize all my saved Swipe Vault entries into 3 repeatable weekly series pillars for ${safeBrand}.`),
            iconKey: 'grid',
          },
          {
            id: 'vault-v1-creators',
            title: translateFromActiveLanguage('board:copilotSuggestions.vault-v1-creators.title', undefined, 'Save 2 benchmark creators'),
            subtitle: translateFromActiveLanguage('board:copilotSuggestions.vault-v1-creators.subtitle', undefined, 'Vault creator profiles'),
            prompt: translateFromActiveLanguage('board:copilotSuggestions.vault-v1-creators.prompt', { v1: nicheLabel }, `Recommend 2 standout creators in ${nicheLabel} and save their format teardowns as Creator entries in my Swipe Vault.`),
            iconKey: 'users',
          },
          {
            id: 'vault-v1-schedule',
            title: translateFromActiveLanguage('board:copilotSuggestions.vault-v1-schedule.title', undefined, 'Schedule 2 Vault remakes'),
            subtitle: translateFromActiveLanguage('board:copilotSuggestions.vault-v1-schedule.subtitle', undefined, 'Book upload days'),
            prompt: translateFromActiveLanguage('board:copilotSuggestions.vault-v1-schedule.prompt', undefined, `Pick 2 ideas from my Swipe Vault and schedule them as shoots on my calendar this week.`),
            iconKey: 'calendar',
          },
        ],
        [
          {
            id: 'vault-v2-story',
            title: translateFromActiveLanguage('board:copilotSuggestions.vault-v2-story.title', undefined, 'Story-arc Swipes -> Vault'),
            subtitle: translateFromActiveLanguage('board:copilotSuggestions.vault-v2-story.subtitle', undefined, 'Cinematic tension structures'),
            prompt: translateFromActiveLanguage('board:copilotSuggestions.vault-v2-story.prompt', { v1: nicheLabel }, `Generate 2 narrative storytelling breakdowns tailored to ${nicheLabel} and save them directly to my Swipe Vault.`),
            iconKey: 'film',
          },
          {
            id: 'vault-v2-card',
            title: translateFromActiveLanguage('board:copilotSuggestions.vault-v2-card.title', undefined, 'Send top Swipe to Board'),
            subtitle: translateFromActiveLanguage('board:copilotSuggestions.vault-v2-card.subtitle', undefined, 'Wire into YouTuMax AI Agent'),
            prompt: translateFromActiveLanguage('board:copilotSuggestions.vault-v2-card.prompt', undefined, `Take my best Swipe Vault reference and drop it as an Inspiration card onto my active Strategy Board.`),
            iconKey: 'grid',
          },
          {
            id: 'vault-v2-audit',
            title: translateFromActiveLanguage('board:copilotSuggestions.vault-v2-audit.title', undefined, 'De-clutter stale Swipes'),
            subtitle: translateFromActiveLanguage('board:copilotSuggestions.vault-v2-audit.subtitle', undefined, 'What still trends now'),
            prompt: translateFromActiveLanguage('board:copilotSuggestions.vault-v2-audit.prompt', undefined, `Review my Swipe Vault and rank the top 3 formats most relevant to Instagram Reels growth right now.`),
            iconKey: 'trend',
          },
          {
            id: 'vault-v2-captions',
            title: translateFromActiveLanguage('board:copilotSuggestions.vault-v2-captions.title', undefined, 'Caption formulas -> Vault'),
            subtitle: translateFromActiveLanguage('board:copilotSuggestions.vault-v2-captions.subtitle', undefined, 'High-save copy templates'),
            prompt: translateFromActiveLanguage('board:copilotSuggestions.vault-v2-captions.prompt', { v1: safeBrand }, `Save 2 high-converting Instagram caption structures tailored to ${safeBrand} directly into my Swipe Vault.`),
            iconKey: 'quote',
          },
          {
            id: 'vault-v2-deck',
            title: translateFromActiveLanguage('board:copilotSuggestions.vault-v2-deck.title', undefined, 'Vault -> Carousel Draft'),
            subtitle: translateFromActiveLanguage('board:copilotSuggestions.vault-v2-deck.subtitle', undefined, 'Instant swipe deck'),
            prompt: translateFromActiveLanguage('board:copilotSuggestions.vault-v2-deck.prompt', undefined, `Turn one of my Swipe Vault concepts into a 7-slide Carousel draft in Carousel Studio.`),
            iconKey: 'layers',
          },
          {
            id: 'vault-v2-voice',
            title: translateFromActiveLanguage('board:copilotSuggestions.vault-v2-voice.title', undefined, 'Adapt Vault to Voice DNA'),
            subtitle: translateFromActiveLanguage('board:copilotSuggestions.vault-v2-voice.subtitle', { v1: safeBrand }, `Filter through ${safeBrand}`),
            prompt: translateFromActiveLanguage('board:copilotSuggestions.vault-v2-voice.prompt', { v1: safeBrand }, `Show how ${safeBrand} should tweak our pacing & vocabulary so Swipe Vault ideas never feel copied.`),
            iconKey: 'users',
          },
        ],
      ];
      return pools[variant];
    }

    case 'studio': {
      const pools: CopilotSuggestionCard[][] = [
        [
          {
            id: 'studio-gen-batch',
            title: translateFromActiveLanguage('board:copilotSuggestions.studio-gen-batch.title', undefined, 'Create 3 Studio Post drafts'),
            subtitle: translateFromActiveLanguage('board:copilotSuggestions.studio-gen-batch.subtitle', undefined, 'Hook + copy + target channels'),
            prompt: translateFromActiveLanguage('board:copilotSuggestions.studio-gen-batch.prompt', { v1: safeBrand }, `Generate 3 complete Content Studio post projects (title, spoken hook, body, caption, CTA) for ${safeBrand} and save them directly into Content Studio.`),
            iconKey: 'grid',
          },
          {
            id: 'studio-audit',
            title: translateFromActiveLanguage('board:copilotSuggestions.studio-audit.title', undefined, 'Audit Content Studio pipeline'),
            subtitle: translateFromActiveLanguage('board:copilotSuggestions.studio-audit.subtitle', undefined, 'Fix bottlenecks to Ready'),
            prompt: translateFromActiveLanguage('board:copilotSuggestions.studio-audit.prompt', undefined, `Review my current Content Studio posts, Scripts, and Carousels and tell me which drafts are 1 tweak away from Ready-to-Publish.`),
            iconKey: 'layers',
          },
          {
            id: 'studio-captions',
            title: translateFromActiveLanguage('board:copilotSuggestions.studio-captions.title', undefined, 'Upgrade captions & CTAs'),
            subtitle: translateFromActiveLanguage('board:copilotSuggestions.studio-captions.subtitle', undefined, 'Drive saves, shares & DMs'),
            prompt: translateFromActiveLanguage('board:copilotSuggestions.studio-captions.prompt', undefined, `Write sharper Instagram + YouTube Shorts captions and pinned comments for my active Content Studio drafts.`),
            iconKey: 'quote',
          },
          {
            id: 'studio-sched',
            title: translateFromActiveLanguage('board:copilotSuggestions.studio-sched.title', undefined, 'Schedule week onto Calendar'),
            subtitle: translateFromActiveLanguage('board:copilotSuggestions.studio-sched.subtitle', undefined, 'Optimal weekly cadence'),
            prompt: translateFromActiveLanguage('board:copilotSuggestions.studio-sched.prompt', undefined, `Take my top Content Studio ideas and schedule 3 concrete publish slots across the coming week.`),
            iconKey: 'calendar',
          },
          {
            id: 'studio-script',
            title: translateFromActiveLanguage('board:copilotSuggestions.studio-script.title', undefined, 'Expand Studio draft -> Script'),
            subtitle: translateFromActiveLanguage('board:copilotSuggestions.studio-script.subtitle', undefined, 'Full 45s beat sheet'),
            prompt: translateFromActiveLanguage('board:copilotSuggestions.studio-script.prompt', undefined, `Pick my strongest Content Studio idea and generate a full beat-by-beat Reel script in Script Studio.`),
            iconKey: 'film',
          },
          {
            id: 'studio-repurpose',
            title: translateFromActiveLanguage('board:copilotSuggestions.studio-repurpose.title', undefined, 'Multiply 1 hero idea x4'),
            subtitle: translateFromActiveLanguage('board:copilotSuggestions.studio-repurpose.subtitle', undefined, 'IG + YT + TikTok + Threads'),
            prompt: translateFromActiveLanguage('board:copilotSuggestions.studio-repurpose.prompt', { v1: nicheLabel, v2: safeBrand }, `Take 1 core ${nicheLabel} topic for ${safeBrand} and create adapted posts across Instagram, YouTube Shorts, and LinkedIn in Content Studio.`),
            iconKey: 'users',
          },
        ],
        [
          {
            id: 'studio-v1-hooks',
            title: translateFromActiveLanguage('board:copilotSuggestions.studio-v1-hooks.title', undefined, 'A/B Test 5 Post Openers'),
            subtitle: translateFromActiveLanguage('board:copilotSuggestions.studio-v1-hooks.subtitle', undefined, 'Higher thumbnail & hook CTR'),
            prompt: translateFromActiveLanguage('board:copilotSuggestions.studio-v1-hooks.prompt', { v1: nicheLabel }, `Write 5 alternate Frame-1 hooks for my upcoming Content Studio posts in ${nicheLabel}.`),
            iconKey: 'quote',
          },
          {
            id: 'studio-v1-car',
            title: translateFromActiveLanguage('board:copilotSuggestions.studio-v1-car.title', undefined, 'Turn Studio draft -> Carousel'),
            subtitle: translateFromActiveLanguage('board:copilotSuggestions.studio-v1-car.subtitle', undefined, '7-slide saveable format'),
            prompt: translateFromActiveLanguage('board:copilotSuggestions.studio-v1-car.prompt', undefined, `Convert a recent Content Studio concept into a 7-slide Carousel draft ready for design.`),
            iconKey: 'layers',
          },
          {
            id: 'studio-v1-reels',
            title: translateFromActiveLanguage('board:copilotSuggestions.studio-v1-reels.title', undefined, 'Find visual inspiration Reels'),
            subtitle: translateFromActiveLanguage('board:copilotSuggestions.studio-v1-reels.subtitle', undefined, 'Before publishing this week'),
            prompt: translateFromActiveLanguage('board:copilotSuggestions.studio-v1-reels.prompt', { v1: nicheLabel }, `Find 4 live playable Reels in ${nicheLabel} to calibrate pacing for this week's Content Studio queue.`),
            iconKey: 'trend',
          },
          {
            id: 'studio-v1-batch',
            title: translateFromActiveLanguage('board:copilotSuggestions.studio-v1-batch.title', undefined, 'Batch-shoot prep sheet'),
            subtitle: translateFromActiveLanguage('board:copilotSuggestions.studio-v1-batch.subtitle', undefined, 'Record 4 posts in 90 mins'),
            prompt: translateFromActiveLanguage('board:copilotSuggestions.studio-v1-batch.prompt', undefined, `Create a grouped 90-minute filming order for my Content Studio drafts by lighting & camera setup.`),
            iconKey: 'film',
          },
          {
            id: 'studio-v1-vault',
            title: translateFromActiveLanguage('board:copilotSuggestions.studio-v1-vault.title', undefined, 'Archive winner to Swipe Vault'),
            subtitle: translateFromActiveLanguage('board:copilotSuggestions.studio-v1-vault.subtitle', undefined, 'Save repeatable structure'),
            prompt: translateFromActiveLanguage('board:copilotSuggestions.studio-v1-vault.prompt', undefined, `Save the best-performing format from my Content Studio backlog as a reusable template in Swipe Vault.`),
            iconKey: 'grid',
          },
          {
            id: 'studio-v1-nextmon',
            title: translateFromActiveLanguage('board:copilotSuggestions.studio-v1-nextmon.title', undefined, 'Move draft to Next Monday'),
            subtitle: translateFromActiveLanguage('board:copilotSuggestions.studio-v1-nextmon.subtitle', undefined, 'Clean weekly shift'),
            prompt: translateFromActiveLanguage('board:copilotSuggestions.studio-v1-nextmon.prompt', undefined, `Schedule or move my top Content Studio post onto next Monday on my calendar.`),
            iconKey: 'calendar',
          },
        ],
      ];
      return pools[variant % pools.length];
    }

    case 'templates': {
      const pools: CopilotSuggestionCard[][] = [
        [
          {
            id: 'tpl-create-custom',
            title: translateFromActiveLanguage('board:copilotSuggestions.tpl-create-custom.title', undefined, 'Generate custom Board Template'),
            subtitle: translateFromActiveLanguage('board:copilotSuggestions.tpl-create-custom.subtitle', { v1: nicheShort }, `Built for ${nicheShort}`),
            prompt: translateFromActiveLanguage('board:copilotSuggestions.tpl-create-custom.prompt', { v1: safeBrand, v2: nicheLabel }, `Design a brand-new reusable Strategy Board template (title, category, pre-wired starter prompt, and workflow steps) tailored to ${safeBrand} (${nicheLabel}) and save it into my Templates.`),
            iconKey: 'layers',
          },
          {
            id: 'tpl-recommend',
            title: translateFromActiveLanguage('board:copilotSuggestions.tpl-recommend.title', undefined, 'Recommend best Template now'),
            subtitle: translateFromActiveLanguage('board:copilotSuggestions.tpl-recommend.subtitle', { v1: bottleneck.slice(0, 26) }, `Fix: ${bottleneck.slice(0, 26)}`),
            prompt: translateFromActiveLanguage('board:copilotSuggestions.tpl-recommend.prompt', { v1: bottleneck }, `Look at my current boards and goal (${bottleneck}) and recommend which Strategy Board template I should launch right now and why.`),
            iconKey: 'grid',
          },
          {
            id: 'tpl-sop',
            title: translateFromActiveLanguage('board:copilotSuggestions.tpl-sop.title', undefined, 'Turn workflow into Template'),
            subtitle: translateFromActiveLanguage('board:copilotSuggestions.tpl-sop.subtitle', undefined, 'Repeatable weekly SOP'),
            prompt: translateFromActiveLanguage('board:copilotSuggestions.tpl-sop.prompt', undefined, `Turn my current active Strategy Board structure into a clean, repeatable custom Board Template I can reuse every week.`),
            iconKey: 'film',
          },
          {
            id: 'tpl-hooks',
            title: translateFromActiveLanguage('board:copilotSuggestions.tpl-hooks.title', undefined, 'Template starter prompts x5'),
            subtitle: translateFromActiveLanguage('board:copilotSuggestions.tpl-hooks.subtitle', undefined, 'Sharper agent instructions'),
            prompt: translateFromActiveLanguage('board:copilotSuggestions.tpl-hooks.prompt', { v1: safeBrand }, `Write 5 high-leverage starter prompts tailored to ${safeBrand}'s niche so every launched template outputs stronger scripts immediately.`),
            iconKey: 'quote',
          },
          {
            id: 'tpl-series',
            title: translateFromActiveLanguage('board:copilotSuggestions.tpl-series.title', undefined, 'Create Series Engine Template'),
            subtitle: translateFromActiveLanguage('board:copilotSuggestions.tpl-series.subtitle', undefined, '3-episode funnel blueprint'),
            prompt: translateFromActiveLanguage('board:copilotSuggestions.tpl-series.prompt', { v1: safeBrand }, `Create and save a custom 3-Episode Reels Series Board Template for ${safeBrand} in Templates.`),
            iconKey: 'calendar',
          },
          {
            id: 'tpl-audit',
            title: translateFromActiveLanguage('board:copilotSuggestions.tpl-audit.title', undefined, 'Compare template categories'),
            subtitle: translateFromActiveLanguage('board:copilotSuggestions.tpl-audit.subtitle', undefined, 'Funnel vs Growth vs Ads'),
            prompt: translateFromActiveLanguage('board:copilotSuggestions.tpl-audit.prompt', { v1: safeBrand }, `Suggest how ${safeBrand} should combine Content Growth, Storytelling, and Funnel templates for balanced monthly reach & conversions.`),
            iconKey: 'trend',
          },
        ],
        [
          {
            id: 'tpl-v1-launch',
            title: translateFromActiveLanguage('board:copilotSuggestions.tpl-v1-launch.title', undefined, 'Launch a fresh Board now'),
            subtitle: translateFromActiveLanguage('board:copilotSuggestions.tpl-v1-launch.subtitle', undefined, 'Custom workflow canvas'),
            prompt: translateFromActiveLanguage('board:copilotSuggestions.tpl-v1-launch.prompt', { v1: nicheLabel, v2: safeBrand }, `Create a brand-new Strategy Board in ${nicheLabel} pre-populated with Inspiration and Execution notes for ${safeBrand}.`),
            iconKey: 'grid',
          },
          {
            id: 'tpl-v1-vault',
            title: translateFromActiveLanguage('board:copilotSuggestions.tpl-v1-vault.title', undefined, 'Pair Template + Swipe Vault'),
            subtitle: translateFromActiveLanguage('board:copilotSuggestions.tpl-v1-vault.subtitle', undefined, 'Zero blank-canvas starts'),
            prompt: translateFromActiveLanguage('board:copilotSuggestions.tpl-v1-vault.prompt', undefined, `Show how to pair my Templates with my Swipe Vault items so every new board starts loaded with winning references.`),
            iconKey: 'layers',
          },
          {
            id: 'tpl-v1-brand',
            title: translateFromActiveLanguage('board:copilotSuggestions.tpl-v1-brand.title', undefined, 'Tailor templates to Voice DNA'),
            subtitle: translateFromActiveLanguage('board:copilotSuggestions.tpl-v1-brand.subtitle', undefined, 'Brand-locked outputs'),
            prompt: translateFromActiveLanguage('board:copilotSuggestions.tpl-v1-brand.prompt', { v1: safeBrand }, `Adapt our default board template instructions specifically around ${safeBrand}'s Brand Voice DNA & avoid-rules.`),
            iconKey: 'users',
          },
          {
            id: 'tpl-v1-reels',
            title: translateFromActiveLanguage('board:copilotSuggestions.tpl-v1-reels.title', undefined, 'Case study Reel template'),
            subtitle: translateFromActiveLanguage('board:copilotSuggestions.tpl-v1-reels.subtitle', undefined, 'Save documentary blueprint'),
            prompt: translateFromActiveLanguage('board:copilotSuggestions.tpl-v1-reels.prompt', { v1: nicheLabel }, `Create and save a Documentary Case-Study Reel Board Template tailored to ${nicheLabel} in my Templates.`),
            iconKey: 'film',
          },
          {
            id: 'tpl-v1-prompts',
            title: translateFromActiveLanguage('board:copilotSuggestions.tpl-v1-prompts.title', undefined, 'Add Slash Prompt pair'),
            subtitle: translateFromActiveLanguage('board:copilotSuggestions.tpl-v1-prompts.subtitle', undefined, 'Speed up template runs'),
            prompt: translateFromActiveLanguage('board:copilotSuggestions.tpl-v1-prompts.prompt', undefined, `Suggest 3 custom /slash prompts designed to run right inside a fresh Strategy Board template.`),
            iconKey: 'quote',
          },
          {
            id: 'tpl-v1-cadence',
            title: translateFromActiveLanguage('board:copilotSuggestions.tpl-v1-cadence.title', undefined, 'Monthly template rotation'),
            subtitle: translateFromActiveLanguage('board:copilotSuggestions.tpl-v1-cadence.subtitle', undefined, '4-week studio rhythm'),
            prompt: translateFromActiveLanguage('board:copilotSuggestions.tpl-v1-cadence.prompt', undefined, `Map a 4-week content rotation pairing different Strategy Board templates with my weekly calendar.`),
            iconKey: 'calendar',
          },
        ],
      ];
      return pools[variant % pools.length];
    }

    case 'brands': {
      const pools: CopilotSuggestionCard[][] = [
        [
          {
            id: 'brand-audit',
            title: translateFromActiveLanguage('board:copilotSuggestions.brand-audit.title', { v1: safeBrand }, `Audit ${safeBrand} Voice DNA`),
            subtitle: translateFromActiveLanguage('board:copilotSuggestions.brand-audit.subtitle', undefined, 'Sharpness & differentiation'),
            prompt: translateFromActiveLanguage('board:copilotSuggestions.brand-audit.prompt', { v1: safeBrand }, `Audit ${safeBrand}'s current Brand Voice DNA (tone, vocabulary, core offer, avoid-rules) and tell me how to make our delivery more unmistakable.`),
            iconKey: 'users',
          },
          {
            id: 'brand-create',
            title: translateFromActiveLanguage('board:copilotSuggestions.brand-create.title', undefined, 'Create a Sub-Brand Voice'),
            subtitle: translateFromActiveLanguage('board:copilotSuggestions.brand-create.subtitle', undefined, 'New persona or pillar'),
            prompt: translateFromActiveLanguage('board:copilotSuggestions.brand-create.prompt', { v1: nicheLabel }, `Propose and create a complementary second Brand Profile in Brands & Voice DNA tailored to an adjacent pillar or experimental format in ${nicheLabel}.`),
            iconKey: 'layers',
          },
          {
            id: 'brand-phrases',
            title: translateFromActiveLanguage('board:copilotSuggestions.brand-phrases.title', undefined, 'Build signature catchphrases'),
            subtitle: translateFromActiveLanguage('board:copilotSuggestions.brand-phrases.subtitle', undefined, '10 recognizable verbal cues'),
            prompt: translateFromActiveLanguage('board:copilotSuggestions.brand-phrases.prompt', { v1: safeBrand }, `Write 10 authentic signature phrases, transition lines, and verbal hooks that fit ${safeBrand}'s exact personality.`),
            iconKey: 'quote',
          },
          {
            id: 'brand-anti',
            title: translateFromActiveLanguage('board:copilotSuggestions.brand-anti.title', undefined, 'Define Anti-Cliché Rules'),
            subtitle: translateFromActiveLanguage('board:copilotSuggestions.brand-anti.subtitle', undefined, 'What AI must never say'),
            prompt: translateFromActiveLanguage('board:copilotSuggestions.brand-anti.prompt', { v1: safeBrand }, `Generate a strict list of words, cliches, and cringe openings that ${safeBrand} should ban in Brand Voice DNA.`),
            iconKey: 'grid',
          },
          {
            id: 'brand-test-script',
            title: translateFromActiveLanguage('board:copilotSuggestions.brand-test-script.title', undefined, 'Test Voice in a 45s Script'),
            subtitle: translateFromActiveLanguage('board:copilotSuggestions.brand-test-script.subtitle', undefined, 'Hear the DNA in action'),
            prompt: translateFromActiveLanguage('board:copilotSuggestions.brand-test-script.prompt', { v1: safeBrand }, `Write a 45-second sample Reel script strictly in ${safeBrand}'s sharpened Voice DNA so I can verify the cadence aloud.`),
            iconKey: 'film',
          },
          {
            id: 'brand-ig-fit',
            title: translateFromActiveLanguage('board:copilotSuggestions.brand-ig-fit.title', undefined, 'Compare Voice vs live Reels'),
            subtitle: translateFromActiveLanguage('board:copilotSuggestions.brand-ig-fit.subtitle', undefined, 'Voice calibration check'),
            prompt: translateFromActiveLanguage('board:copilotSuggestions.brand-ig-fit.prompt', { v1: nicheLabel, v2: safeBrand }, `Find 3 standout creators in ${nicheLabel} and contrast their voice DNA against ${safeBrand}'s unique advantage.`),
            iconKey: 'trend',
          },
        ],
        [
          {
            id: 'brand-v1-offer',
            title: translateFromActiveLanguage('board:copilotSuggestions.brand-v1-offer.title', undefined, 'Align Voice -> Core Offer'),
            subtitle: translateFromActiveLanguage('board:copilotSuggestions.brand-v1-offer.subtitle', undefined, 'Subtle authority framing'),
            prompt: translateFromActiveLanguage('board:copilotSuggestions.brand-v1-offer.prompt', { v1: safeBrand }, `Show how ${safeBrand} can weave proof of our core offer into everyday educational Reels without sounding salesy.`),
            iconKey: 'trend',
          },
          {
            id: 'brand-v1-studio',
            title: translateFromActiveLanguage('board:copilotSuggestions.brand-v1-studio.title', undefined, 'Draft brand Manifesto post'),
            subtitle: translateFromActiveLanguage('board:copilotSuggestions.brand-v1-studio.subtitle', undefined, 'Save to Content Studio'),
            prompt: translateFromActiveLanguage('board:copilotSuggestions.brand-v1-studio.prompt', { v1: safeBrand }, `Write a high-conviction brand manifesto post introducing ${safeBrand}'s philosophy and save it into Content Studio.`),
            iconKey: 'grid',
          },
          {
            id: 'brand-v1-carousel',
            title: translateFromActiveLanguage('board:copilotSuggestions.brand-v1-carousel.title', undefined, 'Founder Story Carousel'),
            subtitle: translateFromActiveLanguage('board:copilotSuggestions.brand-v1-carousel.subtitle', undefined, '7-slide positioning deck'),
            prompt: translateFromActiveLanguage('board:copilotSuggestions.brand-v1-carousel.prompt', { v1: safeBrand }, `Build a 7-slide Founder / Craft Philosophy Carousel tailored to ${safeBrand}'s Voice DNA.`),
            iconKey: 'layers',
          },
          {
            id: 'brand-v1-visual',
            title: translateFromActiveLanguage('board:copilotSuggestions.brand-v1-visual.title', undefined, 'Visual aesthetic DNA spec'),
            subtitle: translateFromActiveLanguage('board:copilotSuggestions.brand-v1-visual.subtitle', undefined, 'Lighting, wardrobe & color'),
            prompt: translateFromActiveLanguage('board:copilotSuggestions.brand-v1-visual.prompt', { v1: safeBrand }, `Translate ${safeBrand}'s Voice DNA into concrete visual rules (lighting contrast, color palette, lens choice, caption typography).`),
            iconKey: 'film',
          },
          {
            id: 'brand-v1-hooks',
            title: translateFromActiveLanguage('board:copilotSuggestions.brand-v1-hooks.title', undefined, 'Brand-locked 0-3s cold opens'),
            subtitle: translateFromActiveLanguage('board:copilotSuggestions.brand-v1-hooks.subtitle', undefined, 'Zero generic AI voice'),
            prompt: translateFromActiveLanguage('board:copilotSuggestions.brand-v1-hooks.prompt', { v1: safeBrand, v2: nicheLabel }, `Write 5 spoken cold opens that only ${safeBrand} could convincingly deliver in ${nicheLabel}.`),
            iconKey: 'quote',
          },
          {
            id: 'brand-v1-skill',
            title: translateFromActiveLanguage('board:copilotSuggestions.brand-v1-skill.title', undefined, 'Train Voice Guardian Skill'),
            subtitle: translateFromActiveLanguage('board:copilotSuggestions.brand-v1-skill.subtitle', undefined, 'Lock strict voice mode'),
            prompt: translateFromActiveLanguage('board:copilotSuggestions.brand-v1-skill.prompt', { v1: safeBrand }, `Activate and train a custom Specialist Skill called "${safeBrand} Voice Guardian" that enforces our exact pacing and tone.`),
            iconKey: 'users',
          },
        ],
      ];
      return pools[variant % pools.length];
    }

    case 'ig-pulse': {
      const pools: CopilotSuggestionCard[][] = [
        [
          {
            id: 'ig-views-diag',
            title: translateFromActiveLanguage('board:copilotSuggestions.ig-views-diag.title', undefined, 'Diagnose Reel view spread'),
            subtitle: translateFromActiveLanguage('board:copilotSuggestions.ig-views-diag.subtitle', undefined, 'Why top Reels hit 2K–58K'),
            prompt: translateFromActiveLanguage('board:copilotSuggestions.ig-views-diag.prompt', undefined, `Analyze my tracked Instagram Pulse Reels and verified view counts, explain why the top reels outperformed the lowest ones, and give me the #1 change for my next upload.`),
            iconKey: 'trend',
          },
          {
            id: 'ig-recovery',
            title: translateFromActiveLanguage('board:copilotSuggestions.ig-recovery.title', undefined, '3 Recovery Hook rewrites'),
            subtitle: translateFromActiveLanguage('board:copilotSuggestions.ig-recovery.subtitle', undefined, 'Fix low-view concepts'),
            prompt: translateFromActiveLanguage('board:copilotSuggestions.ig-recovery.prompt', undefined, `Take my lowest-performing recent Reel topic from Daily IG Pulse and rewrite 3 dramatically stronger 0-3s hooks + cover overlays.`),
            iconKey: 'quote',
          },
          {
            id: 'ig-double-down',
            title: translateFromActiveLanguage('board:copilotSuggestions.ig-double-down.title', undefined, 'Clone my top Reel winner'),
            subtitle: translateFromActiveLanguage('board:copilotSuggestions.ig-double-down.subtitle', undefined, 'Script Part 2 immediately'),
            prompt: translateFromActiveLanguage('board:copilotSuggestions.ig-double-down.prompt', undefined, `Look at my highest-viewed Reel in Daily IG Pulse and draft a full 45-second Part 2 sequel script in Script Studio.`),
            iconKey: 'film',
          },
          {
            id: 'ig-board-drop',
            title: translateFromActiveLanguage('board:copilotSuggestions.ig-board-drop.title', undefined, 'Drop IG insights onto Board'),
            subtitle: translateFromActiveLanguage('board:copilotSuggestions.ig-board-drop.subtitle', undefined, 'Turn pulse into strategy'),
            prompt: translateFromActiveLanguage('board:copilotSuggestions.ig-board-drop.prompt', undefined, `Create a Strategy Board inspiration card summarizing what my IG Pulse data proves and wire it to AI Chat.`),
            iconKey: 'grid',
          },
          {
            id: 'ig-schedule',
            title: translateFromActiveLanguage('board:copilotSuggestions.ig-schedule.title', undefined, 'Schedule 3 Pulse shoots'),
            subtitle: translateFromActiveLanguage('board:copilotSuggestions.ig-schedule.subtitle', undefined, 'Lock recovery cadence'),
            prompt: translateFromActiveLanguage('board:copilotSuggestions.ig-schedule.prompt', undefined, `Schedule 3 concrete Reel shoot/publish tasks onto my calendar based on my Daily IG Pulse recommendations.`),
            iconKey: 'calendar',
          },
          {
            id: 'ig-bench',
            title: translateFromActiveLanguage('board:copilotSuggestions.ig-bench.title', undefined, 'Benchmark niche IG Reels'),
            subtitle: translateFromActiveLanguage('board:copilotSuggestions.ig-bench.subtitle', { v1: nicheShort }, `Compare vs ${nicheShort}`),
            prompt: translateFromActiveLanguage('board:copilotSuggestions.ig-bench.prompt', { v1: nicheLabel }, `Find 4 live playable Reels in ${nicheLabel} using similar topics to my account and highlight pacing differences.`),
            iconKey: 'users',
          },
        ],
        [
          {
            id: 'ig-v1-cover',
            title: translateFromActiveLanguage('board:copilotSuggestions.ig-v1-cover.title', undefined, 'Audit Reel grid cover text'),
            subtitle: translateFromActiveLanguage('board:copilotSuggestions.ig-v1-cover.subtitle', undefined, 'Maximize /reels/ click rate'),
            prompt: translateFromActiveLanguage('board:copilotSuggestions.ig-v1-cover.prompt', undefined, `Audit the cover text titles on my recent Instagram Reels and rewrite 5 cleaner <=6-word cover headlines for higher /reels/ grid clicks.`),
            iconKey: 'quote',
          },
          {
            id: 'ig-v1-carousel',
            title: translateFromActiveLanguage('board:copilotSuggestions.ig-v1-carousel.title', undefined, 'Spin top Reel -> Carousel'),
            subtitle: translateFromActiveLanguage('board:copilotSuggestions.ig-v1-carousel.subtitle', undefined, 'Capture non-video followers'),
            prompt: translateFromActiveLanguage('board:copilotSuggestions.ig-v1-carousel.prompt', undefined, `Convert my best recent IG Pulse Reel concept into a 7-slide Instagram Carousel to deepen saves.`),
            iconKey: 'layers',
          },
          {
            id: 'ig-v1-vault',
            title: translateFromActiveLanguage('board:copilotSuggestions.ig-v1-vault.title', undefined, 'Save winning formula -> Vault'),
            subtitle: translateFromActiveLanguage('board:copilotSuggestions.ig-v1-vault.subtitle', undefined, 'Archive personal outlier'),
            prompt: translateFromActiveLanguage('board:copilotSuggestions.ig-v1-vault.prompt', undefined, `Save my top-performing IG Pulse Reel structure into Swipe Vault as a repeatable personal template.`),
            iconKey: 'grid',
          },
          {
            id: 'ig-v1-series',
            title: translateFromActiveLanguage('board:copilotSuggestions.ig-v1-series.title', undefined, 'Daily 30-day series tune-up'),
            subtitle: translateFromActiveLanguage('board:copilotSuggestions.ig-v1-series.subtitle', undefined, 'Prevent Day 20+ fatigue'),
            prompt: translateFromActiveLanguage('board:copilotSuggestions.ig-v1-series.prompt', { v1: safeBrand }, `How can ${safeBrand} keep a multi-day Reels series (like Day 22/23) feeling fresh so retention keeps climbing?`),
            iconKey: 'film',
          },
          {
            id: 'ig-v1-cta',
            title: translateFromActiveLanguage('board:copilotSuggestions.ig-v1-cta.title', undefined, 'Convert views -> followers'),
            subtitle: translateFromActiveLanguage('board:copilotSuggestions.ig-v1-cta.subtitle', undefined, 'Optimize profile funnel'),
            prompt: translateFromActiveLanguage('board:copilotSuggestions.ig-v1-cta.prompt', { v1: safeBrand }, `Give me 3 subtle profile/follow CTAs tailored to ${safeBrand}'s Reels that raise follower conversion per 1,000 views.`),
            iconKey: 'users',
          },
          {
            id: 'ig-v1-next',
            title: translateFromActiveLanguage('board:copilotSuggestions.ig-v1-next.title', undefined, 'Plan next 7 IG uploads'),
            subtitle: translateFromActiveLanguage('board:copilotSuggestions.ig-v1-next.subtitle', undefined, 'Mix reach + authority reels'),
            prompt: translateFromActiveLanguage('board:copilotSuggestions.ig-v1-next.prompt', { v1: safeBrand }, `Plan a balanced 7-day Instagram Reels mix for ${safeBrand} based on my current IG Pulse metrics.`),
            iconKey: 'calendar',
          },
        ],
      ];
      return pools[variant % pools.length];
    }

    case 'prompts':
      return [
        {
          id: 'prm-build',
          title: translateFromActiveLanguage('board:copilotSuggestions.prm-build.title', undefined, 'Craft 4 custom /slash prompts'),
          subtitle: translateFromActiveLanguage('board:copilotSuggestions.prm-build.subtitle', { v1: nicheShort }, `Built for ${nicheShort}`),
          prompt: translateFromActiveLanguage('board:copilotSuggestions.prm-build.prompt', { v1: safeBrand, v2: nicheLabel }, `Design 4 reusable /slash prompt commands specifically tailored to ${safeBrand}'s ${nicheLabel} workflow (hooks, visual cuts, repurposing, critique).`),
          iconKey: 'quote',
        },
        {
          id: 'prm-chain',
          title: translateFromActiveLanguage('board:copilotSuggestions.prm-chain.title', undefined, 'Chain prompts into 1 flow'),
          subtitle: translateFromActiveLanguage('board:copilotSuggestions.prm-chain.subtitle', undefined, 'Hook -> Script -> Studio'),
          prompt: translateFromActiveLanguage('board:copilotSuggestions.prm-chain.prompt', undefined, `Show me the ideal 3-step /slash prompt sequence on a Strategy Board to go from raw idea to publish-ready Content Studio post.`),
          iconKey: 'layers',
        },
        {
          id: 'prm-script',
          title: translateFromActiveLanguage('board:copilotSuggestions.prm-script.title', undefined, 'Run Script Director prompt'),
          subtitle: translateFromActiveLanguage('board:copilotSuggestions.prm-script.subtitle', undefined, 'Test in live response'),
          prompt: translateFromActiveLanguage('board:copilotSuggestions.prm-script.prompt', { v1: nicheLabel, v2: safeBrand }, `Run a full cinematic script breakdown right now for a new ${nicheLabel} video for ${safeBrand} with camera, lighting, and spoken beats.`),
          iconKey: 'film',
        },
        {
          id: 'prm-board',
          title: translateFromActiveLanguage('board:copilotSuggestions.prm-board.title', undefined, 'Audit prompt library coverage'),
          subtitle: translateFromActiveLanguage('board:copilotSuggestions.prm-board.subtitle', undefined, 'Spot missing workflows'),
          prompt: translateFromActiveLanguage('board:copilotSuggestions.prm-board.prompt', { v1: safeBrand }, `Review common creator workflows and tell me which prompt categories are missing for ${safeBrand}.`),
          iconKey: 'grid',
        },
        {
          id: 'prm-skill',
          title: translateFromActiveLanguage('board:copilotSuggestions.prm-skill.title', undefined, 'Turn prompt -> Specialist Skill'),
          subtitle: translateFromActiveLanguage('board:copilotSuggestions.prm-skill.subtitle', undefined, 'Always-on expert mode'),
          prompt: translateFromActiveLanguage('board:copilotSuggestions.prm-skill.prompt', { v1: safeBrand }, `Train an always-on Specialist Skill combining ${safeBrand}'s best hook & storytelling rules.`),
          iconKey: 'users',
        },
        {
          id: 'prm-reels',
          title: translateFromActiveLanguage('board:copilotSuggestions.prm-reels.title', undefined, 'Prompt to scout IG Reels'),
          subtitle: translateFromActiveLanguage('board:copilotSuggestions.prm-reels.subtitle', undefined, 'Live niche discovery'),
          prompt: translateFromActiveLanguage('board:copilotSuggestions.prm-reels.prompt', { v1: nicheLabel }, `Find 4 playable Instagram Reels in ${nicheLabel} right now and break down their opening 3 seconds.`),
          iconKey: 'trend',
        },
      ];

    case 'boards':
      return [
        {
          id: 'bds-new',
          title: translateFromActiveLanguage('board:copilotSuggestions.bds-new.title', undefined, 'Create a new Campaign Board'),
          subtitle: translateFromActiveLanguage('board:copilotSuggestions.bds-new.subtitle', { v1: nicheShort }, `Tailored to ${nicheShort}`),
          prompt: translateFromActiveLanguage('board:copilotSuggestions.bds-new.prompt', { v1: safeBrand, v2: nicheLabel }, `Create a brand-new Strategy Board for ${safeBrand}'s next ${nicheLabel} campaign with clear campaign goals and initial Inspiration notes.`),
          iconKey: 'grid',
        },
        {
          id: 'bds-synth',
          title: translateFromActiveLanguage('board:copilotSuggestions.bds-synth.title', undefined, 'Synthesize across all Boards'),
          subtitle: translateFromActiveLanguage('board:copilotSuggestions.bds-synth.subtitle', undefined, 'Connect scattered ideas'),
          prompt: translateFromActiveLanguage('board:copilotSuggestions.bds-synth.prompt', undefined, `Read across all my saved Strategy Boards and highlight the strongest recurring themes and unfinished high-upside ideas.`),
          iconKey: 'layers',
        },
        {
          id: 'bds-tpl',
          title: translateFromActiveLanguage('board:copilotSuggestions.bds-tpl.title', undefined, 'Save best structure as Template'),
          subtitle: translateFromActiveLanguage('board:copilotSuggestions.bds-tpl.subtitle', undefined, 'Reuse winning layout'),
          prompt: translateFromActiveLanguage('board:copilotSuggestions.bds-tpl.prompt', { v1: safeBrand }, `Turn my strongest Strategy Board layout into a reusable Board Template for ${safeBrand}.`),
          iconKey: 'film',
        },
        {
          id: 'bds-vault',
          title: translateFromActiveLanguage('board:copilotSuggestions.bds-vault.title', undefined, 'Pull Vault swipes onto Board'),
          subtitle: translateFromActiveLanguage('board:copilotSuggestions.bds-vault.subtitle', undefined, 'Kickstart fast ideation'),
          prompt: translateFromActiveLanguage('board:copilotSuggestions.bds-vault.prompt', undefined, `Recommend 3 items from my Swipe Vault to drop onto my active Strategy Board right now.`),
          iconKey: 'trend',
        },
        {
          id: 'bds-clean',
          title: translateFromActiveLanguage('board:copilotSuggestions.bds-clean.title', undefined, 'Prioritize active boards'),
          subtitle: translateFromActiveLanguage('board:copilotSuggestions.bds-clean.subtitle', undefined, 'Which board to ship first'),
          prompt: translateFromActiveLanguage('board:copilotSuggestions.bds-clean.prompt', undefined, `Rank my active Strategy Boards by nearest-to-publish ROI and tell me what to film first this week.`),
          iconKey: 'calendar',
        },
        {
          id: 'bds-hooks',
          title: translateFromActiveLanguage('board:copilotSuggestions.bds-hooks.title', undefined, 'Brainstorm 3 fresh Board themes'),
          subtitle: translateFromActiveLanguage('board:copilotSuggestions.bds-hooks.subtitle', undefined, 'Series & funnel concepts'),
          prompt: translateFromActiveLanguage('board:copilotSuggestions.bds-hooks.prompt', { v1: safeBrand, v2: nicheLabel }, `Pitch 3 new themed Strategy Board concepts ${safeBrand} should build next in ${nicheLabel}.`),
          iconKey: 'quote',
        },
      ];

    case 'canvas': {
      const pools: CopilotSuggestionCard[][] = [
        [
          {
            id: 'can-wire',
            title: translateFromActiveLanguage('board:copilotSuggestions.can-wire.title', undefined, 'Wire & synthesize whole Board'),
            subtitle: translateFromActiveLanguage('board:copilotSuggestions.can-wire.subtitle', undefined, 'Connect every group & note'),
            prompt: translateFromActiveLanguage('board:copilotSuggestions.can-wire.prompt', undefined, `Wire all groups and cards on my active Strategy Board into YouTuMax AI Agent, synthesize the strategy, and recommend the next card to create.`),
            iconKey: 'grid',
          },
          {
            id: 'can-card',
            title: translateFromActiveLanguage('board:copilotSuggestions.can-card.title', undefined, 'Add fresh Hook & Angle card'),
            subtitle: translateFromActiveLanguage('board:copilotSuggestions.can-card.subtitle', undefined, 'Drop directly onto Board'),
            prompt: translateFromActiveLanguage('board:copilotSuggestions.can-card.prompt', undefined, `Generate 5 sharp 0-3s hook angles from my active Strategy Board context and create a new card inside my Inspiration or Hooks group.`),
            iconKey: 'quote',
          },
          {
            id: 'can-script',
            title: translateFromActiveLanguage('board:copilotSuggestions.can-script.title', undefined, 'Turn Board into 45s Script'),
            subtitle: translateFromActiveLanguage('board:copilotSuggestions.can-script.subtitle', undefined, 'Save directly to Script Studio'),
            prompt: translateFromActiveLanguage('board:copilotSuggestions.can-script.prompt', undefined, `Synthesize the Inspiration and Brand groups on my active board into a ready-to-film 45-second script in Script Studio.`),
            iconKey: 'film',
          },
          {
            id: 'can-reels',
            title: translateFromActiveLanguage('board:copilotSuggestions.can-reels.title', undefined, 'Scout matching IG Reels'),
            subtitle: translateFromActiveLanguage('board:copilotSuggestions.can-reels.subtitle', undefined, 'Drop playable refs on Board'),
            prompt: translateFromActiveLanguage('board:copilotSuggestions.can-reels.prompt', { v1: nicheLabel }, `Find 4 live playable Instagram Reels matching my active Strategy Board concept for ${nicheLabel}.`),
            iconKey: 'trend',
          },
          {
            id: 'can-carousel',
            title: translateFromActiveLanguage('board:copilotSuggestions.can-carousel.title', undefined, 'Convert Board -> Carousel'),
            subtitle: translateFromActiveLanguage('board:copilotSuggestions.can-carousel.subtitle', undefined, '7-slide visual breakdown'),
            prompt: translateFromActiveLanguage('board:copilotSuggestions.can-carousel.prompt', undefined, `Turn my active Strategy Board concept into a 7-slide Instagram Carousel draft.`),
            iconKey: 'layers',
          },
          {
            id: 'can-studio',
            title: translateFromActiveLanguage('board:copilotSuggestions.can-studio.title', undefined, 'Ship Board -> Content Studio'),
            subtitle: translateFromActiveLanguage('board:copilotSuggestions.can-studio.subtitle', undefined, 'Publish-ready post package'),
            prompt: translateFromActiveLanguage('board:copilotSuggestions.can-studio.prompt', undefined, `Create a publish-ready Content Studio post (hook, body, caption, CTA) from my active Strategy Board.`),
            iconKey: 'calendar',
          },
        ],
        [
          {
            id: 'can-v1-group',
            title: translateFromActiveLanguage('board:copilotSuggestions.can-v1-group.title', undefined, 'Create B-Roll & Sound group'),
            subtitle: translateFromActiveLanguage('board:copilotSuggestions.can-v1-group.subtitle', undefined, 'Add production layer to Board'),
            prompt: translateFromActiveLanguage('board:copilotSuggestions.can-v1-group.prompt', undefined, `Create a new Strategy Board group called "Production · Visuals & Sound" with a concrete shot & audio inspiration card tailored to my active board.`),
            iconKey: 'film',
          },
          {
            id: 'can-v1-gap',
            title: translateFromActiveLanguage('board:copilotSuggestions.can-v1-gap.title', undefined, 'Spot weak links on Board'),
            subtitle: translateFromActiveLanguage('board:copilotSuggestions.can-v1-gap.subtitle', undefined, 'Audit funnel & retention gaps'),
            prompt: translateFromActiveLanguage('board:copilotSuggestions.can-v1-gap.prompt', undefined, `Audit my active Strategy Board like a creative director and call out missing proof, weak hooks, or unclear CTAs.`),
            iconKey: 'quote',
          },
          {
            id: 'can-v1-vault',
            title: translateFromActiveLanguage('board:copilotSuggestions.can-v1-vault.title', undefined, 'Archive best idea -> Vault'),
            subtitle: translateFromActiveLanguage('board:copilotSuggestions.can-v1-vault.subtitle', undefined, 'Save winning swipe'),
            prompt: translateFromActiveLanguage('board:copilotSuggestions.can-v1-vault.prompt', undefined, `Extract the sharpest reusable concept from my active Strategy Board and save it to my Swipe Vault.`),
            iconKey: 'layers',
          },
          {
            id: 'can-v1-note',
            title: translateFromActiveLanguage('board:copilotSuggestions.can-v1-note.title', undefined, 'Save shoot checklist Note'),
            subtitle: translateFromActiveLanguage('board:copilotSuggestions.can-v1-note.subtitle', undefined, 'Pin into Idea Notes'),
            prompt: translateFromActiveLanguage('board:copilotSuggestions.can-v1-note.prompt', undefined, `Turn my active Strategy Board plan into a concise pinned filming checklist in Idea Notes.`),
            iconKey: 'calendar',
          },
          {
            id: 'can-v1-contrarian',
            title: translateFromActiveLanguage('board:copilotSuggestions.can-v1-contrarian.title', undefined, 'Inject 3 contrarian twists'),
            subtitle: translateFromActiveLanguage('board:copilotSuggestions.can-v1-contrarian.subtitle', undefined, 'Stand out in feed'),
            prompt: translateFromActiveLanguage('board:copilotSuggestions.can-v1-contrarian.prompt', undefined, `Give me 3 bold contrarian twists to upgrade the cards currently on my active Strategy Board.`),
            iconKey: 'trend',
          },
          {
            id: 'can-v1-creators',
            title: translateFromActiveLanguage('board:copilotSuggestions.can-v1-creators.title', undefined, 'Cross-pollinate niche format'),
            subtitle: translateFromActiveLanguage('board:copilotSuggestions.can-v1-creators.subtitle', { v1: nicheShort }, `Unexpected edge in ${nicheShort}`),
            prompt: translateFromActiveLanguage('board:copilotSuggestions.can-v1-creators.prompt', { v1: safeBrand }, `What visual storytelling format from another niche could ${safeBrand} adapt onto this exact Strategy Board?`),
            iconKey: 'users',
          },
        ],
        [
          {
            id: 'can-v2-series',
            title: translateFromActiveLanguage('board:copilotSuggestions.can-v2-series.title', undefined, 'Split Board into 3 Episodes'),
            subtitle: translateFromActiveLanguage('board:copilotSuggestions.can-v2-series.subtitle', undefined, 'Turn 1 canvas into 3 Reels'),
            prompt: translateFromActiveLanguage('board:copilotSuggestions.can-v2-series.prompt', undefined, `Break my active Strategy Board into a 3-episode Reels arc and schedule Episode 1 on my calendar.`),
            iconKey: 'calendar',
          },
          {
            id: 'can-v2-tele',
            title: translateFromActiveLanguage('board:copilotSuggestions.can-v2-tele.title', undefined, 'Teleprompter cold opens'),
            subtitle: translateFromActiveLanguage('board:copilotSuggestions.can-v2-tele.subtitle', undefined, 'Spoken-aloud variations'),
            prompt: translateFromActiveLanguage('board:copilotSuggestions.can-v2-tele.prompt', undefined, `Write 4 conversational Teleprompter opening paragraphs derived from the notes & cards on my active board.`),
            iconKey: 'film',
          },
          {
            id: 'can-v2-template',
            title: translateFromActiveLanguage('board:copilotSuggestions.can-v2-template.title', undefined, 'Save Board -> Custom Template'),
            subtitle: translateFromActiveLanguage('board:copilotSuggestions.can-v2-template.subtitle', undefined, 'Reuse this layout forever'),
            prompt: translateFromActiveLanguage('board:copilotSuggestions.can-v2-template.prompt', undefined, `Save a clean reusable custom Board Template modeled on my current Strategy Board workflow.`),
            iconKey: 'layers',
          },
          {
            id: 'can-v2-offer',
            title: translateFromActiveLanguage('board:copilotSuggestions.can-v2-offer.title', undefined, 'Sharpen CTA & conversion bridge'),
            subtitle: translateFromActiveLanguage('board:copilotSuggestions.can-v2-offer.subtitle', undefined, 'Bridge attention to offer'),
            prompt: translateFromActiveLanguage('board:copilotSuggestions.can-v2-offer.prompt', { v1: safeBrand }, `Write 3 subtle end-of-video CTAs connecting the story on this board to ${safeBrand}'s core audience & offer.`),
            iconKey: 'users',
          },
          {
            id: 'can-v2-visuals',
            title: translateFromActiveLanguage('board:copilotSuggestions.can-v2-visuals.title', undefined, 'Frame-1 visual cover copy'),
            subtitle: translateFromActiveLanguage('board:copilotSuggestions.can-v2-visuals.subtitle', undefined, '5 <=6-word cover titles'),
            prompt: translateFromActiveLanguage('board:copilotSuggestions.can-v2-visuals.prompt', undefined, `Write 5 bold <=6-word Frame-1 text overlays tailored to the main card on my active Strategy Board.`),
            iconKey: 'quote',
          },
          {
            id: 'can-v2-live',
            title: translateFromActiveLanguage('board:copilotSuggestions.can-v2-live.title', undefined, 'Live Reels benchmark check'),
            subtitle: translateFromActiveLanguage('board:copilotSuggestions.can-v2-live.subtitle', undefined, 'Study fresh competition'),
            prompt: translateFromActiveLanguage('board:copilotSuggestions.can-v2-live.prompt', undefined, `Search live for recent Instagram Reels on the exact subject of my active board and compare hooks.`),
            iconKey: 'trend',
          },
        ],
      ];
      return pools[variant];
    }

    case 'script-editor':
    case 'script-overview':
    case 'script-pipeline': {
      const pools: CopilotSuggestionCard[][] = [
        [
          {
            id: 'st-scr-hook',
            title: translateFromActiveLanguage('board:copilotSuggestions.st-scr-hook.title', undefined, 'Rewrite 0-3s cold open x5'),
            subtitle: translateFromActiveLanguage('board:copilotSuggestions.st-scr-hook.subtitle', undefined, 'Fix drop-off in Script Studio'),
            prompt: translateFromActiveLanguage('board:copilotSuggestions.st-scr-hook.prompt', { v1: safeBrand }, `Look at my active script in Script Studio and write 5 stronger visual + spoken 0-3s cold opens in ${safeBrand}'s voice.`),
            iconKey: 'quote',
          },
          {
            id: 'st-scr-audit',
            title: translateFromActiveLanguage('board:copilotSuggestions.st-scr-audit.title', undefined, 'Line-by-line retention edit'),
            subtitle: translateFromActiveLanguage('board:copilotSuggestions.st-scr-audit.subtitle', undefined, 'Cut fluff & add pattern breaks'),
            prompt: translateFromActiveLanguage('board:copilotSuggestions.st-scr-audit.prompt', undefined, `Audit my active script's timeline beats, highlight where viewers might swipe away, and tighten the dialogue cleanly.`),
            iconKey: 'film',
          },
          {
            id: 'st-scr-car',
            title: translateFromActiveLanguage('board:copilotSuggestions.st-scr-car.title', undefined, 'Script -> 7-slide Carousel'),
            subtitle: translateFromActiveLanguage('board:copilotSuggestions.st-scr-car.subtitle', undefined, 'Save directly to Carousels'),
            prompt: translateFromActiveLanguage('board:copilotSuggestions.st-scr-car.prompt', undefined, `Convert my active Script Studio draft into a clean 7-slide Instagram Carousel draft.`),
            iconKey: 'layers',
          },
          {
            id: 'st-scr-reels',
            title: translateFromActiveLanguage('board:copilotSuggestions.st-scr-reels.title', undefined, 'Find matching pacing Reels'),
            subtitle: translateFromActiveLanguage('board:copilotSuggestions.st-scr-reels.subtitle', undefined, 'Visual shot references'),
            prompt: translateFromActiveLanguage('board:copilotSuggestions.st-scr-reels.prompt', { v1: nicheLabel }, `Find 4 playable Instagram Reels matching the topic & energy of my current script in ${nicheLabel}.`),
            iconKey: 'trend',
          },
          {
            id: 'st-scr-sched',
            title: translateFromActiveLanguage('board:copilotSuggestions.st-scr-sched.title', undefined, 'Schedule shoot on Calendar'),
            subtitle: translateFromActiveLanguage('board:copilotSuggestions.st-scr-sched.subtitle', undefined, 'Lock filming & upload slot'),
            prompt: translateFromActiveLanguage('board:copilotSuggestions.st-scr-sched.prompt', undefined, `Schedule my active script onto this week's calendar and prep a fast 5-step filming checklist.`),
            iconKey: 'calendar',
          },
          {
            id: 'st-scr-studio',
            title: translateFromActiveLanguage('board:copilotSuggestions.st-scr-studio.title', undefined, 'Prep Content Studio post'),
            subtitle: translateFromActiveLanguage('board:copilotSuggestions.st-scr-studio.subtitle', undefined, 'Caption + hashtags + CTA'),
            prompt: translateFromActiveLanguage('board:copilotSuggestions.st-scr-studio.prompt', undefined, `Create a Content Studio post package (caption, cover headline, CTA) for my active script.`),
            iconKey: 'grid',
          },
        ],
        [
          {
            id: 'st-scr-v1-broll',
            title: translateFromActiveLanguage('board:copilotSuggestions.st-scr-v1-broll.title', undefined, 'Generate B-Roll & lighting table'),
            subtitle: translateFromActiveLanguage('board:copilotSuggestions.st-scr-v1-broll.subtitle', undefined, 'Shot list for every beat'),
            prompt: translateFromActiveLanguage('board:copilotSuggestions.st-scr-v1-broll.prompt', undefined, `Build a visual B-roll, framing, and practical lighting direction table matching each beat of my active script.`),
            iconKey: 'film',
          },
          {
            id: 'st-scr-v1-new',
            title: translateFromActiveLanguage('board:copilotSuggestions.st-scr-v1-new.title', undefined, 'Draft a brand-new Reel Script'),
            subtitle: (hasViralDNA) ? (translateFromActiveLanguage('board:copilotSuggestions.st-scr-v1-new.subtitle_a', undefined, 'Built from Viral DNA')) : (translateFromActiveLanguage('board:copilotSuggestions.st-scr-v1-new.subtitle_b', { v1: safeBrand }, `For ${safeBrand}`)),
            prompt: translateFromActiveLanguage('board:copilotSuggestions.st-scr-v1-new.prompt', { v1: safeBrand, v2: nicheLabel, v3: bottleneck }, `Write and save a brand-new 45-second Reel script draft in Script Studio for ${safeBrand} (${nicheLabel}) solving ${bottleneck}.`),
            iconKey: 'quote',
          },
          {
            id: 'st-scr-v1-pipe',
            title: translateFromActiveLanguage('board:copilotSuggestions.st-scr-v1-pipe.title', undefined, 'Audit Script Pipeline status'),
            subtitle: translateFromActiveLanguage('board:copilotSuggestions.st-scr-v1-pipe.subtitle', undefined, 'Move stalled drafts to Done'),
            prompt: translateFromActiveLanguage('board:copilotSuggestions.st-scr-v1-pipe.prompt', undefined, `Review all my saved scripts across pipeline stages and recommend which script to film today for fastest momentum.`),
            iconKey: 'grid',
          },
          {
            id: 'st-scr-v1-sound',
            title: translateFromActiveLanguage('board:copilotSuggestions.st-scr-v1-sound.title', undefined, 'Add SFX & pacing markers'),
            subtitle: translateFromActiveLanguage('board:copilotSuggestions.st-scr-v1-sound.subtitle', undefined, 'Breath & music drops'),
            prompt: translateFromActiveLanguage('board:copilotSuggestions.st-scr-v1-sound.prompt', undefined, `Add [BEAT], [SFX], and [VISUAL CUT] pacing markers onto my current script so it reads naturally on Teleprompter.`),
            iconKey: 'trend',
          },
          {
            id: 'st-scr-v1-vault',
            title: translateFromActiveLanguage('board:copilotSuggestions.st-scr-v1-vault.title', undefined, 'Save Hook -> Swipe Vault'),
            subtitle: translateFromActiveLanguage('board:copilotSuggestions.st-scr-v1-vault.subtitle', undefined, 'Keep repeatable opener'),
            prompt: translateFromActiveLanguage('board:copilotSuggestions.st-scr-v1-vault.prompt', undefined, `Save the best hook structure from my Script Studio library into Swipe Vault for future reuse.`),
            iconKey: 'layers',
          },
          {
            id: 'st-scr-v1-part2',
            title: translateFromActiveLanguage('board:copilotSuggestions.st-scr-v1-part2.title', undefined, 'Pitch Part 2 sequel script'),
            subtitle: translateFromActiveLanguage('board:copilotSuggestions.st-scr-v1-part2.subtitle', undefined, 'Capture returning viewers'),
            prompt: translateFromActiveLanguage('board:copilotSuggestions.st-scr-v1-part2.prompt', undefined, `Draft a natural Part 2 follow-up premise that rewards commenters on my current script.`),
            iconKey: 'users',
          },
        ],
      ];
      return pools[variant % pools.length];
    }

    case 'notes': {
      const pools: CopilotSuggestionCard[][] = [
        [
          {
            id: 'notes-promote',
            title: translateFromActiveLanguage('board:copilotSuggestions.notes-promote.title', undefined, 'Turn top Note -> Reel Script'),
            subtitle: translateFromActiveLanguage('board:copilotSuggestions.notes-promote.subtitle', undefined, 'Save directly to Script Studio'),
            prompt: translateFromActiveLanguage('board:copilotSuggestions.notes-promote.prompt', undefined, `Read my pinned and recent Idea Notes, pick the highest-potential spark, and draft a full 45-second Reel script in Script Studio.`),
            iconKey: 'film',
          },
          {
            id: 'notes-cluster',
            title: translateFromActiveLanguage('board:copilotSuggestions.notes-cluster.title', undefined, 'Cluster Notes into 3 Pillars'),
            subtitle: translateFromActiveLanguage('board:copilotSuggestions.notes-cluster.subtitle', undefined, 'Organize raw thoughts + #tags'),
            prompt: translateFromActiveLanguage('board:copilotSuggestions.notes-cluster.prompt', undefined, `Analyze all my written Idea Notes and group them into 3 clear content pillars with recommended #hashtags and next steps.`),
            iconKey: 'grid',
          },
          {
            id: 'notes-board',
            title: translateFromActiveLanguage('board:copilotSuggestions.notes-board.title', undefined, 'Send best Note to Board'),
            subtitle: translateFromActiveLanguage('board:copilotSuggestions.notes-board.subtitle', undefined, 'Start visual strategy card'),
            prompt: translateFromActiveLanguage('board:copilotSuggestions.notes-board.prompt', undefined, `Take my strongest Idea Note and drop it onto my active Strategy Board's Inspiration group.`),
            iconKey: 'layers',
          },
          {
            id: 'notes-hooks',
            title: translateFromActiveLanguage('board:copilotSuggestions.notes-hooks.title', undefined, 'Upgrade Notes into 0-3s Hooks'),
            subtitle: translateFromActiveLanguage('board:copilotSuggestions.notes-hooks.subtitle', undefined, '5 scroll-stopping cold opens'),
            prompt: translateFromActiveLanguage('board:copilotSuggestions.notes-hooks.prompt', undefined, `Rewrite my latest Idea Notes into 5 punchy 0-3s spoken hooks ready to shoot.`),
            iconKey: 'quote',
          },
          {
            id: 'notes-schedule',
            title: translateFromActiveLanguage('board:copilotSuggestions.notes-schedule.title', undefined, 'Turn Notes into shoot week'),
            subtitle: translateFromActiveLanguage('board:copilotSuggestions.notes-schedule.subtitle', undefined, 'Book 3 calendar slots'),
            prompt: translateFromActiveLanguage('board:copilotSuggestions.notes-schedule.prompt', undefined, `Pick the 3 most shoot-ready Idea Notes and schedule them onto my calendar this coming week.`),
            iconKey: 'calendar',
          },
          {
            id: 'notes-reels',
            title: translateFromActiveLanguage('board:copilotSuggestions.notes-reels.title', undefined, 'Find IG Reels matching Notes'),
            subtitle: translateFromActiveLanguage('board:copilotSuggestions.notes-reels.subtitle', undefined, 'Visual pacing references'),
            prompt: translateFromActiveLanguage('board:copilotSuggestions.notes-reels.prompt', undefined, `Find 4 live playable Instagram Reels related to the ideas inside my recent Idea Notes.`),
            iconKey: 'trend',
          },
        ],
        [
          {
            id: 'notes-v1-carousel',
            title: translateFromActiveLanguage('board:copilotSuggestions.notes-v1-carousel.title', undefined, 'Combine 3 Notes -> Carousel'),
            subtitle: translateFromActiveLanguage('board:copilotSuggestions.notes-v1-carousel.subtitle', undefined, '7-slide framework deck'),
            prompt: translateFromActiveLanguage('board:copilotSuggestions.notes-v1-carousel.prompt', undefined, `Combine related insights from my Idea Notes into a clean 7-slide Carousel draft in Carousel Studio.`),
            iconKey: 'layers',
          },
          {
            id: 'notes-v1-add',
            title: translateFromActiveLanguage('board:copilotSuggestions.notes-v1-add.title', undefined, 'Capture 3 fresh Idea Notes'),
            subtitle: translateFromActiveLanguage('board:copilotSuggestions.notes-v1-add.subtitle', { v1: nicheShort }, `Tailored to ${nicheShort}`),
            prompt: translateFromActiveLanguage('board:copilotSuggestions.notes-v1-add.prompt', { v1: nicheLabel, v2: safeBrand }, `Generate 3 crisp, ready-to-film Idea Notes in ${nicheLabel} for ${safeBrand} and save them into Idea Notes.`),
            iconKey: 'quote',
          },
          {
            id: 'notes-v1-vault',
            title: translateFromActiveLanguage('board:copilotSuggestions.notes-v1-vault.title', undefined, 'Promote Note -> Swipe Vault'),
            subtitle: translateFromActiveLanguage('board:copilotSuggestions.notes-v1-vault.subtitle', undefined, 'Save reusable hook asset'),
            prompt: translateFromActiveLanguage('board:copilotSuggestions.notes-v1-vault.prompt', undefined, `Archive my sharpest hook Idea Note into Swipe Vault so it stays reusable across boards.`),
            iconKey: 'grid',
          },
          {
            id: 'notes-v1-studio',
            title: translateFromActiveLanguage('board:copilotSuggestions.notes-v1-studio.title', undefined, 'Draft Content Studio post'),
            subtitle: translateFromActiveLanguage('board:copilotSuggestions.notes-v1-studio.subtitle', undefined, 'From pinned note + hashtags'),
            prompt: translateFromActiveLanguage('board:copilotSuggestions.notes-v1-studio.prompt', undefined, `Turn my top Idea Note into a publish-ready Content Studio post with caption & CTA.`),
            iconKey: 'film',
          },
          {
            id: 'notes-v1-contrarian',
            title: translateFromActiveLanguage('board:copilotSuggestions.notes-v1-contrarian.title', undefined, 'Sharpen contrarian edge'),
            subtitle: translateFromActiveLanguage('board:copilotSuggestions.notes-v1-contrarian.subtitle', undefined, 'Challenge safe drafts'),
            prompt: translateFromActiveLanguage('board:copilotSuggestions.notes-v1-contrarian.prompt', undefined, `Pick the safest-sounding note in my Idea Notes and show 3 ways to sharpen its point of view.`),
            iconKey: 'users',
          },
          {
            id: 'notes-v1-live',
            title: translateFromActiveLanguage('board:copilotSuggestions.notes-v1-live.title', undefined, 'Live trend check on Notes'),
            subtitle: translateFromActiveLanguage('board:copilotSuggestions.notes-v1-live.subtitle', undefined, 'Validate timely angles'),
            prompt: translateFromActiveLanguage('board:copilotSuggestions.notes-v1-live.prompt', { v1: nicheLabel }, `Check live short-form trends in ${nicheLabel} that intersect with my active Idea Notes right now.`),
            iconKey: 'trend',
          },
        ],
      ];
      return pools[variant % pools.length];
    }

    case 'brainstorm': {
      const pools: CopilotSuggestionCard[][] = [
        [
          {
            id: 'bs-3angles',
            title: translateFromActiveLanguage('board:copilotSuggestions.bs-3angles.title', undefined, '3 Contrarian Video Concepts'),
            subtitle: translateFromActiveLanguage('board:copilotSuggestions.bs-3angles.subtitle', undefined, 'And save to workspace'),
            prompt: translateFromActiveLanguage('board:copilotSuggestions.bs-3angles.prompt', { v1: safeBrand, v2: nicheLabel, v3: bottleneck }, `Brainstorm 3 contrarian, high-retention video angles for ${safeBrand} (${nicheLabel}) built to fix ${bottleneck} and save them.`),
            iconKey: 'quote',
          },
          {
            id: 'bs-visual-hooks',
            title: translateFromActiveLanguage('board:copilotSuggestions.bs-visual-hooks.title', undefined, 'Visual-first Frame-1 setups'),
            subtitle: translateFromActiveLanguage('board:copilotSuggestions.bs-visual-hooks.subtitle', undefined, 'Props, motion & lighting'),
            prompt: translateFromActiveLanguage('board:copilotSuggestions.bs-visual-hooks.prompt', { v1: nicheLabel }, `Give me 5 zero-cliché visual Frame-1 hook setups for ${nicheLabel} where the camera action hooks viewers before speaking.`),
            iconKey: 'film',
          },
          {
            id: 'bs-vault',
            title: translateFromActiveLanguage('board:copilotSuggestions.bs-vault.title', undefined, 'Save best sparks to Vault'),
            subtitle: translateFromActiveLanguage('board:copilotSuggestions.bs-vault.subtitle', undefined, 'Build inspiration bank'),
            prompt: translateFromActiveLanguage('board:copilotSuggestions.bs-vault.prompt', { v1: safeBrand }, `Take our strongest brainstormed concept for ${safeBrand} and save a structured breakdown into Swipe Vault.`),
            iconKey: 'layers',
          },
          {
            id: 'bs-board',
            title: translateFromActiveLanguage('board:copilotSuggestions.bs-board.title', undefined, 'Drop Brainstorm onto Board'),
            subtitle: translateFromActiveLanguage('board:copilotSuggestions.bs-board.subtitle', undefined, 'Add to Inspiration group'),
            prompt: translateFromActiveLanguage('board:copilotSuggestions.bs-board.prompt', undefined, `Brainstorm a 3-beat video concept from my recent Brainstorm session and drop it as a card onto my Strategy Board.`),
            iconKey: 'grid',
          },
          {
            id: 'bs-reels',
            title: translateFromActiveLanguage('board:copilotSuggestions.bs-reels.title', undefined, 'Scout live Reels for proof'),
            subtitle: translateFromActiveLanguage('board:copilotSuggestions.bs-reels.subtitle', undefined, 'Playable niche examples'),
            prompt: translateFromActiveLanguage('board:copilotSuggestions.bs-reels.prompt', { v1: nicheLabel }, `Find 4 live playable Instagram Reels in ${nicheLabel} demonstrating bold storytelling mechanics right now.`),
            iconKey: 'trend',
          },
          {
            id: 'bs-series',
            title: translateFromActiveLanguage('board:copilotSuggestions.bs-series.title', undefined, 'Spin 1 thought -> 5-Day Series'),
            subtitle: translateFromActiveLanguage('board:copilotSuggestions.bs-series.subtitle', undefined, 'Daily upload momentum'),
            prompt: translateFromActiveLanguage('board:copilotSuggestions.bs-series.prompt', { v1: nicheLabel, v2: safeBrand }, `Turn 1 core theme in ${nicheLabel} into a 5-episode connected Instagram Reels sprint for ${safeBrand}.`),
            iconKey: 'calendar',
          },
        ],
        [
          {
            id: 'bs-v1-script',
            title: translateFromActiveLanguage('board:copilotSuggestions.bs-v1-script.title', undefined, 'Brainstorm -> Full 45s Script'),
            subtitle: translateFromActiveLanguage('board:copilotSuggestions.bs-v1-script.subtitle', undefined, 'Instant draft in Script Studio'),
            prompt: translateFromActiveLanguage('board:copilotSuggestions.bs-v1-script.prompt', undefined, `Pick the strongest angle from my Brainstorm history and write a complete 45-second Reel script draft in Script Studio.`),
            iconKey: 'film',
          },
          {
            id: 'bs-v1-carousel',
            title: translateFromActiveLanguage('board:copilotSuggestions.bs-v1-carousel.title', undefined, 'Brainstorm -> Carousel Deck'),
            subtitle: translateFromActiveLanguage('board:copilotSuggestions.bs-v1-carousel.subtitle', undefined, '7-slide visual framework'),
            prompt: translateFromActiveLanguage('board:copilotSuggestions.bs-v1-carousel.prompt', undefined, `Turn our sharpest brainstorm insight into a 7-slide Carousel draft in Carousel Studio.`),
            iconKey: 'layers',
          },
          {
            id: 'bs-v1-cross',
            title: translateFromActiveLanguage('board:copilotSuggestions.bs-v1-cross.title', undefined, 'Steal from adjacent niches'),
            subtitle: translateFromActiveLanguage('board:copilotSuggestions.bs-v1-cross.subtitle', undefined, 'Fresh format cross-pollination'),
            prompt: translateFromActiveLanguage('board:copilotSuggestions.bs-v1-cross.prompt', { v1: nicheLabel, v2: safeBrand }, `Borrow 3 viral storytelling structures from cinema, sports, or architecture and adapt them to ${nicheLabel} for ${safeBrand}.`),
            iconKey: 'users',
          },
          {
            id: 'bs-v1-pain',
            title: translateFromActiveLanguage('board:copilotSuggestions.bs-v1-pain.title', undefined, 'Audience friction brainstorm'),
            subtitle: translateFromActiveLanguage('board:copilotSuggestions.bs-v1-pain.subtitle', undefined, 'What viewers actually struggle with'),
            prompt: translateFromActiveLanguage('board:copilotSuggestions.bs-v1-pain.prompt', { v1: nicheLabel }, `List 5 subtle frustrations my target audience feels in ${nicheLabel} and turn each into a punchy Reel title.`),
            iconKey: 'quote',
          },
          {
            id: 'bs-v1-studio',
            title: translateFromActiveLanguage('board:copilotSuggestions.bs-v1-studio.title', undefined, 'Queue concept -> Content Studio'),
            subtitle: translateFromActiveLanguage('board:copilotSuggestions.bs-v1-studio.subtitle', undefined, 'Caption + multi-platform ready'),
            prompt: translateFromActiveLanguage('board:copilotSuggestions.bs-v1-studio.prompt', { v1: safeBrand }, `Package our top brainstorm concept as a Content Studio post for ${safeBrand}.`),
            iconKey: 'grid',
          },
          {
            id: 'bs-v1-cal',
            title: translateFromActiveLanguage('board:copilotSuggestions.bs-v1-cal.title', undefined, 'Schedule brainstorm sprint'),
            subtitle: translateFromActiveLanguage('board:copilotSuggestions.bs-v1-cal.subtitle', undefined, 'Reserve shoot blocks'),
            prompt: translateFromActiveLanguage('board:copilotSuggestions.bs-v1-cal.prompt', undefined, `Schedule 2 filming blocks this week on my calendar from my top brainstormed ideas.`),
            iconKey: 'calendar',
          },
        ],
      ];
      return pools[variant % pools.length];
    }

    case 'home': {
      const pools: CopilotSuggestionCard[][] = [
        [
          {
            id: 'hq-priority',
            title: translateFromActiveLanguage('board:copilotSuggestions.hq-priority.title', undefined, 'What should I film today?'),
            subtitle: translateFromActiveLanguage('board:copilotSuggestions.hq-priority.subtitle', undefined, 'Highest-ROI shoot from HQ'),
            prompt: translateFromActiveLanguage('board:copilotSuggestions.hq-priority.prompt', undefined, `Look across my Today Planner calendar, pinned notes, and active scripts—tell me the single highest-ROI piece to film or finish today and why.`),
            iconKey: 'calendar',
          },
          {
            id: 'hq-week',
            title: translateFromActiveLanguage('board:copilotSuggestions.hq-week.title', undefined, 'Fill empty week slots cleanly'),
            subtitle: translateFromActiveLanguage('board:copilotSuggestions.hq-week.subtitle', undefined, '3 balanced uploads'),
            prompt: translateFromActiveLanguage('board:copilotSuggestions.hq-week.prompt', { v1: safeBrand, v2: nicheLabel }, `Inspect my upcoming week's calendar gaps and schedule 2 Instagram Reels + 1 Carousel tailored to ${safeBrand} (${nicheLabel}).`),
            iconKey: 'grid',
          },
          {
            id: 'hq-batch',
            title: translateFromActiveLanguage('board:copilotSuggestions.hq-batch.title', undefined, '2-hour shoot day plan'),
            subtitle: translateFromActiveLanguage('board:copilotSuggestions.hq-batch.subtitle', undefined, 'Film 3 pieces in 1 setup'),
            prompt: translateFromActiveLanguage('board:copilotSuggestions.hq-batch.prompt', undefined, `Organize my upcoming calendar tasks and draft scripts into a fast 2-hour filming batch plan.`),
            iconKey: 'film',
          },
          {
            id: 'hq-hooks',
            title: (hasViralDNA) ? (translateFromActiveLanguage('board:copilotSuggestions.hq-hooks.title_a', undefined, 'Remix my viral DNA')) : (translateFromActiveLanguage('board:copilotSuggestions.hq-hooks.title_b', undefined, 'Fix my #1 bottleneck')),
            subtitle: (hasViralDNA) ? (translateFromActiveLanguage('board:copilotSuggestions.hq-hooks.subtitle_a', undefined, 'Build on proven winners')) : (translateFromActiveLanguage('board:copilotSuggestions.hq-hooks.subtitle_b', { v1: bottleneck.slice(0, 28) }, `Focus: ${bottleneck.slice(0, 28)}`)),
            prompt: (hasViralDNA) ? (translateFromActiveLanguage('board:copilotSuggestions.hq-hooks.prompt_a', { v1: nicheLabel }, `Using my proven viral video learnings and ${nicheLabel}, give me 5 fresh 0-3s hooks for this week's uploads.`)) : (translateFromActiveLanguage('board:copilotSuggestions.hq-hooks.prompt_b', { v1: safeBrand, v2: bottleneck }, `Give me 5 high-contrast 0-3s hooks for ${safeBrand} built to solve ${bottleneck}.`)),
            iconKey: 'quote',
          },
          {
            id: 'hq-reels',
            title: translateFromActiveLanguage('board:copilotSuggestions.hq-reels.title', undefined, 'Scout fresh IG Reels today'),
            subtitle: translateFromActiveLanguage('board:copilotSuggestions.hq-reels.subtitle', { v1: nicheShort }, `Live in ${nicheShort}`),
            prompt: translateFromActiveLanguage('board:copilotSuggestions.hq-reels.prompt', { v1: nicheLabel }, `Find 4 live playable Instagram Reels in ${nicheLabel} to spark today's filming session.`),
            iconKey: 'trend',
          },
          {
            id: 'hq-studio',
            title: translateFromActiveLanguage('board:copilotSuggestions.hq-studio.title', undefined, 'Sync ready work -> Studio'),
            subtitle: translateFromActiveLanguage('board:copilotSuggestions.hq-studio.subtitle', undefined, 'Queue caption + CTA'),
            prompt: translateFromActiveLanguage('board:copilotSuggestions.hq-studio.prompt', undefined, `Turn my top priority note or script on Today HQ into a publish-ready Content Studio post.`),
            iconKey: 'layers',
          },
        ],
        [
          {
            id: 'hq-v1-resched',
            title: translateFromActiveLanguage('board:copilotSuggestions.hq-v1-resched.title', undefined, 'Rebalance overdue calendar'),
            subtitle: translateFromActiveLanguage('board:copilotSuggestions.hq-v1-resched.subtitle', undefined, 'Clean weekly flow'),
            prompt: translateFromActiveLanguage('board:copilotSuggestions.hq-v1-resched.prompt', undefined, `Check my unfinished calendar tasks and help me reschedule the key script cleanly into next Monday.`),
            iconKey: 'calendar',
          },
          {
            id: 'hq-v1-pulse',
            title: translateFromActiveLanguage('board:copilotSuggestions.hq-v1-pulse.title', undefined, 'Morning IG Pulse checkup'),
            subtitle: translateFromActiveLanguage('board:copilotSuggestions.hq-v1-pulse.subtitle', undefined, 'Views + hook tweaks'),
            prompt: translateFromActiveLanguage('board:copilotSuggestions.hq-v1-pulse.prompt', undefined, `Summarize what my workspace & IG metrics say should change in this week's content hooks.`),
            iconKey: 'trend',
          },
          {
            id: 'hq-v1-note',
            title: translateFromActiveLanguage('board:copilotSuggestions.hq-v1-note.title', undefined, 'Turn pinned Note -> Script'),
            subtitle: translateFromActiveLanguage('board:copilotSuggestions.hq-v1-note.subtitle', undefined, 'Move spark into production'),
            prompt: translateFromActiveLanguage('board:copilotSuggestions.hq-v1-note.prompt', undefined, `Pick my best pinned Idea Note and turn it into a 45-second script draft in Script Studio.`),
            iconKey: 'film',
          },
          {
            id: 'hq-v1-car',
            title: translateFromActiveLanguage('board:copilotSuggestions.hq-v1-car.title', undefined, 'Quick Carousel from HQ'),
            subtitle: translateFromActiveLanguage('board:copilotSuggestions.hq-v1-car.subtitle', undefined, '7-slide educational asset'),
            prompt: translateFromActiveLanguage('board:copilotSuggestions.hq-v1-car.prompt', { v1: safeBrand }, `Draft a 7-slide Instagram Carousel from my top active note or board theme for ${safeBrand}.`),
            iconKey: 'layers',
          },
          {
            id: 'hq-v1-vault',
            title: translateFromActiveLanguage('board:copilotSuggestions.hq-v1-vault.title', undefined, 'Save today’s best insight'),
            subtitle: translateFromActiveLanguage('board:copilotSuggestions.hq-v1-vault.subtitle', undefined, 'Archive to Swipe Vault'),
            prompt: translateFromActiveLanguage('board:copilotSuggestions.hq-v1-vault.prompt', undefined, `Generate 2 high-leverage hook templates for this week and store them in Swipe Vault.`),
            iconKey: 'grid',
          },
          {
            id: 'hq-v1-creators',
            title: translateFromActiveLanguage('board:copilotSuggestions.hq-v1-creators.title', undefined, 'Study 3 niche standouts'),
            subtitle: translateFromActiveLanguage('board:copilotSuggestions.hq-v1-creators.subtitle', undefined, 'Pacing & framing cues'),
            prompt: translateFromActiveLanguage('board:copilotSuggestions.hq-v1-creators.prompt', { v1: nicheLabel, v2: safeBrand }, `Share 3 storytelling techniques currently winning in ${nicheLabel} that ${safeBrand} can film solo today.`),
            iconKey: 'users',
          },
        ],
      ];
      return pools[variant % pools.length];
    }

    case 'carousel':
      return [
        {
          id: 'carsec-cover',
          title: translateFromActiveLanguage('board:copilotSuggestions.carsec-cover.title', undefined, '5 Slide-1 cover hooks'),
          subtitle: translateFromActiveLanguage('board:copilotSuggestions.carsec-cover.subtitle', undefined, 'Boost swipe-through rate'),
          prompt: translateFromActiveLanguage('board:copilotSuggestions.carsec-cover.prompt', { v1: safeBrand }, `Look at my active deck in Carousel Studio and write 5 sharper Slide-1 headlines for ${safeBrand}.`),
          iconKey: 'quote',
        },
        {
          id: 'carsec-new',
          title: translateFromActiveLanguage('board:copilotSuggestions.carsec-new.title', undefined, 'Create a 7-slide Carousel'),
          subtitle: translateFromActiveLanguage('board:copilotSuggestions.carsec-new.subtitle', { v1: nicheShort }, `Built for ${nicheShort}`),
          prompt: translateFromActiveLanguage('board:copilotSuggestions.carsec-new.prompt', { v1: safeBrand, v2: nicheLabel }, `Create and save a complete 7-slide Instagram Carousel draft for ${safeBrand} in ${nicheLabel} focused on saves & shares.`),
          iconKey: 'layers',
        },
        {
          id: 'carsec-reel',
          title: translateFromActiveLanguage('board:copilotSuggestions.carsec-reel.title', undefined, 'Adapt deck -> 45s Reel'),
          subtitle: translateFromActiveLanguage('board:copilotSuggestions.carsec-reel.subtitle', undefined, 'Cross-format script'),
          prompt: translateFromActiveLanguage('board:copilotSuggestions.carsec-reel.prompt', undefined, `Turn my current Carousel deck into a fast-paced 45-second Instagram Reel script in Script Studio.`),
          iconKey: 'film',
        },
        {
          id: 'carsec-caption',
          title: translateFromActiveLanguage('board:copilotSuggestions.carsec-caption.title', undefined, 'Caption + DM keyword CTA'),
          subtitle: translateFromActiveLanguage('board:copilotSuggestions.carsec-caption.subtitle', undefined, 'Publish-ready copy'),
          prompt: translateFromActiveLanguage('board:copilotSuggestions.carsec-caption.prompt', undefined, `Write a high-converting caption and pinned comment CTA for my active Carousel deck.`),
          iconKey: 'grid',
        },
        {
          id: 'carsec-vault',
          title: translateFromActiveLanguage('board:copilotSuggestions.carsec-vault.title', undefined, 'Save structure -> Swipe Vault'),
          subtitle: translateFromActiveLanguage('board:copilotSuggestions.carsec-vault.subtitle', undefined, 'Reusable deck blueprint'),
          prompt: translateFromActiveLanguage('board:copilotSuggestions.carsec-vault.prompt', undefined, `Archive the strongest slide-by-slide framework from my Carousels into Swipe Vault.`),
          iconKey: 'users',
        },
        {
          id: 'carsec-sched',
          title: translateFromActiveLanguage('board:copilotSuggestions.carsec-sched.title', undefined, 'Schedule Carousel upload'),
          subtitle: translateFromActiveLanguage('board:copilotSuggestions.carsec-sched.subtitle', undefined, 'Lock publish day'),
          prompt: translateFromActiveLanguage('board:copilotSuggestions.carsec-sched.prompt', undefined, `Schedule my active Carousel deck onto the optimal day this coming week.`),
          iconKey: 'calendar',
        },
      ];

    case 'storyboard':
    case 'scenes':
    case 'director':
      return [
        {
          id: 'prod-shots',
          title: translateFromActiveLanguage('board:copilotSuggestions.prod-shots.title', undefined, 'Shot-by-shot camera plan'),
          subtitle: translateFromActiveLanguage('board:copilotSuggestions.prod-shots.subtitle', undefined, 'Framing, focal length & light'),
          prompt: translateFromActiveLanguage('board:copilotSuggestions.prod-shots.prompt', { v1: activeViewLabel, v2: safeBrand }, `Look at my active ${activeViewLabel} setup and generate a crisp 6-shot vertical filming plan with lighting & movement cues for ${safeBrand}.`),
          iconKey: 'film',
        },
        {
          id: 'prod-open',
          title: translateFromActiveLanguage('board:copilotSuggestions.prod-open.title', undefined, 'Visual 0-3s Frame-1 direction'),
          subtitle: translateFromActiveLanguage('board:copilotSuggestions.prod-open.subtitle', undefined, 'Hook before speaking'),
          prompt: translateFromActiveLanguage('board:copilotSuggestions.prod-open.prompt', { v1: nicheLabel }, `Design 3 striking opening visual frames (camera movement + practical light + subject action) tailored to ${nicheLabel}.`),
          iconKey: 'quote',
        },
        {
          id: 'prod-broll',
          title: translateFromActiveLanguage('board:copilotSuggestions.prod-broll.title', undefined, 'Low-gear solo B-roll list'),
          subtitle: translateFromActiveLanguage('board:copilotSuggestions.prod-broll.subtitle', undefined, 'Fast solo shoot'),
          prompt: translateFromActiveLanguage('board:copilotSuggestions.prod-broll.prompt', { v1: safeBrand }, `Create a high-craft solo filming setup checklist requiring minimal gear for ${safeBrand}.`),
          iconKey: 'grid',
        },
        {
          id: 'prod-reels',
          title: translateFromActiveLanguage('board:copilotSuggestions.prod-reels.title', undefined, 'Find visual lighting IG Reels'),
          subtitle: translateFromActiveLanguage('board:copilotSuggestions.prod-reels.subtitle', undefined, 'Playable cinematography refs'),
          prompt: translateFromActiveLanguage('board:copilotSuggestions.prod-reels.prompt', { v1: nicheLabel }, `Find 4 live playable Instagram Reels demonstrating moody visual framing or crisp pacing in ${nicheLabel}.`),
          iconKey: 'trend',
        },
        {
          id: 'prod-script',
          title: translateFromActiveLanguage('board:copilotSuggestions.prod-script.title', undefined, 'Sync scenes -> Script Studio'),
          subtitle: translateFromActiveLanguage('board:copilotSuggestions.prod-script.subtitle', undefined, 'Lock spoken beats'),
          prompt: translateFromActiveLanguage('board:copilotSuggestions.prod-script.prompt', undefined, `Turn my current scene & shot plan into a matched voiceover/spoken script draft in Script Studio.`),
          iconKey: 'layers',
        },
        {
          id: 'prod-cal',
          title: translateFromActiveLanguage('board:copilotSuggestions.prod-cal.title', undefined, 'Book shoot block on Calendar'),
          subtitle: translateFromActiveLanguage('board:copilotSuggestions.prod-cal.subtitle', undefined, 'Lock location & prep'),
          prompt: translateFromActiveLanguage('board:copilotSuggestions.prod-cal.prompt', undefined, `Schedule a dedicated shoot block on my calendar with location & gear reminders.`),
          iconKey: 'calendar',
        },
      ];

    case 'sound':
      return [
        {
          id: 'snd-pacing',
          title: translateFromActiveLanguage('board:copilotSuggestions.snd-pacing.title', undefined, 'Music tempo & cut timing'),
          subtitle: translateFromActiveLanguage('board:copilotSuggestions.snd-pacing.subtitle', undefined, 'Sync edits to beats'),
          prompt: translateFromActiveLanguage('board:copilotSuggestions.snd-pacing.prompt', { v1: safeBrand, v2: nicheLabel }, `Recommend music BPM ranges, ambient textures, and SFX transitions tailored to ${safeBrand}'s ${nicheLabel} style.`),
          iconKey: 'trend',
        },
        {
          id: 'snd-silence',
          title: translateFromActiveLanguage('board:copilotSuggestions.snd-silence.title', undefined, 'Pattern-interrupt audio cues'),
          subtitle: translateFromActiveLanguage('board:copilotSuggestions.snd-silence.subtitle', undefined, 'Hook via sound drop'),
          prompt: translateFromActiveLanguage('board:copilotSuggestions.snd-silence.prompt', undefined, `Give me 5 audio transition tricks (risers, silence drops, room tone switches) for the first 3 seconds of a Reel.`),
          iconKey: 'quote',
        },
        {
          id: 'snd-card',
          title: translateFromActiveLanguage('board:copilotSuggestions.snd-card.title', undefined, 'Save audio ref -> Board card'),
          subtitle: translateFromActiveLanguage('board:copilotSuggestions.snd-card.subtitle', undefined, 'Add to Inspiration group'),
          prompt: translateFromActiveLanguage('board:copilotSuggestions.snd-card.prompt', undefined, `Create a sonic inspiration card summarizing sound & music cues for my active Strategy Board.`),
          iconKey: 'grid',
        },
        {
          id: 'snd-script',
          title: translateFromActiveLanguage('board:copilotSuggestions.snd-script.title', undefined, 'Add SFX cues -> Script'),
          subtitle: translateFromActiveLanguage('board:copilotSuggestions.snd-script.subtitle', undefined, 'Teleprompter rhythm'),
          prompt: translateFromActiveLanguage('board:copilotSuggestions.snd-script.prompt', undefined, `Annotate my latest script with exact [SFX] and music swell cues to sharpen retention.`),
          iconKey: 'film',
        },
        {
          id: 'snd-reels',
          title: translateFromActiveLanguage('board:copilotSuggestions.snd-reels.title', undefined, 'Scout sound-driven IG Reels'),
          subtitle: translateFromActiveLanguage('board:copilotSuggestions.snd-reels.subtitle', undefined, 'Study audio-led pacing'),
          prompt: translateFromActiveLanguage('board:copilotSuggestions.snd-reels.prompt', { v1: nicheLabel }, `Find 4 playable Instagram Reels in ${nicheLabel} that use sound design exceptionally well.`),
          iconKey: 'layers',
        },
        {
          id: 'snd-vault',
          title: translateFromActiveLanguage('board:copilotSuggestions.snd-vault.title', undefined, 'Archive sound guide -> Vault'),
          subtitle: translateFromActiveLanguage('board:copilotSuggestions.snd-vault.subtitle', undefined, 'Reusable audio recipe'),
          prompt: translateFromActiveLanguage('board:copilotSuggestions.snd-vault.prompt', { v1: safeBrand }, `Save a clean sound design checklist for ${safeBrand} into my Swipe Vault.`),
          iconKey: 'users',
        },
      ];

    case 'analyzer':
    case 'library':
    default:
      break;
  }

  // Fallback variant-aware pool (still deeply adapted to activeViewLabel & creatorProfile)
  if (variant === 1) {
    return [
      {
        id: 'v1-hooks',
        title: translateFromActiveLanguage('board:copilotSuggestions.v1-hooks.title', undefined, 'Audit 5 fresh cold opens'),
        subtitle: translateFromActiveLanguage('board:copilotSuggestions.v1-hooks.subtitle', undefined, '0-3s scroll stoppers'),
        prompt: translateFromActiveLanguage('board:copilotSuggestions.v1-hooks.prompt', { v1: safeBrand, v2: nicheLabel, v3: activeViewLabel }, `Write 5 high-contrast 0-3s cold opens for ${safeBrand} (${nicheLabel}) specifically built for ${activeViewLabel}.`),
        iconKey: 'quote',
      },
      {
        id: 'v1-story',
        title: translateFromActiveLanguage('board:copilotSuggestions.v1-story.title', undefined, 'Build 3-part mini-series'),
        subtitle: translateFromActiveLanguage('board:copilotSuggestions.v1-story.subtitle', undefined, 'Multi-episode retention arc'),
        prompt: translateFromActiveLanguage('board:copilotSuggestions.v1-story.prompt', { v1: safeBrand, v2: nicheLabel }, `Design a 3-episode Instagram Reels mini-series for ${safeBrand} in ${nicheLabel} where every ending bridges into the next upload.`),
        iconKey: 'layers',
      },
      {
        id: 'v1-broll',
        title: translateFromActiveLanguage('board:copilotSuggestions.v1-broll.title', undefined, 'Shot list + lighting plan'),
        subtitle: translateFromActiveLanguage('board:copilotSuggestions.v1-broll.subtitle', undefined, 'Fast solo shoot guide'),
        prompt: translateFromActiveLanguage('board:copilotSuggestions.v1-broll.prompt', { v1: nicheLabel }, `Create a high-craft solo filming checklist (camera angles, key light, B-roll hits) for my next ${nicheLabel} Reel.`),
        iconKey: 'film',
      },
      {
        id: 'v1-live',
        title: translateFromActiveLanguage('board:copilotSuggestions.v1-live.title', undefined, 'Scout trending visual hooks'),
        subtitle: translateFromActiveLanguage('board:copilotSuggestions.v1-live.subtitle', { v1: nicheShort }, `Live in ${nicheShort}`),
        prompt: translateFromActiveLanguage('board:copilotSuggestions.v1-live.prompt', { v1: nicheLabel, v2: safeBrand }, `Find 4 live playable Reels in ${nicheLabel} using striking Frame-1 visual hooks that ${safeBrand} can adapt.`),
        iconKey: 'trend',
      },
      {
        id: 'v1-vault',
        title: translateFromActiveLanguage('board:copilotSuggestions.v1-vault.title', undefined, 'Generate 2 Swipe Vault items'),
        subtitle: translateFromActiveLanguage('board:copilotSuggestions.v1-vault.subtitle', undefined, 'Save fresh niche refs'),
        prompt: translateFromActiveLanguage('board:copilotSuggestions.v1-vault.prompt', { v1: nicheLabel }, `Generate 2 high-retention hook/format breakdowns for ${nicheLabel} and save them into my Swipe Vault.`),
        iconKey: 'grid',
      },
      {
        id: 'v1-batch',
        title: translateFromActiveLanguage('board:copilotSuggestions.v1-batch.title', undefined, '2-hour batch shoot plan'),
        subtitle: translateFromActiveLanguage('board:copilotSuggestions.v1-batch.subtitle', undefined, 'Record 4 pieces at once'),
        prompt: translateFromActiveLanguage('board:copilotSuggestions.v1-batch.prompt', { v1: safeBrand }, `Create a 2-hour studio batch-shooting schedule to produce 3 Reels and 1 Carousel for ${safeBrand} this week.`),
        iconKey: 'calendar',
      },
    ];
  }

  if (variant === 2) {
    return [
      {
        id: 'v2-contrarian',
        title: translateFromActiveLanguage('board:copilotSuggestions.v2-contrarian.title', undefined, 'Contrarian myth-buster'),
        subtitle: translateFromActiveLanguage('board:copilotSuggestions.v2-contrarian.subtitle', undefined, 'Challenge crowded advice'),
        prompt: translateFromActiveLanguage('board:copilotSuggestions.v2-contrarian.prompt', { v1: safeBrand, v2: nicheLabel }, `Give me 4 contrarian myth-busting Reel concepts for ${safeBrand} in ${nicheLabel} that spark thoughtful comments.`),
        iconKey: 'quote',
      },
      {
        id: 'v2-sound',
        title: translateFromActiveLanguage('board:copilotSuggestions.v2-sound.title', undefined, 'Sound design & pacing mix'),
        subtitle: translateFromActiveLanguage('board:copilotSuggestions.v2-sound.subtitle', undefined, 'Rhythm every 2.5 seconds'),
        prompt: translateFromActiveLanguage('board:copilotSuggestions.v2-sound.prompt', { v1: safeBrand }, `Design a pacing and sound-cue blueprint (SFX, music drops, silence beats) for a 20-second cinematic Reel for ${safeBrand}.`),
        iconKey: 'film',
      },
      {
        id: 'v2-cta',
        title: translateFromActiveLanguage('board:copilotSuggestions.v2-cta.title', undefined, 'DM & follower triggers'),
        subtitle: translateFromActiveLanguage('board:copilotSuggestions.v2-cta.subtitle', undefined, 'Convert views to loyal fans'),
        prompt: translateFromActiveLanguage('board:copilotSuggestions.v2-cta.prompt', { v1: safeBrand, v2: nicheLabel }, `Write 5 natural end-of-video CTAs and pinned comments for ${safeBrand} (${nicheLabel}) that earn saves and follows without sounding salesy.`),
        iconKey: 'users',
      },
      {
        id: 'v2-board',
        title: translateFromActiveLanguage('board:copilotSuggestions.v2-board.title', { v1: activeViewLabel }, `Synthesize ${activeViewLabel}`),
        subtitle: translateFromActiveLanguage('board:copilotSuggestions.v2-board.subtitle', undefined, 'Connect cards into 1 plan'),
        prompt: translateFromActiveLanguage('board:copilotSuggestions.v2-board.prompt', { v1: activeViewLabel, v2: safeBrand }, `Analyze everything in my active ${activeViewLabel} workspace for ${safeBrand}, then recommend the highest-conviction shoot today.`),
        iconKey: 'grid',
      },
      {
        id: 'v2-repurpose',
        title: translateFromActiveLanguage('board:copilotSuggestions.v2-repurpose.title', undefined, '1 Hero Shoot -> Studio Batch'),
        subtitle: translateFromActiveLanguage('board:copilotSuggestions.v2-repurpose.subtitle', undefined, 'Create Content Studio posts'),
        prompt: translateFromActiveLanguage('board:copilotSuggestions.v2-repurpose.prompt', { v1: safeBrand, v2: nicheLabel }, `Show how ${safeBrand} can turn 1 core ${nicheLabel} filming session into 2 ready Content Studio posts and save them.`),
        iconKey: 'layers',
      },
      {
        id: 'v2-trends',
        title: translateFromActiveLanguage('board:copilotSuggestions.v2-trends.title', undefined, 'Study breakout Reels live'),
        subtitle: translateFromActiveLanguage('board:copilotSuggestions.v2-trends.subtitle', undefined, 'Current format winners'),
        prompt: translateFromActiveLanguage('board:copilotSuggestions.v2-trends.prompt', { v1: nicheLabel }, `Search live for top-performing short-form storytelling examples in ${nicheLabel} and explain why they hold attention.`),
        iconKey: 'trend',
      },
    ];
  }

  return [
    {
      id: 'def-board',
      title: translateFromActiveLanguage('board:copilotSuggestions.def-board.title', { v1: activeViewLabel }, `What's in ${activeViewLabel}?`),
      subtitle: translateFromActiveLanguage('board:copilotSuggestions.def-board.subtitle', undefined, 'Quick strategic read'),
      prompt: translateFromActiveLanguage('board:copilotSuggestions.def-board.prompt', { v1: activeViewLabel, v2: safeBrand, v3: nicheLabel }, `Give me a quick strategic read of my current ${activeViewLabel} workspace for ${safeBrand} (${nicheLabel}) and tell me the #1 piece to create next.`),
      iconKey: 'grid',
    },
    {
      id: 'def-hook',
      title: (hasViralDNA) ? (translateFromActiveLanguage('board:copilotSuggestions.def-hook.title_a', undefined, 'Remix my viral DNA')) : (translateFromActiveLanguage('board:copilotSuggestions.def-hook.title_b', undefined, 'Fix my #1 bottleneck')),
      subtitle: (hasViralDNA) ? (translateFromActiveLanguage('board:copilotSuggestions.def-hook.subtitle_a', undefined, 'Build on proven winners')) : (translateFromActiveLanguage('board:copilotSuggestions.def-hook.subtitle_b', { v1: bottleneck.slice(0, 28) }, `Focus: ${bottleneck.slice(0, 28)}`)),
      prompt: (hasViralDNA) ? (translateFromActiveLanguage('board:copilotSuggestions.def-hook.prompt_a', { v1: nicheLabel, v2: safeBrand }, `Using my proven viral video learnings and ${nicheLabel} positioning, give me 5 fresh 0-3s hooks that build on what already worked for ${safeBrand}.`)) : (translateFromActiveLanguage('board:copilotSuggestions.def-hook.prompt_b', { v1: safeBrand, v2: nicheLabel, v3: bottleneck }, `Look across my active ${safeBrand} workspace (${nicheLabel}) and give me 5 strong 0-3s hooks built specifically to overcome ${bottleneck}.`)),
      iconKey: 'quote',
    },
    {
      id: 'def-breakout',
      title: translateFromActiveLanguage('board:copilotSuggestions.def-breakout.title', undefined, 'Find breakout IG Reels'),
      subtitle: translateFromActiveLanguage('board:copilotSuggestions.def-breakout.subtitle', { v1: nicheShort }, `Live ${nicheShort} refs`),
      prompt: translateFromActiveLanguage('board:copilotSuggestions.def-breakout.prompt', { v1: safeBrand, v2: nicheLabel }, `Find 4 live playable Instagram Reels for ${safeBrand} focused on ${nicheLabel} and high-retention creator formats.`),
      iconKey: 'trend',
    },
    {
      id: 'def-creators',
      title: translateFromActiveLanguage('board:copilotSuggestions.def-creators.title', undefined, 'Formats to study next'),
      subtitle: translateFromActiveLanguage('board:copilotSuggestions.def-creators.subtitle', { v1: nicheShort }, `Winning in ${nicheShort}`),
      prompt: translateFromActiveLanguage('board:copilotSuggestions.def-creators.prompt', { v1: safeBrand, v2: nicheLabel }, `Recommend 5 repeatable short-form storytelling frameworks and pacing structures ${safeBrand} should test in ${nicheLabel}.`),
      iconKey: 'users',
    },
    {
      id: 'def-reel',
      title: translateFromActiveLanguage('board:copilotSuggestions.def-reel.title', undefined, 'Draft a 45s Reel script'),
      subtitle: translateFromActiveLanguage('board:copilotSuggestions.def-reel.subtitle', undefined, 'In your Brand Voice DNA'),
      prompt: translateFromActiveLanguage('board:copilotSuggestions.def-reel.prompt', { v1: safeBrand, v2: nicheLabel }, `Write a high-retention 45-second Instagram Reel script for ${safeBrand} (${nicheLabel}) tailored to my active growth goal and voice DNA.`),
      iconKey: 'film',
    },
    {
      id: 'def-week',
      title: translateFromActiveLanguage('board:copilotSuggestions.def-week.title', undefined, 'Plan this week’s uploads'),
      subtitle: translateFromActiveLanguage('board:copilotSuggestions.def-week.subtitle', undefined, 'Reels + Carousel cadence'),
      prompt: translateFromActiveLanguage('board:copilotSuggestions.def-week.prompt', { v1: safeBrand, v2: nicheLabel }, `Build a tight 3-post weekly upload plan (2 Instagram Reels + 1 Carousel) for ${safeBrand} (${nicheLabel}) using my active studio assets.`),
      iconKey: 'calendar',
    },
  ];
}
