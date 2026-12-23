import React, { useEffect, useMemo, useRef, useState } from 'react';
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
import { useLanguage } from '../i18n/LanguageContext';
import { UI_LANGUAGE_META, type UiLanguage } from '../i18n/supportedLanguages';
import {
  CANONICAL_CONTENT_LANGUAGES,
  CANONICAL_QUICK_NICHE_CHIPS,
  getLocalizedContentLanguageLabel,
  getLocalizedFormatDescription,
  getLocalizedFormatLabel,
  getLocalizedNicheLabel,
  getLocalizedQuickStartPresetLabel,
} from '../i18n/nicheLabels';
import { LanguageSwitcher } from './LanguageSwitcher';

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

const CANONICAL_CONTENT_LANGUAGE_VALUES: readonly string[] = CANONICAL_CONTENT_LANGUAGES.map(
  (item) => item.canonicalValue
);

const ANALYZE_PROGRESS_STAGE_KEYS = [
  'public.onboarding.guided.stageReading',
  'public.onboarding.guided.stageSpotting',
] as const;

function formatCompactViewsNumber(views?: number): string {
  if (!views || !Number.isFinite(views) || views <= 0) return '';
  if (views >= 1_000_000) return `${(views / 1_000_000).toFixed(1).replace(/\.0$/, '')}M`;
  if (views >= 1_000) return `${(views / 1_000).toFixed(1).replace(/\.0$/, '')}K`;
  return `${Math.round(views)}`;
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
  const { language, t } = useLanguage();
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
  const savedContentLanguage =
    activeProfileRecord?.personalization?.identityVoice?.contentOutputLanguage || '';
  const userEditedContentLanguageRef = useRef<boolean>(Boolean(savedContentLanguage));
  const [contentOutputLanguage, setContentOutputLanguage] = useState<string>(
    () => savedContentLanguage || UI_LANGUAGE_META[language]?.englishName || 'English'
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
      setAnalyzeStageIndex((prev) => (prev + 1) % ANALYZE_PROGRESS_STAGE_KEYS.length);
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
    setContentOutputLanguage(UI_LANGUAGE_META[language]?.englishName || 'English');
    userEditedContentLanguageRef.current = false;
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
      setErrorMessage(t('public.onboarding.guided.errors.enterHandleOrNote'));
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
        throw new Error(data.error || t('errors.ONBOARDING_ANALYZE_FAILED'));
      }

      if (data.analysisStatus === 'analyzed' && data.draftProfile) {
        const draft = data.draftProfile as GuidedDraftBrandProfile;
        setDraftProfile(draft);
        populateFormFromDraft(draft);
        setShowOptionalDetails(false);
        setStep('review');
      } else {
        setDraftProfile(null);
        setInsufficientDataBanner(data.message || t('errors.ONBOARDING_INSUFFICIENT_DATA'));
        setStep('manual');
      }
    } catch (err) {
      setErrorMessage(
        err instanceof Error ? err.message : t('errors.ONBOARDING_ANALYZE_FAILED')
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
      setErrorMessage(t('public.onboarding.guided.errors.enterPrimaryNiche'));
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
        throw new Error(data.error || t('errors.ONBOARDING_SAVE_FAILED'));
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
        err instanceof Error ? err.message : t('public.onboarding.guided.errors.saveFailed')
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
      return 'bg-sky-500/15 text-sky-300 border-sky-400/30';
    }
    return 'bg-cyan-500/15 text-cyan-200 border-cyan-400/30';
  }, [draftProfile?.confidence]);

  const handleHeaderLanguageSelected = (nextLang: UiLanguage) => {
    if (!userEditedContentLanguageRef.current) {
      setContentOutputLanguage(UI_LANGUAGE_META[nextLang]?.englishName || 'English');
    }
  };

  return (
    <div
      data-testid="onboarding-experience"
      data-onboarding-scroll="true"
      className="fixed inset-0 z-[120] overflow-y-auto overflow-x-clip bg-[#08090a] text-[#f7f8f8] flex flex-col"
    >
      {/* Top Bar */}
      <header className="sticky top-0 z-20 border-b border-white/[0.08] bg-[#08090a]/95 backdrop-blur-md">
        <div className="max-w-4xl mx-auto px-4 sm:px-6 min-h-[64px] py-2 flex items-center justify-between gap-2 sm:gap-4">
          <div className="flex items-center gap-2.5 min-w-0">
            <span className="font-display text-lg font-bold tracking-tight text-white shrink-0">
              YouTu<span className="text-[#38bdf8]">Max</span>
            </span>
            <span className="hidden sm:inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-[#111215] border border-white/[0.09] text-[11px] font-mono text-[#8a8f98] truncate">
              <Sparkles className="w-3 h-3 text-[#8b5cf6] shrink-0" />
              {isRecalibrating
                ? t('public.onboarding.guided.brandAutoDetect')
                : t('public.onboarding.guided.creatorCalibration')}
            </span>
          </div>

          <div className="flex items-center gap-1.5 sm:gap-2.5 shrink-0">
            <LanguageSwitcher
              variant="compact"
              align="right"
              onLanguageSelected={handleHeaderLanguageSelected}
            />
            <span className="hidden min-[420px]:inline text-[11px] font-mono text-[#8a8f98] whitespace-nowrap">
              {t('public.onboarding.guided.stepOf', { step: stepNumber })}
            </span>
            {isRecalibrating && onSwitchToDeepWizard && (
              <button
                type="button"
                onClick={onSwitchToDeepWizard}
                className="hidden sm:inline-flex min-h-[44px] items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[#111215] border border-white/[0.09] hover:border-white/[0.18] text-xs text-[#d0d6e0] cursor-pointer whitespace-nowrap"
              >
                <SlidersHorizontal className="w-3.5 h-3.5 text-[#38bdf8]" />
                {t('public.onboarding.guided.deepWizard')}
              </button>
            )}
            {isRecalibrating && onCancel ? (
              <button
                type="button"
                onClick={onCancel}
                className="inline-flex min-h-[44px] items-center gap-1 px-3 py-2 rounded-lg bg-[#111215] border border-white/[0.09] hover:border-white/[0.18] text-xs text-[#d0d6e0] cursor-pointer whitespace-nowrap"
              >
                <X className="w-3.5 h-3.5" />
                {t('public.onboarding.guided.close')}
              </button>
            ) : (
              onSkip && (
                <button
                  type="button"
                  data-testid="onboarding-skip-btn"
                  onClick={() => void onSkip()}
                  className="inline-flex min-h-[44px] items-center gap-1.5 px-2.5 sm:px-3 py-2 rounded-lg text-xs text-[#8a8f98] hover:text-white transition-colors cursor-pointer whitespace-nowrap"
                >
                  <SkipForward className="w-3.5 h-3.5 shrink-0" />
                  <span>{t('public.onboarding.guided.skipForNow')}</span>
                </button>
              )
            )}
          </div>
        </div>
      </header>

      {/* Main Content */}
      <main className="flex-1 max-w-4xl w-full mx-auto px-4 sm:px-6 py-8 sm:py-12">
        {/* Progress Stepper */}
        <div className="flex flex-wrap items-center gap-2 mb-8 text-xs font-mono">
          {[
            {
              num: 1,
              label: t('public.onboarding.guided.stepper1'),
              active: step === 'connect',
              done: step !== 'connect',
            },
            {
              num: 2,
              label: t('public.onboarding.guided.stepper2'),
              active: step === 'review' || step === 'manual',
              done: false,
            },
            {
              num: 3,
              label: t('public.onboarding.guided.stepper3'),
              active: isConfirming,
              done: false,
            },
          ].map((item, idx) => (
            <React.Fragment key={item.num}>
              <div
                className={`inline-flex items-center gap-2 px-3 py-1.5 rounded-full border ${
                  item.done
                    ? 'bg-emerald-500/10 border-emerald-500/30 text-emerald-300'
                    : item.active
                      ? 'bg-[#191a1f] border-[#38bdf8]/60 text-white'
                      : 'bg-[#111215] border-white/[0.09] text-[#8a8f98]'
                }`}
              >
                {item.done ? (
                  <Check className="w-3.5 h-3.5 text-emerald-400 shrink-0" />
                ) : (
                  <span className="text-[11px] font-bold">0{item.num}</span>
                )}
                <span>{item.label}</span>
              </div>
              {idx < 2 && <div className="hidden sm:block h-px flex-1 bg-white/[0.09]" />}
            </React.Fragment>
          ))}
        </div>

        {/* ============================================================
            STEP 1 — LOCK CREATOR DNA & JUMP STRAIGHT TO VIDEORADAR
            ============================================================ */}
        {step === 'connect' && (
          <div className="space-y-6" data-testid="onboarding-step-connect">
            <div className="space-y-2.5 max-w-2xl">
              <p className="text-xs font-semibold uppercase tracking-[0.14em] text-[#38bdf8]">
                {t('public.onboarding.guided.eyebrow')}
              </p>
              <h1 className="font-display text-2xl sm:text-4xl font-bold tracking-tight text-white">
                {t('public.onboarding.guided.headline')}
              </h1>
              <p className="text-sm sm:text-base text-[#8a8f98] leading-relaxed">
                {t('public.onboarding.guided.subheadline')}
              </p>
            </div>

            {/* Instant 1-Tap Niche & Format Quick-Start (zero form friction) */}
            <div
              data-testid="onboarding-niche-quickstart-panel"
              className="bg-[#111215] border border-white/[0.09] rounded-2xl p-5 sm:p-6 space-y-5"
            >
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <h2 className="text-sm font-semibold text-white">
                    {t('public.onboarding.guided.pickNicheTitle')}
                  </h2>
                  <p className="text-xs text-[#8a8f98]">
                    {t('public.onboarding.guided.pickNicheSub')}
                  </p>
                </div>
                <div className="flex items-center gap-2">
                  <label htmlFor="quickstart-language" className="text-[11px] font-mono text-[#8a8f98]">
                    {t('public.onboarding.guided.contentLangLabel')}
                  </label>
                  <select
                    id="quickstart-language"
                    data-testid="onboarding-quickstart-language"
                    value={
                      CANONICAL_CONTENT_LANGUAGE_VALUES.includes(contentOutputLanguage)
                        ? contentOutputLanguage
                        : 'English'
                    }
                    onChange={(e) => {
                      userEditedContentLanguageRef.current = true;
                      setContentOutputLanguage(e.target.value);
                    }}
                    className="min-h-[44px] bg-[#191a1f] border border-white/[0.12] focus:border-[#38bdf8] rounded-lg px-3 py-2 text-base sm:text-xs text-white outline-none"
                  >
                    {CANONICAL_CONTENT_LANGUAGES.map((langOpt) => (
                      <option key={langOpt.id} value={langOpt.canonicalValue}>
                        {getLocalizedContentLanguageLabel(langOpt.canonicalValue, t)}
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
                          ? 'bg-[#191a1f] border-[#38bdf8] text-white'
                          : 'bg-[#08090a] border-white/[0.09] text-[#d0d6e0] hover:border-white/[0.2] hover:text-white'
                      }`}
                    >
                      {getLocalizedQuickStartPresetLabel(preset.id, t, preset.label)}
                    </button>
                  );
                })}
              </div>

              {/* Optional 1-Tap Preferred Format Quick-Pick */}
              <div className="space-y-2.5 pt-3 border-t border-white/[0.09]">
                <div className="flex flex-wrap items-center justify-between gap-1">
                  <span className="text-xs font-semibold text-white">
                    {t('public.onboarding.guided.shootFormatTitle')}{' '}
                    <span className="font-normal text-[#8a8f98]">
                      {t('public.onboarding.guided.optional')}
                    </span>
                  </span>
                  {preferredFormat && (
                    <button
                      type="button"
                      onClick={() => setPreferredFormat('')}
                      className="min-h-[44px] sm:min-h-0 px-2 text-[11px] text-[#8a8f98] hover:text-white cursor-pointer"
                    >
                      {t('public.onboarding.guided.showAllFormats')}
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
                            ? 'bg-[#191a1f] border-[#38bdf8] text-white'
                            : 'bg-[#08090a] border-white/[0.09] text-[#d0d6e0] hover:border-white/[0.2] hover:text-white'
                        }`}
                      >
                        <div className="text-xs font-semibold leading-tight">
                          {getLocalizedFormatLabel(fmt.id, t, fmt.label)}
                        </div>
                        <div className="mt-0.5 text-[11px] text-[#8a8f98] leading-snug">
                          {getLocalizedFormatDescription(fmt.id, t, fmt.shortDesc)}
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
                    className="block text-[11px] font-medium text-[#d0d6e0]"
                  >
                    {t('public.onboarding.guided.cameraSetupLabel')}{' '}
                    <span className="text-[#8a8f98]">{t('public.onboarding.guided.optional')}</span>
                  </label>
                  <input
                    id="quickstart-camera-voice"
                    type="text"
                    value={gearFormat}
                    onChange={(e) => setGearFormat(e.target.value)}
                    placeholder={t('public.onboarding.guided.cameraSetupPlaceholder')}
                    className="min-h-[44px] w-full bg-[#191a1f] border border-white/[0.1] focus:border-[#38bdf8] rounded-xl px-3.5 py-2 text-base sm:text-xs text-white placeholder-[#8a8f98]/60 outline-none"
                  />
                </div>
                <div className="space-y-1">
                  <label
                    htmlFor="quickstart-tone-note"
                    className="block text-[11px] font-medium text-[#d0d6e0]"
                  >
                    {t('public.onboarding.guided.voiceVibeLabel')}{' '}
                    <span className="text-[#8a8f98]">{t('public.onboarding.guided.optional')}</span>
                  </label>
                  <input
                    id="quickstart-tone-note"
                    type="text"
                    value={voiceAndTone}
                    onChange={(e) => setVoiceAndTone(e.target.value)}
                    placeholder={t('public.onboarding.guided.voiceVibePlaceholder')}
                    className="min-h-[44px] w-full bg-[#191a1f] border border-white/[0.1] focus:border-[#38bdf8] rounded-xl px-3.5 py-2 text-base sm:text-xs text-white placeholder-[#8a8f98]/60 outline-none"
                  />
                </div>
              </div>

              {(() => {
                const chosenPreset = findOnboardingQuickStartPreset(selectedQuickPresetId);
                if (!chosenPreset) return null;
                const chosenFormatMeta = preferredFormat
                  ? ONBOARDING_FORMAT_QUICK_PICKS.find((f) => f.id === preferredFormat)
                  : null;
                const localizedNiche = getLocalizedNicheLabel(chosenPreset.primaryNiche, t);
                const localizedLang = getLocalizedContentLanguageLabel(contentOutputLanguage, t);
                const localizedFormat = chosenFormatMeta
                  ? getLocalizedFormatLabel(chosenFormatMeta.id, t, chosenFormatMeta.label)
                  : null;
                return (
                  <div className="pt-3 border-t border-white/[0.09] flex flex-col sm:flex-row items-stretch sm:items-center justify-between gap-3">
                    <p className="text-xs text-[#d0d6e0] leading-relaxed">
                      {localizedFormat
                        ? t('public.onboarding.guided.opensRadarSummaryWithFormat', {
                            niche: localizedNiche,
                            format: localizedFormat,
                            language: localizedLang,
                          })
                        : t('public.onboarding.guided.opensRadarSummary', {
                            niche: localizedNiche,
                            language: localizedLang,
                          })}
                    </p>
                    <button
                      type="button"
                      data-testid="onboarding-quickstart-launch-btn"
                      disabled={isConfirming}
                      onClick={() => {
                        clearLandingPlanSeed();
                        void handleConfirmAndLaunch({ quickStartPreset: chosenPreset });
                      }}
                      className="inline-flex items-center justify-center gap-2 min-h-[44px] px-5 py-2.5 rounded-xl bg-[#ffffff] hover:bg-[#e5e7eb] text-[#08090a] font-semibold text-sm transition-colors disabled:opacity-60 cursor-pointer shrink-0"
                    >
                      {isConfirming ? (
                        <Loader2 className="w-4 h-4 animate-spin" />
                      ) : (
                        <ArrowRight className="w-4 h-4" />
                      )}
                      <span>
                        {isConfirming
                          ? t('public.onboarding.guided.openingRadar')
                          : t('public.onboarding.guided.openRadarCta')}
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

            <div className="flex items-center gap-3 text-[11px] font-mono uppercase tracking-[0.12em] text-[#8a8f98]">
              <span className="h-px flex-1 bg-white/[0.09]" />
              <span>{t('public.onboarding.guided.orImportDivider')}</span>
              <span className="h-px flex-1 bg-white/[0.09]" />
            </div>

            <form
              onSubmit={(e) => void handleAnalyzeBrand(e)}
              className="bg-[#111215] border border-white/[0.09] rounded-2xl p-5 sm:p-7 space-y-5"
            >
              {/* Platform selector */}
              <div className="space-y-2">
                <span className="block text-xs font-medium text-[#d0d6e0]">
                  {t('public.onboarding.guided.primaryPlatformLabel')}
                </span>
                <div className="flex flex-wrap gap-2">
                  {(
                    [
                      { id: 'instagram', label: 'Instagram', icon: Instagram },
                      { id: 'youtube', label: 'YouTube', icon: Youtube },
                      { id: 'tiktok', label: 'TikTok', icon: Compass },
                      {
                        id: 'website',
                        label: t('public.onboarding.guided.websiteBrandUrl'),
                        icon: Globe,
                      },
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
                        className={`inline-flex min-h-[44px] items-center gap-1.5 px-3.5 py-2 rounded-lg border text-xs font-medium transition-colors cursor-pointer ${
                          active
                            ? 'bg-[#191a1f] border-[#38bdf8] text-white'
                            : 'bg-[#08090a] border-white/[0.09] text-[#8a8f98] hover:border-white/[0.2] hover:text-white'
                        }`}
                      >
                        <Icon className="w-3.5 h-3.5 text-[#38bdf8]" />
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
                  className="block text-xs font-medium text-[#d0d6e0]"
                >
                  {platform === 'instagram'
                    ? t('public.onboarding.guided.handleLabelIg')
                    : platform === 'youtube'
                      ? t('public.onboarding.guided.handleLabelYt')
                      : platform === 'tiktok'
                        ? t('public.onboarding.guided.handleLabelTt')
                        : t('public.onboarding.guided.handleLabelWeb')}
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
                      ? t('public.onboarding.guided.handlePlaceholderIg')
                      : platform === 'youtube'
                        ? t('public.onboarding.guided.handlePlaceholderYt')
                        : platform === 'tiktok'
                          ? t('public.onboarding.guided.handlePlaceholderTt')
                          : t('public.onboarding.guided.handlePlaceholderWeb')
                  }
                  disabled={isAnalyzing}
                  className="min-h-[44px] w-full bg-[#191a1f] border border-white/[0.1] focus:border-[#38bdf8] rounded-xl px-4 py-3 text-base sm:text-sm text-white placeholder-[#8a8f98]/60 outline-none transition-colors disabled:opacity-60"
                />
              </div>

              {/* Optional 1-line note */}
              <div className="space-y-2">
                <label
                  htmlFor="onboarding-brand-context"
                  className="block text-xs font-medium text-[#d0d6e0]"
                >
                  {t('public.onboarding.guided.oneLineDescLabel')}{' '}
                  <span className="text-[#8a8f98]">{t('public.onboarding.guided.optional')}</span>
                </label>
                <input
                  id="onboarding-brand-context"
                  data-testid="onboarding-brand-note-input"
                  type="text"
                  value={optionalContext}
                  onChange={(e) => setOptionalContext(e.target.value)}
                  placeholder={t('public.onboarding.guided.oneLineDescPlaceholder')}
                  disabled={isAnalyzing}
                  className="min-h-[44px] w-full bg-[#191a1f] border border-white/[0.1] focus:border-[#38bdf8] rounded-xl px-4 py-2.5 text-base sm:text-sm text-white placeholder-[#8a8f98]/60 outline-none transition-colors disabled:opacity-60"
                />
              </div>

              {/* Live progress state */}
              {isAnalyzing && (
                <div
                  data-testid="onboarding-analyzing-progress"
                  className="rounded-xl bg-[#191a1f] border border-[#38bdf8]/40 px-4 py-3.5 flex items-center gap-3"
                >
                  <Loader2 className="w-4 h-4 text-[#38bdf8] animate-spin shrink-0" />
                  <div className="space-y-0.5">
                    <p className="text-xs font-semibold text-white">
                      {t(ANALYZE_PROGRESS_STAGE_KEYS[analyzeStageIndex])}
                    </p>
                    <p className="text-[11px] text-[#8a8f98]">
                      {t('public.onboarding.guided.readOnlyNote')}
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
                  className="inline-flex min-h-[44px] items-center justify-center gap-2 px-5 py-3 rounded-xl bg-[#ffffff] hover:bg-[#e5e7eb] text-[#08090a] font-semibold text-sm transition-colors disabled:opacity-60 cursor-pointer"
                >
                  {isAnalyzing ? (
                    <Loader2 className="w-4 h-4 animate-spin" />
                  ) : (
                    <Sparkles className="w-4 h-4" />
                  )}
                  <span>
                    {isAnalyzing
                      ? t('public.onboarding.guided.analyzingBrand')
                      : t('public.onboarding.guided.analyzeBrandBtn')}
                  </span>
                </button>

                <button
                  type="button"
                  data-testid="onboarding-start-fresh-btn"
                  disabled={isAnalyzing}
                  onClick={handleStartFreshManual}
                  className="inline-flex min-h-[44px] items-center justify-center gap-2 px-4 py-3 rounded-xl bg-[#191a1f] hover:border-white/[0.22] border border-white/[0.1] text-xs sm:text-sm font-medium text-[#d0d6e0] hover:text-white transition-colors cursor-pointer"
                >
                  <span>{t('public.onboarding.guided.startFreshManualBtn')}</span>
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
                <p className="text-xs font-semibold uppercase tracking-[0.14em] text-[#38bdf8]">
                  {t('public.onboarding.guided.reviewStepEyebrow')}
                </p>
                <h1 className="font-display text-2xl sm:text-3xl font-bold tracking-tight text-white">
                  {t('public.onboarding.guided.reviewHeadline')}
                </h1>
                <p className="text-sm text-[#8a8f98]">
                  {t('public.onboarding.guided.reviewSubheadline')}
                </p>
              </div>

              <button
                type="button"
                onClick={() => setStep('connect')}
                className="inline-flex min-h-[44px] items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[#111215] border border-white/[0.09] hover:border-white/[0.2] text-xs text-[#d0d6e0] hover:text-white cursor-pointer"
              >
                <ArrowLeft className="w-3.5 h-3.5" />
                {t('public.onboarding.guided.tryAnotherHandle')}
              </button>
            </div>

            {/* High-Contrast Summary Card */}
            <section
              data-testid="onboarding-ai-summary-card"
              className="bg-[#111215] border border-white/[0.09] rounded-2xl p-5 sm:p-7 space-y-5"
            >
              <div className="flex flex-wrap items-start justify-between gap-3 pb-4 border-b border-white/[0.09]">
                <div className="space-y-1">
                  <span className="text-[11px] font-mono uppercase tracking-wider text-[#8a8f98]">
                    {t('public.onboarding.guided.brandPositioningLabel')}
                  </span>
                  <h2 className="text-lg sm:text-xl font-semibold text-white">
                    {draftProfile.brandNameOrIdentity}
                  </h2>
                </div>
                <span
                  className={`inline-flex items-center px-2.5 py-1 rounded-full border text-[11px] font-mono capitalize ${confidenceStyle}`}
                >
                  {t('public.onboarding.guided.confidenceLabel', {
                    level:
                      draftProfile.confidence === 'high'
                        ? t('public.onboarding.guided.confidenceHigh')
                        : draftProfile.confidence === 'low'
                          ? t('public.onboarding.guided.confidenceLow')
                          : t('public.onboarding.guided.confidenceMedium'),
                  })}
                </span>
              </div>

              <div className="grid grid-cols-1 md:grid-cols-2 gap-5">
                <div className="space-y-1.5">
                  <span className="text-[11px] font-mono uppercase tracking-wider text-[#8a8f98]">
                    {t('public.onboarding.guided.businessWhatYouDo')}
                  </span>
                  <p className="text-sm text-[#f7f8f8] leading-relaxed">
                    {draftProfile.businessModelAndOffer}
                  </p>
                </div>

                <div className="space-y-2">
                  <span className="text-[11px] font-mono uppercase tracking-wider text-[#8a8f98]">
                    {t('public.onboarding.guided.primarySecondaryNiches')}
                  </span>
                  <div className="flex flex-wrap gap-1.5">
                    <span className="inline-flex items-center px-3 py-1 rounded-full bg-[#38bdf8]/15 border border-[#38bdf8]/50 text-xs font-semibold text-[#7dd3fc]">
                      {getLocalizedNicheLabel(draftProfile.primaryNiche, t)}
                    </span>
                    {draftProfile.secondaryNiches.slice(0, 3).map((sec) => (
                      <span
                        key={sec}
                        className="inline-flex items-center px-2.5 py-1 rounded-full bg-[#191a1f] border border-white/[0.1] text-xs text-[#d0d6e0]"
                      >
                        {getLocalizedNicheLabel(sec, t)}
                      </span>
                    ))}
                  </div>
                </div>

                <div className="space-y-1.5">
                  <span className="text-[11px] font-mono uppercase tracking-wider text-[#8a8f98]">
                    {t('public.onboarding.guided.audienceContentLang')}
                  </span>
                  <p className="text-sm text-[#f7f8f8] leading-relaxed">
                    {draftProfile.targetAudience}
                  </p>
                  <p className="inline-flex items-center gap-1.5 text-xs font-mono text-[#22c55e]">
                    <Globe className="w-3.5 h-3.5" />
                    {t('public.onboarding.guided.outputLanguageLabel', {
                      language: getLocalizedContentLanguageLabel(
                        draftProfile.contentOutputLanguage || 'English',
                        t
                      ),
                    })}
                  </p>
                </div>

                <div className="space-y-1.5">
                  <span className="text-[11px] font-mono uppercase tracking-wider text-[#8a8f98]">
                    {t('public.onboarding.guided.voiceToneFormats')}
                  </span>
                  <p className="text-sm text-[#f7f8f8] leading-relaxed">
                    {draftProfile.voiceAndTone}
                  </p>
                  {draftProfile.detectedFormats.length > 0 && (
                    <div className="flex flex-wrap gap-1.5 pt-1">
                      {draftProfile.detectedFormats.map((fmtId) => (
                        <span
                          key={fmtId}
                          className="px-2 py-0.5 rounded bg-[#191a1f] border border-white/[0.1] text-[11px] font-mono text-[#d0d6e0]"
                        >
                          {getLocalizedFormatLabel(fmtId, t)}
                        </span>
                      ))}
                    </div>
                  )}
                </div>
              </div>

              {/* Top Spotted Winners (up to 3 grounded real posts) */}
              {draftProfile.topWinnerHighlights.length > 0 && (
                <div className="pt-4 border-t border-white/[0.09] space-y-2.5">
                  <div className="flex items-center gap-1.5 text-[11px] font-mono uppercase tracking-wider text-[#38bdf8]">
                    <Trophy className="w-3.5 h-3.5" />
                    <span>{t('public.onboarding.guided.topWinnersHeading')}</span>
                  </div>
                  <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
                    {draftProfile.topWinnerHighlights.slice(0, 3).map((w, idx) => (
                      <div
                        key={`${w.titleOrHook}-${idx}`}
                        className="rounded-xl bg-[#08090a] border border-white/[0.09] p-3.5 space-y-1.5"
                      >
                        <div className="flex items-center justify-between gap-2">
                          <span className="text-[10px] font-mono uppercase text-[#8a8f98]">
                            {t('public.onboarding.guided.winnerIndex', { index: idx + 1 })}
                          </span>
                          {w.views && w.views > 0 && (
                            <span className="text-[11px] font-mono text-[#22c55e]">
                              {t('public.onboarding.guided.viewsCompact', {
                                count: formatCompactViewsNumber(w.views),
                              })}
                            </span>
                          )}
                        </div>
                        <p className="text-xs font-semibold text-white line-clamp-2">
                          {w.titleOrHook}
                        </p>
                        <p className="text-[11px] text-[#8a8f98] leading-relaxed">
                          {w.whyItStoodOut}
                        </p>
                      </div>
                    ))}
                  </div>
                </div>
              )}

              {/* Evidence summary */}
              <div className="pt-3 border-t border-white/[0.09]">
                <p className="text-xs text-[#8a8f98] leading-relaxed">
                  <span className="font-mono text-[#d0d6e0]">
                    {t('public.onboarding.guided.whyAiInferred')}
                  </span>{' '}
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
                className="inline-flex min-h-[44px] items-center justify-center gap-2 px-5 py-3 rounded-xl bg-[#ffffff] hover:bg-[#e5e7eb] text-[#08090a] font-semibold text-sm transition-colors cursor-pointer"
              >
                <CheckCircle2 className="w-4 h-4" />
                <span>{t('public.onboarding.guided.confirmAccurateBtn')}</span>
              </button>

              <button
                type="button"
                data-testid="onboarding-edit-manually-btn"
                onClick={() => {
                  populateFormFromDraft(draftProfile);
                  setStep('manual');
                }}
                className="inline-flex min-h-[44px] items-center justify-center gap-2 px-5 py-3 rounded-xl bg-[#191a1f] hover:border-white/[0.22] border border-white/[0.1] text-sm font-medium text-[#f7f8f8] transition-colors cursor-pointer"
              >
                <Edit3 className="w-4 h-4 text-[#38bdf8]" />
                <span>{t('public.onboarding.guided.editManuallyBtn')}</span>
              </button>
            </div>

            {/* Optional Extra Details Expansion Panel */}
            {showOptionalDetails && (
              <div
                data-testid="onboarding-optional-details-panel"
                className="bg-[#111215] border border-[#38bdf8]/40 rounded-2xl p-5 sm:p-6 space-y-5"
              >
                <div className="space-y-1">
                  <h3 className="text-base font-semibold text-white">
                    {t('public.onboarding.guided.extraDetailsTitle')}
                  </h3>
                  <p className="text-xs text-[#8a8f98]">
                    {t('public.onboarding.guided.extraDetailsSub')}
                  </p>
                </div>

                <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                  <div className="space-y-1.5">
                    <label
                      htmlFor="opt-extra-offer"
                      className="block text-xs font-medium text-[#d0d6e0]"
                    >
                      {t('public.onboarding.guided.extraOfferLabel')}
                    </label>
                    <input
                      id="opt-extra-offer"
                      type="text"
                      value={extraOfferAddon}
                      onChange={(e) => setExtraOfferAddon(e.target.value)}
                      placeholder={t('public.onboarding.guided.extraOfferPlaceholder')}
                      className="min-h-[44px] w-full bg-[#191a1f] border border-white/[0.1] focus:border-[#38bdf8] rounded-lg px-3.5 py-2 text-base sm:text-xs text-white placeholder-[#8a8f98]/60 outline-none"
                    />
                  </div>

                  <div className="space-y-1.5">
                    <label
                      htmlFor="opt-gear-setup"
                      className="block text-xs font-medium text-[#d0d6e0]"
                    >
                      {t('public.onboarding.guided.gearSetupLabel')}
                    </label>
                    <input
                      id="opt-gear-setup"
                      type="text"
                      value={gearFormat}
                      onChange={(e) => setGearFormat(e.target.value)}
                      placeholder={t('public.onboarding.guided.gearSetupPlaceholder')}
                      className="min-h-[44px] w-full bg-[#191a1f] border border-white/[0.1] focus:border-[#38bdf8] rounded-lg px-3.5 py-2 text-base sm:text-xs text-white placeholder-[#8a8f98]/60 outline-none"
                    />
                  </div>

                  <div className="space-y-1.5">
                    <label
                      htmlFor="opt-taboo-words"
                      className="block text-xs font-medium text-[#d0d6e0]"
                    >
                      {t('public.onboarding.guided.tabooWordsLabel')}
                    </label>
                    <input
                      id="opt-taboo-words"
                      type="text"
                      value={tabooWordsText}
                      onChange={(e) => setTabooWordsText(e.target.value)}
                      placeholder={t('public.onboarding.guided.tabooWordsPlaceholder')}
                      className="min-h-[44px] w-full bg-[#191a1f] border border-white/[0.1] focus:border-[#38bdf8] rounded-lg px-3.5 py-2 text-base sm:text-xs text-white placeholder-[#8a8f98]/60 outline-none"
                    />
                  </div>

                  <div className="space-y-1.5">
                    <div className="flex items-center justify-between">
                      <label
                        htmlFor="opt-secondary-niche"
                        className="block text-xs font-medium text-[#d0d6e0]"
                      >
                        {t('public.onboarding.guided.secondaryNichesLabel')}
                      </label>
                      <span className="text-[11px] font-mono text-[#8a8f98]">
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
                            ? t('public.onboarding.guided.maxSecondaryPlaceholder')
                            : t('public.onboarding.guided.addSecondaryPlaceholder')
                        }
                        className="min-h-[44px] flex-1 bg-[#191a1f] border border-white/[0.1] focus:border-[#38bdf8] rounded-lg px-3 py-2 text-base sm:text-xs text-white placeholder-[#8a8f98]/60 outline-none disabled:opacity-50"
                      />
                      <button
                        type="button"
                        disabled={secondaryNiches.length >= 3 || !secondaryNicheDraft.trim()}
                        onClick={handleAddSecondaryNiche}
                        aria-label={t('public.onboarding.guided.addSecondaryAria')}
                        className="min-h-[44px] min-w-[44px] inline-flex items-center justify-center px-3 py-2 rounded-lg bg-[#191a1f] border border-white/[0.12] text-xs text-white disabled:opacity-40 cursor-pointer"
                      >
                        <Plus className="w-3.5 h-3.5" />
                      </button>
                    </div>
                    {secondaryNiches.length > 0 && (
                      <div className="flex flex-wrap gap-1.5 pt-1">
                        {secondaryNiches.map((n) => (
                          <span
                            key={n}
                            className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full bg-[#191a1f] border border-white/[0.1] text-[11px] text-[#d0d6e0]"
                          >
                            {getLocalizedNicheLabel(n, t)}
                            <button
                              type="button"
                              onClick={() => handleRemoveSecondaryNiche(n)}
                              aria-label={t('public.onboarding.guided.removeItemAria', {
                                item: getLocalizedNicheLabel(n, t),
                              })}
                              className="text-[#8a8f98] hover:text-rose-400 cursor-pointer"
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
                    className="block text-xs font-medium text-[#d0d6e0]"
                  >
                    {t('public.onboarding.guided.customRulesLabel')}
                  </label>
                  <textarea
                    id="opt-custom-rules"
                    rows={2}
                    value={extraNotes}
                    onChange={(e) => setExtraNotes(e.target.value)}
                    placeholder={t('public.onboarding.guided.customRulesPlaceholder')}
                    className="w-full bg-[#191a1f] border border-white/[0.1] focus:border-[#38bdf8] rounded-lg px-3.5 py-2 text-base sm:text-xs text-white placeholder-[#8a8f98]/60 outline-none resize-none"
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
                    className="inline-flex min-h-[44px] items-center justify-center gap-2 px-5 py-3 rounded-xl bg-[#ffffff] hover:bg-[#e5e7eb] text-[#08090a] font-semibold text-sm transition-colors disabled:opacity-60 cursor-pointer"
                  >
                    {isConfirming ? (
                      <Loader2 className="w-4 h-4 animate-spin" />
                    ) : (
                      <Check className="w-4 h-4" />
                    )}
                    <span>
                      {isConfirming
                        ? t('public.onboarding.guided.launching')
                        : t('public.onboarding.guided.saveDetailsLaunchBtn')}
                    </span>
                  </button>

                  <button
                    type="button"
                    data-testid="onboarding-launch-as-is-btn"
                    disabled={isConfirming}
                    onClick={() => void handleConfirmAndLaunch({ useDraftAsIs: true })}
                    className="inline-flex min-h-[44px] items-center justify-center gap-2 px-5 py-3 rounded-xl bg-[#191a1f] hover:border-white/[0.22] border border-white/[0.1] text-sm font-medium text-white transition-colors disabled:opacity-60 cursor-pointer"
                  >
                    <span>{t('public.onboarding.guided.launchAsIsBtn')}</span>
                    <ArrowRight className="w-4 h-4 text-[#38bdf8]" />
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
                <p className="text-xs font-semibold uppercase tracking-[0.14em] text-[#38bdf8]">
                  {t('public.onboarding.guided.manualStepEyebrow')}
                </p>
                <h1 className="font-display text-2xl sm:text-3xl font-bold tracking-tight text-white">
                  {draftProfile
                    ? t('public.onboarding.guided.manualTitleEdit')
                    : t('public.onboarding.guided.manualTitleFresh')}
                </h1>
                <p className="text-sm text-[#8a8f98]">
                  {t('public.onboarding.guided.manualSub')}
                </p>
              </div>

              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => setStep(draftProfile ? 'review' : 'connect')}
                  className="inline-flex min-h-[44px] items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[#111215] border border-white/[0.09] hover:border-white/[0.2] text-xs text-[#d0d6e0] hover:text-white cursor-pointer"
                >
                  <ArrowLeft className="w-3.5 h-3.5" />
                  {t('actions.back')}
                </button>
                <button
                  type="button"
                  data-testid="onboarding-clear-fields-btn"
                  onClick={handleClearAllFields}
                  className="inline-flex min-h-[44px] items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[#111215] border border-white/[0.09] hover:border-rose-500/40 text-xs text-[#d0d6e0] hover:text-rose-300 cursor-pointer"
                >
                  <RotateCcw className="w-3.5 h-3.5" />
                  {t('public.onboarding.guided.clearAllFields')}
                </button>
              </div>
            </div>

            {insufficientDataBanner && (
              <div
                data-testid="onboarding-insufficient-data-banner"
                className="rounded-xl bg-sky-500/10 border border-sky-400/35 px-4 py-3 text-xs text-sky-200 leading-relaxed"
              >
                {insufficientDataBanner}
              </div>
            )}

            <form
              onSubmit={(e) => {
                e.preventDefault();
                void handleConfirmAndLaunch({ useDraftAsIs: false });
              }}
              className="bg-[#111215] border border-white/[0.09] rounded-2xl p-5 sm:p-7 space-y-5"
            >
              {/* Primary Niche + quick suggestions */}
              <div className="space-y-2">
                <label
                  htmlFor="manual-primary-niche"
                  className="block text-xs font-semibold text-white"
                >
                  {t('public.onboarding.guided.primaryNicheLabel')}{' '}
                  <span className="text-[#38bdf8]">*</span>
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
                  placeholder={t('public.onboarding.guided.primaryNichePlaceholder')}
                  className="min-h-[44px] w-full bg-[#191a1f] border border-white/[0.1] focus:border-[#38bdf8] rounded-xl px-4 py-2.5 text-base sm:text-sm text-white placeholder-[#8a8f98]/60 outline-none"
                />
                <div className="flex flex-wrap gap-1.5 pt-1">
                  {CANONICAL_QUICK_NICHE_CHIPS.map((chip) => {
                    const localizedLabel = getLocalizedNicheLabel(chip.canonicalValue, t);
                    const isMatch =
                      primaryNiche.toLowerCase() === chip.canonicalValue.toLowerCase() ||
                      primaryNiche.toLowerCase() === localizedLabel.toLowerCase();
                    return (
                      <button
                        key={chip.id}
                        type="button"
                        onClick={() => {
                          setPrimaryNiche(chip.canonicalValue);
                          setErrorMessage('');
                        }}
                        className={`min-h-[44px] sm:min-h-[36px] px-3 py-1.5 sm:px-2.5 sm:py-1 rounded-full border text-[11px] transition-colors cursor-pointer ${
                          isMatch
                            ? 'bg-[#38bdf8]/15 border-[#38bdf8] text-[#7dd3fc]'
                            : 'bg-[#08090a] border-white/[0.09] text-[#8a8f98] hover:border-white/[0.2] hover:text-white'
                        }`}
                      >
                        {localizedLabel}
                      </button>
                    );
                  })}
                </div>
              </div>

              {/* Secondary Niches (cap 3) + Allocation Mode */}
              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                <div className="space-y-2">
                  <div className="flex items-center justify-between">
                    <label
                      htmlFor="manual-secondary-niche"
                      className="block text-xs font-medium text-[#d0d6e0]"
                    >
                      {t('public.onboarding.guided.secondaryNichesLabel')}
                    </label>
                    <span className="text-[11px] font-mono text-[#8a8f98]">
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
                          ? t('public.onboarding.guided.maxReached')
                          : t('public.onboarding.guided.secondaryPlaceholderManual')
                      }
                      className="min-h-[44px] flex-1 bg-[#191a1f] border border-white/[0.1] focus:border-[#38bdf8] rounded-xl px-3.5 py-2 text-base sm:text-xs text-white placeholder-[#8a8f98]/60 outline-none disabled:opacity-50"
                    />
                    <button
                      type="button"
                      disabled={secondaryNiches.length >= 3 || !secondaryNicheDraft.trim()}
                      onClick={handleAddSecondaryNiche}
                      aria-label={t('public.onboarding.guided.addSecondaryAria')}
                      className="min-h-[44px] min-w-[44px] inline-flex items-center justify-center px-3.5 py-2 rounded-xl bg-[#191a1f] border border-white/[0.12] text-xs text-white disabled:opacity-40 cursor-pointer"
                    >
                      <Plus className="w-3.5 h-3.5" />
                    </button>
                  </div>
                  {secondaryNiches.length > 0 && (
                    <div className="flex flex-wrap gap-1.5">
                      {secondaryNiches.map((n) => (
                        <span
                          key={n}
                          className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full bg-[#191a1f] border border-white/[0.1] text-xs text-[#d0d6e0]"
                        >
                          {getLocalizedNicheLabel(n, t)}
                          <button
                            type="button"
                            onClick={() => handleRemoveSecondaryNiche(n)}
                            aria-label={t('public.onboarding.guided.removeItemAria', {
                              item: getLocalizedNicheLabel(n, t),
                            })}
                            className="text-[#8a8f98] hover:text-rose-400 cursor-pointer"
                          >
                            <X className="w-3 h-3" />
                          </button>
                        </span>
                      ))}
                    </div>
                  )}
                </div>

                <div className="space-y-2">
                  <span className="block text-xs font-medium text-[#d0d6e0]">
                    {t('public.onboarding.guided.learningSplitLabel')}
                  </span>
                  <div className="grid grid-cols-2 gap-2">
                    {(
                      [
                        {
                          id: 'weighted',
                          label: t('public.onboarding.guided.splitWeightedLabel'),
                          desc: t('public.onboarding.guided.splitWeightedDesc'),
                        },
                        {
                          id: 'balanced',
                          label: t('public.onboarding.guided.splitBalancedLabel'),
                          desc: t('public.onboarding.guided.splitBalancedDesc'),
                        },
                      ] as const
                    ).map((m) => (
                      <button
                        key={m.id}
                        type="button"
                        aria-pressed={nicheAllocationMode === m.id}
                        onClick={() => setNicheAllocationMode(m.id)}
                        className={`min-h-[44px] text-left px-3 py-2 rounded-xl border transition-colors cursor-pointer ${
                          nicheAllocationMode === m.id
                            ? 'bg-[#191a1f] border-[#38bdf8] text-white'
                            : 'bg-[#08090a] border-white/[0.09] text-[#8a8f98] hover:border-white/[0.2]'
                        }`}
                      >
                        <div className="text-xs font-semibold">{m.label}</div>
                        <div className="text-[10px] text-[#8a8f98]">{m.desc}</div>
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
                    className="block text-xs font-medium text-[#d0d6e0]"
                  >
                    {t('public.onboarding.guided.brandPositioningLabel')}
                  </label>
                  <input
                    id="manual-brand-summary"
                    data-testid="onboarding-manual-brand-summary"
                    type="text"
                    value={brandSummary}
                    onChange={(e) => setBrandSummary(e.target.value)}
                    placeholder={t('public.onboarding.guided.brandSummaryPlaceholder')}
                    className="min-h-[44px] w-full bg-[#191a1f] border border-white/[0.1] focus:border-[#38bdf8] rounded-xl px-3.5 py-2.5 text-base sm:text-sm text-white placeholder-[#8a8f98]/60 outline-none"
                  />
                </div>

                <div className="space-y-1.5">
                  <label
                    htmlFor="manual-business-offer"
                    className="block text-xs font-medium text-[#d0d6e0]"
                  >
                    {t('public.onboarding.guided.businessOfferLabel')}
                  </label>
                  <input
                    id="manual-business-offer"
                    data-testid="onboarding-manual-business-offer"
                    type="text"
                    value={businessModelAndOffer}
                    onChange={(e) => setBusinessModelAndOffer(e.target.value)}
                    placeholder={t('public.onboarding.guided.businessOfferPlaceholder')}
                    className="min-h-[44px] w-full bg-[#191a1f] border border-white/[0.1] focus:border-[#38bdf8] rounded-xl px-3.5 py-2.5 text-base sm:text-sm text-white placeholder-[#8a8f98]/60 outline-none"
                  />
                </div>
              </div>

              {/* Audience & Language */}
              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                <div className="space-y-1.5">
                  <label
                    htmlFor="manual-audience"
                    className="block text-xs font-medium text-[#d0d6e0]"
                  >
                    {t('public.onboarding.guided.targetAudienceLabel')}
                  </label>
                  <input
                    id="manual-audience"
                    data-testid="onboarding-manual-audience"
                    type="text"
                    value={targetAudience}
                    onChange={(e) => setTargetAudience(e.target.value)}
                    placeholder={t('public.onboarding.guided.targetAudiencePlaceholder')}
                    className="min-h-[44px] w-full bg-[#191a1f] border border-white/[0.1] focus:border-[#38bdf8] rounded-xl px-3.5 py-2.5 text-base sm:text-sm text-white placeholder-[#8a8f98]/60 outline-none"
                  />
                </div>

                <div className="space-y-1.5">
                  <label
                    htmlFor="manual-language"
                    className="block text-xs font-medium text-[#d0d6e0]"
                  >
                    {t('public.onboarding.guided.contentOutputLangLabel')}
                  </label>
                  <select
                    id="manual-language"
                    data-testid="onboarding-manual-language"
                    value={
                      CANONICAL_CONTENT_LANGUAGE_VALUES.includes(contentOutputLanguage)
                        ? contentOutputLanguage
                        : 'English'
                    }
                    onChange={(e) => {
                      userEditedContentLanguageRef.current = true;
                      setContentOutputLanguage(e.target.value);
                    }}
                    className="min-h-[44px] w-full bg-[#191a1f] border border-white/[0.1] focus:border-[#38bdf8] rounded-xl px-3.5 py-2.5 text-base sm:text-sm text-white outline-none"
                  >
                    {CANONICAL_CONTENT_LANGUAGES.map((langOpt) => (
                      <option key={langOpt.id} value={langOpt.canonicalValue}>
                        {getLocalizedContentLanguageLabel(langOpt.canonicalValue, t)}
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              {/* Optional On-Camera Persona */}
              <div className="space-y-1.5" data-testid="onboarding-manual-persona-section">
                <span className="block text-xs font-medium text-[#d0d6e0]">
                  {t('public.onboarding.guided.personaLabel')}{' '}
                  <span className="text-[#8a8f98] font-normal">
                    {t('public.onboarding.guided.personaOptional')}
                  </span>
                </span>
                <div
                  className="flex flex-wrap items-center gap-2"
                  role="radiogroup"
                  aria-label={t('public.onboarding.guided.personaAria')}
                >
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
                            ? 'bg-[#38bdf8]/15 border-[#38bdf8]/60 text-[#7dd3fc]'
                            : 'bg-[#08090a] border-white/[0.1] text-[#d0d6e0] hover:text-white'
                        }`}
                      >
                        {t(`public.onboarding.guided.personas.${opt.id}`)}
                      </button>
                    );
                  })}
                </div>
                <p className="text-[11px] text-[#8a8f98]">
                  {t('public.onboarding.guided.personaHelp')}
                </p>
              </div>

              {/* Voice, Gear, Taboo Words */}
              <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
                <div className="space-y-1.5">
                  <label
                    htmlFor="manual-voice"
                    className="block text-xs font-medium text-[#d0d6e0]"
                  >
                    {t('public.onboarding.guided.voiceToneLabel')}
                  </label>
                  <input
                    id="manual-voice"
                    type="text"
                    value={voiceAndTone}
                    onChange={(e) => setVoiceAndTone(e.target.value)}
                    placeholder={t('public.onboarding.guided.voiceTonePlaceholder')}
                    className="min-h-[44px] w-full bg-[#191a1f] border border-white/[0.1] focus:border-[#38bdf8] rounded-xl px-3.5 py-2.5 text-base sm:text-xs text-white placeholder-[#8a8f98]/60 outline-none"
                  />
                </div>

                <div className="space-y-1.5">
                  <label
                    htmlFor="manual-gear"
                    className="block text-xs font-medium text-[#d0d6e0]"
                  >
                    {t('public.onboarding.guided.gearLabel')}
                  </label>
                  <input
                    id="manual-gear"
                    type="text"
                    value={gearFormat}
                    onChange={(e) => setGearFormat(e.target.value)}
                    placeholder={t('public.onboarding.guided.gearPlaceholder')}
                    className="min-h-[44px] w-full bg-[#191a1f] border border-white/[0.1] focus:border-[#38bdf8] rounded-xl px-3.5 py-2.5 text-base sm:text-xs text-white placeholder-[#8a8f98]/60 outline-none"
                  />
                </div>

                <div className="space-y-1.5">
                  <label
                    htmlFor="manual-taboo"
                    className="block text-xs font-medium text-[#d0d6e0]"
                  >
                    {t('public.onboarding.guided.tabooShortLabel')}
                  </label>
                  <input
                    id="manual-taboo"
                    type="text"
                    value={tabooWordsText}
                    onChange={(e) => setTabooWordsText(e.target.value)}
                    placeholder={t('public.onboarding.guided.tabooShortPlaceholder')}
                    className="min-h-[44px] w-full bg-[#191a1f] border border-white/[0.1] focus:border-[#38bdf8] rounded-xl px-3.5 py-2.5 text-base sm:text-xs text-white placeholder-[#8a8f98]/60 outline-none"
                  />
                </div>
              </div>

              <div className="space-y-1.5">
                <label
                  htmlFor="manual-extra-notes"
                  className="block text-xs font-medium text-[#d0d6e0]"
                >
                  {t('public.onboarding.guided.extraRulesOptionalLabel')}
                </label>
                <textarea
                  id="manual-extra-notes"
                  rows={2}
                  value={extraNotes}
                  onChange={(e) => setExtraNotes(e.target.value)}
                  placeholder={t('public.onboarding.guided.extraRulesPlaceholder')}
                  className="w-full bg-[#191a1f] border border-white/[0.1] focus:border-[#38bdf8] rounded-xl px-3.5 py-2 text-base sm:text-xs text-white placeholder-[#8a8f98]/60 outline-none resize-none"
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
                <p className="text-xs text-[#8a8f98]">
                  {t('public.onboarding.guided.confirmFooterNote')}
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
                    className="inline-flex min-h-[44px] items-center justify-center gap-2 px-4 py-3 rounded-xl border border-[#38bdf8]/45 bg-[#38bdf8]/12 hover:bg-[#38bdf8]/20 text-[#f7f8f8] font-semibold text-xs sm:text-sm transition-colors disabled:opacity-60 cursor-pointer"
                  >
                    <Sparkles className="w-4 h-4 text-[#8b5cf6]" />
                    <span>{t('public.onboarding.guided.launchStarterWorkspace')}</span>
                  </button>
                  <button
                    type="submit"
                    data-testid="onboarding-manual-save-btn"
                    disabled={isConfirming}
                    className="inline-flex min-h-[44px] items-center justify-center gap-2 px-6 py-3 rounded-xl bg-[#ffffff] hover:bg-[#e5e7eb] text-[#08090a] font-semibold text-sm transition-colors disabled:opacity-60 shrink-0 cursor-pointer"
                  >
                    {isConfirming ? (
                      <Loader2 className="w-4 h-4 animate-spin" />
                    ) : (
                      <Sparkles className="w-4 h-4" />
                    )}
                    <span>
                      {isConfirming
                        ? t('public.onboarding.guided.savingLaunching')
                        : t('public.onboarding.guided.saveTrainAi')}
                    </span>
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
