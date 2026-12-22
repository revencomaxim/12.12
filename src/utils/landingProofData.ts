import type { StudioCanvasLayoutMode, StudioShelfId } from './scriptStudioUtils.ts';
import type { VideoRadarFormatId } from './videoRadarFormats.ts';
import {
  PUBLIC_FREE_STARTER_CREDITS,
  PUBLIC_PLANS,
  PUBLIC_TOOL_CREDIT_COSTS,
  formatEurCents,
  type PublicPlanTier,
} from './publicPricingCatalog.ts';

export const HERO_PREMISE_TITLE = 'Why 90% of moody night reels look muddy on set';
export const HERO_STORYBOARD_IMAGE_URL = '/storyboard-night-set-ref.webp';

export interface TalkingHeadBeatItem {
  time: string;
  section: string;
  spoken: string;
  cue: string;
}

export interface ShotListRowItem {
  id: string;
  shotNumber: string;
  time: string;
  framing: string;
  actionLighting: string;
  cutSfx: string;
  defaultFilmed?: boolean;
}

export interface StoryboardPairItem {
  time: string;
  voiceover: string;
  broll: string;
  overlay: string;
}

export interface DualRoleLineItem {
  id: string;
  time: string;
  speaker: 'CLIENT' | 'EDITOR';
  eyeline: string;
  line: string;
  cue: string;
}

export interface HeroFormatPreviewModeData {
  mode: StudioCanvasLayoutMode;
  tabLabel: string;
  shelfLabel: string;
  studioTabs: readonly [string, string, string];
  formatBadge: string;
  audioBadge: string;
  criticBadge: string;
  talkingHeadBeats?: readonly TalkingHeadBeatItem[];
  shotListItems?: readonly ShotListRowItem[];
  storyboardPairs?: readonly StoryboardPairItem[];
  dualRoleLines?: readonly DualRoleLineItem[];
  storyboardRefFrame?: {
    imageUrl: string;
    alt: string;
    caption: string;
    creditCost: number;
  };
}

export const HERO_FORMAT_PREVIEW_ORDER: readonly StudioCanvasLayoutMode[] = [
  'talking_head',
  'shot_list',
  'hybrid_storyboard',
  'dual_role_script',
] as const;

export const HERO_FORMAT_PREVIEWS: Readonly<
  Record<StudioCanvasLayoutMode, HeroFormatPreviewModeData>
