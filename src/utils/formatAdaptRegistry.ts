import {
  classifyReelVideoFormat,
  isVideoRadarFormatId,
  VIDEO_RADAR_FORMAT_BY_ID,
  type VideoRadarFormatId,
} from './videoRadarFormats.ts';
import { normalizeReelAiBreakdown, type GlobalReelItem } from '../types/reelsFeed.ts';
import type { AgentScriptFormat, ProductionFormat } from '../types/script.ts';
import type {
  BeforeAfterRevealMode,
  BriefReferenceReelInput,
  CinematicAudioMode,
  ExpressFormatInputs,
  ListicleMode,
  PovStyleMode,
  StorytellingMode,
  TutorialMode,
  VoiceoverToneMode,
} from '../types/scriptBrief.ts';

export type FormatDeliverableType =
  | 'spoken_script'
  | 'shot_list'
  | 'hybrid_storyboard'
  | 'dual_role_script';

export type FormatHelperChipsStrategy =
  | 'talking_head_topic'
  | 'cinematic_scene_location'
  | 'voiceover_story'
  | 'tutorial_topic'
  | 'pov_moment'
  | 'comparison_angle'
  | 'interview_question'
  | 'listicle_topic'
  | 'skit_premise'
  | 'before_after_transformation';

export type FormatModeSelectorId =
  | 'audioMode'
  | 'voTone'
  | 'revealMode'
  | 'povStyle'
  | 'storyMode'
  | 'tutorialMode'
  | 'listMode';

export interface FormatModeSelectorOption {
  value: string;
  label: string;
  shortLabel: string;
  description: string;
}

export interface FormatModeSelectorConfig {
  id: FormatModeSelectorId;
  label: string;
  defaultValue: string;
  options: readonly FormatModeSelectorOption[];
}

export interface FormatAdaptProfile {
  id: VideoRadarFormatId;
  displayLabel: string;
  shortLabel: string;
  deliverableType: FormatDeliverableType;
  defaultProductionFormat: ProductionFormat;
  defaultAgentFormat: AgentScriptFormat;
  ctaVerb: string;
  settingsFormatSummary: string;
  primaryField: {
    label: string;
    placeholder: string;
    helperChipsStrategy: FormatHelperChipsStrategy;
  };
  secondaryField: {
    label: string;
    placeholder: string;
    optional: boolean;
  };
  modeSelector?: FormatModeSelectorConfig;
  deliveryPresets: readonly string[];
}

/**
 * Exact Sprint B Talking Head delivery presets (locked verbatim so talking_head stays 100% untouched).
 */
export const TALKING_HEAD_DELIVERY_PRESETS: readonly string[] = [
  'Talking Head + B-Roll',
  'Voiceover + B-Roll',
  'POV / Walk & Talk',
  'Raw 1-Take to Camera',
];

export const CINEMATIC_BROLL_DELIVERY_PRESETS: readonly string[] = [
  'Handheld / Gimbal Cinematic',
  'Tripod Static Moody',
  'Fast Cut / Speed-Ramp Montage',
  'POV Macro / Detail Sequence',
];

export const CINEMATIC_AUDIO_MODE_OPTIONS: readonly FormatModeSelectorOption[] = [
  {
    value: 'music_sfx',
    label: 'Music + SFX Only',
    shortLabel: 'Music + SFX',
    description: 'Zero spoken lines — pure visual cuts, sound design & beat-sync.',
  },
  {
    value: 'minimal_text',
    label: 'Minimal Text Overlay',
    shortLabel: 'Minimal Text',
    description: 'Music + SFX with sparse, intentional on-screen title cards.',
  },
  {
    value: 'short_vo',
    label: 'Short Voiceover',
    shortLabel: 'Short VO',
    description: 'Visual-first shot list paired with brief poetic/grounded VO lines.',
  },
];

export const VOICEOVER_BROLL_DELIVERY_PRESETS: readonly string[] = [
  'Continuous Process B-Roll + VO',
  'Multi-Location Lifestyle Montage + VO',
  'Desk / Craft Detail Shots + VO',
  'Moody Night Footage + VO',
];

export const VOICEOVER_TONE_MODE_OPTIONS: readonly FormatModeSelectorOption[] = [
  {
    value: 'raw_reflection',
    label: 'Raw Reflection',
    shortLabel: 'Raw Reflection',
    description: 'Grounded, candid internal voice paired with real physical footage.',
  },
  {
    value: 'tactical_essay',
    label: 'Tactical Essay',
    shortLabel: 'Tactical Essay',
    description: 'Sharp, structured lesson narrated over continuous craft/process B-roll.',
  },
  {
    value: 'story_narration',
    label: 'Story Narration',
    shortLabel: 'Story Narration',
    description: 'Narrative voiceover arc unfolding cleanly across evocative visual beats.',
  },
];

export const BEFORE_AFTER_DELIVERY_PRESETS: readonly string[] = [
  'Locked-Off Match-Cut Reveal',
  'Snap / Whip-Pan Transition',
  'Multi-Day Progress Sequence',
  'Raw-to-Graded / Process Reveal',
];

