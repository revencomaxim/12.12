import { translateFromActiveLanguage } from '../i18n/activeUiLanguageStore.ts';
import { translateNicheFromActiveLanguage } from '../i18n/nicheLabels.ts';
import type { BrandProfile, VaultItem } from '../types/aiBoard.ts';
import type { ScriptBlueprint, StyleDNA } from '../types/script.ts';
import { sanitizeVoiceDnaProfile, type VoiceDnaProfile } from './voiceDnaUtils.ts';
import { sanitizeCreatorMemoryStore, type CreatorMemoryStore } from './creatorMemoryUtils.ts';
import {
  formatBrandDnaSystemBlock,
  hasAnyBrandIdentityFields,
  normalizeBrandIdentity,
  sanitizeCreatorPositioning,
  type BrandIdentityProfile,
} from './brandDnaUtils.ts';
import {
  normalizeCreatorOnCameraPersona,
  type CreatorOnCameraPersona,
  type DmPersonalizationSlice,
} from '../types/creatorPersonalization.ts';
import {
  normalizePersonalWinnersList,
  personalWinnerToViralSubmission,
  synthesizeViralInsightsFromWinners,
  type PersonalWinnerRecord,
} from './personalWinnersUtils.ts';
import { dedupeCreatorNicheLabels } from './workspaceAuditPolish.ts';

export type CreatorNichePresetId =
  | 'fitness'
  | 'marketing'
  | 'mathematics'
  | 'biology'
  | 'saas'
  | 'education'
  | 'filmmaking'
  | 'custom';

export type BusinessTypeId =
  | 'solo-creator'
  | 'coach-consultant'
  | 'agency-studio'
  | 'saas-product'
  | 'educator-course'
  | 'ecommerce-brand';

export type GrowthObjectiveId =
  | 'viral-views'
  | 'followers-subscribers'
  | 'high-ticket-clients'
  | 'watch-time-retention'
  | 'stronger-ctas';

export type BottleneckId =
  | 'opening-hooks'
  | 'mid-retention-drop'
  | 'idea-drought'
  | 'weak-ctas'
  | 'publishing-consistency';

export interface CreatorBrandVoiceStyle {
  toneAttributes: string[];
  speakingCadence: string;
  targetAudience: string;
  coreOffer: string;
  avoidRules: string[];
  writingSample?: string;
}

export interface CreatorAnalyzedLink {
  url: string;
  kind: 'instagram' | 'website' | 'youtube' | 'tiktok' | 'other';
  status: 'pending' | 'inspected' | 'fallback';
  title?: string;
  summary?: string;
  signals?: string[];
}

export interface ViralVideoSubmission {
  id: string;
  url?: string;
  title: string;
  scriptOrNotes: string;
  viewsLabel?: string;
  engagementNotes?: string;
  format?: string;
}

export interface ViralVideoInsights {
  analyzedAt: string;
  summary: string;
  provenHooks: string[];
  pacingPatterns: string[];
  winningTopics: string[];
  audienceTriggers: string[];
  repeatableFormula: string;
}

export interface CompiledAIContext {
  version: number;
  compiledAt: string;
  creatorHandle: string;
  nicheLabel: string;
  nichePresetId: CreatorNichePresetId;
  selectedNichePresetIds?: CreatorNichePresetId[];
  selectedNiches?: string[];
  customNiches?: string[];
  occupationsSkills?: string[];
  businessTypeLabel: string;
  businessModels?: string[];
  brandVoices?: string[];
  primaryGoalLabel: string;
  targetMilestone: string;
  weeklyCadence: string;
  bottleneckLabel: string;
  strategicBlendNarrative?: string;
  positioningStatement: string;
  voiceDnaSummary: string;
  signaturePhrases: string[];
  avoidList: string[];
  retentionRule: string;
  ctaPlaybook: string;
  visualFramingGuidance: string;
  viralPatternsSummary?: string;
  provenHooks?: string[];
  audienceTriggers?: string[];
  viralHookAngles: Array<{
    id: string;
    title: string;
    hookLine: string;
    whyItWorks: string;
    visualIdea: string;
  }>;
  systemBrief: string;
  brandIdentity?: BrandIdentityProfile | null;
  voiceDna?: VoiceDnaProfile | null;
  creatorMemory?: CreatorMemoryStore | null;
  dmPersonalization?: DmPersonalizationSlice | null;
}

export interface CreatorRadarProfile {
  nicheLabel: string;
  nicheKey: string;
  voiceSummary: string;
  interestTags: string[];
  analyzedAt?: string;
}

export interface CreatorProfile {
  userUid?: string;
  calibratedByUid?: string;
  calibratedByEmail?: string;
  calibratedByName?: string;
  calibrationStatus?: 'completed' | 'skipped';
  instagramHandle: string;
  instagramUrl: string;
  niche: string;
  nichePresetId: CreatorNichePresetId;
  niches?: string[];
  selectedNichePresetIds?: CreatorNichePresetId[];
  customNiches?: string[];
  occupationsSkills?: string[];
  businessType: BusinessTypeId;
  businessModels?: string[];
  brandVoices?: string[];
  primaryGrowthObjective: GrowthObjectiveId;
  targetFollowersMilestone: string;
  weeklyCadence: string;
  brandVoiceStyle: CreatorBrandVoiceStyle;
  currentBottleneck: BottleneckId;
  analyzedLinks: CreatorAnalyzedLink[];
  hasViralVideos?: boolean;
  viralVideos?: ViralVideoSubmission[];
  provenWinners?: PersonalWinnerRecord[];
  viralVideoInsights?: ViralVideoInsights | null;
  aiContext: CompiledAIContext;
  brandIdentity?: BrandIdentityProfile | null;
  personalHelperName?: string;
  radarProfile?: CreatorRadarProfile | null;
  voiceDna?: VoiceDnaProfile | null;
  creatorMemory?: CreatorMemoryStore | null;
  creatorPersona?: CreatorOnCameraPersona;
  onboardingCompletedAt: string | null;
  onboardingSkippedAt: string | null;
  tourCompletedAt: string | null;
  updatedAt: string;
}

export interface RecommendedFirstAction {
  id: string;
  title: string;
  subtitle: string;
  ctaLabel: string;
  targetTab: 'home' | 'aiboard' | 'brainstorm' | 'studio' | 'carousels' | 'analyzer';
  prefillThought?: string;
  priorityTag: string;
}

export interface NichePresetMeta {
  id: CreatorNichePresetId;
  label: string;
  shortLabel: string;
  description: string;
  defaultAudience: string;
  defaultOffer: string;
  visualFraming: string;
  starterSparks: string[];
  starterHookAngles: Array<{
    title: string;
    hookLine: string;
    whyItWorks: string;
    visualIdea: string;
  }>;
  starterScript: {
    title: string;
    subtitle: string;
    category: string;
    goal: string;
    framingAndLighting: string;
    bRollNeeded: string;
    beats: Array<{
      timeSegment: string;
      section: string;
      visualCue: string;
      onScreenText: string;
      spokenScript: string;
    }>;
    caption: string;
  };
}

