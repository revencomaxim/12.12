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
        label: '🔎 Scout Trending Reels',
        prompt: 'Find 4 live playable viral Instagram Reels with striking visual hooks right now and break down their pacing.',
        testId: 'mr-copilot-cmd-section-primary',
      },
      {
        id: 'qc-disc-hooks',
        label: '⚡ Viral 0-3s Hook Patterns',
        prompt: 'Break down the top 5 visual and spoken 0-3s hook formulas winning on Reels and TikTok right now.',
      },
      {
        id: 'qc-disc-edits',
        label: '🎞️ Breakout Edit Styles',
        prompt: 'What short-form editing rhythms, sound cues, and B-roll transitions are driving high retention right now?',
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
          label: '✨ Generate 3 Vault Swipes',
          prompt: `Generate 3 high-retention Swipe Vault hooks/formats tailored to ${safeBrand}'s niche and save them straight into my Swipe Vault.`,
          testId: 'mr-copilot-cmd-section-primary',
        },
        {
          id: 'qc-vault-board',
          label: '🧩 Turn Vault into Board',
          prompt: `Synthesize my best Swipe Vault entries into a new campaign Strategy Board for ${safeBrand}.`,
        },
      ];
    case 'studio':
      return [
        {
          id: 'qc-studio-batch',
          label: '🎬 Create 3 Studio Posts',
          prompt: `Draft 3 ready-to-publish Content Studio posts (hook, script beats, caption & CTA) for ${safeBrand} and add them to Content Studio.`,
          testId: 'mr-copilot-cmd-section-primary',
        },
        {
          id: 'qc-studio-sched',
          label: '📅 Schedule Ready Batch',
          prompt: `Schedule my ready Content Studio posts across this coming week with clear titles and time slots.`,
        },
      ];
    case 'templates':
      return [
        {
          id: 'qc-tpl-new',
          label: '📐 Build Custom Template',
          prompt: `Design and save a reusable Strategy Board template specifically tailored to ${safeBrand}'s signature workflow.`,
          testId: 'mr-copilot-cmd-section-primary',
        },
        {
          id: 'qc-tpl-pick',
          label: '⚡ Recommend Best Template',
          prompt: `Recommend the single highest-ROI board template for my current goal and outline what cards to put in it.`,
        },
      ];
    case 'brands':
      return [
        {
          id: 'qc-brand-dna',
          label: '🧬 Sharpen Voice DNA',
          prompt: `Audit ${safeBrand}'s Brand Voice DNA, signature phrases, and avoid-rules—highlight what makes our voice unmistakable.`,
          testId: 'mr-copilot-cmd-section-primary',
        },
        {
          id: 'qc-brand-new',
          label: '🏷️ Spin Sub-Brand Persona',
          prompt: `Create a complementary sub-brand / series persona profile in Brands & Voice DNA for a new content pillar.`,
        },
      ];
    case 'videos':
      return [
        {
          id: 'qc-vid-scout',
          label: '🔎 Scout 2K+ View Reels',
          prompt: `Find 4 real playable Instagram Reels performing well in ${safeBrand}'s niche and save the best 2 directly into my Swipe Vault.`,
          testId: 'mr-copilot-cmd-section-primary',
        },
        {
          id: 'qc-vid-remix',
          label: '🎥 Remix Top Video',
          prompt: selectedContext
            ? `Remix "${selectedContext.title}" into an original 45s script in ${safeBrand}'s voice.`
            : `Pick the strongest hook structure from Video Radar and draft an original 45s script for ${safeBrand}.`,
        },
      ];
    case 'ig-pulse':
      return [
        {
          id: 'qc-ig-audit',
          label: '📊 Diagnose Reel Views',
          prompt: `Compare my tracked Instagram Reels performance (including verified view counts) and pinpoint the winning pattern to double down on.`,
          testId: 'mr-copilot-cmd-section-primary',
        },
        {
          id: 'qc-ig-hooks',
          label: '🔥 3 Recovery Hooks',
          prompt: `Write 3 high-retention recovery hooks based on my latest IG Pulse metrics and save them as board ideas.`,
        },
      ];
    case 'script-editor':
    case 'script-overview':
    case 'script-pipeline':
      return [
        {
          id: 'qc-scr-hook',
          label: '⚡ 3 Stronger Cold Opens',
          prompt: selectedContext
            ? `Rewrite the 0-3s cold open of "${selectedContext.title}" with 3 sharper spoken + visual hooks.`
            : `Look at my active script in Script Studio and write 3 sharper 0-3s spoken + visual hooks.`,
          testId: 'mr-copilot-cmd-section-primary',
        },
        {
          id: 'qc-scr-nextmon',
          label: '📅 Move to Next Monday',
          prompt: selectedContext
            ? `For the next Monday, move "${selectedContext.title}" into next Monday on my calendar.`
            : 'For the next Monday, move my latest script into next Monday on my calendar.',
          testId: 'mr-copilot-cmd-next-monday',
        },
      ];
    case 'notes':
      return [
        {
          id: 'qc-notes-promote',
          label: '🎞️ Note → Script Draft',
          prompt: selectedContext
            ? `Turn my note "${selectedContext.title}" into a full beat-by-beat Reel script draft.`
            : `Pick my strongest pinned Idea Note and promote it into a complete Reel script draft.`,
          testId: 'mr-copilot-cmd-section-primary',
        },
        {
          id: 'qc-notes-sprint',
          label: '🗂️ Cluster Weekly Themes',
          prompt: `Group my scattered Idea Notes into 3 sharp weekly content pillars with hashtags.`,
        },
      ];
    case 'brainstorm':
      return [
        {
          id: 'qc-bs-save',
          label: '⚡ Brainstorm & Save',
          prompt: `Brainstorm 3 contrarian, high-retention video angles for ${safeBrand} and save them cleanly into my workspace.`,
          testId: 'mr-copilot-cmd-brainstorm',
        },
        {
          id: 'qc-bs-vault',
          label: '🗃️ Save Best Angle to Vault',
          prompt: `Take our strongest brainstormed angle right now and archive its hook + format into my Swipe Vault.`,
        },
      ];
    case 'boards':
      return [
        {
          id: 'qc-boards-new',
          label: '+ New Campaign Board',
          prompt: `Create a brand-new Strategy Board for ${safeBrand}'s next campaign with Inspiration and Execution cards.`,
          testId: 'mr-copilot-cmd-section-primary',
        },
        {
          id: 'qc-boards-synth',
          label: 'Synthesize All Boards',
          prompt: `Read across all my Strategy Boards and recommend the highest-upside campaign to film this week.`,
        },
      ];
    case 'prompts':
      return [
        {
          id: 'qc-prompts-gen',
          label: '+ Craft 3 /Slash Prompts',
          prompt: `Design 3 reusable /slash prompt workflows tailored specifically to ${safeBrand}'s content pipeline.`,
          testId: 'mr-copilot-cmd-section-primary',
        },
        {
          id: 'qc-prompts-skill',
          label: 'Train Specialist Skill',
          prompt: `Activate and train a custom Specialist Skill tailored to ${safeBrand}'s hooks and pacing.`,
        },
      ];
    case 'home':
      return [
        {
          id: 'qc-hq-today',
          label: 'Top Shoot for Today',
          prompt: `Look across my Today HQ calendar, pinned notes, and active scripts—tell me the #1 piece to shoot today.`,
          testId: 'mr-copilot-cmd-section-primary',
        },
        {
          id: 'qc-hq-fill',
          label: 'Fill Empty Week Slots',
          prompt: `Inspect my upcoming week's calendar gaps and schedule 2 Reels + 1 Carousel for ${safeBrand}.`,
        },
      ];
    case 'carousel':
      return [
        {
          id: 'qc-car-new',
          label: '+ Build 7-Slide Deck',
          prompt: `Create and save a complete 7-slide Instagram Carousel draft for ${safeBrand} optimized for saves.`,
          testId: 'mr-copilot-cmd-section-primary',
        },
        {
          id: 'qc-car-hooks',
          label: '5 Slide-1 Headlines',
          prompt: `Write 5 scroll-stopping Slide-1 cover headlines for my active Carousel deck.`,
        },
      ];
    case 'storyboard':
    case 'scenes':
    case 'director':
      return [
        {
          id: 'qc-prod-shots',
          label: '6-Shot Vertical Plan',
          prompt: `Build a crisp 6-shot vertical filming plan (framing, lighting, movement) for my active production.`,
          testId: 'mr-copilot-cmd-section-primary',
        },
        {
          id: 'qc-prod-script',
          label: 'Sync Plan -> Script',
          prompt: `Turn my active shot plan into a matched spoken script draft in Script Studio.`,
        },
      ];
    case 'sound':
      return [
        {
          id: 'qc-snd-cues',
          label: 'SFX & Pacing Markers',
          prompt: `Annotate my active script with exact [SFX], silence drops, and music tempo cues.`,
          testId: 'mr-copilot-cmd-section-primary',
        },
        {
          id: 'qc-snd-vault',
          label: 'Save Audio Recipe -> Vault',
          prompt: `Save a reusable sound design & transition checklist for ${safeBrand} into Swipe Vault.`,
        },
      ];
    case 'analyzer':
      return [
        {
          id: 'qc-an-vault',
          label: 'Archive Breakdown -> Vault',
          prompt: `Turn my latest video/script breakdown insights into a reusable hook entry in Swipe Vault.`,
          testId: 'mr-copilot-cmd-section-primary',
        },
        {
          id: 'qc-an-script',
          label: 'Apply Learnings -> Script',
          prompt: `Draft a brand-new 45-second Reel script applying my latest saved script learnings.`,
        },
      ];
    case 'library':
      return [
        {
          id: 'qc-lib-audit',
          label: 'Rank Ready-to-Film Assets',
          prompt: `Review my Library Vault & Pipeline and tell me the top 2 assets closest to publish-ready.`,
          testId: 'mr-copilot-cmd-section-primary',
        },
        {
          id: 'qc-lib-studio',
          label: 'Send Winner -> Studio',
          prompt: `Take my strongest saved Library script and create a publish-ready Content Studio post.`,
        },
      ];
    default:
      return [
        {
          id: 'qc-wire-all',
          label: 'Wire All Board Groups',
          prompt: 'Wire all groups and cards on my active Strategy Board into YouTuMax AI Agent and summarize how they connect.',
          testId: 'mr-copilot-cmd-wire-all',
        },
        {
          id: 'qc-next-monday',
          label: 'Move to Next Monday',
          prompt: selectedContext
            ? `For the next Monday, move "${selectedContext.title}" into next Monday on my calendar.`
            : 'For the next Monday, move my latest script into next Monday on my calendar.',
          testId: 'mr-copilot-cmd-next-monday',
        },
        {
          id: 'qc-brainstorm',
          label: 'Brainstorm & Save',
          prompt: `Brainstorm 3 high-retention video ideas for ${safeBrand} based on my wired board & notes and save them.`,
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
          title: 'Trending IG Reels edit styles',
          subtitle: 'Live playable visual examples',
          prompt: 'Find 4 live playable Instagram Reels with trending visual editing styles and break down their pacing.',
          iconKey: 'trend',
        },
        {
          id: 'disc-hooks-03',
          title: '5 viral 0-3s hook formulas',
          subtitle: 'Visual + spoken pattern breaks',
          prompt: 'Show 5 high-retention 0-3s hook formulas working across short-form video right now with spoken examples.',
          iconKey: 'quote',
        },
        {
          id: 'disc-tiktok-formats',
          title: 'Breakout TikTok story formats',
          subtitle: 'Live viral format research',
          prompt: 'Find 4 live playable TikTok videos using standout storytelling structures and explain why viewers finish them.',
          iconKey: 'film',
        },
        {
          id: 'disc-motion-broll',
          title: 'Cinematic B-roll & match cuts',
          subtitle: 'High-craft visual pacing',
          prompt: 'Break down how viral short-form creators use match cuts, speed ramps, and lighting shifts to hold attention.',
          iconKey: 'layers',
        },
        {
          id: 'disc-creators-study',
          title: 'Standout visual storytellers',
          subtitle: 'Fresh format benchmarks',
          prompt: 'What emerging short-form storytelling signatures are gaining traction without clickbait right now?',
          iconKey: 'users',
        },
        {
          id: 'disc-carousel-trends',
          title: 'High-save carousel templates',
          subtitle: 'Clean slide-by-slide pacing',
          prompt: 'Break down 3 clean Instagram Carousel storytelling structures driving high saves and shares right now.',
          iconKey: 'grid',
        },
      ],
      [
        {
          id: 'disc-v1-audio',
          title: 'Audio-led hook transitions',
          subtitle: 'Sound design & silence drops',
          prompt: 'Analyze how viral Reels use silence drops, foley hits, and beat switches in the first 3 seconds.',
          iconKey: 'trend',
        },
        {
          id: 'disc-v1-ytshorts',
          title: 'Scout breakout YouTube Shorts',
          subtitle: 'Live retention benchmarks',
          prompt: 'Find 4 live playable YouTube Shorts with strong narrative payoff and break down their arc.',
          iconKey: 'film',
        },
        {
          id: 'disc-v1-framing',
          title: 'Frame-1 curiosity overlays',
          subtitle: 'Silent scroller stoppers',
          prompt: 'Give 6 crisp <=6-word Frame-1 on-screen text formulas that stop silent mobile scrollers.',
          iconKey: 'quote',
        },
        {
          id: 'disc-v1-docu',
          title: 'Mini-doc 30s pacing map',
          subtitle: 'Hook -> tension -> reveal',
          prompt: 'Map a high-retention 30-second mini-documentary cut structure with exact beat timings.',
          iconKey: 'layers',
        },
        {
          id: 'disc-v1-cross',
          title: 'Cross-niche viral mechanics',
          subtitle: 'Architecture, food & sport',
          prompt: 'Extract 3 visual storytelling mechanics from cinema or sports edits that work in any creator niche.',
          iconKey: 'users',
        },
        {
          id: 'disc-v1-loop',
          title: 'Seamless ending loop tricks',
          subtitle: 'Boost replay rate cleanly',
          prompt: 'Show 4 clean audio-visual loop techniques that increase replay rate without feeling gimmicky.',
          iconKey: 'grid',
        },
      ],
      [
        {
          id: 'disc-v2-contrarian',
          title: 'Contrarian opener blueprints',
          subtitle: 'Stand out in crowded feeds',
          prompt: 'Break down 5 contrarian opening lines that challenge conventional advice without sounding clickbaity.',
          iconKey: 'quote',
        },
        {
          id: 'disc-v2-gym-broll',
          title: 'Scout cinematic solo B-roll',
          subtitle: 'Live playable visual refs',
          prompt: 'Find 4 live playable Instagram Reels showcasing clean solo filmmaking B-roll and dynamic camera movement.',
          iconKey: 'trend',
        },
        {
          id: 'disc-v2-aroll',
          title: 'A-roll vs B-roll cut ratios',
          subtitle: 'Optimal retention rhythm',
          prompt: 'Compare 60/40 vs rapid-cut B-roll ratios in 25-second educational Reels and when each wins.',
          iconKey: 'film',
        },
        {
          id: 'disc-v2-series',
          title: 'Episodic series hooks',
          subtitle: 'Build bingeable arcs',
          prompt: 'Break down how top short-form creators structure episodic series so viewers subscribe for Part 2.',
          iconKey: 'layers',
        },
        {
          id: 'disc-v2-cta',
          title: 'Zero-cringe save triggers',
          subtitle: 'Natural ending payoffs',
          prompt: 'Share 4 subtle end-of-video payoff lines that earn saves and shares organically.',
          iconKey: 'users',
        },
        {
          id: 'disc-v2-lighting',
          title: 'Moody practical light setups',
          subtitle: 'High-contrast frame craft',
          prompt: 'Compare 3 minimal practical lighting setups that make talking-head Reels look cinematic immediately.',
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
          title: 'Archive hook into Swipe Vault',
          subtitle: 'Save structured breakdown',
          prompt: `Analyze "${selectedContext.title}" and save its hook formula, visual cadence, and remake notes directly into my Swipe Vault.`,
          iconKey: 'layers',
        },
        {
          id: 'vid-v1-studio',
          title: 'Create Content Studio post',
          subtitle: 'Ready-to-ship remake',
          prompt: `Turn "${selectedContext.title}" into an original Content Studio post (hook + caption + CTA) for ${safeBrand} and save it in Content Studio.`,
          iconKey: 'film',
        },
        {
          id: 'vid-v1-shots',
          title: 'Shot-by-shot camera breakdown',
          subtitle: 'Lighting & pacing rhythm',
          prompt: `Map every camera angle, cut timing, and visual transition in "${selectedContext.title}" so ${safeBrand} can film a remake cleanly.`,
          iconKey: 'grid',
        },
        {
          id: 'vid-v1-series',
          title: 'Spin into 3-episode series',
          subtitle: 'Part 1, 2 & 3 concepts',
          prompt: `Expand the premise of "${selectedContext.title}" into a 3-part Reels mini-series for ${nicheLabel}.`,
          iconKey: 'calendar',
        },
        {
          id: 'vid-v1-contrarian',
          title: 'Flip into contrarian take',
          subtitle: 'Challenge common advice',
          prompt: `Give me 3 contrarian counter-arguments or plot-twist opens inspired by "${selectedContext.title}" for ${safeBrand}.`,
          iconKey: 'quote',
        },
        {
          id: 'vid-v1-sound',
          title: 'Audio & cut-hit timing',
          subtitle: 'Music & SFX pacing plan',
          prompt: `Break down what music tempo, ambient room tone, and SFX hits would elevate a ${safeBrand} remake of "${selectedContext.title}".`,
          iconKey: 'trend',
        },
      ];
    }
    if (variant === 2) {
      return [
        {
          id: 'vid-v2-board',
          title: 'Drop teardown card to Board',
          subtitle: 'Add to Inspiration group',
          prompt: `Create a structured Strategy Board inspiration card summarizing the retention triggers of "${selectedContext.title}" inside my Inspiration group.`,
          iconKey: 'grid',
        },
        {
          id: 'vid-v2-coldopen',
          title: 'Write 5 Frame-1 overlays',
          subtitle: 'Stop silent scrollers',
          prompt: `Write 5 punchy <=7-word Frame-1 screen text overlays for a ${safeBrand} remake of "${selectedContext.title}".`,
          iconKey: 'quote',
        },
        {
          id: 'vid-v2-cta',
          title: 'Save-trigger caption & CTA',
          subtitle: 'Turn views to follows',
          prompt: `Write a high-save Instagram caption + pinned comment for a remake of "${selectedContext.title}" in ${nicheLabel}.`,
          iconKey: 'users',
        },
        {
          id: 'vid-v2-live',
          title: 'Scout 4 higher-tension Reels',
          subtitle: `Live in ${nicheShort}`,
          prompt: `Find 4 live playable Reels in ${nicheLabel} that combine "${selectedContext.title}" energy with stronger 0-3s visual proof.`,
          iconKey: 'trend',
        },
        {
          id: 'vid-v2-script',
          title: '20-sec ultra-tight remake',
          subtitle: 'Zero-fluff spoken beats',
          prompt: `Draft an ultra-tight 20-second Reel script inspired by "${selectedContext.title}" tailored to ${safeBrand}.`,
          iconKey: 'film',
        },
        {
          id: 'vid-v2-car',
          title: '6-slide educational deck',
          subtitle: 'Carousel adaptation',
          prompt: `Convert "${selectedContext.title}" into a 6-slide Instagram Carousel and save it as a draft.`,
          iconKey: 'layers',
        },
      ];
    }
    return [
      {
        id: 'vid-hook',
        title: 'Deconstruct this hook',
        subtitle: 'First 3 seconds & pacing',
        prompt: `Break down the exact 0-3s hook, visual pacing, and retention beats of "${selectedContext.title}" and show how ${safeBrand} can adapt it for ${nicheLabel}.`,
        iconKey: 'quote',
      },
      {
        id: 'vid-similar',
        title: 'Find similar IG Reels',
        subtitle: 'Live playable references',
        prompt: `Find 4 playable Instagram Reels similar in style and concept to "${selectedContext.title}" tailored for ${nicheLabel}.`,
        iconKey: 'trend',
      },
      {
        id: 'vid-script',
        title: `Remix for ${safeBrand}`,
        subtitle: 'Beat-by-beat short script',
        prompt: `Turn "${selectedContext.title}" into an original 45-second Instagram Reel script in ${safeBrand}'s voice with spoken hook + visual cues for ${nicheLabel}.`,
        iconKey: 'film',
      },
      {
        id: 'vid-carousel',
        title: 'Convert to Carousel',
        subtitle: '7-slide swipe deck outline',
        prompt: `Adapt the core thesis from "${selectedContext.title}" into a high-save 7-slide Instagram Carousel for ${safeBrand}.`,
        iconKey: 'layers',
      },
      {
        id: 'vid-angle',
        title: '3 Contrarian angles',
        subtitle: 'Stand out in the feed',
        prompt: `Give me 3 stronger, more contrarian story angles inspired by "${selectedContext.title}" for ${nicheLabel} that avoid generic cliches.`,
        iconKey: 'grid',
      },
      {
        id: 'vid-creators',
        title: 'Creators to study next',
        subtitle: `Winning in ${nicheShort}`,
        prompt: `What creator formats and storytelling signatures should ${safeBrand} study next in ${nicheLabel} based on "${selectedContext.title}"?`,
        iconKey: 'users',
      },
    ];
  }

  if (selectedContext?.kind === 'carousel') {
    const coverPool: CopilotSuggestionCard[][] = [
      [
        {
          id: 'car-hook',
          title: 'Sharpen Slide 1 hook',
          subtitle: '5 scroll-stopping covers',
          prompt: `Rewrite Slide 1 of "${selectedContext.title}" into 5 sharper, scroll-stopping cover headlines for ${safeBrand}.`,
          iconKey: 'quote',
        },
        {
          id: 'car-reel',
          title: 'Turn deck into a Reel',
          subtitle: '45s vertical adaptation',
          prompt: `Convert the carousel deck "${selectedContext.title}" into a high-retention 45-second Instagram Reel script with visual cues tailored to ${nicheLabel}.`,
          iconKey: 'film',
        },
        {
          id: 'car-inspo',
          title: 'Find matching IG Reels',
          subtitle: 'Live visual references',
          prompt: `Find live playable Instagram Reels on the same topic as "${selectedContext.title}" for pacing inspiration.`,
          iconKey: 'trend',
        },
        {
          id: 'car-tighten',
          title: 'Tighten slide flow',
          subtitle: 'Cut fluff & boost saves',
          prompt: `Audit the slide-by-slide flow of "${selectedContext.title}" and tighten every weak transition so viewers swipe to the last slide.`,
          iconKey: 'layers',
        },
        {
          id: 'car-caption',
          title: 'Write caption + CTA',
          subtitle: 'Save & share trigger',
          prompt: `Write an Instagram caption and pinned first comment for "${selectedContext.title}" designed to drive saves and DMs for ${safeBrand}.`,
          iconKey: 'grid',
        },
        {
          id: 'car-plan',
          title: 'Build Part 2 follow-up',
          subtitle: 'Series momentum',
          prompt: `Design a Part 2 sequel concept and publish timing for "${selectedContext.title}".`,
          iconKey: 'calendar',
        },
      ],
      [
        {
          id: 'car-v1-tension',
          title: 'Add slide-to-slide curiosity',
          subtitle: 'Stop mid-deck drop-off',
          prompt: `Rewrite the transition lines between slides 2->6 of "${selectedContext.title}" so every slide creates an open loop into the next.`,
          iconKey: 'layers',
        },
        {
          id: 'car-v1-studio',
          title: 'Queue in Content Studio',
          subtitle: 'Publish-ready post package',
          prompt: `Turn "${selectedContext.title}" into a publish-ready Content Studio post with caption, hashtags, and CTA.`,
          iconKey: 'grid',
        },
        {
          id: 'car-v1-visuals',
          title: 'Art direction per slide',
          subtitle: 'Typography & contrast cues',
          prompt: `Specify clean visual hierarchy, contrast zones, and photo/frame pairing for each slide of "${selectedContext.title}".`,
          iconKey: 'film',
        },
        {
          id: 'car-v1-vault',
          title: 'Save hook to Swipe Vault',
          subtitle: 'Archive reusable angle',
          prompt: `Extract the core swipe framework from "${selectedContext.title}" and save it into my Swipe Vault.`,
          iconKey: 'quote',
        },
        {
          id: 'car-v1-dm',
          title: 'Keyword DM funnel CTA',
          subtitle: 'Turn savers into leads',
          prompt: `Write 3 high-converting final-slide DM / comment triggers tailored to "${selectedContext.title}".`,
          iconKey: 'users',
        },
        {
          id: 'car-v1-sched',
          title: 'Schedule optimal slot',
          subtitle: 'Lock publish date',
          prompt: `Schedule "${selectedContext.title}" on my calendar for the best day this coming week.`,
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
          title: 'Upgrade 0-3s hook',
          subtitle: '3 stronger cold opens',
          prompt: `Rewrite the opening 3 seconds of "${selectedContext.title}" into 3 stronger visual + spoken cold opens for ${safeBrand}.`,
          iconKey: 'quote',
        },
        {
          id: 'scr-reels',
          title: 'Find visual IG Reels',
          subtitle: 'Live pacing inspiration',
          prompt: `Find 4 playable Instagram Reels that match the topic and pacing of "${selectedContext.title}" in ${nicheLabel}.`,
          iconKey: 'trend',
        },
        {
          id: 'scr-car',
          title: 'Repurpose to Carousel',
          subtitle: '7-slide visual summary',
          prompt: `Turn my script "${selectedContext.title}" into a tight 7-slide Instagram Carousel outline.`,
          iconKey: 'layers',
        },
        {
          id: 'scr-audit',
          title: 'Retention beat audit',
          subtitle: 'Spot drop-off moments',
          prompt: `Audit "${selectedContext.title}" for pacing dead zones and suggest exact pattern interrupts every 4-6 seconds.`,
          iconKey: 'film',
        },
        {
          id: 'scr-shoot',
          title: 'Recording & visual plan',
          subtitle: 'Props, visuals & cues',
          prompt: `Create a fast, practical recording checklist with visual proof cues and on-screen text beats for "${selectedContext.title}".`,
          iconKey: 'grid',
        },
        {
          id: 'scr-cal',
          title: 'Prep launch checklist',
          subtitle: 'Caption & posting plan',
          prompt: `Create a posting checklist, cover text, and caption for launching "${selectedContext.title}" on Instagram Reels.`,
          iconKey: 'calendar',
        },
      ],
      [
        {
          id: 'scr-v1-punch',
          title: 'Trim script by 20%',
          subtitle: 'Tighter breath & cadence',
          prompt: `Tighten "${selectedContext.title}" by cutting filler words while keeping ${safeBrand}'s authentic voice intact.`,
          iconKey: 'film',
        },
        {
          id: 'scr-v1-broll',
          title: 'B-Roll & lighting cues',
          subtitle: 'Exact shot list',
          prompt: `Generate a shot-by-shot B-roll, framing, and lighting direction table for "${selectedContext.title}".`,
          iconKey: 'grid',
        },
        {
          id: 'scr-v1-sound',
          title: 'SFX & music drop beats',
          subtitle: 'Rhythm every 3 seconds',
          prompt: `Add music tempo shifts, silence beats, and SFX cues onto "${selectedContext.title}".`,
          iconKey: 'trend',
        },
        {
          id: 'scr-v1-studio',
          title: 'Send to Repurpose',
          subtitle: 'Create multi-platform post',
          prompt: `Create a Repurpose post package (IG Reel caption + Shorts title + CTA) from "${selectedContext.title}".`,
          iconKey: 'layers',
        },
        {
          id: 'scr-v1-move',
          title: 'Move to next Monday',
          subtitle: 'Reschedule shoot date',
          prompt: `For next Monday, move "${selectedContext.title}" into next Monday on my calendar.`,
          iconKey: 'calendar',
        },
        {
          id: 'scr-v1-sequel',
          title: 'Pitch Part 2 follow-up',
          subtitle: 'Hook comments to return',
          prompt: `Write a natural cliffhanger CTA and Part 2 script premise following "${selectedContext.title}".`,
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
        title: 'Prep hooks for this slot',
        subtitle: 'Ready to record fast',
        prompt: `Write 5 punchy opening hooks for my scheduled post "${selectedContext.title}" so I can record it cleanly.`,
        iconKey: 'quote',
      },
      {
        id: 'cal-reels',
        title: 'Find trending Reels',
        subtitle: 'References for this post',
        prompt: `Find playable Instagram Reels related to "${selectedContext.title}" so I can study pacing before recording.`,
        iconKey: 'trend',
      },
      {
        id: 'cal-pack',
        title: 'Multiply across formats',
        subtitle: 'Reel + Carousel + CTA',
        prompt: `Turn my scheduled item "${selectedContext.title}" into a Reel outline plus a companion Carousel angle.`,
        iconKey: 'layers',
      },
      {
        id: 'cal-caption',
        title: 'Caption & pinned CTA',
        subtitle: 'Publish-ready copy',
        prompt: `Write a tight Instagram caption and pinned comment CTA for "${selectedContext.title}".`,
        iconKey: 'grid',
      },
      {
        id: 'cal-check',
        title: 'Pre-publish QA check',
        subtitle: 'Don’t miss a beat',
        prompt: `Give me a tight 5-point pre-publish checklist for "${selectedContext.title}".`,
        iconKey: 'calendar',
      },
      {
        id: 'cal-next',
        title: 'Plan next day’s follow-up',
        subtitle: 'Keep audience momentum',
        prompt: `Suggest the smartest follow-up post to schedule right after "${selectedContext.title}".`,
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
          title: 'Build B-Roll & shot list',
          subtitle: 'Exact camera & lighting plan',
          prompt: `Generate a 6-shot vertical B-roll & lighting plan from "${selectedContext.title}" for ${safeBrand}.`,
          iconKey: 'film',
        },
        {
          id: 'node-story',
          title: 'Deepen the story arc',
          subtitle: 'Tension -> payoff beats',
          prompt: `Restructure "${selectedContext.title}" into an emotional Hook -> Friction -> Shift -> Takeaway story arc for ${safeBrand}.`,
          iconKey: 'layers',
        },
        {
          id: 'node-sound',
          title: 'Match music & pacing',
          subtitle: 'Audio mood & cut hits',
          prompt: `Recommend sonic atmosphere, music tempo, and cut timing for "${selectedContext.title}" to elevate ${nicheLabel}.`,
          iconKey: 'trend',
        },
        {
          id: 'node-critique',
          title: 'Brutal hook stress-test',
          subtitle: 'Fix weak 0-3s drop-offs',
          prompt: `Critique "${selectedContext.title}" ruthlessly and give me 5 higher-tension 0-3s opening hooks.`,
          iconKey: 'quote',
        },
        {
          id: 'node-series',
          title: 'Spin into 3-part series',
          subtitle: 'Multi-day episode arc',
          prompt: `Turn "${selectedContext.title}" into a connected 3-episode Reels series so viewers follow for Part 2 & Part 3.`,
          iconKey: 'calendar',
        },
        {
          id: 'node-vault',
          title: 'Save this into Swipe Vault',
          subtitle: 'Archive winning angle',
          prompt: `Refine "${selectedContext.title}" and save it cleanly into my Swipe Vault for ${safeBrand}.`,
          iconKey: 'users',
        },
      ];
    }
    if (variant === 2) {
      return [
        {
          id: 'node-tele',
          title: 'Teleprompter-ready lines',
          subtitle: 'Spoken breath-paced copy',
          prompt: `Rewrite "${selectedContext.title}" as clean, spoken-aloud Teleprompter lines with [BEAT] & [CUT] cues for ${safeBrand}.`,
          iconKey: 'film',
        },
        {
          id: 'node-contrarian',
          title: 'Contrarian point of view',
          subtitle: 'Challenge niche cliches',
          prompt: `Give me 3 bold contrarian angles based on "${selectedContext.title}" tailored to ${nicheLabel}.`,
          iconKey: 'quote',
        },
        {
          id: 'node-visual',
          title: 'Thumb-stopping cover text',
          subtitle: '5 Frame-1 text overlays',
          prompt: `Write 5 punchy <=6-word Frame-1 text overlays & thumbnails to pair with "${selectedContext.title}".`,
          iconKey: 'grid',
        },
        {
          id: 'node-wire',
          title: 'Connect with whole board',
          subtitle: 'Cross-card synthesis',
          prompt: `Wire "${selectedContext.title}" with the rest of my Strategy Board groups and propose the unified campaign concept.`,
          iconKey: 'layers',
        },
        {
          id: 'node-batch',
          title: 'Fast shoot checklist',
          subtitle: 'Record 3 variations today',
          prompt: `Turn "${selectedContext.title}" into a 30-minute filming plan with 3 hook variations I can shoot back-to-back.`,
          iconKey: 'calendar',
        },
        {
          id: 'node-studio',
          title: 'Create Content Studio post',
          subtitle: 'Caption + CTA ready',
          prompt: `Turn "${selectedContext.title}" into a ready-to-publish Content Studio post for ${safeBrand}.`,
          iconKey: 'trend',
        },
      ];
    }
    return [
      {
        id: 'node-read',
        title: 'Synthesize this item',
        subtitle: 'Core angle & takeaways',
        prompt: `Summarize the sharpest creative thesis inside "${selectedContext.title}" and suggest the highest-leverage next step for ${safeBrand}.`,
        iconKey: 'grid',
      },
      {
        id: 'node-reels',
        title: 'Find matching IG Reels',
        subtitle: 'Live playable inspiration',
        prompt: `Look into "${selectedContext.title}" and find me real playable Instagram Reels that fit this exact idea.`,
        iconKey: 'trend',
      },
      {
        id: 'node-hook',
        title: 'Find the strongest hook',
        subtitle: 'From this exact context',
        prompt: `Extract 5 scroll-stopping 0-3s opening hooks directly from "${selectedContext.title}" tailored to ${safeBrand}.`,
        iconKey: 'quote',
      },
      {
        id: 'node-script',
        title: 'Draft a 45s Reel script',
        subtitle: 'Beat-by-beat blueprint',
        prompt: `Turn "${selectedContext.title}" into a ready-to-record 45-second Instagram Reel script in ${safeBrand}'s voice.`,
        iconKey: 'film',
      },
      {
        id: 'node-car',
        title: 'Turn into a Carousel',
        subtitle: '7-slide swipe structure',
        prompt: `Transform "${selectedContext.title}" into a clean 7-slide Instagram Carousel outline for ${safeBrand}.`,
        iconKey: 'layers',
      },
      {
        id: 'node-creators',
        title: 'Formats to study next',
        subtitle: `Winning in ${nicheShort}`,
        prompt: `What breakout Instagram Reels formats should ${safeBrand} combine with "${selectedContext.title}"?`,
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
            title: 'Scout 2K+ View IG Reels',
            subtitle: `Live in ${nicheShort}`,
            prompt: `Search live for playable Instagram Reels in ${nicheLabel} with strong hooks, explain their visual formulas, and save the top 2 into my Swipe Vault.`,
            iconKey: 'trend',
          },
          {
            id: 'radar-patterns',
            title: 'Extract winning hook patterns',
            subtitle: 'Across top Radar videos',
            prompt: `Analyze the opening 0-3s patterns across top videos in Video Radar and show what works best for ${safeBrand}.`,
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
            title: 'Turn outlier into 45s Script',
            subtitle: `In ${safeBrand}'s Voice DNA`,
            prompt: `Take the strongest storytelling formula in Video Radar and draft a 45-second Reel script tailored to ${safeBrand}.`,
            iconKey: 'film',
          },
          {
            id: 'radar-board-card',
            title: 'Send reference to Agent Board',
            subtitle: 'Drop into Inspiration group',
            prompt: `Create a high-leverage Inspiration card on my Strategy Board combining the best pacing trick in Video Radar for ${safeBrand}.`,
            iconKey: 'grid',
          },
          {
            id: 'radar-creators',
            title: 'Underrated creators to watch',
            subtitle: 'Fresh formatting benchmarks',
            prompt: `Which emerging creators in ${nicheLabel} use clean pacing and high retention without clickbait?`,
            iconKey: 'users',
          },
        ],
        [
          {
            id: 'radar-v1-cut',
            title: 'Cut-frequency & B-roll study',
            subtitle: 'Retention every 3 seconds',
            prompt: `Break down how top ${nicheLabel} Reels layer A-roll, B-roll, and text overlays in the first 8 seconds.`,
            iconKey: 'film',
          },
          {
            id: 'radar-v1-lowview',
            title: 'Why good videos underperform',
            subtitle: 'Fix silent packaging traps',
            prompt: `Compare high-view vs low-view Reel packaging in ${nicheLabel} so ${safeBrand} avoids weak Frame-1 thumbnails.`,
            iconKey: 'trend',
          },
          {
            id: 'radar-v1-carousel',
            title: 'Adapt Reel thesis to Carousel',
            subtitle: '7-slide visual breakdown',
            prompt: `Convert a winning Video Radar concept in ${nicheLabel} into a saveable 7-slide Carousel draft.`,
            iconKey: 'layers',
          },
          {
            id: 'radar-v1-contrarian',
            title: 'Counter-programming angles',
            subtitle: 'Flip saturated trends',
            prompt: `Spot overused cliches in ${nicheLabel} Videos right now and pitch 3 fresher counter-angles for ${safeBrand}.`,
            iconKey: 'quote',
          },
          {
            id: 'radar-v1-studio',
            title: 'Queue remake in Studio',
            subtitle: 'Full caption + post draft',
            prompt: `Create a ready Content Studio post remaking a proven Video Radar angle in ${safeBrand}'s voice.`,
            iconKey: 'grid',
          },
          {
            id: 'radar-v1-batch',
            title: 'Weekend shoot sprint plan',
            subtitle: '3 proven formats at once',
            prompt: `Schedule a weekend filming plan adapting 3 distinct Video Radar formats onto my calendar.`,
            iconKey: 'calendar',
          },
        ],
        [
          {
            id: 'radar-v2-hookdb',
            title: 'Build Visual Hook Matrix',
            subtitle: '6 Frame-1 setups',
            prompt: `Create 6 distinct Frame-1 visual openings tailored to ${nicheLabel} and save them as a card on my active Strategy Board.`,
            iconKey: 'grid',
          },
          {
            id: 'radar-v2-sound',
            title: 'Sonic & pacing teardown',
            subtitle: 'Audio shifts & voiceover',
            prompt: `Analyze how vocal cadence and sound transitions double completion rates on top ${nicheLabel} Reels.`,
            iconKey: 'trend',
          },
          {
            id: 'radar-v2-tele',
            title: '3 Teleprompter scripts fast',
            subtitle: 'Spoken breath-paced drafts',
            prompt: `Write 3 short spoken-first Reel cold opens modeled after high-retention Video Radar hits.`,
            iconKey: 'film',
          },
          {
            id: 'radar-v2-vault',
            title: 'Save 3 Hooks into Vault',
            subtitle: 'Instant library expansion',
            prompt: `Generate 3 proven Video Radar hook templates for ${nicheLabel} and save them directly into my Swipe Vault.`,
            iconKey: 'layers',
          },
          {
            id: 'radar-v2-comments',
            title: 'Comment-bait vs save-bait',
            subtitle: 'Algorithmic signal mix',
            prompt: `Show how top videos in ${nicheLabel} engineer saves vs shares in their final 5 seconds.`,
            iconKey: 'users',
          },
          {
            id: 'radar-v2-cta',
            title: '5 non-cringe ending CTAs',
            subtitle: 'Natural story bridges',
            prompt: `Write 5 ending CTA lines that feel native to ${safeBrand}'s storytelling without sounding promotional.`,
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
            title: 'Generate 3 new Vault Swipes',
            subtitle: `Tailored to ${nicheShort}`,
            prompt: `Generate 3 fresh, high-converting Swipe Vault entries (a hook, a video breakdown, and a carousel structure) for ${safeBrand} in ${nicheLabel} and save them directly to my Swipe Vault.`,
            iconKey: 'layers',
          },
          {
            id: 'vault-patterns',
            title: 'Audit Swipe Vault patterns',
            subtitle: 'Find gaps in saved refs',
            prompt: `Read every item currently in my Swipe Vault, summarize the dominant storytelling patterns, and point out missing hook categories for ${safeBrand}.`,
            iconKey: 'grid',
          },
          {
            id: 'vault-to-board',
            title: 'Launch Campaign Board from Vault',
            subtitle: 'Synthesize into 1 new board',
            prompt: `Synthesize my strongest Swipe Vault items into a dedicated new Strategy Board campaign for ${safeBrand}.`,
            iconKey: 'film',
          },
          {
            id: 'vault-to-studio',
            title: 'Turn Vault picks into Studio posts',
            subtitle: '3 ready multi-channel drafts',
            prompt: `Pick 2 swipes from my Swipe Vault and turn them into ready-to-publish Content Studio posts for ${safeBrand}.`,
            iconKey: 'calendar',
          },
          {
            id: 'vault-live-fill',
            title: 'Scout live Reels for Vault',
            subtitle: 'Fresh external benchmarks',
            prompt: `Find 4 real playable Instagram Reels in ${nicheLabel} worth archiving and save the strongest ones to my Swipe Vault.`,
            iconKey: 'trend',
          },
          {
            id: 'vault-hooks',
            title: 'Remix Vault hooks x10',
            subtitle: 'In your Brand Voice DNA',
            prompt: `Rewrite the opening lines from my Swipe Vault into 10 original hooks strictly matching ${safeBrand}'s Voice DNA.`,
            iconKey: 'quote',
          },
        ],
        [
          {
            id: 'vault-v1-pack',
            title: 'Build Niche Hook Vault Pack',
            subtitle: 'Save 4 contrarian hooks',
            prompt: `Create and save 4 contrarian 0-3s hook entries directly into my Swipe Vault for ${safeBrand} (${nicheLabel}).`,
            iconKey: 'quote',
          },
          {
            id: 'vault-v1-carousel-swipes',
            title: 'Add 2 Carousel Swipes to Vault',
            subtitle: 'High-save deck structures',
            prompt: `Generate 2 proven 7-slide Carousel swipe blueprints for ${nicheLabel} and save them into my Swipe Vault.`,
            iconKey: 'layers',
          },
          {
            id: 'vault-v1-script',
            title: 'Vault -> Full 45s Script',
            subtitle: 'Promote top swipe now',
            prompt: `Select the highest-upside item in my Swipe Vault and write a complete 45-second Reel script draft for ${safeBrand}.`,
            iconKey: 'film',
          },
          {
            id: 'vault-v1-cluster',
            title: 'Group swipes into 3 pillars',
            subtitle: 'Series architecture',
            prompt: `Organize all my saved Swipe Vault entries into 3 repeatable weekly series pillars for ${safeBrand}.`,
            iconKey: 'grid',
          },
          {
            id: 'vault-v1-creators',
            title: 'Save 2 benchmark creators',
            subtitle: 'Vault creator profiles',
            prompt: `Recommend 2 standout creators in ${nicheLabel} and save their format teardowns as Creator entries in my Swipe Vault.`,
            iconKey: 'users',
          },
          {
            id: 'vault-v1-schedule',
            title: 'Schedule 2 Vault remakes',
            subtitle: 'Book upload days',
            prompt: `Pick 2 ideas from my Swipe Vault and schedule them as shoots on my calendar this week.`,
            iconKey: 'calendar',
          },
        ],
        [
          {
            id: 'vault-v2-story',
            title: 'Story-arc Swipes -> Vault',
            subtitle: 'Cinematic tension structures',
            prompt: `Generate 2 narrative storytelling breakdowns tailored to ${nicheLabel} and save them directly to my Swipe Vault.`,
            iconKey: 'film',
          },
          {
            id: 'vault-v2-card',
            title: 'Send top Swipe to Board',
            subtitle: 'Wire into YouTuMax AI Agent',
            prompt: `Take my best Swipe Vault reference and drop it as an Inspiration card onto my active Strategy Board.`,
            iconKey: 'grid',
          },
          {
            id: 'vault-v2-audit',
            title: 'De-clutter stale Swipes',
            subtitle: 'What still trends now',
            prompt: `Review my Swipe Vault and rank the top 3 formats most relevant to Instagram Reels growth right now.`,
            iconKey: 'trend',
          },
          {
            id: 'vault-v2-captions',
            title: 'Caption formulas -> Vault',
            subtitle: 'High-save copy templates',
            prompt: `Save 2 high-converting Instagram caption structures tailored to ${safeBrand} directly into my Swipe Vault.`,
            iconKey: 'quote',
          },
          {
            id: 'vault-v2-deck',
            title: 'Vault -> Carousel Draft',
            subtitle: 'Instant swipe deck',
            prompt: `Turn one of my Swipe Vault concepts into a 7-slide Carousel draft in Carousel Studio.`,
            iconKey: 'layers',
          },
          {
            id: 'vault-v2-voice',
            title: 'Adapt Vault to Voice DNA',
            subtitle: `Filter through ${safeBrand}`,
            prompt: `Show how ${safeBrand} should tweak our pacing & vocabulary so Swipe Vault ideas never feel copied.`,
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
            title: 'Create 3 Studio Post drafts',
            subtitle: 'Hook + copy + target channels',
            prompt: `Generate 3 complete Content Studio post projects (title, spoken hook, body, caption, CTA) for ${safeBrand} and save them directly into Content Studio.`,
            iconKey: 'grid',
          },
          {
            id: 'studio-audit',
            title: 'Audit Content Studio pipeline',
            subtitle: 'Fix bottlenecks to Ready',
            prompt: `Review my current Content Studio posts, Scripts, and Carousels and tell me which drafts are 1 tweak away from Ready-to-Publish.`,
            iconKey: 'layers',
          },
          {
            id: 'studio-captions',
            title: 'Upgrade captions & CTAs',
            subtitle: 'Drive saves, shares & DMs',
            prompt: `Write sharper Instagram + YouTube Shorts captions and pinned comments for my active Content Studio drafts.`,
            iconKey: 'quote',
          },
          {
            id: 'studio-sched',
            title: 'Schedule week onto Calendar',
            subtitle: 'Optimal weekly cadence',
            prompt: `Take my top Content Studio ideas and schedule 3 concrete publish slots across the coming week.`,
            iconKey: 'calendar',
          },
          {
            id: 'studio-script',
            title: 'Expand Studio draft -> Script',
            subtitle: 'Full 45s beat sheet',
            prompt: `Pick my strongest Content Studio idea and generate a full beat-by-beat Reel script in Script Studio.`,
            iconKey: 'film',
          },
          {
            id: 'studio-repurpose',
            title: 'Multiply 1 hero idea x4',
            subtitle: 'IG + YT + TikTok + Threads',
            prompt: `Take 1 core ${nicheLabel} topic for ${safeBrand} and create adapted posts across Instagram, YouTube Shorts, and LinkedIn in Content Studio.`,
            iconKey: 'users',
          },
        ],
        [
          {
            id: 'studio-v1-hooks',
            title: 'A/B Test 5 Post Openers',
            subtitle: 'Higher thumbnail & hook CTR',
            prompt: `Write 5 alternate Frame-1 hooks for my upcoming Content Studio posts in ${nicheLabel}.`,
            iconKey: 'quote',
          },
          {
            id: 'studio-v1-car',
            title: 'Turn Studio draft -> Carousel',
            subtitle: '7-slide saveable format',
            prompt: `Convert a recent Content Studio concept into a 7-slide Carousel draft ready for design.`,
            iconKey: 'layers',
          },
          {
            id: 'studio-v1-reels',
            title: 'Find visual inspiration Reels',
            subtitle: 'Before publishing this week',
            prompt: `Find 4 live playable Reels in ${nicheLabel} to calibrate pacing for this week's Content Studio queue.`,
            iconKey: 'trend',
          },
          {
            id: 'studio-v1-batch',
            title: 'Batch-shoot prep sheet',
            subtitle: 'Record 4 posts in 90 mins',
            prompt: `Create a grouped 90-minute filming order for my Content Studio drafts by lighting & camera setup.`,
            iconKey: 'film',
          },
          {
            id: 'studio-v1-vault',
            title: 'Archive winner to Swipe Vault',
            subtitle: 'Save repeatable structure',
            prompt: `Save the best-performing format from my Content Studio backlog as a reusable template in Swipe Vault.`,
            iconKey: 'grid',
          },
          {
            id: 'studio-v1-nextmon',
            title: 'Move draft to Next Monday',
            subtitle: 'Clean weekly shift',
            prompt: `Schedule or move my top Content Studio post onto next Monday on my calendar.`,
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
            title: 'Generate custom Board Template',
            subtitle: `Built for ${nicheShort}`,
            prompt: `Design a brand-new reusable Strategy Board template (title, category, pre-wired starter prompt, and workflow steps) tailored to ${safeBrand} (${nicheLabel}) and save it into my Templates.`,
            iconKey: 'layers',
          },
          {
            id: 'tpl-recommend',
            title: 'Recommend best Template now',
            subtitle: `Fix: ${bottleneck.slice(0, 26)}`,
            prompt: `Look at my current boards and goal (${bottleneck}) and recommend which Strategy Board template I should launch right now and why.`,
            iconKey: 'grid',
          },
          {
            id: 'tpl-sop',
            title: 'Turn workflow into Template',
            subtitle: 'Repeatable weekly SOP',
            prompt: `Turn my current active Strategy Board structure into a clean, repeatable custom Board Template I can reuse every week.`,
            iconKey: 'film',
          },
          {
            id: 'tpl-hooks',
            title: 'Template starter prompts x5',
            subtitle: 'Sharper agent instructions',
            prompt: `Write 5 high-leverage starter prompts tailored to ${safeBrand}'s niche so every launched template outputs stronger scripts immediately.`,
            iconKey: 'quote',
          },
          {
            id: 'tpl-series',
            title: 'Create Series Engine Template',
            subtitle: '3-episode funnel blueprint',
            prompt: `Create and save a custom 3-Episode Reels Series Board Template for ${safeBrand} in Templates.`,
            iconKey: 'calendar',
          },
          {
            id: 'tpl-audit',
            title: 'Compare template categories',
            subtitle: 'Funnel vs Growth vs Ads',
            prompt: `Suggest how ${safeBrand} should combine Content Growth, Storytelling, and Funnel templates for balanced monthly reach & conversions.`,
            iconKey: 'trend',
          },
        ],
        [
          {
            id: 'tpl-v1-launch',
            title: 'Launch a fresh Board now',
            subtitle: 'Custom workflow canvas',
            prompt: `Create a brand-new Strategy Board in ${nicheLabel} pre-populated with Inspiration and Execution notes for ${safeBrand}.`,
            iconKey: 'grid',
          },
          {
            id: 'tpl-v1-vault',
            title: 'Pair Template + Swipe Vault',
            subtitle: 'Zero blank-canvas starts',
            prompt: `Show how to pair my Templates with my Swipe Vault items so every new board starts loaded with winning references.`,
            iconKey: 'layers',
          },
          {
            id: 'tpl-v1-brand',
            title: 'Tailor templates to Voice DNA',
            subtitle: 'Brand-locked outputs',
            prompt: `Adapt our default board template instructions specifically around ${safeBrand}'s Brand Voice DNA & avoid-rules.`,
            iconKey: 'users',
          },
          {
            id: 'tpl-v1-reels',
            title: 'Case study Reel template',
            subtitle: 'Save documentary blueprint',
            prompt: `Create and save a Documentary Case-Study Reel Board Template tailored to ${nicheLabel} in my Templates.`,
            iconKey: 'film',
          },
          {
            id: 'tpl-v1-prompts',
            title: 'Add Slash Prompt pair',
            subtitle: 'Speed up template runs',
            prompt: `Suggest 3 custom /slash prompts designed to run right inside a fresh Strategy Board template.`,
            iconKey: 'quote',
          },
          {
            id: 'tpl-v1-cadence',
            title: 'Monthly template rotation',
            subtitle: '4-week studio rhythm',
            prompt: `Map a 4-week content rotation pairing different Strategy Board templates with my weekly calendar.`,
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
            title: `Audit ${safeBrand} Voice DNA`,
            subtitle: 'Sharpness & differentiation',
            prompt: `Audit ${safeBrand}'s current Brand Voice DNA (tone, vocabulary, core offer, avoid-rules) and tell me how to make our delivery more unmistakable.`,
            iconKey: 'users',
          },
          {
            id: 'brand-create',
            title: 'Create a Sub-Brand Voice',
            subtitle: 'New persona or pillar',
            prompt: `Propose and create a complementary second Brand Profile in Brands & Voice DNA tailored to an adjacent pillar or experimental format in ${nicheLabel}.`,
            iconKey: 'layers',
          },
          {
            id: 'brand-phrases',
            title: 'Build signature catchphrases',
            subtitle: '10 recognizable verbal cues',
            prompt: `Write 10 authentic signature phrases, transition lines, and verbal hooks that fit ${safeBrand}'s exact personality.`,
            iconKey: 'quote',
          },
          {
            id: 'brand-anti',
            title: 'Define Anti-Cliché Rules',
            subtitle: 'What AI must never say',
            prompt: `Generate a strict list of words, cliches, and cringe openings that ${safeBrand} should ban in Brand Voice DNA.`,
            iconKey: 'grid',
          },
          {
            id: 'brand-test-script',
            title: 'Test Voice in a 45s Script',
            subtitle: 'Hear the DNA in action',
            prompt: `Write a 45-second sample Reel script strictly in ${safeBrand}'s sharpened Voice DNA so I can verify the cadence aloud.`,
            iconKey: 'film',
          },
          {
            id: 'brand-ig-fit',
            title: 'Compare Voice vs live Reels',
            subtitle: 'Voice calibration check',
            prompt: `Find 3 standout creators in ${nicheLabel} and contrast their voice DNA against ${safeBrand}'s unique advantage.`,
            iconKey: 'trend',
          },
        ],
        [
          {
            id: 'brand-v1-offer',
            title: 'Align Voice -> Core Offer',
            subtitle: 'Subtle authority framing',
            prompt: `Show how ${safeBrand} can weave proof of our core offer into everyday educational Reels without sounding salesy.`,
            iconKey: 'trend',
          },
          {
            id: 'brand-v1-studio',
            title: 'Draft brand Manifesto post',
            subtitle: 'Save to Content Studio',
            prompt: `Write a high-conviction brand manifesto post introducing ${safeBrand}'s philosophy and save it into Content Studio.`,
            iconKey: 'grid',
          },
          {
            id: 'brand-v1-carousel',
            title: 'Founder Story Carousel',
            subtitle: '7-slide positioning deck',
            prompt: `Build a 7-slide Founder / Craft Philosophy Carousel tailored to ${safeBrand}'s Voice DNA.`,
            iconKey: 'layers',
          },
          {
            id: 'brand-v1-visual',
            title: 'Visual aesthetic DNA spec',
            subtitle: 'Lighting, wardrobe & color',
            prompt: `Translate ${safeBrand}'s Voice DNA into concrete visual rules (lighting contrast, color palette, lens choice, caption typography).`,
            iconKey: 'film',
          },
          {
            id: 'brand-v1-hooks',
            title: 'Brand-locked 0-3s cold opens',
            subtitle: 'Zero generic AI voice',
            prompt: `Write 5 spoken cold opens that only ${safeBrand} could convincingly deliver in ${nicheLabel}.`,
            iconKey: 'quote',
          },
          {
            id: 'brand-v1-skill',
            title: 'Train Voice Guardian Skill',
            subtitle: 'Lock strict voice mode',
            prompt: `Activate and train a custom Specialist Skill called "${safeBrand} Voice Guardian" that enforces our exact pacing and tone.`,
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
            title: 'Diagnose Reel view spread',
            subtitle: 'Why top Reels hit 2K–58K',
            prompt: `Analyze my tracked Instagram Pulse Reels and verified view counts, explain why the top reels outperformed the lowest ones, and give me the #1 change for my next upload.`,
            iconKey: 'trend',
          },
          {
            id: 'ig-recovery',
            title: '3 Recovery Hook rewrites',
            subtitle: 'Fix low-view concepts',
            prompt: `Take my lowest-performing recent Reel topic from Daily IG Pulse and rewrite 3 dramatically stronger 0-3s hooks + cover overlays.`,
            iconKey: 'quote',
          },
          {
            id: 'ig-double-down',
            title: 'Clone my top Reel winner',
            subtitle: 'Script Part 2 immediately',
            prompt: `Look at my highest-viewed Reel in Daily IG Pulse and draft a full 45-second Part 2 sequel script in Script Studio.`,
            iconKey: 'film',
          },
          {
            id: 'ig-board-drop',
            title: 'Drop IG insights onto Board',
            subtitle: 'Turn pulse into strategy',
            prompt: `Create a Strategy Board inspiration card summarizing what my IG Pulse data proves and wire it to AI Chat.`,
            iconKey: 'grid',
          },
          {
            id: 'ig-schedule',
            title: 'Schedule 3 Pulse shoots',
            subtitle: 'Lock recovery cadence',
            prompt: `Schedule 3 concrete Reel shoot/publish tasks onto my calendar based on my Daily IG Pulse recommendations.`,
            iconKey: 'calendar',
          },
          {
            id: 'ig-bench',
            title: 'Benchmark niche IG Reels',
            subtitle: `Compare vs ${nicheShort}`,
            prompt: `Find 4 live playable Reels in ${nicheLabel} using similar topics to my account and highlight pacing differences.`,
            iconKey: 'users',
          },
        ],
        [
          {
            id: 'ig-v1-cover',
            title: 'Audit Reel grid cover text',
            subtitle: 'Maximize /reels/ click rate',
            prompt: `Audit the cover text titles on my recent Instagram Reels and rewrite 5 cleaner <=6-word cover headlines for higher /reels/ grid clicks.`,
            iconKey: 'quote',
          },
          {
            id: 'ig-v1-carousel',
            title: 'Spin top Reel -> Carousel',
            subtitle: 'Capture non-video followers',
            prompt: `Convert my best recent IG Pulse Reel concept into a 7-slide Instagram Carousel to deepen saves.`,
            iconKey: 'layers',
          },
          {
            id: 'ig-v1-vault',
            title: 'Save winning formula -> Vault',
            subtitle: 'Archive personal outlier',
            prompt: `Save my top-performing IG Pulse Reel structure into Swipe Vault as a repeatable personal template.`,
            iconKey: 'grid',
          },
          {
            id: 'ig-v1-series',
            title: 'Daily 30-day series tune-up',
            subtitle: 'Prevent Day 20+ fatigue',
            prompt: `How can ${safeBrand} keep a multi-day Reels series (like Day 22/23) feeling fresh so retention keeps climbing?`,
            iconKey: 'film',
          },
          {
            id: 'ig-v1-cta',
            title: 'Convert views -> followers',
            subtitle: 'Optimize profile funnel',
            prompt: `Give me 3 subtle profile/follow CTAs tailored to ${safeBrand}'s Reels that raise follower conversion per 1,000 views.`,
            iconKey: 'users',
          },
          {
            id: 'ig-v1-next',
            title: 'Plan next 7 IG uploads',
            subtitle: 'Mix reach + authority reels',
            prompt: `Plan a balanced 7-day Instagram Reels mix for ${safeBrand} based on my current IG Pulse metrics.`,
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
          title: 'Craft 4 custom /slash prompts',
          subtitle: `Built for ${nicheShort}`,
          prompt: `Design 4 reusable /slash prompt commands specifically tailored to ${safeBrand}'s ${nicheLabel} workflow (hooks, visual cuts, repurposing, critique).`,
          iconKey: 'quote',
        },
        {
          id: 'prm-chain',
          title: 'Chain prompts into 1 flow',
          subtitle: 'Hook -> Script -> Studio',
          prompt: `Show me the ideal 3-step /slash prompt sequence on a Strategy Board to go from raw idea to publish-ready Content Studio post.`,
          iconKey: 'layers',
        },
        {
          id: 'prm-script',
          title: 'Run Script Director prompt',
          subtitle: 'Test in live response',
          prompt: `Run a full cinematic script breakdown right now for a new ${nicheLabel} video for ${safeBrand} with camera, lighting, and spoken beats.`,
          iconKey: 'film',
        },
        {
          id: 'prm-board',
          title: 'Audit prompt library coverage',
          subtitle: 'Spot missing workflows',
          prompt: `Review common creator workflows and tell me which prompt categories are missing for ${safeBrand}.`,
          iconKey: 'grid',
        },
        {
          id: 'prm-skill',
          title: 'Turn prompt -> Specialist Skill',
          subtitle: 'Always-on expert mode',
          prompt: `Train an always-on Specialist Skill combining ${safeBrand}'s best hook & storytelling rules.`,
          iconKey: 'users',
        },
        {
          id: 'prm-reels',
          title: 'Prompt to scout IG Reels',
          subtitle: 'Live niche discovery',
          prompt: `Find 4 playable Instagram Reels in ${nicheLabel} right now and break down their opening 3 seconds.`,
          iconKey: 'trend',
        },
      ];

    case 'boards':
      return [
        {
          id: 'bds-new',
          title: 'Create a new Campaign Board',
          subtitle: `Tailored to ${nicheShort}`,
          prompt: `Create a brand-new Strategy Board for ${safeBrand}'s next ${nicheLabel} campaign with clear campaign goals and initial Inspiration notes.`,
          iconKey: 'grid',
        },
        {
          id: 'bds-synth',
          title: 'Synthesize across all Boards',
          subtitle: 'Connect scattered ideas',
          prompt: `Read across all my saved Strategy Boards and highlight the strongest recurring themes and unfinished high-upside ideas.`,
          iconKey: 'layers',
        },
        {
          id: 'bds-tpl',
          title: 'Save best structure as Template',
          subtitle: 'Reuse winning layout',
          prompt: `Turn my strongest Strategy Board layout into a reusable Board Template for ${safeBrand}.`,
          iconKey: 'film',
        },
        {
          id: 'bds-vault',
          title: 'Pull Vault swipes onto Board',
          subtitle: 'Kickstart fast ideation',
          prompt: `Recommend 3 items from my Swipe Vault to drop onto my active Strategy Board right now.`,
          iconKey: 'trend',
        },
        {
          id: 'bds-clean',
          title: 'Prioritize active boards',
          subtitle: 'Which board to ship first',
          prompt: `Rank my active Strategy Boards by nearest-to-publish ROI and tell me what to film first this week.`,
          iconKey: 'calendar',
        },
        {
          id: 'bds-hooks',
          title: 'Brainstorm 3 fresh Board themes',
          subtitle: 'Series & funnel concepts',
          prompt: `Pitch 3 new themed Strategy Board concepts ${safeBrand} should build next in ${nicheLabel}.`,
          iconKey: 'quote',
        },
      ];

    case 'canvas': {
      const pools: CopilotSuggestionCard[][] = [
        [
          {
            id: 'can-wire',
            title: 'Wire & synthesize whole Board',
            subtitle: 'Connect every group & note',
            prompt: `Wire all groups and cards on my active Strategy Board into YouTuMax AI Agent, synthesize the strategy, and recommend the next card to create.`,
            iconKey: 'grid',
          },
          {
            id: 'can-card',
            title: 'Add fresh Hook & Angle card',
            subtitle: 'Drop directly onto Board',
            prompt: `Generate 5 sharp 0-3s hook angles from my active Strategy Board context and create a new card inside my Inspiration or Hooks group.`,
            iconKey: 'quote',
          },
          {
            id: 'can-script',
            title: 'Turn Board into 45s Script',
            subtitle: 'Save directly to Script Studio',
            prompt: `Synthesize the Inspiration and Brand groups on my active board into a ready-to-film 45-second script in Script Studio.`,
            iconKey: 'film',
          },
          {
            id: 'can-reels',
            title: 'Scout matching IG Reels',
            subtitle: 'Drop playable refs on Board',
            prompt: `Find 4 live playable Instagram Reels matching my active Strategy Board concept for ${nicheLabel}.`,
            iconKey: 'trend',
          },
          {
            id: 'can-carousel',
            title: 'Convert Board -> Carousel',
            subtitle: '7-slide visual breakdown',
            prompt: `Turn my active Strategy Board concept into a 7-slide Instagram Carousel draft.`,
            iconKey: 'layers',
          },
          {
            id: 'can-studio',
            title: 'Ship Board -> Content Studio',
            subtitle: 'Publish-ready post package',
            prompt: `Create a publish-ready Content Studio post (hook, body, caption, CTA) from my active Strategy Board.`,
            iconKey: 'calendar',
          },
        ],
        [
          {
            id: 'can-v1-group',
            title: 'Create B-Roll & Sound group',
            subtitle: 'Add production layer to Board',
            prompt: `Create a new Strategy Board group called "Production · Visuals & Sound" with a concrete shot & audio inspiration card tailored to my active board.`,
            iconKey: 'film',
          },
          {
            id: 'can-v1-gap',
            title: 'Spot weak links on Board',
            subtitle: 'Audit funnel & retention gaps',
            prompt: `Audit my active Strategy Board like a creative director and call out missing proof, weak hooks, or unclear CTAs.`,
            iconKey: 'quote',
          },
          {
            id: 'can-v1-vault',
            title: 'Archive best idea -> Vault',
            subtitle: 'Save winning swipe',
            prompt: `Extract the sharpest reusable concept from my active Strategy Board and save it to my Swipe Vault.`,
            iconKey: 'layers',
          },
          {
            id: 'can-v1-note',
            title: 'Save shoot checklist Note',
            subtitle: 'Pin into Idea Notes',
            prompt: `Turn my active Strategy Board plan into a concise pinned filming checklist in Idea Notes.`,
            iconKey: 'calendar',
          },
          {
            id: 'can-v1-contrarian',
            title: 'Inject 3 contrarian twists',
            subtitle: 'Stand out in feed',
            prompt: `Give me 3 bold contrarian twists to upgrade the cards currently on my active Strategy Board.`,
            iconKey: 'trend',
          },
          {
            id: 'can-v1-creators',
            title: 'Cross-pollinate niche format',
            subtitle: `Unexpected edge in ${nicheShort}`,
            prompt: `What visual storytelling format from another niche could ${safeBrand} adapt onto this exact Strategy Board?`,
            iconKey: 'users',
          },
        ],
        [
          {
            id: 'can-v2-series',
            title: 'Split Board into 3 Episodes',
            subtitle: 'Turn 1 canvas into 3 Reels',
            prompt: `Break my active Strategy Board into a 3-episode Reels arc and schedule Episode 1 on my calendar.`,
            iconKey: 'calendar',
          },
          {
            id: 'can-v2-tele',
            title: 'Teleprompter cold opens',
            subtitle: 'Spoken-aloud variations',
            prompt: `Write 4 conversational Teleprompter opening paragraphs derived from the notes & cards on my active board.`,
            iconKey: 'film',
          },
          {
            id: 'can-v2-template',
            title: 'Save Board -> Custom Template',
            subtitle: 'Reuse this layout forever',
            prompt: `Save a clean reusable custom Board Template modeled on my current Strategy Board workflow.`,
            iconKey: 'layers',
          },
          {
            id: 'can-v2-offer',
            title: 'Sharpen CTA & conversion bridge',
            subtitle: 'Bridge attention to offer',
            prompt: `Write 3 subtle end-of-video CTAs connecting the story on this board to ${safeBrand}'s core audience & offer.`,
            iconKey: 'users',
          },
          {
            id: 'can-v2-visuals',
            title: 'Frame-1 visual cover copy',
            subtitle: '5 <=6-word cover titles',
            prompt: `Write 5 bold <=6-word Frame-1 text overlays tailored to the main card on my active Strategy Board.`,
            iconKey: 'quote',
          },
          {
            id: 'can-v2-live',
            title: 'Live Reels benchmark check',
            subtitle: 'Study fresh competition',
            prompt: `Search live for recent Instagram Reels on the exact subject of my active board and compare hooks.`,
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
            title: 'Rewrite 0-3s cold open x5',
            subtitle: 'Fix drop-off in Script Studio',
            prompt: `Look at my active script in Script Studio and write 5 stronger visual + spoken 0-3s cold opens in ${safeBrand}'s voice.`,
            iconKey: 'quote',
          },
          {
            id: 'st-scr-audit',
            title: 'Line-by-line retention edit',
            subtitle: 'Cut fluff & add pattern breaks',
            prompt: `Audit my active script's timeline beats, highlight where viewers might swipe away, and tighten the dialogue cleanly.`,
            iconKey: 'film',
          },
          {
            id: 'st-scr-car',
            title: 'Script -> 7-slide Carousel',
            subtitle: 'Save directly to Carousels',
            prompt: `Convert my active Script Studio draft into a clean 7-slide Instagram Carousel draft.`,
            iconKey: 'layers',
          },
          {
            id: 'st-scr-reels',
            title: 'Find matching pacing Reels',
            subtitle: 'Visual shot references',
            prompt: `Find 4 playable Instagram Reels matching the topic & energy of my current script in ${nicheLabel}.`,
            iconKey: 'trend',
          },
          {
            id: 'st-scr-sched',
            title: 'Schedule shoot on Calendar',
            subtitle: 'Lock filming & upload slot',
            prompt: `Schedule my active script onto this week's calendar and prep a fast 5-step filming checklist.`,
            iconKey: 'calendar',
          },
          {
            id: 'st-scr-studio',
            title: 'Prep Content Studio post',
            subtitle: 'Caption + hashtags + CTA',
            prompt: `Create a Content Studio post package (caption, cover headline, CTA) for my active script.`,
            iconKey: 'grid',
          },
        ],
        [
          {
            id: 'st-scr-v1-broll',
            title: 'Generate B-Roll & lighting table',
            subtitle: 'Shot list for every beat',
            prompt: `Build a visual B-roll, framing, and practical lighting direction table matching each beat of my active script.`,
            iconKey: 'film',
          },
          {
            id: 'st-scr-v1-new',
            title: 'Draft a brand-new Reel Script',
            subtitle: hasViralDNA ? 'Built from Viral DNA' : `For ${safeBrand}`,
            prompt: `Write and save a brand-new 45-second Reel script draft in Script Studio for ${safeBrand} (${nicheLabel}) solving ${bottleneck}.`,
            iconKey: 'quote',
          },
          {
            id: 'st-scr-v1-pipe',
            title: 'Audit Script Pipeline status',
            subtitle: 'Move stalled drafts to Done',
            prompt: `Review all my saved scripts across pipeline stages and recommend which script to film today for fastest momentum.`,
            iconKey: 'grid',
          },
          {
            id: 'st-scr-v1-sound',
            title: 'Add SFX & pacing markers',
            subtitle: 'Breath & music drops',
            prompt: `Add [BEAT], [SFX], and [VISUAL CUT] pacing markers onto my current script so it reads naturally on Teleprompter.`,
            iconKey: 'trend',
          },
          {
            id: 'st-scr-v1-vault',
            title: 'Save Hook -> Swipe Vault',
            subtitle: 'Keep repeatable opener',
            prompt: `Save the best hook structure from my Script Studio library into Swipe Vault for future reuse.`,
            iconKey: 'layers',
          },
          {
            id: 'st-scr-v1-part2',
            title: 'Pitch Part 2 sequel script',
            subtitle: 'Capture returning viewers',
            prompt: `Draft a natural Part 2 follow-up premise that rewards commenters on my current script.`,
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
            title: 'Turn top Note -> Reel Script',
            subtitle: 'Save directly to Script Studio',
            prompt: `Read my pinned and recent Idea Notes, pick the highest-potential spark, and draft a full 45-second Reel script in Script Studio.`,
            iconKey: 'film',
          },
          {
            id: 'notes-cluster',
            title: 'Cluster Notes into 3 Pillars',
            subtitle: 'Organize raw thoughts + #tags',
            prompt: `Analyze all my written Idea Notes and group them into 3 clear content pillars with recommended #hashtags and next steps.`,
            iconKey: 'grid',
          },
          {
            id: 'notes-board',
            title: 'Send best Note to Board',
            subtitle: 'Start visual strategy card',
            prompt: `Take my strongest Idea Note and drop it onto my active Strategy Board's Inspiration group.`,
            iconKey: 'layers',
          },
          {
            id: 'notes-hooks',
            title: 'Upgrade Notes into 0-3s Hooks',
            subtitle: '5 scroll-stopping cold opens',
            prompt: `Rewrite my latest Idea Notes into 5 punchy 0-3s spoken hooks ready to shoot.`,
            iconKey: 'quote',
          },
          {
            id: 'notes-schedule',
            title: 'Turn Notes into shoot week',
            subtitle: 'Book 3 calendar slots',
            prompt: `Pick the 3 most shoot-ready Idea Notes and schedule them onto my calendar this coming week.`,
            iconKey: 'calendar',
          },
          {
            id: 'notes-reels',
            title: 'Find IG Reels matching Notes',
            subtitle: 'Visual pacing references',
            prompt: `Find 4 live playable Instagram Reels related to the ideas inside my recent Idea Notes.`,
            iconKey: 'trend',
          },
        ],
        [
          {
            id: 'notes-v1-carousel',
            title: 'Combine 3 Notes -> Carousel',
            subtitle: '7-slide framework deck',
            prompt: `Combine related insights from my Idea Notes into a clean 7-slide Carousel draft in Carousel Studio.`,
            iconKey: 'layers',
          },
          {
            id: 'notes-v1-add',
            title: 'Capture 3 fresh Idea Notes',
            subtitle: `Tailored to ${nicheShort}`,
            prompt: `Generate 3 crisp, ready-to-film Idea Notes in ${nicheLabel} for ${safeBrand} and save them into Idea Notes.`,
            iconKey: 'quote',
          },
          {
            id: 'notes-v1-vault',
            title: 'Promote Note -> Swipe Vault',
            subtitle: 'Save reusable hook asset',
            prompt: `Archive my sharpest hook Idea Note into Swipe Vault so it stays reusable across boards.`,
            iconKey: 'grid',
          },
          {
            id: 'notes-v1-studio',
            title: 'Draft Content Studio post',
            subtitle: 'From pinned note + hashtags',
            prompt: `Turn my top Idea Note into a publish-ready Content Studio post with caption & CTA.`,
            iconKey: 'film',
          },
          {
            id: 'notes-v1-contrarian',
            title: 'Sharpen contrarian edge',
            subtitle: 'Challenge safe drafts',
            prompt: `Pick the safest-sounding note in my Idea Notes and show 3 ways to sharpen its point of view.`,
            iconKey: 'users',
          },
          {
            id: 'notes-v1-live',
            title: 'Live trend check on Notes',
            subtitle: 'Validate timely angles',
            prompt: `Check live short-form trends in ${nicheLabel} that intersect with my active Idea Notes right now.`,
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
            title: '3 Contrarian Video Concepts',
            subtitle: 'And save to workspace',
            prompt: `Brainstorm 3 contrarian, high-retention video angles for ${safeBrand} (${nicheLabel}) built to fix ${bottleneck} and save them.`,
            iconKey: 'quote',
          },
          {
            id: 'bs-visual-hooks',
            title: 'Visual-first Frame-1 setups',
            subtitle: 'Props, motion & lighting',
            prompt: `Give me 5 zero-cliché visual Frame-1 hook setups for ${nicheLabel} where the camera action hooks viewers before speaking.`,
            iconKey: 'film',
          },
          {
            id: 'bs-vault',
            title: 'Save best sparks to Vault',
            subtitle: 'Build inspiration bank',
            prompt: `Take our strongest brainstormed concept for ${safeBrand} and save a structured breakdown into Swipe Vault.`,
            iconKey: 'layers',
          },
          {
            id: 'bs-board',
            title: 'Drop Brainstorm onto Board',
            subtitle: 'Add to Inspiration group',
            prompt: `Brainstorm a 3-beat video concept from my recent Brainstorm session and drop it as a card onto my Strategy Board.`,
            iconKey: 'grid',
          },
          {
            id: 'bs-reels',
            title: 'Scout live Reels for proof',
            subtitle: 'Playable niche examples',
            prompt: `Find 4 live playable Instagram Reels in ${nicheLabel} demonstrating bold storytelling mechanics right now.`,
            iconKey: 'trend',
          },
          {
            id: 'bs-series',
            title: 'Spin 1 thought -> 5-Day Series',
            subtitle: 'Daily upload momentum',
            prompt: `Turn 1 core theme in ${nicheLabel} into a 5-episode connected Instagram Reels sprint for ${safeBrand}.`,
            iconKey: 'calendar',
          },
        ],
        [
          {
            id: 'bs-v1-script',
            title: 'Brainstorm -> Full 45s Script',
            subtitle: 'Instant draft in Script Studio',
            prompt: `Pick the strongest angle from my Brainstorm history and write a complete 45-second Reel script draft in Script Studio.`,
            iconKey: 'film',
          },
          {
            id: 'bs-v1-carousel',
            title: 'Brainstorm -> Carousel Deck',
            subtitle: '7-slide visual framework',
            prompt: `Turn our sharpest brainstorm insight into a 7-slide Carousel draft in Carousel Studio.`,
            iconKey: 'layers',
          },
          {
            id: 'bs-v1-cross',
            title: 'Steal from adjacent niches',
            subtitle: 'Fresh format cross-pollination',
            prompt: `Borrow 3 viral storytelling structures from cinema, sports, or architecture and adapt them to ${nicheLabel} for ${safeBrand}.`,
            iconKey: 'users',
          },
          {
            id: 'bs-v1-pain',
            title: 'Audience friction brainstorm',
            subtitle: 'What viewers actually struggle with',
            prompt: `List 5 subtle frustrations my target audience feels in ${nicheLabel} and turn each into a punchy Reel title.`,
            iconKey: 'quote',
          },
          {
            id: 'bs-v1-studio',
            title: 'Queue concept -> Content Studio',
            subtitle: 'Caption + multi-platform ready',
            prompt: `Package our top brainstorm concept as a Content Studio post for ${safeBrand}.`,
            iconKey: 'grid',
          },
          {
            id: 'bs-v1-cal',
            title: 'Schedule brainstorm sprint',
            subtitle: 'Reserve shoot blocks',
            prompt: `Schedule 2 filming blocks this week on my calendar from my top brainstormed ideas.`,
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
            title: 'What should I film today?',
            subtitle: 'Highest-ROI shoot from HQ',
            prompt: `Look across my Today Planner calendar, pinned notes, and active scripts—tell me the single highest-ROI piece to film or finish today and why.`,
            iconKey: 'calendar',
          },
          {
            id: 'hq-week',
            title: 'Fill empty week slots cleanly',
            subtitle: '3 balanced uploads',
            prompt: `Inspect my upcoming week's calendar gaps and schedule 2 Instagram Reels + 1 Carousel tailored to ${safeBrand} (${nicheLabel}).`,
            iconKey: 'grid',
          },
          {
            id: 'hq-batch',
            title: '2-hour shoot day plan',
            subtitle: 'Film 3 pieces in 1 setup',
            prompt: `Organize my upcoming calendar tasks and draft scripts into a fast 2-hour filming batch plan.`,
            iconKey: 'film',
          },
          {
            id: 'hq-hooks',
            title: hasViralDNA ? 'Remix my viral DNA' : 'Fix my #1 bottleneck',
            subtitle: hasViralDNA ? 'Build on proven winners' : `Focus: ${bottleneck.slice(0, 28)}`,
            prompt: hasViralDNA
              ? `Using my proven viral video learnings and ${nicheLabel}, give me 5 fresh 0-3s hooks for this week's uploads.`
              : `Give me 5 high-contrast 0-3s hooks for ${safeBrand} built to solve ${bottleneck}.`,
            iconKey: 'quote',
          },
          {
            id: 'hq-reels',
            title: 'Scout fresh IG Reels today',
            subtitle: `Live in ${nicheShort}`,
            prompt: `Find 4 live playable Instagram Reels in ${nicheLabel} to spark today's filming session.`,
            iconKey: 'trend',
          },
          {
            id: 'hq-studio',
            title: 'Sync ready work -> Studio',
            subtitle: 'Queue caption + CTA',
            prompt: `Turn my top priority note or script on Today HQ into a publish-ready Content Studio post.`,
            iconKey: 'layers',
          },
        ],
        [
          {
            id: 'hq-v1-resched',
            title: 'Rebalance overdue calendar',
            subtitle: 'Clean weekly flow',
            prompt: `Check my unfinished calendar tasks and help me reschedule the key script cleanly into next Monday.`,
            iconKey: 'calendar',
          },
          {
            id: 'hq-v1-pulse',
            title: 'Morning IG Pulse checkup',
            subtitle: 'Views + hook tweaks',
            prompt: `Summarize what my workspace & IG metrics say should change in this week's content hooks.`,
            iconKey: 'trend',
          },
          {
            id: 'hq-v1-note',
            title: 'Turn pinned Note -> Script',
            subtitle: 'Move spark into production',
            prompt: `Pick my best pinned Idea Note and turn it into a 45-second script draft in Script Studio.`,
            iconKey: 'film',
          },
          {
            id: 'hq-v1-car',
            title: 'Quick Carousel from HQ',
            subtitle: '7-slide educational asset',
            prompt: `Draft a 7-slide Instagram Carousel from my top active note or board theme for ${safeBrand}.`,
            iconKey: 'layers',
          },
          {
            id: 'hq-v1-vault',
            title: 'Save today’s best insight',
            subtitle: 'Archive to Swipe Vault',
            prompt: `Generate 2 high-leverage hook templates for this week and store them in Swipe Vault.`,
            iconKey: 'grid',
          },
          {
            id: 'hq-v1-creators',
            title: 'Study 3 niche standouts',
            subtitle: 'Pacing & framing cues',
            prompt: `Share 3 storytelling techniques currently winning in ${nicheLabel} that ${safeBrand} can film solo today.`,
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
          title: '5 Slide-1 cover hooks',
          subtitle: 'Boost swipe-through rate',
          prompt: `Look at my active deck in Carousel Studio and write 5 sharper Slide-1 headlines for ${safeBrand}.`,
          iconKey: 'quote',
        },
        {
          id: 'carsec-new',
          title: 'Create a 7-slide Carousel',
          subtitle: `Built for ${nicheShort}`,
          prompt: `Create and save a complete 7-slide Instagram Carousel draft for ${safeBrand} in ${nicheLabel} focused on saves & shares.`,
          iconKey: 'layers',
        },
        {
          id: 'carsec-reel',
          title: 'Adapt deck -> 45s Reel',
          subtitle: 'Cross-format script',
          prompt: `Turn my current Carousel deck into a fast-paced 45-second Instagram Reel script in Script Studio.`,
          iconKey: 'film',
        },
        {
          id: 'carsec-caption',
          title: 'Caption + DM keyword CTA',
          subtitle: 'Publish-ready copy',
          prompt: `Write a high-converting caption and pinned comment CTA for my active Carousel deck.`,
          iconKey: 'grid',
        },
        {
          id: 'carsec-vault',
          title: 'Save structure -> Swipe Vault',
          subtitle: 'Reusable deck blueprint',
          prompt: `Archive the strongest slide-by-slide framework from my Carousels into Swipe Vault.`,
          iconKey: 'users',
        },
        {
          id: 'carsec-sched',
          title: 'Schedule Carousel upload',
          subtitle: 'Lock publish day',
          prompt: `Schedule my active Carousel deck onto the optimal day this coming week.`,
          iconKey: 'calendar',
        },
      ];

    case 'storyboard':
    case 'scenes':
    case 'director':
      return [
        {
          id: 'prod-shots',
          title: 'Shot-by-shot camera plan',
          subtitle: 'Framing, focal length & light',
          prompt: `Look at my active ${activeViewLabel} setup and generate a crisp 6-shot vertical filming plan with lighting & movement cues for ${safeBrand}.`,
          iconKey: 'film',
        },
        {
          id: 'prod-open',
          title: 'Visual 0-3s Frame-1 direction',
          subtitle: 'Hook before speaking',
          prompt: `Design 3 striking opening visual frames (camera movement + practical light + subject action) tailored to ${nicheLabel}.`,
          iconKey: 'quote',
        },
        {
          id: 'prod-broll',
          title: 'Low-gear solo B-roll list',
          subtitle: 'Fast solo shoot',
          prompt: `Create a high-craft solo filming setup checklist requiring minimal gear for ${safeBrand}.`,
          iconKey: 'grid',
        },
        {
          id: 'prod-reels',
          title: 'Find visual lighting IG Reels',
          subtitle: 'Playable cinematography refs',
          prompt: `Find 4 live playable Instagram Reels demonstrating moody visual framing or crisp pacing in ${nicheLabel}.`,
          iconKey: 'trend',
        },
        {
          id: 'prod-script',
          title: 'Sync scenes -> Script Studio',
          subtitle: 'Lock spoken beats',
          prompt: `Turn my current scene & shot plan into a matched voiceover/spoken script draft in Script Studio.`,
          iconKey: 'layers',
        },
        {
          id: 'prod-cal',
          title: 'Book shoot block on Calendar',
          subtitle: 'Lock location & prep',
          prompt: `Schedule a dedicated shoot block on my calendar with location & gear reminders.`,
          iconKey: 'calendar',
        },
      ];

    case 'sound':
      return [
        {
          id: 'snd-pacing',
          title: 'Music tempo & cut timing',
          subtitle: 'Sync edits to beats',
          prompt: `Recommend music BPM ranges, ambient textures, and SFX transitions tailored to ${safeBrand}'s ${nicheLabel} style.`,
          iconKey: 'trend',
        },
        {
          id: 'snd-silence',
          title: 'Pattern-interrupt audio cues',
          subtitle: 'Hook via sound drop',
          prompt: `Give me 5 audio transition tricks (risers, silence drops, room tone switches) for the first 3 seconds of a Reel.`,
          iconKey: 'quote',
        },
        {
          id: 'snd-card',
          title: 'Save audio ref -> Board card',
          subtitle: 'Add to Inspiration group',
          prompt: `Create a sonic inspiration card summarizing sound & music cues for my active Strategy Board.`,
          iconKey: 'grid',
        },
        {
          id: 'snd-script',
          title: 'Add SFX cues -> Script',
          subtitle: 'Teleprompter rhythm',
          prompt: `Annotate my latest script with exact [SFX] and music swell cues to sharpen retention.`,
          iconKey: 'film',
        },
        {
          id: 'snd-reels',
          title: 'Scout sound-driven IG Reels',
          subtitle: 'Study audio-led pacing',
          prompt: `Find 4 playable Instagram Reels in ${nicheLabel} that use sound design exceptionally well.`,
          iconKey: 'layers',
        },
        {
          id: 'snd-vault',
          title: 'Archive sound guide -> Vault',
          subtitle: 'Reusable audio recipe',
          prompt: `Save a clean sound design checklist for ${safeBrand} into my Swipe Vault.`,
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
        title: 'Audit 5 fresh cold opens',
        subtitle: '0-3s scroll stoppers',
        prompt: `Write 5 high-contrast 0-3s cold opens for ${safeBrand} (${nicheLabel}) specifically built for ${activeViewLabel}.`,
        iconKey: 'quote',
      },
      {
        id: 'v1-story',
        title: 'Build 3-part mini-series',
        subtitle: 'Multi-episode retention arc',
        prompt: `Design a 3-episode Instagram Reels mini-series for ${safeBrand} in ${nicheLabel} where every ending bridges into the next upload.`,
        iconKey: 'layers',
      },
      {
        id: 'v1-broll',
        title: 'Shot list + lighting plan',
        subtitle: 'Fast solo shoot guide',
        prompt: `Create a high-craft solo filming checklist (camera angles, key light, B-roll hits) for my next ${nicheLabel} Reel.`,
        iconKey: 'film',
      },
      {
        id: 'v1-live',
        title: 'Scout trending visual hooks',
        subtitle: `Live in ${nicheShort}`,
        prompt: `Find 4 live playable Reels in ${nicheLabel} using striking Frame-1 visual hooks that ${safeBrand} can adapt.`,
        iconKey: 'trend',
      },
      {
        id: 'v1-vault',
        title: 'Generate 2 Swipe Vault items',
        subtitle: 'Save fresh niche refs',
        prompt: `Generate 2 high-retention hook/format breakdowns for ${nicheLabel} and save them into my Swipe Vault.`,
        iconKey: 'grid',
      },
      {
        id: 'v1-batch',
        title: '2-hour batch shoot plan',
        subtitle: 'Record 4 pieces at once',
        prompt: `Create a 2-hour studio batch-shooting schedule to produce 3 Reels and 1 Carousel for ${safeBrand} this week.`,
        iconKey: 'calendar',
      },
    ];
  }

  if (variant === 2) {
    return [
      {
        id: 'v2-contrarian',
        title: 'Contrarian myth-buster',
        subtitle: 'Challenge crowded advice',
        prompt: `Give me 4 contrarian myth-busting Reel concepts for ${safeBrand} in ${nicheLabel} that spark thoughtful comments.`,
        iconKey: 'quote',
      },
      {
        id: 'v2-sound',
        title: 'Sound design & pacing mix',
        subtitle: 'Rhythm every 2.5 seconds',
        prompt: `Design a pacing and sound-cue blueprint (SFX, music drops, silence beats) for a 20-second cinematic Reel for ${safeBrand}.`,
        iconKey: 'film',
      },
      {
        id: 'v2-cta',
        title: 'DM & follower triggers',
        subtitle: 'Convert views to loyal fans',
        prompt: `Write 5 natural end-of-video CTAs and pinned comments for ${safeBrand} (${nicheLabel}) that earn saves and follows without sounding salesy.`,
        iconKey: 'users',
      },
      {
        id: 'v2-board',
        title: `Synthesize ${activeViewLabel}`,
        subtitle: 'Connect cards into 1 plan',
        prompt: `Analyze everything in my active ${activeViewLabel} workspace for ${safeBrand}, then recommend the highest-conviction shoot today.`,
        iconKey: 'grid',
      },
      {
        id: 'v2-repurpose',
        title: '1 Hero Shoot -> Studio Batch',
        subtitle: 'Create Content Studio posts',
        prompt: `Show how ${safeBrand} can turn 1 core ${nicheLabel} filming session into 2 ready Content Studio posts and save them.`,
        iconKey: 'layers',
      },
      {
        id: 'v2-trends',
        title: 'Study breakout Reels live',
        subtitle: 'Current format winners',
        prompt: `Search live for top-performing short-form storytelling examples in ${nicheLabel} and explain why they hold attention.`,
        iconKey: 'trend',
      },
    ];
  }

  return [
    {
      id: 'def-board',
      title: `What's in ${activeViewLabel}?`,
      subtitle: 'Quick strategic read',
      prompt: `Give me a quick strategic read of my current ${activeViewLabel} workspace for ${safeBrand} (${nicheLabel}) and tell me the #1 piece to create next.`,
      iconKey: 'grid',
    },
    {
      id: 'def-hook',
      title: hasViralDNA ? 'Remix my viral DNA' : 'Fix my #1 bottleneck',
      subtitle: hasViralDNA ? 'Build on proven winners' : `Focus: ${bottleneck.slice(0, 28)}`,
      prompt: hasViralDNA
        ? `Using my proven viral video learnings and ${nicheLabel} positioning, give me 5 fresh 0-3s hooks that build on what already worked for ${safeBrand}.`
        : `Look across my active ${safeBrand} workspace (${nicheLabel}) and give me 5 strong 0-3s hooks built specifically to overcome ${bottleneck}.`,
      iconKey: 'quote',
    },
    {
      id: 'def-breakout',
      title: 'Find breakout IG Reels',
      subtitle: `Live ${nicheShort} refs`,
      prompt: `Find 4 live playable Instagram Reels for ${safeBrand} focused on ${nicheLabel} and high-retention creator formats.`,
      iconKey: 'trend',
    },
    {
      id: 'def-creators',
      title: 'Formats to study next',
      subtitle: `Winning in ${nicheShort}`,
      prompt: `Recommend 5 repeatable short-form storytelling frameworks and pacing structures ${safeBrand} should test in ${nicheLabel}.`,
      iconKey: 'users',
    },
    {
      id: 'def-reel',
      title: 'Draft a 45s Reel script',
      subtitle: 'In your Brand Voice DNA',
      prompt: `Write a high-retention 45-second Instagram Reel script for ${safeBrand} (${nicheLabel}) tailored to my active growth goal and voice DNA.`,
      iconKey: 'film',
    },
    {
      id: 'def-week',
      title: 'Plan this week’s uploads',
      subtitle: 'Reels + Carousel cadence',
      prompt: `Build a tight 3-post weekly upload plan (2 Instagram Reels + 1 Carousel) for ${safeBrand} (${nicheLabel}) using my active studio assets.`,
      iconKey: 'calendar',
    },
  ];
}
