import React, { useEffect, useMemo, useState } from 'react';
import {
  ArrowLeft,
  ArrowRight,
  Check,
  CheckCircle2,
  Compass,
  Edit3,
  Globe,
  Instagram,
  Loader2,
  Plus,
  RotateCcw,
  SkipForward,
  SlidersHorizontal,
  Sparkles,
  Trophy,
  X,
  Youtube,
} from 'lucide-react';
import { aiFetch } from '../utils/aiClientUtils';
import {
  compileCreatorAIContext,
  normalizeInstagramIdentity,
  sanitizeCreatorProfilePayload,
  type CreatorProfile,
} from '../utils/onboardingUtils';
import {
  CREATOR_ON_CAMERA_PERSONA_OPTIONS,
  normalizeCreatorOnCameraPersona,
  type CreatorOnCameraPersona,
  type CreatorProfileRecord,
} from '../types/creatorPersonalization';
import type { NicheAllocationMode } from '../types/nicheLearning';
import {
  ONBOARDING_QUICK_START_PRESETS,
  buildQuickStartDnaPayload,
  findOnboardingQuickStartPreset,
  type OnboardingQuickStartPreset,
} from '../utils/onboardingQuickStartPresets';
import {
  clearLandingPlanSeed,
  readLandingPlanSeed,
} from '../utils/onboardingSevenDayPlan';
import {
  ONBOARDING_FORMAT_QUICK_PICKS,
} from '../utils/onboardingActivation';
import type { VideoRadarFormatId } from '../utils/videoRadarFormats';

export type GuidedPlatform = 'instagram' | 'youtube' | 'tiktok' | 'website';

export interface GuidedWinnerHighlight {
  titleOrHook: string;
  views?: number;
  whyItStoodOut: string;
}

export interface GuidedDraftBrandProfile {
  brandNameOrIdentity: string;
  businessModelAndOffer: string;
  primaryNiche: string;
  secondaryNiches: string[];
  targetAudience: string;
  contentOutputLanguage: string;
  voiceAndTone: string;
  detectedFormats: string[];
  topWinnerHighlights: GuidedWinnerHighlight[];
  confidence: 'high' | 'medium' | 'low';
  evidenceSummary: string;
  resolvedPlatform?: GuidedPlatform;
  resolvedHandle?: string;
}

export interface GuidedConfirmedDnaPayload {
  primaryNiche: string;
  secondaryNiches: string[];
  nicheAllocationMode: NicheAllocationMode;
  brandSummary: string;
  businessModelAndOffer: string;
  targetAudience: string;
  contentOutputLanguage: string;
  voiceAndTone: string;
  gearFormat: string;
  tabooWords: string[];
  extraNotes: string;
  instagramHandle: string;
  preferredFormat?: VideoRadarFormatId;
  detectedFormats: string[];
  topWinnerHighlights: GuidedWinnerHighlight[];
}

export interface OnboardingBrandGuidedFlowProps {
  profileId: string;
  initialProfile?: CreatorProfile | null;
  activeProfileRecord?: CreatorProfileRecord | null;
  isRecalibrating?: boolean;
  onConfirmed: (params: {
    profile: CreatorProfile;
    confirmedDna: GuidedConfirmedDnaPayload;
    learningJobId: string | null;
    radarSeeded: boolean;
  }) => void | Promise<void>;
  onSkip?: () => void | Promise<void>;
  onCancel?: () => void;
  onSwitchToDeepWizard?: () => void;
}

type GuidedStep = 'connect' | 'review' | 'manual';

const FORMAT_LABELS: Record<string, string> = {
  talking_head: 'Talking Head',
  first_person_pov: 'First-Person POV',
  faceless_broll_text: 'Faceless / B-Roll + Text',
  screen_recording: 'Screen Recording / Walkthrough',
  green_screen: 'Green Screen / Reaction',
  split_screen: 'Split-Screen',
  handheld_vlog: 'Handheld Vlog',
  before_after: 'Before & After Reveal',
  skit_roleplay: 'Skit / Roleplay',
  street_interview: 'Street Interview',
  silent_text_loop: 'Silent Text Loop',
  episodic_series: 'Episodic Series',
};

const QUICK_NICHE_SUGGESTIONS = [
  'Fitness & Nutrition',
  'Business & Marketing',
  'AI & Tech',
  'Cooking & Recipes',
  'Beauty & Skincare',
  'Travel & Lifestyle',
  'Personal Finance',
  'Filmmaking & Video',
];

const LANGUAGE_OPTIONS = [
  'English',
  'Spanish',
  'French',
  'German',
  'Portuguese',
  'Italian',
  'Hindi',
  'Arabic',
  'Japanese',
  'Korean',
];

const ANALYZE_PROGRESS_STAGES = [
  'Reading profile & recent videos...',
  'Spotting your winners & niche...',
] as const;

function formatCompactViews(views?: number): string {
  if (!views || !Number.isFinite(views) || views <= 0) return '';
  if (views >= 1_000_000) return `${(views / 1_000_000).toFixed(1).replace(/\.0$/, '')}M views`;
  if (views >= 1_000) return `${(views / 1_000).toFixed(1).replace(/\.0$/, '')}K views`;
  return `${Math.round(views)} views`;
}

function parseTabooInput(raw: string): string[] {
  return Array.from(
    new Set(
      raw
        .split(/[,;\n]+/)
        .map((w) => w.trim())
        .filter((w) => w.length >= 2)
    )
  ).slice(0, 30);
}

