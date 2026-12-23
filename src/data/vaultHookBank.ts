import type { ProductionFormat } from '../types/script';

export type VaultHookCategory =
  | 'Speed-Teach & Compressed Value'
  | 'Proof-First & Instant Visual Payoff'
  | 'Contrarian & Myth-Breaking'
  | 'Curiosity Gap & Open Loop'
  | 'Storytelling & In-Media-Res'
  | 'Mistake-Fix & Negative Frame'
  | 'Experiment, Challenge & Empirical Test'
  | 'Blueprint, System & Repeatable Framework'
  | 'Identity, Audience Callout & Relatable Truth'
  | 'Cinematic, Visual & Silent Pattern Interrupts';

export const VAULT_HOOK_CATEGORIES: readonly VaultHookCategory[] = [
  'Speed-Teach & Compressed Value',
  'Proof-First & Instant Visual Payoff',
  'Contrarian & Myth-Breaking',
  'Curiosity Gap & Open Loop',
  'Storytelling & In-Media-Res',
  'Mistake-Fix & Negative Frame',
  'Experiment, Challenge & Empirical Test',
  'Blueprint, System & Repeatable Framework',
  'Identity, Audience Callout & Relatable Truth',
  'Cinematic, Visual & Silent Pattern Interrupts',
] as const;

export interface VaultHookItem {
  id: string;
  category: VaultHookCategory;
  template: string;
  formats: ProductionFormat[];
  psychologyTag: string;
  isCustom?: boolean;
  createdAt?: string;
}

export interface AdaptedHookVariation {
  style: 'Sharp Direct' | 'High-Tension' | 'Visual/Cinematic Twist';
  hookText: string;
  onScreenText: string;
  visualDirection: string;
  audioCue: string;
  whyItWorks: string;
}

export interface AdaptedHookResultItem {
  sourceHookId: string;
  sourceTemplate: string;
  category: VaultHookCategory;
  psychologyTag: string;
  variations: AdaptedHookVariation[];
}

const ALL_SPOKEN_AND_VISUAL_FORMATS: ProductionFormat[] = [
  'talking_head',
  'voiceover_broll',
  'text_over_broll',
];

const ALL_FOUR_FORMATS: ProductionFormat[] = [
  'talking_head',
  'voiceover_broll',
  'text_over_broll',
  'cinematic_visual',
];

const VISUAL_BROLL_FORMATS: ProductionFormat[] = [
  'voiceover_broll',
  'text_over_broll',
  'cinematic_visual',
];

const SILENT_VISUAL_FORMATS: ProductionFormat[] = [
  'cinematic_visual',
  'text_over_broll',
];

