import { translateFromActiveLanguage } from '../i18n/activeUiLanguageStore.ts';
import { translateNicheFromActiveLanguage } from '../i18n/nicheLabels.ts';
import type {
  CalendarPlanCategory,
  CalendarPlanItem,
  IdeaNotePriority,
  ScriptBlueprint,
} from '../types/script';
import { getWeekDaysForOffset, type WeekDaySlot } from './weeklyPlanModel';

export interface SevenDayPostConcept {
  dayOffset: number; // 0..6 within current week
  pillar: string;
  hookTitle: string;
  formatLabel: string;
  filmingAngle: string;
  captionIdea: string;
  spokenHook: string;
  spokenBody: string;
  spokenCta: string;
}

export interface OnboardingSevenDayTaskDraft {
  dateKey: string;
  title: string;
  notes: string;
  category: CalendarPlanCategory;
  priority: IdeaNotePriority;
  linkToStarterScript?: boolean;
}

export interface PersonalizedSevenDayPlanResult {
  nicheLabel: string;
  weekDays: WeekDaySlot[];
  concepts: SevenDayPostConcept[];
  tasks: OnboardingSevenDayTaskDraft[];
  starterScript: ScriptBlueprint;
}

interface NicheSeedTemplate {
  match: RegExp;
  displayNiche: string;
  concepts: [SevenDayPostConcept, SevenDayPostConcept, SevenDayPostConcept, SevenDayPostConcept];
}

