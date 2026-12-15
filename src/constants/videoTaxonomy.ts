export interface VideoTaxonomyEntry<TId extends string = string> {
  readonly id: TId;
  readonly label: string;
  readonly shortDescription: string;
  readonly promptGuidance: string;
}

export const VIDEO_DELIVERY_FORMATS = [
  {
    id: 'talking_head',
    label: 'Talking Head',
    shortDescription: 'Direct-to-camera delivery',
    promptGuidance:
      'Deliver directly to camera with crisp eye-contact lines, tight breath pauses, and purposeful framing shifts or concise visual cutaways that reinforce key beats without hiding the speaker.',
  },
  {
    id: 'first_person_pov',
    label: 'First-Person POV',
    shortDescription: 'Hands, workspace, or glasses POV',
    promptGuidance:
      'Frame every beat from the creator’s first-person perspective (hands in frame, desk/workspace action, or wearable POV) so viewers experience the process directly through the creator’s eyes.',
  },
  {
    id: 'faceless_broll_text',
    label: 'Faceless / B-Roll + Minimal Text',
    shortDescription: 'Mute-friendly visual storytelling',
    promptGuidance:
      'Tell the story through sequenced B-roll shots and ultra-scannable on-screen text (3–7 words per beat) that lands even with sound muted, optionally supported by clean off-camera voiceover.',
  },
  {
    id: 'screen_recording',
    label: 'Screen Recording / Walkthrough',
    shortDescription: 'Software, tutorials, breakdowns',
    promptGuidance:
      'Anchor every beat to concrete on-screen UI actions, cursor highlights, zooms, or live workflow steps—keep narration synchronized directly with what changes on screen.',
  },
  {
    id: 'green_screen',
    label: 'Green Screen / Reaction Commentary',
    shortDescription: 'Creator overlaid on reference media',
    promptGuidance:
      'Position the creator as a sharp commentator overlaid on reference screenshots, headlines, articles, or clips—explicitly point to the visual evidence on screen during each beat.',
  },
  {
    id: 'split_screen',
    label: 'Split-Screen',
    shortDescription: '"Wrong Way vs. Right Way" or side-by-side comparison',
    promptGuidance:
      'Structure the visual hook and proof around explicit side-by-side or top/bottom contrast ("Wrong Way vs. Right Way", raw vs. finished, or option A vs. option B) so differences register in under 2 seconds.',
  },
  {
    id: 'handheld_vlog',
    label: 'Raw Handheld Vlog / Day-in-the-Life',
    shortDescription: 'Casual, unscripted-feel movement',
    promptGuidance:
      'Write natural, conversational walk-and-talk beats tied to real physical movement, location transitions, and candid in-the-moment observations rather than polished studio monologues.',
  },
  {
    id: 'before_after',
    label: 'Before-and-After Reveal',
    shortDescription: 'Transformation payoff structure',
    promptGuidance:
      'Open with a tease of the transformation or starting pain state, build tight process tension through the middle beats, and hold the unmistakable Before-vs-After payoff reveal for maximum retention.',
  },
  {
    id: 'skit_roleplay',
    label: 'Comedy Skit / Roleplay',
    shortDescription: 'Multi-character or relatable scenario',
    promptGuidance:
      'Stage clear character beats (e.g., beginner vs. pro, client vs. creator) with snappy dialogue turns, distinct camera angles/props per role, and a punchy relatable twist.',
  },
  {
    id: 'street_interview',
    label: 'Street Interview / Vox Pop',
    shortDescription: 'Q&A with real people',
    promptGuidance:
      'Lead with a provocative, instantly graspable 1-line question, pace quick back-and-forth reactions or counter-responses, and close with a crisp synthesis takeaway.',
  },
  {
    id: 'silent_text_loop',
    label: 'Silent Text Loop',
    shortDescription: 'Short looping visual + high-value caption/text',
    promptGuidance:
      'Design a 5–12 second seamless looping visual action paired with a bold, high-curiosity on-screen text hook that drives viewers to read the caption or rewatch the loop (no spoken monologue required).',
  },
  {
    id: 'episodic_series',
    label: 'Episodic Series',
    shortDescription: '"Day X of..." or multi-part ongoing arc',
    promptGuidance:
      'Frame the opening around clear series continuity ("Day X of..." or "Part X"), deliver one self-contained win in this episode, and end with an open narrative loop teasing the next installment.',
  },
] as const satisfies readonly VideoTaxonomyEntry[];

export type VideoFormatId = (typeof VIDEO_DELIVERY_FORMATS)[number]['id'];