export const BEFORE_AFTER_REVEAL_MODE_OPTIONS: readonly FormatModeSelectorOption[] = [
  {
    value: 'visual_reveal',
    label: 'Visual Reveal (Music + Text)',
    shortLabel: 'Visual Reveal',
    description: 'Zero spoken dialogue — pure match-cut contrast, SFX & crisp on-screen labels.',
  },
  {
    value: 'narrated_vo',
    label: 'Narrated Transformation (VO)',
    shortLabel: 'Narrated VO',
    description: 'Tight voiceover walking through the Before, Turning Point, and After reveal.',
  },
  {
    value: 'split_comparison',
    label: 'Raw Split Comparison',
    shortLabel: 'Split Comparison',
    description: 'Side-by-side or wipe-cut visual comparison with minimal labels & SFX.',
  },
];

export const POV_DAY_IN_LIFE_DELIVERY_PRESETS: readonly string[] = [
  'POV First-Person (Glasses / Handheld)',
  'Placed-Camera Routine (Tripod)',
  'ASMR Ambient Day-in-Life',
  'Walk & Talk Mini-Vlog',
];

export const POV_STYLE_MODE_OPTIONS: readonly FormatModeSelectorOption[] = [
  {
    value: 'asmr_text',
    label: 'ASMR / Ambient + Text',
    shortLabel: 'ASMR + Text',
    description: 'Zero spoken dialogue — rich diegetic sound design & minimal grounded text.',
  },
  {
    value: 'candid_vo',
    label: 'Candid VO Vlog',
    shortLabel: 'Candid VO',
    description: 'Unfiltered first-person thoughts layered cleanly over real routine scenes.',
  },
  {
    value: 'pov_action',
    label: 'First-Person POV Action',
    shortLabel: 'POV Action',
    description: 'Pure physical immersion from first-person perspective with live ambient audio.',
  },
];

export const STORYTELLING_MINIDOC_DELIVERY_PRESETS: readonly string[] = [
  'Narrated Mini-Doc + B-Roll',
  'Camera Storytime + Visual Receipts',
  'Origin Story + Archival Clips',
  'Case Study + Screen Proof',
];

export const STORYTELLING_MODE_OPTIONS: readonly FormatModeSelectorOption[] = [
  {
    value: 'narrated_minidoc',
    label: 'Mini-Doc (VO + Visuals)',
    shortLabel: 'Mini-Doc',
    description: 'In-medias-res narrated documentary arc paired with archival & re-enactment B-roll.',
  },
  {
    value: 'direct_storytime',
    label: 'Camera Storytime + Receipts',
    shortLabel: 'Storytime',
    description: 'Direct-to-camera story cut tightly with visual receipts, clips, and sound shifts.',
  },
  {
    value: 'case_study',
    label: 'Case Study Breakdown',
    shortLabel: 'Case Study',
    description: 'Structured narrative breakdown anchored with screen proof, metrics, and turning point.',
  },
];

export const TUTORIAL_BREAKDOWN_DELIVERY_PRESETS: readonly string[] = [
  'Screen Recording + Zoom Callouts',
  'Overhead / Hands-On Demo',
  'On-Camera Walkthrough + Cutaways',
  'Fast Text-Only Step Demo',
];

export const TUTORIAL_MODE_OPTIONS: readonly FormatModeSelectorOption[] = [
  {
    value: 'step_by_step_vo',
    label: 'Voiceover Demo',
    shortLabel: 'VO Demo',
    description: 'Tight imperative voiceover synced beat-for-beat to exact screen or hands-on steps.',
  },
  {
    value: 'camera_demo',
    label: 'On-Camera Demo',
    shortLabel: 'Camera Demo',
    description: 'Result-first on-camera walkthrough alternating cleanly with step demonstration cutaways.',
  },
  {
    value: 'silent_text_demo',
    label: 'Silent Visual + Text Steps',
    shortLabel: 'Silent Steps',
    description: 'Zero spoken dialogue — pure visual demonstration with crisp numbered text callouts.',
  },
];

export const LISTICLE_TIPS_DELIVERY_PRESETS: readonly string[] = [
  'Fast-Cut Numbered B-Roll',
  'Punchy Jump-Cut to Camera',
  'Text-Card Checklist Over Footage',
  'Saveable Visual Cheat Sheet',
];

export const LISTICLE_MODE_OPTIONS: readonly FormatModeSelectorOption[] = [
  {
    value: 'rapid_spoken_broll',
    label: 'Rapid Spoken + B-Roll',
    shortLabel: 'Rapid VO',
    description: 'Fast-paced voiceover countdown paired with fresh visual resets & numbered badges.',
  },
  {
    value: 'punchy_camera_list',
    label: 'Fast Camera Cutaway List',
    shortLabel: 'Camera List',
    description: 'Punchy camera delivery interrupted by crisp numbered B-roll/proof cutaways.',
  },
  {
    value: 'text_over_visuals',
    label: 'Music + Text Checklist',
    shortLabel: 'Text Checklist',
    description: 'Zero spoken dialogue — beat-synced visual checklist with numbered on-screen cards.',
  },
];

