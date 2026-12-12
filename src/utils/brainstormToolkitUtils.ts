import {
  BrainstormIdea,
  IdeaNote,
  SceneLocation,
  SceneZone,
  ScriptBlueprint,
} from '../types/script';
import { analyzeScriptPacing, countLineWords } from './scriptUtils';
import { isBangerScript } from './vaultUtils';

export type BrainstormToolTab =
  | 'interview'
  | 'banger-remix'
  | 'story-location'
  | 'flop-rescue'
  | 'note-cluster'
  | 'hook-battle'
  | 'ig-stories';

export type BangerRemixAngleType = 'part-2' | 'contrarian' | 'fast-25s';

export interface BangerRemixOption {
  id: string;
  angleType: BangerRemixAngleType;
  angleLabel: string;
  targetSeconds: number;
  title: string;
  openingHook: string;
  visualHookConcept: string;
  twist: string;
  whyItWorks: string;
  nextBridge: string;
}

export type StorytellingArcId =
  | 'active-distraction'
  | 'observer-confession'
  | 'in-between-grit'
  | 'counterintuitive-tell';

export type DocumentaryHookShapeLabel =
  | 'Counterintuitive Reversal'
  | 'Casual Friend Confession'
  | 'Instant-Tell Observation'
  | 'Thesis Fragment';

export interface StorytellingArcPreset {
  id: StorytellingArcId;
  label: string;
  subtitle: string;
  pacingSeconds: number;
  voiceMood: string;
  hookShape: DocumentaryHookShapeLabel;
}

export interface DocumentaryPlaybookPillar {
  id: string;
  category: string;
  title: string;
  detail: string;
}

/**
 * 10-pillar breakdown of the viral candid self-documentary style ("Building Out Loud" / Active Distraction filmmaking)
 * distilled from real short-form Reels and solo documentary episodes.
 */
export const DOCUMENTARY_STYLE_PLAYBOOK: DocumentaryPlaybookPillar[] = [
  {
    id: 'what-he-makes',
    category: '01 · What to Make',
    title: 'Self-Documentary Over Guru Lectures',
    detail:
      'Pair one honest internal realization (fear of cringe, overthinking, solo discipline, creative pivot) with commercial-grade solo cinema. Document your life as a lifestyle instead of performing a script.',
  },
  {
    id: 'active-distraction',
    category: '02 · Core Mechanic',
    title: 'The "Active Distraction" Method',
    detail:
      'Lock the camera in the room and give your hands a real physical task (loading plates, chalking up, lacing shoes, wiping sweat, pacing between sets). Busy hands erase camera stiffness and feel eavesdropped.',
  },
  {
    id: 'observer-camera',
    category: '03 · How to Shoot',
    title: 'Locked-Off Observer Framing',
    detail:
      'Set a wide/medium-wide 24–35mm frame on the floor, bench, rack, or high corner—never dead-center news-anchor talking head. Let single static shots breathe 5–12s with negative space and foreground depth.',
  },
  {
    id: 'in-between-moments',
    category: '04 · What to Shoot',
    title: 'Capture the In-Between Moments',
    detail:
      'Film what most creators delete: walking through the doorway, catching your breath hands-on-knees, resting between sets, adjusting straps, staring out a window, or leaving the frame.',
  },
  {
    id: 'how-he-speaks',
    category: '05 · How to Speak',
    title: 'Voice-Memo Cadence & Natural Imperfections',
    detail:
      'Calm peer-to-peer delivery at 120–138 WPM. Keep natural breaths, pauses, casual openers ("Dude...", "Honestly..."), and human verbal tics ("...right?") instead of robotic over-polished narration.',
  },
  {
    id: 'what-he-speaks',
    category: '06 · What to Say',
    title: 'Counterintuitive Reversals & Radical Honesty',
    detail:
      'Flip common gym/creator dogma using lived proof—or name the quiet internal friction everyone feels but hides ("feeling awkward filming yourself", "over-scripting kills your voice").',
  },
  {
    id: 'how-he-begins',
    category: '07 · How to Begin (0–3s)',
    title: 'Enter Mid-Action & Mid-Thought',
    detail:
      'Zero "Hey guys" intro. Open mid-motion with one of 4 proven shapes: Counterintuitive Reversal, Casual Friend Confession, Instant-Tell Observation, or a punchy Thesis Fragment.',
  },
  {
    id: 'how-he-ends',
    category: '08 · How to End',
    title: 'Quiet Lingering Beat (Zero CTA Begging)',
    detail:
      'Never beg to like/comment/subscribe. End on one calm honest line, an exhale, walking out of the locked frame, or cutting cleanly 0.5s after the last truth so it lingers and sparks replays.',
  },
  {
    id: 'behavior-and-look',
    category: '09 · Behavior & Look',
    title: 'Off-Axis Ease & Utility Wardrobe',
    detail:
      'Relaxed open hands while thinking, glancing off-axis mid-thought, real sweat and posture. Minimalist plain ribbed tank or heavyweight tee (white/charcoal/grey), worn cap, zero loud logos.',
  },
  {
    id: 'mood-color-audio',
    category: '10 · Mood, Color & Sound',
    title: 'Organic Muted Film Palette + Room Tone',
    detail:
      'Lifted matte charcoal shadows, warm-neutral skin, desaturated concrete/teal-sage tones, soft window bloom, subtle 35mm grain (or gritty monochrome for raw grit). Keep real plates/footsteps under soft felt piano.',
  },
];

export const STORYTELLING_ARCS: StorytellingArcPreset[] = [
  {
    id: 'active-distraction',
    label: 'Active Distraction Monologue',
    subtitle: 'Anchor a wide observer lens & talk off-axis while your hands do a real gym task',
    pacingSeconds: 42,
    voiceMood: 'Calm 125–135 WPM voice-memo delivery with natural breaths and pauses',
    hookShape: 'Counterintuitive Reversal',
  },
  {
    id: 'observer-confession',
    label: 'Locked-Off Observer Confession',
    subtitle: 'High-corner or doorway static wide frame catching a candid peer-to-peer realization',
    pacingSeconds: 45,
    voiceMood: 'Unscripted "Dude, honestly..." tone speaking like a friend beside you',
    hookShape: 'Casual Friend Confession',
  },
  {
    id: 'in-between-grit',
    label: 'In-Between Silence & Grit',
    subtitle: 'Film the unglamorous recovery breaths, lacing up, and doorway silhouettes others cut',
    pacingSeconds: 35,
    voiceMood: 'Sparse reflective lines letting raw footsteps, plates, and breathing carry the room',
    hookShape: 'Thesis Fragment',
  },
  {
    id: 'counterintuitive-tell',
    label: 'Counterintuitive Tell & Proof',
    subtitle: 'Open on an instant observation that flips common creator or training dogma mid-set',
    pacingSeconds: 38,
    voiceMood: 'Grounded lived-experience candor with zero guru preaching or hype edits',
    hookShape: 'Instant-Tell Observation',
  },
];