export const VIDEO_EDITING_STYLES = [
  {
    id: 'fast_cut_retention',
    label: 'Fast-Cut Retention Edit',
    shortDescription: 'Tight pacing, frequent visual resets',
    promptGuidance:
      'Trim all dead air and filler; trigger a visual reset (cut, punch-in, B-roll insert, or text accent) every 2–4 seconds to keep retention velocity high.',
  },
  {
    id: 'quiet_minimalist',
    label: 'Quiet / Minimalist Visual',
    shortDescription: 'Breathing room, clean framing, low clutter',
    promptGuidance:
      'Prioritize deliberate pacing, clean uncluttered framing, restrained typography, and intentional pauses so each visual frame and sentence carries quiet authority.',
  },
  {
    id: 'aesthetic_montage',
    label: 'Aesthetic Transitions / Montage',
    shortDescription: 'Rhythm-driven B-roll cuts',
    promptGuidance:
      'Sequence rhythmic B-roll cuts, match-action transitions, and tactile audio/music cues that flow seamlessly from shot to shot.',
  },
  {
    id: 'mini_doc',
    label: 'Documentary / Mini-Doc',
    shortDescription: 'Narrative arc, voiceover + scene grounding',
    promptGuidance:
      'Build a grounded story arc (context -> tension -> turning point -> insight) weaving observational scene footage, ambient sound, and reflective narration.',
  },
  {
    id: 'whiteboard_explainer',
    label: 'Whiteboard / Visual Explainer',
    shortDescription: 'Sketches, props, or on-screen diagrams',
    promptGuidance:
      'Pair every spoken step with simple visual diagrams, sketches, sticky notes, or physical props so abstract mechanics become immediately visual.',
  },
  {
    id: 'raw_native_phone',
    label: 'Native Phone / Raw Unpolished',
    shortDescription: 'Lo-fi, authentic, zero over-production',
    promptGuidance:
      'Keep framing, captions, and pacing raw, native-to-platform, and unpolished—avoid glossy effects or heavy graphics so it feels like an authentic real-time share.',
  },
  {
    id: 'night_moody',
    label: 'High-Contrast Night / Moody',
    shortDescription: 'Practical lighting, atmospheric shadows',
    promptGuidance:
      'Lean into moody contrast, directional practical light sources, deeper shadows, and deliberate atmospheric shots calibrated to the creator’s available lights/room.',
  },
] as const satisfies readonly VideoTaxonomyEntry[];

export type EditingStyleId = (typeof VIDEO_EDITING_STYLES)[number]['id'];

export const VIDEO_CONTENT_ARCHETYPES = [
  {
    id: 'quick_fix',
    label: '30-Second Quick Fix',
    shortDescription: 'Single problem -> immediate actionable solution',
    promptGuidance:
      'Focus ruthlessly on ONE concrete bottleneck and deliver the immediate, verifiable fix inside ~25–35 seconds with zero tangent backstory.',
  },
  {
    id: 'myth_busting',
    label: 'Myth-Busting / Hot Take',
    shortDescription: 'Challenge a common belief with evidence',
    promptGuidance:
      'Name the widespread bad habit or myth in the opening 3 seconds, show concrete proof why it fails, and replace it with the superior mechanism.',
  },
  {
    id: 'micro_tutorial',
    label: 'Step-by-Step Micro-Tutorial',
    shortDescription: 'Clear numbered execution',
    promptGuidance:
      'Break execution into crisp, sequential numbered steps (Step 1, Step 2, Step 3) where each step has one concrete action and visible result.',
  },
  {
    id: 'listicle_ranking',
    label: 'Listicle / Ranking',
    shortDescription: '3–5 tight items or tier comparison',
    promptGuidance:
      'Deliver 3–5 tightly paced ranked items or tier comparisons with snappy transitions, saving the highest-impact #1 pick for the final beat.',
  },
  {
    id: 'behind_the_scenes',
    label: 'Behind-the-Scenes Process',
    shortDescription: 'Raw build, workflow, or anti-haul',
    promptGuidance:
      'Pull back the curtain on the real unglamorous workflow, decisions, trade-offs, or setup steps behind the finished result.',
  },
  {
    id: 'case_study',
    label: 'Case Study / Breakdown',
    shortDescription: 'Real example dissected beat-by-beat',
    promptGuidance:
      'Dissect a concrete real-world example beat-by-beat—calling out the exact causal levers that produced the outcome so viewers can replicate the framework.',
  },
  {
    id: 'challenge_experiment',
    label: 'Challenge / Experiment',
    shortDescription: 'Hypothesis -> test -> real result',
    promptGuidance:
      'State the hypothesis and rules up front, walk through the live test/friction points, and conclude with the honest measured outcome and lesson.',
  },
] as const satisfies readonly VideoTaxonomyEntry[];

