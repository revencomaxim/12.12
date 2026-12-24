import { translateFromActiveLanguage } from '../i18n/activeUiLanguageStore.ts';
import { translateNicheFromActiveLanguage } from '../i18n/nicheLabels.ts';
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
  ComparisonMode,
  ExpressFormatInputs,
  InterviewMode,
  ListicleMode,
  PovStyleMode,
  SkitMode,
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
  | 'listMode'
  | 'comparisonMode'
  | 'interviewMode'
  | 'skitMode';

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

export const SPLIT_SCREEN_COMPARISON_DELIVERY_PRESETS: readonly string[] = [
  'Top / Bottom Split Screen',
  'Left / Right A-vs-B Comparison',
  'Green-Screen Reaction Overlay',
  'Silent Text-Labeled Side-by-Side',
];

export const COMPARISON_MODE_OPTIONS: readonly FormatModeSelectorOption[] = [
  {
    value: 'side_by_side_vs',
    label: 'Side-by-Side (X vs Y)',
    shortLabel: 'Side-by-Side',
    description: 'Split-screen A-vs-B contrast with tight spoken verdict and side-by-side badges.',
  },
  {
    value: 'green_screen_reaction',
    label: 'Green-Screen Reaction',
    shortLabel: 'Green-Screen',
    description: 'Creator inset reacting with sharp commentary over reference footage or live clips.',
  },
  {
    value: 'silent_visual_vs',
    label: 'Silent Visual Split + Text',
    shortLabel: 'Silent Split',
    description: 'Zero spoken dialogue — pure side-by-side proof with crisp comparative labels.',
  },
];

export const STREET_INTERVIEW_DELIVERY_PRESETS: readonly string[] = [
  'Public Street Mic Rapid-Fire',
  '2-Person Walk & Talk Mic\'d',
  'Over-the-Shoulder 2-Cam Podcast',
  'Single-Mic Handheld Q&A',
];

export const INTERVIEW_MODE_OPTIONS: readonly FormatModeSelectorOption[] = [
  {
    value: 'street_rapid_fire',
    label: 'Street Rapid-Fire',
    shortLabel: 'Street Q&A',
    description: 'Polarizing cold-open street question with quick mic passes and punchy reactions.',
  },
  {
    value: 'two_person_convo',
    label: '2-Person Mic\'d Convo',
    shortLabel: '2-Person Convo',
    description: 'Candid two-speaker dialogue with back-and-forth follow-up probes and pushback.',
  },
  {
    value: 'podcast_clip',
    label: 'Podcast / Sit-Down Clip',
    shortLabel: 'Podcast Clip',
    description: 'High-tension two-cam sit-down clip opening mid-debate with crisp speaker cuts.',
  },
];

export const SKIT_CHARACTER_DELIVERY_PRESETS: readonly string[] = [
  'Solo 2-Role Opposite Eyelines',
  'Single-Character Direct POV',
  '2-Person Rapid Back-and-Forth',
  'Escalating Rule-of-3 Comedy Sketch',
];