export const FORMAT_ADAPT_REGISTRY: Record<VideoRadarFormatId, FormatAdaptProfile> = {
  // LOCKED SPRINT B CONTRACT — DO NOT ALTER LABELS, PRESETS, OR DELIVERABLE TYPE
  talking_head: {
    id: 'talking_head',
    displayLabel: 'Talking Head',
    shortLabel: 'Talking Head',
    deliverableType: 'spoken_script',
    defaultProductionFormat: 'talking_head',
    defaultAgentFormat: 'talking_head',
    ctaVerb: 'Adapt Script',
    settingsFormatSummary: 'Talking Head + B-Roll',
    primaryField: {
      label: 'What is your video about?',
      placeholder: 'e.g., Why packing 1 lens beats carrying 3 on solo travel shoots...',
      helperChipsStrategy: 'talking_head_topic',
    },
    secondaryField: {
      label: 'Your real proof or story detail (optional)',
      placeholder: 'e.g., My 12-day Kyoto shoot on a single 35mm lens...',
      optional: true,
    },
    deliveryPresets: TALKING_HEAD_DELIVERY_PRESETS,
  },

  // SPRINT C1 COMPLETE VERTICAL SLICE
  cinematic_broll: {
    id: 'cinematic_broll',
    displayLabel: 'Cinematic B-Roll',
    shortLabel: 'Cinematic B-Roll',
    deliverableType: 'shot_list',
    defaultProductionFormat: 'cinematic_visual',
    defaultAgentFormat: 'cinematic_shot_list',
    ctaVerb: 'Build Shot List',
    settingsFormatSummary: 'Cinematic Shot List',
    primaryField: {
      label: 'What are you filming & where?',
      placeholder: 'e.g., Solo sunrise espresso pour in a misty Kyoto alley on 35mm...',
      helperChipsStrategy: 'cinematic_scene_location',
    },
    secondaryField: {
      label: 'Mood, feeling, or story beat (optional)',
      placeholder: 'e.g., Quiet discipline before the city wakes up, warm tungsten into blue hour...',
      optional: true,
    },
    modeSelector: {
      id: 'audioMode',
      label: 'Audio style',
      defaultValue: 'music_sfx',
      options: CINEMATIC_AUDIO_MODE_OPTIONS,
    },
    deliveryPresets: CINEMATIC_BROLL_DELIVERY_PRESETS,
  },

  // SPRINT C2 DEEP FORMAT PACK 1 — VOICEOVER + B-ROLL
  voiceover_broll: {
    id: 'voiceover_broll',
    displayLabel: 'Voiceover + B-Roll',
    shortLabel: 'Voiceover + B-Roll',
    deliverableType: 'hybrid_storyboard',
    defaultProductionFormat: 'voiceover_broll',
    defaultAgentFormat: 'voiceover_broll',
    ctaVerb: 'Build VO + B-Roll',
    settingsFormatSummary: 'VO + B-Roll Storyboard',
    primaryField: {
      label: 'What are you reflecting on or teaching in the voiceover?',
      placeholder: 'e.g. Why building discipline quietly at 4 AM beats announcing your goals',
      helperChipsStrategy: 'voiceover_story',
    },
    secondaryField: {
      label: 'What physical activity or process are you filming underneath? (optional)',
      placeholder: 'e.g. Brewing coffee, lacing up shoes, walking in the dark before work',
      optional: true,
    },
    modeSelector: {
      id: 'voTone',
      label: 'Voiceover tone',
      defaultValue: 'raw_reflection',
      options: VOICEOVER_TONE_MODE_OPTIONS,
    },
    deliveryPresets: VOICEOVER_BROLL_DELIVERY_PRESETS,
  },

  // SPRINT C3 DEEP FORMAT PACK 2 — STORYTELLING / MINI-DOC
  storytelling_minidoc: {
    id: 'storytelling_minidoc',
    displayLabel: 'Storytelling / Mini-Doc',
    shortLabel: 'Storytelling',
    deliverableType: 'hybrid_storyboard',
    defaultProductionFormat: 'voiceover_broll',
    defaultAgentFormat: 'voiceover_broll',
    ctaVerb: 'Build Storyboard',
    settingsFormatSummary: 'Mini-Doc Storyboard',
    primaryField: {
      label: 'What is the story, turning point, or case study?',
      placeholder: 'e.g. How working 10-hour shifts forced me to build a real content system',
      helperChipsStrategy: 'voiceover_story',
    },
    secondaryField: {
      label: 'Key plot twist, proof, or lesson learned (optional)',
      placeholder: 'e.g. Almost quit in month 2 until one raw video hit 90K views',
      optional: true,
    },
    modeSelector: {
      id: 'storyMode',
      label: 'Storytelling style',
      defaultValue: 'narrated_minidoc',
      options: STORYTELLING_MODE_OPTIONS,
    },
    deliveryPresets: STORYTELLING_MINIDOC_DELIVERY_PRESETS,
  },

  // SPRINT C3 DEEP FORMAT PACK 2 — TUTORIAL / BREAKDOWN
  tutorial_breakdown: {
    id: 'tutorial_breakdown',
    displayLabel: 'Tutorial / Breakdown',
    shortLabel: 'Tutorial',
    deliverableType: 'hybrid_storyboard',
    defaultProductionFormat: 'voiceover_broll',
    defaultAgentFormat: 'voiceover_broll',
    ctaVerb: 'Build Tutorial',
    settingsFormatSummary: 'Tutorial Walkthrough',
    primaryField: {
      label: 'What exact skill, workflow, or setting are you teaching?',
      placeholder: 'e.g. My 6-setting DaVinci night color grade in under 60 seconds',
      helperChipsStrategy: 'tutorial_topic',
    },
    secondaryField: {
      label: 'Exact steps, values, or common mistake to avoid (optional)',
      placeholder: 'e.g. Contrast, Temp, Lift, Shadows, Light, Radius — skip heavy LUTs',
      optional: true,
    },
    modeSelector: {
      id: 'tutorialMode',
      label: 'Tutorial style',
      defaultValue: 'step_by_step_vo',
      options: TUTORIAL_MODE_OPTIONS,
    },
    deliveryPresets: TUTORIAL_BREAKDOWN_DELIVERY_PRESETS,
  },

  // SPRINT C2 DEEP FORMAT PACK 1 — POV / DAY IN THE LIFE
  pov_day_in_life: {
    id: 'pov_day_in_life',
    displayLabel: 'POV / Day in the Life',
    shortLabel: 'POV / DITL',
    deliverableType: 'shot_list',
    defaultProductionFormat: 'text_over_broll',
    defaultAgentFormat: 'cinematic_shot_list',
    ctaVerb: 'Build POV Storyboard',
    settingsFormatSummary: 'POV Storyboard',
    primaryField: {
      label: 'What day, routine, or POV moment are you documenting?',
      placeholder: 'e.g. Working a 10-hour shift then still filming and studying after work',
      helperChipsStrategy: 'pov_moment',
    },
    secondaryField: {
      label: 'Honest tension, goal, or takeaway of this day (optional)',
      placeholder: 'e.g. Tired, unglamorous, no excuses — stacking quiet reps anyway',
      optional: true,
    },
    modeSelector: {
      id: 'povStyle',
      label: 'POV style',
      defaultValue: 'asmr_text',
      options: POV_STYLE_MODE_OPTIONS,
    },
    deliveryPresets: POV_DAY_IN_LIFE_DELIVERY_PRESETS,
  },

  split_screen_comparison: {
    id: 'split_screen_comparison',
    displayLabel: 'Split Screen / Comparison',
    shortLabel: 'Split Screen',
    deliverableType: 'hybrid_storyboard',
    defaultProductionFormat: 'hybrid',
    defaultAgentFormat: 'hybrid',
    ctaVerb: 'Adapt Script',
    settingsFormatSummary: 'Split-Screen Comparison',
    primaryField: {
      label: 'What two options, methods, or setups are you comparing side-by-side?',
      placeholder: 'e.g., $200 prime lens vs $2,000 zoom in harsh afternoon light...',
      helperChipsStrategy: 'comparison_angle',
    },
    secondaryField: {
      label: 'The surprising winner or clear takeaway (optional)',
      placeholder: 'e.g., The cheaper lens won once we added negative fill...',
      optional: true,
    },
    deliveryPresets: [
      'Split Screen A vs B + VO',
      'Talking Head + Side-by-Side Cutaways',
      'Visual Comparison + Text Callouts',
      'Green Screen Reaction + Clips',
    ],
  },

  street_interview: {
    id: 'street_interview',
    displayLabel: 'Street Interview / Podcast',
    shortLabel: 'Interview',
    deliverableType: 'dual_role_script',
    defaultProductionFormat: 'talking_head',
    defaultAgentFormat: 'talking_head',
    ctaVerb: 'Adapt Script',
    settingsFormatSummary: 'Interview / Q&A',
    primaryField: {
      label: 'What bold question or debate are you putting in front of guests?',
      placeholder: 'e.g., Asking working filmmakers the biggest gear purchase they regret...',
      helperChipsStrategy: 'interview_question',
    },
    secondaryField: {
      label: 'Follow-up twist or strongest counterpoint to probe (optional)',
      placeholder: 'e.g., Ask them what they would shoot on if starting with $500 today...',
      optional: true,
    },
    deliveryPresets: [
      'Street Vox Pop (Clip-On Mic)',
      '2-Cam Podcast Clip',
      'Creator Q&A Rapid Fire',
      'Seated Interview + Cutaways',
    ],
  },

  // SPRINT C3 DEEP FORMAT PACK 2 — LISTICLE / RAPID TIPS
  listicle_tips: {
    id: 'listicle_tips',
    displayLabel: 'Listicle / Rapid Tips',
    shortLabel: 'Listicle / Tips',
    deliverableType: 'hybrid_storyboard',
    defaultProductionFormat: 'voiceover_broll',
    defaultAgentFormat: 'voiceover_broll',
    ctaVerb: 'Build Listicle',
    settingsFormatSummary: 'Rapid Listicle Sheet',
    primaryField: {
      label: 'What are your tips, mistakes, or rules about?',
      placeholder: 'e.g. 3 night-filming mistakes making your footage look muddy',
      helperChipsStrategy: 'listicle_topic',
    },
    secondaryField: {
      label: 'Specific items to include (optional)',
      placeholder: 'e.g. 1. Wrong shutter speed, 2. Crushing blacks, 3. Skipping practicals',
      optional: true,
    },
    modeSelector: {
      id: 'listMode',
      label: 'Listicle style',
      defaultValue: 'rapid_spoken_broll',
      options: LISTICLE_MODE_OPTIONS,
    },
    deliveryPresets: LISTICLE_TIPS_DELIVERY_PRESETS,
  },

  skit_character: {
    id: 'skit_character',
    displayLabel: 'Skit / Character Acting',
    shortLabel: 'Skit / Character',
    deliverableType: 'dual_role_script',
    defaultProductionFormat: 'talking_head',
    defaultAgentFormat: 'talking_head',
    ctaVerb: 'Adapt Script',
    settingsFormatSummary: 'Character Skit',
    primaryField: {
      label: 'What relatable niche tension or two-character scenario are you acting out?',
      placeholder: 'e.g., Client asking for "just one tiny revision" vs exhausted editor...',
      helperChipsStrategy: 'skit_premise',
    },
    secondaryField: {
      label: 'The punchline or escalation beat at the end (optional)',
      placeholder: 'e.g., Client ends up picking Version 1 anyway...',
      optional: true,
    },
    deliveryPresets: [
      '2-Role Shot / Reverse-Shot Skit',
      'Single-Actor Character Monologue',
      'Over-the-Shoulder Office Skit',
      'Deadpan Cutaway Sketch',
    ],
  },

  // SPRINT C2 DEEP FORMAT PACK 1 — BEFORE / AFTER TRANSFORMATION
  before_after: {
    id: 'before_after',
    displayLabel: 'Before / After Reveal',
    shortLabel: 'Before / After',
    deliverableType: 'shot_list',
    defaultProductionFormat: 'text_over_broll',
    defaultAgentFormat: 'cinematic_shot_list',
    ctaVerb: 'Build Transformation',
    settingsFormatSummary: 'Transformation Reveal',
    primaryField: {
      label: "What is the 'Before' state vs. the 'After' result?",
      placeholder: 'e.g. Flat grey S-Log clip -> warm moody night color grade in DaVinci',
      helperChipsStrategy: 'before_after_transformation',
    },
    secondaryField: {
      label: 'Key steps, tools, or timeframe behind the change (optional)',
      placeholder: 'e.g. 6-node contrast/lift/halftime grade + Black Mist 1/4 in 2 minutes',
      optional: true,
    },
    modeSelector: {
      id: 'revealMode',
      label: 'Reveal style',
      defaultValue: 'visual_reveal',
      options: BEFORE_AFTER_REVEAL_MODE_OPTIONS,
    },
    deliveryPresets: BEFORE_AFTER_DELIVERY_PRESETS,
  },
};