> = Object.freeze({
  talking_head: {
    mode: 'talking_head',
    tabLabel: 'Talking Head',
    shelfLabel: 'Scripts Shelf',
    studioTabs: ['Write', 'Shoot', 'Teleprompter'],
    formatBadge: 'Talking Head · 34s',
    audioBadge: 'Spoken Direct-to-Camera',
    criticBadge: 'Critic Gate 91/100 · Pass',
    talkingHeadBeats: [
      {
        time: '0:00–0:03',
        section: 'HOOK',
        spoken:
          'Your night reels look muddy because your overhead room light is killing your shadows — not because you need a €3,000 camera.',
        cue: '28mm handheld · lean into key lamp, deadpan pace',
      },
      {
        time: '0:03–0:14',
        section: 'PROOF ON SET',
        spoken:
          'Watch what happens when I kill the ceiling bulb and leave one €18 warm desk lamp 45 degrees off my cheek.',
        cue: 'Snap ceiling switch on beat · lock exposure -0.7 EV',
      },
      {
        time: '0:14–0:27',
        section: 'FIX',
        spoken:
          'Drop ISO before you touch color grading. Keep a dark corner behind your shoulder so skin tone separates cleanly.',
        cue: 'Punch-in 112% on "Drop ISO" · subtle room-tone bed',
      },
    ],
  },
  shot_list: {
    mode: 'shot_list',
    tabLabel: 'Shot List',
    shelfLabel: 'Shot Lists Shelf',
    studioTabs: ['Shot List', 'On-Set', 'Cue Sheet'],
    formatBadge: 'Cinematic B-Roll · 28s',
    audioBadge: 'Music + SFX Only',
    criticBadge: 'Critic Gate 92/100 · Pass',
    shotListItems: [
      {
        id: 'shot-01',
        shotNumber: 'Shot 01',
        time: '0:00–0:03',
        framing: '28mm low-angle gimbal push-in',
        actionLighting:
          'Overhead LED off; single 2700K practical desk lamp hits brushed steel matte box',
        cutSfx: 'Hard cut on lamp click · sub-bass drop',
        defaultFilmed: true,
      },
      {
        id: 'shot-02',
        shotNumber: 'Shot 02',
        time: '0:03–0:08',
        framing: '50mm macro rack focus on aperture ring',
        actionLighting:
          'Hand twists ND filter 3 stops darker; warm tungsten rim kisses knuckles',
        cutSfx: 'Mechanical lens click SFX · whip pan right',
        defaultFilmed: false,
      },
      {
        id: 'shot-03',
        shotNumber: 'Shot 03',
        time: '0:08–0:14',
        framing: '24mm over-shoulder monitor reveal',
        actionLighting:
          'Camera tilts from shadow desk to crisp amber highlight waveform on 5-inch monitor',
        cutSfx: 'Beat match snare hit · hold 1.2s clean tail',
        defaultFilmed: false,
      },
    ],
    storyboardRefFrame: {
      imageUrl: HERO_STORYBOARD_IMAGE_URL,
      alt: '9:16 vertical storyboard reference frame of a moody dark film set lit by a warm tungsten desk lamp',
      caption: 'Shot 01 · 9:16 Ref Frame',
      creditCost: PUBLIC_TOOL_CREDIT_COSTS.storyboardFrame,
    },
  },
  hybrid_storyboard: {
    mode: 'hybrid_storyboard',
    tabLabel: 'Storyboard',
    shelfLabel: 'Storyboards Shelf',
    studioTabs: ['Storyboard', 'Shoot', 'VO Booth'],
    formatBadge: 'Voiceover + B-Roll · 38s',
    audioBadge: 'VO Booth + 9:16 Visuals',
    criticBadge: 'Critic Gate 91/100 · Pass',
    storyboardPairs: [
      {
        time: '0:00–0:04',
        voiceover:
          'Every muddy night reel makes the same lighting mistake in the first ten seconds on set.',
        broll: 'Wide shot: flat ceiling light washing out dark studio desk',
        overlay: 'MISTAKE #1: FLAT OVERHEAD LIGHT',
      },
      {
        time: '0:04–0:12',
        voiceover:
          'Kill the room light, drop exposure two-thirds of a stop, and let one warm practical lamp carve depth.',
        broll: 'Flip ceiling switch -> instant amber key on matte camera rig',
        overlay: '-0.7 EV · 2700K PRACTICAL',
      },
      {
        time: '0:12–0:22',
        voiceover:
          'Now your shadows hold actual black in the grade instead of green digital noise.',
        broll: 'Tight crop on clean shadow roll-off in timeline preview',
        overlay: 'CLEAN SHADOW ROLL-OFF',
      },
    ],
  },
  dual_role_script: {
    mode: 'dual_role_script',
    tabLabel: '2-Role Skit',
    shelfLabel: 'Dialogue & Skits Shelf',
    studioTabs: ['Dialogue', 'Shoot', 'Cue Cards'],
    formatBadge: 'Skit / Character · 32s',
    audioBadge: '2 Roles · Batch-Shoot Filter',
    criticBadge: 'Critic Gate 90/100 · Pass',
    dualRoleLines: [
      {
        id: 'line-01',
        time: '0:00–0:04',
        speaker: 'CLIENT',
        eyeline: 'Look camera-left · overhead office glare',
        line: '"We shot this at midnight — why does it look like a noisy security camera?"',
        cue: 'Batch A · tight shoulder frame',
      },
      {
        id: 'line-02',
        time: '0:04–0:09',
        speaker: 'EDITOR',
        eyeline: 'Look camera-right · warm desk lamp key',
        line: '"Because you left the kitchen ceiling LED on and cranked auto-ISO to 12,800."',
        cue: 'Batch B · deadpan beat, tap monitor',
      },
      {
        id: 'line-03',
        time: '0:09–0:15',
        speaker: 'CLIENT',
        eyeline: 'Look camera-left · leans in',
        line: '"Cool, so you can fix that in Premiere in five minutes, right?"',
        cue: 'Batch A · freeze-frame cut on stare',
      },
    ],
  },
});