export const VAULT_HOOK_BANK: readonly VaultHookItem[] = [
  // ============================================================================
  // CATEGORY 1: Speed-Teach & Compressed Value (hook-001 .. hook-021)
  // ============================================================================
  {
    id: 'hook-001',
    category: 'Speed-Teach & Compressed Value',
    template: 'How to [ACHIEVE DESIRED OUTCOME] in [SHORT TIMEFRAME] without [COMMON FRICTION].',
    formats: ALL_SPOKEN_AND_VISUAL_FORMATS,
    psychologyTag: 'Time Compression',
  },
  {
    id: 'hook-002',
    category: 'Speed-Teach & Compressed Value',
    template: 'Give me [N] seconds and I will fix the way you [PERFORM CORE SKILL] forever.',
    formats: ALL_SPOKEN_AND_VISUAL_FORMATS,
    psychologyTag: 'Micro-Commitment',
  },
  {
    id: 'hook-003',
    category: 'Speed-Teach & Compressed Value',
    template: 'I compressed [N] years of [SKILL / CRAFT] into these [N] exact steps.',
    formats: ALL_SPOKEN_AND_VISUAL_FORMATS,
    psychologyTag: 'Experience Distillation',
  },
  {
    id: 'hook-004',
    category: 'Speed-Teach & Compressed Value',
    template: 'The 30-second cheat sheet for [TARGET OUTCOME] when you only have [LIMITED GEAR / TIME].',
    formats: ALL_FOUR_FORMATS,
    psychologyTag: 'Constraint Advantage',
  },
  {
    id: 'hook-005',
    category: 'Speed-Teach & Compressed Value',
    template: 'If you have [SPECIFIC TOOL / SETUP], toggle these [N] settings before your next [PROJECT / SESSION].',
    formats: ALL_FOUR_FORMATS,
    psychologyTag: 'Immediate Utility',
  },
  {
    id: 'hook-006',
    category: 'Speed-Teach & Compressed Value',
    template: 'Skip the [LONG BORING PROCESS]—here is the fastest way to get [HIGH-END RESULT].',
    formats: ALL_SPOKEN_AND_VISUAL_FORMATS,
    psychologyTag: 'Friction Bypass',
  },
  {
    id: 'hook-007',
    category: 'Speed-Teach & Compressed Value',
    template: 'Everything you actually need to know about [COMPLEX TOPIC], explained in under [N] seconds.',
    formats: ALL_SPOKEN_AND_VISUAL_FORMATS,
    psychologyTag: 'Cognitive Relief',
  },
  {
    id: 'hook-008',
    category: 'Speed-Teach & Compressed Value',
    template: 'Do this 10-second check before you ever hit [ACTION / RECORD / PUBLISH] on [PROJECT TYPE].',
    formats: ALL_FOUR_FORMATS,
    psychologyTag: 'Pre-Flight Ritual',
  },
  {
    id: 'hook-009',
    category: 'Speed-Teach & Compressed Value',
    template: 'The lazy creator’s shortcut to [PREMIUM VISUAL / RESULT] in half the time.',
    formats: ALL_SPOKEN_AND_VISUAL_FORMATS,
    psychologyTag: 'Effort Leverage',
  },
  {
    id: 'hook-010',
    category: 'Speed-Teach & Compressed Value',
    template: 'Three micro-adjustments that instantly turn [FLAT / AVERAGE INPUT] into [CINEMATIC / PRO OUTPUT].',
    formats: ALL_FOUR_FORMATS,
    psychologyTag: 'High-Leverage Tweaks',
  },
  {
    id: 'hook-011',
    category: 'Speed-Teach & Compressed Value',
    template: 'Save this before your next [SHOOT / WORKOUT / WORK BLOCK]—you will need step [N].',
    formats: ALL_FOUR_FORMATS,
    psychologyTag: 'Save Trigger',
  },
  {
    id: 'hook-012',
    category: 'Speed-Teach & Compressed Value',
    template: 'How to go from [STARTING STATE] to [FINISHED RESULT] using only [SINGLE TOOL / TECHNIQUE].',
    formats: ALL_FOUR_FORMATS,
    psychologyTag: 'Minimalist Mastery',
  },
  {
    id: 'hook-013',
    category: 'Speed-Teach & Compressed Value',
    template: 'The 1-minute setup that makes [SOLO WORKFLOW / TASK] look like a [FULL CREW / PRO STUDIO] production.',
    formats: ALL_FOUR_FORMATS,
    psychologyTag: 'Production Value Jump',
  },
  {
    id: 'hook-014',
    category: 'Speed-Teach & Compressed Value',
    template: 'If I only had [N] minutes to improve my [SKILL / OUTPUT] today, I would do this exact drill.',
    formats: ALL_SPOKEN_AND_VISUAL_FORMATS,
    psychologyTag: 'Pareto Focus',
  },
  {
    id: 'hook-015',
    category: 'Speed-Teach & Compressed Value',
    template: 'Steal this [N]-second transition to make your next [VIDEO / SEQUENCE] feel seamless.',
    formats: ALL_FOUR_FORMATS,
    psychologyTag: 'Tactical Steal',
  },
  {
    id: 'hook-016',
    category: 'Speed-Teach & Compressed Value',
    template: 'Here is how to dial in [SPECIFIC PARAMETER / LOOK] without touching [COMPLICATED MENU / TOOL].',
    formats: ALL_FOUR_FORMATS,
    psychologyTag: 'Simplicity Unlock',
  },
  {
    id: 'hook-017',
    category: 'Speed-Teach & Compressed Value',
    template: 'The 3-part checklist I run in my head every single time I [PERFORM CORE ACTION].',
    formats: ALL_SPOKEN_AND_VISUAL_FORMATS,
    psychologyTag: 'Mental Model',
  },
  {
    id: 'hook-018',
    category: 'Speed-Teach & Compressed Value',
    template: 'Watch how fast [PROBLEM STATE] disappears when you change [SINGLE VARIABLE].',
    formats: ALL_FOUR_FORMATS,
    psychologyTag: 'Instant Cause-Effect',
  },
  {
    id: 'hook-019',
    category: 'Speed-Teach & Compressed Value',
    template: 'One rule of thumb for [TECHNICAL TOPIC] so you never have to guess [SETTING / DECISION] again.',
    formats: ALL_SPOKEN_AND_VISUAL_FORMATS,
    psychologyTag: 'Decision Elimination',
  },
  {
    id: 'hook-020',
    category: 'Speed-Teach & Compressed Value',
    template: 'How to batch [N] days of [DELIVERABLE / CONTENT] in a single [TIME BLOCK] session.',
    formats: ALL_SPOKEN_AND_VISUAL_FORMATS,
    psychologyTag: 'Batching Efficiency',
  },
  {
    id: 'hook-021',
    category: 'Speed-Teach & Compressed Value',
    template: 'Bookmark this: the exact numbers you need for [SETUP / CONFIGURATION] in any [ENVIRONMENT].',
    formats: ALL_FOUR_FORMATS,
    psychologyTag: 'Reference Anchor',
  },

  // ============================================================================
  // CATEGORY 2: Proof-First & Instant Visual Payoff (hook-022 .. hook-042)
  // ============================================================================
  {
    id: 'hook-022',
    category: 'Proof-First & Instant Visual Payoff',
    template: 'Look at the difference between [SHOT A: STANDARD WAY] and [SHOT B: UPGRADED TECHNIQUE]—here is how I lit it.',
    formats: ALL_FOUR_FORMATS,
    psychologyTag: 'Visual Contrast',
  },
  {
    id: 'hook-023',
    category: 'Proof-First & Instant Visual Payoff',
    template: 'This raw clip looked completely unusable until I applied this [N]-step recovery workflow.',
    formats: ALL_FOUR_FORMATS,
    psychologyTag: 'Rescue Proof',
  },
  {
    id: 'hook-024',
    category: 'Proof-First & Instant Visual Payoff',
    template: 'Same room. Same camera. Same lens. The only thing that changed between these two frames is [SINGLE CHANGE].',
    formats: ALL_FOUR_FORMATS,
    psychologyTag: 'Controlled Comparison',
  },
  {
    id: 'hook-025',
    category: 'Proof-First & Instant Visual Payoff',
    template: 'This entire sequence was filmed solo in [SMALL SPACE / ORDINARY LOCATION] using just [GEAR LIST].',
    formats: ALL_FOUR_FORMATS,
    psychologyTag: 'Behind-the-Scenes Proof',
  },
  {
    id: 'hook-026',
    category: 'Proof-First & Instant Visual Payoff',
    template: 'Here is the final [FINISHED RESULT / SHOT] first—now let’s rewind [N] seconds to see how it was built from scratch.',
    formats: ALL_FOUR_FORMATS,
    psychologyTag: 'Payoff Rewind',
  },
  {
    id: 'hook-027',
    category: 'Proof-First & Instant Visual Payoff',
    template: 'Side-by-side: what [COMMON SETTING] actually does to your [QUALITY METRIC] vs. [PRO SETTING].',
    formats: ALL_FOUR_FORMATS,
    psychologyTag: 'Split-Screen Evidence',
  },
  {
    id: 'hook-028',
    category: 'Proof-First & Instant Visual Payoff',
    template: 'You are looking at a [BUDGET / SIMPLE SETUP] outperforming a [EXPENSIVE / COMPLEX SETUP] in real time.',
    formats: ALL_FOUR_FORMATS,
    psychologyTag: 'David vs Goliath',
  },
  {
    id: 'hook-029',
    category: 'Proof-First & Instant Visual Payoff',
    template: 'Before I explain why this works, listen to the difference between [AUDIO / SAMPLE A] and [AUDIO / SAMPLE B].',
    formats: ALL_FOUR_FORMATS,
    psychologyTag: 'Sensory Proof',
  },
  {
    id: 'hook-030',
    category: 'Proof-First & Instant Visual Payoff',
    template: 'From [RAW UNGRADED / MESSY START] to [FINAL MASTERPIECE] in [N] layers—watch each pass stack up.',
    formats: ALL_FOUR_FORMATS,
    psychologyTag: 'Layer Breakdown',
  },
  {
    id: 'hook-031',
    category: 'Proof-First & Instant Visual Payoff',
    template: 'Every frame you are seeing right now was captured at [UNEXPECTED TIME / CONDITION] with zero [EXTRA HELP / LIGHTS].',
    formats: ALL_FOUR_FORMATS,
    psychologyTag: 'Condition Defiance',
  },
  {
    id: 'hook-032',
    category: 'Proof-First & Instant Visual Payoff',
    template: 'I tracked my [METRIC / OUTPUT] for [N] days straight—here is the exact graph where everything shifted.',
    formats: ALL_SPOKEN_AND_VISUAL_FORMATS,
    psychologyTag: 'Data Receipt',
  },
  {
    id: 'hook-033',
    category: 'Proof-First & Instant Visual Payoff',
    template: 'Don’t blink—watch how moving [ELEMENT] by just [N] inches transforms the entire mood of the frame.',
    formats: ALL_FOUR_FORMATS,
    psychologyTag: 'Micro-Shift Payoff',
  },
  {
    id: 'hook-034',
    category: 'Proof-First & Instant Visual Payoff',
    template: 'Here is what the camera sees in [FINAL FRAME] vs. what the messy [BEHIND-THE-SCENES SETUP] actually looks like.',
    formats: ALL_FOUR_FORMATS,
    psychologyTag: 'Frame vs Reality',
  },
  {
    id: 'hook-035',
    category: 'Proof-First & Instant Visual Payoff',
    template: 'This [N]-second shot took [N] attempts to nail—here is the adjustment that finally made it lock in.',
    formats: ALL_FOUR_FORMATS,
    psychologyTag: 'Earned Mastery',
  },
  {
    id: 'hook-036',
    category: 'Proof-First & Instant Visual Payoff',
    template: 'Freeze on this frame right here: notice how [SUBTLE VISUAL DETAIL] pulls your eye straight to [SUBJECT].',
    formats: ALL_FOUR_FORMATS,
    psychologyTag: 'Guided Observation',
  },
  {
    id: 'hook-037',
    category: 'Proof-First & Instant Visual Payoff',
    template: 'No plugins, no presets—just [CORE TOOL] and this one [TECHNIQUE] you can replicate in 20 seconds.',
    formats: ALL_FOUR_FORMATS,
    psychologyTag: 'Pure Skill Proof',
  },
  {
    id: 'hook-038',
    category: 'Proof-First & Instant Visual Payoff',
    template: 'Here is what happens when you replace [DEFAULT HABIT] with [INTENTIONAL TECHNIQUE] for one week.',
    formats: ALL_FOUR_FORMATS,
    psychologyTag: 'Visible Transformation',
  },
  {
    id: 'hook-039',
    category: 'Proof-First & Instant Visual Payoff',
    template: 'Three angles of the exact same [ACTION / SCENE]—watch why [ANGLE #3] carries 10x more emotion.',
    formats: ALL_FOUR_FORMATS,
    psychologyTag: 'Perspective Proof',
  },
  {
    id: 'hook-040',
    category: 'Proof-First & Instant Visual Payoff',
    template: 'I stripped away every light in the room except [SINGLE SOURCE]—look at the texture that creates.',
    formats: ALL_FOUR_FORMATS,
    psychologyTag: 'Subtractive Proof',
  },
  {
    id: 'hook-041',
    category: 'Proof-First & Instant Visual Payoff',
    template: 'Watch the timeline as this [TRANSITION / CUT] lands—here is the [RHYTHM / AUDIO TRICK] that makes it hit so hard.',
    formats: ALL_FOUR_FORMATS,
    psychologyTag: 'Pacing Anatomy',
  },
  {
    id: 'hook-042',
    category: 'Proof-First & Instant Visual Payoff',
    template: 'The final cut vs. the storyboard sketch I drew on my phone [N] hours earlier.',
    formats: ALL_FOUR_FORMATS,
    psychologyTag: 'Vision to Execution',
  },

  // ============================================================================
  // CATEGORY 3: Contrarian & Myth-Breaking (hook-043 .. hook-063)
  // ============================================================================
  {
    id: 'hook-043',
    category: 'Contrarian & Myth-Breaking',
    template: 'Stop buying [OVERHYPED GEAR / TOOL] when your real bottleneck is [FUNDAMENTAL SKILL].',
    formats: ALL_SPOKEN_AND_VISUAL_FORMATS,
    psychologyTag: 'Status Quo Challenge',
  },
  {
    id: 'hook-044',
    category: 'Contrarian & Myth-Breaking',
    template: 'Almost everyone in [NICHE / INDUSTRY] teaches [POPULAR ADVICE] backwards—here is what actually works.',
    formats: ALL_SPOKEN_AND_VISUAL_FORMATS,
    psychologyTag: 'Paradigm Inversion',
  },
  {
    id: 'hook-045',
    category: 'Contrarian & Myth-Breaking',
    template: 'Why your [OUTPUT / WORK] looks better when you intentionally break the [CLASSIC RULE] rule.',
    formats: ALL_FOUR_FORMATS,
    psychologyTag: 'Rule Permission',
  },
  {
    id: 'hook-046',
    category: 'Contrarian & Myth-Breaking',
    template: 'Unpopular opinion in [NICHE]: [COMMON OBSESSION] matters 10% as much as [OVERLOOKED ELEMENT].',
    formats: ALL_SPOKEN_AND_VISUAL_FORMATS,
    psychologyTag: 'Priority Realignment',
  },
  {
    id: 'hook-047',
    category: 'Contrarian & Myth-Breaking',
    template: 'More [GEAR / EFFORT / COMPLEXITY] is actively making your [RESULT] worse—let me prove it.',
    formats: ALL_FOUR_FORMATS,
    psychologyTag: 'Less-Is-More Shock',
  },
  {
    id: 'hook-048',
    category: 'Contrarian & Myth-Breaking',
    template: 'The biggest lie beginners in [CRAFT] are told is that you need [EXPENSIVE PREREQUISITE] before you start.',
    formats: ALL_SPOKEN_AND_VISUAL_FORMATS,
    psychologyTag: 'Gatekeeping Bust',
  },
  {
    id: 'hook-049',
    category: 'Contrarian & Myth-Breaking',
    template: 'I stopped doing [WIDELY PRAISED HABIT] for 30 days, and my [KEY METRIC / QUALITY] immediately jumped.',
    formats: ALL_SPOKEN_AND_VISUAL_FORMATS,
    psychologyTag: 'Counter-Intuitive Win',
  },
  {
    id: 'hook-050',
    category: 'Contrarian & Myth-Breaking',
    template: 'You don’t have a [SURFACE SYMPTOM] problem—you have a [ROOT CAUSE] problem.',
    formats: ALL_SPOKEN_AND_VISUAL_FORMATS,
    psychologyTag: 'Diagnostic Reframe',
  },
  {
    id: 'hook-051',
    category: 'Contrarian & Myth-Breaking',
    template: 'Why "perfect" [TECHNICAL QUALITY] is the exact reason viewers scroll past your [CONTENT / WORK].',
    formats: ALL_SPOKEN_AND_VISUAL_FORMATS,
    psychologyTag: 'Perfection Trap',
  },
  {
    id: 'hook-052',
    category: 'Contrarian & Myth-Breaking',
    template: 'Forget [TRENDING HACK]—if you don’t nail these first [N] seconds of [FUNDAMENTAL], nothing else saves it.',
    formats: ALL_SPOKEN_AND_VISUAL_FORMATS,
    psychologyTag: 'Foundational Truth',
  },
  {
    id: 'hook-053',
    category: 'Contrarian & Myth-Breaking',
    template: 'The advice that got you from 0 to [INTERMEDIATE LEVEL] is the exact thing keeping you stuck at [PLATEAU].',
    formats: ALL_SPOKEN_AND_VISUAL_FORMATS,
    psychologyTag: 'Growth Ceiling',
  },
  {
    id: 'hook-054',
    category: 'Contrarian & Myth-Breaking',
    template: 'Why I intentionally downgrade [SETTING / TOOL] whenever I want [SPECIFIC AESTHETIC / FEELING].',
    formats: ALL_FOUR_FORMATS,
    psychologyTag: 'Intentional Imperfection',
  },
  {
    id: 'hook-055',
    category: 'Contrarian & Myth-Breaking',
    template: 'Stop trying to fix in [POST-PRODUCTION / STEP 2] what takes 15 seconds to fix in [STEP 1 / ON SET].',
    formats: ALL_FOUR_FORMATS,
    psychologyTag: 'Upstream Fix',
  },
  {
    id: 'hook-056',
    category: 'Contrarian & Myth-Breaking',
    template: 'Everyone obsesses over [VISIBLE ELEMENT], while pros quietly spend 80% of their time on [INVISIBLE ELEMENT].',
    formats: ALL_FOUR_FORMATS,
    psychologyTag: 'Pro Secret',
  },
  {
    id: 'hook-057',
    category: 'Contrarian & Myth-Breaking',
    template: 'If your [WORKFLOW / ROUTINE] takes more than [N] minutes to set up, it’s designed wrong.',
    formats: ALL_SPOKEN_AND_VISUAL_FORMATS,
    psychologyTag: 'Friction Audit',
  },
  {
    id: 'hook-058',
    category: 'Contrarian & Myth-Breaking',
    template: 'Why copying [VIRAL CREATOR / TREND] word-for-word kills your retention—and what to extract instead.',
    formats: ALL_SPOKEN_AND_VISUAL_FORMATS,
    psychologyTag: 'Structural Extraction',
  },
  {
    id: 'hook-059',
    category: 'Contrarian & Myth-Breaking',
    template: 'The truth about [MYTHOLOGIZED GEAR / METHOD]: it only works if your [PRECONDITION] is already dialed in.',
    formats: ALL_SPOKEN_AND_VISUAL_FORMATS,
    psychologyTag: 'Reality Check',
  },
  {
    id: 'hook-060',
    category: 'Contrarian & Myth-Breaking',
    template: 'Why I threw away my [COMPLICATED CHECKLIST / RIG] and replaced it with a single [SIMPLE RULE].',
    formats: ALL_SPOKEN_AND_VISUAL_FORMATS,
    psychologyTag: 'Radical Simplification',
  },
  {
    id: 'hook-061',
    category: 'Contrarian & Myth-Breaking',
    template: 'Stop waiting for [IDEAL CONDITION / LOCATION]—the constraint you hate right now is your best creative signature.',
    formats: ALL_FOUR_FORMATS,
    psychologyTag: 'Constraint Reframe',
  },
  {
    id: 'hook-062',
    category: 'Contrarian & Myth-Breaking',
    template: 'Why the most memorable [SHOTS / STORIES] break the one rule every tutorial tells you to follow.',
    formats: ALL_FOUR_FORMATS,
    psychologyTag: 'Taste Over Rules',
  },
  {
    id: 'hook-063',
    category: 'Contrarian & Myth-Breaking',
    template: 'You don’t need more [IDEAS / MOTIVATION]; you need a system that removes [DAILY DECISION FATIGUE].',
    formats: ALL_SPOKEN_AND_VISUAL_FORMATS,
    psychologyTag: 'Systems Over Willpower',
  },

  // ============================================================================
  // CATEGORY 4: Curiosity Gap & Open Loop (hook-064 .. hook-084)
  // ============================================================================
  {
    id: 'hook-064',
    category: 'Curiosity Gap & Open Loop',
    template: 'There is a hidden detail in this [FRAME / SETUP] that 99% of people miss on the first watch.',
    formats: ALL_FOUR_FORMATS,
    psychologyTag: 'Visual Easter Egg',
  },
  {
    id: 'hook-065',
    category: 'Curiosity Gap & Open Loop',
    template: 'I was today years old when I realized what this overlooked button/feature on [TOOL] actually does.',
    formats: ALL_FOUR_FORMATS,
    psychologyTag: 'Hidden Feature',
  },
  {
    id: 'hook-066',
    category: 'Curiosity Gap & Open Loop',
    template: 'Watch what happens at the [N]-second mark when I turn off [KEY ELEMENT].',
    formats: ALL_FOUR_FORMATS,
    psychologyTag: 'Timed Anticipation',
  },
  {
    id: 'hook-067',
    category: 'Curiosity Gap & Open Loop',
    template: 'Why do all top-performing [CREATORS / FILMS / ATHLETES] quietly do [STRANGE MICRO-ACTION] right before they start?',
    formats: ALL_SPOKEN_AND_VISUAL_FORMATS,
    psychologyTag: 'Insider Anomaly',
  },
  {
    id: 'hook-068',
    category: 'Curiosity Gap & Open Loop',
    template: 'This looks like a [EXPENSIVE / COMPLEX EFFECT], but the object creating it costs less than $[PRICE].',
    formats: ALL_FOUR_FORMATS,
    psychologyTag: 'Low-Cost Illusion',
  },
  {
    id: 'hook-069',
    category: 'Curiosity Gap & Open Loop',
    template: 'One of these two clips was shot on [PRO RIG] and the other on [EVERYDAY DEVICE]—can you spot which is which?',
    formats: ALL_FOUR_FORMATS,
    psychologyTag: 'Blind Test',
  },
  {
    id: 'hook-070',
    category: 'Curiosity Gap & Open Loop',
    template: 'The weird reason your brain perceives [TECHNIQUE A] as amateur and [TECHNIQUE B] as cinematic.',
    formats: ALL_FOUR_FORMATS,
    psychologyTag: 'Perceptual Psychology',
  },
  {
    id: 'hook-071',
    category: 'Curiosity Gap & Open Loop',
    template: 'I never noticed this pattern in [ICONIC WORK / NICHE] until I broke down [N] examples frame by frame.',
    formats: ALL_FOUR_FORMATS,
    psychologyTag: 'Pattern Discovery',
  },
  {
    id: 'hook-072',
    category: 'Curiosity Gap & Open Loop',
    template: 'What happens if you push [PARAMETER / TECHNIQUE] way past the recommended limit?',
    formats: ALL_FOUR_FORMATS,
    psychologyTag: 'Boundary Push',
  },
  {
    id: 'hook-073',
    category: 'Curiosity Gap & Open Loop',
    template: 'There are only three reasons a [PROJECT / VIDEO / SHOT] fails to connect—and #3 is the one nobody checks.',
    formats: ALL_SPOKEN_AND_VISUAL_FORMATS,
    psychologyTag: 'Numbered Open Loop',
  },
  {
    id: 'hook-074',
    category: 'Curiosity Gap & Open Loop',
    template: 'Once you see how [INVISIBLE MECHANISM] works, you can never unsee it in every [VIDEO / FILM] you watch.',
    formats: ALL_FOUR_FORMATS,
    psychologyTag: 'Permanent Perspective',
  },
  {
    id: 'hook-075',
    category: 'Curiosity Gap & Open Loop',
    template: 'How did we pull off this [IMPOSSIBLE / MIRROR SHOT] without [CAMERA / RIG] showing anywhere in the reflection?',
    formats: ALL_FOUR_FORMATS,
    psychologyTag: 'How-Did-They-Do-It',
  },
  {
    id: 'hook-076',
    category: 'Curiosity Gap & Open Loop',
    template: 'The 2-second [SOUND DESIGN / FOLEY TRICK] hiding underneath almost every high-retention [CUT / MONTAGE].',
    formats: ALL_FOUR_FORMATS,
    psychologyTag: 'Subliminal Layer',
  },
  {
    id: 'hook-077',
    category: 'Curiosity Gap & Open Loop',
    template: 'I asked [EXPERT / MENTOR] for one piece of feedback on my [WORK], and their 5-word reply changed everything.',
    formats: ALL_SPOKEN_AND_VISUAL_FORMATS,
    psychologyTag: 'Mentor Quote Loop',
  },
  {
    id: 'hook-078',
    category: 'Curiosity Gap & Open Loop',
    template: 'Why does this ordinary [OBJECT / LOCATION] suddenly feel like a movie set when you stand right here?',
    formats: ALL_FOUR_FORMATS,
    psychologyTag: 'Spatial Mystery',
  },
  {
    id: 'hook-079',
    category: 'Curiosity Gap & Open Loop',
    template: 'Something feels slightly off about this first shot—and fixing that one thing is the secret to [SKILL].',
    formats: ALL_FOUR_FORMATS,
    psychologyTag: 'Diagnostic Curiosity',
  },
  {
    id: 'hook-080',
    category: 'Curiosity Gap & Open Loop',
    template: 'The unspoken rule that separates a [BEGINNER RESULT] from a [MASTER RESULT] in the first 3 seconds.',
    formats: ALL_FOUR_FORMATS,
    psychologyTag: 'Status Gap',
  },
  {
    id: 'hook-081',
    category: 'Curiosity Gap & Open Loop',
    template: 'You have probably walked past a spot like this 100 times without realizing how it looks on a [FOCAL LENGTH / LENS].',
    formats: ALL_FOUR_FORMATS,
    psychologyTag: 'Everyday Reframe',
  },
  {
    id: 'hook-082',
    category: 'Curiosity Gap & Open Loop',
    template: 'What actually happens in the [N] minutes right before the camera rolls on a [SOLO SHOOT / SET].',
    formats: ALL_FOUR_FORMATS,
    psychologyTag: 'Backstage Access',
  },
  {
    id: 'hook-083',
    category: 'Curiosity Gap & Open Loop',
    template: 'This single piece of tape on my [GEAR / FLOOR] saves me at least an hour on every shoot—here’s why.',
    formats: ALL_FOUR_FORMATS,
    psychologyTag: 'Peculiar Object',
  },
  {
    id: 'hook-084',
    category: 'Curiosity Gap & Open Loop',
    template: 'Wait until you see how the shadow line moves when we swap [ELEMENT A] for [ELEMENT B].',
    formats: ALL_FOUR_FORMATS,
    psychologyTag: 'Visual Payoff Loop',
  },

  // ============================================================================
  // CATEGORY 5: Storytelling & In-Media-Res (hook-085 .. hook-105)
  // ============================================================================
  {
    id: 'hook-085',
    category: 'Storytelling & In-Media-Res',
    template: 'It is [EARLY HOUR / LATE HOUR], the light is fading in [N] minutes, and I have one take to get this shot.',
    formats: ALL_FOUR_FORMATS,
    psychologyTag: 'Ticking Clock',
  },
  {
    id: 'hook-086',
    category: 'Storytelling & In-Media-Res',
    template: 'I almost deleted this [RAW CLIP / FOOTAGE] from my drive until I noticed what happened in the last [N] seconds.',
    formats: ALL_FOUR_FORMATS,
    psychologyTag: 'Near-Loss Discovery',
  },
  {
    id: 'hook-087',
    category: 'Storytelling & In-Media-Res',
    template: 'Three months ago, I couldn’t get through a single [SESSION / SHOOT] without [FRUSTRATION]—until I changed one rule.',
    formats: ALL_SPOKEN_AND_VISUAL_FORMATS,
    psychologyTag: 'Turning Point Arc',
  },
  {
    id: 'hook-088',
    category: 'Storytelling & In-Media-Res',
    template: 'The plan for [ORIGINAL CONCEPT] fell apart 10 minutes into the shoot, so here is how we salvaged it with [BACKUP TECHNIQUE].',
    formats: ALL_FOUR_FORMATS,
    psychologyTag: 'Crisis Pivot',
  },
  {
    id: 'hook-089',
    category: 'Storytelling & In-Media-Res',
    template: 'I walked into [LOCATION] with zero script, one lens, and a single goal: capture [EMOTION / CONCEPT].',
    formats: ALL_FOUR_FORMATS,
    psychologyTag: 'Solo Quest',
  },
  {
    id: 'hook-090',
    category: 'Storytelling & In-Media-Res',
    template: 'This is the exact moment I realized I had been overcomplicating [CRAFT / PROCESS] for years.',
    formats: ALL_FOUR_FORMATS,
    psychologyTag: 'Epiphany Moment',
  },
  {
    id: 'hook-091',
    category: 'Storytelling & In-Media-Res',
    template: 'Day [N] of showing up at [TIME / PLACE] until [GOAL / SKILL] finally feels effortless.',
    formats: ALL_FOUR_FORMATS,
    psychologyTag: 'Episodic Streak',
  },
  {
    id: 'hook-092',
    category: 'Storytelling & In-Media-Res',
    template: 'Nobody was watching when I filmed this [SOLO SESSION / TAKE], which is why the [MOOD / PACING] turned out so honest.',
    formats: ALL_FOUR_FORMATS,
    psychologyTag: 'Quiet Vulnerability',
  },
  {
    id: 'hook-093',
    category: 'Storytelling & In-Media-Res',
    template: 'Everything went wrong at [LOCATION / SET] today—and somehow it gave us the best [HERO FRAME] of the week.',
    formats: ALL_FOUR_FORMATS,
    psychologyTag: 'Happy Accident',
  },
  {
    id: 'hook-094',
    category: 'Storytelling & In-Media-Res',
    template: 'If I could send a 30-second voice note back to myself on Day 1 of [PURSUIT], this is what I would say.',
    formats: ALL_SPOKEN_AND_VISUAL_FORMATS,
    psychologyTag: 'Time-Capsule Advice',
  },
  {
    id: 'hook-095',
    category: 'Storytelling & In-Media-Res',
    template: 'I had [N] minutes before [DEADLINE / EVENT] started and my main setup still wasn’t working.',
    formats: ALL_FOUR_FORMATS,
    psychologyTag: 'High-Stakes Pressure',
  },
  {
    id: 'hook-096',
    category: 'Storytelling & In-Media-Res',
    template: 'We drove [N] hours for a 15-second window of light—here is what the camera caught before the clouds closed in.',
    formats: ALL_FOUR_FORMATS,
    psychologyTag: 'Earned Payoff',
  },
  {
    id: 'hook-097',
    category: 'Storytelling & In-Media-Res',
    template: 'Every project hits a wall around the halfway mark. Today, that wall looked like [SPECIFIC OBSTACLE].',
    formats: ALL_FOUR_FORMATS,
    psychologyTag: 'Honest Process',
  },
  {
    id: 'hook-098',
    category: 'Storytelling & In-Media-Res',
    template: 'I used to hate filming in [HARSH CONDITION / SMALL ROOM] until I learned to treat it like a character.',
    formats: ALL_FOUR_FORMATS,
    psychologyTag: 'Mindset Shift Story',
  },
  {
    id: 'hook-099',
    category: 'Storytelling & In-Media-Res',
    template: 'Here is the story behind a [N]-second [DETAIL SHOT] that most viewers scroll past without a second thought.',
    formats: ALL_FOUR_FORMATS,
    psychologyTag: 'Craft Appreciation',
  },
  {
    id: 'hook-100',
    category: 'Storytelling & In-Media-Res',
    template: 'The first 10 takes felt completely forced. Then on take 11, I stopped trying to [BAD HABIT] and just did this.',
    formats: ALL_FOUR_FORMATS,
    psychologyTag: 'Breakthrough Take',
  },
  {
    id: 'hook-101',
    category: 'Storytelling & In-Media-Res',
    template: 'A quiet morning, a single cup of coffee, and [N] minutes to build something from a blank timeline.',
    formats: VISUAL_BROLL_FORMATS,
    psychologyTag: 'Atmospheric Ritual',
  },
  {
    id: 'hook-102',
    category: 'Storytelling & In-Media-Res',
    template: 'I promised myself I wouldn’t wrap tonight until this [TRANSITION / LIGHTING SETUP] felt completely invisible.',
    formats: ALL_FOUR_FORMATS,
    psychologyTag: 'Obsessive Craft',
  },
  {
    id: 'hook-103',
    category: 'Storytelling & In-Media-Res',
    template: 'What starts as a messy voice memo at [TIME] and ends up on the screen by midnight.',
    formats: ALL_FOUR_FORMATS,
    psychologyTag: 'Creation Genesis',
  },
  {
    id: 'hook-104',
    category: 'Storytelling & In-Media-Res',
    template: 'Last year this exact [CAMERA MOVE / LIGHTING SETUP] intimidated me. Today I dialed it in solo in under [N] minutes.',
    formats: ALL_FOUR_FORMATS,
    psychologyTag: 'Progress Proof',
  },
  {
    id: 'hook-105',
    category: 'Storytelling & In-Media-Res',
    template: 'Sometimes the best creative decision on a [PROJECT TYPE] is throwing away the shot list and following [NATURAL ELEMENT / LIGHT].',
    formats: VISUAL_BROLL_FORMATS,
    psychologyTag: 'Intuitive Pivot',
  },

  // ============================================================================
  // CATEGORY 6: Mistake-Fix & Negative Frame (hook-106 .. hook-126)
  // ============================================================================
  {
    id: 'hook-106',
    category: 'Mistake-Fix & Negative Frame',
    template: 'If your [VIDEO / OUTPUT] still feels flat after [EDITING / EFFORT], you are probably making mistake #2.',
    formats: ALL_FOUR_FORMATS,
    psychologyTag: 'Diagnostic Hook',
  },
  {
    id: 'hook-107',
    category: 'Mistake-Fix & Negative Frame',
    template: 'Stop placing your [CAMERA / LIGHT / SUBJECT] right against [COMMON BAD POSITION]—do this 2-foot shift instead.',
    formats: ALL_FOUR_FORMATS,
    psychologyTag: 'Spatial Correction',
  },
  {
    id: 'hook-108',
    category: 'Mistake-Fix & Negative Frame',
    template: 'Three silent mistakes that immediately give away an amateur [SHOT / EDIT / ROUTINE].',
    formats: ALL_FOUR_FORMATS,
    psychologyTag: 'Amateur Tell',
  },
  {
    id: 'hook-109',
    category: 'Mistake-Fix & Negative Frame',
    template: 'This one default setting on your [DEVICE / APP] is quietly ruining your [QUALITY / sharpness / color].',
    formats: ALL_FOUR_FORMATS,
    psychologyTag: 'Hidden Sabotage',
  },
  {
    id: 'hook-110',
    category: 'Mistake-Fix & Negative Frame',
    template: 'Never start a [VIDEO / SCENE / SESSION] with [WEAK OPENING]—open on [HIGH-TENSION ACTION] instead.',
    formats: ALL_FOUR_FORMATS,
    psychologyTag: 'Opening Replacement',
  },
  {
    id: 'hook-111',
    category: 'Mistake-Fix & Negative Frame',
    template: 'Why your [MOVEMENT / TRANSITION / DELIVERY] feels jittery—and the 5-second body-mechanics fix.',
    formats: ALL_FOUR_FORMATS,
    psychologyTag: 'Physical Fix',
  },
  {
    id: 'hook-112',
    category: 'Mistake-Fix & Negative Frame',
    template: 'The #1 reason solo creators burn out mid-shoot on [PROJECT TYPE]—and how to restructure your [SHOT ORDER] to prevent it.',
    formats: ALL_SPOKEN_AND_VISUAL_FORMATS,
    psychologyTag: 'Burnout Prevention',
  },
  {
    id: 'hook-113',
    category: 'Mistake-Fix & Negative Frame',
    template: 'Don’t cut on the [WRONG BEAT / STATIC MOMENT]—cut 3 frames earlier while the motion is still peaking.',
    formats: ALL_FOUR_FORMATS,
    psychologyTag: 'Micro-Timing Fix',
  },
  {
    id: 'hook-114',
    category: 'Mistake-Fix & Negative Frame',
    template: 'If your [SKIN TONES / HIGHLIGHTS / AUDIO] look muddy indoors, stop turning on [OVERHEAD ROOM LIGHTS].',
    formats: ALL_FOUR_FORMATS,
    psychologyTag: 'Immediate Do-Not',
  },
  {
    id: 'hook-115',
    category: 'Mistake-Fix & Negative Frame',
    template: 'You are working 3x harder on [TASK / EDIT] than you need to because you skip this 60-second [PREP STEP].',
    formats: ALL_SPOKEN_AND_VISUAL_FORMATS,
    psychologyTag: 'Wasted Effort Alert',
  },
  {
    id: 'hook-116',
    category: 'Mistake-Fix & Negative Frame',
    template: 'The subtle framing error that makes a [WIDE / TIGHT] shot feel cramped—and how to let the frame breathe.',
    formats: ALL_FOUR_FORMATS,
    psychologyTag: 'Composition Fix',
  },
  {
    id: 'hook-117',
    category: 'Mistake-Fix & Negative Frame',
    template: 'Stop over-explaining in your first sentence when a single [VISUAL ACTION] tells the story in 1.5 seconds.',
    formats: ALL_FOUR_FORMATS,
    psychologyTag: 'Show Don’t Tell',
  },
  {
    id: 'hook-118',
    category: 'Mistake-Fix & Negative Frame',
    template: 'Why your [B-ROLL / FOOTAGE] feels disconnected from your story—and the 3-shot anchor method that fixes it.',
    formats: ALL_FOUR_FORMATS,
    psychologyTag: 'Cohesion Fix',
  },
  {
    id: 'hook-119',
    category: 'Mistake-Fix & Negative Frame',
    template: 'Before you blame your [LENS / CAMERA / GEAR], check whether you are making this basic angle mistake.',
    formats: ALL_FOUR_FORMATS,
    psychologyTag: 'Skill Before Gear',
  },
  {
    id: 'hook-120',
    category: 'Mistake-Fix & Negative Frame',
    template: 'The pacing trap that causes 60% of viewers to drop off right after [THE HOOK]—and how to bridge [BEAT 2].',
    formats: ALL_SPOKEN_AND_VISUAL_FORMATS,
    psychologyTag: 'Retention Bridge',
  },
  {
    id: 'hook-121',
    category: 'Mistake-Fix & Negative Frame',
    template: 'Stop filming [SUBJECT / ACTION] from eye level—watch what happens when you drop the lens [N] inches.',
    formats: ALL_FOUR_FORMATS,
    psychologyTag: 'Angle Rescue',
  },
  {
    id: 'hook-122',
    category: 'Mistake-Fix & Negative Frame',
    template: 'If your [COLOR GRADE / EDIT] falls apart every time you apply a LUT, your exposure is off by [N] stops.',
    formats: ALL_FOUR_FORMATS,
    psychologyTag: 'Technical Root Cause',
  },
  {
    id: 'hook-123',
    category: 'Mistake-Fix & Negative Frame',
    template: 'Five seconds of bad [AUDIO / LIGHTING] will ruin five hours of great [EDITING / SCRIPTING]—fix this first.',
    formats: ALL_SPOKEN_AND_VISUAL_FORMATS,
    psychologyTag: 'Bottleneck Warning',
  },
  {
    id: 'hook-124',
    category: 'Mistake-Fix & Negative Frame',
    template: 'Avoid the "talking wallpaper" trap: why random [B-ROLL CLIPS] hurt retention unless each shot proves [THE SPOKEN LINE].',
    formats: ALL_SPOKEN_AND_VISUAL_FORMATS,
    psychologyTag: 'Visual Relevance',
  },
  {
    id: 'hook-125',
    category: 'Mistake-Fix & Negative Frame',
    template: 'The one thing I wish someone told me to stop doing in my first year of [FILMMAKING / CONTENT CREATION].',
    formats: ALL_SPOKEN_AND_VISUAL_FORMATS,
    psychologyTag: 'Hindsight Correction',
  },
  {
    id: 'hook-126',
    category: 'Mistake-Fix & Negative Frame',
    template: 'Why shooting [N] random clips ruins your edit—use this intentional 6-shot [COVERAGE LIST] instead.',
    formats: ALL_FOUR_FORMATS,
    psychologyTag: 'Over-Shooting Fix',
  },

  // ============================================================================
  // CATEGORY 7: Experiment, Challenge & Empirical Test (hook-127 .. hook-147)
  // ============================================================================
  {
    id: 'hook-127',
    category: 'Experiment, Challenge & Empirical Test',
    template: 'I challenged myself to film a cinematic 30-second sequence using only [SINGLE CONSTRAINT] in [LOCATION].',
    formats: ALL_FOUR_FORMATS,
    psychologyTag: 'Constraint Challenge',
  },
  {
    id: 'hook-128',
    category: 'Experiment, Challenge & Empirical Test',
    template: 'Testing whether a $[LOW PRICE] [DIY TOOL] can actually match a $[HIGH PRICE] [STUDIO TOOL] side by side.',
    formats: ALL_FOUR_FORMATS,
    psychologyTag: 'Price Shootout',
  },
  {
    id: 'hook-129',
    category: 'Experiment, Challenge & Empirical Test',
    template: 'I shot the exact same scene at [FOCAL LENGTH A], [FOCAL LENGTH B], and [FOCAL LENGTH C]—here is the winner.',
    formats: ALL_FOUR_FORMATS,
    psychologyTag: 'A/B/C Field Test',
  },
  {
    id: 'hook-130',
    category: 'Experiment, Challenge & Empirical Test',
    template: 'What happens when you give yourself a strict [N]-minute timer to plan, light, and shoot a complete reel?',
    formats: ALL_FOUR_FORMATS,
    psychologyTag: 'Speed Challenge',
  },
  {
    id: 'hook-131',
    category: 'Experiment, Challenge & Empirical Test',
    template: 'For 7 days I replaced [OLD WORKFLOW] with [NEW METHOD]—here are the honest pros, cons, and results.',
    formats: ALL_SPOKEN_AND_VISUAL_FORMATS,
    psychologyTag: '7-Day Trial',
  },
  {
    id: 'hook-132',
    category: 'Experiment, Challenge & Empirical Test',
    template: 'Can you turn the ugliest corner of a [BORING ROOM / GYM / GARAGE] into a moody frame with one light?',
    formats: ALL_FOUR_FORMATS,
    psychologyTag: 'Ugly-Location Test',
  },
  {
    id: 'hook-133',
    category: 'Experiment, Challenge & Empirical Test',
    template: 'I recreated a [FAMOUS FILM / VIRAL SCENE] lighting setup inside a [TINY APARTMENT / SOLO SPACE].',
    formats: ALL_FOUR_FORMATS,
    psychologyTag: 'Scene Recreation',
  },
  {
    id: 'hook-134',
    category: 'Experiment, Challenge & Empirical Test',
    template: 'Testing the viral [TECHNIQUE / HACK] in real-world conditions so you don’t waste time on set.',
    formats: ALL_FOUR_FORMATS,
    psychologyTag: 'Myth Verification',
  },
  {
    id: 'hook-135',
    category: 'Experiment, Challenge & Empirical Test',
    template: 'One [SUBJECT], five different [LIGHTING ANGLES] in 15 seconds—watch how the mood completely changes.',
    formats: ALL_FOUR_FORMATS,
    psychologyTag: 'Rapid Variable Test',
  },
  {
    id: 'hook-136',
    category: 'Experiment, Challenge & Empirical Test',
    template: 'How much difference does [SOUND DESIGN / COLOR GRADING / PACING] actually make? Let’s mute each layer one by one.',
    formats: ALL_FOUR_FORMATS,
    psychologyTag: 'Isolation Experiment',
  },
  {
    id: 'hook-137',
    category: 'Experiment, Challenge & Empirical Test',
    template: 'I forced myself to shoot an entire [SCENE / STORY] without moving [THE TRIPOD] once—every beat happens inside the frame.',
    formats: ALL_FOUR_FORMATS,
    psychologyTag: 'Locked-Frame Challenge',
  },
  {
    id: 'hook-138',
    category: 'Experiment, Challenge & Empirical Test',
    template: 'Comparing natural window light at [TIME A], [TIME B], and [TIME C] in the exact same spot.',
    formats: ALL_FOUR_FORMATS,
    psychologyTag: 'Time-Lapse Comparison',
  },
  {
    id: 'hook-139',
    category: 'Experiment, Challenge & Empirical Test',
    template: 'I edited the exact same [RAW CLIPS] in 3 completely different [TEMPOS / PACING STYLES]—tell me which cut holds you longest.',
    formats: ALL_FOUR_FORMATS,
    psychologyTag: 'Audience Verdict',
  },
  {
    id: 'hook-140',
    category: 'Experiment, Challenge & Empirical Test',
    template: 'Can a 6-shot visual sequence about [CORE THEME] tell a complete story with zero spoken words and zero captions?',
    formats: SILENT_VISUAL_FORMATS,
    psychologyTag: 'Pure Visual Test',
  },
  {
    id: 'hook-141',
    category: 'Experiment, Challenge & Empirical Test',
    template: 'I audited my last [N] projects to find the single pattern shared by the top 10% performers.',
    formats: ALL_SPOKEN_AND_VISUAL_FORMATS,
    psychologyTag: 'Self-Audit Study',
  },
  {
    id: 'hook-142',
    category: 'Experiment, Challenge & Empirical Test',
    template: 'Handheld vs. Gimbal vs. Locked Tripod for [SPECIFIC ACTION SHOT]—here is how each one feels.',
    formats: ALL_FOUR_FORMATS,
    psychologyTag: 'Movement Shootout',
  },
  {
    id: 'hook-143',
    category: 'Experiment, Challenge & Empirical Test',
    template: 'What happens when you cut every single pause vs. letting [THE ROOM TONE / FOLEY] breathe for [N] seconds?',
    formats: ALL_FOUR_FORMATS,
    psychologyTag: 'Pacing Contrast Test',
  },
  {
    id: 'hook-144',
    category: 'Experiment, Challenge & Empirical Test',
    template: 'I gave myself 60 seconds and 3 random objects in [MY ROOM / STUDIO] to build a cinematic hero shot of [SUBJECT].',
    formats: ALL_FOUR_FORMATS,
    psychologyTag: 'Improvisation Test',
  },
  {
    id: 'hook-145',
    category: 'Experiment, Challenge & Empirical Test',
    template: 'Testing whether [SUBTLE DETAIL] actually registers on a phone screen—let’s zoom in 200%.',
    formats: ALL_FOUR_FORMATS,
    psychologyTag: 'Mobile Screen Test',
  },
  {
    id: 'hook-146',
    category: 'Experiment, Challenge & Empirical Test',
    template: '30 days of practicing [ONE MICRO-SKILL] for 15 minutes every morning—Day 1 vs. Day 30.',
    formats: ALL_FOUR_FORMATS,
    psychologyTag: 'Longitudinal Proof',
  },
  {
    id: 'hook-147',
    category: 'Experiment, Challenge & Empirical Test',
    template: 'I swapped my [KEY LIGHT] from the front to a 135-degree backlight on [SUBJECT]—watch what happens to the depth.',
    formats: ALL_FOUR_FORMATS,
    psychologyTag: 'Geometry Experiment',
  },

  // ============================================================================
  // CATEGORY 8: Blueprint, System & Repeatable Framework (hook-148 .. hook-168)
  // ============================================================================
  {
    id: 'hook-148',
    category: 'Blueprint, System & Repeatable Framework',
    template: 'The 4-shot visual formula I use to turn any ordinary [DAILY ROUTINE / WORKOUT] into a cinematic sequence.',
    formats: ALL_FOUR_FORMATS,
    psychologyTag: 'Repeatable Formula',
  },
  {
    id: 'hook-149',
    category: 'Blueprint, System & Repeatable Framework',
    template: 'Here is the [WIDE-MEDIUM-TIGHT-DETAIL] pyramid that guarantees you never run out of coverage for [SCENE TYPE].',
    formats: ALL_FOUR_FORMATS,
    psychologyTag: 'Coverage Architecture',
  },
  {
    id: 'hook-150',
    category: 'Blueprint, System & Repeatable Framework',
    template: 'My exact 3-step solo lighting blueprint for [LOCATION / MOOD]: Key, Negative Fill, and Practical Background.',
    formats: ALL_FOUR_FORMATS,
    psychologyTag: '3-Pillar System',
  },
  {
    id: 'hook-151',
    category: 'Blueprint, System & Repeatable Framework',
    template: 'The "[ANCHOR + TEXTURE + PAYOFF]" structure behind every high-retention [N]-second reel.',
    formats: ALL_FOUR_FORMATS,
    psychologyTag: 'Structural Triad',
  },
  {
    id: 'hook-152',
    category: 'Blueprint, System & Repeatable Framework',
    template: 'How I organize a solo shoot in [LOCATION] into 3 camera zones so I only move the tripod three times total.',
    formats: ALL_FOUR_FORMATS,
    psychologyTag: 'Zone Blocking System',
  },
  {
    id: 'hook-153',
    category: 'Blueprint, System & Repeatable Framework',
    template: 'The 5-layer sound design stack I put under every [VISUAL MONTAGE / REEL]: Room Tone, Foley, Whoosh, Riser, Hit.',
    formats: ALL_FOUR_FORMATS,
    psychologyTag: 'Layer Stack Blueprint',
  },
  {
    id: 'hook-154',
    category: 'Blueprint, System & Repeatable Framework',
    template: 'Use the "[1-3-1 RHYTHM RULE]" the next time your [EDIT / SEQUENCE] feels monotonous—here is how the pacing maps out.',
    formats: ALL_FOUR_FORMATS,
    psychologyTag: 'Rhythm Framework',
  },
  {
    id: 'hook-155',
    category: 'Blueprint, System & Repeatable Framework',
    template: 'My 15-minute pre-shoot checklist for [SHOOT TYPE] that eliminates 90% of reshoots before the camera leaves the bag.',
    formats: ALL_SPOKEN_AND_VISUAL_FORMATS,
    psychologyTag: 'Zero-Reshoot Protocol',
  },
  {
    id: 'hook-156',
    category: 'Blueprint, System & Repeatable Framework',
    template: 'The 3-line script architecture for creators in [NICHE] who hate sounding scripted: Hook, Friction, Visual Proof.',
    formats: ALL_SPOKEN_AND_VISUAL_FORMATS,
    psychologyTag: 'Anti-Script Template',
  },
  {
    id: 'hook-157',
    category: 'Blueprint, System & Repeatable Framework',
    template: 'How to turn 1 core concept about [TOPIC] into 4 distinct video formats without filming a single extra day.',
    formats: ALL_SPOKEN_AND_VISUAL_FORMATS,
    psychologyTag: 'Content Multiplier',
  },
  {
    id: 'hook-158',
    category: 'Blueprint, System & Repeatable Framework',
    template: 'The "[FOREGROUND-SUBJECT-DEPTH]" framing grid: check these 3 planes before you press record.',
    formats: ALL_FOUR_FORMATS,
    psychologyTag: '3-Plane Grid',
  },
  {
    id: 'hook-159',
    category: 'Blueprint, System & Repeatable Framework',
    template: 'Here is the exact folder and timeline template I clone at the start of every [VIDEO / CLIENT PROJECT].',
    formats: ALL_SPOKEN_AND_VISUAL_FORMATS,
    psychologyTag: 'Workflow Cloning',
  },
  {
    id: 'hook-160',
    category: 'Blueprint, System & Repeatable Framework',
    template: 'The 6-Beat Visual Story Arc for [SHORT FILM / REEL]: Stasis, Trigger, Effort, Friction, Shift, Resolution.',
    formats: ALL_FOUR_FORMATS,
    psychologyTag: 'Narrative Blueprint',
  },
  {
    id: 'hook-161',
    category: 'Blueprint, System & Repeatable Framework',
    template: 'How to map your shot list by [FOCAL LENGTH / LENS] instead of chronological order to cut setup time in half.',
    formats: ALL_FOUR_FORMATS,
    psychologyTag: 'Batch-By-Lens System',
  },
  {
    id: 'hook-162',
    category: 'Blueprint, System & Repeatable Framework',
    template: 'The 2-Light Ratio Formula for consistent contrast whether you are shooting in [LOCATION A] or [LOCATION B].',
    formats: ALL_FOUR_FORMATS,
    psychologyTag: 'Ratio Consistency',
  },
  {
    id: 'hook-163',
    category: 'Blueprint, System & Repeatable Framework',
    template: 'Steal my "First 3 Seconds" audit for [CONTENT FORMAT]: Visual Motion + Sonic Anchor + Unresolved Question.',
    formats: ALL_FOUR_FORMATS,
    psychologyTag: 'Opening Audit',
  },
  {
    id: 'hook-164',
    category: 'Blueprint, System & Repeatable Framework',
    template: 'The 4-Pass Edit System for [VIDEO TYPE]: Assembly Cut, Rhythm Pass, Sound & Foley Pass, Color & Polish.',
    formats: ALL_SPOKEN_AND_VISUAL_FORMATS,
    psychologyTag: '4-Pass Pipeline',
  },
  {
    id: 'hook-165',
    category: 'Blueprint, System & Repeatable Framework',
    template: 'How to build a personal "[REFERENCE VAULT]" so you never sit in front of a blank board wondering what to shoot.',
    formats: ALL_SPOKEN_AND_VISUAL_FORMATS,
    psychologyTag: 'Creative Bank System',
  },
  {
    id: 'hook-166',
    category: 'Blueprint, System & Repeatable Framework',
    template: 'The "[MATCH-ON-ACTION]" blueprint: how to film yourself entering and exiting a frame so it cuts seamlessly.',
    formats: ALL_FOUR_FORMATS,
    psychologyTag: 'Self-Shoot Continuity',
  },
  {
    id: 'hook-167',
    category: 'Blueprint, System & Repeatable Framework',
    template: 'My 3-bucket color grading workflow for [LOG PROFILE / FOOTAGE]: Correct exposure, Shape contrast, Lock skin tones.',
    formats: ALL_FOUR_FORMATS,
    psychologyTag: 'Color Sequence',
  },
  {
    id: 'hook-168',
    category: 'Blueprint, System & Repeatable Framework',
    template: 'The 5-minute post-shoot debrief that makes your next [FILMING SESSION] 10% sharper every single week.',
    formats: ALL_SPOKEN_AND_VISUAL_FORMATS,
    psychologyTag: 'Compounding Loop',
  },

  // ============================================================================
  // CATEGORY 9: Identity, Audience Callout & Relatable Truth (hook-169 .. hook-189)
  // ============================================================================
  {
    id: 'hook-169',
    category: 'Identity, Audience Callout & Relatable Truth',
    template: 'If you are a [SOLO CREATOR / FILMMAKER] filming yourself in tight spaces with zero crew, this setup is built for you.',
    formats: ALL_FOUR_FORMATS,
    psychologyTag: 'Tribe Callout',
  },
  {
    id: 'hook-170',
    category: 'Identity, Audience Callout & Relatable Truth',
    template: 'For everyone in [NICHE] who has 100 ideas in their notes app and still hasn’t hit record this week.',
    formats: ALL_SPOKEN_AND_VISUAL_FORMATS,
    psychologyTag: 'Friction Mirror',
  },
  {
    id: 'hook-171',
    category: 'Identity, Audience Callout & Relatable Truth',
    template: 'That quiet satisfaction when [THE LIGHT], [THE FOCUS], and [THE MOVEMENT] finally line up on the solo monitor.',
    formats: VISUAL_BROLL_FORMATS,
    psychologyTag: 'Shared Craft Feeling',
  },
  {
    id: 'hook-172',
    category: 'Identity, Audience Callout & Relatable Truth',
    template: 'Nobody talks about the awkward [N] minutes of walking back and forth to your own [TRIPOD / CAMERA] to check framing.',
    formats: ALL_FOUR_FORMATS,
    psychologyTag: 'Solo Creator Truth',
  },
  {
    id: 'hook-173',
    category: 'Identity, Audience Callout & Relatable Truth',
    template: 'If you prefer letting [VISUALS, TEXTURE, AND PACING] speak instead of shouting at the camera—stay here.',
    formats: VISUAL_BROLL_FORMATS,
    psychologyTag: 'Aesthetic Alignment',
  },
  {
    id: 'hook-174',
    category: 'Identity, Audience Callout & Relatable Truth',
    template: 'You don’t need a louder personality on camera; you need a [VISUAL FRAME / COMPOSITION] that commands quiet attention.',
    formats: ALL_FOUR_FORMATS,
    psychologyTag: 'Introvert Creator Empowerment',
  },
  {
    id: 'hook-175',
    category: 'Identity, Audience Callout & Relatable Truth',
    template: 'For the disciplined ones building their [CRAFT / PORTFOLIO] between a full-time schedule and late-night sessions.',
    formats: ALL_FOUR_FORMATS,
    psychologyTag: 'Identity Validation',
  },
  {
    id: 'hook-176',
    category: 'Identity, Audience Callout & Relatable Truth',
    template: 'When your taste in [CRAFT] is already at a 10, your current execution feels like a 6, and you refuse to quit the gap.',
    formats: ALL_FOUR_FORMATS,
    psychologyTag: 'Taste-Execution Gap',
  },
  {
    id: 'hook-177',
    category: 'Identity, Audience Callout & Relatable Truth',
    template: 'If you care about [SHADOW FALLOFF], [INTENTIONAL PACING], and clean audio more than algorithm trends.',
    formats: ALL_FOUR_FORMATS,
    psychologyTag: 'Craftsmanship Signal',
  },
  {
    id: 'hook-178',
    category: 'Identity, Audience Callout & Relatable Truth',
    template: 'POV: You finally stopped waiting for a [BIGGER STUDIO / GEAR] and learned to shape the light in the room you have.',
    formats: VISUAL_BROLL_FORMATS,
    psychologyTag: 'Self-Reliance POV',
  },
  {
    id: 'hook-179',
    category: 'Identity, Audience Callout & Relatable Truth',
    template: 'The difference between people who talk about [MAKING FILMS / CONTENT] and people who quietly ship every week.',
    formats: ALL_FOUR_FORMATS,
    psychologyTag: 'Builder Ethos',
  },
  {
    id: 'hook-180',
    category: 'Identity, Audience Callout & Relatable Truth',
    template: 'If you ever feel overwhelmed looking at a complex [TIMELINE / PROJECT], remember every film is just one clean beat at a time.',
    formats: ALL_SPOKEN_AND_VISUAL_FORMATS,
    psychologyTag: 'Clarity Grounding',
  },
  {
    id: 'hook-181',
    category: 'Identity, Audience Callout & Relatable Truth',
    template: 'Dedicated to the ones re-shooting a 2-second [MACRO DETAIL / ACTION] three times because the rhythm wasn’t quite right.',
    formats: VISUAL_BROLL_FORMATS,
    psychologyTag: 'Perfectionist Nod',
  },
  {
    id: 'hook-182',
    category: 'Identity, Audience Callout & Relatable Truth',
    template: 'You are not behind in [YOUR CRAFT]—you are just in the unglamorous repetition phase that nobody posts.',
    formats: VISUAL_BROLL_FORMATS,
    psychologyTag: 'Discipline Reassurance',
  },
  {
    id: 'hook-183',
    category: 'Identity, Audience Callout & Relatable Truth',
    template: 'If you want your [REELS / VIDEOS] to feel like a calm, high-contrast short film instead of a noisy ad, try this.',
    formats: ALL_FOUR_FORMATS,
    psychologyTag: 'Tone Positioning',
  },
  {
    id: 'hook-184',
    category: 'Identity, Audience Callout & Relatable Truth',
    template: 'When the gym/studio is empty at [EARLY HOUR] and the only sound is [AMBIENT FOLEY / EQUIPMENT].',
    formats: VISUAL_BROLL_FORMATS,
    psychologyTag: 'Solitude Resonance',
  },
  {
    id: 'hook-185',
    category: 'Identity, Audience Callout & Relatable Truth',
    template: 'For creators who love the process of setting up [THE LIGHTING & FRAME] just as much as the final export.',
    formats: ALL_FOUR_FORMATS,
    psychologyTag: 'Process Love',
  },
  {
    id: 'hook-186',
    category: 'Identity, Audience Callout & Relatable Truth',
    template: 'Stop apologizing for keeping your [CAMERA RIG / SETUP] minimal—some of the sharpest work comes from one lens and one light.',
    formats: ALL_FOUR_FORMATS,
    psychologyTag: 'Minimalist Pride',
  },
  {
    id: 'hook-187',
    category: 'Identity, Audience Callout & Relatable Truth',
    template: 'That moment in the edit when [THE MUSIC DROP], [THE MOTION CUT], and the foley click lock together.',
    formats: VISUAL_BROLL_FORMATS,
    psychologyTag: 'Editor’s High',
  },
  {
    id: 'hook-188',
    category: 'Identity, Audience Callout & Relatable Truth',
    template: 'If you are building a [VISUAL PORTFOLIO / CHANNEL] from scratch this year, focus on these three fundamentals.',
    formats: ALL_SPOKEN_AND_VISUAL_FORMATS,
    psychologyTag: 'Cohort Callout',
  },
  {
    id: 'hook-189',
    category: 'Identity, Audience Callout & Relatable Truth',
    template: 'Quiet focus. Clean frames. Zero fluff. Here is today’s study on [VISUAL / TECHNICAL SUBJECT].',
    formats: ALL_FOUR_FORMATS,
    psychologyTag: 'Signature Ethos',
  },

  // ============================================================================
  // CATEGORY 10: Cinematic, Visual & Silent Pattern Interrupts (hook-190 .. hook-210)
  // ============================================================================
  {
    id: 'hook-190',
    category: 'Cinematic, Visual & Silent Pattern Interrupts',
    template: '[VISUAL: Extreme macro close-up of [TEXTURE / OBJECT] snapping into razor-sharp focus accompanied by a crisp tactile foley click; ON-SCREEN TEXT: "[3-WORD TENSION PHRASE]"]',
    formats: SILENT_VISUAL_FORMATS,
    psychologyTag: 'Macro Foley Snap',
  },
  {
    id: 'hook-191',
    category: 'Cinematic, Visual & Silent Pattern Interrupts',
    template: '[VISUAL: Total pitch-black frame broken as a single hard key light ignites across [SUBJECT SILHOUETTE]; AUDIO: Low analog switch thud + sub-bass hum; ON-SCREEN TEXT: "[CORE THEME / CHAPTER 01]"]',
    formats: SILENT_VISUAL_FORMATS,
    psychologyTag: 'Chiaroscuro Ignition',
  },
  {
    id: 'hook-192',
    category: 'Cinematic, Visual & Silent Pattern Interrupts',
    template: '[VISUAL: Subject crosses 2 inches in front of the lens creating a natural dark wipe transition from [LOCATION A] into [LOCATION B]; AUDIO: Deep cloth whoosh]',
    formats: SILENT_VISUAL_FORMATS,
    psychologyTag: 'Foreground Whip Wipe',
  },
  {
    id: 'hook-193',
    category: 'Cinematic, Visual & Silent Pattern Interrupts',
    template: '[VISUAL: Locked symmetrical wide shot of [ENVIRONMENT] as subject enters frame at the exact geometric center; ON-SCREEN TEXT: "[DISCIPLINE / RITUAL STATEMENT]"]',
    formats: SILENT_VISUAL_FORMATS,
    psychologyTag: 'Dead-Center Symmetry',
  },
  {
    id: 'hook-194',
    category: 'Cinematic, Visual & Silent Pattern Interrupts',
    template: '[VISUAL: 3 rapid 0.4-second match cuts of [HANDS / TOOL / GEAR] preparing [ACTION] from 90-degree top-down overhead; AUDIO: Rhythmic mechanical clicks synced 1:1]',
    formats: SILENT_VISUAL_FORMATS,
    psychologyTag: 'Tactile Match-Cut Triad',
  },
  {
    id: 'hook-195',
    category: 'Cinematic, Visual & Silent Pattern Interrupts',
    template: '[VISUAL: Camera starts upside-down or Dutch-tilted 45 degrees on [REFLECTION / PUDDLE / MIRROR] and smoothly rotates upright as [SUBJECT] steps into frame]',
    formats: SILENT_VISUAL_FORMATS,
    psychologyTag: 'Orientation Inversion',
  },
  {
    id: 'hook-196',
    category: 'Cinematic, Visual & Silent Pattern Interrupts',
    template: '[VISUAL: High-shutter freeze-frame mid-motion on [PEAK PHYSICAL ACTION / WATER / CHALK DUST], holding 0.8s before releasing into 24fps slow motion; ON-SCREEN TEXT: "[STAKES / TIMESTAMP]"]',
    formats: SILENT_VISUAL_FORMATS,
    psychologyTag: 'Kinetic Freeze Release',
  },
  {
    id: 'hook-197',
    category: 'Cinematic, Visual & Silent Pattern Interrupts',
    template: '[VISUAL: Split-frame top/bottom contrasting [RAW SETUP / BEHIND THE LENS] above and [GRADED CINEMATIC OUTPUT] below in synchronized motion]',
    formats: SILENT_VISUAL_FORMATS,
    psychologyTag: 'Dual-Frame Sync',
  },
  {
    id: 'hook-198',
    category: 'Cinematic, Visual & Silent Pattern Interrupts',
    template: '[VISUAL: Low-angle floor-level tracking shot following [FOOTSTEPS / ROLLING OBJECT] into a shaft of volumetric side-light; AUDIO: Crisp room-tone footsteps + sudden silence]',
    formats: SILENT_VISUAL_FORMATS,
    psychologyTag: 'Floor-Level Tracking',
  },
  {
    id: 'hook-199',
    category: 'Cinematic, Visual & Silent Pattern Interrupts',
    template: '[VISUAL: Rack focus from a foreground obstruction ([GLASS / WEIGHT PLATE / LENS ELEMENT]) revealing [SUBJECT] already mid-action in the background plane]',
    formats: SILENT_VISUAL_FORMATS,
    psychologyTag: 'Depth-Plane Reveal',
  },
  {
    id: 'hook-200',
    category: 'Cinematic, Visual & Silent Pattern Interrupts',
    template: '[VISUAL: Complete audio dropout for 1.2 seconds over a stark high-contrast close-up of [EYES / HANDS / INSTRUMENT], broken by a single resonant impact hit on Cut 2]',
    formats: SILENT_VISUAL_FORMATS,
    psychologyTag: 'Vacuum Silence Drop',
  },
  {
    id: 'hook-201',
    category: 'Cinematic, Visual & Silent Pattern Interrupts',
    template: '[VISUAL: Over-the-shoulder POV watching [SUBJECT] place the camera on the tripod, hit record on the external monitor, and step back into the lit mark]',
    formats: SILENT_VISUAL_FORMATS,
    psychologyTag: 'Fourth-Wall Setup',
  },
  {
    id: 'hook-202',
    category: 'Cinematic, Visual & Silent Pattern Interrupts',
    template: '[VISUAL: Fast 4-frame flash-cut preview of the final climax shot at 0.0s, immediately hard-cutting back to the quiet preparation beat; ON-SCREEN TEXT: "[00:00 -> 00:24]"]',
    formats: SILENT_VISUAL_FORMATS,
    psychologyTag: 'Subliminal Flash-Forward',
  },
  {
    id: 'hook-203',
    category: 'Cinematic, Visual & Silent Pattern Interrupts',
    template: '[VISUAL: Silhouette framed inside a narrow doorway or architectural corridor with strong rim light outlining [SUBJECT MOTION]; ON-SCREEN TEXT: "[MINIMAL SERIF / MONOSPACE TITLE]"]',
    formats: SILENT_VISUAL_FORMATS,
    psychologyTag: 'Frame-Within-Frame',
  },
  {
    id: 'hook-204',
    category: 'Cinematic, Visual & Silent Pattern Interrupts',
    template: '[VISUAL: Time-remapped speed ramp accelerating through [SETUP / MOVEMENT] and slamming to a dead stop on the exact frame [OBJECT] locks into place]',
    formats: SILENT_VISUAL_FORMATS,
    psychologyTag: 'Velocity Slam Stop',
  },
  {
    id: 'hook-205',
    category: 'Cinematic, Visual & Silent Pattern Interrupts',
    template: '[VISUAL: Camera mounted directly onto [MOVING OBJECT / BARBELL / DOOR / RIG] looking back at [SUBJECT] as the world moves around the fixed center]',
    formats: SILENT_VISUAL_FORMATS,
    psychologyTag: 'SnorriCam Object Mount',
  },
  {
    id: 'hook-206',
    category: 'Cinematic, Visual & Silent Pattern Interrupts',
    template: '[VISUAL: Color-isolation cut where a monochromatic dark room suddenly catches a single warm tungsten practical light source illuminating [SUBJECT DETAIL]]',
    formats: SILENT_VISUAL_FORMATS,
    psychologyTag: 'Practical Light Accent',
  },
  {
    id: 'hook-207',
    category: 'Cinematic, Visual & Silent Pattern Interrupts',
    template: '[VISUAL: Tight profile shot with heavy negative space on the look-room side as [ON-SCREEN TEXT] types on beat by beat in synced typewriter/foley cadence]',
    formats: SILENT_VISUAL_FORMATS,
    psychologyTag: 'Negative-Space Typography',
  },
  {
    id: 'hook-208',
    category: 'Cinematic, Visual & Silent Pattern Interrupts',
    template: '[VISUAL: Continuous 3-second push-in on [STILL SUBJECT] while background lighting transitions from harsh overhead to sculpted side-key in a single seamless blend]',
    formats: SILENT_VISUAL_FORMATS,
    psychologyTag: 'Live Lighting Morph',
  },
  {
    id: 'hook-209',
    category: 'Cinematic, Visual & Silent Pattern Interrupts',
    template: '[VISUAL: Micro-detail of [BREATH / CONDENSATION / SWEAT / METAL TEXTURE] in 60fps/120fps slow motion paired with amplified intimate foley and zero music for the first 2.5 seconds]',
    formats: SILENT_VISUAL_FORMATS,
    psychologyTag: 'Sensory ASMR Opening',
  },
  {
    id: 'hook-210',
    category: 'Cinematic, Visual & Silent Pattern Interrupts',
    template: '[VISUAL: Hard match-cut on geometry—a circular [LENS / WEIGHT PLATE / COFFEE CUP] cutting on exact screen coordinates into [NEXT CIRCULAR SUBJECT] mid-motion]',
    formats: SILENT_VISUAL_FORMATS,
    psychologyTag: 'Geometric Match Cut',
  },
] as const;