export const ALL_ADAPT_FORMAT_IDS: readonly VideoRadarFormatId[] = Object.keys(
  FORMAT_ADAPT_REGISTRY
) as VideoRadarFormatId[];

export function getFormatAdaptProfile(formatId?: string | null): FormatAdaptProfile {
  if (formatId && isVideoRadarFormatId(formatId)) {
    return FORMAT_ADAPT_REGISTRY[formatId];
  }
  return FORMAT_ADAPT_REGISTRY.talking_head;
}

export function normalizeCinematicAudioMode(raw?: unknown): CinematicAudioMode {
  const val = String(raw ?? '')
    .trim()
    .toLowerCase();
  if (val === 'minimal_text' || val === 'short_vo' || val === 'music_sfx') {
    return val;
  }
  return 'music_sfx';
}

export function normalizeVoiceoverToneMode(raw?: unknown): VoiceoverToneMode {
  const val = String(raw ?? '')
    .trim()
    .toLowerCase();
  if (val === 'tactical_essay' || val === 'story_narration' || val === 'raw_reflection') {
    return val;
  }
  return 'raw_reflection';
}

export function normalizeBeforeAfterRevealMode(raw?: unknown): BeforeAfterRevealMode {
  const val = String(raw ?? '')
    .trim()
    .toLowerCase();
  if (val === 'narrated_vo' || val === 'split_comparison' || val === 'visual_reveal') {
    return val;
  }
  return 'visual_reveal';
}

