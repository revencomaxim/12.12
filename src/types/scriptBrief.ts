export type ScriptBriefMode = 'adapt_reference' | 'from_scratch';

export type BriefDurationSec = 20 | 35 | 45 | 60 | 90;

export type BriefQuestionSelectionMode = 'text_with_chips' | 'single';

export interface BriefReferenceReelInput {
  id?: string;
  shortcode?: string;
  creatorHandle?: string;
  title?: string;
  caption?: string;
  transcript?: string;
  views?: number;
  likes?: number;
  comments?: number;
  engagementRate?: number;
  outlierMultiplier?: number;
  durationSec?: number;
  url?: string;
  aiBreakdown?: unknown;
}

export interface BriefReferenceBlueprint {
  whyItWorked: string;
  hookMechanic: string;
  beatRhythm: string[];
  recommendedDurationSec: BriefDurationSec;
  analysisDepth: 'full_dissection' | 'caption_and_metrics';
}

export interface BriefInterviewQuestion {
  id: string;
  label: string;
  prompt: string;
  helperText?: string;
  required: boolean;
  selectionMode: BriefQuestionSelectionMode;
  quickOptions: string[];
  placeholder?: string;
}

export interface BriefDnaSnapshot {
  primaryNiche: string;
  secondaryNiches?: string[];
  voiceSummary: string;
  gearSummary: string;
  language: string;
  activeRulesCount: number;
  tabooWordsCount?: number;
}

export interface BriefQuestionsResponse {
  ok: boolean;
  referenceBlueprint?: BriefReferenceBlueprint | null;
  questions: BriefInterviewQuestion[];
  dnaSnapshot: BriefDnaSnapshot;
  fallbackUsed?: boolean;
}

export interface ScriptCreativeBrief {
  mode: ScriptBriefMode;
  referenceReel?: {
    id?: string;
    shortcode?: string;
    creatorHandle?: string;
    views?: number;
    outlierMultiplier?: number;
    url?: string;
  } | null;
  referenceBlueprint?: BriefReferenceBlueprint | null;
  answers: Record<string, string | string[]>;
  targetDurationSec: BriefDurationSec;
  shootStyle?: string;
  extraDirection?: string;
  generatedAt: string;
}