export const NICHE_PRESETS: readonly NichePresetMeta[] = [
  {
    id: 'fitness',
    label: 'Fitness & Performance',
    shortLabel: 'Fitness',
    description: 'Strength, nutrition, hypertrophy, mobility, and coaching transformations.',
    defaultAudience: 'Busy lifters and fitness enthusiasts seeking science-backed training & nutrition clarity.',
    defaultOffer: '1-on-1 coaching, structured training programs, and nutrition accountability.',
    visualFraming: 'Form comparison split-screens (common mistake vs. fixed biomechanics), angle callouts, rep-tempo overlays, and clear kinetic motion.',
    starterSparks: [
      'Why most lifters stall on bench press because of setup tension—not programming.',
      'The 2-minute warm-up cue that instantly fixes knee cave on heavy squats.',
      'Stop cutting carbs at night: here is what actually controls recovery and fat loss.',
      'Side-by-side comparison: rushing eccentric reps vs. 3-second controlled hypertrophy.',
      'How to hit 160g of protein on a busy workday without eating dry chicken.',
      'The 3 exercises wasting half your upper-body session (and what to swap in).',
    ],
    starterHookAngles: [
      {
        title: 'The Form Fix Split-Screen',
        hookLine: 'Your back is not weak—your brace is leaking power on rep one.',
        whyItWorks: 'Immediate visual contrast grabs lifters mid-scroll with a fast diagnostic payoff.',
        visualIdea: 'Top/bottom split comparing loose lumbar angle vs. stacked rib-over-pelvis brace.',
      },
      {
        title: 'Contrarian Nutrition Myth',
        hookLine: 'Eating clean is the exact reason you keep rebounding every Friday.',
        whyItWorks: 'Challenges accepted diet dogma and creates curiosity around sustainable macros.',
        visualIdea: 'Plate comparison with clear calorie & protein overlay numbers.',
      },
      {
        title: '30-Second Program Audit',
        hookLine: 'If your workouts take 90 minutes, you are doing junk volume.',
        whyItWorks: 'Appeals to time-poor viewers who want better results in fewer sets.',
        visualIdea: 'Simple whiteboard rep-volume chart cutting 24 sets down to 12 high-intent sets.',
      },
    ],
    starterScript: {
      title: 'Why Junk Volume Stalls Muscle Growth',
      subtitle: 'The 12-Set High-Intent Rule',
      category: 'Training Mechanics',
      goal: 'Show why doing 20+ half-effort sets stalls hypertrophy, and how dropping to 12 hard sets unlocks measurable strength gains.',
      framingAndLighting: 'Clean chest-up talking head with bright directional key light and uncluttered gym or studio backdrop.',
      bRollNeeded: 'Split-screen comparing rushed low-effort reps vs. controlled 3-second eccentric reps; quick notebook log close-up.',
      beats: [
        {
          timeSegment: '0:00 – 0:04',
          section: 'Visual Hook',
          visualCue: 'Split-screen: Left (rushing 24 sets fatigued) vs. Right (controlled final 2 reps near failure)',
          onScreenText: 'STOP DOING JUNK VOLUME',
          spokenScript: 'If you spend ninety minutes in the gym and still feel stuck, you are probably doing junk volume.',
        },
        {
          timeSegment: '0:04 – 0:07',
          section: 'Retention Hook',
          visualCue: 'Crisp punch-in on presenter with simple 12-set graphic',
          onScreenText: 'INTENSITY BEATS VOLUME',
          spokenScript: 'Muscles grow from mechanical tension near failure, not from surviving twenty tired sets.',
        },
        {
          timeSegment: '0:07 – 0:16',
          section: 'Step 1',
          visualCue: 'Overlay showing sets 1–6 producing most growth stimulus',
          onScreenText: '1. CAP AT 10–14 HARD SETS',
          spokenScript: 'First, cap each muscle group at ten to fourteen hard sets per week so every set actually counts.',
        },
        {
          timeSegment: '0:16 – 0:26',
          section: 'Step 2',
          visualCue: 'Close-up of slow 3-second lowering tempo with timer callout',
          onScreenText: '2. CONTROL THE ECCENTRIC',
          spokenScript: 'Second, take two to three seconds on the lowering phase and pause cleanly at the stretch.',
        },
        {
          timeSegment: '0:26 – 0:35',
          section: 'Step 3',
          visualCue: 'Tracking app or notebook logging +2.5kg progression',
          onScreenText: '3. TRACK ONE EXTRA REP',
          spokenScript: 'Third, log your top set and fight for one extra clean rep before adding weight next week.',
        },
        {
          timeSegment: '0:35 – 0:40',
          section: 'Final CTA',
          visualCue: 'Direct eye contact + clean summary card overlay',
          onScreenText: 'SAVE FOR YOUR NEXT SPLIT',
          spokenScript: 'Save this split reset before your next workout and comment your current weekly sets.',
        },
      ],
      caption: 'Why 90-minute workouts often build less muscle than focused 45-minute sessions.\n\n1. Cap weekly volume at 10–14 truly hard sets per muscle.\n2. Control the eccentric for 2–3 seconds to maximize mechanical tension.\n3. Track your top set and add one clean rep before increasing load.\n\nSave this before your next training block.',
    },
  },
  {
    id: 'marketing',
    label: 'Marketing & Growth',
    shortLabel: 'Marketing',
    description: 'Paid ads, positioning, copywriting, funnels, content strategy, and brand breakdowns.',
    defaultAudience: 'Founders, marketers, and brand owners looking to turn attention into predictable revenue.',
    defaultOffer: 'Growth strategy retainers, creative ad systems, and conversion audits.',
    visualFraming: 'Live landing-page & ad teardowns, funnel conversion diagrams, metric comparison cards, and highlighted copy rewrites.',
    starterSparks: [
      'Teardown: how one 4-word headline change lifted landing page conversions by 38%.',
      'Why your Reels get views from the wrong buyers (and the 3-second positioning fix).',
      'The exact 3-part offer stack that makes high-ticket prospects DM first.',
      'Stop writing features in your hook—sell the painful before-state in 2 seconds.',
      'How top DTC brands structure the first 5 seconds of winning Meta ads.',
      'Why posting daily fails when your funnel has no clear bridge from view to lead.',
    ],
    starterHookAngles: [
      {
        title: 'Live Copy Rewrite Teardown',
        hookLine: 'Most brands lose 70% of buyers before they even scroll past line one.',
        whyItWorks: 'Concrete conversion loss creates immediate urgency for founders and marketers.',
        visualIdea: 'Screen-annotated landing page hero redlined and rewritten live on screen.',
      },
      {
        title: 'Views vs. Revenue Diagnostic',
        hookLine: '100,000 views means nothing if your hook attracts people who never buy.',
        whyItWorks: 'Separates vanity reach from real business ROI, attracting higher-intent clients.',
        visualIdea: 'Two-column funnel chart contrasting broad entertainment hooks vs. buyer-intent hooks.',
      },
      {
        title: 'Winning Ad Anatomy',
        hookLine: 'I analyzed 50 winning Instagram ads—almost all of them use this 4-second opener.',
        whyItWorks: 'Research-backed authority hook promises a distilled swipeable pattern.',
        visualIdea: 'Annotated timeline strip highlighting Hook -> Agitation -> Proof -> CTA.',
      },
    ],
    starterScript: {
      title: 'Why Viral Views Fail to Convert Buyers',
      subtitle: 'The Buyer-Intent Hook Framework',
      category: 'Conversion Strategy',
      goal: 'Explain why broad clickbait hooks attract non-buyers and show the 3-step positioning rewrite that drives qualified DMs and leads.',
      framingAndLighting: 'Crisp desk-side talking head with clean screen-share overlays of funnel metrics and copy rewrites.',
      bRollNeeded: 'Annotated headline redline comparing generic hook vs. buyer-specific hook; simple 3-step funnel diagram.',
      beats: [
        {
          timeSegment: '0:00 – 0:04',
          section: 'Visual Hook',
          visualCue: 'Metric card showing 120K views -> 0 leads vs. 6K views -> 14 booked calls',
          onScreenText: 'VIEWS ≠ REVENUE',
          spokenScript: 'Six thousand views from the right buyer beats one hundred thousand viral views every single time.',
        },
        {
          timeSegment: '0:04 – 0:07',
          section: 'Retention Hook',
          visualCue: 'Quick highlight on opening line of a sample Reel script',
          onScreenText: 'FIX YOUR FIRST 3 SECONDS',
          spokenScript: 'Here is why your content gets likes instead of leads—and the three-line fix.',
        },
        {
          timeSegment: '0:07 – 0:16',
          section: 'Step 1',
          visualCue: 'Redline text crossing out vague hook and adding specific ICP pain point',
          onScreenText: '1. CALL OUT THE BUYER',
          spokenScript: 'First, name the exact problem your paying client feels this week right inside your opening sentence.',
        },
        {
          timeSegment: '0:16 – 0:26',
          section: 'Step 2',
          visualCue: 'Side-by-side proof chart showing before/after conversion lift',
          onScreenText: '2. SHOW THE MECHANISM',
          spokenScript: 'Second, prove your method with one real breakdown or metric chart instead of vague tips.',
        },
        {
          timeSegment: '0:26 – 0:35',
          section: 'Step 3',
          visualCue: 'DM keyword automation / pinned resource visual',
          onScreenText: '3. ONE FRICTIONLESS CTA',
          spokenScript: 'Third, end with one specific next step—like a single keyword comment—to turn viewers into conversations.',
        },
        {
          timeSegment: '0:35 – 0:40',
          section: 'Final CTA',
          visualCue: 'Clean end card with audit checklist prompt',
          onScreenText: 'COMMENT "AUDIT" FOR THE TEMPLATE',
          spokenScript: 'Save this rewrite framework for your next campaign, or comment "AUDIT" and I will send the checklist.',
        },
      ],
      caption: 'Stop optimizing hooks for strangers who will never become customers.\n\n1. Call out your buyer’s exact weekly bottleneck in seconds 0–3.\n2. Show one real mechanism or teardown instead of generic advice.\n3. Close with one low-friction CTA that starts a real conversation.\n\nSave this before scripting your next campaign.',
    },
  },
  {
    id: 'mathematics',
    label: 'Mathematics & STEM',
    shortLabel: 'Math & STEM',
    description: 'Math intuition, proofs, physics, computer science, engineering, and exam mastery.',
    defaultAudience: 'Curious students, STEM learners, and problem solvers who want deep intuition over rote memorization.',
    defaultOffer: 'Interactive STEM courses, problem-solving cohorts, and study guides.',
    visualFraming: 'Clean animated diagrams, step-by-step derivations, chalkboard/tablet equations, geometric intuition visuals, and problem-vs-insight split screens.',
    starterSparks: [
      'Why multiplying two negatives makes a positive—explained visually in 30 seconds.',
      'The geometric intuition behind calculus derivatives that textbooks hide.',
      'How Euler’s formula connects circles, growth, and imaginary numbers on one diagram.',
      'The 1-step algebra trick that solves 80% of timed exam word problems faster.',
      'Why the Monty Hall probability paradox breaks human intuition (animated proof).',
      'How Fourier transforms turn chaotic sound waves into clean pure frequencies.',
    ],
    starterHookAngles: [
      {
        title: 'The Visual Proof Paradox',
        hookLine: 'Your teacher told you to memorize this formula—nobody showed you the 10-second picture.',
        whyItWorks: 'Replaces math anxiety with a fast visual "aha" moment that viewers replay and share.',
        visualIdea: 'Split-screen: dense intimidating equation on top vs. clean geometric diagram unfolding below.',
      },
      {
        title: 'Counterintuitive Probability Trap',
        hookLine: '90% of adults get this 3-door math puzzle wrong on the first try.',
        whyItWorks: 'Challenges the viewer to test themselves in the comments, driving high watch-time and replies.',
        visualIdea: 'Clean 3-card interactive probability tree drawn step-by-step on dark slate canvas.',
      },
      {
        title: 'Exam Speed Derivation',
        hookLine: 'Stop expanding this integral the long way—use this symmetry shortcut instead.',
        whyItWorks: 'Immediate practical payoff for STEM students that triggers heavy saves.',
        visualIdea: 'Tablet stylus derivation highlighting symmetry cancellation in bright amber.',
      },
    ],
    starterScript: {
      title: 'Why Calculus Derivatives Are Just Zooming In',
      subtitle: 'Visual Intuition Over Memorization',
      category: 'Visual Math Intuition',
      goal: 'Replace intimidating calculus formulas with a crystal-clear geometric zoom intuition viewers grasp in 40 seconds.',
      framingAndLighting: 'Overhead tablet/whiteboard derivation or picture-in-picture presenter over crisp dark-slate vector diagrams.',
      bRollNeeded: 'Animated curve zooming in until it looks like a straight line; tangent slope delta-y/delta-x callout.',
      beats: [
        {
          timeSegment: '0:00 – 0:04',
          section: 'Visual Hook',
          visualCue: 'Split-screen: Top (scary limit formula) vs. Bottom (curved graph zooming into a straight line)',
          onScreenText: 'CALCULUS IS JUST ZOOMING IN',
          spokenScript: 'If calculus formulas look like alien symbols, you are missing one simple visual trick.',
        },
        {
          timeSegment: '0:04 – 0:07',
          section: 'Retention Hook',
          visualCue: 'Smooth zoom animation flattening a parabola into a clean straight segment',
          onScreenText: 'EVERY CURVE LOOKS FLAT CLOSE UP',
          spokenScript: 'Zoom in far enough on almost any smooth curve, and it looks completely straight.',
        },
        {
          timeSegment: '0:07 – 0:16',
          section: 'Step 1',
          visualCue: 'Draw rise/run triangle on the zoomed-in straight segment',
          onScreenText: '1. FIND THE LOCAL SLOPE',
          spokenScript: 'First, once a curve looks straight, measuring its steepness is just basic middle-school rise over run.',
        },
        {
          timeSegment: '0:16 – 0:26',
          section: 'Step 2',
          visualCue: 'Shrink Δx toward zero while updating the live tangent arrow',
          onScreenText: '2. SHRINK THE STEP SIZE (dx)',
          spokenScript: 'Second, that scary limit symbol just means shrinking your step size until the slope locks onto one exact instant.',
        },
        {
          timeSegment: '0:26 – 0:35',
          section: 'Step 3',
          visualCue: 'Side-by-side speedometer reading vs. distance-time curve tangent',
          onScreenText: '3. INSTANT RATE OF CHANGE',
          spokenScript: 'That is why a derivative is simply the speedometer reading of any changing graph at a single frozen moment.',
        },
        {
          timeSegment: '0:35 – 0:40',
          section: 'Final CTA',
          visualCue: 'Clean summary diagram comparing formula to visual zoom',
          onScreenText: 'SAVE BEFORE YOUR NEXT EXAM',
          spokenScript: 'Save this visual before your next exam, and comment which math concept you want decoded next.',
        },
      ],
      caption: 'Calculus clicks the second you stop staring at symbols and zoom into the curve.\n\n1. Almost every smooth curve looks straight up close.\n2. The derivative is just rise over run on that tiny straight slice.\n3. Think of it as the exact speedometer reading of a graph at one instant.\n\nSave this for exam week and drop the next topic you want visualized below.',
    },
  },
  {
    id: 'biology',
    label: 'Biology & Science',
    shortLabel: 'Biology',
    description: 'Human physiology, neuroscience, ecology, lab experiments, and science explainers.',
    defaultAudience: 'Science-curious learners, students, and health-minded viewers who love evidence-based stories.',
    defaultOffer: 'Science explainers, study frameworks, lab guides, and educational sponsorships.',
    visualFraming: 'Microscopy & specimen cutaways, clean biological pathway diagrams, experiment setups, and labeled anatomical overlays.',
    starterSparks: [
      'What actually happens inside your neurons during the first 10 minutes of deep sleep.',
      'Why caffeine does not give you energy—it just hijacks one specific receptor.',
      'Under the microscope: how white blood cells physically chase down bacteria.',
      'The evolutionary reason humans get goosebumps when listening to music.',
      'How your circadian clock resets using just 5 minutes of morning photons.',
      'Why octopuses effectively think with all eight arms independently.',
    ],
    starterHookAngles: [
      {
        title: 'Biological Myth Buster',
        hookLine: 'Caffeine gives you zero energy—it just puts tape over your brain’s fatigue alarm.',
        whyItWorks: 'Reframes an everyday habit through a memorable physiological mechanism.',
        visualIdea: 'Animated receptor lock-and-key diagram showing adenosine blocked by caffeine.',
      },
      {
        title: 'Microscope Visual Hook',
        hookLine: 'Watch what happens inside your bloodstream 60 seconds after a paper cut.',
        whyItWorks: 'Macro biological action holds visual attention immediately.',
        visualIdea: 'Labeled cellular diagram stepping through platelets and fibrin mesh formation.',
      },
      {
        title: 'Neuroscience Daily Protocol',
        hookLine: 'Your brain cleans out metabolic waste while you sleep—here is how it happens.',
        whyItWorks: 'Blends fascinating biology with practical human relevance.',
        visualIdea: 'Clean glymphatic flow diagram with 3 timed sleep stage markers.',
      },
    ],
    starterScript: {
      title: 'Why Caffeine Never Gives You Real Energy',
      subtitle: 'The Adenosine Receptor Mechanism',
      category: 'Human Neuroscience',
      goal: 'Explain how adenosine buildup creates sleep pressure and why caffeine temporarily masks fatigue rather than generating energy.',
      framingAndLighting: 'Clean presenter framing paired with high-contrast labeled receptor diagrams.',
      bRollNeeded: 'Diagram showing adenosine docking into brain receptors, then caffeine molecules blocking the dock.',
      beats: [
        {
          timeSegment: '0:00 – 0:04',
          section: 'Visual Hook',
          visualCue: 'Diagram of caffeine molecule snapping into an adenosine receptor',
          onScreenText: 'CAFFEINE ≠ ENERGY',
          spokenScript: 'Your morning coffee does not give you a single drop of real energy.',
        },
        {
          timeSegment: '0:04 – 0:07',
          section: 'Retention Hook',
          visualCue: 'Sleep-pressure gauge filling up across waking hours',
          onScreenText: 'IT BLOCKS THE TIRED SIGNAL',
          spokenScript: 'Instead, it tricks your brain into ignoring how tired you actually are.',
        },
        {
          timeSegment: '0:07 – 0:17',
          section: 'Step 1',
          visualCue: 'Labeled animation of adenosine accumulating from ATP breakdown',
          onScreenText: '1. ADENOSINE BUILDS ALL DAY',
          spokenScript: 'Every hour you are awake, your cells burn fuel and leave behind a molecule called adenosine that signals sleep pressure.',
        },
        {
          timeSegment: '0:17 – 0:27',
          section: 'Step 2',
          visualCue: 'Caffeine shaped like a decoy key blocking the receptor slot',
          onScreenText: '2. CAFFEINE PARKS IN THE SLOT',
          spokenScript: 'Caffeine has a nearly identical shape, so it parks in those receptors first without triggering the sleepy signal.',
        },
        {
          timeSegment: '0:27 – 0:35',
          section: 'Step 3',
          visualCue: 'Flood of waiting adenosine hitting receptors as caffeine wears off',
          onScreenText: '3. THE AFTERNOON CRASH',
          spokenScript: 'When the caffeine clears hours later, all that waiting adenosine rushes in at once—that is your afternoon crash.',
        },
        {
          timeSegment: '0:35 – 0:40',
          section: 'Final CTA',
          visualCue: 'Summary timeline suggesting delaying first cup 60–90 minutes',
          onScreenText: 'SAVE THIS BRAIN SCIENCE',
          spokenScript: 'Save this mechanism for your next coffee break, and follow for more everyday neuroscience.',
        },
      ],
      caption: 'Coffee does not create energy—it temporarily blocks your brain’s fatigue receptor.\n\n1. Adenosine builds up every waking hour to signal sleep pressure.\n2. Caffeine fits the same receptor lock and mutes the signal.\n3. When it wears off, pooled adenosine triggers the afternoon crash.\n\nSave this and comment which biology myth we should unpack next.',
    },
  },
  {
    id: 'saas',
    label: 'SaaS & Business',
    shortLabel: 'SaaS & Biz',
    description: 'Founders, product launches, B2B workflows, AI automation, and revenue playbooks.',
    defaultAudience: 'Founders, operators, and builders scaling software products and lean businesses.',
    defaultOffer: 'SaaS subscriptions, demos, advisory, and productized systems.',
    visualFraming: 'Crisp UI walkthroughs, live dashboard metrics, architecture diagrams, and before/after workflow speed comparisons.',
    starterSparks: [
      'Why 80% of SaaS onboarding flows lose users before minute three (and the fix).',
      'How we replaced 12 hours of weekly manual ops with one automated workflow.',
      'The exact pricing page tweak that increased annual upgrades without discounting.',
      'Stop building features nobody asked for—run this 5-question discovery script instead.',
      'Live breakdown: turning a raw user complaint into a high-converting demo Reel.',
      'How small founder-led teams out-ship 50-person competitors using tight feedback loops.',
    ],
    starterHookAngles: [
      {
        title: 'Onboarding Drop-Off Fix',
        hookLine: 'Most SaaS products do not have a traffic problem—they lose users in the first 90 seconds.',
        whyItWorks: 'Directly hits a high-value retention leak every founder immediately recognizes.',
        visualIdea: 'Side-by-side UX funnel showing empty blank dashboard vs. guided first-win onboarding.',
      },
      {
        title: 'Workflow Time-Saver Demo',
        hookLine: 'This 45-second automation replaced 10 hours of spreadsheet work every Monday.',
        whyItWorks: 'Quantified time savings + live UI proof trigger instant saves and shares.',
        visualIdea: 'Clean zoomed screen recording showing trigger -> AI step -> synced result.',
      },
      {
        title: 'Founder Distribution Lesson',
        hookLine: 'Building in silence is the fastest way to launch to crickets.',
        whyItWorks: 'Resonates strongly with technical founders trying to grow on Instagram.',
        visualIdea: 'Simple 3-pillar distribution loop diagram overlaid on product workspace.',
      },
    ],
    starterScript: {
      title: 'Why SaaS Users Churn in the First 90 Seconds',
      subtitle: 'Designing the Instant First Win',
      category: 'Product & Retention',
      goal: 'Show founders how replacing blank dashboards with a guided first-value flow boosts activation and lowers churn.',
      framingAndLighting: 'Clean founder talking head picture-in-picture over crisp zoomed UI recordings.',
      bRollNeeded: 'Before/after UX comparison: empty settings screen vs. pre-populated first-win walkthrough.',
      beats: [
        {
          timeSegment: '0:00 – 0:04',
          section: 'Visual Hook',
          visualCue: 'Analytics funnel showing 60% drop-off at Step 1 signup',
          onScreenText: 'THE 90-SECOND CHURN TRAP',
          spokenScript: 'Most software products do not have a marketing problem—they lose half their signups in ninety seconds.',
        },
        {
          timeSegment: '0:04 – 0:07',
          section: 'Retention Hook',
          visualCue: 'Zoom onto an overwhelming empty dashboard screen',
          onScreenText: 'KILL THE BLANK DASHBOARD',
          spokenScript: 'Drop a brand-new user into an empty dashboard and their brain immediately hits close.',
        },
        {
          timeSegment: '0:07 – 0:16',
          section: 'Step 1',
          visualCue: 'Screen clip of 3-question goal calibration step',
          onScreenText: '1. ASK THEIR GOAL FIRST',
          spokenScript: 'First, ask three fast calibration questions before the dashboard loads so the workspace adapts to them.',
        },
        {
          timeSegment: '0:16 – 0:26',
          section: 'Step 2',
          visualCue: 'Pre-seeded template loading automatically with user data',
          onScreenText: '2. PRE-BUILD THEIR FIRST WIN',
          spokenScript: 'Second, pre-seed one concrete result—never make them build from an empty state on day one.',
        },
        {
          timeSegment: '0:26 – 0:35',
          section: 'Step 3',
          visualCue: 'Focused 5-step spotlight tour ending on primary create CTA',
          onScreenText: '3. END ON AN ACTION CTA',
          spokenScript: 'Third, end onboarding with one button that creates their first real asset inside the product.',
        },
        {
          timeSegment: '0:35 – 0:40',
          section: 'Final CTA',
          visualCue: 'Clean activation checklist card',
          onScreenText: 'SAVE FOR YOUR NEXT LAUNCH',
          spokenScript: 'Save this onboarding blueprint before your next release, and follow for weekly founder playbooks.',
        },
      ],
      caption: 'Retention starts in the first 90 seconds after signup.\n\n1. Calibrate the user’s goal before showing the full workspace.\n2. Pre-seed their first tangible win instead of an empty state.\n3. Close onboarding with a direct action CTA.\n\nSave this for your next product sprint.',
    },
  },
  {
    id: 'education',
    label: 'Education & Coaching',
    shortLabel: 'Education',
    description: 'Languages, study systems, career skills, finance literacy, and structured teaching.',
    defaultAudience: 'Self-driven learners and professionals upgrading real-world skills fast.',
    defaultOffer: 'Courses, workshops, templates, and group coaching cohorts.',
    visualFraming: 'Structured step-by-step frameworks, annotated note sheets, comparison tables, and crisp visual summaries.',
    starterSparks: [
      'Why rereading your notes feels productive—but active recall triples retention.',
      'The 3-sentence framework that makes you sound instantly clearer in meetings.',
      'How to learn any complex skill in 20 focused hours using micro-drills.',
      'Stop highlighting whole pages: try the 1-margin question method instead.',
      'The 5-minute weekly review habit that compounds learning all year.',
      'Why teaching a concept to an imaginary beginner exposes every blind spot.',
    ],
    starterHookAngles: [
      {
        title: 'Study Method Contrast',
        hookLine: 'Highlighting textbooks feels like studying—it is actually the slowest way to remember anything.',
        whyItWorks: 'Calls out a universal learner habit and promises a faster, evidence-backed swap.',
        visualIdea: 'Split-screen: yellow-highlighted notebook vs. 3-question recall sheet.',
      },
      {
        title: 'Communication Upgrade',
        hookLine: 'Replace this one filler phrase and people immediately take your ideas more seriously.',
        whyItWorks: 'High-utility micro-skill viewers can apply on the same day.',
        visualIdea: 'Clean subtitle comparison showing weak phrasing transformed into concise phrasing.',
      },
      {
        title: '20-Hour Skill Blueprint',
        hookLine: 'You do not need 10,000 hours to get genuinely good—you need 20 structured hours.',
        whyItWorks: 'Makes intimidating goals feel achievable with a clear step-by-step structure.',
        visualIdea: '4-step numbered roadmap animated cleanly across 30 seconds.',
      },
    ],
    starterScript: {
      title: 'Why Highlighting Notes Fails (And What Works)',
      subtitle: 'The 3-Step Active Recall Loop',
      category: 'Learning Science',
      goal: 'Show learners why passive rereading creates an illusion of mastery and give them a 3-step active recall workflow.',
      framingAndLighting: 'Warm desk setup with clear eye-level framing and clean overhead notebook cutaways.',
      bRollNeeded: 'Close-up closing a notebook and writing 3 recall bullets from memory; simple spaced review calendar.',
      beats: [
        {
          timeSegment: '0:00 – 0:04',
          section: 'Visual Hook',
          visualCue: 'Overhead shot pushing away neon highlighters and closing the book',
          onScreenText: 'STOP HIGHLIGHTING EVERYTHING',
          spokenScript: 'Highlighting half your textbook feels productive, yet you forget almost all of it by Friday.',
        },
        {
          timeSegment: '0:04 – 0:07',
          section: 'Retention Hook',
          visualCue: 'Quick graphic comparing Recognition vs. Recall memory',
          onScreenText: 'PASSIVE READING TRICKS YOUR BRAIN',
          spokenScript: 'Recognizing a sentence on a page is not the same as pulling it from memory.',
        },
        {
          timeSegment: '0:07 – 0:16',
          section: 'Step 1',
          visualCue: 'Writing 3 questions in the left margin before reading',
          onScreenText: '1. TURN NOTES INTO QUESTIONS',
          spokenScript: 'First, turn every section header into a question in the margin instead of copying paragraphs.',
        },
        {
          timeSegment: '0:16 – 0:26',
          section: 'Step 2',
          visualCue: 'Closing the page and answering aloud on a blank sheet',
          onScreenText: '2. ANSWER WITH THE BOOK CLOSED',
          spokenScript: 'Second, close the book and explain the answer out loud in plain words—the struggle is where memory locks in.',
        },
        {
          timeSegment: '0:26 – 0:35',
          section: 'Step 3',
          visualCue: 'Simple Day 1 -> Day 3 -> Day 7 checkmarks',
          onScreenText: '3. REVIEW ON DAY 1, 3 & 7',
          spokenScript: 'Third, test yourself again on day three and day seven in five minutes flat.',
        },
        {
          timeSegment: '0:35 – 0:40',
          section: 'Final CTA',
          visualCue: 'Clean 3-step summary card',
          onScreenText: 'SAVE FOR YOUR NEXT STUDY SESSION',
          spokenScript: 'Save this loop before your next study block, and follow for practical learning frameworks.',
        },
      ],
      caption: 'Passive rereading feels smooth because your brain recognizes words—not because you learned them.\n\n1. Turn headings into margin questions.\n2. Close the page and recall the answer aloud.\n3. Re-test quickly on Days 1, 3, and 7.\n\nSave this before your next study session.',
    },
  },
  {
    id: 'filmmaking',
    label: 'Filmmaking & Visual Craft',
    shortLabel: 'Filmmaking',
    description: 'Cinematography, solo shooting, lighting, color grading, sound design, and visual storytelling.',
    defaultAudience: 'Solo filmmakers, videographers, and visual creators elevating camera craft and storytelling.',
    defaultOffer: 'Filmmaking workshops, lighting breakdowns, LUTs, and creative direction.',
    visualFraming: 'Before/after lighting splits, 45° key vs. warm practical contrast, focal length comparisons, and timeline sound-layer breakdowns.',
    starterSparks: [
      'Why locking 24fps at 1/48 shutter instantly adds cinematic motion blur over 60fps.',
      'How one 45-degree window key light + negative fill beats a 3-light studio kit.',
      'The 3-layer sound design stack (room tone, foley, sub-drop) that makes Reels feel expensive.',
      'Why focal length compression at 85mm hides messy backgrounds in small rooms.',
      'Stop cutting on silence—use J-cuts and L-cuts to double short-form pacing.',
      'How to shoot dynamic solo B-roll in 10 minutes with one tripod and three angles.',
    ],
    starterHookAngles: [
      {
        title: 'Split-Screen Lighting Fix',
        hookLine: 'Your camera is not the problem—your overhead light is flattening every shot.',
        whyItWorks: 'Immediate visual before/after stops scroll within 1.5 seconds.',
        visualIdea: 'Split-screen: flat overhead light vs. killed overheads + single side practical.',
      },
      {
        title: 'Motion Blur Breakdown',
        hookLine: 'If your videos look like a TV broadcast instead of a film, check your shutter speed.',
        whyItWorks: 'Diagnoses a subtle visual issue creators feel immediately.',
        visualIdea: 'Side-by-side fast hand movement at 1/500 vs. locked 1/48 shutter.',
      },
      {
        title: '3-Layer Audio Polish',
        hookLine: 'People forgive average video—they instantly swipe away from flat audio.',
        whyItWorks: 'Audio toggles (dry vs. layered sound design) hold high replay retention.',
        visualIdea: 'Timeline visual toggling voiceover -> foley -> ambient room tone.',
      },
    ],
    starterScript: {
      title: 'Why Overhead Lighting Flattens Every Shot',
      subtitle: 'The 60-Second Solo Lighting Reset',
      category: 'Lighting & Framing',
      goal: 'Show how killing overhead lights and angling 45 degrees toward a single directional source creates instant cinematic depth.',
      framingAndLighting: 'Chest-up talking head angled 45° to key light, subtle warm practical lamp in background, negative fill on shadow side.',
      bRollNeeded: 'Split-screen: flat overhead ceiling light vs. directional side key + warm background practical.',
      beats: [
        {
          timeSegment: '0:00 – 0:04',
          section: 'Visual Hook',
          visualCue: 'Split-screen: Left (flat overhead room lights on) vs. Right (overheads off + directional side key)',
          onScreenText: 'KILL YOUR OVERHEAD LIGHTS',
          spokenScript: 'Your camera is not why your footage looks flat—the light on your ceiling is.',
        },
        {
          timeSegment: '0:04 – 0:07',
          section: 'Retention Hook',
          visualCue: 'Quick punch-in highlighting shadow contrast on the far cheek',
          onScreenText: 'SHADOWS CREATE DEPTH',
          spokenScript: 'Depth comes from shadows, and overhead bulbs erase every shadow in the room.',
        },
        {
          timeSegment: '0:07 – 0:16',
          section: 'Step 1',
          visualCue: 'Hand flipping ceiling switch off; room drops into clean contrast',
          onScreenText: '1. TURN OFF ROOM OVERHEADS',
          spokenScript: 'First, turn off every overhead light before you touch a single camera setting.',
        },
        {
          timeSegment: '0:16 – 0:26',
          section: 'Step 2',
          visualCue: 'Turning subject 45° toward window or single directional lamp',
          onScreenText: '2. ANGLE 45° TO ONE KEY',
          spokenScript: 'Second, turn forty-five degrees toward one window or soft key light so one side of your face falls into shadow.',
        },
        {
          timeSegment: '0:26 – 0:35',
          section: 'Step 3',
          visualCue: 'Switching on a small warm practical lamp behind subject for separation',
          onScreenText: '3. ADD ONE BACKGROUND PRACTICAL',
          spokenScript: 'Third, place one warm practical lamp behind you to separate your shoulders from the background.',
        },
        {
          timeSegment: '0:35 – 0:40',
          section: 'Final CTA',
          visualCue: 'Clean final wide-to-tight comparison frame',
          onScreenText: 'SAVE BEFORE YOUR NEXT SHOOT',
          spokenScript: 'Save this 60-second lighting reset before your next shoot, and follow for practical solo setups.',
        },
      ],
      caption: 'You do not need expensive cinema lights to create depth—you need controlled shadows.\n\n1. Turn off flat overhead ceiling lights.\n2. Angle 45° toward one directional window or key light.\n3. Add one warm practical light behind you for separation.\n\nSave this before your next filming session.',
    },
  },
  {
    id: 'custom',
    label: 'Custom Niche',
    shortLabel: 'Custom',
    description: 'Tailor every AI prompt, hook, and workflow to your exact domain or creator brand.',
    defaultAudience: 'Targeted Instagram followers and ideal buyers inside your specific niche.',
    defaultOffer: 'Your flagship product, service, community, or personal brand offer.',
    visualFraming: 'Clear visual proof, split-screen comparisons, annotated steps, and crisp mobile-safe captions tailored directly to your niche.',
    starterSparks: [
      'The biggest myth beginners believe in your niche (and what actually works instead).',
      'Behind-the-scenes breakdown of the exact workflow that saves you hours every week.',
      'Before vs. after transformation showing one small adjustment with a huge payoff.',
      'The 3 mistakes costing people results in your niche right now.',
      'A 40-second teardown of what top performers in your industry do differently.',
      'A distinctive perspective from your real-world experience that challenges outdated habits.',
    ],
    starterHookAngles: [
      {
        title: 'The Myth Buster',
        hookLine: 'Most people in this space focus on the wrong 80%—here is what actually moves the needle.',
        whyItWorks: 'Interrupts scrolled assumptions and signals real practitioner expertise.',
        visualIdea: 'Split-screen comparing the common inefficient approach vs. your streamlined method.',
      },
      {
        title: 'Behind-the-Scenes Proof',
        hookLine: 'Here is the exact 3-step system I use every week to get consistent results.',
        whyItWorks: 'Concrete repeatable frameworks drive high saves and return viewers.',
        visualIdea: 'Step-by-step visual checklist unfolding over real workspace footage.',
      },
      {
        title: 'Mistake Diagnostic',
        hookLine: 'If you are stuck at the same level, check if you are making mistake number two.',
        whyItWorks: 'Opens an immediate curiosity loop that retains viewers past the midpoint.',
        visualIdea: 'Numbered on-screen markers counting down 1 -> 2 -> 3 with crisp visual proof.',
      },
    ],
    starterScript: {
      title: 'The 3-Step Framework Most People Miss',
      subtitle: 'High-Retention Authority Breakdown',
      category: 'Core Framework',
      goal: 'Deliver a clear, save-worthy 40-second breakdown tailored directly to your niche and audience.',
      framingAndLighting: 'Clean eye-level talking head paired with crisp on-screen visual proof and step cards.',
      bRollNeeded: 'Before/after comparison clip or screen proof supporting each of the 3 numbered steps.',
      beats: [
        {
          timeSegment: '0:00 – 0:04',
          section: 'Visual Hook',
          visualCue: 'Clear visual contrast showing the common struggle vs. the clean outcome',
          onScreenText: 'STOP DOING IT THE HARD WAY',
          spokenScript: 'Most people overcomplicate this—and it is the exact reason they stay stuck.',
        },
        {
          timeSegment: '0:04 – 0:07',
          section: 'Retention Hook',
          visualCue: 'Quick punch-in with 3-step roadmap text',
          onScreenText: 'THE 3-STEP FIX',
          spokenScript: 'Here is the simple three-step shift that changes everything in under a week.',
        },
        {
          timeSegment: '0:07 – 0:16',
          section: 'Step 1',
          visualCue: 'Visual proof of cutting the #1 low-leverage habit',
          onScreenText: '1. CUT THE NOISE',
          spokenScript: 'First, remove the busywork that feels productive but produces zero measurable progress.',
        },
        {
          timeSegment: '0:16 – 0:26',
          section: 'Step 2',
          visualCue: 'Annotated example showing the core leverage point',
          onScreenText: '2. LOCK THE CORE LEVER',
          spokenScript: 'Second, focus all your effort on the single highest-leverage step that drives eighty percent of the outcome.',
        },
        {
          timeSegment: '0:26 – 0:35',
          section: 'Step 3',
          visualCue: 'Simple repeatable weekly system checklist',
          onScreenText: '3. MAKE IT REPEATABLE',
          spokenScript: 'Third, turn it into a repeatable fifteen-minute weekly habit you can sustain without burning out.',
        },
        {
          timeSegment: '0:35 – 0:40',
          section: 'Final CTA',
          visualCue: 'Clean closing summary card',
          onScreenText: 'SAVE THIS CHECKLIST',
          spokenScript: 'Save this framework before you forget, and follow for practical breakdowns every week.',
        },
      ],
      caption: 'Simple systems outperform complicated advice every time.\n\n1. Cut low-leverage busywork.\n2. Focus on the one core lever that drives real outcomes.\n3. Repeat it weekly.\n\nSave this and share which step you are applying first.',
    },
  },
];