export interface HookTemplateSegment {
  text: string;
  isPlaceholder: boolean;
}

/**
 * Splits a hook template into normal text and `[BRACKETED]` placeholder segments
 * for subtle monospaced accent highlighting in the UI.
 */
export function parseHookTemplateSegments(template: string): HookTemplateSegment[] {
  if (!template) return [];
  const segments: HookTemplateSegment[] = [];
  // Match innermost [BRACKETED] placeholders or outer tags
  const regex = /(\[[^\[\]]+\])/g;
  let lastIndex = 0;
  let match: RegExpExecArray | null;
  while ((match = regex.exec(template)) !== null) {
    if (match.index > lastIndex) {
      segments.push({
        text: template.slice(lastIndex, match.index),
        isPlaceholder: false,
      });
    }
    segments.push({
      text: match[1],
      isPlaceholder: true,
    });
    lastIndex = regex.lastIndex;
  }
  if (lastIndex < template.length) {
    segments.push({
      text: template.slice(lastIndex),
      isPlaceholder: false,
    });
  }
  return segments;
}

const CUSTOM_HOOKS_STORAGE_PREFIX = 'cutline_vault_custom_hooks_v1_';
const SAVED_HOOK_IDS_STORAGE_PREFIX = 'cutline_vault_saved_hook_ids_v1_';