export function normalizePovStyleMode(raw?: unknown): PovStyleMode {
  const val = String(raw ?? '')
    .trim()
    .toLowerCase();
  if (val === 'candid_vo' || val === 'pov_action' || val === 'asmr_text') {
    return val;
  }
  return 'asmr_text';
}

export function normalizeStorytellingMode(raw?: unknown): StorytellingMode {
  const val = String(raw ?? '')
    .trim()
    .toLowerCase();
  if (val === 'direct_storytime' || val === 'case_study' || val === 'narrated_minidoc') {
    return val;
  }
  return 'narrated_minidoc';
}

export function normalizeTutorialMode(raw?: unknown): TutorialMode {
  const val = String(raw ?? '')
    .trim()
    .toLowerCase();
  if (val === 'camera_demo' || val === 'silent_text_demo' || val === 'step_by_step_vo') {
    return val;
  }
  return 'step_by_step_vo';
}

export function normalizeListicleMode(raw?: unknown): ListicleMode {
  const val = String(raw ?? '')
    .trim()
    .toLowerCase();
  if (val === 'punchy_camera_list' || val === 'text_over_visuals' || val === 'rapid_spoken_broll') {
    return val;
  }
  return 'rapid_spoken_broll';
}

/**
 * Dynamically resolves deliverableType taking mode selectors into account:
 * - `cinematic_broll`: always `'shot_list'`
 * - `voiceover_broll`: always `'hybrid_storyboard'`
 * - `before_after`: `'hybrid_storyboard'` for `narrated_vo`, `'shot_list'` for `visual_reveal` / `split_comparison`
 * - `pov_day_in_life`: `'hybrid_storyboard'` for `candid_vo`, `'shot_list'` for `asmr_text` / `pov_action`
 * - `storytelling_minidoc`: always `'hybrid_storyboard'`
 * - `tutorial_breakdown`: `'shot_list'` for `silent_text_demo`, `'hybrid_storyboard'` for `step_by_step_vo` / `camera_demo`
 * - `listicle_tips`: `'shot_list'` for `text_over_visuals`, `'hybrid_storyboard'` for `rapid_spoken_broll` / `punchy_camera_list`
 */