export type ContentArchetypeId = (typeof VIDEO_CONTENT_ARCHETYPES)[number]['id'];

export interface VideoTaxonomySelection {
  formatId?: string | null;
  styleId?: string | null;
  archetypeId?: string | null;
}

export interface VideoTaxonomyUiState {
  videoFormat: 'auto' | VideoFormatId;
  editingStyle: 'auto' | EditingStyleId;
  contentArchetype: 'auto' | ContentArchetypeId;
}

export const DEFAULT_VIDEO_TAXONOMY_UI_STATE: VideoTaxonomyUiState = {
  videoFormat: 'auto',
  editingStyle: 'auto',
  contentArchetype: 'auto',
};

export const TAXONOMY_AUTO_LABEL = 'Auto (Best from Playbook)';

export const VIDEO_DELIVERY_FORMAT_IDS: readonly VideoFormatId[] = VIDEO_DELIVERY_FORMATS.map(
  (item) => item.id
);
export const VIDEO_EDITING_STYLE_IDS: readonly EditingStyleId[] = VIDEO_EDITING_STYLES.map(
  (item) => item.id
);
export const VIDEO_CONTENT_ARCHETYPE_IDS: readonly ContentArchetypeId[] =
  VIDEO_CONTENT_ARCHETYPES.map((item) => item.id);

const FORMAT_MAP = new Map<VideoFormatId, VideoTaxonomyEntry<VideoFormatId>>(
  VIDEO_DELIVERY_FORMATS.map((entry) => [entry.id, entry])
);
const STYLE_MAP = new Map<EditingStyleId, VideoTaxonomyEntry<EditingStyleId>>(
  VIDEO_EDITING_STYLES.map((entry) => [entry.id, entry])
);
const ARCHETYPE_MAP = new Map<ContentArchetypeId, VideoTaxonomyEntry<ContentArchetypeId>>(
  VIDEO_CONTENT_ARCHETYPES.map((entry) => [entry.id, entry])
);

const FORMAT_ALIASES: Record<string, VideoFormatId> = {
  talking_head: 'talking_head',
  talkinghead: 'talking_head',
  direct_to_camera: 'talking_head',
  direct_camera: 'talking_head',
  monologue: 'talking_head',
  first_person_pov: 'first_person_pov',
  pov: 'first_person_pov',
  pov_process: 'first_person_pov',
  hands_pov: 'first_person_pov',
  workspace_pov: 'first_person_pov',
  faceless_broll_text: 'faceless_broll_text',
  faceless: 'faceless_broll_text',
  broll_voiceover: 'faceless_broll_text',
  voiceover_broll: 'faceless_broll_text',
  text_over_broll: 'faceless_broll_text',
  broll_text: 'faceless_broll_text',
  cinematic_broll: 'faceless_broll_text',
  screen_recording: 'screen_recording',
  screen_share: 'screen_recording',
  screen_walkthrough: 'screen_recording',
  walkthrough: 'screen_recording',
  demo_tutorial: 'screen_recording',
  green_screen: 'green_screen',
  greenscreen: 'green_screen',
  reaction: 'green_screen',
  reaction_commentary: 'green_screen',
  split_screen: 'split_screen',
  splitscreen: 'split_screen',
  side_by_side: 'split_screen',
  comparison_split: 'split_screen',
  handheld_vlog: 'handheld_vlog',
  vlog: 'handheld_vlog',
  day_in_the_life: 'handheld_vlog',
  ditl: 'handheld_vlog',
  walk_and_talk: 'handheld_vlog',
  before_after: 'before_after',
  before_and_after: 'before_after',
  before_after_reveal: 'before_after',
  transformation: 'before_after',
  skit_roleplay: 'skit_roleplay',
  skit: 'skit_roleplay',
  comedy_skit: 'skit_roleplay',
  roleplay: 'skit_roleplay',
  street_interview: 'street_interview',
  vox_pop: 'street_interview',
  interview: 'street_interview',
  silent_text_loop: 'silent_text_loop',
  text_loop: 'silent_text_loop',
  silent_loop: 'silent_text_loop',
  loop_text: 'silent_text_loop',
  episodic_series: 'episodic_series',
  series: 'episodic_series',
  day_x_of: 'episodic_series',
  multi_part: 'episodic_series',
};