const nodeMemoryMap = new Map<string, string>();
const nodeMemoryStorage: Pick<Storage, 'getItem' | 'setItem'> = {
  getItem: (key: string) => nodeMemoryMap.get(key) ?? null,
  setItem: (key: string, value: string) => {
    nodeMemoryMap.set(key, value);
  },
};

export function getCustomHooksStorageKey(userId: string): string {
  const safeUser = String(userId || 'local-user').trim() || 'local-user';
  return `${CUSTOM_HOOKS_STORAGE_PREFIX}${safeUser}`;
}

export function getSavedHookIdsStorageKey(userId: string): string {
  const safeUser = String(userId || 'local-user').trim() || 'local-user';
  return `${SAVED_HOOK_IDS_STORAGE_PREFIX}${safeUser}`;
}

export function loadCustomVaultHooks(
  userId: string,
  storage?: Pick<Storage, 'getItem'>,
): VaultHookItem[] {
  const store =
    storage ?? (typeof window !== 'undefined' && window.localStorage ? window.localStorage : nodeMemoryStorage);
  if (!store) return [];
  try {
    const raw = store.getItem(getCustomHooksStorageKey(userId));
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed
      .filter(
        (item): item is VaultHookItem =>
          Boolean(
            item &&
              typeof item.id === 'string' &&
              typeof item.template === 'string' &&
              item.template.trim().length > 0,
          ),
      )
      .map((item) => ({
        id: item.id,
        category: VAULT_HOOK_CATEGORIES.includes(item.category as VaultHookCategory)
          ? (item.category as VaultHookCategory)
          : 'Speed-Teach & Compressed Value',
        template: item.template.trim(),
        formats:
          Array.isArray(item.formats) && item.formats.length > 0
            ? (item.formats as ProductionFormat[])
            : ALL_FOUR_FORMATS,
        psychologyTag: String(item.psychologyTag || 'Custom Trigger').trim(),
        isCustom: true,
        createdAt: item.createdAt || new Date().toISOString(),
      }));
  } catch {
    return [];
  }
}