export function resolveFormatDeliverableType(
  formatId?: string | null,
  formatInputs?: ExpressFormatInputs | null
): FormatDeliverableType {
  const profile = getFormatAdaptProfile(formatId);
  if (profile.id === 'before_after') {
    return normalizeBeforeAfterRevealMode(formatInputs?.revealMode) === 'narrated_vo'
      ? 'hybrid_storyboard'
      : 'shot_list';
  }
  if (profile.id === 'pov_day_in_life') {
    return normalizePovStyleMode(formatInputs?.povStyle) === 'candid_vo'
      ? 'hybrid_storyboard'
      : 'shot_list';
  }
  if (profile.id === 'storytelling_minidoc') {
    return 'hybrid_storyboard';
  }
  if (profile.id === 'tutorial_breakdown') {
    return normalizeTutorialMode(formatInputs?.tutorialMode) === 'silent_text_demo'
      ? 'shot_list'
      : 'hybrid_storyboard';
  }
  if (profile.id === 'listicle_tips') {
    return normalizeListicleMode(formatInputs?.listMode) === 'text_over_visuals'
      ? 'shot_list'
      : 'hybrid_storyboard';
  }
  return profile.deliverableType;
}

export function isShotListFormatId(
  formatId?: string | null,
  formatInputs?: ExpressFormatInputs | null
): boolean {
  return resolveFormatDeliverableType(formatId, formatInputs) === 'shot_list';
}

export function isSilentShotListMode(
  formatId?: string | null,
  formatInputs?: ExpressFormatInputs | null
): boolean {
  if (formatId === 'cinematic_broll') {
    return normalizeCinematicAudioMode(formatInputs?.audioMode) !== 'short_vo';
  }
  if (formatId === 'before_after') {
    return normalizeBeforeAfterRevealMode(formatInputs?.revealMode) !== 'narrated_vo';
  }
  if (formatId === 'pov_day_in_life') {
    return normalizePovStyleMode(formatInputs?.povStyle) !== 'candid_vo';
  }
  if (formatId === 'tutorial_breakdown') {
    return normalizeTutorialMode(formatInputs?.tutorialMode) === 'silent_text_demo';
  }
  if (formatId === 'listicle_tips') {
    return normalizeListicleMode(formatInputs?.listMode) === 'text_over_visuals';
  }
  return false;
}

export function isDeepVisualAdaptFormatId(formatId?: string | null): boolean {
  return (
    formatId === 'cinematic_broll' ||
    formatId === 'voiceover_broll' ||
    formatId === 'before_after' ||
    formatId === 'pov_day_in_life' ||
    formatId === 'storytelling_minidoc' ||
    formatId === 'tutorial_breakdown' ||
    formatId === 'listicle_tips'
  );
}

export function getCinematicAudioModeLabel(mode?: CinematicAudioMode | string | null): string {
  const normalized = normalizeCinematicAudioMode(mode);
  const found = CINEMATIC_AUDIO_MODE_OPTIONS.find((opt) => opt.value === normalized);
  return found ? found.shortLabel : 'Music + SFX';
}

export function getFormatModeOptionLabel(
  formatId?: string | null,
  modeValue?: string | null
): string {
  const profile = getFormatAdaptProfile(formatId);
  const selector = profile.modeSelector;
  if (!selector) return '';
  const cleanVal = String(modeValue || selector.defaultValue).trim().toLowerCase();
  const found = selector.options.find((opt) => opt.value === cleanVal);
  return found ? found.shortLabel : selector.options[0]?.shortLabel || '';
}

type ResolvableReelLike =
  | (Partial<GlobalReelItem> & {
      aiBreakdown?: unknown;
      videoFormat?: string | null;
      audioTitle?: string | null;
      audioIsOriginal?: boolean | null;
      creatorHandle?: string;
    })
  | BriefReferenceReelInput
  | null
  | undefined;