const NICHE_TEMPLATES: NicheSeedTemplate[] = [
  {
    match: /fitness|nutrition|workout|gym|health|wellness/i,
    displayNiche: 'Fitness & Nutrition',
    concepts: [
      {
        dayOffset: 0,
        pillar: 'Myth Buster',
        hookTitle: 'Stop doing 45-minute cardio before weights (do this instead)',
        formatLabel: 'Talking Head + B-Roll Proof',
        filmingAngle: 'Start mid-movement or holding your stopwatch for instant visual curiosity.',
        captionIdea: 'Save this before your next workout session.',
        spokenHook: 'If you still run 45 minutes before lifting, you are cutting your strength gains in half.',
        spokenBody: 'Flip the order: spend 30 focused minutes on compound lifts while glycogen is full, then finish with 12 minutes of incline walking so fat burn stays high without flattening your reps.',
        spokenCta: 'Comment PLAN and I will send you my 4-day split checklist.',
      },
      {
        dayOffset: 2,
        pillar: 'Quick Win Routine',
        hookTitle: '3-minute high-protein breakfast that keeps you full until 2 PM',
        formatLabel: 'Overhead POV Recipe Cut',
        filmingAngle: 'Show the finished plate in frame 1 before cutting back to step 1.',
        captionIdea: '42g protein in 3 minutes flat.',
        spokenHook: 'This 3-minute breakfast gives you 42 grams of protein with zero meal prep.',
        spokenBody: 'Two whole eggs, liquid egg whites, spinach, and cottage cheese folded over medium heat. Fast digestion, steady energy, zero mid-morning crash.',
        spokenCta: 'Save this for tomorrow morning.',
      },
      {
        dayOffset: 4,
        pillar: 'Behind the Method',
        hookTitle: 'How I structure 4 weekly workouts when life gets chaotic',
        formatLabel: 'Whiteboard / Notes Breakdown',
        filmingAngle: 'Tight waist-up framing with crisp on-screen day markers.',
        captionIdea: 'Consistency beats perfection every single week.',
        spokenHook: 'You do not need 6 days in the gym—you need 4 non-negotiable 35-minute sessions.',
        spokenBody: 'Anchor Monday and Thursday for upper body, Tuesday and Friday for lower body, and treat Wednesday as a recovery walk.',
        spokenCta: 'Follow for realistic training systems that actually stick.',
      },
      {
        dayOffset: 6,
        pillar: 'Sunday Reset',
        hookTitle: 'My 15-minute Sunday grocery & prep reset for effortless weekdays',
        formatLabel: 'Fast-Cut Day-in-the-Life',
        filmingAngle: '3 crisp 2-second B-roll cuts synced to beats.',
        captionIdea: 'Win Monday before Sunday night ends.',
        spokenHook: 'Fifteen minutes on Sunday removes 90 percent of bad weekday food decisions.',
        spokenBody: 'Pre-portion two proteins, wash fruit into grab containers, and set your workout clothes out before bed.',
        spokenCta: 'Share this with your accountability partner.',
      },
    ],
  },
  {
    match: /business|marketing|agency|startup|sales|entrepreneur|saas|coaching/i,
    displayNiche: 'Business & Marketing',
    concepts: [
      {
        dayOffset: 0,
        pillar: 'Contrarian Take',
        hookTitle: 'Why most content gets views but zero inbound leads',
        formatLabel: 'Direct-to-Camera Breakdown',
        filmingAngle: 'Hold up a simple 2-column chart or screen proof in the first 2 seconds.',
        captionIdea: 'Views pay ego. Clear offers pay bills.',
        spokenHook: 'Posting viral tips without a bridge to your offer is why your views never turn into clients.',
        spokenBody: 'Every third video needs one clear problem your ideal buyer already feels, a 20-second proof example from real work, and one low-friction next step.',
        spokenCta: 'Save this framework before filming your next batch.',
      },
      {
        dayOffset: 2,
        pillar: 'Tactical Tear-Down',
        hookTitle: 'The 3-line hook formula behind our highest-converting short',
        formatLabel: 'Screen Recording + Facecam',
        filmingAngle: 'Highlight the exact opening sentence on screen as you read it.',
        captionIdea: 'Steal this 3-part opening structure.',
        spokenHook: 'Here is the exact 3-line opening that doubled our average watch time last week.',
        spokenBody: 'Line one calls out the specific mistake, line two shows visual proof immediately, and line three promises the fix in under 30 seconds.',
        spokenCta: 'Comment HOOKS if you want 5 templates for your niche.',
      },
      {
        dayOffset: 4,
        pillar: 'Case Study Proof',
        hookTitle: 'What changed when we cut our sales pitch in half',
        formatLabel: 'Storytelling Talking Head',
        filmingAngle: 'Natural desk setup with a subtle zoom punch-in at the key metric.',
        captionIdea: 'Clarity always converts better than hype.',
        spokenHook: 'We cut our pitch deck from 18 slides down to 4—and close rates jumped immediately.',
        spokenBody: 'Buyers do not want a 20-minute history lesson. Show the bottleneck, the exact roadmap, one proof point, and the timeline.',
        spokenCta: 'Follow for weekly playbooks you can apply in 5 minutes.',
      },
      {
        dayOffset: 6,
        pillar: 'Weekly System',
        hookTitle: 'How to batch an entire week of high-trust content in 90 minutes',
        formatLabel: 'Workflow Walkthrough',
        filmingAngle: 'Show your 7-day calendar and script beats in a crisp 3-step sequence.',
        captionIdea: 'Systems beat last-minute scrambling.',
        spokenHook: 'Stop waking up wondering what to post—here is our 90-minute Sunday content batch.',
        spokenBody: 'Spend 20 minutes picking 3 proven angles, 30 minutes outlining crisp hooks, and 40 minutes filming back-to-back in one lighting setup.',
        spokenCta: 'Save this workflow and try it next Sunday.',
      },
    ],
  },
  {
    match: /ai|tech|software|coding|developer|automation|productivity/i,
    displayNiche: 'AI & Tech',
    concepts: [
      {
        dayOffset: 0,
        pillar: 'Workflow Upgrade',
        hookTitle: 'Stop prompting like a search engine—use this 3-part AI workflow',
        formatLabel: 'Split-Screen Demo',
        filmingAngle: 'Show the before/after output right at 0:00.',
        captionIdea: 'Context + constraints beats long prompts every time.',
        spokenHook: 'If your AI outputs still sound robotic, you are missing one 10-second setup step.',
        spokenBody: 'Feed your real role, one concrete example of your tone, and a strict output format before asking for ideas. The jump in quality is instant.',
        spokenCta: 'Save this prompt blueprint for your next project.',
      },
      {
        dayOffset: 2,
        pillar: 'Tool Breakdown',
        hookTitle: '3 hidden workflow shortcuts saving me 5 hours every week',
        formatLabel: 'Fast-Cut Screen + Voiceover',
        filmingAngle: 'Zoom cleanly into each shortcut so mobile viewers can read it effortlessly.',
        captionIdea: 'Shortcut #2 is the real time-saver.',
        spokenHook: 'These three tiny shortcuts quietly saved me five hours of repetitive work this week.',
        spokenBody: 'Automate your weekly recap, template your recurring briefs, and keep one searchable swipe vault so you never start from blank.',
        spokenCta: 'Comment STACK and I will share the exact setup.',
      },
      {
        dayOffset: 4,
        pillar: 'Trend Analysis',
        hookTitle: 'What this week’s biggest AI release actually means for builders',
        formatLabel: 'Talking Head + Headlines',
        filmingAngle: 'Keep the news clip to 2 seconds and focus on the practical takeaway.',
        captionIdea: 'Skip the hype—here is what actually changes.',
        spokenHook: 'Everyone is talking about this release, but here is the only part that actually changes your workflow.',
        spokenBody: 'Lower latency and tighter context windows mean you can chain research, drafting, and editing in one session instead of five apps.',
        spokenCta: 'Follow for zero-hype practical tech breakdowns.',
      },
      {
        dayOffset: 6,
        pillar: 'Build in Public',
        hookTitle: 'I rebuilt my entire weekly workflow in 15 minutes—here is the result',
        formatLabel: 'POV Walkthrough',
        filmingAngle: 'Show the clean final dashboard first, then walk through the 3 steps.',
        captionIdea: 'Simple stacks always scale faster.',
        spokenHook: 'I deleted four bloated tools and rebuilt my weekly workflow in fifteen minutes.',
        spokenBody: 'One capture inbox, one production board, and one repeatable Sunday review—less friction means twice the output.',
        spokenCta: 'Save this if your tool stack feels too noisy.',
      },
    ],
  },
  {
    match: /cook|food|recipe|baking|chef|kitchen/i,
    displayNiche: 'Cooking & Food',
    concepts: [
      {
        dayOffset: 0,
        pillar: '15-Min Hero Dish',
        hookTitle: 'The 12-minute crispy garlic dinner that beats takeout',
        formatLabel: 'ASMR Overhead + Voiceover',
        filmingAngle: 'Open on the crispy sizzle close-up for the first 1.5 seconds.',
        captionIdea: 'Full ingredients pinned in the caption.',
        spokenHook: 'You can make this crispy garlic bowl faster than delivery even confirms your order.',
        spokenBody: 'Sear hot for two minutes untouched, toss with toasted garlic, soy, honey, and chili crisp, and finish with fresh scallions.',
        spokenCta: 'Save this for tonight’s dinner.',
      },
      {
        dayOffset: 2,
        pillar: 'Kitchen Hack',
        hookTitle: 'The tiny pan mistake making your seared food soggy',
        formatLabel: 'Side-by-Side Comparison',
        filmingAngle: 'Show overcrowded pan vs spaced sear right in frame 1.',
        captionIdea: 'Heat + space = restaurant crust.',
        spokenHook: 'If your food steams instead of getting golden and crispy, check this one thing.',
        spokenBody: 'Pat dry, preheat the pan until shimmering, and leave half an inch between pieces so moisture escapes immediately.',
        spokenCta: 'Follow for simple chef habits that upgrade everyday meals.',
      },
      {
        dayOffset: 4,
        pillar: '3-Ingredient Magic',
        hookTitle: '3-ingredient sauce that upgrades literally any weekday bowl',
        formatLabel: 'Fast Pour POV',
        filmingAngle: 'Bright natural window light with tight whisking shots.',
        captionIdea: 'Keep a jar of this in your fridge all week.',
        spokenHook: 'Three pantry ingredients and thirty seconds give you a sauce you will put on everything.',
        spokenBody: 'Whisk tahini, fresh lemon juice, warm water, and a pinch of garlic salt until silky and pourable.',
        spokenCta: 'Save this and thank yourself on Thursday.',
      },
      {
        dayOffset: 6,
        pillar: 'Sunday Prep',
        hookTitle: 'Prep these 2 flavor bases on Sunday for 5 effortless lunches',
        formatLabel: 'Batch Kitchen Montage',
        filmingAngle: 'Clean top-down counter layout with quick beat cuts.',
        captionIdea: 'Zero boring lunches this week.',
        spokenHook: 'Prep just two flavor bases on Sunday and weekday lunches take five minutes.',
        spokenBody: 'Roast one tray of spiced veggies and whip one herb yogurt drizzle—mix and match with rice, wraps, or bowls.',
        spokenCta: 'Share this with someone who hates meal prep.',
      },
    ],
  },
  {
    match: /film|video|camera|editing|cinema|creator|youtube|photo/i,
    displayNiche: 'Filmmaking & Video',
    concepts: [
      {
        dayOffset: 0,
        pillar: 'Lighting & Framing',
        hookTitle: 'One window trick that makes phone footage look like a studio camera',
        formatLabel: 'Before / After Split',
        filmingAngle: 'Start on the flat overhead light, then flip immediately to 45-degree window key.',
        captionIdea: 'Lighting fixes more than a new lens ever will.',
        spokenHook: 'Before buying a new camera, turn off your overhead ceiling light and try this.',
        spokenBody: 'Sit 45 degrees to a single window, drop exposure by half a stop, and keep dark background depth behind you for instant contrast.',
        spokenCta: 'Save this setup for your next shoot.',
      },
      {
        dayOffset: 2,
        pillar: 'Editing Pacing',
        hookTitle: 'Why cutting 0.4s pauses doubled my average retention',
        formatLabel: 'Timeline Screen + Talking Head',
        filmingAngle: 'Show the waveform with dead-air cuts highlighted right at the start.',
        captionIdea: 'Tight pacing respects your viewer’s time.',
        spokenHook: 'Most viewers do not leave because your topic is boring—they leave during dead air.',
        spokenBody: 'Trim silent breaths, add a subtle 112 percent zoom punch-in on your key takeaway, and keep every visual change under three seconds.',
        spokenCta: 'Follow for practical editing breakdowns.',
      },
      {
        dayOffset: 4,
        pillar: 'Audio Secret',
        hookTitle: 'The 10-second audio checklist that makes viewers stay past 3 seconds',
        formatLabel: 'Audio A/B Demo',
        filmingAngle: 'Open with raw room echo vs polished vocal chain for immediate contrast.',
        captionIdea: 'People forgive average video, never bad audio.',
        spokenHook: 'Hear the difference? Viewers decide to stay or scroll based on your audio in two seconds.',
        spokenBody: 'Keep the mic six inches away, cut low rumble, and duck background music underneath your voice so every word lands cleanly.',
        spokenCta: 'Comment AUDIO if you want my exact polish settings.',
      },
      {
        dayOffset: 6,
        pillar: 'Behind the Scenes',
        hookTitle: 'My complete solo desk setup for filming 4 reels in 1 hour',
        formatLabel: 'Wide-to-Tight BTS Tour',
        filmingAngle: 'Show the wide room shot first, then cut to the crisp final camera feed.',
        captionIdea: 'Zero setup friction = posting every week.',
        spokenHook: 'If setting up your camera takes 30 minutes, you will never film consistently.',
        spokenBody: 'Leave one key light, one tripod mark, and your teleprompter script ready so you can hit record in sixty seconds.',
        spokenCta: 'Save this layout for your studio corner.',
      },
    ],
  },
];