export function saveCustomVaultHooks(
  userId: string,
  hooks: VaultHookItem[],
  storage?: Pick<Storage, 'setItem'>,
): void {
  const store =
    storage ?? (typeof window !== 'undefined' && window.localStorage ? window.localStorage : nodeMemoryStorage);
  if (!store) return;
  try {
    store.setItem(getCustomHooksStorageKey(userId), JSON.stringify(hooks));
  } catch {
    // Ignore storage quota errors
  }
}

export function loadSavedVaultHookIds(
  userId: string,
  storage?: Pick<Storage, 'getItem'>,
): string[] {
  const store =
    storage ?? (typeof window !== 'undefined' && window.localStorage ? window.localStorage : nodeMemoryStorage);
  if (!store) return [];
  try {
    const raw = store.getItem(getSavedHookIdsStorageKey(userId));
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed.filter((id): id is string => typeof id === 'string' && id.trim().length > 0);
  } catch {
    return [];
  }
}

export function saveSavedVaultHookIds(
  userId: string,
  ids: string[],
  storage?: Pick<Storage, 'setItem'>,
): void {
  const store =
    storage ?? (typeof window !== 'undefined' && window.localStorage ? window.localStorage : nodeMemoryStorage);
  if (!store) return;
  try {
    const unique = Array.from(new Set(ids));
    store.setItem(getSavedHookIdsStorageKey(userId), JSON.stringify(unique));
  } catch {
    // Ignore storage quota errors
  }
}