export const BUSINESS_TYPE_OPTIONS: ReadonlyArray<{
  id: BusinessTypeId;
  label: string;
  description: string;
}> = [
  { id: 'solo-creator', label: 'Personal Brand / Creator', description: 'Growing audience, authority, and sponsorships' },
  { id: 'coach-consultant', label: 'Coach / Consultant', description: 'Attracting inbound DMs and high-ticket clients' },
  { id: 'agency-studio', label: 'Agency / Studio', description: 'Showcasing proof, case studies, and retainers' },
  { id: 'saas-product', label: 'SaaS / Digital Product', description: 'Driving signups, demos, and product demand' },
  { id: 'educator-course', label: 'Educator / Course Creator', description: 'Teaching complex topics and filling cohorts' },
  { id: 'ecommerce-brand', label: 'E-Commerce / Local Brand', description: 'Turning short-form reach into direct sales' },
];

export const GROWTH_OBJECTIVE_OPTIONS: ReadonlyArray<{
  id: GrowthObjectiveId;
  label: string;
  shortLabel: string;
  description: string;
  ctaRule: string;
}> = [
  {
    id: 'viral-views',
    label: 'Viral Views & Reach',
    shortLabel: 'Viral Views',
    description: 'Maximize non-follower reach, shares, and breakout Reels.',
    ctaRule: 'End with a high-share debate prompt or saveable visual summary to trigger algorithmic distribution.',
  },
  {
    id: 'followers-subscribers',
    label: 'Followers & Subscribers',
    shortLabel: 'Followers',
    description: 'Convert curious viewers into loyal repeat followers.',
    ctaRule: 'Bridge into the next specific value breakdown ("Follow for part 2 on...") so viewers have a clear reason to subscribe.',
  },
  {
    id: 'high-ticket-clients',
    label: 'High-Ticket Clients & Sales',
    shortLabel: 'Clients & Sales',
    description: 'Turn niche authority into qualified DMs and booked calls.',
    ctaRule: 'Close with one frictionless keyword DM trigger ("Comment AUDIT / PLAN") tied directly to the problem just solved.',
  },
  {
    id: 'watch-time-retention',
    label: 'Watch-Time & Retention',
    shortLabel: 'Retention',
    description: 'Hold 70%+ past second 3 and maximize full-video replays.',
    ctaRule: 'Loop the final sentence cleanly back into frame 1 and deliver the sharpest payoff in the last 6 seconds.',
  },
  {
    id: 'stronger-ctas',
    label: 'Stronger CTAs & Conversion',
    shortLabel: 'CTAs & Conversion',
    description: 'Upgrade passive views into saves, clicks, and lead actions.',
    ctaRule: 'Pair every educational payoff with one explicit, single-action CTA (never stack multiple competing asks).',
  },
];