const VISUAL_ONLY_HINT_RE =
  /\b(b-?roll|cinematic|montage|aesthetic|visual\s+only|no\s+talking|silent\s+film|timelapse|hyperlapse|slow[\s-]?mo|color\s*grad|lut\b|35mm|shot\s+on|fpv|drone|ambience|sound\s+design|bts\b|behind\s+the\s+scenes)\b/i;

/**
 * Resolves the canonical 11-format adaptation ID for a reference reel with strict precedence:
 * 1. `ai_breakdown.detectedFormat` (when valid v2/v3 breakdown, including legacy Sprint A mapping)
 * 2. `reel.video_format` / `reel.videoFormat` (when valid & not `'unclassified'`)
 * 3. `classifyReelVideoFormat(reel).primaryFormat` (when not `'unclassified'`)
 * 4. Safe fallback: `'talking_head'` ONLY when spoken transcript >= 25 words and not visual-only;
 *    `'cinematic_broll'` when visual/music-only with < 15 spoken words.
 */
export function resolveReelAdaptFormatId(reel: ResolvableReelLike): VideoRadarFormatId {
  if (!reel || typeof reel !== 'object') {
    return 'talking_head';
  }

  const rec = reel as Record<string, unknown>;
  const rawBreakdown = rec.ai_breakdown ?? rec.aiBreakdown;
  const normalizedBd = normalizeReelAiBreakdown(rawBreakdown);
  const bdVersion = Number(normalizedBd?.analysisVersion ?? 0);

  // 1. Valid v2/v3 ai_breakdown.detectedFormat takes top precedence
  if (
    normalizedBd &&
    bdVersion >= 2 &&
    normalizedBd.detectedFormat &&
    isVideoRadarFormatId(normalizedBd.detectedFormat)
  ) {
    return normalizedBd.detectedFormat;
  }

  // 2. Stored reel.video_format / videoFormat (if not 'unclassified')
  const storedFormat = String(rec.video_format ?? rec.videoFormat ?? '')
    .trim()
    .toLowerCase();
  if (storedFormat && storedFormat !== 'unclassified' && isVideoRadarFormatId(storedFormat)) {
    return storedFormat;
  }

  // 3. Deterministic heuristic classifier from VideoRadar
  const transcriptText = String(rec.transcript ?? '').trim();
  const captionText = String(rec.caption ?? '').trim();
  const titleText = String(rec.title ?? '').trim();
  const audioTitle = String(rec.audio_title ?? rec.audioTitle ?? '').trim();
  const audioIsOriginal =
    typeof rec.audio_is_original === 'boolean'
      ? rec.audio_is_original
      : typeof rec.audioIsOriginal === 'boolean'
        ? rec.audioIsOriginal
        : null;
  const nicheTags = Array.isArray(rec.niche_tags)
    ? (rec.niche_tags as string[])
    : Array.isArray(rec.vaultTags)
      ? (rec.vaultTags as string[])
      : null;

  const heuristic = classifyReelVideoFormat({
    title: titleText || null,
    caption: captionText || null,
    transcript: transcriptText || null,
    search_tags: nicheTags,
    ai_breakdown: (rawBreakdown as Record<string, unknown> | null) ?? null,
    audio_title: audioTitle || null,
    audio_is_original: audioIsOriginal,
  });
  if (heuristic.primaryFormat !== 'unclassified' && isVideoRadarFormatId(heuristic.primaryFormat)) {
    return heuristic.primaryFormat;
  }

  // 4. Safe fallback based on spoken transcript density & visual/music cues
  const transcriptWords = transcriptText ? transcriptText.split(/\s+/).filter(Boolean).length : 0;
  const visualContext = `${titleText} ${captionText} ${audioTitle}`;
  const looksVisualOrMusicOnly =
    VISUAL_ONLY_HINT_RE.test(visualContext) ||
    (audioIsOriginal === false && transcriptWords < 15) ||
    (Boolean(audioTitle) && !/\boriginal\s+audio\b/i.test(audioTitle) && transcriptWords < 15);

  if (transcriptWords < 15 && (looksVisualOrMusicOnly || transcriptWords === 0)) {
    return 'cinematic_broll';
  }
  if (transcriptWords >= 25 && !VISUAL_ONLY_HINT_RE.test(titleText)) {
    return 'talking_head';
  }
  return transcriptWords < 15 ? 'cinematic_broll' : 'talking_head';
}

function clampSceneChip(text: string, maxChars = 54): string {
  const cleaned = text.replace(/\+/g, 'and').replace(/\s+/g, ' ').trim();
  if (cleaned.length <= maxChars) return cleaned;
  const sliced = cleaned.slice(0, maxChars - 1);
  const lastSpace = sliced.lastIndexOf(' ');
  return (lastSpace > 18 ? sliced.slice(0, lastSpace) : sliced).trim();
}

/**
 * Generates 3 visual-scene & location helper chips (zero "+", <= 55 chars)
 * tailored to the creator's DNA pillars for `cinematic_broll` Shot List intake.
 */