function buildGenericNicheConcepts(cleanNiche: string): [
  SevenDayPostConcept,
  SevenDayPostConcept,
  SevenDayPostConcept,
  SevenDayPostConcept,
] {
  const localizedNiche = translateNicheFromActiveLanguage(cleanNiche);
  return [
    {
      dayOffset: 0,
      pillar: 'Myth Buster',
      hookTitle: translateFromActiveLanguage(
        'workspace:onboardingPlan.hook0',
        { niche: localizedNiche },
        `The #1 ${cleanNiche} mistake holding most people back`
      ),
      formatLabel: 'Talking Head + Visual Proof',
      filmingAngle: 'Open with the clear before/after result in frame 1 before explaining why.',
      captionIdea: `Save this ${cleanNiche} checklist before your next session.`,
      spokenHook: `Almost everyone starting out in ${cleanNiche} makes this exact mistake in week one.`,
      spokenBody: `Instead of overcomplicating ten steps at once, lock in the single highest-leverage habit first, measure it for seven days, and build from real proof.`,
      spokenCta: `Save this post and follow for practical ${cleanNiche} playbooks every week.`,
    },
    {
      dayOffset: 2,
      pillar: 'Step-by-Step Breakdown',
      hookTitle: translateFromActiveLanguage(
        'workspace:onboardingPlan.hook1',
        { niche: localizedNiche },
        `My 3-step ${cleanNiche} framework anyone can copy in 5 minutes`
      ),
      formatLabel: 'Fast-Cut Breakdown',
      filmingAngle: 'Use crisp 1-2-3 on-screen captions and a subtle punch-in on step 3.',
      captionIdea: 'Step 2 is where most people see the biggest jump.',
      spokenHook: `If I had to restart ${cleanNiche} from scratch today, here is the exact 3-step system I would use.`,
      spokenBody: `Step one: pick one measurable outcome. Step two: remove the biggest bottleneck. Step three: repeat the winning pattern weekly instead of chasing shiny distractions.`,
      spokenCta: 'Comment GUIDE if you want the full checklist.',
    },
    {
      dayOffset: 4,
      pillar: 'Behind the Scenes',
      hookTitle: translateFromActiveLanguage(
        'workspace:onboardingPlan.hook2',
        { niche: localizedNiche },
        `What actually worked in ${cleanNiche} this week (real breakdown)`
      ),
      formatLabel: 'POV Story + Proof',
      filmingAngle: 'Show a real workspace shot or tangible example within the first 2 seconds.',
      captionIdea: 'Real lessons beat generic advice.',
      spokenHook: `Here is what actually moved the needle in ${cleanNiche} for me this week—no fluff.`,
      spokenBody: `Focusing on clarity over complexity cut my prep time in half and delivered cleaner results than trying to do everything at once.`,
      spokenCta: 'Follow so you do not miss next week’s breakdown.',
    },
    {
      dayOffset: 6,
      pillar: 'Weekly Playbook',
      hookTitle: `How to stay consistent with ${cleanNiche} in 30 minutes a week`,
      formatLabel: 'Calm Studio Walkthrough',
      filmingAngle: 'Warm eye-level framing with clear 3-beat text highlights.',
      captionIdea: 'Win next week before Sunday night ends.',
      spokenHook: `Consistency in ${cleanNiche} is not about willpower—it is about having a 30-minute weekly reset.`,
      spokenBody: `Review one win, pick three focused priorities for Monday through Friday, and prep your first step tonight so starting feels effortless.`,
      spokenCta: 'Share this with someone building momentum this week.',
    },
  ];
}