const STYLE_ALIASES: Record<string, EditingStyleId> = {
  fast_cut_retention: 'fast_cut_retention',
  fast_cut: 'fast_cut_retention',
  fast_paced: 'fast_cut_retention',
  retention_edit: 'fast_cut_retention',
  high_energy: 'fast_cut_retention',
  quiet_minimalist: 'quiet_minimalist',
  quiet: 'quiet_minimalist',
  minimalist: 'quiet_minimalist',
  minimal: 'quiet_minimalist',
  calm_minimal: 'quiet_minimalist',
  aesthetic_montage: 'aesthetic_montage',
  montage: 'aesthetic_montage',
  aesthetic: 'aesthetic_montage',
  aesthetic_transitions: 'aesthetic_montage',
  mini_doc: 'mini_doc',
  minidoc: 'mini_doc',
  documentary: 'mini_doc',
  doc_style: 'mini_doc',
  whiteboard_explainer: 'whiteboard_explainer',
  whiteboard: 'whiteboard_explainer',
  visual_explainer: 'whiteboard_explainer',
  diagram_explainer: 'whiteboard_explainer',
  raw_native_phone: 'raw_native_phone',
  raw_phone: 'raw_native_phone',
  native_phone: 'raw_native_phone',
  raw_unpolished: 'raw_native_phone',
  lofi: 'raw_native_phone',
  lo_fi: 'raw_native_phone',
  night_moody: 'night_moody',
  moody: 'night_moody',
  high_contrast_night: 'night_moody',
  dark_moody: 'night_moody',
};

const ARCHETYPE_ALIASES: Record<string, ContentArchetypeId> = {
  quick_fix: 'quick_fix',
  '30_second_quick_fix': 'quick_fix',
  quick_tip: 'quick_fix',
  fast_fix: 'quick_fix',
  myth_busting: 'myth_busting',
  myth_buster: 'myth_busting',
  hot_take: 'myth_busting',
  contrarian: 'myth_busting',
  micro_tutorial: 'micro_tutorial',
  tutorial: 'micro_tutorial',
  step_by_step: 'micro_tutorial',
  how_to: 'micro_tutorial',
  listicle_ranking: 'listicle_ranking',
  listicle: 'listicle_ranking',
  listicle_comparison: 'listicle_ranking',
  ranking: 'listicle_ranking',
  tier_list: 'listicle_ranking',
  behind_the_scenes: 'behind_the_scenes',
  bts: 'behind_the_scenes',
  process: 'behind_the_scenes',
  anti_haul: 'behind_the_scenes',
  case_study: 'case_study',
  breakdown: 'case_study',
  storytelling_case_study: 'case_study',
  teardown: 'case_study',
  challenge_experiment: 'challenge_experiment',
  challenge: 'challenge_experiment',
  experiment: 'challenge_experiment',
  test_experiment: 'challenge_experiment',
};