export interface ChatGptClicheLine {
  id: string;
  label: string;
  prefix: string;
  struckCliche: string;
  suffix: string;
  reason: string;
}

export interface DnaRewriteLine {
  id: string;
  time: string;
  section: string;
  text: string;
  groundedNote: string;
}

export const CHATGPT_VS_DNA_DIFF = Object.freeze({
  premise: 'Premise: "Why 90% of moody night reels look muddy on set"',
  genericHeader: 'Generic ChatGPT Output',
  genericSubline: 'No voice guardrails · no gear context · zero camera framing',
  genericLines: [
    {
      id: 'cg-1',
      label: 'HOOK',
      prefix: '"',
      struckCliche: 'Stop scrolling!',
      suffix: ' In today’s fast-paced world, lighting is a true game-changer that helps you unlock cinematic magic."',
      reason: 'AI opener cliché',
    },
    {
      id: 'cg-2',
      label: 'VISUALS',
      prefix: '[Visual cue: ',
      struckCliche: 'Show B-roll of camera',
      suffix: ' while talking smoothly about your setup.]',
      reason: 'Unshootable direction',
    },
    {
      id: 'cg-3',
      label: 'OUTRO',
      prefix: '"Like, comment, and ',
      struckCliche: 'follow for more',
      suffix: ' tips to take your content to the next level!"',
      reason: 'Generic filler CTA',
    },
  ] as readonly ChatGptClicheLine[],
  dnaHeader: 'YouTuMax Creator DNA + Critic Gate',
  dnaRules: [
    'Banned: game-changer, unlock, stop scrolling',
    'Gear: Handheld 28mm + warm practical lamp',
    'Real Proof Injected',
  ] as readonly string[],
  dnaCriticScore: 'Critic Gate 91/100 · Pass',
  dnaLines: [
    {
      id: 'dna-1',
      time: '0:00–0:03',
      section: 'HOOK',
      text: '"Your night reels look muddy because your ceiling light kills every shadow — not because of your sensor."',
      groundedNote: '0 banned words · direct creator voice',
    },
    {
      id: 'dna-2',
      time: '0:03–0:14',
      section: 'ON-SET PROOF + FRAMING',
      text: '"Kill the overhead LED and leave one €18 warm desk lamp 45° off cheek." Handheld 28mm, -0.7 EV, dark negative space behind shoulder.',
      groundedNote: 'Matches saved Creator DNA gear + real proof',
    },
    {
      id: 'dna-3',
      time: '0:14–0:24',
      section: 'PAYOFF',
      text: '"Save this lighting setup before your next night shoot — clean shadow roll-off straight out of camera."',
      groundedNote: 'Earned payoff · zero filler',
    },
  ] as readonly DnaRewriteLine[],
});

export interface CreditCalculatorPreset {
  id: string;
  label: string;
  reelsPerMonth: number;
  note: string;
}

export const CREDIT_CALCULATOR_PRESETS: readonly CreditCalculatorPreset[] = Object.freeze([
  { id: '4-reels', label: '4 Reels / mo', reelsPerMonth: 4, note: '1 Reel per week · testing' },
  { id: '12-reels', label: '12 Reels / mo', reelsPerMonth: 12, note: '3 Reels per week · solo creator' },
  { id: '30-reels', label: '30 Reels / mo', reelsPerMonth: 30, note: 'Daily creator cadence' },
  { id: '60-reels', label: '60+ Reels / mo', reelsPerMonth: 60, note: 'High-volume & multi-channel' },
]);

