import type { BrandIdentityProfile } from '../utils/brandDnaUtils.ts';
import type { CreatorMemoryStore } from '../utils/creatorMemoryUtils.ts';
import type { PersonalWinnerRecord } from '../utils/personalWinnersUtils.ts';
import type { VoiceDnaProfile } from '../utils/voiceDnaUtils.ts';
import {
  DEFAULT_VIRAL_PATTERN_MODE,
  type ViralPatternMode,
} from './nicheLearning.ts';

export type SavedCtaType = 'dm_keyword' | 'link' | 'newsletter' | 'follow' | 'custom';

export interface SavedCtaItem {
  id: string;
  label: string;
  text: string;
  type: SavedCtaType;
  isDefault?: boolean;
}

export const CONTENT_OUTPUT_LANGUAGE_PRESETS = [
  'English',
  'German',
  'Romanian',
  'Spanish',
  'French',
  'Italian',
  'Portuguese',
] as const;

export type CreatorOnCameraPersona = 'any' | 'female' | 'male' | 'couple' | 'faceless';

export const CREATOR_ON_CAMERA_PERSONA_OPTIONS: readonly {
  id: CreatorOnCameraPersona;
  label: string;
  shortLabel: string;
}[] = [
  { id: 'any', label: 'Any', shortLabel: 'Any' },
  { id: 'female', label: 'Female', shortLabel: 'Female' },
  { id: 'male', label: 'Male', shortLabel: 'Male' },
  { id: 'couple', label: 'Couple / Duo', shortLabel: 'Couple' },
  { id: 'faceless', label: 'Faceless / Brand', shortLabel: 'Faceless' },
];

export function normalizeCreatorOnCameraPersona(raw: unknown): CreatorOnCameraPersona {
  if (typeof raw !== 'string') return 'any';
  const norm = raw.trim().toLowerCase();
  if (norm === 'female' || norm === 'woman') return 'female';
  if (norm === 'male' || norm === 'man') return 'male';
  if (norm === 'couple' || norm === 'duo' || norm === 'couple / duo' || norm === 'couple_duo') {
    return 'couple';
  }
  if (norm === 'faceless' || norm === 'brand' || norm === 'faceless / brand' || norm === 'faceless_brand') {
    return 'faceless';
  }
  return 'any';
}

export type EditingSoftwareOption =
  | 'DaVinci Resolve'
  | 'Premiere Pro'
  | 'CapCut'
  | 'Final Cut Pro'
  | 'Other';

export const EDITING_SOFTWARE_OPTIONS: readonly EditingSoftwareOption[] = [
  'DaVinci Resolve',
  'Premiere Pro',
  'CapCut',
  'Final Cut Pro',
  'Other',
];

export const LIGHTING_STYLE_PRESETS = [
  'Dark Directional Key + Negative Fill',
  'Natural Window Light',
  'Clean Studio Softbox',
  'Warm Night Streetlight',
  'Minimal Phone-Only',
] as const;

export type GearPrimaryFormat =
  | 'talking_head'
  | 'cinematic_visual'
  | 'vo_broll'
  | 'text_broll';

export const GEAR_PRIMARY_FORMAT_OPTIONS: readonly {
  id: GearPrimaryFormat;
  label: string;
  hint: string;
}[] = [
  { id: 'talking_head', label: 'Talking Head', hint: 'Direct-to-camera delivery + visual cutaways' },
  { id: 'cinematic_visual', label: 'Cinematic Visual', hint: 'Moody shot-first storytelling & B-roll' },
  { id: 'vo_broll', label: 'Voiceover + B-Roll', hint: 'Narrated clips & action sequences' },
  { id: 'text_broll', label: 'Text + B-Roll', hint: 'Silent/music-led visual overlays' },
];

export type SpeakingPaceWpm = 125 | 150 | 175;
export type DefaultRuntimeSec = 20 | 30 | 45 | 60 | 90;
export type VisualKitAspectRatio = '4:5' | '3:4' | '16:9';
export type VisualKitSlideCount = 5 | 7 | 10;
export type ScrimIntensity = 'subtle' | 'balanced' | 'deep';

export type ActivePlatformId = 'ig' | 'tiktok' | 'yt_shorts' | 'linkedin' | 'x';

export const ACTIVE_PLATFORM_OPTIONS: readonly {
  id: ActivePlatformId;
  label: string;
  shortLabel: string;
}[] = [
  { id: 'ig', label: 'Instagram', shortLabel: 'IG' },
  { id: 'tiktok', label: 'TikTok', shortLabel: 'TikTok' },
  { id: 'yt_shorts', label: 'YouTube Shorts', shortLabel: 'YT Shorts' },
  { id: 'linkedin', label: 'LinkedIn', shortLabel: 'LinkedIn' },
  { id: 'x', label: 'X / Threads', shortLabel: 'X' },
];

export type IgListFormat = 'emoji' | 'steps' | 'minimal';
export type HashtagStrategy = 'none' | 'niche_3_5' | 'full';
export type WeekdayCode = 'Mon' | 'Tue' | 'Wed' | 'Thu' | 'Fri' | 'Sat' | 'Sun';

export const WEEKDAY_CODES: readonly WeekdayCode[] = [
  'Mon',
  'Tue',
  'Wed',
  'Thu',
  'Fri',
  'Sat',
  'Sun',
];

export type DmAutopilotMode = 'default' | 'hook' | 'lighting' | 'board';
export type CoachingStyle = 'direct_director' | 'calm_strategist' | 'fast_executor';
export type DefaultStartPageId =
  | 'discover'
  | 'brainstorm'
  | 'studio'
  | 'script-studio'
  | 'pipeline'
  | 'pulse';

