export type StorySequenceGoalId =
  | 'daily_engagement'
  | 'behind_the_scenes'
  | 'mini_tutorial'
  | 'soft_sell'
  | 'poll_to_dm'
  | 'social_proof'
  | 'launch_countdown';

export type StoryFrameCount = 3 | 5 | 7;

export type StoryVisualMixId = 'mixed' | 'talking_head' | 'broll_text' | 'static_photo';

export type StoryFrameVisualType = 'talking_head' | 'broll_text' | 'static_photo';

export type StoryTonePacingId = 'casual_raw' | 'direct_punchy' | 'storytelling' | 'soft_sell';

export type StoryCtaModeId =
  | 'dm_keyword'
  | 'link_sticker'
  | 'reply_story'
  | 'poll_vote'
  | 'no_hard_cta';

export type NativeIgStickerType =
  | 'poll'
  | 'question_box'
  | 'emoji_slider'
  | 'quiz'
  | 'link'
  | 'countdown'
  | 'add_yours'
  | 'reveal'
  | 'mention';

export interface StoryOptionMeta<T extends string = string> {
  id: T;
  label: string;
  shortLabel: string;
  description: string;
}

export const STORY_SEQUENCE_GOALS: readonly StoryOptionMeta<StorySequenceGoalId>[] = [
  {
    id: 'daily_engagement',
    label: 'Daily Engagement Warmup',
    shortLabel: 'Daily Warmup',
    description: 'Casual check-in -> micro-interaction -> reply trigger',
  },
  {
    id: 'behind_the_scenes',
    label: 'Behind-the-Scenes / Day-in-the-Life',
    shortLabel: 'Behind the Scenes',
    description: 'Raw process -> tension/moment -> relatable takeaway',
  },
  {
    id: 'mini_tutorial',
    label: 'Mini-Tutorial / Value Drop',
    shortLabel: 'Mini-Tutorial',
    description: 'Problem hook -> 2–4 punchy visual steps -> save/reply payoff',
  },
  {
    id: 'soft_sell',
    label: 'Soft Sell / Offer Tease',
    shortLabel: 'Soft Sell',
    description: 'Relatable pain -> real proof/context -> low-pressure offer bridge',
  },
  {
    id: 'poll_to_dm',
    label: 'Poll-to-DM Lead Gen',
    shortLabel: 'Poll-to-DM',
    description: 'Curiosity frame -> binary qualifier poll -> DM keyword / hand-raiser',
  },
  {
    id: 'social_proof',
    label: 'Social Proof / Case Study',
    shortLabel: 'Social Proof',
    description: 'Real result/before -> what changed -> invite similar outcome',
  },
  {
    id: 'launch_countdown',
    label: 'Launch / Drop Countdown',
    shortLabel: 'Launch Countdown',
    description: 'Teaser -> countdown reminder -> what is inside -> final CTA',
  },
] as const;

export const STORY_FRAME_COUNTS: readonly {
  value: StoryFrameCount;
  label: string;
  description: string;
}[] = [
  { value: 3, label: '3 · Quick Hit', description: 'Fast 3-frame burst' },
  { value: 5, label: '5 · Standard Arc', description: 'Balanced 5-frame arc' },
  { value: 7, label: '7 · Full Funnel', description: 'Deep 7-frame storyline' },
] as const;

export const STORY_VISUAL_MIXES: readonly StoryOptionMeta<StoryVisualMixId>[] = [
  {
    id: 'mixed',
    label: 'Mixed (Auto-Alternate)',
    shortLabel: 'Mixed',
    description: 'Auto-alternate talking head, B-roll + text, and static photos to hold tap-through retention',
  },
  {
    id: 'talking_head',
    label: 'Talking Head Clips',
    shortLabel: 'Talking Head',
    description: 'Direct-to-camera conversational clips',
  },
  {
    id: 'broll_text',
    label: 'B-Roll + Text Overlay',
    shortLabel: 'B-Roll + Text',
    description: 'Mute-friendly motion clips with punchy on-screen copy',
  },
  {
    id: 'static_photo',
    label: 'Static Photo / Photo Dump',
    shortLabel: 'Static Photo',
    description: 'Still photos + clean typography, no spoken script',
  },
] as const;

export const STORY_TONE_PACING: readonly StoryOptionMeta<StoryTonePacingId>[] = [
  {
    id: 'casual_raw',
    label: 'Casual & Raw',
    shortLabel: 'Casual & Raw',
    description: 'Unfiltered, native phone energy',
  },
  {
    id: 'direct_punchy',
    label: 'Direct & Punchy',
    shortLabel: 'Direct & Punchy',
    description: 'Short lines, zero fluff',
  },
  {
    id: 'storytelling',
    label: 'Storytelling Arc',
    shortLabel: 'Storytelling',
    description: 'Setup -> tension -> payoff',
  },
  {
    id: 'soft_sell',
    label: 'Warm Soft-Sell',
    shortLabel: 'Warm Soft-Sell',
    description: 'Trust-first, zero pushy hype',
  },
] as const;

export const STORY_CTA_MODES: readonly StoryOptionMeta<StoryCtaModeId>[] = [
  {
    id: 'dm_keyword',
    label: 'DM Keyword Trigger',
    shortLabel: 'DM Keyword',
    description: 'Invite a specific DM keyword (e.g., "Reply \'PLAN\' and I\'ll send it")',
  },
  {
    id: 'link_sticker',
    label: 'Link Sticker',
    shortLabel: 'Link Sticker',
    description: 'Clear custom link sticker grounded in Creator DNA offer/URL',
  },
  {
    id: 'reply_story',
    label: 'Reply-to-Story',
    shortLabel: 'Reply',
    description: 'Open conversational DM prompt',
  },
  {
    id: 'poll_vote',
    label: 'Poll Vote Hand-Raiser',
    shortLabel: 'Poll Vote',
    description: 'Low-friction tap to signal interest',
  },
  {
    id: 'no_hard_cta',
    label: 'No Hard CTA',
    shortLabel: 'No Hard CTA',
    description: 'Pure nurture / trust building',
  },
] as const;

export const NATIVE_IG_STICKERS: readonly NativeIgStickerType[] = [
  'poll',
  'question_box',
  'emoji_slider',
  'quiz',
  'link',
  'countdown',
  'add_yours',
  'reveal',
  'mention',
] as const;

export const NATIVE_IG_STICKER_LABELS: Record<NativeIgStickerType, string> = {
  poll: 'Poll',
  question_box: 'Question Box',
  emoji_slider: 'Emoji Slider',
  quiz: 'Quiz',
  link: 'Link Sticker',
  countdown: 'Countdown',
  add_yours: 'Add Yours',
  reveal: 'Reveal',
  mention: 'Mention',
};

export const STORY_VISUAL_TYPE_LABELS: Record<StoryFrameVisualType, string> = {
  talking_head: 'Talking Head',
  broll_text: 'B-Roll + Text',
  static_photo: 'Static Photo',
};

export interface StoryStickerSpec {
  type: NativeIgStickerType;
  promptText: string;
  options?: string[];
  placementNote: string;
}

export interface StoryStudioConfig {
  goal: StorySequenceGoalId;
  frameCount: StoryFrameCount;
  visualMix: StoryVisualMixId;
  tone: StoryTonePacingId;
  ctaMode: StoryCtaModeId;
  ctaKeywordOrLabel?: string;
  pillarNiche?: string;
  includeStickers?: boolean;
}