export interface CreditCalculatorRecommendation {
  reelsPerMonth: number;
  baseCreditsNeeded: number;
  offsetCreditsPerReel: number;
  recommendedTier: PublicPlanTier;
  planName: string;
  allowanceSummary: string;
  headroomNote: string;
}

export function recommendPlanForMonthlyReels(
  reelsPerMonth: number
): CreditCalculatorRecommendation {
  const safeReels = Math.max(1, Math.round(reelsPerMonth));
  const baseCreditsNeeded = safeReels * PUBLIC_TOOL_CREDIT_COSTS.expressAdapt;
  const offsetCreditsPerReel = PUBLIC_TOOL_CREDIT_COSTS.expressAdaptWithBreakdownOffset;

  let recommendedTier: PublicPlanTier;
  let allowanceSummary: string;
  let headroomNote: string;

  const starterMonthlyLabel = formatEurCents(PUBLIC_PLANS.starter.monthlyPriceCents, {
    trimWholeEuros: true,
  });
  const starterYearlyLabel = formatEurCents(PUBLIC_PLANS.starter.yearlyEffectiveMonthlyCents, {
    trimWholeEuros: true,
  });
  const proMonthlyLabel = formatEurCents(PUBLIC_PLANS.pro.monthlyPriceCents, {
    trimWholeEuros: true,
  });
  const proYearlyLabel = formatEurCents(PUBLIC_PLANS.pro.yearlyEffectiveMonthlyCents, {
    trimWholeEuros: true,
  });
  const studioMonthlyLabel = formatEurCents(PUBLIC_PLANS.studio.monthlyPriceCents, {
    trimWholeEuros: true,
  });
  const studioYearlyLabel = formatEurCents(PUBLIC_PLANS.studio.yearlyEffectiveMonthlyCents, {
    trimWholeEuros: true,
  });

  if (baseCreditsNeeded <= PUBLIC_FREE_STARTER_CREDITS) {
    recommendedTier = 'free';
    allowanceSummary = `${PUBLIC_FREE_STARTER_CREDITS} starter credits included (€0 forever)`;
    headroomNote = `Covers up to ${Math.floor(PUBLIC_FREE_STARTER_CREDITS / PUBLIC_TOOL_CREDIT_COSTS.expressAdapt)} full adaptations free — upgrade to Starter (${starterMonthlyLabel}/mo) whenever you post weekly.`;
  } else if (baseCreditsNeeded <= PUBLIC_PLANS.starter.monthlyCredits) {
    recommendedTier = 'starter';
    const remaining = PUBLIC_PLANS.starter.monthlyCredits - baseCreditsNeeded;
    allowanceSummary = `${PUBLIC_PLANS.starter.monthlyCredits} cr / month (${starterMonthlyLabel}/mo or ${starterYearlyLabel}/mo yearly)`;
    headroomNote = `Leaves ${remaining} cr / mo for live VideoRadar scouts, Deep Breakdowns (2 cr), or 9:16 storyboard frames (5 cr).`;
  } else if (baseCreditsNeeded <= PUBLIC_PLANS.pro.monthlyCredits) {
    recommendedTier = 'pro';
    const remaining = PUBLIC_PLANS.pro.monthlyCredits - baseCreditsNeeded;
    allowanceSummary = `${PUBLIC_PLANS.pro.monthlyCredits} cr / month (${proMonthlyLabel}/mo or ${proYearlyLabel}/mo yearly)`;
    headroomNote = `Leaves ${remaining} cr / mo for Creator DNA profiles, 2K Visual Studio frames, and Deep Breakdowns.`;
  } else {
    recommendedTier = 'studio';
    const remaining = PUBLIC_PLANS.studio.monthlyCredits - baseCreditsNeeded;
    allowanceSummary = `${PUBLIC_PLANS.studio.monthlyCredits.toLocaleString('en-US')} cr / month (${studioMonthlyLabel}/mo or ${studioYearlyLabel}/mo yearly)`;
    headroomNote = `Leaves ${Math.max(0, remaining)} cr / mo for multi-brand DNA, daily scouting, and storyboard frames.`;
  }

  return {
    reelsPerMonth: safeReels,
    baseCreditsNeeded,
    offsetCreditsPerReel,
    recommendedTier,
    planName: PUBLIC_PLANS[recommendedTier].name,
    allowanceSummary,
    headroomNote,
  };
}