function cleanTaxonomySlug(raw: unknown): string {
  if (typeof raw !== 'string') return '';
  return raw
    .trim()
    .toLowerCase()
    .replace(/['"`]/g, '')
    .replace(/[^a-z0-9]+/g, '_')
    .replace(/^_+|_+$/g, '');
}

export function normalizeVideoFormat(raw?: unknown): VideoFormatId | null {
  const slug = cleanTaxonomySlug(raw);
  if (!slug || slug === 'auto' || slug === 'none' || slug === 'default' || slug === 'unverified') {
    return null;
  }
  if (FORMAT_MAP.has(slug as VideoFormatId)) {
    return slug as VideoFormatId;
  }
  if (FORMAT_ALIASES[slug]) {
    return FORMAT_ALIASES[slug];
  }
  for (const entry of VIDEO_DELIVERY_FORMATS) {
    const labelSlug = cleanTaxonomySlug(entry.label);
    if (slug === labelSlug || slug.includes(entry.id) || labelSlug.includes(slug)) {
      return entry.id;
    }
  }
  if (slug.includes('split')) return 'split_screen';
  if (slug.includes('screen') && (slug.includes('rec') || slug.includes('walk'))) return 'screen_recording';
  if (slug.includes('green')) return 'green_screen';
  if (slug.includes('pov')) return 'first_person_pov';
  if (slug.includes('faceless') || (slug.includes('broll') && slug.includes('text'))) return 'faceless_broll_text';
  if (slug.includes('vlog') || slug.includes('handheld')) return 'handheld_vlog';
  if (slug.includes('before') && slug.includes('after')) return 'before_after';
  if (slug.includes('skit') || slug.includes('roleplay')) return 'skit_roleplay';
  if (slug.includes('interview') || slug.includes('vox')) return 'street_interview';
  if (slug.includes('silent') && slug.includes('loop')) return 'silent_text_loop';
  if (slug.includes('episodic') || slug.includes('series')) return 'episodic_series';
  if (slug.includes('talking')) return 'talking_head';
  return null;
}

export function normalizeEditingStyle(raw?: unknown): EditingStyleId | null {
  const slug = cleanTaxonomySlug(raw);
  if (!slug || slug === 'auto' || slug === 'none' || slug === 'default' || slug === 'unverified') {
    return null;
  }
  if (STYLE_MAP.has(slug as EditingStyleId)) {
    return slug as EditingStyleId;
  }
  if (STYLE_ALIASES[slug]) {
    return STYLE_ALIASES[slug];
  }
  for (const entry of VIDEO_EDITING_STYLES) {
    const labelSlug = cleanTaxonomySlug(entry.label);
    if (slug === labelSlug || slug.includes(entry.id) || labelSlug.includes(slug)) {
      return entry.id;
    }
  }
  if (slug.includes('fast') || slug.includes('retention')) return 'fast_cut_retention';
  if (slug.includes('quiet') || slug.includes('minimal')) return 'quiet_minimalist';
  if (slug.includes('montage') || slug.includes('aesthetic')) return 'aesthetic_montage';
  if (slug.includes('doc')) return 'mini_doc';
  if (slug.includes('whiteboard') || slug.includes('explainer')) return 'whiteboard_explainer';
  if (slug.includes('phone') || slug.includes('unpolished') || slug.includes('raw')) return 'raw_native_phone';
  if (slug.includes('night') || slug.includes('moody')) return 'night_moody';
  return null;
}

export function normalizeContentArchetype(raw?: unknown): ContentArchetypeId | null {
  const slug = cleanTaxonomySlug(raw);
  if (!slug || slug === 'auto' || slug === 'none' || slug === 'default' || slug === 'unverified') {
    return null;
  }
  if (ARCHETYPE_MAP.has(slug as ContentArchetypeId)) {
    return slug as ContentArchetypeId;
  }
  if (ARCHETYPE_ALIASES[slug]) {
    return ARCHETYPE_ALIASES[slug];
  }
  for (const entry of VIDEO_CONTENT_ARCHETYPES) {
    const labelSlug = cleanTaxonomySlug(entry.label);
    if (slug === labelSlug || slug.includes(entry.id) || labelSlug.includes(slug)) {
      return entry.id;
    }
  }
  if (slug.includes('quick') && slug.includes('fix')) return 'quick_fix';
  if (slug.includes('myth') || slug.includes('hot_take') || slug.includes('contrarian')) return 'myth_busting';
  if (slug.includes('tutorial') || slug.includes('step_by_step')) return 'micro_tutorial';
  if (slug.includes('listicle') || slug.includes('rank')) return 'listicle_ranking';
  if (slug.includes('behind') || slug.includes('bts') || slug.includes('process')) return 'behind_the_scenes';
  if (slug.includes('case_study') || slug.includes('breakdown')) return 'case_study';
  if (slug.includes('challenge') || slug.includes('experiment')) return 'challenge_experiment';
  return null;
}

export function getTaxonomyPromptBlock(selection?: VideoTaxonomySelection | null): string {
  if (!selection) return '';
  const formatId = normalizeVideoFormat(selection.formatId);
  const styleId = normalizeEditingStyle(selection.styleId);
  const archetypeId = normalizeContentArchetype(selection.archetypeId);

  if (!formatId && !styleId && !archetypeId) {
    return '';
  }

  const lines: string[] = [
    'REQUESTED VIDEO FORMAT, STYLE & ARCHETYPE DIRECTIVE (ACTIVE USER SELECTION):',
  ];

  if (formatId) {
    const entry = FORMAT_MAP.get(formatId)!;
    lines.push(
      `- Delivery Format [${entry.id} — ${entry.label}]: ${entry.promptGuidance}`
    );
  }
  if (styleId) {
    const entry = STYLE_MAP.get(styleId)!;
    lines.push(
      `- Editing Style [${entry.id} — ${entry.label}]: ${entry.promptGuidance}`
    );
  }
  if (archetypeId) {
    const entry = ARCHETYPE_MAP.get(archetypeId)!;
    lines.push(
      `- Content Archetype [${entry.id} — ${entry.label}]: ${entry.promptGuidance}`
    );
  }

  lines.push(
    '- HARD CEILING RULE: Saved Creator DNA camera gear, lighting setup, and editing software (NLE) ALWAYS remain a hard ceiling — adapt this format, style, and archetype cleanly to the creator’s actual owned gear and NLE without inventing unowned equipment.'
  );

  return lines.join('\n');
}