export function resolveSevenDayConceptsForNiche(niche: string): {
  nicheLabel: string;
  concepts: SevenDayPostConcept[];
} {
  const trimmed = String(niche || '').trim();
  const matched = NICHE_TEMPLATES.find((tpl) => tpl.match.test(trimmed));
  if (matched) {
    return {
      nicheLabel: trimmed || matched.displayNiche,
      concepts: [...matched.concepts],
    };
  }
  const cleanNiche = trimmed || 'Content Creation';
  return {
    nicheLabel: cleanNiche,
    concepts: buildGenericNicheConcepts(cleanNiche),
  };
}

export function buildSevenDayPlanPreviewSummary(niche: string): Array<{
  dayLabel: string;
  pillar: string;
  hookTitle: string;
  formatLabel: string;
}> {
  const { concepts } = resolveSevenDayConceptsForNiche(niche);
  const labels = ['Day 1 (Mon)', 'Day 3 (Wed)', 'Day 5 (Fri)', 'Day 7 (Sun)'];
  return concepts.slice(0, 3).map((c, idx) => ({
    dayLabel: labels[idx] || `Day ${c.dayOffset + 1}`,
    pillar: c.pillar,
    hookTitle: c.hookTitle,
    formatLabel: c.formatLabel,
  }));
}