export interface ProductionShelfFormatTag {
  id: VideoRadarFormatId;
  label: string;
}

export interface ProductionShelfShowcaseItem {
  shelfId: StudioShelfId;
  label: string;
  tabs: readonly [string, string, string];
  summary: string;
  formats: readonly ProductionShelfFormatTag[];
  signatureFeature: string;
  deliverablePreviewTitle: string;
  deliverableLines: readonly string[];
}

export const PRODUCTION_SHELVES_SHOWCASE: readonly ProductionShelfShowcaseItem[] = Object.freeze([
  {
    shelfId: 'scripts',
    label: 'Scripts',
    tabs: ['Write', 'Shoot', 'Teleprompter'],
    summary:
      'Direct-to-camera spoken hooks, beat timing, delivery cues, and clean full-screen teleprompter readouts.',
    formats: [{ id: 'talking_head', label: 'Talking Head' }],
    signatureFeature: 'Word-paced Teleprompter + Creator DNA voice rules',
    deliverablePreviewTitle: 'Spoken Canvas + Clean Teleprompter',
    deliverableLines: [
      '0:00–0:03 HOOK · Direct camera line + vocal inflection cue',
      '0:03–0:24 BODY · Proof beat with punch-in camera notes',
      '0:24–0:32 OUTRO · Clean payoff + saved Creator DNA tone',
    ],
  },
  {
    shelfId: 'shot_lists',
    label: 'Shot Lists',
    tabs: ['Shot List', 'On-Set', 'Cue Sheet'],
    summary:
      'Visual-first shot plans with lens framing, lighting setup, cut/SFX triggers, filmed checkmarks, and optional 9:16 stills.',
    formats: [
      { id: 'cinematic_broll', label: 'Cinematic B-Roll' },
      { id: 'before_after', label: 'Before & After' },
      { id: 'pov_day_in_life', label: 'POV / Day-in-Life' },
    ],
    signatureFeature: 'On-Set filmed checklist + optional 9:16 Reference Frame (5 cr)',
    deliverablePreviewTitle: 'Shot Table + On-Set Filming Checklist',
    deliverableLines: [
      'Shot 01 · 28mm low-angle push-in · 2700K desk lamp · Sub drop',
      'Shot 02 · 50mm macro ND ring twist · Whip pan right on click',
      'Shot 03 · 24mm over-shoulder monitor reveal · Hold 1.2s tail',
    ],
  },
  {
    shelfId: 'storyboards',
    label: 'Storyboards',
    tabs: ['Storyboard', 'Shoot', 'VO Booth'],
    summary:
      'Side-by-side Voiceover + B-Roll pairs built for narrated essays, breakdowns, tutorials, listicles, and split-screen comparisons.',
    formats: [
      { id: 'voiceover_broll', label: 'Voiceover + B-Roll' },
      { id: 'storytelling_minidoc', label: 'Storytelling / Mini-Doc' },
      { id: 'tutorial_breakdown', label: 'Tutorial / Breakdown' },
      { id: 'listicle_tips', label: 'Listicle / Rapid Tips' },
      { id: 'split_screen_comparison', label: 'Split-Screen / Vs' },
    ],
    signatureFeature: 'Audio-first VO Booth + paired B-roll & optional 9:16 stills (5 cr)',
    deliverablePreviewTitle: 'Paired VO Booth + Visual Storyboard',
    deliverableLines: [
      '0:00–0:04 VO + B-Roll · Overhead light mistake vs. key lamp cut',
      '0:04–0:14 VO + B-Roll · -0.7 EV exposure lock + on-screen callout',
      '0:14–0:26 VO + B-Roll · Waveform check + clean shadow roll-off',
    ],
  },
  {
    shelfId: 'dialogue_skits',
    label: 'Dialogue & Skits',
    tabs: ['Dialogue', 'Shoot', 'Cue Cards'],
    summary:
      'Multi-speaker scripts with opposite camera eyelines, character role labels, and batch-shoot filtering so you film Role A then Role B.',
    formats: [
      { id: 'street_interview', label: 'Street Interview' },
      { id: 'skit_character', label: 'Skit / Character' },
    ],
    signatureFeature: 'Batch-Shoot Role Filter (Film all Role A lines, then Role B)',
    deliverablePreviewTitle: 'Dual-Role Dialogue + Speaker Cue Cards',
    deliverableLines: [
      'CLIENT (Cam Left) · "Why does our midnight shoot look like CCTV?"',
      'EDITOR (Cam Right) · "You left the kitchen ceiling LED on at ISO 12,800."',
      'Batch Toggle · Isolate Role A or Role B cue cards while filming solo',
    ],
  },
]);