export const OnboardingBrandGuidedFlow: React.FC<OnboardingBrandGuidedFlowProps> = ({
  profileId,
  initialProfile,
  activeProfileRecord,
  isRecalibrating = false,
  onConfirmed,
  onSkip,
  onCancel,
  onSwitchToDeepWizard,
}) => {
  const initialHandle =
    initialProfile?.instagramHandle ||
    activeProfileRecord?.instagramHandle ||
    initialProfile?.instagramUrl ||
    '';

  const [step, setStep] = useState<GuidedStep>('connect');
  const [platform, setPlatform] = useState<GuidedPlatform>('instagram');
  const [handleOrUrl, setHandleOrUrl] = useState<string>(initialHandle);
  const [creatorPersona, setCreatorPersona] = useState<CreatorOnCameraPersona>(() =>
    normalizeCreatorOnCameraPersona(
      activeProfileRecord?.personalization?.identityVoice?.creatorPersona ??
        initialProfile?.creatorPersona
    )
  );
  const [optionalContext, setOptionalContext] = useState<string>('');

  const [isAnalyzing, setIsAnalyzing] = useState<boolean>(false);
  const [analyzeStageIndex, setAnalyzeStageIndex] = useState<number>(0);
  const [errorMessage, setErrorMessage] = useState<string>('');
  const [insufficientDataBanner, setInsufficientDataBanner] = useState<string>('');

  const [draftProfile, setDraftProfile] = useState<GuidedDraftBrandProfile | null>(null);
  const [showOptionalDetails, setShowOptionalDetails] = useState<boolean>(false);

  // Editable form & optional extra-details state
  const [brandSummary, setBrandSummary] = useState<string>(
    activeProfileRecord?.brandIdentity?.brandName ||
      initialProfile?.brandIdentity?.brandName ||
      ''
  );
  const [businessModelAndOffer, setBusinessModelAndOffer] = useState<string>(
    activeProfileRecord?.brandIdentity?.coreOffers ||
      initialProfile?.brandVoiceStyle?.coreOffer ||
      ''
  );
  const [primaryNiche, setPrimaryNiche] = useState<string>(
    activeProfileRecord?.niche || initialProfile?.niche || ''
  );
  const [secondaryNiches, setSecondaryNiches] = useState<string[]>(
    Array.isArray(activeProfileRecord?.secondaryNiches)
      ? activeProfileRecord.secondaryNiches.slice(0, 3)
      : []
  );
  const [secondaryNicheDraft, setSecondaryNicheDraft] = useState<string>('');
  const [nicheAllocationMode, setNicheAllocationMode] = useState<NicheAllocationMode>(
    activeProfileRecord?.nicheAllocationMode === 'balanced' ? 'balanced' : 'weighted'
  );
  const [targetAudience, setTargetAudience] = useState<string>(
    activeProfileRecord?.brandIdentity?.targetAudience ||
      initialProfile?.brandVoiceStyle?.targetAudience ||
      ''
  );
  const [contentOutputLanguage, setContentOutputLanguage] = useState<string>(
    activeProfileRecord?.personalization?.identityVoice?.contentOutputLanguage || 'English'
  );
  const [voiceAndTone, setVoiceAndTone] = useState<string>(
    activeProfileRecord?.brandIdentity?.toneOfVoice || ''
  );
  const [gearFormat, setGearFormat] = useState<string>(
    activeProfileRecord?.personalization?.gearFormat?.cameraBody || ''
  );
  const [tabooWordsText, setTabooWordsText] = useState<string>(
    Array.isArray(activeProfileRecord?.personalization?.identityVoice?.tabooWords)
      ? activeProfileRecord.personalization.identityVoice.tabooWords.join(', ')
      : ''
  );
  const [extraNotes, setExtraNotes] = useState<string>('');
  const [extraOfferAddon, setExtraOfferAddon] = useState<string>('');
  const [preferredFormat, setPreferredFormat] = useState<VideoRadarFormatId | ''>('');

  const [isConfirming, setIsConfirming] = useState<boolean>(false);

  useEffect(() => {
    if (!isAnalyzing) {
      setAnalyzeStageIndex(0);
      return;
    }
    const timer = window.setInterval(() => {
      setAnalyzeStageIndex((prev) => (prev + 1) % ANALYZE_PROGRESS_STAGES.length);
    }, 1800);
    return () => window.clearInterval(timer);
  }, [isAnalyzing]);

  const populateFormFromDraft = (draft: GuidedDraftBrandProfile) => {
    setBrandSummary(draft.brandNameOrIdentity || '');
    setBusinessModelAndOffer(draft.businessModelAndOffer || '');
    setPrimaryNiche(draft.primaryNiche || '');
    setSecondaryNiches((draft.secondaryNiches || []).slice(0, 3));
    setTargetAudience(draft.targetAudience || '');
    setContentOutputLanguage(draft.contentOutputLanguage || 'English');
    setVoiceAndTone(draft.voiceAndTone || '');
  };

  const handleClearAllFields = () => {
    setBrandSummary('');
    setBusinessModelAndOffer('');
    setPrimaryNiche('');
    setSecondaryNiches([]);
    setSecondaryNicheDraft('');
    setNicheAllocationMode('weighted');
    setTargetAudience('');
    setContentOutputLanguage('English');
    setVoiceAndTone('');
    setGearFormat('');
    setTabooWordsText('');
    setExtraNotes('');
    setExtraOfferAddon('');
    setErrorMessage('');
  };

  const handleAddSecondaryNiche = () => {
    const clean = secondaryNicheDraft.trim().replace(/\s+/g, ' ').slice(0, 60);
    if (!clean) return;
    if (secondaryNiches.length >= 3) return;
    const lower = clean.toLowerCase();
    if (
      lower === primaryNiche.trim().toLowerCase() ||
      secondaryNiches.some((n) => n.toLowerCase() === lower)
    ) {
      setSecondaryNicheDraft('');
      return;
    }
    setSecondaryNiches((prev) => [...prev, clean].slice(0, 3));
    setSecondaryNicheDraft('');
  };

  const handleRemoveSecondaryNiche = (nicheToRemove: string) => {
    setSecondaryNiches((prev) => prev.filter((n) => n !== nicheToRemove));
  };

  const handleAnalyzeBrand = async (e?: React.FormEvent) => {
    if (e) e.preventDefault();
    if (isAnalyzing) return;
    const trimmedInput = handleOrUrl.trim();
    const trimmedContext = optionalContext.trim();
    if (!trimmedInput && !trimmedContext) {
      setErrorMessage(
        'Enter your Instagram handle, YouTube/TikTok channel, website URL, or click "I\'m starting fresh — enter manually".'
      );
      return;
    }

    setErrorMessage('');
    setInsufficientDataBanner('');
    setIsAnalyzing(true);
    setAnalyzeStageIndex(0);

    try {
      const res = await aiFetch('/api/onboarding/analyze-brand', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          profileId: profileId || 'default',
          platform,
          handleOrUrl: trimmedInput,
          optionalContext: trimmedContext,
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        throw new Error(data.error || 'Could not analyze that profile right now.');
      }

      if (data.analysisStatus === 'analyzed' && data.draftProfile) {
        const draft = data.draftProfile as GuidedDraftBrandProfile;
        setDraftProfile(draft);
        populateFormFromDraft(draft);
        setShowOptionalDetails(false);
        setStep('review');
      } else {
        setDraftProfile(null);
        setInsufficientDataBanner(
          data.message ||
            "We couldn't pull public posts from that handle—fill in your brand details manually below."
        );
        setStep('manual');
      }
    } catch (err) {
      setErrorMessage(
        err instanceof Error
          ? err.message
          : 'Could not analyze that handle right now. You can enter your brand details manually below.'
      );
    } finally {
      setIsAnalyzing(false);
    }
  };

  const [selectedQuickPresetId, setSelectedQuickPresetId] = useState<string | null>(() => {
    const landingSeed = readLandingPlanSeed();
    if (!landingSeed) return null;
    if (landingSeed.presetId && findOnboardingQuickStartPreset(landingSeed.presetId)) {
      return landingSeed.presetId;
    }
    const lowerNiche = landingSeed.niche.toLowerCase();
    const matched = ONBOARDING_QUICK_START_PRESETS.find(
      (p) =>
        p.primaryNiche.toLowerCase().includes(lowerNiche) ||
        lowerNiche.includes(p.id) ||
        p.label.toLowerCase().includes(lowerNiche)
    );
    return matched?.id ?? null;
  });

  const handleStartFreshManual = () => {
    setErrorMessage('');
    setInsufficientDataBanner('');
    setDraftProfile(null);
    if (!isRecalibrating) {
      handleClearAllFields();
    }
    setStep('manual');
  };

  const handleConfirmAndLaunch = async (
    opts: { useDraftAsIs?: boolean; quickStartPreset?: OnboardingQuickStartPreset | null } = {}
  ) => {
    if (isConfirming) return;
    setErrorMessage('');

    const quickPreset = opts.quickStartPreset ?? null;
    const sourceDraft = !quickPreset && opts.useDraftAsIs && draftProfile ? draftProfile : null;
    const resolvedPrimaryNiche = (
      quickPreset
        ? quickPreset.primaryNiche
        : sourceDraft
          ? sourceDraft.primaryNiche
          : primaryNiche
    ).trim();

    if (!resolvedPrimaryNiche) {
      setErrorMessage('Please enter your primary niche before launching your workspace.');
      return;
    }

    const pendingSecondary = secondaryNicheDraft.trim();
    const baseSecondary = sourceDraft
      ? sourceDraft.secondaryNiches || []
      : [...secondaryNiches, ...(pendingSecondary ? [pendingSecondary] : [])];

    const cleanedSecondary = Array.from(
      new Set(
        baseSecondary
          .map((s) => s.trim())
          .filter((s) => s.length > 0 && s.toLowerCase() !== resolvedPrimaryNiche.toLowerCase())
      )
    ).slice(0, 3);

    const combinedOffer = sourceDraft
      ? sourceDraft.businessModelAndOffer
      : [businessModelAndOffer.trim(), extraOfferAddon.trim()].filter(Boolean).join(' · ');

    const igCandidate =
      platform === 'instagram' || handleOrUrl.includes('instagram.com') || handleOrUrl.startsWith('@')
        ? normalizeInstagramIdentity(handleOrUrl)
        : normalizeInstagramIdentity(draftProfile?.resolvedHandle || '');

    const mergedDetectedFormats = Array.from(
      new Set([
        ...(preferredFormat ? [preferredFormat] : []),
        ...(draftProfile?.detectedFormats || []),
      ])
    );

    const confirmedDna: GuidedConfirmedDnaPayload = quickPreset
      ? {
          ...buildQuickStartDnaPayload(quickPreset, contentOutputLanguage),
          ...(preferredFormat ? { preferredFormat } : {}),
          ...(gearFormat.trim() ? { gearFormat: gearFormat.trim() } : {}),
          ...(voiceAndTone.trim() ? { voiceAndTone: voiceAndTone.trim() } : {}),
          detectedFormats: Array.from(
            new Set([
              ...(preferredFormat ? [preferredFormat] : []),
              ...(buildQuickStartDnaPayload(quickPreset, contentOutputLanguage).detectedFormats || []),
            ])
          ),
        }
      : {
          primaryNiche: resolvedPrimaryNiche,
          secondaryNiches: cleanedSecondary,
          nicheAllocationMode,
          brandSummary: (sourceDraft ? sourceDraft.brandNameOrIdentity : brandSummary).trim(),
          businessModelAndOffer: combinedOffer.trim(),
          targetAudience: (sourceDraft ? sourceDraft.targetAudience : targetAudience).trim(),
          contentOutputLanguage:
            (sourceDraft ? sourceDraft.contentOutputLanguage : contentOutputLanguage).trim() ||
            'English',
          voiceAndTone: (sourceDraft ? sourceDraft.voiceAndTone : voiceAndTone).trim(),
          gearFormat: opts.useDraftAsIs ? '' : gearFormat.trim(),
          tabooWords: opts.useDraftAsIs ? [] : parseTabooInput(tabooWordsText),
          extraNotes: opts.useDraftAsIs ? '' : extraNotes.trim(),
          instagramHandle: igCandidate.handle || '',
          ...(preferredFormat ? { preferredFormat } : {}),
          detectedFormats: mergedDetectedFormats,
          topWinnerHighlights: draftProfile?.topWinnerHighlights || [],
        };

    setIsConfirming(true);
    try {
      const res = await aiFetch('/api/onboarding/confirm-profile', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          profileId: profileId || 'default',
          confirmedDna,
          startAutomation: true,
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        throw new Error(data.error || 'Could not save your Creator DNA right now.');
      }

      const nowIso = new Date().toISOString();
      const allNiches = [confirmedDna.primaryNiche, ...confirmedDna.secondaryNiches];
      const toneList = confirmedDna.voiceAndTone
        ? confirmedDna.voiceAndTone
            .split(/[,|]+/)
            .map((t) => t.trim())
            .filter(Boolean)
            .slice(0, 5)
        : [];

      const compiledAiContext = compileCreatorAIContext({
        instagramHandle: igCandidate.handle,
        instagramUrl: igCandidate.url,
        niche: confirmedDna.primaryNiche,
        niches: allNiches,
        customNiches: allNiches,
        businessType: initialProfile?.businessType || 'solo-creator',
        primaryGrowthObjective: initialProfile?.primaryGrowthObjective || 'followers-subscribers',
        targetFollowersMilestone: initialProfile?.targetFollowersMilestone || '10k',
        weeklyCadence: initialProfile?.weeklyCadence || '3-5x / week',
        currentBottleneck: initialProfile?.currentBottleneck || 'opening-hooks',
        brandVoices: toneList,
        brandVoiceStyle: {
          toneAttributes: toneList,
          speakingCadence: '',
          targetAudience: confirmedDna.targetAudience,
          coreOffer: confirmedDna.businessModelAndOffer,
          writingSample: '',
          avoidRules: confirmedDna.tabooWords,
        },
      });

      const completedProfile = sanitizeCreatorProfilePayload({
        ...initialProfile,
        instagramHandle: igCandidate.handle,
        instagramUrl: igCandidate.url,
        niche: confirmedDna.primaryNiche,
        niches: allNiches,
        customNiches: allNiches,
        brandVoices: toneList,
        brandIdentity: {
          ...initialProfile?.brandIdentity,
          brandName: quickPreset
            ? quickPreset.label
            : confirmedDna.brandSummary || confirmedDna.primaryNiche,
          positioning: confirmedDna.brandSummary,
          coreOffers: confirmedDna.businessModelAndOffer,
          targetAudience: confirmedDna.targetAudience,
          toneOfVoice: confirmedDna.voiceAndTone,
        },
        brandVoiceStyle: {
          toneAttributes: toneList,
          speakingCadence: initialProfile?.brandVoiceStyle?.speakingCadence || '',
          targetAudience: confirmedDna.targetAudience,
          coreOffer: confirmedDna.businessModelAndOffer,
          writingSample: initialProfile?.brandVoiceStyle?.writingSample || '',
          avoidRules: confirmedDna.tabooWords,
        },
        aiContext: compiledAiContext,
        creatorPersona,
        onboardingCompletedAt: nowIso,
        onboardingSkippedAt: null,
        updatedAt: nowIso,
      });

      await onConfirmed({
        profile: completedProfile,
        confirmedDna,
        learningJobId: typeof data.learningJobId === 'string' ? data.learningJobId : null,
        radarSeeded: Boolean(data.radarSeeded),
      });
    } catch (err) {
      setErrorMessage(
        err instanceof Error ? err.message : 'Could not save your Creator DNA. Please try again.'
      );
    } finally {
      setIsConfirming(false);
    }
  };

  const stepNumber = step === 'connect' ? 1 : 2;
  const confidenceStyle = useMemo(() => {
    const conf = draftProfile?.confidence || 'medium';
    if (conf === 'high') {
      return 'bg-emerald-500/15 text-emerald-300 border-emerald-400/30';
    }
    if (conf === 'low') {
      return 'bg-amber-500/15 text-amber-300 border-amber-400/30';
    }
    return 'bg-cyan-500/15 text-cyan-200 border-cyan-400/30';
  }, [draftProfile?.confidence]);

  return (
    <div
      data-testid="onboarding-experience"
      data-onboarding-scroll="true"
      className="fixed inset-0 z-[120] overflow-y-auto bg-[#070B0E] text-[#F3F5F7] flex flex-col"
    >
      {/* Top Bar */}
      <header className="sticky top-0 z-20 border-b border-[#162028] bg-[#070B0E]/95 backdrop-blur-md">
        <div className="max-w-4xl mx-auto px-4 sm:px-6 h-16 flex items-center justify-between gap-4">
          <div className="flex items-center gap-3">
            <span className="font-display text-lg font-bold tracking-tight text-white">
              YouTu<span className="text-[#F28C28]">Max</span>
            </span>
            <span className="hidden sm:inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-[#10181E] border border-[#1E2C36] text-[11px] font-mono text-[#8DA2AF]">
              <Sparkles className="w-3 h-3 text-[#F28C28]" />
              {isRecalibrating ? 'Brand Auto-Detect' : 'Creator Calibration'}
            </span>
          </div>

          <div className="flex items-center gap-2 sm:gap-3">
            <span className="text-[11px] font-mono text-[#7D919E]">
              Step {stepNumber} of 3
            </span>
            {isRecalibrating && onSwitchToDeepWizard && (
              <button
                type="button"
                onClick={onSwitchToDeepWizard}
                className="hidden sm:inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[#10181E] border border-[#1E2C36] hover:border-[#2F4452] text-xs text-[#C5D4DD] cursor-pointer"
              >
                <SlidersHorizontal className="w-3.5 h-3.5 text-[#F28C28]" />
                Deep 7-Step Wizard
              </button>
            )}
            {isRecalibrating && onCancel ? (
              <button
                type="button"
                onClick={onCancel}
                className="inline-flex min-h-[44px] items-center gap-1 px-3 py-2 rounded-lg bg-[#10181E] border border-[#1E2C36] hover:border-[#2F4452] text-xs text-[#C5D4DD] cursor-pointer"
              >
                <X className="w-3.5 h-3.5" />
                Close
              </button>
            ) : (
              onSkip && (
                <button
                  type="button"
                  data-testid="onboarding-skip-btn"
                  onClick={() => void onSkip()}
                  className="inline-flex min-h-[44px] items-center gap-1.5 px-3 py-2 rounded-lg text-xs text-[#94A3B8] hover:text-white transition-colors cursor-pointer"
                >
                  <SkipForward className="w-3.5 h-3.5" />
                  Skip for now
                </button>
              )
            )}
          </div>
        </div>
      </header>

      {/* Main Content */}
      <main className="flex-1 max-w-4xl w-full mx-auto px-4 sm:px-6 py-8 sm:py-12">
        {/* Progress Stepper */}
        <div className="flex items-center gap-2 mb-8 text-xs font-mono">
          {[
            { num: 1, label: 'Pick Niche & Format', active: step === 'connect', done: step !== 'connect' },
            { num: 2, label: 'Open VideoRadar', active: step === 'review' || step === 'manual', done: false },
            { num: 3, label: 'Adapt First Reel', active: isConfirming, done: false },
          ].map((item, idx) => (
            <React.Fragment key={item.num}>
              <div
                className={`inline-flex items-center gap-2 px-3 py-1.5 rounded-full border ${
                  item.done
                    ? 'bg-emerald-500/10 border-emerald-500/30 text-emerald-300'
                    : item.active
                      ? 'bg-[#172129] border-[#F28C28]/60 text-white'
                      : 'bg-[#0C1217] border-[#1A252D] text-[#6B808E]'
                }`}
              >
                {item.done ? (
                  <Check className="w-3.5 h-3.5 text-emerald-400" />
                ) : (
                  <span className="text-[11px] font-bold">0{item.num}</span>
                )}
                <span>{item.label}</span>
              </div>
              {idx < 2 && <div className="h-px flex-1 bg-[#1A252D]" />}
            </React.Fragment>
          ))}
        </div>

        {/* ============================================================
            STEP 1 — LOCK CREATOR DNA & JUMP STRAIGHT TO VIDEORADAR
            ============================================================ */}
        {step === 'connect' && (
          <div className="space-y-6" data-testid="onboarding-step-connect">
            <div className="space-y-2.5 max-w-2xl">
              <p className="text-xs font-semibold uppercase tracking-[0.14em] text-[#F28C28]">
                60-Second Creator Setup
              </p>
              <h1 className="font-display text-2xl sm:text-4xl font-bold tracking-tight text-white">
                Lock your Creator DNA &amp; adapt your first viral Reel in 60 seconds
              </h1>
              <p className="text-sm sm:text-base text-[#95AAB7] leading-relaxed">
                Pick your niche and preferred format below to open VideoRadar pre-filtered for your lane, or drop your handle so we learn your voice first.
              </p>
            </div>

            {/* Instant 1-Tap Niche & Format Quick-Start (zero form friction) */}
            <div
              data-testid="onboarding-niche-quickstart-panel"
              className="bg-[#0D1418] border border-[#1C2A32] rounded-2xl p-5 sm:p-6 space-y-5"
            >
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <h2 className="text-sm font-semibold text-white">
                    1. Pick your niche
                  </h2>
                  <p className="text-xs text-[#8DA2AF]">
                    Calibrates your VideoRadar outliers and Express Adapt voice automatically.
                  </p>
                </div>
                <div className="flex items-center gap-2">
                  <label htmlFor="quickstart-language" className="text-[11px] font-mono text-[#8DA2AF]">
                    Language
                  </label>
                  <select
                    id="quickstart-language"
                    data-testid="onboarding-quickstart-language"
                    value={
                      LANGUAGE_OPTIONS.includes(contentOutputLanguage)
                        ? contentOutputLanguage
                        : 'English'
                    }
                    onChange={(e) => setContentOutputLanguage(e.target.value)}
                    className="min-h-[44px] bg-[#080D11] border border-[#24343E] focus:border-[#F28C28] rounded-lg px-3 py-2 text-base sm:text-xs text-white outline-none"
                  >
                    {LANGUAGE_OPTIONS.map((lang) => (
                      <option key={lang} value={lang}>
                        {lang}
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
                {ONBOARDING_QUICK_START_PRESETS.map((preset) => {
                  const selected = selectedQuickPresetId === preset.id;
                  return (
                    <button
                      key={preset.id}
                      type="button"
                      data-testid={`onboarding-quickstart-niche-${preset.id}`}
                      aria-pressed={selected}
                      disabled={isConfirming || isAnalyzing}
                      onClick={() => {
                        setSelectedQuickPresetId(preset.id);
                        setErrorMessage('');
                      }}
                      className={`min-h-[44px] px-3 py-2 rounded-xl border text-left text-xs font-medium transition-colors cursor-pointer ${
                        selected
                          ? 'bg-[#1D160B] border-[#F28C28] text-white'
                          : 'bg-[#080D11] border-[#1F2E38] text-[#B8C7D1] hover:border-[#354B59] hover:text-white'
                      }`}
                    >
                      {preset.label}
                    </button>
                  );
                })}
              </div>

              {/* Optional 1-Tap Preferred Format Quick-Pick */}
              <div className="space-y-2.5 pt-3 border-t border-[#1C2A32]">
                <div className="flex flex-wrap items-center justify-between gap-1">
                  <span className="text-xs font-semibold text-white">
                    2. How do you mostly shoot? <span className="font-normal text-[#8DA2AF]">(optional)</span>
                  </span>
                  {preferredFormat && (
                    <button
                      type="button"
                      onClick={() => setPreferredFormat('')}
                      className="min-h-[44px] sm:min-h-0 px-2 text-[11px] text-[#8DA2AF] hover:text-white cursor-pointer"
                    >
                      Show all formats
                    </button>
                  )}
                </div>
                <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
                  {ONBOARDING_FORMAT_QUICK_PICKS.map((fmt) => {
                    const selected = preferredFormat === fmt.id;
                    return (
                      <button
                        key={fmt.id}
                        type="button"
                        data-testid={`onboarding-format-pick-${fmt.id}`}
                        aria-pressed={selected}
                        disabled={isConfirming || isAnalyzing}
                        onClick={() =>
                          setPreferredFormat((prev) => (prev === fmt.id ? '' : fmt.id))
                        }
                        className={`min-h-[44px] px-3 py-2.5 rounded-xl border text-left transition-colors cursor-pointer ${
                          selected
                            ? 'bg-[#1D160B] border-[#F28C28] text-white'
                            : 'bg-[#080D11] border-[#1F2E38] text-[#B8C7D1] hover:border-[#354B59] hover:text-white'
                        }`}
                      >
                        <div className="text-xs font-semibold leading-tight">{fmt.label}</div>
                        <div className="mt-0.5 text-[11px] text-[#8DA2AF] leading-snug">
                          {fmt.shortDesc}
                        </div>
                      </button>
                    );
                  })}
                </div>
              </div>

              {/* Optional 1-line camera / voice setup */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div className="space-y-1">
                  <label
                    htmlFor="quickstart-camera-voice"
                    className="block text-[11px] font-medium text-[#95AAB7]"
                  >
                    Camera / setup <span className="text-[#6B808E]">(optional)</span>
                  </label>
                  <input
                    id="quickstart-camera-voice"
                    type="text"
                    value={gearFormat}
                    onChange={(e) => setGearFormat(e.target.value)}
                    placeholder="e.g. iPhone + clip-on mic, Sony FX3"
                    className="min-h-[44px] w-full bg-[#080D11] border border-[#24343E] focus:border-[#F28C28] rounded-xl px-3.5 py-2 text-base sm:text-xs text-white placeholder-[#556975] outline-none"
                  />
                </div>
                <div className="space-y-1">
                  <label
                    htmlFor="quickstart-tone-note"
                    className="block text-[11px] font-medium text-[#95AAB7]"
                  >
                    Voice / delivery vibe <span className="text-[#6B808E]">(optional)</span>
                  </label>
                  <input
                    id="quickstart-tone-note"
                    type="text"
                    value={voiceAndTone}
                    onChange={(e) => setVoiceAndTone(e.target.value)}
                    placeholder="e.g. Direct, calm, zero fluff"
                    className="min-h-[44px] w-full bg-[#080D11] border border-[#24343E] focus:border-[#F28C28] rounded-xl px-3.5 py-2 text-base sm:text-xs text-white placeholder-[#556975] outline-none"
                  />
                </div>
              </div>

              {(() => {
                const chosenPreset = findOnboardingQuickStartPreset(selectedQuickPresetId);
                if (!chosenPreset) return null;
                const chosenFormatLabel = preferredFormat
                  ? ONBOARDING_FORMAT_QUICK_PICKS.find((f) => f.id === preferredFormat)?.label
                  : null;
                return (
                  <div className="pt-3 border-t border-[#1C2A32] flex flex-col sm:flex-row items-stretch sm:items-center justify-between gap-3">
                    <p className="text-xs text-[#95AAB7] leading-relaxed">
                      Opens <strong className="text-white">VideoRadar</strong> tuned to{' '}
                      <strong className="text-white">{chosenPreset.primaryNiche}</strong>
                      {chosenFormatLabel ? (
                        <>
                          {' '}
                          · <strong className="text-[#F59E0B]">{chosenFormatLabel}</strong>
                        </>
                      ) : null}{' '}
                      ({contentOutputLanguage}) so you can adapt your first viral outlier immediately.
                    </p>
                    <button
                      type="button"
                      data-testid="onboarding-quickstart-launch-btn"
                      disabled={isConfirming}
                      onClick={() => {
                        clearLandingPlanSeed();
                        void handleConfirmAndLaunch({ quickStartPreset: chosenPreset });
                      }}
                      className="inline-flex items-center justify-center gap-2 min-h-[44px] px-5 py-2.5 rounded-xl bg-[#F59E0B] hover:bg-[#FBBF24] text-[#080D11] font-semibold text-sm transition-colors disabled:opacity-60 cursor-pointer shrink-0"
                    >
                      {isConfirming ? (
                        <Loader2 className="w-4 h-4 animate-spin" />
                      ) : (
                        <ArrowRight className="w-4 h-4" />
                      )}
                      <span>
                        {isConfirming ? 'Opening VideoRadar...' : 'Open VideoRadar & Adapt First Reel'}
                      </span>
                    </button>
                  </div>
                );
              })()}
              {errorMessage && selectedQuickPresetId && (
                <div
                  role="alert"
                  className="rounded-xl border border-rose-500/35 bg-rose-500/10 px-3.5 py-2.5 text-xs text-rose-200"
                >
                  {errorMessage}
                </div>
              )}
            </div>

            <div className="flex items-center gap-3 text-[11px] font-mono uppercase tracking-[0.12em] text-[#6B808E]">
              <span className="h-px flex-1 bg-[#1C2A32]" />
              <span>Or import from your handle</span>
              <span className="h-px flex-1 bg-[#1C2A32]" />
            </div>

            <form
              onSubmit={(e) => void handleAnalyzeBrand(e)}
              className="bg-[#0D1418] border border-[#1C2A32] rounded-2xl p-5 sm:p-7 space-y-5"
            >
              {/* Platform selector */}
              <div className="space-y-2">
                <span className="block text-xs font-medium text-[#C5D4DD]">
                  Primary platform or link
                </span>
                <div className="flex flex-wrap gap-2">
                  {(
                    [
                      { id: 'instagram', label: 'Instagram', icon: Instagram },
                      { id: 'youtube', label: 'YouTube', icon: Youtube },
                      { id: 'tiktok', label: 'TikTok', icon: Compass },
                      { id: 'website', label: 'Website / Brand URL', icon: Globe },
                    ] as const
                  ).map((opt) => {
                    const Icon = opt.icon;
                    const active = platform === opt.id;
                    return (
                      <button
                        key={opt.id}
                        type="button"
                        aria-pressed={active}
                        onClick={() => setPlatform(opt.id)}
                        className={`inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg border text-xs font-medium transition-colors cursor-pointer ${
                          active
                            ? 'bg-[#17232B] border-[#F28C28] text-white'
                            : 'bg-[#090F13] border-[#1F2E38] text-[#8DA2AF] hover:border-[#2F4452] hover:text-white'
                        }`}
                      >
                        <Icon className="w-3.5 h-3.5 text-[#F28C28]" />
                        <span>{opt.label}</span>
                      </button>
                    );
                  })}
                </div>
              </div>

              {/* Handle or URL */}
              <div className="space-y-2">
                <label
                  htmlFor="onboarding-brand-handle"
                  className="block text-xs font-medium text-[#C5D4DD]"
                >
                  {platform === 'instagram'
                    ? 'Instagram @handle or profile URL'
                    : platform === 'youtube'
                      ? 'YouTube @channel or channel URL'
                      : platform === 'tiktok'
                        ? 'TikTok @handle or profile URL'
                        : 'Brand website URL'}
                </label>
                <input
                  id="onboarding-brand-handle"
                  data-testid="onboarding-brand-handle-input"
                  type="text"
                  value={handleOrUrl}
                  onChange={(e) => {
                    setHandleOrUrl(e.target.value);
                    setErrorMessage('');
                  }}
                  placeholder={
                    platform === 'instagram'
                      ? '@yourhandle or https://instagram.com/yourhandle'
                      : platform === 'youtube'
                        ? 'https://youtube.com/@yourchannel'
                        : platform === 'tiktok'
                          ? 'https://tiktok.com/@yourhandle'
                          : 'https://yourbrand.com'
                  }
                  disabled={isAnalyzing}
                  className="w-full bg-[#080D11] border border-[#24343E] focus:border-[#F28C28] rounded-xl px-4 py-3 text-sm text-white placeholder-[#556975] outline-none transition-colors disabled:opacity-60"
                />
              </div>

              {/* Optional 1-line note */}
              <div className="space-y-2">
                <label
                  htmlFor="onboarding-brand-context"
                  className="block text-xs font-medium text-[#C5D4DD]"
                >
                  1-line description <span className="text-[#6B808E]">(optional)</span>
                </label>
                <input
                  id="onboarding-brand-context"
                  data-testid="onboarding-brand-note-input"
                  type="text"
                  value={optionalContext}
                  onChange={(e) => setOptionalContext(e.target.value)}
                  placeholder="e.g. I share simple high-protein recipes and weekly meal-prep guides"
                  disabled={isAnalyzing}
                  className="w-full bg-[#080D11] border border-[#24343E] focus:border-[#F28C28] rounded-xl px-4 py-2.5 text-sm text-white placeholder-[#556975] outline-none transition-colors disabled:opacity-60"
                />
              </div>

              {/* Live progress state */}
              {isAnalyzing && (
                <div
                  data-testid="onboarding-analyzing-progress"
                  className="rounded-xl bg-[#091015] border border-[#F28C28]/40 px-4 py-3.5 flex items-center gap-3"
                >
                  <Loader2 className="w-4 h-4 text-[#F28C28] animate-spin shrink-0" />
                  <div className="space-y-0.5">
                    <p className="text-xs font-semibold text-white">
                      {ANALYZE_PROGRESS_STAGES[analyzeStageIndex]}
                    </p>
                    <p className="text-[11px] text-[#7D919E]">
                      Read-only inspection — nothing is saved or triggered until you review and confirm.
                    </p>
                  </div>
                </div>
              )}

              {errorMessage && !selectedQuickPresetId && (
                <div
                  role="alert"
                  className="rounded-xl bg-rose-500/10 border border-rose-500/30 px-4 py-3 text-xs text-rose-200"
                >
                  {errorMessage}
                </div>
              )}

              <div className="flex flex-col sm:flex-row items-stretch sm:items-center justify-between gap-3 pt-2">
                <button
                  type="submit"
                  data-testid="onboarding-analyze-brand-btn"
                  disabled={isAnalyzing}
                  className="inline-flex items-center justify-center gap-2 px-5 py-3 rounded-xl bg-[#F28C28] hover:bg-[#ff9c3b] text-[#080D11] font-semibold text-sm transition-colors disabled:opacity-60 cursor-pointer"
                >
                  {isAnalyzing ? (
                    <Loader2 className="w-4 h-4 animate-spin" />
                  ) : (
                    <Sparkles className="w-4 h-4" />
                  )}
                  <span>{isAnalyzing ? 'Analyzing Brand...' : 'Analyze My Brand & Videos'}</span>
                </button>

                <button
                  type="button"
                  data-testid="onboarding-start-fresh-btn"
                  disabled={isAnalyzing}
                  onClick={handleStartFreshManual}
                  className="inline-flex items-center justify-center gap-2 px-4 py-3 rounded-xl bg-[#10181E] hover:bg-[#16222B] border border-[#22323D] text-xs sm:text-sm font-medium text-[#C5D4DD] hover:text-white transition-colors cursor-pointer"
                >
                  <span>I&apos;m starting fresh — enter manually</span>
                  <ArrowRight className="w-3.5 h-3.5" />
                </button>
              </div>
            </form>
          </div>
        )}

        {/* ============================================================
            STEP 2A — AI FINDINGS REVIEW CARD ("IS THIS CORRECT?")
            ============================================================ */}
        {step === 'review' && draftProfile && (
          <div className="space-y-6" data-testid="onboarding-step-review">
            <div className="flex flex-wrap items-start justify-between gap-4">
              <div className="space-y-2 max-w-2xl">
                <p className="text-xs font-semibold uppercase tracking-[0.14em] text-[#F28C28]">
                  Step 2 · Review AI Findings
                </p>
                <h1 className="font-display text-2xl sm:text-3xl font-bold tracking-tight text-white">
                  Here&apos;s what AI found — is this correct?
                </h1>
                <p className="text-sm text-[#95AAB7]">
                  Nothing has been saved yet. Confirm to train your 30-video niche engine and VideoRadar, add extra details, or edit manually.
                </p>
              </div>

              <button
                type="button"
                onClick={() => setStep('connect')}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[#0D1418] border border-[#1C2A32] hover:border-[#2E424F] text-xs text-[#95AAB7] hover:text-white cursor-pointer"
              >
                <ArrowLeft className="w-3.5 h-3.5" />
                Try another handle
              </button>
            </div>

            {/* High-Contrast Summary Card */}
            <section
              data-testid="onboarding-ai-summary-card"
              className="bg-[#0D1418] border border-[#1F303A] rounded-2xl p-5 sm:p-7 space-y-5"
            >
              <div className="flex flex-wrap items-start justify-between gap-3 pb-4 border-b border-[#18252E]">
                <div className="space-y-1">
                  <span className="text-[11px] font-mono uppercase tracking-wider text-[#7D919E]">
                    Brand &amp; Positioning
                  </span>
                  <h2 className="text-lg sm:text-xl font-semibold text-white">
                    {draftProfile.brandNameOrIdentity}
                  </h2>
                </div>
                <span
                  className={`inline-flex items-center px-2.5 py-1 rounded-full border text-[11px] font-mono capitalize ${confidenceStyle}`}
                >
                  {draftProfile.confidence} confidence
                </span>
              </div>

              <div className="grid grid-cols-1 md:grid-cols-2 gap-5">
                <div className="space-y-1.5">
                  <span className="text-[11px] font-mono uppercase tracking-wider text-[#7D919E]">
                    Business / What You Do
                  </span>
                  <p className="text-sm text-[#E5EDF2] leading-relaxed">
                    {draftProfile.businessModelAndOffer}
                  </p>
                </div>

                <div className="space-y-2">
                  <span className="text-[11px] font-mono uppercase tracking-wider text-[#7D919E]">
                    Primary Niche &amp; Secondary Niches
                  </span>
                  <div className="flex flex-wrap gap-1.5">
                    <span className="inline-flex items-center px-3 py-1 rounded-full bg-[#F28C28]/15 border border-[#F28C28]/50 text-xs font-semibold text-[#F8B26A]">
                      {draftProfile.primaryNiche}
                    </span>
                    {draftProfile.secondaryNiches.slice(0, 3).map((sec) => (
                      <span
                        key={sec}
                        className="inline-flex items-center px-2.5 py-1 rounded-full bg-[#131E25] border border-[#243642] text-xs text-[#C5D4DD]"
                      >
                        {sec}
                      </span>
                    ))}
                  </div>
                </div>

                <div className="space-y-1.5">
                  <span className="text-[11px] font-mono uppercase tracking-wider text-[#7D919E]">
                    Target Audience &amp; Content Language
                  </span>
                  <p className="text-sm text-[#E5EDF2] leading-relaxed">
                    {draftProfile.targetAudience}
                  </p>
                  <p className="inline-flex items-center gap-1.5 text-xs font-mono text-[#2DD4BF]">
                    <Globe className="w-3.5 h-3.5" />
                    Output Language: {draftProfile.contentOutputLanguage || 'English'}
                  </p>
                </div>

                <div className="space-y-1.5">
                  <span className="text-[11px] font-mono uppercase tracking-wider text-[#7D919E]">
                    Voice / Tone &amp; Detected Formats
                  </span>
                  <p className="text-sm text-[#E5EDF2] leading-relaxed">
                    {draftProfile.voiceAndTone}
                  </p>
                  {draftProfile.detectedFormats.length > 0 && (
                    <div className="flex flex-wrap gap-1.5 pt-1">
                      {draftProfile.detectedFormats.map((fmtId) => (
                        <span
                          key={fmtId}
                          className="px-2 py-0.5 rounded bg-[#111A21] border border-[#22323D] text-[11px] font-mono text-[#9BB0BD]"
                        >
                          {FORMAT_LABELS[fmtId] || fmtId}
                        </span>
                      ))}
                    </div>
                  )}
                </div>
              </div>

              {/* Top Spotted Winners (up to 3 grounded real posts) */}
              {draftProfile.topWinnerHighlights.length > 0 && (
                <div className="pt-4 border-t border-[#18252E] space-y-2.5">
                  <div className="flex items-center gap-1.5 text-[11px] font-mono uppercase tracking-wider text-[#F28C28]">
                    <Trophy className="w-3.5 h-3.5" />
                    <span>Top Spotted Winners From Your Account</span>
                  </div>
                  <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
                    {draftProfile.topWinnerHighlights.slice(0, 3).map((w, idx) => (
                      <div
                        key={`${w.titleOrHook}-${idx}`}
                        className="rounded-xl bg-[#090F14] border border-[#1B2933] p-3.5 space-y-1.5"
                      >
                        <div className="flex items-center justify-between gap-2">
                          <span className="text-[10px] font-mono uppercase text-[#7D919E]">
                            Winner #{idx + 1}
                          </span>
                          {w.views && w.views > 0 && (
                            <span className="text-[11px] font-mono text-[#2DD4BF]">
                              {formatCompactViews(w.views)}
                            </span>
                          )}
                        </div>
                        <p className="text-xs font-semibold text-white line-clamp-2">
                          {w.titleOrHook}
                        </p>
                        <p className="text-[11px] text-[#8DA2AF] leading-relaxed">
                          {w.whyItStoodOut}
                        </p>
                      </div>
                    ))}
                  </div>
                </div>
              )}

              {/* Evidence summary */}
              <div className="pt-3 border-t border-[#18252E]">
                <p className="text-xs text-[#7D919E] leading-relaxed">
                  <span className="font-mono text-[#9BB0BD]">Why AI inferred this:</span>{' '}
                  {draftProfile.evidenceSummary}
                </p>
              </div>
            </section>

            {/* Primary Decision Buttons */}
            <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-3">
              <button
                type="button"
                data-testid="onboarding-confirm-accurate-btn"
                onClick={() => setShowOptionalDetails(true)}
                className="inline-flex items-center justify-center gap-2 px-5 py-3 rounded-xl bg-[#F28C28] hover:bg-[#ff9c3b] text-[#080D11] font-semibold text-sm transition-colors cursor-pointer"
              >
                <CheckCircle2 className="w-4 h-4" />
                <span>Yes, this is accurate</span>
              </button>

              <button
                type="button"
                data-testid="onboarding-edit-manually-btn"
                onClick={() => {
                  populateFormFromDraft(draftProfile);
                  setStep('manual');
                }}
                className="inline-flex items-center justify-center gap-2 px-5 py-3 rounded-xl bg-[#10181E] hover:bg-[#17232B] border border-[#243642] text-sm font-medium text-[#E5EDF2] transition-colors cursor-pointer"
              >
                <Edit3 className="w-4 h-4 text-[#F28C28]" />
                <span>Not quite — edit manually</span>
              </button>
            </div>

            {/* Optional Extra Details Expansion Panel */}
            {showOptionalDetails && (
              <div
                data-testid="onboarding-optional-details-panel"
                className="bg-[#0B1217] border border-[#F28C28]/40 rounded-2xl p-5 sm:p-6 space-y-5"
              >
                <div className="space-y-1">
                  <h3 className="text-base font-semibold text-white">
                    Want to add more details before we train your AI?
                  </h3>
                  <p className="text-xs text-[#8DA2AF]">
                    Everything below is optional—launch immediately as-is or add extra context so Script Studio and your 30-video niche engine start sharper.
                  </p>
                </div>

                <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                  <div className="space-y-1.5">
                    <label
                      htmlFor="opt-extra-offer"
                      className="block text-xs font-medium text-[#C5D4DD]"
                    >
                      Extra business / offer context
                    </label>
                    <input
                      id="opt-extra-offer"
                      type="text"
                      value={extraOfferAddon}
                      onChange={(e) => setExtraOfferAddon(e.target.value)}
                      placeholder="e.g. Digital guide, coaching program, SaaS, or brand sponsorships"
                      className="w-full bg-[#080D11] border border-[#22323D] focus:border-[#F28C28] rounded-lg px-3.5 py-2 text-xs text-white placeholder-[#556975] outline-none"
                    />
                  </div>

                  <div className="space-y-1.5">
                    <label
                      htmlFor="opt-gear-setup"
                      className="block text-xs font-medium text-[#C5D4DD]"
                    >
                      Camera / gear setup
                    </label>
                    <input
                      id="opt-gear-setup"
                      type="text"
                      value={gearFormat}
                      onChange={(e) => setGearFormat(e.target.value)}
                      placeholder="e.g. Phone camera + clip-on mic, or mirrorless camera + desk light"
                      className="w-full bg-[#080D11] border border-[#22323D] focus:border-[#F28C28] rounded-lg px-3.5 py-2 text-xs text-white placeholder-[#556975] outline-none"
                    />
                  </div>

                  <div className="space-y-1.5">
                    <label
                      htmlFor="opt-taboo-words"
                      className="block text-xs font-medium text-[#C5D4DD]"
                    >
                      Taboo words / phrases to avoid (comma-separated)
                    </label>
                    <input
                      id="opt-taboo-words"
                      type="text"
                      value={tabooWordsText}
                      onChange={(e) => setTabooWordsText(e.target.value)}
                      placeholder="e.g. game-changer, unlock, crush it, hustle"
                      className="w-full bg-[#080D11] border border-[#22323D] focus:border-[#F28C28] rounded-lg px-3.5 py-2 text-xs text-white placeholder-[#556975] outline-none"
                    />
                  </div>

                  <div className="space-y-1.5">
                    <div className="flex items-center justify-between">
                      <label
                        htmlFor="opt-secondary-niche"
                        className="block text-xs font-medium text-[#C5D4DD]"
                      >
                        Secondary niches (up to 3)
                      </label>
                      <span className="text-[11px] font-mono text-[#7D919E]">
                        {secondaryNiches.length}/3
                      </span>
                    </div>
                    <div className="flex gap-2">
                      <input
                        id="opt-secondary-niche"
                        type="text"
                        value={secondaryNicheDraft}
                        disabled={secondaryNiches.length >= 3}
                        onChange={(e) => setSecondaryNicheDraft(e.target.value)}
                        onKeyDown={(e) => {
                          if (e.key === 'Enter') {
                            e.preventDefault();
                            handleAddSecondaryNiche();
                          }
                        }}
                        placeholder={
                          secondaryNiches.length >= 3
                            ? 'Max 3 secondary niches reached'
                            : 'Add a secondary niche...'
                        }
                        className="flex-1 bg-[#080D11] border border-[#22323D] focus:border-[#F28C28] rounded-lg px-3 py-2 text-xs text-white placeholder-[#556975] outline-none disabled:opacity-50"
                      />
                      <button
                        type="button"
                        disabled={secondaryNiches.length >= 3 || !secondaryNicheDraft.trim()}
                        onClick={handleAddSecondaryNiche}
                        aria-label="Add secondary niche"
                        className="px-3 py-2 rounded-lg bg-[#16222B] border border-[#263844] text-xs text-white disabled:opacity-40 cursor-pointer"
                      >
                        <Plus className="w-3.5 h-3.5" />
                      </button>
                    </div>
                    {secondaryNiches.length > 0 && (
                      <div className="flex flex-wrap gap-1.5 pt-1">
                        {secondaryNiches.map((n) => (
                          <span
                            key={n}
                            className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full bg-[#131E25] border border-[#243642] text-[11px] text-[#C5D4DD]"
                          >
                            {n}
                            <button
                              type="button"
                              onClick={() => handleRemoveSecondaryNiche(n)}
                              aria-label={`Remove ${n}`}
                              className="text-[#7D919E] hover:text-rose-400 cursor-pointer"
                            >
                              <X className="w-3 h-3" />
                            </button>
                          </span>
                        ))}
                      </div>
                    )}
                  </div>
                </div>

                <div className="space-y-1.5">
                  <label
                    htmlFor="opt-custom-rules"
                    className="block text-xs font-medium text-[#C5D4DD]"
                  >
                    Custom AI rules / notes
                  </label>
                  <textarea
                    id="opt-custom-rules"
                    rows={2}
                    value={extraNotes}
                    onChange={(e) => setExtraNotes(e.target.value)}
                    placeholder="e.g. Keep hooks under 6 words, never use clickbait countdowns, always ground tips in studio examples"
                    className="w-full bg-[#080D11] border border-[#22323D] focus:border-[#F28C28] rounded-lg px-3.5 py-2 text-xs text-white placeholder-[#556975] outline-none resize-none"
                  />
                </div>

                {errorMessage && (
                  <div
                    role="alert"
                    className="rounded-xl bg-rose-500/10 border border-rose-500/30 px-4 py-2.5 text-xs text-rose-200"
                  >
                    {errorMessage}
                  </div>
                )}

                <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-3 pt-1">
                  <button
                    type="button"
                    data-testid="onboarding-save-details-launch-btn"
                    disabled={isConfirming}
                    onClick={() => void handleConfirmAndLaunch({ useDraftAsIs: false })}
                    className="inline-flex items-center justify-center gap-2 px-5 py-3 rounded-xl bg-[#F28C28] hover:bg-[#ff9c3b] text-[#080D11] font-semibold text-sm transition-colors disabled:opacity-60 cursor-pointer"
                  >
                    {isConfirming ? (
                      <Loader2 className="w-4 h-4 animate-spin" />
                    ) : (
                      <Check className="w-4 h-4" />
                    )}
                    <span>{isConfirming ? 'Launching...' : 'Save Added Details & Launch'}</span>
                  </button>

                  <button
                    type="button"
                    data-testid="onboarding-launch-as-is-btn"
                    disabled={isConfirming}
                    onClick={() => void handleConfirmAndLaunch({ useDraftAsIs: true })}
                    className="inline-flex items-center justify-center gap-2 px-5 py-3 rounded-xl bg-[#10181E] hover:bg-[#17232B] border border-[#243642] text-sm font-medium text-white transition-colors disabled:opacity-60 cursor-pointer"
                  >
                    <span>Launch Workspace &amp; Train AI</span>
                    <ArrowRight className="w-4 h-4 text-[#F28C28]" />
                  </button>
                </div>
              </div>
            )}
          </div>
        )}

        {/* ============================================================
            STEP 2B — MANUAL EDIT / START FRESH FORM
            ============================================================ */}
        {step === 'manual' && (
          <div className="space-y-6" data-testid="onboarding-manual-form">
            <div className="flex flex-wrap items-start justify-between gap-4">
              <div className="space-y-2 max-w-2xl">
                <p className="text-xs font-semibold uppercase tracking-[0.14em] text-[#F28C28]">
                  Step 2 · Customize Your Creator DNA
                </p>
                <h1 className="font-display text-2xl sm:text-3xl font-bold tracking-tight text-white">
                  {draftProfile ? 'Edit your brand & niche details' : 'Set up your brand manually'}
                </h1>
                <p className="text-sm text-[#95AAB7]">
                  Every field here directly calibrates your 30-video niche learner, VideoRadar language filter, and Script Studio voice.
                </p>
              </div>

              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => setStep(draftProfile ? 'review' : 'connect')}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[#0D1418] border border-[#1C2A32] hover:border-[#2E424F] text-xs text-[#95AAB7] hover:text-white cursor-pointer"
                >
                  <ArrowLeft className="w-3.5 h-3.5" />
                  Back
                </button>
                <button
                  type="button"
                  data-testid="onboarding-clear-fields-btn"
                  onClick={handleClearAllFields}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[#0D1418] border border-[#1C2A32] hover:border-rose-500/40 text-xs text-[#95AAB7] hover:text-rose-300 cursor-pointer"
                >
                  <RotateCcw className="w-3.5 h-3.5" />
                  Clear all fields
                </button>
              </div>
            </div>

            {insufficientDataBanner && (
              <div
                data-testid="onboarding-insufficient-data-banner"
                className="rounded-xl bg-amber-500/10 border border-amber-400/35 px-4 py-3 text-xs text-amber-200 leading-relaxed"
              >
                {insufficientDataBanner}
              </div>
            )}

            <form
              onSubmit={(e) => {
                e.preventDefault();
                void handleConfirmAndLaunch({ useDraftAsIs: false });
              }}
              className="bg-[#0D1418] border border-[#1C2A32] rounded-2xl p-5 sm:p-7 space-y-5"
            >
              {/* Primary Niche + quick suggestions */}
              <div className="space-y-2">
                <label
                  htmlFor="manual-primary-niche"
                  className="block text-xs font-semibold text-white"
                >
                  Primary Niche <span className="text-[#F28C28]">*</span>
                </label>
                <input
                  id="manual-primary-niche"
                  data-testid="onboarding-manual-primary-niche"
                  type="text"
                  required
                  value={primaryNiche}
                  onChange={(e) => {
                    setPrimaryNiche(e.target.value);
                    setErrorMessage('');
                  }}
                  placeholder="e.g. Cinematic Filmmaking, Strength Training, SaaS Growth"
                  className="w-full bg-[#080D11] border border-[#24343E] focus:border-[#F28C28] rounded-xl px-4 py-2.5 text-sm text-white placeholder-[#556975] outline-none"
                />
                <div className="flex flex-wrap gap-1.5 pt-1">
                  {QUICK_NICHE_SUGGESTIONS.map((s) => (
                    <button
                      key={s}
                      type="button"
                      onClick={() => {
                        setPrimaryNiche(s);
                        setErrorMessage('');
                      }}
                      className={`px-2.5 py-1 rounded-full border text-[11px] transition-colors cursor-pointer ${
                        primaryNiche.toLowerCase() === s.toLowerCase()
                          ? 'bg-[#F28C28]/15 border-[#F28C28] text-[#F8B26A]'
                          : 'bg-[#090F13] border-[#1D2B34] text-[#8DA2AF] hover:border-[#2F4452] hover:text-white'
                      }`}
                    >
                      {s}
                    </button>
                  ))}
                </div>
              </div>

              {/* Secondary Niches (cap 3) + Allocation Mode */}
              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                <div className="space-y-2">
                  <div className="flex items-center justify-between">
                    <label
                      htmlFor="manual-secondary-niche"
                      className="block text-xs font-medium text-[#C5D4DD]"
                    >
                      Secondary Niches (up to 3)
                    </label>
                    <span className="text-[11px] font-mono text-[#7D919E]">
                      {secondaryNiches.length}/3
                    </span>
                  </div>
                  <div className="flex gap-2">
                    <input
                      id="manual-secondary-niche"
                      data-testid="onboarding-manual-secondary-input"
                      type="text"
                      value={secondaryNicheDraft}
                      disabled={secondaryNiches.length >= 3}
                      onChange={(e) => setSecondaryNicheDraft(e.target.value)}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter') {
                          e.preventDefault();
                          handleAddSecondaryNiche();
                        }
                      }}
                      placeholder={
                        secondaryNiches.length >= 3
                          ? 'Maximum 3 reached'
                          : 'e.g. Quick Tips, Behind the Scenes'
                      }
                      className="flex-1 bg-[#080D11] border border-[#24343E] focus:border-[#F28C28] rounded-xl px-3.5 py-2 text-xs text-white placeholder-[#556975] outline-none disabled:opacity-50"
                    />
                    <button
                      type="button"
                      disabled={secondaryNiches.length >= 3 || !secondaryNicheDraft.trim()}
                      onClick={handleAddSecondaryNiche}
                      aria-label="Add secondary niche"
                      className="px-3.5 py-2 rounded-xl bg-[#16222B] border border-[#263844] text-xs text-white disabled:opacity-40 cursor-pointer"
                    >
                      <Plus className="w-3.5 h-3.5" />
                    </button>
                  </div>
                  {secondaryNiches.length > 0 && (
                    <div className="flex flex-wrap gap-1.5">
                      {secondaryNiches.map((n) => (
                        <span
                          key={n}
                          className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full bg-[#131E25] border border-[#243642] text-xs text-[#C5D4DD]"
                        >
                          {n}
                          <button
                            type="button"
                            onClick={() => handleRemoveSecondaryNiche(n)}
                            aria-label={`Remove ${n}`}
                            className="text-[#7D919E] hover:text-rose-400 cursor-pointer"
                          >
                            <X className="w-3 h-3" />
                          </button>
                        </span>
                      ))}
                    </div>
                  )}
                </div>

                <div className="space-y-2">
                  <span className="block text-xs font-medium text-[#C5D4DD]">
                    30-Video Learning Split
                  </span>
                  <div className="grid grid-cols-2 gap-2">
                    {(
                      [
                        { id: 'weighted', label: '70/30 Weighted', desc: 'Primary focus' },
                        { id: 'balanced', label: 'Balanced Split', desc: 'Equal across niches' },
                      ] as const
                    ).map((m) => (
                      <button
                        key={m.id}
                        type="button"
                        aria-pressed={nicheAllocationMode === m.id}
                        onClick={() => setNicheAllocationMode(m.id)}
                        className={`text-left px-3 py-2 rounded-xl border transition-colors cursor-pointer ${
                          nicheAllocationMode === m.id
                            ? 'bg-[#17232B] border-[#F28C28] text-white'
                            : 'bg-[#080D11] border-[#22323D] text-[#8DA2AF] hover:border-[#2F4452]'
                        }`}
                      >
                        <div className="text-xs font-semibold">{m.label}</div>
                        <div className="text-[10px] text-[#7D919E]">{m.desc}</div>
                      </button>
                    ))}
                  </div>
                </div>
              </div>

              {/* Brand & Business */}
              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                <div className="space-y-1.5">
                  <label
                    htmlFor="manual-brand-summary"
                    className="block text-xs font-medium text-[#C5D4DD]"
                  >
                    Brand &amp; Positioning
                  </label>
                  <input
                    id="manual-brand-summary"
                    data-testid="onboarding-manual-brand-summary"
                    type="text"
                    value={brandSummary}
                    onChange={(e) => setBrandSummary(e.target.value)}
                    placeholder="e.g. Strength coach helping busy professionals stay consistent in 20 minutes"
                    className="w-full bg-[#080D11] border border-[#24343E] focus:border-[#F28C28] rounded-xl px-3.5 py-2.5 text-sm text-white placeholder-[#556975] outline-none"
                  />
                </div>

                <div className="space-y-1.5">
                  <label
                    htmlFor="manual-business-offer"
                    className="block text-xs font-medium text-[#C5D4DD]"
                  >
                    Business / What You Do or Sell
                  </label>
                  <input
                    id="manual-business-offer"
                    data-testid="onboarding-manual-business-offer"
                    type="text"
                    value={businessModelAndOffer}
                    onChange={(e) => setBusinessModelAndOffer(e.target.value)}
                    placeholder="e.g. 1-on-1 coaching, SaaS founder, or Building personal audience"
                    className="w-full bg-[#080D11] border border-[#24343E] focus:border-[#F28C28] rounded-xl px-3.5 py-2.5 text-sm text-white placeholder-[#556975] outline-none"
                  />
                </div>
              </div>

              {/* Audience & Language */}
              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                <div className="space-y-1.5">
                  <label
                    htmlFor="manual-audience"
                    className="block text-xs font-medium text-[#C5D4DD]"
                  >
                    Target Audience
                  </label>
                  <input
                    id="manual-audience"
                    data-testid="onboarding-manual-audience"
                    type="text"
                    value={targetAudience}
                    onChange={(e) => setTargetAudience(e.target.value)}
                    placeholder="e.g. Busy founders, everyday athletes, or first-time home cooks"
                    className="w-full bg-[#080D11] border border-[#24343E] focus:border-[#F28C28] rounded-xl px-3.5 py-2.5 text-sm text-white placeholder-[#556975] outline-none"
                  />
                </div>

                <div className="space-y-1.5">
                  <label
                    htmlFor="manual-language"
                    className="block text-xs font-medium text-[#C5D4DD]"
                  >
                    Content Output Language (auto-filters VideoRadar)
                  </label>
                  <select
                    id="manual-language"
                    data-testid="onboarding-manual-language"
                    value={
                      LANGUAGE_OPTIONS.includes(contentOutputLanguage)
                        ? contentOutputLanguage
                        : 'English'
                    }
                    onChange={(e) => setContentOutputLanguage(e.target.value)}
                    className="w-full bg-[#080D11] border border-[#24343E] focus:border-[#F28C28] rounded-xl px-3.5 py-2.5 text-sm text-white outline-none"
                  >
                    {LANGUAGE_OPTIONS.map((lang) => (
                      <option key={lang} value={lang}>
                        {lang}
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              {/* Optional On-Camera Persona */}
              <div className="space-y-1.5" data-testid="onboarding-manual-persona-section">
                <span className="block text-xs font-medium text-[#C5D4DD]">
                  On-Camera Persona{' '}
                  <span className="text-[#64748B] font-normal">(Optional)</span>
                </span>
                <div className="flex flex-wrap items-center gap-2" role="radiogroup" aria-label="On-Camera Persona">
                  {CREATOR_ON_CAMERA_PERSONA_OPTIONS.map((opt) => {
                    const isSelected = creatorPersona === opt.id;
                    return (
                      <button
                        key={opt.id}
                        type="button"
                        role="radio"
                        aria-checked={isSelected}
                        data-testid={`onboarding-persona-pill-${opt.id}`}
                        onClick={() => setCreatorPersona(opt.id)}
                        className={`min-h-[44px] sm:min-h-[36px] px-3 py-1.5 rounded-xl border text-xs font-medium transition-colors cursor-pointer ${
                          isSelected
                            ? 'bg-[#F28C28]/15 border-[#F28C28]/60 text-[#FDE3C2]'
                            : 'bg-[#080D11] border-[#24343E] text-[#9EB2BE] hover:text-white'
                        }`}
                      >
                        {opt.label}
                      </button>
                    );
                  })}
                </div>
                <p className="text-[11px] text-[#7D93A0]">
                  Optional — guides VideoRadar toward relatable on-camera creators (~65% tuned, ~35% broad discovery). Change or clear anytime.
                </p>
              </div>

              {/* Voice, Gear, Taboo Words */}
              <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
                <div className="space-y-1.5">
                  <label
                    htmlFor="manual-voice"
                    className="block text-xs font-medium text-[#C5D4DD]"
                  >
                    Voice &amp; Tone
                  </label>
                  <input
                    id="manual-voice"
                    type="text"
                    value={voiceAndTone}
                    onChange={(e) => setVoiceAndTone(e.target.value)}
                    placeholder="e.g. Direct, calm, proof-driven"
                    className="w-full bg-[#080D11] border border-[#24343E] focus:border-[#F28C28] rounded-xl px-3.5 py-2.5 text-xs text-white placeholder-[#556975] outline-none"
                  />
                </div>

                <div className="space-y-1.5">
                  <label
                    htmlFor="manual-gear"
                    className="block text-xs font-medium text-[#C5D4DD]"
                  >
                    Camera / Gear Setup
                  </label>
                  <input
                    id="manual-gear"
                    type="text"
                    value={gearFormat}
                    onChange={(e) => setGearFormat(e.target.value)}
                    placeholder="e.g. Phone + clip-on mic, or mirrorless camera + window light"
                    className="w-full bg-[#080D11] border border-[#24343E] focus:border-[#F28C28] rounded-xl px-3.5 py-2.5 text-xs text-white placeholder-[#556975] outline-none"
                  />
                </div>

                <div className="space-y-1.5">
                  <label
                    htmlFor="manual-taboo"
                    className="block text-xs font-medium text-[#C5D4DD]"
                  >
                    Taboo Words (comma-separated)
                  </label>
                  <input
                    id="manual-taboo"
                    type="text"
                    value={tabooWordsText}
                    onChange={(e) => setTabooWordsText(e.target.value)}
                    placeholder="e.g. game-changer, hustle, secret"
                    className="w-full bg-[#080D11] border border-[#24343E] focus:border-[#F28C28] rounded-xl px-3.5 py-2.5 text-xs text-white placeholder-[#556975] outline-none"
                  />
                </div>
              </div>

              <div className="space-y-1.5">
                <label
                  htmlFor="manual-extra-notes"
                  className="block text-xs font-medium text-[#C5D4DD]"
                >
                  Custom AI Rules / Extra Details (optional)
                </label>
                <textarea
                  id="manual-extra-notes"
                  rows={2}
                  value={extraNotes}
                  onChange={(e) => setExtraNotes(e.target.value)}
                  placeholder="Any guardrails, signature series, or positioning rules you want the AI to follow"
                  className="w-full bg-[#080D11] border border-[#24343E] focus:border-[#F28C28] rounded-xl px-3.5 py-2 text-xs text-white placeholder-[#556975] outline-none resize-none"
                />
              </div>

              {errorMessage && (
                <div
                  role="alert"
                  className="rounded-xl bg-rose-500/10 border border-rose-500/30 px-4 py-3 text-xs text-rose-200"
                >
                  {errorMessage}
                </div>
              )}

              <div className="flex flex-col sm:flex-row items-stretch sm:items-center justify-between gap-3 pt-2">
                <p className="text-xs text-[#7D919E]">
                  Confirming saves Creator DNA to your active profile and launches your 30-video learner in the background.
                </p>
                <div className="flex flex-wrap items-center gap-2 shrink-0">
                  <button
                    type="button"
                    data-testid="onboarding-launch-war-room-btn"
                    disabled={isConfirming}
                    onClick={async () => {
                      await handleConfirmAndLaunch({ useDraftAsIs: false });
                      window.setTimeout(() => {
                        window.dispatchEvent(
                          new CustomEvent('youtumax:launch-starter-war-room', {
                            detail: { niche: primaryNiche.trim() },
                          })
                        );
                      }, 350);
                    }}
                    className="inline-flex items-center justify-center gap-2 px-4 py-3 rounded-xl border border-[#F28C28]/45 bg-[#F28C28]/12 hover:bg-[#F28C28]/20 text-[#F3F5F7] font-semibold text-xs sm:text-sm transition-colors disabled:opacity-60 cursor-pointer"
                  >
                    <Sparkles className="w-4 h-4 text-[#F28C28]" />
                    <span>Launch Starter Workspace</span>
                  </button>
                  <button
                    type="submit"
                    data-testid="onboarding-manual-save-btn"
                    disabled={isConfirming}
                    className="inline-flex items-center justify-center gap-2 px-6 py-3 rounded-xl bg-[#F28C28] hover:bg-[#ff9c3b] text-[#080D11] font-semibold text-sm transition-colors disabled:opacity-60 shrink-0 cursor-pointer"
                  >
                    {isConfirming ? (
                      <Loader2 className="w-4 h-4 animate-spin" />
                    ) : (
                      <Sparkles className="w-4 h-4" />
                    )}
                    <span>{isConfirming ? 'Saving & Launching...' : 'Save & Train AI'}</span>
                  </button>
                </div>
              </div>
            </form>
          </div>
        )}
      </main>
    </div>
  );
};