export interface LandingSevenDaySeed {
  presetId?: string;
  niche: string;
  savedAt: string;
}

export const LANDING_SEVEN_DAY_SEED_KEY = 'youtumax_landing_7day_seed_v1';

export function saveLandingPlanSeed(seed: { presetId?: string; niche: string }): void {
  if (typeof window === 'undefined' || !window.sessionStorage) return;
  const cleanNiche = String(seed.niche || '').trim().slice(0, 80);
  if (!cleanNiche) return;
  try {
    const payload: LandingSevenDaySeed = {
      ...(seed.presetId ? { presetId: seed.presetId } : {}),
      niche: cleanNiche,
      savedAt: new Date().toISOString(),
    };
    window.sessionStorage.setItem(LANDING_SEVEN_DAY_SEED_KEY, JSON.stringify(payload));
  } catch {
    // ignore storage errors
  }
}

export function readLandingPlanSeed(): LandingSevenDaySeed | null {
  if (typeof window === 'undefined' || !window.sessionStorage) return null;
  try {
    const raw = window.sessionStorage.getItem(LANDING_SEVEN_DAY_SEED_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<LandingSevenDaySeed>;
    if (!parsed || typeof parsed.niche !== 'string' || !parsed.niche.trim()) return null;
    return {
      ...(typeof parsed.presetId === 'string' && parsed.presetId.trim()
        ? { presetId: parsed.presetId.trim() }
        : {}),
      niche: parsed.niche.trim().slice(0, 80),
      savedAt: typeof parsed.savedAt === 'string' ? parsed.savedAt : new Date().toISOString(),
    };
  } catch {
    return null;
  }
}

export function clearLandingPlanSeed(): void {
  if (typeof window === 'undefined' || !window.sessionStorage) return;
  try {
    window.sessionStorage.removeItem(LANDING_SEVEN_DAY_SEED_KEY);
  } catch {
    // ignore
  }
}

export interface SevenDayPreviewSlot {
  dayIndex: number;
  dayShort: string;
  kind: 'post' | 'prep';
  pillar: string;
  title: string;
  formatLabel: string;
  spokenHook?: string;
}

export function buildSevenDayFullCalendarPreview(niche: string): {
  nicheLabel: string;
  days: SevenDayPreviewSlot[];
  dayOneConcept: SevenDayPostConcept;
} {
  const { nicheLabel, concepts } = resolveSevenDayConceptsForNiche(niche);
  const dayShorts = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];
  const conceptByOffset = new Map<number, SevenDayPostConcept>();
  concepts.forEach((c) => conceptByOffset.set(c.dayOffset, c));

  const prepLabels: Record<number, { pillar: string; title: string; formatLabel: string }> = {
    1: {
      pillar: 'Script & Hook Polish',
      title: 'Refine Day 3 opener & generate animated captions',
      formatLabel: 'Script Studio + Caption Engine',
    },
    3: {
      pillar: 'Batch Film & Cut',
      title: 'Record Day 5 + Day 7 takes in one lighting setup',
      formatLabel: 'Teleprompter + Video Editor',
    },
    5: {
      pillar: 'Review & Performance Loop',
      title: 'Share client review link & log live Reel retention',
      formatLabel: 'Client Review + Playbook Loop',
    },
  };

  const days: SevenDayPreviewSlot[] = dayShorts.map((dayShort, idx) => {
    const post = conceptByOffset.get(idx);
    if (post) {
      return {
        dayIndex: idx,
        dayShort,
        kind: 'post',
        pillar: post.pillar,
        title: post.hookTitle,
        formatLabel: post.formatLabel,
        spokenHook: post.spokenHook,
      };
    }
    const prep = prepLabels[idx] || {
      pillar: 'Studio Prep',
      title: 'Prep B-roll, SFX cues & rough cut',
      formatLabel: 'Video Editor',
    };
    return {
      dayIndex: idx,
      dayShort,
      kind: 'prep',
      pillar: prep.pillar,
      title: prep.title,
      formatLabel: prep.formatLabel,
    };
  });

  return {
    nicheLabel,
    days,
    dayOneConcept: concepts[0],
  };
}