export const CAMERA_GEAR_PRESETS = [
  '24mm Locked-Off Wide Observer (Floor / Bench · 24fps 1/48)',
  '35mm Off-Axis Candid Prime (Shallow DoF · Window Backlight)',
  '16mm Floor-Level Foreground Block (Sled / Plates / Doorway Depth)',
  'High-Corner Mini-Tripod / Clamp Lock (Static Room Eavesdrop)',
  '24–35mm Handheld Raw Run-and-Gun (Natural Micro-Shake B-Roll)',
] as const;

export interface StoryLocationPairIdea {
  id: string;
  title: string;
  storyArcLabel: string;
  hookShapeLabel: DocumentaryHookShapeLabel;
  targetSeconds: number;
  zoneId: string;
  zoneName: string;
  floor: number;
  filmingSpot: string;
  activeDistractionTask: string;
  lightingCue: string;
  impossibleCameraShot: string;
  wardrobeAndBehavior: string;
  audioAndMood: string;
  gearSetup: string;
  openingHook: string;
  storyBeats: {
    tension: string;
    turn: string;
    payoff: string;
  };
  whyItHits: string;
}

export interface FlopDiagnosis {
  scriptId: string;
  scriptTitle: string;
  outcomeLabel: string;
  severity: 'high' | 'medium';
  issues: {
    category: 'Weak Hook' | 'Slow Middle' | 'Vague Payoff' | 'Pacing Drag';
    detail: string;
    fixDirection: string;
  }[];
  summary: string;
}

export interface FlopRescuePitch {
  id: string;
  strategyLabel: string;
  targetSeconds: number;
  title: string;
  rescuedHook: string;
  visualFix: string;
  tightenedPayoff: string;
  whyStronger: string;
}

export interface MiniSeriesEpisode {
  dayIndex: 1 | 2 | 3;
  roleLabel: string;
  title: string;
  hook: string;
  visualConcept: string;
  escalationBridge: string;
  targetSeconds: number;
}

export interface ClusteredMiniSeries {
  id: string;
  themeTitle: string;
  themeRationale: string;
  sourceSnippets: string[];
  episodes: [MiniSeriesEpisode, MiniSeriesEpisode, MiniSeriesEpisode];
}

export type HookArchetypeId =
  | 'curiosity-gap'
  | 'bold-callout'
  | 'visual-myth-bust'
  | 'story-open'
  | 'side-by-side-proof';

export interface HookBattleCandidate {
  id: string;
  archetypeId: HookArchetypeId;
  archetypeLabel: string;
  spokenHook: string;
  onScreenText: string;
  visualFirst3Seconds: string;
  wordCount: number;
  estimatedSeconds: number;
  scores: {
    overall: number;
    speedScore: number;
    visualProofScore: number;
    winnerMatchScore: number;
    tensionScore: number;
  };
  rubric: {
    overall: number;
    curiosity: number;
    clarity: number;
    specificity: number;
    stopScroll: number;
  };
  closestWinnerTitle: string;
  verdict: string;
  rank: number;
}

/**
 * Extracts a grammatically clean noun/topic phrase from freeform creator input
 * so fast local hooks read naturally instead of awkward Mad-Libs splices.
 */