export interface LandingFaqItem {
  id: string;
  question: string;
  answer: string;
}

export const LANDING_FAQ_ITEMS: readonly LandingFaqItem[] = Object.freeze([
  {
    id: 'why-not-chatgpt',
    question: 'Why not just paste a transcript into ChatGPT?',
    answer:
      'ChatGPT only sees raw text — it misses visual pacing, camera framing, B-roll cuts, and your personal voice rules. YouTuMax runs multimodal breakdown on the actual Reel, enforces your Creator DNA (banned phrases, camera gear, proof points), routes to the right format shelf across all 11 video formats, and checks every draft through a Critic Gate before it hits your studio.',
  },
  {
    id: 'non-talking-head',
    question: 'Does it work if I shoot B-roll, POV, tutorials, or skits instead of talking head?',
    answer:
      'Yes. Express Adapt routes every Reel into the matching shelf across all 11 formats: Talking Head goes to Scripts (Write | Shoot | Teleprompter), B-Roll / POV / Before-After go to Shot Lists (Shot List | On-Set | Cue Sheet), Voiceover / Tutorials / Listicles / Split-Screen / Mini-Docs go to Storyboards (Storyboard | Shoot | VO Booth), and Interviews / Skits go to Dialogue & Skits with batch-shoot role filters.',
  },
  {
    id: 'credits-and-refunds',
    question: 'How do credits work, and what if an AI run fails?',
    answer: `Every metered action displays its exact credit cost before you click: Express Adapt is ${PUBLIC_TOOL_CREDIT_COSTS.expressAdapt} cr (dropping automatically to ${PUBLIC_TOOL_CREDIT_COSTS.expressAdaptWithBreakdownOffset} cr if you already paid ${PUBLIC_TOOL_CREDIT_COSTS.deepVisualBreakdown} cr for a Deep Visual Breakdown on that same Reel), and optional 9:16 Storyboard Reference Frames are ${PUBLIC_TOOL_CREDIT_COSTS.storyboardFrame} cr. If an AI or scrape run fails on our side, our Automatic Refund Shield returns the exact credit bucket immediately.`,
  },
  {
    id: 'free-without-card',
    question: 'What is included free without a credit card?',
    answer: `Free (€0 forever, no card required) includes ${PUBLIC_FREE_STARTER_CREDITS} non-expiring starter credits (enough for 6 full Express Adaptations), cached VideoRadar outlier browsing, Express Adapt across all 11 video formats, Brain V2 (1 tool step/turn), and unlimited 0 cr access to the Local Video Editor, Teleprompter, and On-Set Checklists.`,
  },
  {
    id: 'cancel-or-topup',
    question: 'Can I cancel anytime or buy top-up credits instead of upgrading?',
    answer:
      'Yes. Subscriptions are billed transparently in EUR via Stripe, and you can switch plans, download invoices, or cancel anytime inside the Billing portal. If you just have a busy shoot month, you can buy non-expiring Top-Up packs (+250 cr for €6.99 or +600 cr for €14.99) that are spent only after your monthly pool.',
  },
]);