export const SKIT_MODE_OPTIONS: readonly FormatModeSelectorOption[] = [
  {
    value: 'solo_two_roles',
    label: 'Solo Creator (2 Roles)',
    shortLabel: 'Solo 2-Role',
    description: 'One creator playing both characters using opposite eyelines and instant prop cues.',
  },
  {
    value: 'pov_character_rant',
    label: 'Single Character POV',
    shortLabel: 'Character POV',
    description: 'One distinct character speaking straight to camera with escalating comedic beats.',
  },
  {
    value: 'duo_dialogue',
    label: '2-Person Sketch',
    shortLabel: '2-Person Skit',
    description: 'Two actors trading rapid-fire lines with clean shot/reverse-shot punchline timing.',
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
      placeholder: 'e.g. Quiet discipline at 4 AM...',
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

  // SPRINT C4 FINAL FORMAT PACK 3 — SPLIT SCREEN / COMPARISON
  split_screen_comparison: {
    id: 'split_screen_comparison',
    displayLabel: 'Split Screen / Comparison',
    shortLabel: 'Split Screen',
    deliverableType: 'hybrid_storyboard',
    defaultProductionFormat: 'hybrid',
    defaultAgentFormat: 'hybrid',
    ctaVerb: 'Build Comparison',
    settingsFormatSummary: 'Split-Screen / Reaction Sheet',
    primaryField: {
      label: 'What two things are you comparing (or reacting to)?',
      placeholder: 'e.g. €0 daylight window setup vs €150 studio key light at dusk',
      helperChipsStrategy: 'comparison_angle',
    },
    secondaryField: {
      label: 'The surprising winner or clear takeaway (optional)',
      placeholder: 'e.g. Zero-budget window light beats the rig once you add negative fill',
      optional: true,
    },
    modeSelector: {
      id: 'comparisonMode',
      label: 'Comparison style',
      defaultValue: 'side_by_side_vs',
      options: COMPARISON_MODE_OPTIONS,
    },
    deliveryPresets: SPLIT_SCREEN_COMPARISON_DELIVERY_PRESETS,
  },

  // SPRINT C4 FINAL FORMAT PACK 3 — STREET INTERVIEW / PODCAST
  street_interview: {
    id: 'street_interview',
    displayLabel: 'Street Interview / Podcast',
    shortLabel: 'Interview',
    deliverableType: 'dual_role_script',
    defaultProductionFormat: 'hybrid',
    defaultAgentFormat: 'hybrid',
    ctaVerb: 'Build Interview Guide',
    settingsFormatSummary: 'Interview / Conversation Sheet',
    primaryField: {
      label: 'What bold question or debate are you putting in front of guests?',
      placeholder: 'e.g. Asking street photographers which expensive lens they regret buying most',
      helperChipsStrategy: 'interview_question',
    },
    secondaryField: {
      label: 'Guest vibe, setting, or follow-up twist (optional)',
      placeholder: 'e.g. Ask what single kit they would pick starting with €500 today',
      optional: true,
    },
    modeSelector: {
      id: 'interviewMode',
      label: 'Interview style',
      defaultValue: 'street_rapid_fire',
      options: INTERVIEW_MODE_OPTIONS,
    },
    deliveryPresets: STREET_INTERVIEW_DELIVERY_PRESETS,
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

  // SPRINT C4 FINAL FORMAT PACK 3 — SKIT / CHARACTER ACTING
  skit_character: {
    id: 'skit_character',
    displayLabel: 'Skit / Character Acting',
    shortLabel: 'Skit / Character',
    deliverableType: 'dual_role_script',
    defaultProductionFormat: 'hybrid',
    defaultAgentFormat: 'hybrid',
    ctaVerb: 'Build Skit Script',
    settingsFormatSummary: 'Multi-Role Skit Script',
    primaryField: {
      label: 'What relatable niche tension or two-character scenario are you acting out?',
      placeholder: 'e.g. Client asking for "one tiny quick edit" vs sleep-deprived editor at 11pm',
      helperChipsStrategy: 'skit_premise',
    },
    secondaryField: {
      label: 'The two roles or punchline twist at the end (optional)',
      placeholder: 'e.g. CLIENT vs EDITOR — client ends up picking Version 1 anyway',
      optional: true,
    },
    modeSelector: {
      id: 'skitMode',
      label: 'Skit setup',
      defaultValue: 'solo_two_roles',
      options: SKIT_MODE_OPTIONS,
    },
    deliveryPresets: SKIT_CHARACTER_DELIVERY_PRESETS,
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

const DELIVERY_PRESET_KEY_BY_LOWER: Record<string, string> = (() => {
  const map: Record<string, string> = {};
  for (const [fmtId, profile] of Object.entries(FORMAT_ADAPT_REGISTRY)) {
    profile.deliveryPresets.forEach((preset, idx) => {
      const k = preset.trim().toLowerCase();
      if (!map[k]) map[k] = `studio:adaptFormats.${fmtId}.deliveryPresets.${idx}`;
    });
  }
  return map;
})();

export function localizeFormatDeliveryPreset(preset: string): string {
  const clean = String(preset || '').trim();
  if (!clean) return '';
  const key = DELIVERY_PRESET_KEY_BY_LOWER[clean.toLowerCase()];
  return key ? translateFromActiveLanguage(key, undefined, clean) : clean;
}

export function getLocalizedFormatAdaptProfile(formatId?: string | null): FormatAdaptProfile {
  const base = getFormatAdaptProfile(formatId);
  const id = base.id;
  const tr = (subKey: string, fallback: string) =>
    translateFromActiveLanguage(`studio:adaptFormats.${id}.${subKey}`, undefined, fallback);

  return {
    ...base,
    displayLabel: tr('displayLabel', base.displayLabel),
    shortLabel: tr('shortLabel', base.shortLabel),
    ctaVerb: tr('ctaVerb', base.ctaVerb),
    settingsFormatSummary: tr('settingsFormatSummary', base.settingsFormatSummary),
    primaryField: {
      ...base.primaryField,
      label: tr('primaryField.label', base.primaryField.label),
      placeholder: tr('primaryField.placeholder', base.primaryField.placeholder),
    },
    secondaryField: {
      ...base.secondaryField,
      label: tr('secondaryField.label', base.secondaryField.label),
      placeholder: tr('secondaryField.placeholder', base.secondaryField.placeholder),
    },
    modeSelector: base.modeSelector
      ? {
          ...base.modeSelector,
          label: tr('modeSelector.label', base.modeSelector.label),
          options: base.modeSelector.options.map((opt) => ({
            ...opt,
            label: tr(`modeSelector.options.${opt.value}.label`, opt.label),
            shortLabel: tr(`modeSelector.options.${opt.value}.shortLabel`, opt.shortLabel),
            description: tr(`modeSelector.options.${opt.value}.description`, opt.description),
          })),
        }
      : undefined,
    deliveryPresets: base.deliveryPresets.map((preset, idx) =>
      tr(`deliveryPresets.${idx}`, preset)
    ),
  };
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

export function normalizeComparisonMode(raw?: unknown): ComparisonMode {
  const val = String(raw ?? '')
    .trim()
    .toLowerCase();
  if (val === 'green_screen_reaction' || val === 'silent_visual_vs' || val === 'side_by_side_vs') {
    return val;
  }
  return 'side_by_side_vs';
}

export function normalizeInterviewMode(raw?: unknown): InterviewMode {
  const val = String(raw ?? '')
    .trim()
    .toLowerCase();
  if (val === 'two_person_convo' || val === 'podcast_clip' || val === 'street_rapid_fire') {
    return val;
  }
  return 'street_rapid_fire';
}

export function normalizeSkitMode(raw?: unknown): SkitMode {
  const val = String(raw ?? '')
    .trim()
    .toLowerCase();
  if (val === 'pov_character_rant' || val === 'duo_dialogue' || val === 'solo_two_roles') {
    return val;
  }
  return 'solo_two_roles';
}

/**
 * Dynamically resolves deliverableType taking mode selectors into account across all 11 formats:
 * - `talking_head`: `'spoken_script'`
 * - `cinematic_broll`: `'shot_list'`
 * - `voiceover_broll`: `'hybrid_storyboard'`
 * - `before_after`: `'hybrid_storyboard'` for `narrated_vo`, `'shot_list'` for `visual_reveal` / `split_comparison`
 * - `pov_day_in_life`: `'hybrid_storyboard'` for `candid_vo`, `'shot_list'` for `asmr_text` / `pov_action`
 * - `storytelling_minidoc`: `'hybrid_storyboard'`
 * - `tutorial_breakdown`: `'shot_list'` for `silent_text_demo`, `'hybrid_storyboard'` for `step_by_step_vo` / `camera_demo`
 * - `listicle_tips`: `'shot_list'` for `text_over_visuals`, `'hybrid_storyboard'` for `rapid_spoken_broll` / `punchy_camera_list`
 * - `split_screen_comparison`: `'shot_list'` for `silent_visual_vs`, `'hybrid_storyboard'` for `side_by_side_vs` / `green_screen_reaction`
 * - `street_interview`: `'dual_role_script'`
 * - `skit_character`: `'hybrid_storyboard'` for `pov_character_rant`, `'dual_role_script'` for `solo_two_roles` / `duo_dialogue`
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
  if (profile.id === 'split_screen_comparison') {
    return normalizeComparisonMode(formatInputs?.comparisonMode) === 'silent_visual_vs'
      ? 'shot_list'
      : 'hybrid_storyboard';
  }
  if (profile.id === 'street_interview') {
    return 'dual_role_script';
  }
  if (profile.id === 'skit_character') {
    return normalizeSkitMode(formatInputs?.skitMode) === 'pov_character_rant'
      ? 'hybrid_storyboard'
      : 'dual_role_script';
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
  if (formatId === 'split_screen_comparison') {
    return normalizeComparisonMode(formatInputs?.comparisonMode) === 'silent_visual_vs';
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
    formatId === 'listicle_tips' ||
    formatId === 'split_screen_comparison' ||
    formatId === 'street_interview' ||
    formatId === 'skit_character'
  );
}

export function getCinematicAudioModeLabel(mode?: CinematicAudioMode | string | null): string {
  const normalized = normalizeCinematicAudioMode(mode);
  const found = CINEMATIC_AUDIO_MODE_OPTIONS.find((opt) => opt.value === normalized);
  const fallback = found ? found.shortLabel : 'Music + SFX';
  return translateFromActiveLanguage(
    `studio:adaptFormats.cinematic_broll.modeSelector.options.${normalized}.shortLabel`,
    undefined,
    fallback
  );
}

export function getFormatModeOptionLabel(
  formatId?: string | null,
  modeValue?: string | null
): string {
  const profile = getFormatAdaptProfile(formatId);
  const selector = profile.modeSelector;
  if (!selector) return '';
  const cleanVal = String(modeValue || selector.defaultValue).trim().toLowerCase();
  const found = selector.options.find((opt) => opt.value === cleanVal) || selector.options[0];
  if (!found) return '';
  return translateFromActiveLanguage(
    `studio:adaptFormats.${profile.id}.modeSelector.options.${found.value}.shortLabel`,
    undefined,
    found.shortLabel
  );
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
    .map((p) =>
      translateNicheFromActiveLanguage(
        String(p || '').replace(/\+/g, '').replace(/\s+/g, ' ').trim()
      )
    )
    .filter((p) => p.length >= 2);

  if (cleanPillars.length === 0) {
    return [
      translateFromActiveLanguage(
        'studio:formatChips.cinematic_broll.generic.0',
        undefined,
        'Golden hour street walk with slow detail cuts'
      ),
      translateFromActiveLanguage(
        'studio:formatChips.cinematic_broll.generic.1',
        undefined,
        'Quiet morning desk ritual in warm window light'
      ),
      translateFromActiveLanguage(
        'studio:formatChips.cinematic_broll.generic.2',
        undefined,
        'Late night city motion montage with macro details'
      ),
    ];
  }

  const p1 = cleanPillars[0];
  const p2 = cleanPillars[1 % cleanPillars.length];
  const p3 = cleanPillars[2 % cleanPillars.length];

  const templates = [
    translateFromActiveLanguage(
      'studio:formatChips.cinematic_broll.pillar.0',
      { p: p1 },
      `Golden hour ${p1} sequence in natural light`
    ),
    translateFromActiveLanguage(
      'studio:formatChips.cinematic_broll.pillar.1',
      { p: p2 },
      `Moody close-up ${p2} detail montage on location`
    ),
    translateFromActiveLanguage(
      'studio:formatChips.cinematic_broll.pillar.2',
      { p: p3 },
      `Blue hour ${p3} walk-through with kinetic cuts`
    ),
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
    .map((p) =>
      translateNicheFromActiveLanguage(
        String(p || '').replace(/\+/g, '').replace(/\s+/g, ' ').trim()
      )
    )
    .filter((p) => p.length >= 2);

  if (formatId === 'cinematic_broll') {
    return buildCinematicScenePlaceholderChips(cleanPillars, _referenceReel);
  }

  const p1 = cleanPillars[0] || '';
  const p2 = cleanPillars[1 % Math.max(1, cleanPillars.length)] || p1;
  const p3 = cleanPillars[2 % Math.max(1, cleanPillars.length)] || p1;

  const trChip = (
    fmt: string,
    kind: 'generic' | 'pillar',
    idx: number,
    fallback: string,
    pillar?: string
  ) =>
    translateFromActiveLanguage(
      `studio:formatChips.${fmt}.${kind}.${idx}`,
      pillar ? { p: pillar } : undefined,
      fallback
    );

  if (formatId === 'voiceover_broll') {
    if (!p1) {
      return [
        trChip(formatId, 'generic', 0, 'Why quiet consistency beats loud announcements'),
        trChip(formatId, 'generic', 1, 'What nobody tells you about mastering a craft'),
        trChip(formatId, 'generic', 2, 'How one daily habit rebuilt my creative focus'),
      ];
    }
    return [
      trChip(formatId, 'pillar', 0, `Why quiet reps in ${p1} beat waiting for hype`, p1),
      trChip(formatId, 'pillar', 1, `What nobody admits about learning ${p2} solo`, p2),
      trChip(formatId, 'pillar', 2, `How simplifying my ${p3} routine changed everything`, p3),
    ].map((t) => clampSceneChip(t, 54));
  }

  if (formatId === 'before_after') {
    if (!p1) {
      return [
        trChip(formatId, 'generic', 0, 'Flat raw footage transformed into moody film look'),
        trChip(formatId, 'generic', 1, 'Cluttered desk corner turned into clean studio set'),
        trChip(formatId, 'generic', 2, 'Day 1 rough draft vs final polished result'),
      ];
    }
    return [
      trChip(formatId, 'pillar', 0, `Raw ${p1} starting point vs finished polished result`, p1),
      trChip(formatId, 'pillar', 1, `Plain ${p2} setup transformed with 1 key shift`, p2),
      trChip(formatId, 'pillar', 2, `Before and after upgrading my ${p3} workflow`, p3),
    ].map((t) => clampSceneChip(t, 54));
  }

  if (formatId === 'pov_day_in_life') {
    if (!p1) {
      return [
        trChip(formatId, 'generic', 0, 'Quiet early routine before a full workday starts'),
        trChip(formatId, 'generic', 1, 'Late-night solo work session after a long shift'),
        trChip(formatId, 'generic', 2, 'Full prep-to-finish POV of building something real'),
      ];
    }
    return [
      trChip(formatId, 'pillar', 0, `Early morning ${p1} session before the city wakes`, p1),
      trChip(formatId, 'pillar', 1, `Real unglamorous day building my ${p2} craft`, p2),
      trChip(formatId, 'pillar', 2, `After-hours ${p3} reps when energy is low`, p3),
    ].map((t) => clampSceneChip(t, 54));
  }

  if (formatId === 'storytelling_minidoc') {
    if (!p1) {
      return [
        trChip(formatId, 'generic', 0, 'The setback that forced me to rebuild my system'),
        trChip(formatId, 'generic', 1, 'How one honest project changed my whole direction'),
        trChip(formatId, 'generic', 2, 'Almost quit until one late-night breakthrough'),
      ];
    }
    return [
      trChip(formatId, 'pillar', 0, `How a failed ${p1} attempt changed everything`, p1),
      trChip(formatId, 'pillar', 1, `The turning point behind my ${p2} breakthrough`, p2),
      trChip(formatId, 'pillar', 2, `Why I almost quit ${p3} before it finally clicked`, p3),
    ].map((t) => clampSceneChip(t, 54));
  }

  if (formatId === 'tutorial_breakdown') {
    if (!p1) {
      return [
        trChip(formatId, 'generic', 0, 'My 4-step workflow to get clean results fast'),
        trChip(formatId, 'generic', 1, 'Exact settings I use every single time on set'),
        trChip(formatId, 'generic', 2, 'How to fix the most common beginner error fast'),
      ];
    }
    return [
      trChip(formatId, 'pillar', 0, `Exact 4-step ${p1} workflow in under 60 seconds`, p1),
      trChip(formatId, 'pillar', 1, `My go-to ${p2} settings for clean results fast`, p2),
      trChip(formatId, 'pillar', 2, `How to fix muddy ${p3} output in three steps`, p3),
    ].map((t) => clampSceneChip(t, 54));
  }

  if (formatId === 'listicle_tips') {
    if (!p1) {
      return [
        trChip(formatId, 'generic', 0, '3 quiet mistakes ruining your results right now'),
        trChip(formatId, 'generic', 1, '4 non-negotiable rules I follow on every project'),
        trChip(formatId, 'generic', 2, '3 simple upgrades that make an instant difference'),
      ];
    }
    return [
      trChip(formatId, 'pillar', 0, `3 ${p1} mistakes ruining your results right now`, p1),
      trChip(formatId, 'pillar', 1, `4 ${p2} rules I follow on every single project`, p2),
      trChip(formatId, 'pillar', 2, `3 quick ${p3} swaps for an instant quality jump`, p3),
    ].map((t) => clampSceneChip(t, 54));
  }

  if (formatId === 'split_screen_comparison') {
    if (!p1) {
      return [
        trChip(formatId, 'generic', 0, 'Zero-budget setup vs pro studio gear side by side'),
        trChip(formatId, 'generic', 1, 'Beginner mistake vs pro fix tested in real time'),
        trChip(formatId, 'generic', 2, 'Reacting to viral advice vs what actually works'),
      ];
    }
    return [
      trChip(formatId, 'pillar', 0, `Zero-budget ${p1} vs expensive setup side by side`, p1),
      trChip(formatId, 'pillar', 1, `Amateur ${p2} habit vs pro tweak in real time`, p2),
      trChip(formatId, 'pillar', 2, `Viral ${p3} hack vs my honest real-world test`, p3),
    ].map((t) => clampSceneChip(t, 54));
  }

  if (formatId === 'street_interview') {
    if (!p1) {
      return [
        trChip(formatId, 'generic', 0, 'Asking pros the one popular habit they ditched'),
        trChip(formatId, 'generic', 1, 'What beginners waste money on first in our field'),
        trChip(formatId, 'generic', 2, 'Unpopular opinion most people are afraid to admit'),
      ];
    }
    return [
      trChip(formatId, 'pillar', 0, `Asking pros their biggest ${p1} gear regret`, p1),
      trChip(formatId, 'pillar', 1, `Unpopular ${p2} opinion strangers actually agree on`, p2),
      trChip(formatId, 'pillar', 2, `What ${p3} myth wastes beginners the most time`, p3),
    ].map((t) => clampSceneChip(t, 54));
  }

  if (formatId === 'skit_character') {
    if (!p1) {
      return [
        trChip(formatId, 'generic', 0, 'Client asking for one tiny tweak vs tired creator'),
        trChip(formatId, 'generic', 1, 'Day 1 beginner mindset vs year 3 realistic self'),
        trChip(formatId, 'generic', 2, 'Perfectionist brain vs shipping on a tight deadline'),
      ];
    }
    return [
      trChip(formatId, 'pillar', 0, `Client vs creator over one tiny ${p1} revision`, p1),
      trChip(formatId, 'pillar', 1, `Beginner me vs experienced me doing ${p2} work`, p2),
      trChip(formatId, 'pillar', 2, `My perfectionist brain vs my ${p3} deadline self`, p3),
    ].map((t) => clampSceneChip(t, 54));
  }

  return buildCinematicScenePlaceholderChips(cleanPillars, _referenceReel);
}

export function getAdaptFormatBadgeLabel(formatId?: string | null): string {
  const id: VideoRadarFormatId =
    formatId && isVideoRadarFormatId(formatId) ? formatId : 'talking_head';
  const fallback = VIDEO_RADAR_FORMAT_BY_ID[id]?.label || FORMAT_ADAPT_REGISTRY[id].displayLabel;
  return translateFromActiveLanguage(`studio:adaptFormats.${id}.displayLabel`, undefined, fallback);
}