export function reconcileSavedHookIds(
  savedIds: readonly string[],
  validHooks: readonly VaultHookItem[],
): string[] {
  const validSet = new Set(validHooks.map((h) => h.id));
  const seen = new Set<string>();
  const result: string[] = [];
  for (const rawId of savedIds) {
    if (typeof rawId !== 'string') continue;
    const id = rawId.trim();
    if (!id || !validSet.has(id) || seen.has(id)) continue;
    seen.add(id);
    result.push(id);
  }
  return result;
}

export function countSavedOrCustomHooks(
  savedIds: readonly string[],
  customHooks: readonly VaultHookItem[],
  validHooks: readonly VaultHookItem[] = [...customHooks, ...VAULT_HOOK_BANK],
): number {
  const reconciledSaved = reconcileSavedHookIds(savedIds, validHooks);
  const combined = new Set<string>(reconciledSaved);
  for (const h of customHooks) {
    if (h?.id) combined.add(h.id);
  }
  return combined.size;
}

export interface VaultHookFilterOptions {
  query?: string;
  category?: VaultHookCategory | 'All';
  format?: ProductionFormat | 'All';
  onlySavedOrCustom?: boolean;
  savedHookIds?: ReadonlySet<string> | string[];
}

export function filterVaultHooks(
  allHooks: readonly VaultHookItem[],
  options: VaultHookFilterOptions = {},
): VaultHookItem[] {
  const queryNorm = String(options.query || '').trim().toLowerCase();
  const queryTokens = queryNorm
    ? queryNorm.split(/\s+/).filter((t) => t.length > 0)
    : [];
  const category = options.category && options.category !== 'All' ? options.category : null;
  const format = options.format && options.format !== 'All' ? options.format : null;
  const savedSet =
    options.savedHookIds instanceof Set
      ? options.savedHookIds
      : new Set(Array.isArray(options.savedHookIds) ? options.savedHookIds : []);

  return allHooks.filter((hook) => {
    if (options.onlySavedOrCustom) {
      if (!hook.isCustom && !savedSet.has(hook.id)) return false;
    }
    if (category && hook.category !== category) {
      return false;
    }
    if (format && !hook.formats.includes(format)) {
      return false;
    }
    if (queryTokens.length > 0) {
      const haystack = `${hook.id} ${hook.template} ${hook.psychologyTag} ${hook.category}`.toLowerCase();
      for (const token of queryTokens) {
        if (!haystack.includes(token)) return false;
      }
    }
    return true;
  });
}