export interface CreatorGearFormat {
  cameraBody: string;
  primaryLens: string;
  secondaryLens?: string;
  microphone: string;
  lightingStyle: string;
  editingSoftware: EditingSoftwareOption;
  defaultAudioFormat: 'wav' | 'm4a';
  speakingPaceWpm: SpeakingPaceWpm;
  primaryFormat: GearPrimaryFormat;
  defaultRuntimeSec: DefaultRuntimeSec;
}

import type {
  CreatorArchetypeId,
  DailyTimeWindowMin,
  SkillMasteryProfile,
  VerbosityOverrideMode,
  WeeklyShootStyle,
} from '../utils/creatorMasteryProfile.ts';

export interface CreatorPersonalization {
  identityVoice: {
    tabooWords: string[];
    savedCtas: SavedCtaItem[];
    contentOutputLanguage: string;
    creatorPersona?: CreatorOnCameraPersona;
  };
  gearFormat: CreatorGearFormat;
  visualKit: {
    primaryAccentHex: string;
    secondaryAccentHex: string;
    fontPairingId: string;
    defaultAspectRatio: VisualKitAspectRatio;
    defaultSlideCount: VisualKitSlideCount;
    scrimIntensity: ScrimIntensity;
    watermarkHandle: string;
    showWatermark: boolean;
  };
  channelsRhythm: {
    activePlatforms: ActivePlatformId[];
    igListFormat: IgListFormat;
    hashtagStrategy: HashtagStrategy;
    weeklyPostingGoal: number;
    contentMix: { attract: number; nurture: number; positioning: number };
    defaultPostingTime: string;
    preferredFilmingDays: WeekdayCode[];
  };
  aiWorkspace: {
    dmAutopilotMode: DmAutopilotMode;
    dmPreferredFormats: GearPrimaryFormat[];
    coachingStyle: CoachingStyle;
    viralPatternMode?: ViralPatternMode;
    autoReferencePulseWinners: boolean;
    defaultStartPage: DefaultStartPageId;
    radarTunedEnabled?: boolean;
    dislikedFormats?: string[];
    dislikedStyles?: string[];
    dislikedArchetypes?: string[];
    creatorArchetype?: CreatorArchetypeId;
    dailyTimeWindowMin?: DailyTimeWindowMin;
    weeklyShootStyle?: WeeklyShootStyle;
    coachingVerbosityOverride?: VerbosityOverrideMode;
    skillMastery?: SkillMasteryProfile;
    verifiedAudienceProofs?: string[];
  };
}

export interface CreatorProfileRadarSnapshot {
  nicheLabel: string;
  nicheKey: string;
  voiceSummary: string;
  interestTags: string[];
  analyzedAt?: string;
}

export interface CreatorProfileRecord {
  id: string;
  name: string;
  instagramHandle: string;
  niche: string;
  secondaryNiches?: string[];
  nicheAllocationMode?: 'weighted' | 'balanced';
  brandIdentity: BrandIdentityProfile;
  personalHelperName: string;
  voiceDna: VoiceDnaProfile | null;
  creatorMemory: CreatorMemoryStore | null;
  radarProfile: CreatorProfileRadarSnapshot | null;
  provenWinners?: PersonalWinnerRecord[];
  activeStyleId?: string;
  dislikedFormats?: string[];
  dislikedStyles?: string[];
  dislikedArchetypes?: string[];
  personalization: CreatorPersonalization;
  createdAt: string;
  updatedAt: string;
}

export interface CreatorProfileCollection {
  activeProfileId: string;
  profiles: CreatorProfileRecord[];
  updatedAt: string;
}

export interface DmPersonalizationSlice {
  dmAutopilotMode: DmAutopilotMode;
  dmPreferredFormats: GearPrimaryFormat[];
  contentOutputLanguage: string;
  tabooWords: string[];
  defaultCta: string;
}

export const DEFAULT_CREATOR_PERSONALIZATION: CreatorPersonalization = {
  identityVoice: {
    tabooWords: [],
    savedCtas: [],
    contentOutputLanguage: 'English',
    creatorPersona: 'any',
  },
  gearFormat: {
    cameraBody: '',
    primaryLens: '',
    microphone: '',
    lightingStyle: '',
    editingSoftware: 'Other',
    defaultAudioFormat: 'm4a',
    speakingPaceWpm: 150,
    primaryFormat: 'talking_head',
    defaultRuntimeSec: 30,
  },
  visualKit: {
    primaryAccentHex: '#38bdf8',
    secondaryAccentHex: '#22D3EE',
    fontPairingId: 'combo-editorial-noir',
    defaultAspectRatio: '4:5',
    defaultSlideCount: 7,
    scrimIntensity: 'balanced',
    watermarkHandle: '',
    showWatermark: true,
  },
  channelsRhythm: {
    activePlatforms: ['ig', 'tiktok', 'yt_shorts'],
    igListFormat: 'emoji',
    hashtagStrategy: 'niche_3_5',
    weeklyPostingGoal: 4,
    contentMix: { attract: 40, nurture: 35, positioning: 25 },
    defaultPostingTime: '18:00',
    preferredFilmingDays: ['Tue', 'Thu'],
  },
  aiWorkspace: {
    dmAutopilotMode: 'default',
    dmPreferredFormats: ['talking_head', 'cinematic_visual'],
    coachingStyle: 'direct_director',
    viralPatternMode: DEFAULT_VIRAL_PATTERN_MODE,
    autoReferencePulseWinners: true,
    defaultStartPage: 'discover',
  },
};