export const BOTTLENECK_OPTIONS: ReadonlyArray<{
  id: BottleneckId;
  label: string;
  shortLabel: string;
  description: string;
  retentionFocus: string;
}> = [
  {
    id: 'opening-hooks',
    label: '0–3s Hooks',
    shortLabel: '0–3s Hooks',
    description: 'Viewers swipe away before the core point lands.',
    retentionFocus: 'Lead with an unmistakable visual contrast + 4-word on-screen claim in frame 1 before any setup or greeting.',
  },
  {
    id: 'mid-retention-drop',
    label: 'Mid-Video Retention Drop',
    shortLabel: 'Mid Retention',
    description: 'Strong start, but viewers leave halfway through.',
    retentionFocus: 'Insert a pattern interrupt or visual proof shift every 3–5 seconds and open a curiosity loop at second 6 that pays off near the end.',
  },
  {
    id: 'idea-drought',
    label: 'Idea Drought',
    shortLabel: 'Idea Drought',
    description: 'Hard to consistently find fresh, non-generic topics.',
    retentionFocus: 'Anchor every post to one real audience friction point, fresh practitioner angle, or teardown rather than broad generic advice.',
  },
  {
    id: 'weak-ctas',
    label: 'Weak Conversion CTAs',
    shortLabel: 'Weak CTAs',
    description: 'People watch and like, but rarely follow, save, or DM.',
    retentionFocus: 'Tie the CTA directly to the exact asset or transformation demonstrated in the final 8 seconds using one concrete action.',
  },
  {
    id: 'publishing-consistency',
    label: 'Publishing Consistency',
    shortLabel: 'Consistency',
    description: 'Too much friction between raw idea and finished post.',
    retentionFocus: 'Keep production repeatable: one tight 40-second script format, minimal setup friction, and batchable hooks.',
  },
];

export const FOLLOWER_MILESTONE_OPTIONS: readonly string[] = [
  '0 → 10K Followers (6 mo)',
  '10K → 50K Followers (6 mo)',
  '50K → 100K Followers (6–12 mo)',
  '100K → 500K+ Authority (12 mo)',
  'Revenue & Inbound Leads First',
];

export const WEEKLY_CADENCE_OPTIONS: readonly string[] = [
  '2–3 posts / week',
  '3–4 posts / week',
  '5 posts / week',
  'Daily (7 posts / week)',
];

export const OCCUPATION_SKILL_OPTIONS: readonly string[] = [
  'Coach / Mentor',
  'Educator / Teacher',
  'Copywriter / Strategist',
  'Researcher / Scientist',
  'Founder / Operator',
  'Marketer / Media Buyer',
  'Designer / Creative',
  'Software Engineer / Builder',
  'Filmmaker / Video Editor',
  'Clinician / Health Practitioner',
  'Consultant / Advisor',
  'Storyteller / Host',
];

export const TONE_ATTRIBUTE_OPTIONS: readonly string[] = [
  'Direct & Zero-Fluff',
  'Contrarian & Sharp',
  'Warm & Story-Driven',
  'Analytical & Data-Backed',
  'High-Energy & Punchy',
  'Calm & Authoritative',
  'Witty & Conversational',
  'Visual & Demonstrative',
];

export const SPEAKING_CADENCE_OPTIONS: ReadonlyArray<{
  id: string;
  label: string;
  description: string;
}> = [
  {
    id: 'punchy-short',
    label: 'Punchy & Rapid (8–12 words/line)',
    description: 'Fast spoken sentences, crisp visual cuts every 2–3 seconds.',
  },
  {
    id: 'clear-explainer',
    label: 'Clear Visual Explainer (12–16 words/line)',
    description: 'Structured step-by-step clarity with strong visual analogies.',
  },
  {
    id: 'intimate-story',
    label: 'Intimate Storyteller (conversational rhythm)',
    description: 'Calm pacing, deliberate pauses before key insights, personal tone.',
  },
  {
    id: 'bold-authority',
    label: 'Bold Authority & Teardown',
    description: 'Confident claims backed immediately by real proof and examples.',
  },
];

export function getNichePresetMeta(id?: string | null): NichePresetMeta {
  const found = NICHE_PRESETS.find((n) => n.id === id);
  return found ?? NICHE_PRESETS[NICHE_PRESETS.length - 1];
}

export function inferNichePresetId(rawNiche: string): CreatorNichePresetId {
  const lower = (rawNiche || '').toLowerCase();
  if (/\b(math|calculus|algebra|physics|stem|geometry|statistics|engineering|computer science)\b/.test(lower)) {
    return 'mathematics';
  }
  if (/\b(bio|biology|neuro|science|chemistry|medicine|anatomy|lab|ecology|genetics)\b/.test(lower)) {
    return 'biology';
  }
  if (/\b(market|ads|copywrit|funnel|seo|brand|growth|agency|social media|sales)\b/.test(lower)) {
    return 'marketing';
  }
  if (/\b(saas|software|startup|founder|b2b|tech|ai tool|product|business|entrepreneur)\b/.test(lower)) {
    return 'saas';
  }
  if (/\b(fitness|gym|workout|lifting|strength|nutrition|coach|hypertrophy|running|health)\b/.test(lower)) {
    return 'fitness';
  }
  if (/\b(educat|teach|study|tutor|language|course|learning|career|finance)\b/.test(lower)) {
    return 'education';
  }
  if (/\b(film|cinema|camera|video|davinci|edit|lighting|lens|photo|director)\b/.test(lower)) {
    return 'filmmaking';
  }
  return 'custom';
}