export interface SearchVaultHooksInput {
  query?: string;
  category?: string;
  productionFormat?: ProductionFormat;
  limit?: number;
  customHooks?: readonly VaultHookItem[];
}

/**
 * Smart semantic/keyword retrieval over the 210-hook Vault Bank (+ any custom hooks).
 * Used by both the YouTuMax AI Agent (`search_vault_hooks`) and Board Chat (`10 Hooks` / hook generation).
 */
export function searchVaultHooks(input: SearchVaultHooksInput = {}): VaultHookItem[] {
  const limit = Math.max(1, Math.min(30, Number(input.limit) || 10));
  const combined: VaultHookItem[] = [
    ...(input.customHooks || []),
    ...VAULT_HOOK_BANK,
  ];

  const matchedCategory = input.category
    ? VAULT_HOOK_CATEGORIES.find(
        (cat) =>
          cat.toLowerCase() === String(input.category).trim().toLowerCase() ||
          cat.toLowerCase().includes(String(input.category).trim().toLowerCase()),
      )
    : undefined;

  const format = input.productionFormat;
  const rawQuery = String(input.query || '').trim().toLowerCase();
  const stopWords = new Set([
    'give',
    'me',
    'hooks',
    'hook',
    'for',
    'this',
    'video',
    'about',
    'the',
    'and',
    'with',
    'make',
    'write',
    'generate',
    'some',
    'best',
    'good',
    'viral',
    'ideas',
  ]);
  const queryTerms = rawQuery
    .replace(/[^a-z0-9\s-]/g, ' ')
    .split(/\s+/)
    .filter((w) => w.length >= 2 && !stopWords.has(w));

  // Filter by format and optional category first
  let pool = combined.filter((item) => {
    if (matchedCategory && item.category !== matchedCategory) return false;
    if (format && !item.formats.includes(format)) return false;
    return true;
  });

  if (pool.length === 0) {
    pool = combined.filter((item) => (format ? item.formats.includes(format) : true));
  }
  if (pool.length === 0) {
    pool = [...combined];
  }

  // Score each hook by query relevance + format specificity
  const scored = pool.map((hook, idx) => {
    let score = 0;
    const haystack = `${hook.template} ${hook.psychologyTag} ${hook.category}`.toLowerCase();
    for (const term of queryTerms) {
      if (hook.psychologyTag.toLowerCase().includes(term)) score += 5;
      if (hook.category.toLowerCase().includes(term)) score += 4;
      if (haystack.includes(term)) score += 3;
    }
    if (format === 'cinematic_visual' && hook.category === 'Cinematic, Visual & Silent Pattern Interrupts') {
      score += 6;
    }
    if (hook.isCustom) {
      score += 2;
    }
    return { hook, score, idx };
  });

  scored.sort((a, b) => b.score - a.score || a.idx - b.idx);

  // If no specific query terms matched, return a balanced spread across categories so the AI gets rich structural variety
  if (scored.every((item) => item.score === 0) && !matchedCategory) {
    const picked: VaultHookItem[] = [];
    const byCat = new Map<VaultHookCategory, VaultHookItem[]>();
    for (const item of pool) {
      const list = byCat.get(item.category) || [];
      list.push(item);
      byCat.set(item.category, list);
    }
    let round = 0;
    while (picked.length < limit && round < 25) {
      for (const cat of VAULT_HOOK_CATEGORIES) {
        const list = byCat.get(cat);
        if (list && list[round]) {
          picked.push(list[round]);
          if (picked.length >= limit) break;
        }
      }
      round++;
    }
    return picked.slice(0, limit);
  }

  return scored.slice(0, limit).map((s) => s.hook);
}