/**
 * Generates a complete personalized 7-Day Posting Plan + a linked Day 1 Shoot-Ready Script
 * right when a creator finishes Onboarding so they hit an immediate 60-second aha moment.
 */
export function buildPersonalizedSevenDayPlan(params: {
  niche: string;
  brandName?: string;
  audience?: string;
  voiceAndTone?: string;
  language?: string;
  baseDate?: Date;
  weeklyPostTarget?: number;
}): PersonalizedSevenDayPlanResult {
  const baseDate = params.baseDate ?? new Date();
  const weekDays = getWeekDaysForOffset(baseDate, 0);
  const { nicheLabel, concepts } = resolveSevenDayConceptsForNiche(params.niche);
  const postCount = Math.max(3, Math.min(4, Math.round(params.weeklyPostTarget || 4)));
  const selectedConcepts = concepts.slice(0, postCount);

  // Align the plan starting from today when mid-week so Day 1 is always actionable immediately
  const todayIdx = Math.max(0, weekDays.findIndex((d) => d.isToday));
  const upcomingDays = weekDays.slice(todayIdx);
  const pickDayForSlot = (slotIdx: number): WeekDaySlot => {
    if (upcomingDays.length >= selectedConcepts.length) {
      const step =
        selectedConcepts.length === 1
          ? 0
          : Math.round((slotIdx * (upcomingDays.length - 1)) / (selectedConcepts.length - 1));
      return upcomingDays[Math.min(upcomingDays.length - 1, step)] || weekDays[todayIdx];
    }
    return weekDays[Math.min(weekDays.length - 1, (todayIdx + slotIdx) % weekDays.length)];
  };

  const nowIso = baseDate.toISOString();
  const dayOneConcept = selectedConcepts[0];
  const starterScriptId = `script-7day-${Date.now()}`;

  const starterScript: ScriptBlueprint = {
    id: starterScriptId,
    dayNumber: 1,
    seriesTotal: selectedConcepts.length,
    title: dayOneConcept.hookTitle,
    subtitle: `${nicheLabel} · ${dayOneConcept.pillar}`,
    category: nicheLabel,
    format: 'talking_head',
    productionFormat: 'talking_head',
    targetLength: '35s',
    targetDurationSeconds: 35,
    goal: `${dayOneConcept.pillar} — Day 1 anchor video from your personalized 7-day plan.`,
    full_spoken_script: [
      dayOneConcept.spokenHook,
      dayOneConcept.spokenBody,
      dayOneConcept.spokenCta,
    ].join('\n\n'),
    audioDirection: 'Clean voice polish (-14 LUFS) with subtle auto-ducked background bed.',
    studioSetup: {
      framingAndLighting: dayOneConcept.filmingAngle,
      bRollNeeded: `${dayOneConcept.formatLabel} · 2 quick cutaway clips showing your process`,
    },
    caption: dayOneConcept.captionIdea,
    source: 'generated',
    productionStage: 'scripted',
    timeline: [
      {
        id: 'beat-1',
        timeSegment: '0:00 – 0:04',
        section: 'HOOK',
        spokenScript: dayOneConcept.spokenHook,
        visualCue: dayOneConcept.filmingAngle,
        onScreenText: dayOneConcept.hookTitle,
        audioOrCutCue: 'Crisp vocal entry · optional subtle riser',
      },
      {
        id: 'beat-2',
        timeSegment: '0:04 – 0:24',
        section: 'VALUE',
        spokenScript: dayOneConcept.spokenBody,
        visualCue: 'Tight eye-level framing with a 112% punch-in cut on the key insight.',
        onScreenText: `${dayOneConcept.pillar} · Core Framework`,
        audioOrCutCue: 'Clean voice polish + auto-ducked background bed',
      },
      {
        id: 'beat-3',
        timeSegment: '0:24 – 0:35',
        section: 'PAYOFF',
        spokenScript: dayOneConcept.spokenCta,
        visualCue: 'Hold eye contact and point naturally toward the pinned caption cue.',
        onScreenText: dayOneConcept.captionIdea,
        audioOrCutCue: 'Clean outro fade',
      },
    ],
    createdAt: nowIso,
    updatedAt: nowIso,
  };

  const tasks: OnboardingSevenDayTaskDraft[] = [];
  const usedPostDays = new Set<string>();

  selectedConcepts.forEach((concept, idx) => {
    let postDay = pickDayForSlot(idx);
    if (usedPostDays.has(postDay.dateKey)) {
      const alt =
        upcomingDays.find((d) => !usedPostDays.has(d.dateKey)) ||
        weekDays.find((d) => !usedPostDays.has(d.dateKey)) ||
        postDay;
      postDay = alt;
    }
    usedPostDays.add(postDay.dateKey);

    const isStarter = idx === 0;
    const prepDayIdx = Math.max(todayIdx, postDay.dayIndex - 1);
    const prepDay = weekDays[prepDayIdx] || postDay;

    if (isStarter) {
      tasks.push({
        dateKey: prepDay.dateKey,
        title: `Film & Edit: ${concept.hookTitle}`,
        notes: `${concept.formatLabel} · ${concept.filmingAngle} Linked script is ready for Teleprompter & Video Editor.`,
        category: 'film',
        priority: 'important',
        linkToStarterScript: true,
      });
    } else if (idx === 1) {
      tasks.push({
        dateKey: prepDay.dateKey,
        title: `Draft Script: ${concept.hookTitle}`,
        notes: `Pillar: ${concept.pillar} · Format: ${concept.formatLabel}.`,
        category: 'script',
        priority: 'normal',
      });
    } else {
      tasks.push({
        dateKey: prepDay.dateKey,
        title: `Batch Film: ${concept.hookTitle}`,
        notes: `${concept.formatLabel} · ${concept.filmingAngle}`,
        category: 'film',
        priority: 'normal',
      });
    }

    tasks.push({
      dateKey: postDay.dateKey,
      title: `Post (${concept.pillar}): ${concept.hookTitle}`,
      notes: `${concept.captionIdea} · Format: ${concept.formatLabel}.`,
      category: 'post',
      priority: 'important',
      linkToStarterScript: isStarter,
    });
  });

  return {
    nicheLabel,
    weekDays,
    concepts: selectedConcepts,
    tasks,
    starterScript,
  };
}