export function normalizeInstagramIdentity(raw: string): {
  handle: string;
  cleanUsername: string;
  url: string;
} {
  const trimmed = (raw || '').trim();
  if (!trimmed) {
    return { handle: '', cleanUsername: '', url: '' };
  }
  const urlMatch = trimmed.match(/instagram\.com\/([A-Za-z0-9._]{1,40})/i);
  const candidate = urlMatch
    ? urlMatch[1]
    : trimmed.replace(/^@+/, '').replace(/^https?:\/\/(www\.)?instagram\.com\//i, '').split(/[/?#]/)[0];
  const cleanUsername = candidate.replace(/[^A-Za-z0-9._]/g, '').slice(0, 40);
  if (!cleanUsername) {
    return { handle: '', cleanUsername: '', url: '' };
  }
  return {
    handle: `@${cleanUsername}`,
    cleanUsername,
    url: `https://www.instagram.com/${cleanUsername}/`,
  };
}

export function normalizeExternalUrl(raw: string): string {
  const trimmed = (raw || '').trim();
  if (!trimmed) return '';
  if (/^https?:\/\//i.test(trimmed)) return trimmed.slice(0, 400);
  if (/^[a-zA-Z0-9.-]+\.[a-zA-Z]{2,}/.test(trimmed)) {
    return `https://${trimmed}`.slice(0, 400);
  }
  return '';
}

export function classifyLinkKind(url: string): CreatorAnalyzedLink['kind'] {
  const lower = (url || '').toLowerCase();
  if (lower.includes('instagram.com')) return 'instagram';
  if (lower.includes('youtube.com') || lower.includes('youtu.be')) return 'youtube';
  if (lower.includes('tiktok.com')) return 'tiktok';
  if (/^https?:\/\//.test(lower)) return 'website';
  return 'other';
}

export interface CompileContextInput {
  instagramHandle: string;
  instagramUrl?: string;
  niche: string;
  nichePresetId?: CreatorNichePresetId;
  niches?: string[];
  selectedNichePresetIds?: CreatorNichePresetId[];
  customNiches?: string[];
  occupationsSkills?: string[];
  businessType: BusinessTypeId;
  businessModels?: string[];
  brandVoices?: string[];
  primaryGrowthObjective: GrowthObjectiveId;
  targetFollowersMilestone: string;
  weeklyCadence: string;
  brandVoiceStyle: CreatorBrandVoiceStyle;
  currentBottleneck: BottleneckId;
  analyzedLinks?: CreatorAnalyzedLink[];
  viralVideos?: ViralVideoSubmission[];
  viralVideoInsights?: ViralVideoInsights | null;
}

export function normalizeStringArrayField(
  raw: unknown,
  fallback?: string | string[],
  maxItems = 8,
  maxLen = 70
): string[] {
  const collected: string[] = [];
  const pushClean = (val: unknown) => {
    if (typeof val !== 'string') return;
    const cleaned = val.trim().replace(/\s+/g, ' ').slice(0, maxLen);
    if (cleaned.length < 2) return;
    if (!collected.some((existing) => existing.toLowerCase() === cleaned.toLowerCase())) {
      collected.push(cleaned);
    }
  };

  if (Array.isArray(raw)) {
    for (const item of raw) pushClean(item);
  } else if (typeof raw === 'string' && raw.trim()) {
    for (const part of raw.split(/\s*(?:\+|,|·|\|)\s*/)) pushClean(part);
  }

  if (collected.length === 0 && fallback) {
    if (Array.isArray(fallback)) {
      for (const item of fallback) pushClean(item);
    } else {
      pushClean(fallback);
    }
  }

  return collected.slice(0, maxItems);
}

export function normalizeViralVideos(raw: unknown): ViralVideoSubmission[] {
  if (!Array.isArray(raw)) return [];
  const list: ViralVideoSubmission[] = [];
  for (let i = 0; i < raw.length && list.length < 5; i++) {
    const item = raw[i];
    if (!item || typeof item !== 'object') continue;
    const rec = item as Record<string, unknown>;
    const title = typeof rec.title === 'string' ? rec.title.trim().slice(0, 140) : '';
    const scriptOrNotes =
      typeof rec.scriptOrNotes === 'string' ? rec.scriptOrNotes.trim().slice(0, 1500) : '';
    const url = typeof rec.url === 'string' ? normalizeExternalUrl(rec.url) : '';
    if (!title && !scriptOrNotes && !url) continue;
    list.push({
      id: typeof rec.id === 'string' && rec.id.trim() ? rec.id.trim().slice(0, 64) : `viral-${i + 1}`,
      ...(url ? { url } : {}),
      title: title || (url ? `Top Post (${new URL(url).hostname})` : `Top-Performing Video #${i + 1}`),
      scriptOrNotes,
      ...(typeof rec.viewsLabel === 'string' && rec.viewsLabel.trim()
        ? { viewsLabel: rec.viewsLabel.trim().slice(0, 40) }
        : {}),
      ...(typeof rec.engagementNotes === 'string' && rec.engagementNotes.trim()
        ? { engagementNotes: rec.engagementNotes.trim().slice(0, 220) }
        : {}),
      ...(typeof rec.format === 'string' && rec.format.trim()
        ? { format: rec.format.trim().slice(0, 60) }
        : {}),
    });
  }
  return list;
}

export function normalizeViralVideoInsights(raw: unknown): ViralVideoInsights | null {
  if (!raw || typeof raw !== 'object') return null;
  const rec = raw as Record<string, unknown>;
  const summary = typeof rec.summary === 'string' ? rec.summary.trim().slice(0, 600) : '';
  const provenHooks = normalizeStringArrayField(rec.provenHooks, undefined, 6, 160);
  const pacingPatterns = normalizeStringArrayField(rec.pacingPatterns, undefined, 5, 160);
  const winningTopics = normalizeStringArrayField(rec.winningTopics, undefined, 6, 120);
  const audienceTriggers = normalizeStringArrayField(rec.audienceTriggers, undefined, 6, 140);
  const repeatableFormula =
    typeof rec.repeatableFormula === 'string' ? rec.repeatableFormula.trim().slice(0, 400) : '';

  if (
    !summary &&
    provenHooks.length === 0 &&
    pacingPatterns.length === 0 &&
    winningTopics.length === 0 &&
    audienceTriggers.length === 0 &&
    !repeatableFormula
  ) {
    return null;
  }

  return {
    analyzedAt:
      typeof rec.analyzedAt === 'string' && rec.analyzedAt
        ? rec.analyzedAt.slice(0, 64)
        : new Date().toISOString(),
    summary,
    provenHooks,
    pacingPatterns,
    winningTopics,
    audienceTriggers,
    repeatableFormula,
  };
}

export function compileDeterministicViralInsights(
  videos: ViralVideoSubmission[],
  nicheLabel: string
): ViralVideoInsights | null {
  if (!videos || videos.length === 0) return null;
  const provenHooks = videos
    .map((v) => v.title || v.scriptOrNotes.split(/[.!?\n]/)[0] || '')
    .filter((s) => s.length >= 6)
    .slice(0, 4);
  const pacingPatterns = videos
    .map((v) =>
      v.format
        ? `${v.format}: direct payoff tied to "${v.title.slice(0, 48)}"`
        : `Tight proof-first delivery modeled after "${v.title.slice(0, 48)}"`
    )
    .slice(0, 3);
  const winningTopics = Array.from(
    new Set(
      videos
        .map((v) => v.title.slice(0, 72))
        .filter(Boolean)
    )
  ).slice(0, 4);
  const audienceTriggers = videos
    .map((v) => v.engagementNotes || `High curiosity & save value for ${nicheLabel} viewers`)
    .filter(Boolean)
    .slice(0, 4);

  return {
    analyzedAt: new Date().toISOString(),
    summary: `Synthesized ${videos.length} top-performing ${nicheLabel} post${videos.length > 1 ? 's' : ''} to preserve the hooks, topics, and triggers your audience already responded to.`,
    provenHooks,
    pacingPatterns,
    winningTopics,
    audienceTriggers,
    repeatableFormula: `Open with the proven tension from "${winningTopics[0] || nicheLabel}", back it immediately with tangible proof, and double down on ${audienceTriggers[0] || 'high-save clarity'}.`,
  };
}

export function isFilmmakingNiche(
  niche?: string | null,
  presetIds?: readonly string[] | null
): boolean {
  if (Array.isArray(presetIds) && presetIds.includes('filmmaking')) return true;
  if (!niche || !niche.trim()) return false;
  return /\b(film|filmmak|cinema|camera|video production|videograph|davinci|color grad|lighting|lens|director)\b/i.test(
    niche
  );
}

export function resolveCombinedNicheSelection(input: {
  niche?: string;
  nichePresetId?: CreatorNichePresetId;
  selectedNichePresetIds?: readonly string[];
  customNiches?: readonly string[];
}): {
  primaryPresetId: CreatorNichePresetId;
  selectedNichePresetIds: CreatorNichePresetId[];
  customNiches: string[];
  selectedNiches: string[];
  combinedLabel: string;
  includesFilmmaking: boolean;
} {
  const validPresetIds = Array.from(
    new Set(
      (Array.isArray(input.selectedNichePresetIds) ? input.selectedNichePresetIds : [])
        .filter((id): id is CreatorNichePresetId =>
          NICHE_PRESETS.some((p) => p.id === id && p.id !== 'custom')
        )
    )
  ).slice(0, 5);

  const customNiches = Array.from(
    new Set(
      (Array.isArray(input.customNiches) ? input.customNiches : [])
        .filter((c): c is string => typeof c === 'string')
        .map((c) => c.trim().replace(/\s+/g, ' ').slice(0, 180))
        .filter((c) => c.length >= 2)
    )
  ).slice(0, 5);

  const presetLabels = validPresetIds.map((id) => getNichePresetMeta(id).label);
  const selectedNiches = dedupeCreatorNicheLabels(presetLabels, customNiches);

  if (selectedNiches.length > 0) {
    const primaryPresetId: CreatorNichePresetId =
      validPresetIds[0] ||
      (input.nichePresetId && input.nichePresetId !== 'custom'
        ? input.nichePresetId
        : inferNichePresetId(customNiches[0] || input.niche || ''));
    const combinedLabel = selectedNiches.join(' + ').slice(0, 180);
    const includesFilmmaking = isFilmmakingNiche(combinedLabel, validPresetIds);
    return {
      primaryPresetId,
      selectedNichePresetIds: validPresetIds.length > 0 ? validPresetIds : [primaryPresetId],
      customNiches,
      selectedNiches,
      combinedLabel,
      includesFilmmaking,
    };
  }

  const rawNiche = (input.niche || '').trim().slice(0, 180);
  const primaryPresetId: CreatorNichePresetId =
    input.nichePresetId && NICHE_PRESETS.some((p) => p.id === input.nichePresetId)
      ? input.nichePresetId
      : inferNichePresetId(rawNiche);
  const fallbackLabel = rawNiche || getNichePresetMeta(primaryPresetId).label;
  const splitParts = rawNiche
    ? rawNiche
        .split(/\s*\+\s*/)
        .map((s) => s.trim())
        .filter(Boolean)
    : [fallbackLabel];
  const inferredIds: CreatorNichePresetId[] =
    primaryPresetId !== 'custom' ? [primaryPresetId] : ['custom'];

  return {
    primaryPresetId,
    selectedNichePresetIds: inferredIds,
    customNiches: primaryPresetId === 'custom' && rawNiche ? splitParts : [],
    selectedNiches: splitParts.length > 0 ? splitParts : [fallbackLabel],
    combinedLabel: fallbackLabel,
    includesFilmmaking: isFilmmakingNiche(fallbackLabel, inferredIds),
  };
}

export function compileCreatorAIContext(
  input: CompileContextInput,
  aiOverrides?: Partial<CompiledAIContext>
): CompiledAIContext {
  const nicheSel = resolveCombinedNicheSelection({
    niche: input.niche,
    nichePresetId: input.nichePresetId,
    selectedNichePresetIds: input.selectedNichePresetIds,
    customNiches: input.customNiches,
  });
  const presetId = nicheSel.primaryPresetId;
  const preset = getNichePresetMeta(presetId);
  const allPresetMetas = nicheSel.selectedNichePresetIds.map((id) => getNichePresetMeta(id));
  const biz = BUSINESS_TYPE_OPTIONS.find((b) => b.id === input.businessType) ?? BUSINESS_TYPE_OPTIONS[0];
  const businessModels = normalizeStringArrayField(input.businessModels, biz.label, 6, 160);
  const businessModelsLabel = businessModels.join(' + ');
  const occupationsSkills = normalizeStringArrayField(input.occupationsSkills, undefined, 8, 160);
  const goal = GROWTH_OBJECTIVE_OPTIONS.find((g) => g.id === input.primaryGrowthObjective) ?? GROWTH_OBJECTIVE_OPTIONS[0];
  const bottleneck = BOTTLENECK_OPTIONS.find((b) => b.id === input.currentBottleneck) ?? BOTTLENECK_OPTIONS[0];

  const ig = normalizeInstagramIdentity(input.instagramHandle || input.instagramUrl || '');
  const creatorHandle = ig.handle || '';
  const subjectLabel = creatorHandle || 'Your brand';
  const nicheLabel = nicheSel.combinedLabel;
  const isMultiNiche = nicheSel.selectedNiches.length > 1;
  const voiceStyle: Partial<CreatorBrandVoiceStyle> = input.brandVoiceStyle || {};
  const audience =
    voiceStyle.targetAudience?.trim() ||
    (isMultiNiche
      ? `Creators, learners, and buyers at the intersection of ${nicheSel.selectedNiches.join(' and ')}`
      : `People following and learning about ${nicheLabel}`);
  const offer = voiceStyle.coreOffer?.trim() || '';
  const tones = normalizeStringArrayField(
    input.brandVoices && input.brandVoices.length > 0 ? input.brandVoices : voiceStyle.toneAttributes,
    ['Clear & Practical'],
    6,
    120
  );
  const cadence = voiceStyle.speakingCadence?.trim() || 'Natural conversational pacing';
  const avoidList =
    voiceStyle.avoidRules && voiceStyle.avoidRules.length > 0
      ? voiceStyle.avoidRules
      : [
          'Never open with "Hey guys, welcome back" or slow throat-clearing intros.',
          'Avoid generic AI filler words ("unlock", "delve", "game-changer", "elevate").',
          !nicheSel.includesFilmmaking
            ? 'Never inject camera gear, shutter speed, or filmmaking metaphors unless explicitly requested.'
            : 'Keep camera advice practical and usable solo without crew gear.',
        ];

  const inspectedSummary = (input.analyzedLinks || [])
    .filter((l) => l.summary && l.summary.trim())
    .map((l) => `${l.kind.toUpperCase()} (${l.url}): ${l.summary}`)
    .join(' | ');

  const viralInsights =
    normalizeViralVideoInsights(input.viralVideoInsights) ||
    compileDeterministicViralInsights(normalizeViralVideos(input.viralVideos), nicheLabel);

  const skillsClause =
    occupationsSkills.length > 0
      ? `combining ${occupationsSkills.join(', ')} expertise`
      : `operating as a ${businessModelsLabel.toLowerCase()}`;

  const cadenceLabel = /\bpacing$/i.test(cadence) ? cadence.toLowerCase() : `${cadence.toLowerCase()} pacing`;

  const strategicBlendNarrative =
    aiOverrides?.strategicBlendNarrative?.trim() ||
    `${subjectLabel} sits at the intersection of ${nicheLabel}, ${skillsClause} across ${businessModelsLabel}. Every piece of content blends a ${tones.join(' + ')} delivery with ${cadenceLabel}—turning real experience into practical outcomes for ${audience}${
      viralInsights?.repeatableFormula ? ` while doubling down on proven winner patterns (${viralInsights.repeatableFormula})` : ''
    }.`;

  const cleanAudienceClause = audience.replace(/[.!?]+$/g, '').trim();
  const cleanOfferClause = offer.replace(/[.!?]+$/g, '').trim();
  const rawPositioningStatement =
    aiOverrides?.positioningStatement?.trim() ||
    `${subjectLabel} blends ${nicheLabel}${occupationsSkills.length > 0 ? ` as a ${occupationsSkills.join(' / ')}` : ''} (${businessModelsLabel}), helping ${cleanAudienceClause} get clear results${cleanOfferClause ? ` through ${cleanOfferClause}` : ''}.`;
  const positioningStatement = sanitizeCreatorPositioning(rawPositioningStatement, {
    handle: ig.handle,
    brandName: subjectLabel,
    maxLen: 320,
  });

  const voiceDnaSummary =
    aiOverrides?.voiceDnaSummary?.trim() ||
    `${tones.join(', ')} voice with ${cadence} pacing. Speaks naturally to ${audience} with concrete, domain-native proof.`;

  const retentionRule = aiOverrides?.retentionRule?.trim() || bottleneck.retentionFocus;
  const ctaPlaybook = aiOverrides?.ctaPlaybook?.trim() || goal.ctaRule;
  const combinedVisualGuidance = Array.from(
    new Set(allPresetMetas.map((m) => m.visualFraming))
  ).join(' Combined with: ');
  const visualFramingGuidance =
    aiOverrides?.visualFramingGuidance?.trim() || combinedVisualGuidance || preset.visualFraming;

  const combinedHookAngles = (() => {
    if (Array.isArray(aiOverrides?.viralHookAngles) && aiOverrides.viralHookAngles.length > 0) {
      return aiOverrides.viralHookAngles.slice(0, 3);
    }
    if (!isMultiNiche) {
      return preset.starterHookAngles.map((a, idx) => ({
        id: `hook-angle-${idx + 1}`,
        ...a,
      }));
    }
    const merged: CompiledAIContext['viralHookAngles'] = [];
    for (let i = 0; i < allPresetMetas.length && merged.length < 3; i++) {
      const m = allPresetMetas[i];
      const angle = m.starterHookAngles[0];
      if (angle) {
        merged.push({
          id: `hook-angle-${merged.length + 1}`,
          title: `${angle.title} (${m.shortLabel})`,
          hookLine: angle.hookLine,
          whyItWorks: angle.whyItWorks,
          visualIdea: angle.visualIdea,
        });
      }
    }
    for (const customIndustry of nicheSel.customNiches) {
      if (merged.length >= 3) break;
      merged.push({
        id: `hook-angle-${merged.length + 1}`,
        title: `${customIndustry} × ${preset.shortLabel} Crossover`,
        hookLine: `What nobody in ${customIndustry} tells you—explained through ${nicheSel.selectedNiches[0]}.`,
        whyItWorks: 'Combines your unique industry crossover into an instantly memorable angle.',
        visualIdea: `Split-screen connecting ${customIndustry} real-world proof with clear ${preset.shortLabel} callouts.`,
      });
    }
    let fillIdx = 1;
    while (merged.length < 3) {
      const fallbackAngle = preset.starterHookAngles[fillIdx % preset.starterHookAngles.length];
      merged.push({
        id: `hook-angle-${merged.length + 1}`,
        ...fallbackAngle,
      });
      fillIdx++;
    }
    return merged.slice(0, 3);
  })();

  const signaturePhrases =
    Array.isArray(aiOverrides?.signaturePhrases) && aiOverrides.signaturePhrases.length > 0
      ? aiOverrides.signaturePhrases.slice(0, 6)
      : [
          `Here is what actually matters in ${nicheLabel}.`,
          'Watch what happens when you fix this one step.',
          'Save this breakdown before you forget it.',
        ];

  const viralPatternsSummary =
    aiOverrides?.viralPatternsSummary?.trim() || viralInsights?.summary || '';
  const provenHooks =
    Array.isArray(aiOverrides?.provenHooks) && aiOverrides.provenHooks.length > 0
      ? aiOverrides.provenHooks.slice(0, 5)
      : viralInsights?.provenHooks || [];
  const audienceTriggers =
    Array.isArray(aiOverrides?.audienceTriggers) && aiOverrides.audienceTriggers.length > 0
      ? aiOverrides.audienceTriggers.slice(0, 5)
      : viralInsights?.audienceTriggers || [];

  const systemBrief =
    aiOverrides?.systemBrief?.trim() ||
    [
      `Creator: ${creatorHandle} | Niches / Industries: ${nicheLabel}`,
      ...(occupationsSkills.length > 0 ? [`Occupations & Skills: ${occupationsSkills.join(' · ')}`] : []),
      `Business Models: ${businessModelsLabel}`,
      `Strategic Synthesis: ${strategicBlendNarrative}`,
      `Audience: ${audience}`,
      `Core Offer: ${offer}`,
      `Primary Growth Goal: ${goal.label} (Milestone: ${input.targetFollowersMilestone || 'Consistent Growth'}, Cadence: ${input.weeklyCadence || '3–4 posts / week'})`,
      `Voice DNA: ${voiceDnaSummary}`,
      `Active Bottleneck & Retention Rule (${bottleneck.label}): ${retentionRule}`,
      `Conversion CTA Playbook: ${ctaPlaybook}`,
      `Domain Visual Framing: ${visualFramingGuidance}`,
      ...(viralPatternsSummary ? [`Proven Viral Winner DNA: ${viralPatternsSummary}`] : []),
      ...(provenHooks.length > 0 ? [`Proven Past Hooks: ${provenHooks.join(' | ')}`] : []),
      ...(audienceTriggers.length > 0 ? [`Proven Audience Triggers: ${audienceTriggers.join(' | ')}`] : []),
      ...(inspectedSummary ? [`Verified Source Signals: ${inspectedSummary}`] : []),
    ].join('\n');

  return {
    version: 2,
    compiledAt: new Date().toISOString(),
    creatorHandle,
    nicheLabel,
    nichePresetId: presetId,
    selectedNichePresetIds: nicheSel.selectedNichePresetIds,
    selectedNiches: nicheSel.selectedNiches,
    customNiches: nicheSel.customNiches,
    occupationsSkills,
    businessTypeLabel: businessModelsLabel,
    businessModels,
    brandVoices: tones,
    primaryGoalLabel: goal.label,
    targetMilestone: input.targetFollowersMilestone || FOLLOWER_MILESTONE_OPTIONS[0],
    weeklyCadence: input.weeklyCadence || WEEKLY_CADENCE_OPTIONS[1],
    bottleneckLabel: bottleneck.label,
    strategicBlendNarrative,
    positioningStatement,
    voiceDnaSummary,
    signaturePhrases,
    avoidList,
    retentionRule,
    ctaPlaybook,
    visualFramingGuidance,
    viralPatternsSummary,
    provenHooks,
    audienceTriggers,
    viralHookAngles: combinedHookAngles,
    systemBrief,
  };
}

/**
 * Canonical prompt prefix prepended automatically to backend Gemini routes so every
 * generation aligns with the creator's calibrated niches, skills, voices, models, viral patterns, and CTA.
 */
export function buildGlobalCreatorContextBlock(
  aiContext: CompiledAIContext | null | undefined,
  profile?: Partial<CreatorProfile> | null
): string {
  if (!aiContext && !profile) return '';

  const ctx =
    aiContext ||
    compileCreatorAIContext({
      instagramHandle: profile?.instagramHandle || '',
      instagramUrl: profile?.instagramUrl || '',
      niche: profile?.niche || 'Creator Content',
      nichePresetId: profile?.nichePresetId,
      niches: profile?.niches,
      selectedNichePresetIds: profile?.selectedNichePresetIds,
      customNiches: profile?.customNiches,
      occupationsSkills: profile?.occupationsSkills,
      businessType: profile?.businessType || 'solo-creator',
      businessModels: profile?.businessModels,
      brandVoices: profile?.brandVoices,
      primaryGrowthObjective: profile?.primaryGrowthObjective || 'followers-subscribers',
      targetFollowersMilestone: profile?.targetFollowersMilestone || FOLLOWER_MILESTONE_OPTIONS[0],
      weeklyCadence: profile?.weeklyCadence || WEEKLY_CADENCE_OPTIONS[1],
      brandVoiceStyle: profile?.brandVoiceStyle || {
        toneAttributes: [],
        speakingCadence: '',
        targetAudience: '',
        coreOffer: '',
        avoidRules: [],
      },
      currentBottleneck: profile?.currentBottleneck || 'opening-hooks',
      analyzedLinks: profile?.analyzedLinks || [],
      viralVideos: profile?.viralVideos || [],
      viralVideoInsights: profile?.viralVideoInsights || null,
    });

  const includesFilmmaking = isFilmmakingNiche(
    ctx.nicheLabel,
    ctx.selectedNichePresetIds || [ctx.nichePresetId]
  );

  const selectedNichesList =
    Array.isArray(ctx.selectedNiches) && ctx.selectedNiches.length > 1
      ? ctx.selectedNiches
      : [];
  const skillsList = Array.isArray(ctx.occupationsSkills) ? ctx.occupationsSkills : [];
  const modelsList = Array.isArray(ctx.businessModels) ? ctx.businessModels : [];
  const provenHooks = Array.isArray(ctx.provenHooks) ? ctx.provenHooks : [];
  const triggers = Array.isArray(ctx.audienceTriggers) ? ctx.audienceTriggers : [];

  const multiNicheRule =
    selectedNichesList.length > 1 || skillsList.length > 1
      ? `STRATEGIC SYNTHESIS RULE: Seamlessly integrate this creator's combined niches (${selectedNichesList.join(' + ') || ctx.nicheLabel})${
          skillsList.length > 0 ? ` and skill stack (${skillsList.join(' + ')})` : ''
        } naturally—never stuff keywords awkwardly. Write with authentic practitioner intuition.`
      : '';

  const nonFilmRule = !includesFilmmaking
    ? 'STRICT DOMAIN LOCK: This creator is NOT a filmmaker. Do NOT mention @revenco.film, camera shutter speed, 24fps/60fps, DaVinci Resolve, or moody gym lighting. All hooks, visual cues, B-roll, examples, and scripts MUST belong 100% to their selected niche(s).'
    : 'DOMAIN CONTEXT: Filmmaking & visual craft is part of this creator’s identity. Camera, lighting, framing, and post-production craft are welcome and should blend natively with their other selected industries (if any).';

  const brandDnaBlock = formatBrandDnaSystemBlock(
    {
      ...(profile || {}),
      brandIdentity:
        profile?.brandIdentity || ctx.brandIdentity || null,
    },
    null
  );

  return [
    '=== CALIBRATED CREATOR AI CONTEXT (ALWAYS OBEY) ===',
    `Creator Handle: ${ctx.creatorHandle}`,
    `Niches / Industries: ${ctx.nicheLabel}`,
    skillsList.length > 0 ? `Occupations & Skills: ${skillsList.join(' · ')}` : '',
    `Business Models: ${modelsList.length > 0 ? modelsList.join(' · ') : ctx.businessTypeLabel}`,
    ctx.strategicBlendNarrative ? `Unified Strategic Blend: ${ctx.strategicBlendNarrative}` : '',
    multiNicheRule,
    `Positioning: ${ctx.positioningStatement}`,
    `Voice DNA & Cadence: ${ctx.voiceDnaSummary}`,
    `Active Growth Objective: ${ctx.primaryGoalLabel} | Target: ${ctx.targetMilestone} | Cadence: ${ctx.weeklyCadence}`,
    `Priority Retention Rule (${ctx.bottleneckLabel}): ${ctx.retentionRule}`,
    `Conversion CTA Playbook: ${ctx.ctaPlaybook}`,
    `Domain Visual Framing Guidance: ${ctx.visualFramingGuidance}`,
    ctx.viralPatternsSummary ? `Proven Viral Video Learnings: ${ctx.viralPatternsSummary}` : '',
    provenHooks.length > 0 ? `Proven Past Hooks That Worked: ${provenHooks.join(' | ')}` : '',
    triggers.length > 0 ? `Proven Audience Triggers: ${triggers.join(' | ')}` : '',
    Array.isArray(ctx.signaturePhrases) && ctx.signaturePhrases.length > 0
      ? `Signature Phrasing: ${ctx.signaturePhrases.join(' · ')}`
      : '',
    Array.isArray(ctx.avoidList) && ctx.avoidList.length > 0
      ? `Hard Avoid List: ${ctx.avoidList.join(' | ')}`
      : '',
    brandDnaBlock,
    nonFilmRule,
    '=== END CREATOR AI CONTEXT ===',
  ]
    .filter(Boolean)
    .join('\n');
}

export function buildRecommendedFirstActions(
  profile: CreatorProfile | null | undefined
): RecommendedFirstAction[] {
  const niche = profile?.aiContext?.nicheLabel || profile?.niche || 'your niche';
  const topHook =
    profile?.aiContext?.viralHookAngles?.[0]?.hookLine ||
    `Contrarian breakdown for ${niche} that stops the scroll in 2 seconds`;
  const bottleneck = profile?.currentBottleneck || 'opening-hooks';
  const goal = profile?.primaryGrowthObjective || 'followers-subscribers';

  const actions: RecommendedFirstAction[] = [];

  if (bottleneck === 'opening-hooks') {
    actions.push({
      id: 'act-hook-sprint',
      title: translateFromActiveLanguage('workspace:onboardingPlan.hookSprintTitle', undefined, 'Fix your 0–3s hook first'),
      subtitle: translateFromActiveLanguage(
        'workspace:onboardingPlan.hookSprintSubtitle',
        { niche: translateNicheFromActiveLanguage(niche) },
        `Draft a Reel around your #1 ${niche} scroll-stopping opener.`
      ),
      ctaLabel: 'Open Hook Studio',
      targetTab: 'brainstorm',
      prefillThought: topHook,
      priorityTag: 'Bottleneck #1',
    });
  } else if (bottleneck === 'mid-retention-drop') {
    actions.push({
      id: 'act-retention-script',
      title: 'Tighten mid-video pacing',
      subtitle: `Map second-by-second visual shifts inside Script Studio for ${niche}.`,
      ctaLabel: 'Open Script Studio',
      targetTab: 'studio',
      priorityTag: 'Bottleneck #1',
    });
  } else if (bottleneck === 'idea-drought') {
    actions.push({
      id: 'act-idea-sparks',
      title: `Generate 3 fresh ${niche} angles`,
      subtitle: 'Turn your calibrated niche brief into ready-to-shoot episode pitches.',
      ctaLabel: 'Start Brainstorm',
      targetTab: 'brainstorm',
      prefillThought: topHook,
      priorityTag: 'Bottleneck #1',
    });
  } else if (bottleneck === 'weak-ctas') {
    actions.push({
      id: 'act-cta-upgrade',
      title: 'Upgrade your conversion CTA',
      subtitle: `Rewrite your closing beat to drive ${
        GROWTH_OBJECTIVE_OPTIONS.find((g) => g.id === goal)?.shortLabel || 'conversions'
      }.`,
      ctaLabel: 'Edit Script CTA',
      targetTab: 'studio',
      priorityTag: 'Bottleneck #1',
    });
  } else {
    actions.push({
      id: 'act-weekly-batch',
      title: 'Lock this week’s posting cadence',
      subtitle: `Batch 1 high-leverage ${niche} script and schedule your shoot block below.`,
      ctaLabel: 'Draft First Script',
      targetTab: 'brainstorm',
      prefillThought: topHook,
      priorityTag: 'Bottleneck #1',
    });
  }

  actions.push({
    id: 'act-strategy-board',
    title: 'Wire outlier research on Strategy Board',
    subtitle: `Drop 2 winning ${niche} references next to your Brand Voice DNA.`,
    ctaLabel: 'Open Strategy Board',
    targetTab: 'aiboard',
    priorityTag: 'Research',
  });

  if (goal === 'high-ticket-clients' || goal === 'stronger-ctas') {
    actions.push({
      id: 'act-carousel-authority',
      title: 'Build a saveable authority Carousel',
      subtitle: `Turn your ${niche} core offer into a 7-slide swipe deck with a DM CTA.`,
      ctaLabel: 'Open Carousels',
      targetTab: 'carousels',
      priorityTag: 'Conversion',
    });
  } else {
    actions.push({
      id: 'act-analyze-outlier',
      title: 'Reverse-engineer a winning Reel',
      subtitle: `Upload a viral ${niche} reference to clone its pacing and hook rhythm.`,
      ctaLabel: 'Open Analyzer',
      targetTab: 'analyzer',
      priorityTag: 'Outlier Intel',
    });
  }

  return actions.slice(0, 3);
}

export function getNicheStarterSparks(
  profileOrPreset?: CreatorProfile | CreatorNichePresetId | string | null
): string[] {
  if (!profileOrPreset) {
    return getNichePresetMeta('custom').starterSparks;
  }
  if (typeof profileOrPreset === 'string') {
    const preset = NICHE_PRESETS.find((n) => n.id === profileOrPreset);
    if (preset) return preset.starterSparks;
    return getNichePresetMeta(inferNichePresetId(profileOrPreset)).starterSparks;
  }
  const presetIds =
    profileOrPreset.selectedNichePresetIds && profileOrPreset.selectedNichePresetIds.length > 0
      ? profileOrPreset.selectedNichePresetIds
      : profileOrPreset.aiContext?.selectedNichePresetIds &&
          profileOrPreset.aiContext.selectedNichePresetIds.length > 0
        ? profileOrPreset.aiContext.selectedNichePresetIds
        : [profileOrPreset.nichePresetId || inferNichePresetId(profileOrPreset.niche)];

  const customHooks = (profileOrPreset.aiContext?.viralHookAngles || [])
    .map((h) => h.hookLine)
    .filter(Boolean);

  const provenViralHooks = (
    profileOrPreset.viralVideoInsights?.provenHooks ||
    profileOrPreset.aiContext?.provenHooks ||
    []
  ).filter(Boolean);

  const viralTopics = (profileOrPreset.viralVideoInsights?.winningTopics || [])
    .map((topic) => `Part 2 follow-up on "${topic}"—flipping the biggest question viewers asked`)
    .filter(Boolean);

  const interleavedPresetSparks: string[] = [];
  const metas = presetIds.map((id) => getNichePresetMeta(id));
  const maxLen = Math.max(...metas.map((m) => m.starterSparks.length), 0);
  for (let i = 0; i < maxLen; i++) {
    for (const meta of metas) {
      if (meta.starterSparks[i]) {
        interleavedPresetSparks.push(meta.starterSparks[i]);
      }
    }
  }

  const customNiches = profileOrPreset.customNiches || profileOrPreset.aiContext?.customNiches || [];
  const skills = profileOrPreset.occupationsSkills || profileOrPreset.aiContext?.occupationsSkills || [];
  const skillPerspectiveSparks =
    skills.length > 0
      ? [
          `From a ${skills[0]}’s lens: the #1 mistake costing people progress in ${profileOrPreset.niche || 'your niche'}.`,
        ]
      : [];
  const customIndustrySparks = customNiches.map(
    (industry) =>
      `The #1 myth holding beginners back in ${industry}—and the visual proof that flips it in 30 seconds.`
  );

  return Array.from(
    new Set([
      ...provenViralHooks,
      ...customHooks,
      ...viralTopics,
      ...skillPerspectiveSparks,
      ...customIndustrySparks,
      ...interleavedPresetSparks,
    ])
  ).slice(0, 14);
}

export function buildNicheStarterScript(profile: CreatorProfile): ScriptBlueprint {
  const preset = getNichePresetMeta(profile.nichePresetId || inferNichePresetId(profile.niche));
  const now = new Date().toISOString();
  const topAngle = profile.aiContext?.viralHookAngles?.[0];
  const seed = preset.starterScript;

  return {
    id: `starter-${preset.id}-${Date.now().toString(36)}`,
    dayNumber: 1,
    seriesTotal: 30,
    title: topAngle?.title ? `${topAngle.title} (${profile.aiContext.nicheLabel})` : seed.title,
    subtitle: seed.subtitle,
    category: seed.category,
    targetLength: '~40 seconds',
    goal: seed.goal,
    studioSetup: {
      framingAndLighting: seed.framingAndLighting,
      bRollNeeded: seed.bRollNeeded,
    },
    timeline: seed.beats.map((b, i) => ({
      id: `starter-beat-${i + 1}`,
      timeSegment: b.timeSegment,
      section: b.section,
      visualCue: i === 0 && topAngle?.visualIdea ? topAngle.visualIdea : b.visualCue,
      onScreenText: b.onScreenText,
      spokenScript: i === 0 && topAngle?.hookLine ? topAngle.hookLine : b.spokenScript,
    })),
    caption: seed.caption,
    source: 'generated',
    productionStage: 'scripted',
    createdAt: now,
    updatedAt: now,
  };
}

/**
 * Synthesizes Location & Framing Parameters from Creator DNA Gear & Format
 * so Location & Framing is distinct from Visual Aesthetic / Vibe.
 */
export function buildGearAwareFramingSummary(gear?: {
  cameraBody?: string;
  primaryLens?: string;
  microphone?: string;
  lightingStyle?: string;
  primaryFormat?: string;
}): string {
  const parts: string[] = [];
  const camera = (gear?.cameraBody || '').trim();
  const lens = (gear?.primaryLens || '').trim();
  const mic = (gear?.microphone || '').trim();
  const lighting = (gear?.lightingStyle || '').trim();
  const format = (gear?.primaryFormat || '').trim();

  if (camera || lens) {
    parts.push(`Capture: ${[camera, lens].filter(Boolean).join(' · ')}`);
  } else {
    parts.push('Capture: Steady eye-level or tabletop phone/camera framing');
  }

  if (lighting) {
    parts.push(`Lighting: ${lighting}`);
  } else {
    parts.push('Lighting: Even, clean natural or room lighting');
  }

  if (mic) {
    parts.push(`Audio: ${mic}`);
  } else {
    parts.push('Audio: Clean, close-range voice capture');
  }

  if (format === 'vo_broll') {
    parts.push('Framing: Overhead/close-up process shots paired with clean voiceover');
  } else if (format === 'text_broll') {
    parts.push('Framing: Clean visual demonstrations with high-contrast text-safe space');
  } else if (format === 'cinematic_visual') {
    parts.push('Framing: Intentional Wide -> Medium -> Close-Up visual coverage');
  } else {
    parts.push('Framing: Clear subject-centered anchor with cutaways to visual proof');
  }

  return parts.join(' · ') + '.';
}

/**
 * Generates a dynamic StyleDNA calibrated to the user's multi-select niches, skills, voices & viral winners.
 */
export function buildPersonalizedStyleDNA(
  profile: CreatorProfile,
  gearFormat?: {
    cameraBody?: string;
    primaryLens?: string;
    microphone?: string;
    lightingStyle?: string;
    primaryFormat?: string;
  }
): StyleDNA {
  const ctx = profile.aiContext;
  const nicheShort = (ctx.nicheLabel || 'Creator').trim().slice(0, 180) || 'Creator';
  const viralPacing = profile.viralVideoInsights?.pacingPatterns?.[0];
  const visualAesthetic =
    (profile.brandIdentity?.visualVibe || '').trim() || ctx.visualFramingGuidance;
  const voiceDelivery =
    (profile.brandIdentity?.toneOfVoice || '').trim() || ctx.voiceDnaSummary;
  const framingParameters = buildGearAwareFramingSummary(gearFormat);
  return {
    id: `calibrated-dna-${profile.nichePresetId || 'custom'}`,
    name: `${nicheShort} Voice & Retention Blueprint`,
    sourceLabel: `Calibrated from ${ctx.creatorHandle} (${ctx.businessTypeLabel})`,
    voiceTone: voiceDelivery,
    pacingFormula:
      viralPacing ||
      `35–45 seconds (~95–120 spoken words). Six focused beats built around ${ctx.bottleneckLabel}: immediate contrast hook -> fast proof -> 3 crisp steps -> ${ctx.primaryGoalLabel} CTA.`,
    hookPattern:
      (ctx.provenHooks && ctx.provenHooks[0]) ||
      ctx.viralHookAngles?.[0]?.hookLine ||
      `Open directly on a clear ${nicheShort} contrast or misconception with zero intro filler.`,
    visualSignature: visualAesthetic,
    captionFormula: `Bold 1-line hook -> 3 concise ${nicheShort} takeaways -> ${ctx.ctaPlaybook}`,
    defaultFraming: framingParameters,
    targetDurationSeconds: 40,
    targetWordRange: [90, 120],
    beatStructure: [
      {
        timeSegment: '0:00 – 0:04',
        section: 'Opening Hook',
        purpose: `Stop the scroll with domain-native proof or tension for ${nicheShort}.`,
      },
      {
        timeSegment: '0:04 – 0:07',
        section: 'Retention Bridge',
        purpose: ctx.retentionRule,
      },
      {
        timeSegment: '0:07 – 0:16',
        section: 'Step 1',
        purpose: 'Diagnose the root mistake or core mechanism clearly.',
      },
      {
        timeSegment: '0:16 – 0:26',
        section: 'Step 2',
        purpose: 'Deliver the concrete demonstration, framework, or proof.',
      },
      {
        timeSegment: '0:26 – 0:35',
        section: 'Step 3',
        purpose: 'Show the repeatable shift or payoff viewers can apply immediately.',
      },
      {
        timeSegment: '0:35 – 0:40',
        section: 'Final CTA',
        purpose: ctx.ctaPlaybook,
      },
    ],
    signaturePhrases: ctx.signaturePhrases,
  };
}

/**
 * Generates niche-adapted Reference Vault scripts from the creator's selected niches & submitted viral winners.
 * Zero filmmaking-only templates leak into non-filmmaking profiles.
 */
export function buildPersonalizedVaultScripts(profile: CreatorProfile): ScriptBlueprint[] {
  const now = new Date().toISOString();
  const presetIds =
    profile.selectedNichePresetIds && profile.selectedNichePresetIds.length > 0
      ? profile.selectedNichePresetIds
      : [profile.nichePresetId || inferNichePresetId(profile.niche)];

  const scripts: ScriptBlueprint[] = [];

  // 1. Turn any user-submitted Viral Winners into saved Reference Vault Blueprints first
  if (Array.isArray(profile.viralVideos) && profile.viralVideos.length > 0) {
    profile.viralVideos.forEach((vid, idx) => {
      const notes = vid.scriptOrNotes || vid.engagementNotes || '';
      const firstLine = notes.split(/[.!?\n]/)[0]?.trim() || vid.title;
      scripts.push({
        id: `vault-viral-winner-${vid.id || idx + 1}`,
        dayNumber: idx + 1,
        seriesTotal: Math.max(profile.viralVideos?.length || 1, 3),
        title: `Proven Winner: ${vid.title}`,
        subtitle: [vid.viewsLabel, vid.format].filter(Boolean).join(' · ') || 'Submitted Top Performer',
        category: 'Proven Viral Winner',
        targetLength: '~40 seconds',
        goal:
          profile.viralVideoInsights?.repeatableFormula ||
          `Replicate the proven audience trigger from "${vid.title}".`,
        studioSetup: {
          framingAndLighting: profile.aiContext.visualFramingGuidance,
          bRollNeeded: vid.format || 'Visual proof matched to the original winning post format.',
        },
        timeline: [
          {
            id: `vw-b1-${idx}`,
            timeSegment: '0:00 – 0:04',
            section: 'Proven Hook',
            visualCue: vid.format || 'Match the opening visual framing of your winning video.',
            onScreenText: vid.title.slice(0, 44).toUpperCase(),
            spokenScript: firstLine,
          },
          {
            id: `vw-b2-${idx}`,
            timeSegment: '0:04 – 0:28',
            section: 'Core Breakdown',
            visualCue: 'Deliver the core insight, proof, or contrast that drove saves and shares.',
            onScreenText: 'PROVEN MECHANISM',
            spokenScript: notes || `Expand on why "${vid.title}" resonated with your ${profile.niche} audience.`,
          },
          {
            id: `vw-b3-${idx}`,
            timeSegment: '0:28 – 0:40',
            section: 'Final CTA',
            visualCue: 'Close with your calibrated conversion CTA.',
            onScreenText: 'SAVE & FOLLOW',
            spokenScript: profile.aiContext.ctaPlaybook,
          },
        ],
        caption: `${vid.title}\n\n${notes ? notes.slice(0, 260) : profile.aiContext.positioningStatement}`,
        source: 'reference',
        productionStage: 'posted',
        createdAt: now,
        updatedAt: now,
      });
    });
  }

  // 2. Add starter blueprint scripts for each selected niche preset
  presetIds.forEach((id, idx) => {
    const meta = getNichePresetMeta(id);
    const seed = meta.starterScript;
    scripts.push({
      id: `vault-niche-${meta.id}-${idx + 1}`,
      dayNumber: scripts.length + 1,
      seriesTotal: 30,
      title: seed.title,
      subtitle: `${meta.shortLabel} · ${seed.subtitle}`,
      category: seed.category,
      targetLength: '~40 seconds',
      goal: seed.goal,
      studioSetup: {
        framingAndLighting: seed.framingAndLighting,
        bRollNeeded: seed.bRollNeeded,
      },
      timeline: seed.beats.map((b, i) => ({
        id: `vn-${meta.id}-beat-${i + 1}`,
        timeSegment: b.timeSegment,
        section: b.section,
        visualCue: b.visualCue,
        onScreenText: b.onScreenText,
        spokenScript: b.spokenScript,
      })),
      caption: seed.caption,
      source: 'reference',
      productionStage: 'scripted',
      createdAt: now,
      updatedAt: now,
    });
  });

  // 3. Add synthesized Viral Hook Angle blueprints tailored to the user's combined profile
  (profile.aiContext.viralHookAngles || []).slice(0, 2).forEach((angle, idx) => {
    scripts.push({
      id: `vault-angle-${idx + 1}`,
      dayNumber: scripts.length + 1,
      seriesTotal: 30,
      title: angle.title,
      subtitle: `${profile.aiContext.nicheLabel} · Calibrated Angle`,
      category: 'Calibrated Framework',
      targetLength: '~40 seconds',
      goal: angle.whyItWorks,
      studioSetup: {
        framingAndLighting: profile.aiContext.visualFramingGuidance,
        bRollNeeded: angle.visualIdea,
      },
      timeline: [
        {
          id: `va-${idx}-1`,
          timeSegment: '0:00 – 0:04',
          section: 'Visual Hook',
          visualCue: angle.visualIdea,
          onScreenText: angle.title.toUpperCase().slice(0, 36),
          spokenScript: angle.hookLine,
        },
        {
          id: `va-${idx}-2`,
          timeSegment: '0:04 – 0:10',
          section: 'Retention Hook',
          visualCue: 'Deliver immediate domain-native visual proof or contrast.',
          onScreenText: 'WHY IT MATTERS',
          spokenScript: angle.whyItWorks,
        },
        {
          id: `va-${idx}-3`,
          timeSegment: '0:10 – 0:32',
          section: 'Core Value Steps',
          visualCue: profile.aiContext.visualFramingGuidance,
          onScreenText: '3 PRACTICAL STEPS',
          spokenScript: `Walk your ${profile.brandVoiceStyle.targetAudience || 'audience'} through the 3 concrete steps that deliver this result.`,
        },
        {
          id: `va-${idx}-4`,
          timeSegment: '0:32 – 0:40',
          section: 'Final CTA',
          visualCue: 'Clean summary card with one explicit action.',
          onScreenText: 'SAVE THIS FRAMEWORK',
          spokenScript: profile.aiContext.ctaPlaybook,
        },
      ],
      caption: `${angle.hookLine}\n\n${angle.whyItWorks}\n\n${profile.aiContext.ctaPlaybook}`,
      source: 'reference',
      productionStage: 'scripted',
      createdAt: now,
      updatedAt: now,
    });
  });

  return scripts;
}

/**
 * Generates niche-adapted Board Vault swipe items anchored in the user's niches, skill stack & viral winners.
 */
export function buildPersonalizedVaultItems(
  profile: CreatorProfile,
  brandId = 'brand-ottercrew'
): VaultItem[] {
  const now = new Date().toISOString();
  const ctx = profile.aiContext;
  const items: VaultItem[] = [];

  if (profile.viralVideoInsights) {
    items.push({
      id: 'vault-profile-viral-dna',
      brandId,
      title: `Proven Viral Formula · ${ctx.nicheLabel}`,
      platform: 'instagram',
      kind: 'hook',
      content: [
        profile.viralVideoInsights.summary,
        profile.viralVideoInsights.provenHooks.length > 0
          ? `Proven Hooks: ${profile.viralVideoInsights.provenHooks.join(' | ')}`
          : '',
        profile.viralVideoInsights.repeatableFormula
          ? `Repeatable Blueprint: ${profile.viralVideoInsights.repeatableFormula}`
          : '',
      ]
        .filter(Boolean)
        .join('\n\n'),
      whyItWorks:
        profile.viralVideoInsights.audienceTriggers.length > 0
          ? `Proven triggers: ${profile.viralVideoInsights.audienceTriggers.join(', ')}`
          : 'Extracted directly from your top-performing videos.',
      tags: ['viral-dna', 'proven-winner', ...(ctx.selectedNiches || []).slice(0, 2)],
      createdAt: now,
      updatedAt: now,
    });
  }

  (ctx.viralHookAngles || []).forEach((angle, idx) => {
    items.push({
      id: `vault-profile-hook-${idx + 1}`,
      brandId,
      title: `${angle.title} (${ctx.nicheLabel})`,
      platform: 'instagram',
      kind: 'hook',
      content: `Hook: "${angle.hookLine}"\nWhy it works: ${angle.whyItWorks}\nVisual idea: ${angle.visualIdea}`,
      whyItWorks: angle.whyItWorks,
      tags: ['calibrated-hook', ctx.bottleneckLabel.toLowerCase()],
      createdAt: now,
      updatedAt: now,
    });
  });

  items.push({
    id: 'vault-profile-positioning',
    brandId,
    title: `Strategic Blend & CTA Playbook`,
    platform: 'web',
    kind: 'note',
    content: [
      ctx.strategicBlendNarrative || ctx.positioningStatement,
      `Retention Focus (${ctx.bottleneckLabel}): ${ctx.retentionRule}`,
      `CTA Playbook (${ctx.primaryGoalLabel}): ${ctx.ctaPlaybook}`,
    ].join('\n\n'),
    whyItWorks: `Aligns your multi-niche positioning with ${ctx.primaryGoalLabel} and fixes ${ctx.bottleneckLabel}.`,
    tags: ['strategy', 'cta', ...(ctx.occupationsSkills || []).slice(0, 2)],
    createdAt: now,
    updatedAt: now,
  });

  return items;
}

export function buildNicheBrandProfile(
  profile: CreatorProfile,
  existingId = 'brand-ottercrew'
): BrandProfile {
  const now = new Date().toISOString();
  const ctx = profile.aiContext;
  const ig = normalizeInstagramIdentity(profile.instagramHandle || profile.instagramUrl);
  const website =
    profile.analyzedLinks.find((l) => l.kind === 'website')?.url || '';
  const youtube =
    profile.analyzedLinks.find((l) => l.kind === 'youtube')?.url || '';
  const tiktok =
    profile.analyzedLinks.find((l) => l.kind === 'tiktok')?.url || '';

  const displayName = ig.cleanUsername
    ? ig.cleanUsername
    : ctx.nicheLabel.split(/[&·]/)[0].trim() || 'Creator Brand';

  return {
    id: existingId,
    name: displayName,
    handle: ig.handle || '',
    tagline: ctx.positioningStatement.slice(0, 140),
    niche: ctx.nicheLabel,
    roleTitle: ctx.businessTypeLabel,
    businessSummary: ctx.positioningStatement,
    writingStyle: ctx.voiceDnaSummary,
    brandSummary: ctx.systemBrief,
    contentPillars: [
      `${ctx.nicheLabel} Core Insights`,
      `Fixing ${ctx.bottleneckLabel}`,
      `${ctx.primaryGoalLabel} Playbooks`,
      'Fresh Niche Teardowns',
    ],
    toneChillHype: 45,
    toneFilteredUnhinged: 32,
    customDetails: [
      {
        id: 'detail-calibrated-retention',
        label: 'Retention Rule',
        value: ctx.retentionRule,
      },
      {
        id: 'detail-calibrated-cta',
        label: 'CTA Playbook',
        value: ctx.ctaPlaybook,
      },
    ],
    connectedWebsites: website ? [website] : [],
    avatarColor: '#38bdf8',
    isDefault: true,
    socialLinks: {
      instagram: ig.url,
      youtube,
      tiktok,
      linkedin: '',
      facebook: '',
      x: '',
      website,
    },
    voiceSummary: ctx.voiceDnaSummary,
    toneAttributes:
      profile.brandVoiceStyle.toneAttributes.length > 0
        ? profile.brandVoiceStyle.toneAttributes
        : ['Clear', 'Practical'],
    speakingStyle: profile.brandVoiceStyle.speakingCadence || '',
    topPhrases: ctx.signaturePhrases,
    targetAudience: profile.brandVoiceStyle.targetAudience || '',
    coreOffer: profile.brandVoiceStyle.coreOffer || '',
    avoidRules: ctx.avoidList,
    sampleScripts: profile.brandVoiceStyle.writingSample
      ? [profile.brandVoiceStyle.writingSample]
      : [ctx.viralHookAngles[0]?.hookLine || ''],
    createdAt: now,
    updatedAt: now,
  };
}

export function sanitizeCreatorProfilePayload(raw: unknown): CreatorProfile {
  const obj = raw && typeof raw === 'object' ? (raw as Record<string, unknown>) : {};
  const rawHandle = typeof obj.instagramHandle === 'string' ? obj.instagramHandle : '';
  const rawUrl = typeof obj.instagramUrl === 'string' ? obj.instagramUrl : '';
  const ig = normalizeInstagramIdentity(rawHandle || rawUrl);

  const rawAiContext =
    obj.aiContext && typeof obj.aiContext === 'object'
      ? (obj.aiContext as Partial<CompiledAIContext>)
      : undefined;

  const rawSelectedIds = Array.isArray(obj.selectedNichePresetIds)
    ? obj.selectedNichePresetIds
    : Array.isArray(rawAiContext?.selectedNichePresetIds)
      ? rawAiContext.selectedNichePresetIds
      : undefined;

  const rawCustomNiches = Array.isArray(obj.customNiches)
    ? obj.customNiches
    : Array.isArray(rawAiContext?.customNiches)
      ? rawAiContext.customNiches
      : undefined;

  const nicheInput = typeof obj.niche === 'string' ? obj.niche.trim().slice(0, 180) : '';
  const rawPreset = typeof obj.nichePresetId === 'string' ? obj.nichePresetId : '';
  const nicheSel = resolveCombinedNicheSelection({
    niche: nicheInput,
    nichePresetId: NICHE_PRESETS.some((p) => p.id === rawPreset)
      ? (rawPreset as CreatorNichePresetId)
      : undefined,
    selectedNichePresetIds: rawSelectedIds,
    customNiches: rawCustomNiches,
  });
  const niches = normalizeStringArrayField(obj.niches, nicheSel.selectedNiches, 8, 180);

  const occupationsSkills = normalizeStringArrayField(
    obj.occupationsSkills ?? rawAiContext?.occupationsSkills,
    undefined,
    8,
    160
  );

  const rawBiz = typeof obj.businessType === 'string' ? obj.businessType : '';
  const businessType = BUSINESS_TYPE_OPTIONS.some((b) => b.id === rawBiz)
    ? (rawBiz as BusinessTypeId)
    : 'solo-creator';
  const defaultBizLabel =
    BUSINESS_TYPE_OPTIONS.find((b) => b.id === businessType)?.label || 'Personal Brand / Creator';
  const businessModels = normalizeStringArrayField(
    obj.businessModels ?? rawAiContext?.businessModels,
    defaultBizLabel,
    6,
    160
  );

  const rawGoal = typeof obj.primaryGrowthObjective === 'string' ? obj.primaryGrowthObjective : '';
  const primaryGrowthObjective = GROWTH_OBJECTIVE_OPTIONS.some((g) => g.id === rawGoal)
    ? (rawGoal as GrowthObjectiveId)
    : 'followers-subscribers';

  const rawBottleneck = typeof obj.currentBottleneck === 'string' ? obj.currentBottleneck : '';
  const currentBottleneck = BOTTLENECK_OPTIONS.some((b) => b.id === rawBottleneck)
    ? (rawBottleneck as BottleneckId)
    : 'opening-hooks';

  const targetFollowersMilestone =
    typeof obj.targetFollowersMilestone === 'string' && obj.targetFollowersMilestone.trim()
      ? obj.targetFollowersMilestone.trim().slice(0, 120)
      : FOLLOWER_MILESTONE_OPTIONS[0];

  const weeklyCadence =
    typeof obj.weeklyCadence === 'string' && obj.weeklyCadence.trim()
      ? obj.weeklyCadence.trim().slice(0, 80)
      : WEEKLY_CADENCE_OPTIONS[1];

  const rawVoice =
    obj.brandVoiceStyle && typeof obj.brandVoiceStyle === 'object'
      ? (obj.brandVoiceStyle as Record<string, unknown>)
      : {};

  const normalizedVoices = normalizeStringArrayField(
    obj.brandVoices ?? rawVoice.toneAttributes ?? rawAiContext?.brandVoices,
    undefined,
    6,
    120
  );

  const brandVoiceStyle: CreatorBrandVoiceStyle = {
    toneAttributes: normalizedVoices,
    speakingCadence:
      typeof rawVoice.speakingCadence === 'string' && rawVoice.speakingCadence.trim()
        ? rawVoice.speakingCadence.trim().slice(0, 160)
        : '',
    targetAudience:
      typeof rawVoice.targetAudience === 'string'
        ? rawVoice.targetAudience.trim().slice(0, 400)
        : '',
    coreOffer:
      typeof rawVoice.coreOffer === 'string' ? rawVoice.coreOffer.trim().slice(0, 400) : '',
    avoidRules: Array.isArray(rawVoice.avoidRules)
      ? rawVoice.avoidRules
          .filter((v): v is string => typeof v === 'string' && v.trim().length > 0)
          .map((v) => v.trim().slice(0, 200))
          .slice(0, 8)
      : [],
    ...(typeof rawVoice.writingSample === 'string' && rawVoice.writingSample.trim()
      ? { writingSample: rawVoice.writingSample.trim().slice(0, 1200) }
      : {}),
  };

  const analyzedLinks: CreatorAnalyzedLink[] = Array.isArray(obj.analyzedLinks)
    ? obj.analyzedLinks
        .filter((item): item is Record<string, unknown> => Boolean(item && typeof item === 'object'))
        .slice(0, 6)
        .map((item) => {
          const url = normalizeExternalUrl(typeof item.url === 'string' ? item.url : '');
          const status: CreatorAnalyzedLink['status'] =
            item.status === 'inspected' || item.status === 'fallback' ? item.status : 'pending';
          return {
            url,
            kind: classifyLinkKind(url),
            status,
            ...(typeof item.title === 'string' ? { title: item.title.slice(0, 140) } : {}),
            ...(typeof item.summary === 'string' ? { summary: item.summary.slice(0, 400) } : {}),
            ...(Array.isArray(item.signals)
              ? {
                  signals: item.signals
                    .filter((s): s is string => typeof s === 'string')
                    .map((s) => s.slice(0, 120))
                    .slice(0, 5),
                }
              : {}),
          };
        })
        .filter((l) => Boolean(l.url))
    : [];

  const provenWinners = normalizePersonalWinnersList(obj.provenWinners, 8);
  const rawViralVideos = normalizeViralVideos(obj.viralVideos);
  const viralVideos =
    rawViralVideos.length > 0
      ? rawViralVideos
      : provenWinners.slice(0, 5).map((w) => personalWinnerToViralSubmission(w));
  const viralVideoInsights =
    normalizeViralVideoInsights(obj.viralVideoInsights) ||
    (provenWinners.length > 0
      ? synthesizeViralInsightsFromWinners(provenWinners, nicheSel.combinedLabel)
      : viralVideos.length > 0
        ? compileDeterministicViralInsights(viralVideos, nicheSel.combinedLabel)
        : null);
  const hasViralVideos = Boolean(
    obj.hasViralVideos || provenWinners.length > 0 || viralVideos.length > 0
  );

  const aiContext = compileCreatorAIContext(
    {
      instagramHandle: ig.handle,
      instagramUrl: ig.url,
      niche: nicheSel.combinedLabel,
      nichePresetId: nicheSel.primaryPresetId,
      niches,
      selectedNichePresetIds: nicheSel.selectedNichePresetIds,
      customNiches: nicheSel.customNiches,
      occupationsSkills,
      businessType,
      businessModels,
      brandVoices: normalizedVoices,
      primaryGrowthObjective,
      targetFollowersMilestone,
      weeklyCadence,
      brandVoiceStyle,
      currentBottleneck,
      analyzedLinks,
      viralVideos,
      viralVideoInsights,
    },
    rawAiContext
  );

  const onboardingCompletedAt =
    typeof obj.onboardingCompletedAt === 'string' && obj.onboardingCompletedAt
      ? obj.onboardingCompletedAt.slice(0, 64)
      : null;
  const onboardingSkippedAt =
    typeof obj.onboardingSkippedAt === 'string' && obj.onboardingSkippedAt
      ? obj.onboardingSkippedAt.slice(0, 64)
      : null;
  const resolvedUserUid =
    typeof obj.userUid === 'string' && obj.userUid.trim()
      ? obj.userUid.trim().slice(0, 128)
      : undefined;
  const calibratedByUid =
    typeof obj.calibratedByUid === 'string' && obj.calibratedByUid.trim()
      ? obj.calibratedByUid.trim().slice(0, 128)
      : resolvedUserUid;
  const calibratedByEmail =
    typeof obj.calibratedByEmail === 'string' && obj.calibratedByEmail.trim()
      ? obj.calibratedByEmail.trim().slice(0, 180)
      : undefined;
  const calibratedByName =
    typeof obj.calibratedByName === 'string' && obj.calibratedByName.trim()
      ? obj.calibratedByName.trim().slice(0, 120)
      : undefined;
  const calibrationStatus: 'completed' | 'skipped' | undefined = onboardingCompletedAt
    ? 'completed'
    : onboardingSkippedAt
      ? 'skipped'
      : obj.calibrationStatus === 'completed' || obj.calibrationStatus === 'skipped'
        ? obj.calibrationStatus
        : undefined;

  const resolvedVoiceDna = sanitizeVoiceDnaProfile(obj.voiceDna ?? rawAiContext?.voiceDna);
  const rawBrandIdentity = obj.brandIdentity ?? rawAiContext?.brandIdentity;
  const resolvedBrandIdentity = hasAnyBrandIdentityFields(
    rawBrandIdentity as Partial<BrandIdentityProfile> | null | undefined
  )
    ? normalizeBrandIdentity(rawBrandIdentity, {
        instagramHandle: ig.handle,
        brandVoices: normalizedVoices,
        brandVoiceStyle,
        aiContext,
      })
    : undefined;
  const rawMemory = obj.creatorMemory ?? rawAiContext?.creatorMemory;
  const resolvedCreatorMemory = rawMemory ? sanitizeCreatorMemoryStore(rawMemory) : undefined;
  const rawDmPers =
    (rawAiContext?.dmPersonalization && typeof rawAiContext.dmPersonalization === 'object'
      ? rawAiContext.dmPersonalization
      : null) ||
    (obj.dmPersonalization && typeof obj.dmPersonalization === 'object'
      ? (obj.dmPersonalization as Partial<DmPersonalizationSlice>)
      : null);
  const resolvedDmPersonalization: DmPersonalizationSlice | undefined = rawDmPers
    ? {
        dmAutopilotMode:
          rawDmPers.dmAutopilotMode === 'hook' ||
          rawDmPers.dmAutopilotMode === 'lighting' ||
          rawDmPers.dmAutopilotMode === 'board'
            ? rawDmPers.dmAutopilotMode
            : 'default',
        dmPreferredFormats: Array.isArray(rawDmPers.dmPreferredFormats)
          ? rawDmPers.dmPreferredFormats.filter(
              (f): f is DmPersonalizationSlice['dmPreferredFormats'][number] =>
                f === 'talking_head' ||
                f === 'cinematic_visual' ||
                f === 'vo_broll' ||
                f === 'text_broll'
            )
          : ['talking_head', 'cinematic_visual'],
        contentOutputLanguage:
          typeof rawDmPers.contentOutputLanguage === 'string' &&
          rawDmPers.contentOutputLanguage.trim()
            ? rawDmPers.contentOutputLanguage.trim().slice(0, 40)
            : 'English',
        tabooWords: Array.isArray(rawDmPers.tabooWords)
          ? rawDmPers.tabooWords
              .filter((w): w is string => typeof w === 'string' && w.trim().length > 0)
              .map((w) => w.trim().slice(0, 48))
              .slice(0, 30)
          : [],
        defaultCta:
          typeof rawDmPers.defaultCta === 'string'
            ? rawDmPers.defaultCta.trim().slice(0, 220)
            : '',
      }
    : undefined;
  const aiContextWithVoiceDna: CompiledAIContext = {
    ...aiContext,
    ...(resolvedBrandIdentity ? { brandIdentity: resolvedBrandIdentity } : {}),
    ...(resolvedVoiceDna ? { voiceDna: resolvedVoiceDna } : {}),
    ...(resolvedCreatorMemory ? { creatorMemory: resolvedCreatorMemory } : {}),
    ...(resolvedDmPersonalization ? { dmPersonalization: resolvedDmPersonalization } : {}),
  };

  const rawRadar =
    obj.radarProfile && typeof obj.radarProfile === 'object'
      ? (obj.radarProfile as Record<string, unknown>)
      : null;
  const resolvedRadarProfile: CreatorRadarProfile | undefined =
    rawRadar &&
    typeof rawRadar.nicheLabel === 'string' &&
    rawRadar.nicheLabel.trim() &&
    typeof rawRadar.nicheKey === 'string' &&
    rawRadar.nicheKey.trim()
      ? {
          nicheLabel: rawRadar.nicheLabel.trim().slice(0, 180),
          nicheKey: rawRadar.nicheKey.trim().toLowerCase().slice(0, 80),
          voiceSummary:
            typeof rawRadar.voiceSummary === 'string'
              ? rawRadar.voiceSummary.trim().slice(0, 400)
              : '',
          interestTags: Array.isArray(rawRadar.interestTags)
            ? Array.from(
                new Set(
                  rawRadar.interestTags
                    .filter((t): t is string => typeof t === 'string')
                    .map((t) =>
                      t
                        .trim()
                        .toLowerCase()
                        .replace(/[^a-z0-9]+/g, '-')
                        .replace(/^-+|-+$/g, '')
                        .slice(0, 48)
                    )
                    .filter(Boolean)
                )
              ).slice(0, 6)
            : [],
          ...(typeof rawRadar.analyzedAt === 'string' && rawRadar.analyzedAt.trim()
            ? { analyzedAt: rawRadar.analyzedAt.trim().slice(0, 64) }
            : {}),
        }
      : undefined;

  return {
    ...(resolvedUserUid ? { userUid: resolvedUserUid } : {}),
    ...(calibratedByUid ? { calibratedByUid } : {}),
    ...(calibratedByEmail ? { calibratedByEmail } : {}),
    ...(calibratedByName ? { calibratedByName } : {}),
    ...(calibrationStatus ? { calibrationStatus } : {}),
    instagramHandle: ig.handle,
    instagramUrl: ig.url,
    niche: nicheSel.combinedLabel,
    nichePresetId: nicheSel.primaryPresetId,
    niches,
    selectedNichePresetIds: nicheSel.selectedNichePresetIds,
    customNiches: nicheSel.customNiches,
    occupationsSkills,
    businessType,
    businessModels,
    brandVoices: normalizedVoices,
    primaryGrowthObjective,
    targetFollowersMilestone,
    weeklyCadence,
    brandVoiceStyle,
    currentBottleneck,
    analyzedLinks,
    hasViralVideos,
    viralVideos,
    ...(provenWinners.length > 0 ? { provenWinners } : {}),
    viralVideoInsights,
    aiContext: aiContextWithVoiceDna,
    ...(resolvedBrandIdentity ? { brandIdentity: resolvedBrandIdentity } : {}),
    ...(typeof obj.personalHelperName === 'string' && obj.personalHelperName.trim()
      ? {
          personalHelperName: obj.personalHelperName
            .replace(/[\u0000-\u001F\u007F]/g, '')
            .replace(/\s+/g, ' ')
            .trim()
            .slice(0, 24),
        }
      : {}),
    ...(resolvedRadarProfile ? { radarProfile: resolvedRadarProfile } : {}),
    ...(resolvedVoiceDna ? { voiceDna: resolvedVoiceDna } : {}),
    ...(resolvedCreatorMemory ? { creatorMemory: resolvedCreatorMemory } : {}),
    ...(obj.creatorPersona !== undefined
      ? { creatorPersona: normalizeCreatorOnCameraPersona(obj.creatorPersona) }
      : {}),
    onboardingCompletedAt,
    onboardingSkippedAt,
    tourCompletedAt:
      typeof obj.tourCompletedAt === 'string' && obj.tourCompletedAt
        ? obj.tourCompletedAt.slice(0, 64)
        : null,
    updatedAt:
      typeof obj.updatedAt === 'string' && obj.updatedAt
        ? obj.updatedAt.slice(0, 64)
        : new Date().toISOString(),
  };
}

/**
 * Returns true when a user has already completed OR explicitly skipped calibration,
 * so the app remembers their decision and does not repeatedly prompt them.
 */
export function hasResolvedOnboarding(profile: CreatorProfile | null | undefined): boolean {
  return Boolean(profile?.onboardingCompletedAt || profile?.onboardingSkippedAt);
}

/**
 * Pre-Dashboard Onboarding Gate:
 * Prompts first-time users who have neither completed (`onboardingCompletedAt`)
 * nor skipped (`onboardingSkippedAt`) calibration. Returning users who already
 * completed or skipped are remembered and go straight into the workspace unless
 * `forceOpen` (Recalibrate) is triggered.
 */
export function shouldShowOnboardingGate(
  profile: CreatorProfile | null | undefined,
  options: {
    isAutostartPreview?: boolean;
    forceOpen?: boolean;
    cloudHydrated?: boolean;
    isGuest?: boolean;
  } = {}
): boolean {
  if (options.forceOpen) return true;
  if (options.isAutostartPreview) return false;
  if (hasResolvedOnboarding(profile)) return false;
  if (!options.isGuest && options.cloudHydrated === false) return false;
  return true;
}

export const CREATOR_PROFILE_HEADER = 'X-Creator-Profile-Context';

export function encodeCreatorContextHeader(aiContext: CompiledAIContext | null | undefined): string {
  if (!aiContext) return '';
  try {
    const compact = {
      creatorHandle: aiContext.creatorHandle,
      nicheLabel: aiContext.nicheLabel,
      nichePresetId: aiContext.nichePresetId,
      selectedNichePresetIds: (aiContext.selectedNichePresetIds || []).slice(0, 5),
      selectedNiches: (aiContext.selectedNiches || []).slice(0, 6),
      customNiches: (aiContext.customNiches || []).slice(0, 5),
      occupationsSkills: (aiContext.occupationsSkills || []).slice(0, 6),
      businessTypeLabel: aiContext.businessTypeLabel,
      businessModels: (aiContext.businessModels || []).slice(0, 5),
      brandVoices: (aiContext.brandVoices || []).slice(0, 6),
      primaryGoalLabel: aiContext.primaryGoalLabel,
      targetMilestone: aiContext.targetMilestone,
      weeklyCadence: aiContext.weeklyCadence,
      bottleneckLabel: aiContext.bottleneckLabel,
      strategicBlendNarrative: (aiContext.strategicBlendNarrative || '').slice(0, 300),
      positioningStatement: aiContext.positioningStatement.slice(0, 260),
      voiceDnaSummary: aiContext.voiceDnaSummary.slice(0, 260),
      retentionRule: aiContext.retentionRule.slice(0, 220),
      ctaPlaybook: aiContext.ctaPlaybook.slice(0, 220),
      visualFramingGuidance: aiContext.visualFramingGuidance.slice(0, 240),
      viralPatternsSummary: (aiContext.viralPatternsSummary || '').slice(0, 240),
      provenHooks: (aiContext.provenHooks || []).slice(0, 3),
      audienceTriggers: (aiContext.audienceTriggers || []).slice(0, 3),
      signaturePhrases: (aiContext.signaturePhrases || []).slice(0, 4),
      avoidList: (aiContext.avoidList || []).slice(0, 4),
      ...(aiContext.brandIdentity ? { brandIdentity: aiContext.brandIdentity } : {}),
    };
    const json = JSON.stringify(compact);
    if (typeof btoa === 'function') {
      const bytes = new TextEncoder().encode(json);
      let binary = '';
      for (let i = 0; i < bytes.length; i++) binary += String.fromCharCode(bytes[i]);
      return btoa(binary);
    }
    return Buffer.from(json, 'utf8').toString('base64');
  } catch {
    return '';
  }
}

export function decodeCreatorContextHeader(rawHeader: string | null | undefined): CompiledAIContext | null {
  if (!rawHeader || typeof rawHeader !== 'string' || rawHeader.length > 10240) return null;
  try {
    const json =
      typeof Buffer !== 'undefined'
        ? Buffer.from(rawHeader, 'base64').toString('utf8')
        : new TextDecoder().decode(Uint8Array.from(atob(rawHeader), (c) => c.charCodeAt(0)));
    const parsed = JSON.parse(json) as Partial<CompiledAIContext>;
    if (!parsed || typeof parsed !== 'object' || !parsed.nicheLabel) return null;
    const presetId = NICHE_PRESETS.some((p) => p.id === parsed.nichePresetId)
      ? (parsed.nichePresetId as CreatorNichePresetId)
      : inferNichePresetId(String(parsed.nicheLabel));
    const selectedNichePresetIds = Array.isArray(parsed.selectedNichePresetIds)
      ? parsed.selectedNichePresetIds.filter((id): id is CreatorNichePresetId =>
          NICHE_PRESETS.some((p) => p.id === id)
        )
      : [presetId];
    const selectedNiches = Array.isArray(parsed.selectedNiches)
      ? parsed.selectedNiches.filter((s): s is string => typeof s === 'string').slice(0, 6)
      : [String(parsed.nicheLabel).slice(0, 180)];
    const customNiches = Array.isArray(parsed.customNiches)
      ? parsed.customNiches.filter((s): s is string => typeof s === 'string').slice(0, 5)
      : [];
    return {
      version: 2,
      compiledAt: parsed.compiledAt || new Date().toISOString(),
      creatorHandle: String(parsed.creatorHandle || '@creator').slice(0, 60),
      nicheLabel: String(parsed.nicheLabel).slice(0, 180),
      nichePresetId: presetId,
      selectedNichePresetIds,
      selectedNiches,
      customNiches,
      occupationsSkills: normalizeStringArrayField(parsed.occupationsSkills, undefined, 6, 60),
      businessTypeLabel: String(parsed.businessTypeLabel || 'Personal Brand / Creator').slice(0, 140),
      businessModels: normalizeStringArrayField(parsed.businessModels, parsed.businessTypeLabel, 5, 60),
      brandVoices: normalizeStringArrayField(parsed.brandVoices, undefined, 6, 60),
      primaryGoalLabel: String(parsed.primaryGoalLabel || 'Followers & Subscribers').slice(0, 80),
      targetMilestone: String(parsed.targetMilestone || FOLLOWER_MILESTONE_OPTIONS[0]).slice(0, 100),
      weeklyCadence: String(parsed.weeklyCadence || WEEKLY_CADENCE_OPTIONS[1]).slice(0, 60),
      bottleneckLabel: String(parsed.bottleneckLabel || '0–3s Hooks').slice(0, 80),
      strategicBlendNarrative: String(parsed.strategicBlendNarrative || '').slice(0, 340),
      positioningStatement: sanitizeCreatorPositioning(parsed.positioningStatement || '', {
        handle: typeof parsed.creatorHandle === 'string' ? parsed.creatorHandle : '',
        maxLen: 320,
      }),
      voiceDnaSummary: String(parsed.voiceDnaSummary || '').slice(0, 320),
      signaturePhrases: Array.isArray(parsed.signaturePhrases)
        ? parsed.signaturePhrases.filter((s): s is string => typeof s === 'string').slice(0, 6)
        : [],
      avoidList: Array.isArray(parsed.avoidList)
        ? parsed.avoidList.filter((s): s is string => typeof s === 'string').slice(0, 6)
        : [],
      retentionRule: String(parsed.retentionRule || '').slice(0, 320),
      ctaPlaybook: String(parsed.ctaPlaybook || '').slice(0, 320),
      visualFramingGuidance: String(parsed.visualFramingGuidance || getNichePresetMeta(presetId).visualFraming).slice(0, 320),
      viralPatternsSummary: String(parsed.viralPatternsSummary || '').slice(0, 280),
      provenHooks: normalizeStringArrayField(parsed.provenHooks, undefined, 4, 160),
      audienceTriggers: normalizeStringArrayField(parsed.audienceTriggers, undefined, 4, 140),
      viralHookAngles: [],
      systemBrief: String(parsed.systemBrief || '').slice(0, 1400),
      ...(parsed.brandIdentity && typeof parsed.brandIdentity === 'object'
        ? { brandIdentity: normalizeBrandIdentity(parsed.brandIdentity) }
        : {}),
    };
  } catch {
    return null;
  }
}