/**
 * Strips any residual `[BRACKETED]` placeholders from adapted hook text and enforces
 * format-specific rules (e.g., `cinematic_visual` never has spoken dialogue in `hookText`,
 * formatting it cleanly as Visual Opening + On-Screen Text + Audio/Foley Cue).
 */
export function stripBracketPlaceholders(text: string, fallbackSubject: string): string {
  const cleanSubject = String(fallbackSubject || 'your core craft').trim() || 'your core craft';
  return String(text || '')
    .replace(/\[([^\[\]]+)\]/g, (_match, inner: string) => {
      const trimmed = inner.trim();
      const upper = trimmed.toUpperCase();
      // Preserve intentional [VISUAL: ...] / [AUDIO: ...] / [ON-SCREEN TEXT: ...] labels if they contain real content,
      // by converting `[VISUAL: ...]` into `VISUAL: ...` so zero raw square-bracket placeholders survive.
      if (
        upper.startsWith('VISUAL:') ||
        upper.startsWith('AUDIO:') ||
        upper.startsWith('ON-SCREEN TEXT:')
      ) {
        return trimmed.replace(/\[([^\[\]]+)\]/g, cleanSubject);
      }
      if (/^(N|X|NUMBER)$/i.test(trimmed)) return '3';
      if (/TIME|SECOND|MINUTE/i.test(trimmed)) return '30 seconds';
      if (/PRICE|COST/i.test(trimmed)) return '20';
      return cleanSubject;
    })
    .replace(/\[|\]/g, '')
    .replace(/\s{2,}/g, ' ')
    .trim();
}

export function sanitizeAdaptedHookVariants(
  rawVariations: Partial<AdaptedHookVariation>[] | undefined,
  targetFormat: ProductionFormat,
  fallbackSubject: string,
  sourceHook?: VaultHookItem,
): AdaptedHookVariation[] {
  const styles: Array<AdaptedHookVariation['style']> = [
    'Sharp Direct',
    'High-Tension',
    'Visual/Cinematic Twist',
  ];
  const cleanSubject = String(fallbackSubject || 'solo filmmaking setup').trim() || 'solo filmmaking setup';
  const inputList = Array.isArray(rawVariations) ? rawVariations : [];

  return styles.map((styleName, idx) => {
    const candidate =
      inputList.find((v) => v?.style === styleName) || inputList[idx] || {};

    let hookText = stripBracketPlaceholders(
      candidate.hookText ||
        (sourceHook
          ? sourceHook.template
          : `How to elevate ${cleanSubject} in 30 seconds without extra friction.`),
      cleanSubject,
    );
    let onScreenText = stripBracketPlaceholders(
      candidate.onScreenText || cleanSubject.slice(0, 48),
      cleanSubject,
    );
    let visualDirection = stripBracketPlaceholders(
      candidate.visualDirection ||
        `Tight high-contrast framing on ${cleanSubject} with intentional side-key lighting and crisp motion.`,
      cleanSubject,
    );
    let audioCue = stripBracketPlaceholders(
      candidate.audioCue ||
        (targetFormat === 'cinematic_visual'
          ? 'Tactile foley snap + subtle low sub-bass swell (zero spoken dialogue)'
          : 'Crisp close-mic delivery + subtle transition foley click'),
      cleanSubject,
    );
    const whyItWorks = stripBracketPlaceholders(
      candidate.whyItWorks ||
        `Triggers ${sourceHook?.psychologyTag || 'immediate curiosity'} while staying grounded in ${cleanSubject}.`,
      cleanSubject,
    );

    // Format rule: cinematic_visual NEVER uses spoken dialogue in hookText
    if (targetFormat === 'cinematic_visual') {
      // Remove conversational first-person spoken intro patterns if the LLM slipped any in
      hookText = hookText
        .replace(/^(hey guys|in this video i will tell you|today i'm talking about)\s*,?\s*/i, '')
        .trim();
      if (!/^visual:/i.test(hookText)) {
        hookText = `VISUAL: ${visualDirection} · ON-SCREEN: "${onScreenText}" · AUDIO: ${audioCue}`;
      }
      if (/spoken|talking head|voiceover line/i.test(audioCue)) {
        audioCue = 'Crisp tactile room foley + atmospheric riser (silent / zero spoken dialogue)';
      }
    }

    return {
      style: styleName,
      hookText,
      onScreenText,
      visualDirection,
      audioCue,
      whyItWorks,
    };
  });
}