export function buildCinematicScenePlaceholderChips(
  pillars: string[],
  _referenceReel?: BriefReferenceReelInput | null
): string[] {
  const cleanPillars = pillars
    .map((p) => String(p || '').replace(/\+/g, '').replace(/\s+/g, ' ').trim())
    .filter((p) => p.length >= 2);

  if (cleanPillars.length === 0) {
    return [
      'Golden hour street walk with slow detail cuts',
      'Quiet morning desk ritual in warm window light',
      'Late night city motion montage with macro details',
    ];
  }

  const p1 = cleanPillars[0];
  const p2 = cleanPillars[1 % cleanPillars.length];
  const p3 = cleanPillars[2 % cleanPillars.length];

  const templates = [
    `Golden hour ${p1} sequence in natural light`,
    `Moody close-up ${p2} detail montage on location`,
    `Blue hour ${p3} walk-through with kinetic cuts`,
  ];

  return templates.map((t) => clampSceneChip(t, 54));
}

/**
 * Generates 3 DNA-pillar-aware helper chips (zero "+", <= 55 chars) tailored to each
 * deep format's intake question (`cinematic_broll`, `voiceover_broll`, `before_after`, `pov_day_in_life`).
 */
export function buildFormatPlaceholderChips(
  formatId: VideoRadarFormatId,
  pillars: string[],
  _referenceReel?: BriefReferenceReelInput | null
): string[] {
  const cleanPillars = pillars
    .map((p) => String(p || '').replace(/\+/g, '').replace(/\s+/g, ' ').trim())
    .filter((p) => p.length >= 2);

  if (formatId === 'cinematic_broll') {
    return buildCinematicScenePlaceholderChips(cleanPillars, _referenceReel);
  }

  const p1 = cleanPillars[0] || '';
  const p2 = cleanPillars[1 % Math.max(1, cleanPillars.length)] || p1;
  const p3 = cleanPillars[2 % Math.max(1, cleanPillars.length)] || p1;

  if (formatId === 'voiceover_broll') {
    if (!p1) {
      return [
        'Why quiet consistency beats loud announcements',
        'What nobody tells you about mastering a craft',
        'How one daily habit rebuilt my creative focus',
      ];
    }
    return [
      `Why quiet reps in ${p1} beat waiting for hype`,
      `What nobody admits about learning ${p2} solo`,
      `How simplifying my ${p3} routine changed everything`,
    ].map((t) => clampSceneChip(t, 54));
  }

  if (formatId === 'before_after') {
    if (!p1) {
      return [
        'Flat raw footage transformed into moody film look',
        'Cluttered desk corner turned into clean studio set',
        'Day 1 rough draft vs final polished result',
      ];
    }
    return [
      `Raw ${p1} starting point vs finished polished result`,
      `Plain ${p2} setup transformed with 1 key shift`,
      `Before and after upgrading my ${p3} workflow`,
    ].map((t) => clampSceneChip(t, 54));
  }

  if (formatId === 'pov_day_in_life') {
    if (!p1) {
      return [
        'Quiet early routine before a full workday starts',
        'Late-night solo work session after a long shift',
        'Full prep-to-finish POV of building something real',
      ];
    }
    return [
      `Early morning ${p1} session before the city wakes`,
      `Real unglamorous day building my ${p2} craft`,
      `After-hours ${p3} reps when energy is low`,
    ].map((t) => clampSceneChip(t, 54));
  }

  if (formatId === 'storytelling_minidoc') {
    if (!p1) {
      return [
        'The setback that forced me to rebuild my system',
        'How one honest project changed my whole direction',
        'Almost quit until one late-night breakthrough',
      ];
    }
    return [
      `How a failed ${p1} attempt changed everything`,
      `The turning point behind my ${p2} breakthrough`,
      `Why I almost quit ${p3} before it finally clicked`,
    ].map((t) => clampSceneChip(t, 54));
  }

  if (formatId === 'tutorial_breakdown') {
    if (!p1) {
      return [
        'My 4-step workflow to get clean results fast',
        'Exact settings I use every single time on set',
        'How to fix the most common beginner error fast',
      ];
    }
    return [
      `Exact 4-step ${p1} workflow in under 60 seconds`,
      `My go-to ${p2} settings for clean results fast`,
      `How to fix muddy ${p3} output in three steps`,
    ].map((t) => clampSceneChip(t, 54));
  }

  if (formatId === 'listicle_tips') {
    if (!p1) {
      return [
        '3 quiet mistakes ruining your results right now',
        '4 non-negotiable rules I follow on every project',
        '3 simple upgrades that make an instant difference',
      ];
    }
    return [
      `3 ${p1} mistakes ruining your results right now`,
      `4 ${p2} rules I follow on every single project`,
      `3 quick ${p3} swaps for an instant quality jump`,
    ].map((t) => clampSceneChip(t, 54));
  }

  return buildCinematicScenePlaceholderChips(cleanPillars, _referenceReel);
}

export function getAdaptFormatBadgeLabel(formatId?: string | null): string {
  const id: VideoRadarFormatId =
    formatId && isVideoRadarFormatId(formatId) ? formatId : 'talking_head';
  return VIDEO_RADAR_FORMAT_BY_ID[id]?.label || FORMAT_ADAPT_REGISTRY[id].displayLabel;
}