export function extractCleanTopicCore(rawInput: string, fallback = 'holding viewer attention'): string {
  const cleaned = (rawInput || '')
    .replace(/\s+/g, ' ')
    .replace(/^["'“”`]+|["'“”`]+$/g, '')
    .replace(/[.!?]+$/g, '')
    .trim();
  if (!cleaned) return fallback;

  const stripped = cleaned
    .replace(/^(?:a\s+video\s+about|video\s+about|reel\s+about|idea\s*:|topic\s*:|script\s+about)\s+/i, '')
    .replace(/^(?:how\s+to|how\s+i|how\s+you\s+can|why\s+my|why\s+your|why\s+most|why\s+people|what\s+makes|the\s+best\s+way\s+to)\s+/i, '')
    .trim();

  const candidate = stripped.length >= 6 ? stripped : cleaned;
  const shortened = cleanSnippet(candidate, 54).replace(/…$/, '').trim();
  if (!shortened) return fallback;
  return shortened.charAt(0).toLowerCase() + shortened.slice(1);
}

function cleanSnippet(value: string, maxLen = 120): string {
  const normalized = (value || '').replace(/\s+/g, ' ').replace(/^["'“”]+|["'“”]+$/g, '').trim();
  if (normalized.length <= maxLen) return normalized;
  const sliced = normalized.slice(0, maxLen - 1);
  const lastSpace = sliced.lastIndexOf(' ');
  const trimmed = (lastSpace > Math.floor(maxLen * 0.55) ? sliced.slice(0, lastSpace) : sliced)
    .replace(/[\s,;:\-—]+$/, '')
    .trim();
  return `${trimmed}…`;
}

function sanitizeGymBrands(text: string): string {
  return (text || '').replace(/\bbasic[\s-]*fit\b/gi, 'the gym').replace(/\bmcfit\b/gi, 'the gym');
}

function extractPrimaryHook(script: ScriptBlueprint): string {
  const raw = script.timeline?.[0]?.spokenScript || script.goal || script.title || '';
  return cleanSnippet(raw, 130);
}

function extractKeyTwist(script: ScriptBlueprint): string {
  const twistBeat =
    script.timeline?.find((b) => /twist|secret|step 3|sauce|payoff/i.test(b.section)) ||
    script.timeline?.[Math.max(0, (script.timeline?.length || 1) - 2)];
  return cleanSnippet(twistBeat?.spokenScript || script.goal || '', 130);
}

/**
 * Tool 1: Spins any proven Banger (or Vault reference winner) into 3 concrete follow-up angles locally (0 tokens).
 */
export function buildLocalBangerRemixes(script: ScriptBlueprint): BangerRemixOption[] {
  const cleanTitle = cleanSnippet(script.title || 'Your Proven Winner', 72);
  const hook = extractPrimaryHook(script);
  const lesson = cleanSnippet(script.performanceLog?.lesson || '', 110);
  const visualAnchor = cleanSnippet(
    script.timeline?.[0]?.visualCue || script.studioSetup?.bRollNeeded || 'Split-screen raw vs graded proof',
    110
  );
  const twist = extractKeyTwist(script);

  const lessonCue = lesson
    ? `Repeat what won last time: ${lesson}.`
    : 'Keep the exact fast 0–3s visual proof rhythm that drove saves.';

  return [
    {
      id: `remix-part2-${script.id}`,
      angleType: 'part-2',
      angleLabel: 'Part 2 Follow-Up',
      targetSeconds: 40,
      title: `${cleanTitle} — Part 2: The Mistake Everyone Still Makes`,
      openingHook: `Last time we broke down ${cleanTitle.toLowerCase()}—here is the second half that actually locks the look on set.`,
      visualHookConcept: `Open with 1.5s callback clip from "${cleanTitle}", hard whip-pan straight into the missing next step (${visualAnchor}).`,
      twist: `Layer one advanced solo-shoot detail beyond "${twist || cleanTitle}" so returning viewers save Part 2 immediately.`,
      whyItWorks: `Captures built-in sequel demand from people who saved "${cleanTitle}". ${lessonCue}`,
      nextBridge: `Comment "PART 3" if you want my exact node tree & on-set settings for this setup.`,
    },
    {
      id: `remix-contrarian-${script.id}`,
      angleType: 'contrarian',
      angleLabel: 'Contrarian Opposite Take',
      targetSeconds: 38,
      title: `When NOT to Use "${cleanTitle}" (The Trap Nobody Mentions)`,
      openingHook: `I told you to do ${cleanTitle.toLowerCase()}—and if you use it in this one situation, it completely ruins your shot.`,
      visualHookConcept: `Cold open on an intentionally broken frame where the original rule backfires, then snap-cut to the corrected angle.`,
      twist: `Reveal the exact boundary condition where breaking your own rule creates 2x more cinematic tension.`,
      whyItWorks: `Contrarian follow-ups to your own winners trigger comment debate and prove real director taste instead of recycled tips.`,
      nextBridge: `Save this caveat before your next shoot so you know when to break the rule on purpose.`,
    },
    {
      id: `remix-25s-${script.id}`,
      angleType: 'fast-25s',
      angleLabel: 'Faster 25s Hook-First Cut',
      targetSeconds: 25,
      title: `${cleanTitle} in 25 Seconds (Zero Fluff Blueprint)`,
      openingHook: hook
        ? `Stop scrolling—fix this in 25 seconds: ${cleanSnippet(hook, 82)}`
        : `Fix ${cleanTitle.toLowerCase()} in 25 seconds—here is the only move that matters.`,
      visualHookConcept: `Start frame 1 mid-action (${visualAnchor}) with bold 3-word on-screen callout and zero intro throat-clearing.`,
      twist: `Compress the entire lesson into 3 rapid cuts (~65 spoken words total) ending on an instant loop back to frame 1.`,
      whyItWorks: `Stripping your proven winner to a ruthless ~25s loop pushes 100%+ watch-through and replays. ${lessonCue}`,
      nextBridge: `Watch that first frame again—that single switch is the whole difference.`,
    },
  ];
}

function buildRoomActiveDistraction(zone: SceneZone, arcId: StorytellingArcId): string {
  const cleanName = sanitizeGymBrands(zone.name).replace(/^\d+\s*·\s*/, '');
  const type = zone.zoneType;

  if (type === 'free-weights' || type === 'plate-loaded') {
    return arcId === 'in-between-grit'
      ? `Rest forearms on knees beside the bench in ${cleanName}, catching your breath and adjusting wrist wraps between heavy sets—never posing for the lens.`
      : `Slide plates onto the bar, chalk your hands, and reset the bench pin in ${cleanName} while speaking off-axis like a friend is sitting on the next bench.`;
  }
  if (type === 'turf') {
    return arcId === 'in-between-grit'
      ? `Kneel on the turf lane tightening your shoelaces and resetting sled straps after a push—let real sweat and heavy breathing sit in frame.`
      : `Walk slowly down the turf lane resetting a sled or kettlebell while thinking aloud off-axis—hands busy so camera stiffness disappears.`;
  }
  if (type === 'recovery') {
    return `Sit casually on the edge of the recovery booth or lean against the partition in ${cleanName}, sipping water and exhaling slowly between sentences.`;
  }
  if (type === 'entrance' || type === 'mezzanine') {
    return `Walk into the empty frame from off-screen, sling your gym bag off your shoulder, or pause by the railing in ${cleanName} looking out before delivering the line.`;
  }
  if (type === 'cardio') {
    return `Step off the machine wiping your brow with a towel or lace up beside the sunlit window edge in ${cleanName} while glancing off-axis mid-thought.`;
  }
  return `Set your bottle down, adjust machine pins or cable handles in ${cleanName}, and speak mid-routine without turning dead-center to the lens.`;
}

function buildObserverCameraCue(zone: SceneZone, arcId: StorytellingArcId, idx: number): string {
  const cleanName = sanitizeGymBrands(zone.name).replace(/^\d+\s*·\s*/, '');
  const mappedAngle = sanitizeGymBrands(
    zone.signatureAngles?.[idx % Math.max(1, zone.signatureAngles.length)] ||
      zone.signatureAngles?.[0] ||
      ''
  );
  if (arcId === 'observer-confession') {
    return mappedAngle
      ? `High-corner locked-off static observer wide (hold 8–12s uncut): ${mappedAngle}. Keep generous negative space so you feel small inside the room.`
      : `High-corner locked-off 24mm static frame overlooking ${cleanName}—hold 8–12s uncut with wide negative space so the viewer feels like a fly on the wall.`;
  }
  if (arcId === 'in-between-grit') {
    return mappedAngle
      ? `Floor-level foreground-blocked static frame (plates, straps, or doorway silhouette): ${mappedAngle}. Zero frantic 1-second cuts.`
      : `Drop the lens to floor height in ${cleanName} peering past foreground plates or a dark doorway frame; hold 6–10s while you catch your breath.`;
  }
  return mappedAngle
    ? `Off-axis locked-off observer frame (camera rests on bench/floor, never dead-center): ${mappedAngle}`
    : `Park a locked-off 24–35mm observer frame on a bench or rack edge in ${cleanName} at 30° off-axis—never square to the lens like a news anchor.`;
}

function buildDocumentaryLightingAndColor(zone: SceneZone, arcId: StorytellingArcId): string {
  const baseLight = sanitizeGymBrands(
    zone.lightingProfile ||
      'Expose -0.7 EV for practical window/ceiling highlights so shadows drop cleanly'
  );
  if (arcId === 'in-between-grit') {
    return `${baseLight}. Color grade: high-contrast gritty monochrome (B&W) or deep matte charcoal shadows with subtle 35mm grain and soft highlight bloom.`;
  }
  return `${baseLight}. Color grade: organic muted film palette—lifted matte charcoal shadows, warm-neutral skin, desaturated concrete/teal-sage tones, soft window bloom, light 35mm grain.`;
}

function buildWardrobeAndBehaviorCue(arcId: StorytellingArcId): string {
  if (arcId === 'in-between-grit') {
    return 'Plain worn ribbed tank or heavyweight charcoal tee, backwards cap, zero loud logos. Real sweat, heavy exhale, bent-over posture—no forced smile or stiff stance.';
  }
  if (arcId === 'observer-confession') {
    return 'Minimalist white/grey heavyweight tee or tank + worn baseball cap (zero logos). Relaxed open hands gesturing mid-thought; glance away briefly when thinking so it feels unscripted.';
  }
  return 'Plain white/charcoal ribbed tank or tee + understated cap (zero loud logos). Keep hands busy with your distraction task, speak casually off-axis, keep natural pauses and breaths.';
}

function buildAudioAndMoodCue(zone: SceneZone, arcId: StorytellingArcId): string {
  const cleanName = sanitizeGymBrands(zone.name).replace(/^\d+\s*·\s*/, '');
  if (arcId === 'in-between-grit') {
    return `Keep raw ${cleanName} room acoustics (footsteps, iron clink, real breath) loud and honest over a sparse muted atmospheric pad—reflective, unhurried grit.`;
  }
  return `Calm 125–135 WPM peer-to-peer voice-memo cadence (keep "right?" and natural breaths). Subtle felt piano / muted ambient bed tucked under real ${cleanName} room tone.`;
}

/**
 * Tool 2: Pairs a candid self-documentary Reel idea directly with mapped gym rooms using
 * the Active Distraction + Locked-Off Observer Camera methodology.
 */
export function buildStoryLocationPairs(params: {
  storyIdea: string;
  arcId: StorytellingArcId;
  location: SceneLocation;
  preferredZoneId?: string | 'auto';
  gearSetup: string;
}): StoryLocationPairIdea[] {
  const arc = STORYTELLING_ARCS.find((a) => a.id === params.arcId) || STORYTELLING_ARCS[0];
  const zones = params.location.zones || [];
  if (zones.length === 0) return [];

  const topic = sanitizeGymBrands(
    cleanSnippet(
      params.storyIdea.trim() ||
        'Sharing your real work publicly before it feels perfect and why shipping early compounds faster',
      110
    )
  );
  const topicCore = extractCleanTopicCore(topic, 'sharing real work before it feels ready');

  // Pick up to 3 varied zones (honoring preferredZoneId first if set)
  const chosenZones: SceneZone[] = [];
  if (params.preferredZoneId && params.preferredZoneId !== 'auto') {
    const exact = zones.find((z) => z.id === params.preferredZoneId);
    if (exact) chosenZones.push(exact);
  }

  // Score remaining zones for documentary visual variety (distinct floors, architectural silhouettes, practical windows/mood)
  const remaining = zones
    .filter((z) => !chosenZones.some((c) => c.id === z.id))
    .sort((a, b) => {
      const score = (z: SceneZone) => {
        let s = (z.signatureAngles?.length || 0) * 3;
        if (arc.id === 'observer-confession' || /quiet|awkward|alone|overthink|mind|calm|heal/i.test(topic)) {
          if (z.zoneType === 'recovery' || z.zoneType === 'entrance' || z.zoneType === 'mezzanine') s += 6;
        }
        if (arc.id === 'in-between-grit' || /heavy|grind|sweat|run|hyrox|sled|lift|push/i.test(topic)) {
          if (z.zoneType === 'free-weights' || z.zoneType === 'plate-loaded' || z.zoneType === 'turf') s += 6;
        }
        if (chosenZones[0] && z.floor !== chosenZones[0].floor) s += 4;
        return s;
      };
      return score(b) - score(a);
    });

  for (const z of remaining) {
    if (chosenZones.length >= 3) break;
    chosenZones.push(z);
  }

  const hooksByArc: Record<
    StorytellingArcId,
    { shape: DocumentaryHookShapeLabel; hook: string }[]
  > = {
    'active-distraction': [
      {
        shape: 'Counterintuitive Reversal',
        hook: `Most advice on ${topicCore} sounds right on paper—until you actually try it in real life.`,
      },
      {
        shape: 'Casual Friend Confession',
        hook: `Honestly, I kept overthinking ${topicCore} until I stopped performing and filmed the real process.`,
      },
      {
        shape: 'Thesis Fragment',
        hook: `Stop polishing the highlight reel—show the messy middle of ${topicCore}.`,
      },
    ],
    'observer-confession': [
      {
        shape: 'Casual Friend Confession',
        hook: `The moment I got honest about ${topicCore}, the right audience finally started paying attention.`,
      },
      {
        shape: 'Thesis Fragment',
        hook: `Lock the camera in the corner and forget it is there—that is where the truth about ${topicCore} shows up.`,
      },
      {
        shape: 'Instant-Tell Observation',
        hook: `You can tell in two seconds who actually lives ${topicCore} and who is just reciting a script.`,
      },
    ],
    'in-between-grit': [
      {
        shape: 'Thesis Fragment',
        hook: `Everyone shows the finished result. The quiet minute right before ${topicCore} clicks is the real story.`,
      },
      {
        shape: 'Casual Friend Confession',
        hook: `Most people delete the exact pause where they almost gave up—and that is the only beat viewers trust.`,
      },
      {
        shape: 'Counterintuitive Reversal',
        hook: `If your videos feel staged, stop cutting out the unpolished moments around ${topicCore}.`,
      },
    ],
    'counterintuitive-tell': [
      {
        shape: 'Instant-Tell Observation',
        hook: `Here is the fastest tell that someone actually understands ${topicCore}.`,
      },
      {
        shape: 'Counterintuitive Reversal',
        hook: `Trying to look impressive is usually the exact thing ruining ${topicCore}.`,
      },
      {
        shape: 'Casual Friend Confession',
        hook: `The raw takes I almost deleted ended up teaching me more about ${topicCore} than any polished draft.`,
      },
    ],
  };

  const arcHooks = hooksByArc[arc.id];

  return chosenZones.map((zone, idx) => {
    const cleanZoneName = sanitizeGymBrands(zone.name);
    const shortZoneLabel = cleanZoneName.replace(/^\d+\s*·\s*/, '');
    const selectedHook = arcHooks[idx] || arcHooks[0];
    const activeDistractionTask = buildRoomActiveDistraction(zone, arc.id);
    const observerShot = buildObserverCameraCue(zone, arc.id, idx);
    const lightingCue = buildDocumentaryLightingAndColor(zone, arc.id);
    const wardrobeAndBehavior = buildWardrobeAndBehaviorCue(arc.id);
    const audioAndMood = buildAudioAndMoodCue(zone, arc.id);

    const titles = [
      `${arc.label} — ${shortZoneLabel}`,
      `Locked-Off Observer Take · ${shortZoneLabel}`,
      `In-Between Documentary Frame · ${shortZoneLabel}`,
    ];

    return {
      id: `story-loc-${zone.id}-${idx}`,
      title: titles[idx] || titles[0],
      storyArcLabel: arc.label,
      hookShapeLabel: selectedHook.shape,
      targetSeconds: arc.pacingSeconds,
      zoneId: zone.id,
      zoneName: cleanZoneName,
      floor: zone.floor,
      filmingSpot: `Floor ${zone.floor} · ${cleanZoneName}`,
      activeDistractionTask,
      lightingCue,
      impossibleCameraShot: observerShot,
      wardrobeAndBehavior,
      audioAndMood,
      gearSetup: params.gearSetup,
      openingHook: selectedHook.hook,
      storyBeats: {
        tension: `0:00–0:04 · Enter mid-action inside ${shortZoneLabel} (${cleanSnippet(activeDistractionTask, 78)}). Zero "Hey guys"—drop the ${selectedHook.shape.toLowerCase()} opener while glancing off-axis.`,
        turn: `0:04–0:${Math.max(22, arc.pacingSeconds - 10)} · Hold the locked-off observer frame 6–10s uncut; keep real pauses, breaths, and open-hand gestures as you unpack the honest truth behind "${cleanSnippet(topic, 54)}".`,
        payoff: `Last 6–10s · Zero CTA begging. Deliver one calm final truth, exhale or walk cleanly out of the locked frame, and cut 0.5s later so the thought lingers and sparks replays.`,
      },
      whyItHits: `Combines the Active Distraction + Observer Camera method with real Floor ${zone.floor} architecture—natural voice-memo candor, matte organic film look, and zero performative stiffness.`,
    };
  });
}

/**
 * Tool 3: Diagnoses why an underperforming (or weak draft) script dropped off and pitches 3 stronger re-angles.
 */
export function diagnoseFlopScript(script: ScriptBlueprint): FlopDiagnosis {
  const pace = analyzeScriptPacing(script);
  const issues: FlopDiagnosis['issues'] = [];

  const firstBeat = script.timeline?.[0];
  const hookWords = countLineWords(firstBeat?.spokenScript || '');
  const hookVisual = (firstBeat?.visualCue || '').trim();
  const lastBeat = script.timeline?.[Math.max(0, (script.timeline?.length || 1) - 1)];
  const lastText = (lastBeat?.spokenScript || '').trim();

  if (pace.hookDragging || hookWords > 16 || hookWords < 3) {
    issues.push({
      category: 'Weak Hook',
      detail:
        hookWords > 16
          ? `Opening hook is ${hookWords} words (~${pace.hookEstimatedSeconds}s)—viewers swipe before the premise lands.`
          : hookWords < 3
            ? 'Opening beat has almost no spoken hook to anchor curiosity in seconds 0–3.'
            : `Opening hook drags past its slot (~${pace.hookEstimatedSeconds}s).`,
      fixDirection: 'Cut the hook under 12 words and open directly on visual contrast or a sharp contradiction.',
    });
  } else if (!/split|before|after|vs|close-up|macro|reveal|cut|contrast/i.test(hookVisual)) {
    issues.push({
      category: 'Weak Hook',
      detail: 'Opening visual cue lacks an unmistakable 0–2s visual proof or pattern interrupt.',
      fixDirection: 'Pair frame 1 with a split-screen bad-vs-good clip or physical camera movement.',
    });
  }

  const draggingMiddle = pace.beats.filter((b, idx) => idx > 0 && idx < pace.beats.length - 1 && b.status === 'dragging');
  if (draggingMiddle.length > 0) {
    issues.push({
      category: 'Slow Middle',
      detail: `${draggingMiddle.map((b) => b.section).join(' & ')} drags (${draggingMiddle[0].reason}), creating mid-video drop-off.`,
      fixDirection: draggingMiddle[0].suggestion,
    });
  } else if (pace.totalEstimatedSeconds > pace.targetSeconds + 6) {
    issues.push({
      category: 'Pacing Drag',
      detail: `Full read runs ~${pace.totalEstimatedSeconds}s against a ~${pace.targetSeconds}s target—mid-beats need tighter visual cuts.`,
      fixDirection: `Trim ~${Math.max(12, Math.round(((pace.totalEstimatedSeconds - pace.targetSeconds) * 150) / 60))} filler words or add a B-roll reset halfway.`,
    });
  }

  if (!/save|follow|comment|try|next|day|rule|secret|shift/i.test(lastText) || countLineWords(lastText) < 5) {
    issues.push({
      category: 'Vague Payoff',
      detail: 'Ending beat lacks a clear memorable takeaway or save-worthy payoff line.',
      fixDirection: 'End with one sharp visual payoff + a concrete reason to save before their next shoot.',
    });
  }

  if (script.performanceLog?.lesson?.trim()) {
    issues.push({
      category: 'Pacing Drag',
      detail: `Your logged note: "${cleanSnippet(script.performanceLog.lesson, 110)}"`,
      fixDirection: 'Directly invert that failure mode in the first 3 seconds of the rescued draft.',
    });
  }

  if (issues.length === 0) {
    issues.push({
      category: 'Weak Hook',
      detail: 'Structure looks clean on paper, which usually means the premise felt too safe or predictable in the first 2 seconds.',
      fixDirection: 'Sharpen the stakes with a sharper contrarian claim and higher visual contrast in Beat 1.',
    });
  }

  const outcome = script.performanceLog?.outcome;
  const outcomeLabel =
    outcome === 'flop'
      ? 'Logged Flop'
      : outcome === 'solid'
        ? 'Solid Performer'
        : outcome === 'banger'
          ? 'Banger (Stress-Test)'
          : 'Unlogged Draft';

  return {
    scriptId: script.id,
    scriptTitle: script.title || 'Untitled Script',
    outcomeLabel,
    severity: issues.length >= 2 || outcome === 'flop' ? 'high' : 'medium',
    issues: issues.slice(0, 3),
    summary: `Found ${issues.slice(0, 3).length} concrete retention leak${issues.slice(0, 3).length === 1 ? '' : 's'} worth fixing before reshooting.`,
  };
}

export function buildLocalFlopRescues(script: ScriptBlueprint, diagnosis: FlopDiagnosis): FlopRescuePitch[] {
  const title = cleanSnippet(script.title || 'Untitled Concept', 68);
  const topicCore = extractCleanTopicCore(script.title || script.goal || 'this concept', 'this concept');
  const coreGoal = cleanSnippet(script.goal || extractPrimaryHook(script) || title, 110);
  const topIssue = diagnosis.issues[0]?.category || 'Weak Hook';

  return [
    {
      id: `rescue-proof-${script.id}`,
      strategyLabel: 'Visual Proof-First Cold Open',
      targetSeconds: 35,
      title: `Proof-First Re-Cut: ${title}`,
      rescuedHook: `Compare these two results side by side—one adjustment changed ${topicCore} in 3 seconds.`,
      visualFix: `Cut the talking-head intro; open frame 1 on an immediate before-vs-after comparison before explaining the rule at 0:04.`,
      tightenedPayoff: `Deliver the exact adjustment in 2 short beats and finish on the strongest proof frame.`,
      whyStronger: `Directly addresses "${topIssue}" by showing the payoff visually in the first 2 seconds instead of explaining it upfront.`,
    },
    {
      id: `rescue-mistake-${script.id}`,
      strategyLabel: 'Mistake-Inversion Re-Angle',
      targetSeconds: 38,
      title: `The Hidden Mistake Behind ${title}`,
      rescuedHook: `Most people assume they need a full overhaul—this single mistake with ${topicCore} is what actually stalls results.`,
      visualFix: `Start with a clearly labeled "common mistake" clip, then snap-cut directly into the corrected setup.`,
      tightenedPayoff: `Distill the core takeaway ("${cleanSnippet(coreGoal, 75)}") into one concrete rule worth bookmarking.`,
      whyStronger: `Reframes passive advice into concrete problem-spotting so viewers immediately check whether they are making the same mistake.`,
    },
    {
      id: `rescue-tight-${script.id}`,
      strategyLabel: 'Ruthless 28s Tight Cut',
      targetSeconds: 28,
      title: `${title} — 28-Second Tight Cut`,
      rescuedHook: `Here is the 28-second breakdown of ${topicCore} without any filler.`,
      visualFix: `Keep every beat under 5 seconds with an angle change or visual cutaway so pacing stays tight through the middle.`,
      tightenedPayoff: `One crisp takeaway, zero throat-clearing, and a clean closing line that reinforces the opener.`,
      whyStronger: `Removes middle drag so viewers can follow the entire argument from hook to payoff without losing momentum.`,
    },
  ];
}

const CLUSTER_BUCKETS: {
  id: string;
  label: string;
  keywords: RegExp;
  rationale: string;
}[] = [
  {
    id: 'lighting-color',
    label: 'Moody Lighting & Color Craft',
    keywords: /\b(light|lighting|shadow|exposure|lut|color|grade|davinci|halation|contrast|kelvin|window|bulb|dark|neon|iso|ev)\b/i,
    rationale: 'Groups your lighting, exposure, and color notes into a 3-day visual upgrade arc.',
  },
  {
    id: 'camera-angles',
    label: 'Solo Camera Angles & Movement',
    keywords: /\b(lens|24mm|35mm|50mm|16mm|shutter|24fps|60fps|angle|tripod|gimbal|handheld|focus|framing|b-roll|shot|gym|floor|rack|mirror|whip|pan)\b/i,
    rationale: 'Connects your framing, lens, and solo-shooting notes into an escalating on-set trilogy.',
  },
  {
    id: 'story-mindset',
    label: 'Creator Storytelling & Discipline',
    keywords: /\b(story|storytelling|discipline|alone|late|night|mindset|feel|emotion|silence|journey|routine|habit|consistency|quit|why|meaning|cinematic life)\b/i,
    rationale: 'Weaves your personal story thoughts into a 3-part narrative mini-series with emotional payoff.',
  },
  {
    id: 'editing-retention',
    label: 'Pacing, Sound & Retention Editing',
    keywords: /\b(edit|cut|pacing|pace|hook|retention|sound|sfx|riser|audio|voice|caption|script|scroll|viral|banger|views|saves|beat|timeline)\b/i,
    rationale: 'Bundles your hook, sound design, and pacing thoughts into a high-save editing series.',
  },
];

/**
 * Tool 4: Clusters rough voice rants, swipe-file drops, and saved Idea Notes into 3-part mini-series (Day 1 -> 2 -> 3).
 */
export function clusterNotesIntoMiniSeries(rawDump: string, selectedNotes: IdeaNote[]): ClusteredMiniSeries[] {
  const rawLines = (rawDump || '')
    .split(/\n+|(?<=[.!?])\s+(?=[A-Z0-9])/)
    .map((line) => line.replace(/^[-*•\d.)\s]+/, '').trim())
    .filter((line) => line.length >= 10);

  const noteLines = selectedNotes
    .map((n) => cleanSnippet(`${n.title}${n.content ? `: ${n.content}` : ''}`, 140))
    .filter((line) => line.length >= 6);

  const allSnippets = Array.from(new Set([...rawLines, ...noteLines])).slice(0, 24);
  if (allSnippets.length === 0) return [];

  const buckets = new Map<string, { meta: (typeof CLUSTER_BUCKETS)[number]; items: string[] }>();
  const overflow: string[] = [];

  for (const snippet of allSnippets) {
    const matched = CLUSTER_BUCKETS.find((b) => b.keywords.test(snippet));
    if (matched) {
      const existing = buckets.get(matched.id) || { meta: matched, items: [] };
      existing.items.push(snippet);
      buckets.set(matched.id, existing);
    } else {
      overflow.push(snippet);
    }
  }

  if (overflow.length > 0) {
    const fallbackMeta = {
      id: 'creator-signature',
      label: 'Raw Creator Observations Mini-Series',
      keywords: /.*/,
      rationale: 'Connects your raw unfiltered thoughts into one coherent 3-day progression.',
    };
    const existing = buckets.get('story-mindset');
    if (existing && overflow.length <= 2) {
      existing.items.push(...overflow);
    } else {
      buckets.set(fallbackMeta.id, { meta: fallbackMeta, items: overflow });
    }
  }

  const sortedClusters = Array.from(buckets.values())
    .sort((a, b) => b.items.length - a.items.length)
    .slice(0, 3);

  return sortedClusters.map(({ meta, items }, idx) => {
    const s1 = cleanSnippet(items[0] || meta.label, 95);
    const s2 = cleanSnippet(items[1] || items[0] || meta.label, 95);
    const s3 = cleanSnippet(items[2] || items[items.length - 1] || meta.label, 95);
    const c1 = extractCleanTopicCore(s1, meta.label.toLowerCase());
    const c2 = extractCleanTopicCore(s2, meta.label.toLowerCase());
    const c3 = extractCleanTopicCore(s3, meta.label.toLowerCase());

    const episodes: [MiniSeriesEpisode, MiniSeriesEpisode, MiniSeriesEpisode] = [
      {
        dayIndex: 1,
        roleLabel: 'Part 1 · Problem & Hook',
        title: `${meta.label} (Part 1): ${cleanSnippet(s1, 52)}`,
        hook: `Most people overlook ${c1}—and it quietly bottlenecks everything that comes next.`,
        visualConcept: 'Split-screen common mistake vs intentional approach to anchor the series premise immediately.',
        escalationBridge: 'Follow for Part 2 tomorrow where we put this exact fix to the test.',
        targetSeconds: 35,
      },
      {
        dayIndex: 2,
        roleLabel: 'Part 2 · Live Proof & Execution',
        title: `${meta.label} (Part 2): Putting It to the Test`,
        hook: `Yesterday we called out the bottleneck. Today watch what changes when you apply ${c2} step by step.`,
        visualConcept: 'Real-time walkthrough showing the before/after difference with clear visual markers.',
        escalationBridge: 'Save this—Part 3 ties the full workflow together.',
        targetSeconds: 40,
      },
      {
        dayIndex: 3,
        roleLabel: 'Part 3 · Full System Payoff',
        title: `${meta.label} (Part 3): Bringing It Together`,
        hook: `The final shift—${c3}—is what turns scattered tips into a repeatable system.`,
        visualConcept: 'Fast 3-beat recap combining Part 1 + Part 2 into one finished example.',
        escalationBridge: 'Bookmark all 3 parts so you can run the checklist next time.',
        targetSeconds: 45,
      },
    ];

    return {
      id: `cluster-${meta.id}-${idx}`,
      themeTitle: meta.label,
      themeRationale: meta.rationale,
      sourceSnippets: items.slice(0, 6),
      episodes,
    };
  });
}

/**
 * Tool 5: Deterministic transparent scoring of any opening hook against your proven Banger/Vault winners.
 */
export function scoreHookAgainstWinners(
  candidate: {
    spokenHook: string;
    onScreenText: string;
    visualFirst3Seconds: string;
    archetypeId: HookArchetypeId;
  },
  winners: ScriptBlueprint[]
): {
  wordCount: number;
  estimatedSeconds: number;
  scores: HookBattleCandidate['scores'];
  rubric: HookBattleCandidate['rubric'];
  closestWinnerTitle: string;
  verdict: string;
} {
  const wordCount = countLineWords(candidate.spokenHook);
  const estimatedSeconds = Math.max(1, Math.round((wordCount / 150) * 60));

  // 1. Speed score: ideal hook is 7–14 words (<= 5s at 150 WPM)
  let speedScore = 94;
  if (wordCount === 0) speedScore = 20;
  else if (wordCount <= 6) speedScore = 82;
  else if (wordCount <= 14) speedScore = 96;
  else if (wordCount <= 18) speedScore = 84;
  else if (wordCount <= 24) speedScore = 68;
  else speedScore = 52;

  // 2. Visual Proof score: tactile visual actions / split-screen / numbers
  const visualCombined = `${candidate.visualFirst3Seconds} ${candidate.onScreenText}`;
  let visualProofScore = 70;
  if (/split|before|after|vs|side-by-side|compare/i.test(visualCombined)) visualProofScore += 16;
  if (/close-up|macro|low-angle|rack focus|silhouette|whip|cut|freeze|dial|lens|frame|demo|screen|chart/i.test(visualCombined)) {
    visualProofScore += 10;
  }
  if (candidate.onScreenText.trim().split(/\s+/).length <= 5 && candidate.onScreenText.trim().length >= 4) {
    visualProofScore += 4;
  }
  visualProofScore = Math.min(99, visualProofScore);

  // 3. Tension score: contradiction, specificity, numbers, conditional pain-point
  let tensionScore = 68;
  if (/\b(stop|never|ruin|wrong|myth|mistake|nobody|secret|kill|flat|cheap|boring|don't|isn't|stuck|waste)\b/i.test(candidate.spokenHook)) {
    tensionScore += 14;
  }
  if (/\b(if your|here is why|watch what|the real reason|most people|one switch|one detail|in \d)\b/i.test(candidate.spokenHook)) {
    tensionScore += 10;
  }
  if (/\d/.test(candidate.spokenHook)) tensionScore += 6;
  tensionScore = Math.min(99, tensionScore);

  // 4. Winner Pattern Match against real Vault / Banger winners
  const bangerFirst = [...winners].sort((a, b) => Number(isBangerScript(b)) - Number(isBangerScript(a)));
  const hookTokens = new Set(
    `${candidate.spokenHook} ${candidate.visualFirst3Seconds}`
      .toLowerCase()
      .replace(/[^a-z0-9\s]/g, ' ')
      .split(/\s+/)
      .filter((w) => w.length >= 4)
  );

  let bestWinner = bangerFirst[0];
  let bestOverlap = 0;
  for (const w of bangerFirst.slice(0, 14)) {
    const wText = `${w.title} ${w.timeline?.[0]?.spokenScript || ''} ${w.timeline?.[0]?.visualCue || ''} ${w.performanceLog?.lesson || ''}`.toLowerCase();
    let overlap = 0;
    for (const tok of hookTokens) {
      if (wText.includes(tok)) overlap += 1;
    }
    if (isBangerScript(w)) overlap += 1.5;
    if (overlap > bestOverlap) {
      bestOverlap = overlap;
      bestWinner = w;
    }
  }

  let winnerMatchScore = 72 + Math.min(22, Math.round(bestOverlap * 4.5));
  if (candidate.archetypeId === 'side-by-side-proof' || candidate.archetypeId === 'visual-myth-bust') {
    winnerMatchScore += 4;
  }
  winnerMatchScore = Math.min(99, winnerMatchScore);

  const overall = Math.round(
    speedScore * 0.28 + visualProofScore * 0.26 + winnerMatchScore * 0.24 + tensionScore * 0.22
  );

  const toTenScale = (n: number) => Math.max(1, Math.min(10, Math.round((n / 10) * 10) / 10));
  const rubric: HookBattleCandidate['rubric'] = {
    overall: toTenScale(overall),
    curiosity: toTenScale(tensionScore),
    clarity: toTenScale(speedScore),
    specificity: toTenScale(winnerMatchScore),
    stopScroll: toTenScale(visualProofScore),
  };

  const closestWinnerTitle = bestWinner
    ? `${isBangerScript(bestWinner) ? 'Banger · ' : ''}${cleanSnippet(bestWinner.title, 46)}`
    : 'Hook Rubric Baseline';

  const verdict =
    rubric.overall >= 8.8
      ? `Strong rubric estimate (~${estimatedSeconds}s read) — tight pacing with clear opening contrast.`
      : rubric.overall >= 8.0
        ? `Solid draft (~${estimatedSeconds}s read) — sharpen the 0–2s visual proof to raise stop-scroll clarity.`
        : `Readable (~${estimatedSeconds}s), but trim extra words or state the core tension faster in the first 2 seconds.`;

  return {
    wordCount,
    estimatedSeconds,
    scores: {
      overall,
      speedScore,
      visualProofScore,
      winnerMatchScore,
      tensionScore,
    },
    rubric,
    closestWinnerTitle,
    verdict,
  };
}

/**
 * Tool 5: Builds 5 competing opening hooks across all 5 requested archetypes and ranks them on a transparent 1-10 rubric.
 */
export function buildLocalHookBattleMatrix(
  topicRaw: string,
  winners: ScriptBlueprint[]
): HookBattleCandidate[] {
  const topic = cleanSnippet(
    topicRaw.trim() || 'the #1 beginner mistake holding back results in your niche',
    95
  );
  const topicCore = extractCleanTopicCore(topic, 'getting consistent results');

  const rawCandidates: Omit<
    HookBattleCandidate,
    'wordCount' | 'estimatedSeconds' | 'scores' | 'rubric' | 'closestWinnerTitle' | 'verdict' | 'rank'
  >[] = [
    {
      id: 'hook-side-by-side',
      archetypeId: 'side-by-side-proof',
      archetypeLabel: 'Side-by-Side Proof',
      spokenHook: `Left is the common mistake. Right is one clear fix for ${topicCore}—watch the difference.`,
      onScreenText: 'BEFORE VS AFTER',
      visualFirst3Seconds: 'Instant split-screen A/B comparison highlighting the exact change at 0:01.5.',
    },
    {
      id: 'hook-visual-myth',
      archetypeId: 'visual-myth-bust',
      archetypeLabel: 'Visual Myth-Bust',
      spokenHook: `Most people blame effort when ${topicCore} stalls—the real bottleneck is much simpler.`,
      onScreenText: 'THE REAL BOTTLENECK',
      visualFirst3Seconds: 'Close-up of the common mistake cutting straight into the corrected proof frame.',
    },
    {
      id: 'hook-bold-callout',
      archetypeId: 'bold-callout',
      archetypeLabel: 'Bold Callout',
      spokenHook: `Stop copying generic advice for ${topicCore}—test this one practical change instead.`,
      onScreenText: 'STOP DOING THIS',
      visualFirst3Seconds: 'Direct eye-level opener cutting immediately to the live example in action.',
    },
    {
      id: 'hook-curiosity-gap',
      archetypeId: 'curiosity-gap',
      archetypeLabel: 'Curiosity Gap',
      spokenHook: `There is one small detail in ${topicCore} that quietly separates amateurs from pros.`,
      onScreenText: '1 OVERLOOKED DETAIL',
      visualFirst3Seconds: 'Tight close-up isolating the exact adjustment before revealing the full result.',
    },
    {
      id: 'hook-story-open',
      archetypeId: 'story-open',
      archetypeLabel: 'Story Open',
      spokenHook: `One quick test with ${topicCore} completely changed how I approach every project now.`,
      onScreenText: 'THE TEST THAT WORKED',
      visualFirst3Seconds: 'Candid mid-action wide frame cutting into a crisp close-up proof on beat 2.',
    },
  ];

  const scored = rawCandidates.map((c) => {
    const evalResult = scoreHookAgainstWinners(c, winners);
    return {
      ...c,
      ...evalResult,
      rank: 1,
    };
  });

  scored.sort((a, b) => b.scores.overall - a.scores.overall);
  return scored.map((item, idx) => ({ ...item, rank: idx + 1 }));
}

/**
 * Helper to convert any toolkit pitch into a BrainstormIdea ready for `onDraftScriptFromIdea`.
 */
export function toDraftableBrainstormIdea(params: {
  id: string;
  title: string;
  subtitle: string;
  contrarianAngle: string;
  visualHookConcept: string;
  secretSauceTwist: string;
  whyOriginal: string;
  nextDayBridge: string;
  targetSeconds: number;
}): BrainstormIdea {
  return {
    id: params.id,
    title: params.title,
    subtitle: params.subtitle,
    contrarianAngle: params.contrarianAngle,
    visualHookConcept: params.visualHookConcept,
    secretSauceTwist: params.secretSauceTwist,
    whyOriginal: params.whyOriginal,
    nextDayBridge: params.nextDayBridge,
    targetLength: `~${Math.max(15, Math.min(180, Math.round(params.targetSeconds)))} seconds`,
  };
}
