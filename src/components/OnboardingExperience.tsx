import React, { useEffect, useMemo, useRef, useState } from 'react';
import { motion, useReducedMotion } from 'motion/react';
import {
  ArrowLeft,
  ArrowRight,
  Briefcase,
  Check,
  CheckCircle2,
  Compass,
  Flame,
  Globe,
  Instagram,
  Layers,
  Loader2,
  Plus,
  SkipForward,
  Sparkles,
  Target,
  Trash2,
  TrendingUp,
  Volume2,
  X,
  Zap,
} from 'lucide-react';
import { aiFetch } from '../utils/aiClientUtils';
import { useLanguage } from '../i18n/LanguageContext';
import { LanguageSwitcher } from './LanguageSwitcher';
import {
  getLocalizedBottleneck,
  getLocalizedBusinessType,
  getLocalizedGrowthObjective,
  getLocalizedMilestoneLabel,
  getLocalizedNicheLabel,
  getLocalizedNichePreset,
  getLocalizedOccupationLabel,
  getLocalizedSpeakingCadence,
  getLocalizedToneLabel,
  getLocalizedWeeklyCadenceLabel,
} from '../i18n/nicheLabels';
import { UI_LANGUAGE_META } from '../i18n/supportedLanguages';
import { normalizeHandle } from '../utils/handleUtils';
import { OnboardingWinnerStudio } from './OnboardingWinnerStudio';
import {
  OnboardingBrandGuidedFlow,
  type GuidedConfirmedDnaPayload,
} from './OnboardingBrandGuidedFlow';
import {
  normalizePersonalWinnersList,
  personalWinnerToViralSubmission,
  synthesizeViralInsightsFromWinners,
  viralSubmissionToPersonalWinner,
  type PersonalWinnerRecord,
} from '../utils/personalWinnersUtils';
import type { CreatorProfileRecord } from '../types/creatorPersonalization';
import {
  BOTTLENECK_OPTIONS,
  BUSINESS_TYPE_OPTIONS,
  compileCreatorAIContext,
  FOLLOWER_MILESTONE_OPTIONS,
  getNichePresetMeta,
  GROWTH_OBJECTIVE_OPTIONS,
  NICHE_PRESETS,
  normalizeExternalUrl,
  normalizeInstagramIdentity,
  OCCUPATION_SKILL_OPTIONS,
  resolveCombinedNicheSelection,
  sanitizeCreatorProfilePayload,
  SPEAKING_CADENCE_OPTIONS,
  TONE_ATTRIBUTE_OPTIONS,
  WEEKLY_CADENCE_OPTIONS,
  type BottleneckId,
  type BusinessTypeId,
  type CreatorAnalyzedLink,
  type CreatorNichePresetId,
  type CreatorProfile,
  type GrowthObjectiveId,
  type ViralVideoInsights,
  type ViralVideoSubmission,
} from '../utils/onboardingUtils';

export interface OnboardingExperienceProps {
  initialProfile?: CreatorProfile | null;
  activeProfileRecord?: CreatorProfileRecord | null;
  isRecalibrating?: boolean;
  startInBrandAutoDetect?: boolean;
  isGuest?: boolean;
  onComplete: (
    profile: CreatorProfile,
    options: {
      launchTour: boolean;
      alreadyConfirmedOnServer?: boolean;
      confirmedDna?: GuidedConfirmedDnaPayload;
    }
  ) => void | Promise<void>;
  onSkip?: (draftProfile: CreatorProfile) => void | Promise<void>;
  onCancelRecalibrate?: () => void;
}

type WizardPhase = 'steps' | 'synthesizing' | 'reveal';

const QUICK_STEP_LABEL_KEYS = [
  'public.onboarding.wizard.quickSteps.nicheGoal',
  'public.onboarding.wizard.quickSteps.instagramOpt',
] as const;

const STEP_LABEL_KEYS = [
  'public.onboarding.wizard.deepSteps.instagram',
  'public.onboarding.wizard.deepSteps.nichesSkills',
  'public.onboarding.wizard.deepSteps.growthGoal',
  'public.onboarding.wizard.deepSteps.targets',
  'public.onboarding.wizard.deepSteps.brandVoices',
  'public.onboarding.wizard.deepSteps.viralWinners',
  'public.onboarding.wizard.deepSteps.bottleneck',
] as const;

const SYNTHESIS_STAGE_KEYS = [
  'public.onboarding.wizard.synthesis.stage1',
  'public.onboarding.wizard.synthesis.stage2',
  'public.onboarding.wizard.synthesis.stage3',
  'public.onboarding.wizard.synthesis.stage4',
] as const;

export const OnboardingExperience: React.FC<OnboardingExperienceProps> = ({
  initialProfile,
  activeProfileRecord,
  isRecalibrating = false,
  startInBrandAutoDetect = false,
  isGuest = false,
  onComplete,
  onSkip,
  onCancelRecalibrate,
}) => {
  const { language, t } = useLanguage();
  const prefersReducedMotion = useReducedMotion();
  const isQuickStart = !isRecalibrating;
  const [useGuidedBrandFlow, setUseGuidedBrandFlow] = useState<boolean>(() =>
    Boolean(!isRecalibrating || startInBrandAutoDetect)
  );
  useEffect(() => {
    if (startInBrandAutoDetect) {
      setUseGuidedBrandFlow(true);
    }
  }, [startInBrandAutoDetect]);
  const activeStepLabels = useMemo(
    () => (isQuickStart ? QUICK_STEP_LABEL_KEYS : STEP_LABEL_KEYS).map((key) => t(key)),
    [isQuickStart, t]
  );
  const [phase, setPhase] = useState<WizardPhase>('steps');
  const [stepIndex, setStepIndex] = useState<number>(0);
  const [isCompleting, setIsCompleting] = useState<boolean>(false);
  const scrollContainerRef = useRef<HTMLDivElement | null>(null);

  const savedAudience =
    initialProfile?.brandVoiceStyle?.targetAudience ||
    initialProfile?.brandIdentity?.targetAudience ||
    activeProfileRecord?.brandIdentity?.targetAudience ||
    '';
  const savedOffer =
    initialProfile?.brandVoiceStyle?.coreOffer ||
    initialProfile?.brandIdentity?.coreOffers ||
    activeProfileRecord?.brandIdentity?.coreOffers ||
    '';
  const savedHandle = normalizeHandle(
    initialProfile?.instagramHandle ||
      activeProfileRecord?.instagramHandle ||
      initialProfile?.instagramUrl ||
      ''
  );

  const [quickAudienceNote, setQuickAudienceNote] = useState<string>(savedAudience);

  // Step 1: Instagram Identity & Reference Links
  const [instagramInput, setInstagramInput] = useState<string>(savedHandle);
  const [freshAccountConfirmed, setFreshAccountConfirmed] = useState<boolean>(
    Boolean(isRecalibrating && !savedHandle)
  );
  const [referenceLinks, setReferenceLinks] = useState<string[]>(() => {
    const existing = (initialProfile?.analyzedLinks || [])
      .filter((l) => l.kind !== 'instagram')
      .map((l) => l.url);
    return existing;
  });
  const [newLinkDraft, setNewLinkDraft] = useState<string>('');

  // Step 2: Multi-Select Niches / Industries + Occupations / Skills + Multi-Select Business Models
  const domainPresets = useMemo(
    () => NICHE_PRESETS.filter((preset) => preset.id !== 'custom'),
    []
  );
  const [selectedPresetIds, setSelectedPresetIds] = useState<CreatorNichePresetId[]>(() => {
    const fromProfile =
      initialProfile?.selectedNichePresetIds && initialProfile.selectedNichePresetIds.length > 0
        ? initialProfile.selectedNichePresetIds.filter((id) => id !== 'custom')
        : initialProfile?.nichePresetId && initialProfile.nichePresetId !== 'custom'
          ? [initialProfile.nichePresetId]
          : [];
    return fromProfile.length > 0 ? fromProfile : [];
  });
  const [customIndustries, setCustomIndustries] = useState<string[]>(() => {
    if (initialProfile?.customNiches && initialProfile.customNiches.length > 0) {
      return initialProfile.customNiches;
    }
    if (initialProfile?.nichePresetId === 'custom' && initialProfile.niche) {
      return [initialProfile.niche];
    }
    if (
      isRecalibrating &&
      activeProfileRecord?.niche &&
      (!initialProfile?.selectedNichePresetIds ||
        initialProfile.selectedNichePresetIds.filter((id) => id !== 'custom').length === 0)
    ) {
      return [activeProfileRecord.niche];
    }
    return [];
  });
  const [customIndustryDraft, setCustomIndustryDraft] = useState<string>('');

  // Multi-select Occupations & Skills (+ custom)
  const [selectedOccupations, setSelectedOccupations] = useState<string[]>(() => {
    if (initialProfile?.occupationsSkills && initialProfile.occupationsSkills.length > 0) {
      return initialProfile.occupationsSkills;
    }
    return [];
  });
  const [customOccupationDraft, setCustomOccupationDraft] = useState<string>('');

  // Multi-select Business Models (+ custom)
  const [selectedBusinessModels, setSelectedBusinessModels] = useState<string[]>(() => {
    if (initialProfile?.businessModels && initialProfile.businessModels.length > 0) {
      return initialProfile.businessModels;
    }
    const legacyBiz = BUSINESS_TYPE_OPTIONS.find((b) => b.id === initialProfile?.businessType);
    return [legacyBiz?.label || BUSINESS_TYPE_OPTIONS[0].label];
  });
  const [customBusinessModelDraft, setCustomBusinessModelDraft] = useState<string>('');

  // Step 3: Primary Growth Objective (zero forced pre-selection on fresh onboarding)
  const [primaryGrowthObjective, setPrimaryGrowthObjective] = useState<GrowthObjectiveId | ''>(
    initialProfile?.primaryGrowthObjective || ''
  );

  // Step 4: Target Metrics & Weekly Cadence
  const [targetFollowersMilestone, setTargetFollowersMilestone] = useState<string>(
    initialProfile?.targetFollowersMilestone || FOLLOWER_MILESTONE_OPTIONS[0]
  );
  const [weeklyCadence, setWeeklyCadence] = useState<string>(
    initialProfile?.weeklyCadence || WEEKLY_CADENCE_OPTIONS[1]
  );

  // Step 5: Brand Voices & Style (+ custom brand voice) — ZERO hardcoded Contrarian/Direct defaults
  const [brandVoices, setBrandVoices] = useState<string[]>(() => {
    if (initialProfile?.brandVoices && initialProfile.brandVoices.length > 0) {
      return initialProfile.brandVoices;
    }
    if (initialProfile?.brandVoiceStyle?.toneAttributes?.length) {
      return initialProfile.brandVoiceStyle.toneAttributes;
    }
    const savedToneStr = activeProfileRecord?.brandIdentity?.toneOfVoice || '';
    if (savedToneStr.trim()) {
      return savedToneStr
        .split(/[,|]+/)
        .map((s) => s.trim())
        .filter(Boolean)
        .slice(0, 6);
    }
    return [];
  });
  const [customVoiceDraft, setCustomVoiceDraft] = useState<string>('');
  const [speakingCadence, setSpeakingCadence] = useState<string>(
    initialProfile?.brandVoiceStyle?.speakingCadence || ''
  );
  const [targetAudience, setTargetAudience] = useState<string>(savedAudience);
  const [coreOffer, setCoreOffer] = useState<string>(savedOffer);
  const [writingSample, setWritingSample] = useState<string>(
    initialProfile?.brandVoiceStyle?.writingSample || ''
  );

  // Step 6: Viral & Top-Performing Videos (canonical PersonalWinnerRecord[] + legacy fallback)
  const initialProvenWinners = useMemo<PersonalWinnerRecord[]>(() => {
    const existingCanonical = normalizePersonalWinnersList(
      initialProfile?.provenWinners ?? activeProfileRecord?.provenWinners ?? [],
      4
    );
    if (existingCanonical.length > 0) return existingCanonical;
    if (initialProfile?.viralVideos && initialProfile.viralVideos.length > 0) {
      return initialProfile.viralVideos
        .slice(0, 4)
        .map((v, idx) => viralSubmissionToPersonalWinner(v, idx + 1));
    }
    return [];
  }, [initialProfile, activeProfileRecord]);

  const [hasViralVideos, setHasViralVideos] = useState<boolean>(
    Boolean(
      initialProfile?.hasViralVideos ||
        initialProvenWinners.length > 0 ||
        (initialProfile?.viralVideos?.length ?? 0) > 0
    )
  );
  const [provenWinners, setProvenWinners] = useState<PersonalWinnerRecord[]>(initialProvenWinners);
  const [viralInsights, setViralInsights] = useState<ViralVideoInsights | null>(
    initialProfile?.viralVideoInsights ||
      (initialProvenWinners.length > 0
        ? synthesizeViralInsightsFromWinners(initialProvenWinners)
        : null)
  );

  // Step 7: Current Bottleneck
  const [currentBottleneck, setCurrentBottleneck] = useState<BottleneckId>(
    initialProfile?.currentBottleneck || 'opening-hooks'
  );

  // Synthesis state
  const [activeSynthesisStage, setActiveSynthesisStage] = useState<number>(0);
  const [synthesizedProfile, setSynthesizedProfile] = useState<CreatorProfile | null>(null);
  const [synthesisNotice, setSynthesisNotice] = useState<string>('');
  const [validationError, setValidationError] = useState<string>('');
  const stageIntervalRef = useRef<number | null>(null);

  // Reset dedicated scroll viewport to top cleanly on every step or phase transition
  useEffect(() => {
    if (scrollContainerRef.current) {
      scrollContainerRef.current.scrollTop = 0;
    }
  }, [stepIndex, phase]);

  const combinedSelection = useMemo(
    () =>
      resolveCombinedNicheSelection({
        selectedNichePresetIds: selectedPresetIds,
        customNiches: customIndustries,
      }),
    [selectedPresetIds, customIndustries]
  );
  const resolvedNicheLabel = combinedSelection.combinedLabel;
  const normalizedIg = useMemo(() => normalizeInstagramIdentity(instagramInput), [instagramInput]);

  // Primary legacy BusinessTypeId derived cleanly from multi-select business models
  const primaryBusinessTypeId: BusinessTypeId = useMemo(() => {
    for (const label of selectedBusinessModels) {
      const match = BUSINESS_TYPE_OPTIONS.find(
        (b) => b.label.toLowerCase() === label.toLowerCase() || b.id === label
      );
      if (match) return match.id;
    }
    return 'solo-creator';
  }, [selectedBusinessModels]);

  useEffect(() => {
    return () => {
      if (stageIntervalRef.current !== null) {
        window.clearInterval(stageIntervalRef.current);
      }
    };
  }, []);

  const addReferenceLink = () => {
    const cleaned = normalizeExternalUrl(newLinkDraft);
    if (!cleaned) {
      setValidationError(t('errors.INVALID_INPUT'));
      return;
    }
    setValidationError('');
    if (referenceLinks.length >= 4) return;
    if (!referenceLinks.includes(cleaned)) {
      setReferenceLinks((prev) => [...prev, cleaned]);
    }
    setNewLinkDraft('');
  };

  const removeReferenceLink = (urlToRemove: string) => {
    setReferenceLinks((prev) => prev.filter((u) => u !== urlToRemove));
  };

  const toggleNichePreset = (id: CreatorNichePresetId) => {
    setValidationError('');
    setSelectedPresetIds((prev) => {
      if (prev.includes(id)) return prev.filter((item) => item !== id);
      if (prev.length >= 4) return [...prev.slice(1), id];
      return [...prev, id];
    });
  };

  const addCustomIndustry = () => {
    const cleaned = customIndustryDraft.trim().replace(/\s+/g, ' ').slice(0, 180);
    if (cleaned.length < 2) {
      setValidationError(t('errors.INVALID_INPUT'));
      return;
    }
    setValidationError('');
    if (customIndustries.length >= 4) {
      setValidationError(t('public.onboarding.guided.maxReached'));
      return;
    }
    if (!customIndustries.some((item) => item.toLowerCase() === cleaned.toLowerCase())) {
      setCustomIndustries((prev) => [...prev, cleaned]);
    }
    setCustomIndustryDraft('');
  };

  const removeCustomIndustry = (labelToRemove: string) => {
    setCustomIndustries((prev) => prev.filter((item) => item !== labelToRemove));
  };

  const toggleOccupation = (role: string) => {
    setValidationError('');
    setSelectedOccupations((prev) => {
      if (prev.includes(role)) return prev.filter((item) => item !== role);
      if (prev.length >= 6) return [...prev.slice(1), role];
      return [...prev, role];
    });
  };

  const addCustomOccupation = () => {
    const cleaned = customOccupationDraft.trim().replace(/\s+/g, ' ').slice(0, 160);
    if (cleaned.length < 2) return;
    setValidationError('');
    if (selectedOccupations.length >= 6) return;
    if (!selectedOccupations.some((o) => o.toLowerCase() === cleaned.toLowerCase())) {
      setSelectedOccupations((prev) => [...prev, cleaned]);
    }
    setCustomOccupationDraft('');
  };

  const toggleBusinessModel = (label: string) => {
    setValidationError('');
    setSelectedBusinessModels((prev) => {
      if (prev.includes(label)) {
        return prev.length > 1 ? prev.filter((item) => item !== label) : prev;
      }
      if (prev.length >= 4) return [...prev.slice(1), label];
      return [...prev, label];
    });
  };

  const addCustomBusinessModel = () => {
    const cleaned = customBusinessModelDraft.trim().replace(/\s+/g, ' ').slice(0, 160);
    if (cleaned.length < 2) return;
    setValidationError('');
    if (selectedBusinessModels.length >= 5) return;
    if (!selectedBusinessModels.some((m) => m.toLowerCase() === cleaned.toLowerCase())) {
      setSelectedBusinessModels((prev) => [...prev, cleaned]);
    }
    setCustomBusinessModelDraft('');
  };

  const toggleBrandVoice = (voice: string) => {
    setBrandVoices((prev) => {
      if (prev.includes(voice)) {
        return prev.filter((t) => t !== voice);
      }
      if (prev.length >= 5) return [...prev.slice(1), voice];
      return [...prev, voice];
    });
  };

  const addCustomVoice = () => {
    const cleaned = customVoiceDraft.trim().replace(/\s+/g, ' ').slice(0, 120);
    if (cleaned.length < 2) return;
    if (brandVoices.length >= 6) return;
    if (!brandVoices.some((v) => v.toLowerCase() === cleaned.toLowerCase())) {
      setBrandVoices((prev) => [...prev, cleaned]);
    }
    setCustomVoiceDraft('');
  };

  const buildDraftPayload = (overrides?: {
    customIndustries?: string[];
    occupations?: string[];
    businessModels?: string[];
    brandVoices?: string[];
    provenWinners?: PersonalWinnerRecord[];
  }) => {
    const extraLinks = [...referenceLinks];
    const pendingLink = normalizeExternalUrl(newLinkDraft);
    if (pendingLink && !extraLinks.includes(pendingLink) && extraLinks.length < 4) {
      extraLinks.push(pendingLink);
    }

    const effectiveCustom = overrides?.customIndustries ?? customIndustries;
    const effectiveOccupations = overrides?.occupations ?? selectedOccupations;
    const effectiveModels = overrides?.businessModels ?? selectedBusinessModels;
    const effectiveVoices = overrides?.brandVoices ?? brandVoices;
    const effectiveProvenWinners = hasViralVideos
      ? (overrides?.provenWinners ?? provenWinners)
      : [];
    const effectiveViralVideos: ViralVideoSubmission[] = effectiveProvenWinners
      .slice(0, 4)
      .map((w) => personalWinnerToViralSubmission(w));

    const resolved = resolveCombinedNicheSelection({
      selectedNichePresetIds: selectedPresetIds,
      customNiches: effectiveCustom,
    });
    const resolvedGoal: GrowthObjectiveId = primaryGrowthObjective || 'followers-subscribers';
    const effectiveViralInsights = hasViralVideos
      ? viralInsights ||
        (effectiveProvenWinners.length > 0
          ? synthesizeViralInsightsFromWinners(effectiveProvenWinners, resolved.combinedLabel)
          : null)
      : null;

    return {
      instagramHandle: normalizedIg.handle,
      instagramUrl: normalizedIg.url,
      niche: resolved.combinedLabel,
      nichePresetId: resolved.primaryPresetId,
      niches: resolved.selectedNiches,
      selectedNichePresetIds: resolved.selectedNichePresetIds,
      customNiches: resolved.customNiches,
      occupationsSkills: effectiveOccupations,
      businessType: primaryBusinessTypeId,
      businessModels: effectiveModels,
      brandVoices: effectiveVoices,
      primaryGrowthObjective: resolvedGoal,
      targetFollowersMilestone,
      weeklyCadence,
      brandVoiceStyle: {
        toneAttributes: effectiveVoices,
        speakingCadence: speakingCadence.trim(),
        targetAudience: targetAudience.trim(),
        coreOffer: coreOffer.trim(),
        avoidRules: [],
        ...(writingSample.trim() ? { writingSample: writingSample.trim().slice(0, 1000) } : {}),
      },
      currentBottleneck,
      referenceLinks: extraLinks,
      hasViralVideos: hasViralVideos && effectiveProvenWinners.length > 0,
      viralVideos: effectiveViralVideos,
      provenWinners: effectiveProvenWinners,
      viralVideoInsights: effectiveViralInsights,
    };
  };

  const commitCompletion = async (
    profileToCommit: CreatorProfile,
    options: { launchTour: boolean }
  ) => {
    if (isCompleting) return;
    setIsCompleting(true);
    try {
      await onComplete(profileToCommit, options);
    } finally {
      setIsCompleting(false);
    }
  };

  const handleQuickFinish = async () => {
    if (isCompleting) return;
    setValidationError('');
    const pendingCustom = customIndustryDraft.trim().replace(/\s+/g, ' ').slice(0, 180);
    const effectiveCustom =
      pendingCustom.length >= 2 &&
      !customIndustries.some((c) => c.toLowerCase() === pendingCustom.toLowerCase())
        ? [...customIndustries, pendingCustom].slice(0, 4)
        : customIndustries;

    const draft = buildDraftPayload({ customIndustries: effectiveCustom });
    if (quickAudienceNote.trim()) {
      draft.brandVoiceStyle = {
        ...draft.brandVoiceStyle,
        targetAudience: quickAudienceNote.trim().slice(0, 320),
      };
    }
    const now = new Date().toISOString();
    const compiled = compileCreatorAIContext({
      instagramHandle: draft.instagramHandle,
      instagramUrl: draft.instagramUrl,
      niche: draft.niche,
      nichePresetId: draft.nichePresetId,
      niches: draft.niches,
      selectedNichePresetIds: draft.selectedNichePresetIds,
      customNiches: draft.customNiches,
      occupationsSkills: draft.occupationsSkills,
      businessType: draft.businessType,
      businessModels: draft.businessModels,
      brandVoices: draft.brandVoices,
      primaryGrowthObjective: draft.primaryGrowthObjective,
      targetFollowersMilestone: draft.targetFollowersMilestone,
      weeklyCadence: draft.weeklyCadence,
      brandVoiceStyle: draft.brandVoiceStyle,
      currentBottleneck: draft.currentBottleneck,
      viralVideos: draft.viralVideos,
      viralVideoInsights: draft.viralVideoInsights,
    });
    const completedProfile = sanitizeCreatorProfilePayload({
      ...initialProfile,
      ...draft,
      analyzedLinks: draft.referenceLinks.map((url) => ({
        url,
        kind: 'other' as const,
        status: 'pending' as const,
      })),
      aiContext: compiled,
      onboardingCompletedAt: now,
      onboardingSkippedAt: null,
      updatedAt: now,
    });
    await commitCompletion(completedProfile, { launchTour: false });
  };

  const handleNextStep = () => {
    if (isCompleting) return;
    setValidationError('');
    if (isQuickStart) {
      if (stepIndex === 0) {
        let nextCustom = customIndustries;
        const pendingCustom = customIndustryDraft.trim().replace(/\s+/g, ' ').slice(0, 180);
        if (
          pendingCustom.length >= 2 &&
          nextCustom.length < 4 &&
          !nextCustom.some((c) => c.toLowerCase() === pendingCustom.toLowerCase())
        ) {
          nextCustom = [...nextCustom, pendingCustom];
          setCustomIndustries(nextCustom);
          setCustomIndustryDraft('');
        }
        if (selectedPresetIds.length === 0 && nextCustom.length === 0) {
          setValidationError(t('public.onboarding.wizard.validation.pickNiche'));
          return;
        }
        if (!primaryGrowthObjective) {
          setValidationError(t('public.onboarding.wizard.quickStep1.primaryGoalLabel'));
          return;
        }
        setStepIndex(1);
        return;
      }
      void handleQuickFinish();
      return;
    }

    if (stepIndex === 0) {
      if (!normalizedIg.handle && !freshAccountConfirmed) {
        setValidationError(t('public.onboarding.wizard.validation.igOrFresh'));
        return;
      }
    }
    if (stepIndex === 1) {
      let nextCustom = customIndustries;
      const pendingCustom = customIndustryDraft.trim().replace(/\s+/g, ' ').slice(0, 180);
      if (
        pendingCustom.length >= 2 &&
        nextCustom.length < 4 &&
        !nextCustom.some((c) => c.toLowerCase() === pendingCustom.toLowerCase())
      ) {
        nextCustom = [...nextCustom, pendingCustom];
        setCustomIndustries(nextCustom);
        setCustomIndustryDraft('');
      }
      if (customOccupationDraft.trim().length >= 2) {
        addCustomOccupation();
      }
      if (customBusinessModelDraft.trim().length >= 2) {
        addCustomBusinessModel();
      }
      if (selectedPresetIds.length === 0 && nextCustom.length === 0) {
        setValidationError(t('public.onboarding.wizard.validation.pickNiche'));
        return;
      }
    }
    if (stepIndex === 2 && !primaryGrowthObjective) {
      setValidationError(t('public.onboarding.wizard.quickStep1.primaryGoalLabel'));
      return;
    }
    if (stepIndex === 4 && customVoiceDraft.trim().length >= 2) {
      addCustomVoice();
    }

    if (stepIndex < activeStepLabels.length - 1) {
      setStepIndex((prev) => prev + 1);
    } else {
      void runAiSynthesis();
    }
  };

  const handleBackStep = () => {
    setValidationError('');
    if (stepIndex > 0) {
      setStepIndex((prev) => prev - 1);
    }
  };

  const handleSkipForNow = async () => {
    if (!onSkip || isCompleting) return;
    setValidationError('');
    setIsCompleting(true);
    try {
      const pendingCustom = customIndustryDraft.trim().replace(/\s+/g, ' ').slice(0, 180);
      const effectiveCustom =
        pendingCustom.length >= 2 &&
        !customIndustries.some((c) => c.toLowerCase() === pendingCustom.toLowerCase())
          ? [...customIndustries, pendingCustom].slice(0, 4)
          : customIndustries;

      const draft = buildDraftPayload({ customIndustries: effectiveCustom });
      const now = new Date().toISOString();
      const compiled = compileCreatorAIContext({
        instagramHandle: draft.instagramHandle,
        instagramUrl: draft.instagramUrl,
        niche: draft.niche,
        nichePresetId: draft.nichePresetId,
        niches: draft.niches,
        selectedNichePresetIds: draft.selectedNichePresetIds,
        customNiches: draft.customNiches,
        occupationsSkills: draft.occupationsSkills,
        businessType: draft.businessType,
        businessModels: draft.businessModels,
        brandVoices: draft.brandVoices,
        primaryGrowthObjective: draft.primaryGrowthObjective,
        targetFollowersMilestone: draft.targetFollowersMilestone,
        weeklyCadence: draft.weeklyCadence,
        brandVoiceStyle: draft.brandVoiceStyle,
        currentBottleneck: draft.currentBottleneck,
        viralVideos: draft.viralVideos,
        viralVideoInsights: draft.viralVideoInsights,
      });
      const skippedProfile = sanitizeCreatorProfilePayload({
        ...initialProfile,
        ...draft,
        analyzedLinks: draft.referenceLinks.map((url) => ({
          url,
          kind: 'other' as const,
          status: 'pending' as const,
        })),
        aiContext: compiled,
        onboardingCompletedAt: initialProfile?.onboardingCompletedAt ?? null,
        onboardingSkippedAt: initialProfile?.onboardingCompletedAt ? null : now,
        updatedAt: now,
      });
      await onSkip(skippedProfile);
    } finally {
      setIsCompleting(false);
    }
  };

  const runAiSynthesis = async () => {
    const draft = buildDraftPayload();
    setPhase('synthesizing');
    setActiveSynthesisStage(0);
    setSynthesisNotice('');

    if (stageIntervalRef.current !== null) {
      window.clearInterval(stageIntervalRef.current);
    }
    stageIntervalRef.current = window.setInterval(() => {
      setActiveSynthesisStage((prev) => (prev < SYNTHESIS_STAGE_KEYS.length - 1 ? prev + 1 : prev));
    }, 650);

    const startedAt = Date.now();
    let finalProfile: CreatorProfile;

    try {
      const res = await aiFetch(
        '/api/onboarding/synthesize',
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(draft),
        },
        { disableAutoRetry: true }
      );

      if (res.ok) {
        const data = (await res.json()) as {
          profile?: CreatorProfile;
          analyzedLinks?: CreatorAnalyzedLink[];
          viralVideoInsights?: ViralVideoInsights | null;
          usedGemini?: boolean;
        };
        if (data?.profile) {
          finalProfile = sanitizeCreatorProfilePayload({
            ...data.profile,
            onboardingCompletedAt: new Date().toISOString(),
            onboardingSkippedAt: null,
          });
        } else {
          throw new Error('Missing synthesized profile');
        }
      } else {
        throw new Error(`Synthesis request returned ${res.status}`);
      }
    } catch {
      const now = new Date().toISOString();
      const compiled = compileCreatorAIContext({
        instagramHandle: draft.instagramHandle,
        instagramUrl: draft.instagramUrl,
        niche: draft.niche,
        nichePresetId: draft.nichePresetId,
        niches: draft.niches,
        selectedNichePresetIds: draft.selectedNichePresetIds,
        customNiches: draft.customNiches,
        occupationsSkills: draft.occupationsSkills,
        businessType: draft.businessType,
        businessModels: draft.businessModels,
        brandVoices: draft.brandVoices,
        primaryGrowthObjective: draft.primaryGrowthObjective,
        targetFollowersMilestone: draft.targetFollowersMilestone,
        weeklyCadence: draft.weeklyCadence,
        brandVoiceStyle: draft.brandVoiceStyle,
        currentBottleneck: draft.currentBottleneck,
        viralVideos: draft.viralVideos,
        viralVideoInsights: draft.viralVideoInsights,
      });
      finalProfile = sanitizeCreatorProfilePayload({
        ...draft,
        aiContext: compiled,
        onboardingCompletedAt: now,
        onboardingSkippedAt: null,
        updatedAt: now,
      });
      setSynthesisNotice(t('public.onboarding.wizard.readySub'));
    }

    const elapsed = Date.now() - startedAt;
    const minWait = prefersReducedMotion ? 0 : 950;
    if (elapsed < minWait) {
      await new Promise((resolve) => setTimeout(resolve, minWait - elapsed));
    }

    if (stageIntervalRef.current !== null) {
      window.clearInterval(stageIntervalRef.current);
      stageIntervalRef.current = null;
    }

    setActiveSynthesisStage(SYNTHESIS_STAGE_KEYS.length - 1);
    setSynthesizedProfile(finalProfile);
    setPhase('reveal');
  };

  const submittedLinksForDisplay = useMemo(() => {
    const list: string[] = [];
    if (normalizedIg.url) list.push(normalizedIg.url);
    for (const u of referenceLinks) {
      if (!list.includes(u)) list.push(u);
    }
    return list;
  }, [normalizedIg.url, referenceLinks]);

  const customOccupationsOnly = selectedOccupations.filter(
    (o) => !OCCUPATION_SKILL_OPTIONS.includes(o)
  );
  const customModelsOnly = selectedBusinessModels.filter(
    (m) => !BUSINESS_TYPE_OPTIONS.some((b) => b.label === m)
  );
  const customVoicesOnly = brandVoices.filter((v) => !TONE_ATTRIBUTE_OPTIONS.includes(v));

  if (useGuidedBrandFlow) {
    return (
      <OnboardingBrandGuidedFlow
        profileId={activeProfileRecord?.id || 'default'}
        initialProfile={initialProfile}
        activeProfileRecord={activeProfileRecord}
        isRecalibrating={isRecalibrating}
        onConfirmed={async ({ profile, confirmedDna }) => {
          await onComplete(profile, {
            launchTour: false,
            alreadyConfirmedOnServer: true,
            confirmedDna,
          });
        }}
        onSkip={onSkip ? () => handleSkipForNow() : undefined}
        onCancel={isRecalibrating ? onCancelRecalibrate : undefined}
        onSwitchToDeepWizard={
          isRecalibrating ? () => setUseGuidedBrandFlow(false) : undefined
        }
      />
    );
  }

  return (
    <div
      data-testid="onboarding-experience"
      className="fixed inset-0 z-[95] flex flex-col h-[100dvh] w-full overflow-hidden bg-[#07090D] text-[#E6EEF2] selection:bg-[#38bdf8]/25 selection:text-white"
    >
      {/* 1. Sticky Top Calibration Header */}
      <header className="shrink-0 w-full border-b border-white/[0.08] bg-[#08090a]/92 backdrop-blur-xl z-20">
        <div className="max-w-4xl mx-auto px-4 sm:px-6 min-h-[56px] py-2 flex items-center justify-between gap-3">
          <div className="flex items-center gap-3 min-w-0">
            <span className="inline-flex h-8 px-2 items-center justify-center rounded-md bg-[#ffffff] text-[#08090a] font-bold text-xs tracking-wider shrink-0">
              YM
            </span>
            <div className="min-w-0">
              <p className="text-xs font-semibold tracking-wide text-[#f7f8f8] truncate">
                {isRecalibrating
                  ? t('public.onboarding.wizard.deepenTitle')
                  : t('public.onboarding.wizard.quickStartTitle')}
              </p>
              <p className="text-[11px] text-[#8a8f98] truncate">
                {phase === 'steps'
                  ? t('public.onboarding.wizard.stepProgress', {
                      current: stepIndex + 1,
                      total: activeStepLabels.length,
                      label: activeStepLabels[stepIndex],
                    })
                  : phase === 'synthesizing'
                    ? t('public.onboarding.wizard.synthesizingSub')
                    : t('public.onboarding.wizard.readySub')}
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            <LanguageSwitcher variant="compact" align="right" />
            {isGuest && phase === 'steps' && (
              <span className="hidden sm:inline text-[11px] text-[#8a8f98] tabular-nums">
                {t('public.onboarding.wizard.guestSession')}
              </span>
            )}
            {phase === 'steps' && isRecalibrating && onCancelRecalibrate ? (
              <button
                type="button"
                data-testid="onboarding-cancel-recalibrate-btn"
                onClick={onCancelRecalibrate}
                className="min-h-[44px] sm:min-h-[36px] text-xs font-medium text-[#8a8f98] hover:text-white transition-colors px-2.5 py-1.5 rounded-md hover:bg-[#191a1f] cursor-pointer"
              >
                {t('actions.cancel')}
              </button>
            ) : phase === 'steps' && onSkip ? (
              <button
                type="button"
                data-testid="onboarding-skip-btn"
                disabled={isCompleting}
                onClick={() => void handleSkipForNow()}
                className="inline-flex min-h-[44px] sm:min-h-[36px] items-center gap-1.5 text-xs font-medium text-[#d0d6e0] hover:text-white bg-[#111215] hover:bg-[#191a1f] border border-white/[0.1] hover:border-white/[0.2] transition-colors px-3 py-1.5 rounded-md cursor-pointer disabled:opacity-50"
              >
                <SkipForward className="w-3.5 h-3.5 text-[#38bdf8]" aria-hidden="true" />
                <span>{t('public.onboarding.guided.skipForNow')}</span>
              </button>
            ) : phase === 'steps' ? (
              <span className="hidden md:inline text-[11px] font-mono text-[#8a8f98]">
                {t('public.onboarding.wizard.quickSetup')}
              </span>
            ) : null}
          </div>
        </div>

        {/* Segment progress indicator */}
        {phase === 'steps' && (
          <div className="max-w-4xl mx-auto px-4 sm:px-6 pb-3">
            <div
              className={`grid gap-1.5 ${isQuickStart ? 'grid-cols-2' : 'grid-cols-7'}`}
              role="progressbar"
              aria-valuenow={stepIndex + 1}
              aria-valuemin={1}
              aria-valuemax={activeStepLabels.length}
              aria-label={t('public.onboarding.wizard.progressAria')}
            >
              {activeStepLabels.map((label, idx) => {
                const isDone = idx < stepIndex;
                const isActive = idx === stepIndex;
                return (
                  <button
                    key={idx}
                    type="button"
                    onClick={() => {
                      if (idx <= stepIndex) {
                        setStepIndex(idx);
                      }
                    }}
                    disabled={idx > stepIndex}
                    aria-label={t('public.onboarding.wizard.stepAria', {
                      index: idx + 1,
                      label,
                    })}
                    className="group flex flex-col gap-1 text-left focus:outline-none disabled:cursor-default"
                  >
                    <div
                      className={`h-1 w-full rounded-full transition-colors ${
                        isActive
                          ? 'bg-[#38bdf8]'
                          : isDone
                            ? 'bg-[#22c55e]'
                            : 'bg-white/[0.1]'
                      }`}
                    />
                    <span
                      className={`hidden sm:block text-[10px] truncate transition-colors ${
                        isActive
                          ? 'text-[#38bdf8] font-medium'
                          : isDone
                            ? 'text-[#d0d6e0]'
                            : 'text-[#8a8f98]'
                      }`}
                    >
                      {idx + 1}. {label}
                    </span>
                  </button>
                );
              })}
            </div>
          </div>
        )}
      </header>

      {/* 2. Dedicated Scrollable Main Content Viewport (isolated from underlying canvas wheel zoom) */}
      <main
        ref={scrollContainerRef}
        data-onboarding-scroll="true"
        onWheel={(e) => {
          e.stopPropagation();
        }}
        className="flex-1 min-h-0 overflow-y-auto overscroll-contain w-full"
      >
        <div className="max-w-4xl mx-auto px-4 sm:px-6 py-6 sm:py-8 pb-10">
        {phase === 'steps' && (
          <div>
            <section
              key={`step-${isQuickStart ? 'quick' : 'deep'}-${stepIndex}`}
              className="space-y-6"
            >
                  {/* QUICK START STEP 1: Niche & Audience + Primary Goal */}
                  {isQuickStart && stepIndex === 0 && (
                    <div className="space-y-6" data-testid="onboarding-quick-step-1">
                      <div className="space-y-2 max-w-2xl">
                        <p className="text-xs font-semibold uppercase tracking-[0.14em] text-[#38bdf8]">
                          {t('public.onboarding.wizard.quickStep1.eyebrow')}
                        </p>
                        <h1 className="text-2xl sm:text-3xl font-semibold tracking-tight text-white">
                          {t('public.onboarding.wizard.quickStep1.title')}
                        </h1>
                        <p className="text-sm text-[#8a8f98] leading-relaxed">
                          {t('public.onboarding.wizard.quickStep1.subtitle')}
                        </p>
                      </div>

                      <div className="bg-[#111215] border border-white/[0.09] rounded-xl p-5 space-y-5">
                        <div className="space-y-2.5">
                          <label className="block text-xs font-medium text-[#d0d6e0]">
                            {t('public.onboarding.wizard.quickStep1.pickNicheLabel')}
                          </label>
                          <div className="flex flex-wrap gap-2">
                            {domainPresets.slice(0, 10).map((preset) => {
                              const selected = selectedPresetIds.includes(preset.id);
                              const localized = getLocalizedNichePreset(preset.id, t, preset);
                              return (
                                <button
                                  key={preset.id}
                                  type="button"
                                  data-testid={`quick-niche-chip-${preset.id}`}
                                  onClick={() => {
                                    toggleNichePreset(preset.id);
                                    setValidationError('');
                                  }}
                                  className={`min-h-[40px] px-3 py-1.5 rounded-lg border text-xs font-medium transition-colors cursor-pointer ${
                                    selected
                                      ? 'bg-[#191a1f] border-[#38bdf8] text-white'
                                      : 'bg-[#08090a] border-white/[0.09] text-[#d0d6e0] hover:border-white/[0.2] hover:text-white'
                                  }`}
                                >
                                  {localized.label}
                                </button>
                              );
                            })}
                          </div>
                          <div className="space-y-2.5 pt-1">
                            <input
                              type="text"
                              data-testid="quick-custom-niche-input"
                              value={customIndustryDraft}
                              onChange={(e) => {
                                setCustomIndustryDraft(e.target.value);
                                setValidationError('');
                              }}
                              placeholder={t('public.onboarding.wizard.quickStep1.customNichePlaceholder')}
                              className="min-h-[44px] w-full bg-[#191a1f] border border-white/[0.1] focus:border-[#38bdf8] rounded-lg px-3.5 py-2.5 text-base sm:text-sm text-white placeholder-[#8a8f98]/60 outline-none"
                            />
                            <input
                              type="text"
                              data-testid="quick-audience-input"
                              value={quickAudienceNote}
                              onChange={(e) => setQuickAudienceNote(e.target.value)}
                              placeholder={t('public.onboarding.wizard.quickStep1.audiencePlaceholder')}
                              className="min-h-[44px] w-full bg-[#191a1f] border border-white/[0.1] focus:border-[#38bdf8] rounded-lg px-3.5 py-2.5 text-base sm:text-sm text-white placeholder-[#8a8f98]/60 outline-none"
                            />
                          </div>
                        </div>

                        <div className="space-y-2.5 pt-2 border-t border-white/[0.09]">
                          <label className="block text-xs font-medium text-[#d0d6e0]">
                            {t('public.onboarding.wizard.quickStep1.primaryGoalLabel')}
                          </label>
                          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                            {GROWTH_OBJECTIVE_OPTIONS.map((goal) => {
                              const selected = primaryGrowthObjective === goal.id;
                              const localizedGoal = getLocalizedGrowthObjective(goal.id, t, goal);
                              return (
                                <button
                                  key={goal.id}
                                  type="button"
                                  data-testid={`quick-goal-card-${goal.id}`}
                                  onClick={() => setPrimaryGrowthObjective(goal.id)}
                                  className={`min-h-[44px] text-left p-3 rounded-lg border transition-colors cursor-pointer ${
                                    selected
                                      ? 'bg-[#191a1f] border-[#38bdf8] text-white'
                                      : 'bg-[#08090a] border-white/[0.09] text-[#d0d6e0] hover:border-white/[0.2]'
                                  }`}
                                >
                                  <div className="flex items-center justify-between gap-2">
                                    <span className="text-xs font-semibold flex items-center gap-1.5">
                                      <Target className="w-3.5 h-3.5 text-[#38bdf8] shrink-0" />
                                      {localizedGoal.label}
                                    </span>
                                    {selected && <Check className="w-3.5 h-3.5 text-[#38bdf8] shrink-0" />}
                                  </div>
                                </button>
                              );
                            })}
                          </div>
                        </div>
                      </div>
                    </div>
                  )}

                  {/* QUICK START STEP 2: Optional Instagram Handle or Starting Fresh */}
                  {isQuickStart && stepIndex === 1 && (
                    <div className="space-y-6" data-testid="onboarding-quick-step-2">
                      <div className="space-y-2 max-w-2xl">
                        <p className="text-xs font-semibold uppercase tracking-[0.14em] text-[#38bdf8]">
                          {t('public.onboarding.wizard.quickStep2.eyebrow')}
                        </p>
                        <h1 className="text-2xl sm:text-3xl font-semibold tracking-tight text-white">
                          {t('public.onboarding.wizard.quickStep2.title')}
                        </h1>
                        <p className="text-sm text-[#8a8f98] leading-relaxed">
                          {t('public.onboarding.wizard.quickStep2.subtitle')}
                        </p>
                      </div>

                      <div className="bg-[#111215] border border-white/[0.09] rounded-xl p-5 sm:p-6 space-y-4">
                        <div className="space-y-2">
                          <label
                            htmlFor="quick-ig-handle"
                            className="flex items-center gap-2 text-xs font-medium text-[#d0d6e0]"
                          >
                            <Instagram className="w-3.5 h-3.5 text-[#38bdf8]" />
                            {t('public.onboarding.wizard.quickStep2.igLabel')}
                          </label>
                          <input
                            id="quick-ig-handle"
                            data-testid="onboarding-ig-input"
                            type="text"
                            value={instagramInput}
                            onChange={(e) => {
                              setInstagramInput(e.target.value);
                              if (e.target.value.trim()) setFreshAccountConfirmed(false);
                              setValidationError('');
                            }}
                            placeholder={t('public.onboarding.wizard.quickStep2.igPlaceholder')}
                            className="min-h-[44px] w-full bg-[#191a1f] border border-white/[0.1] focus:border-[#38bdf8] rounded-lg px-3.5 py-2.5 text-base sm:text-sm text-white placeholder-[#8a8f98]/60 outline-none transition-colors"
                          />
                          {normalizedIg.handle && (
                            <p className="text-xs text-[#22c55e]">
                              {t('public.onboarding.wizard.quickStep2.readyToTrack', {
                                handle: normalizedIg.handle,
                              })}
                            </p>
                          )}
                        </div>

                        <label className="flex items-center gap-2.5 pt-2 border-t border-white/[0.09] text-xs text-[#d0d6e0] cursor-pointer select-none">
                          <input
                            type="checkbox"
                            data-testid="onboarding-fresh-account-checkbox"
                            checked={freshAccountConfirmed}
                            onChange={(e) => {
                              setFreshAccountConfirmed(e.target.checked);
                              if (e.target.checked) setInstagramInput('');
                              setValidationError('');
                            }}
                            className="h-4 w-4 rounded border-white/25 bg-[#191a1f] accent-[#38bdf8]"
                          />
                          <span>{t('public.onboarding.wizard.quickStep2.startingFreshCheck')}</span>
                        </label>
                      </div>
                    </div>
                  )}

                  {/* DEEP CALIBRATION STEP 1: Instagram Identity */}
                  {!isQuickStart && stepIndex === 0 && (
                    <div className="space-y-6">
                      <div className="space-y-2 max-w-2xl">
                        <p className="text-xs font-semibold uppercase tracking-[0.14em] text-[#38bdf8]">
                          {t('public.onboarding.wizard.deepStep1.eyebrow')}
                        </p>
                        <h1 className="text-2xl sm:text-3xl font-semibold tracking-tight text-white">
                          {t('public.onboarding.wizard.deepStep1.title')}
                        </h1>
                        <p className="text-sm text-[#8a8f98] leading-relaxed">
                          {t('public.onboarding.wizard.deepStep1.subtitle')}
                        </p>
                      </div>

                      <div className="grid gap-4 bg-[#111215] border border-white/[0.09] rounded-xl p-5 sm:p-6">
                        <div className="space-y-2">
                          <label
                            htmlFor="onboarding-ig-handle"
                            className="flex items-center gap-2 text-xs font-medium text-[#d0d6e0]"
                          >
                            <Instagram className="w-3.5 h-3.5 text-[#38bdf8]" />
                            {t('public.onboarding.wizard.deepStep1.igLabel')}
                          </label>
                          <input
                            id="onboarding-ig-handle"
                            data-testid="onboarding-ig-input"
                            type="text"
                            value={instagramInput}
                            onChange={(e) => {
                              setInstagramInput(e.target.value);
                              if (e.target.value.trim()) setFreshAccountConfirmed(false);
                              setValidationError('');
                            }}
                            placeholder={t('public.onboarding.wizard.quickStep2.igPlaceholder')}
                            className="min-h-[44px] w-full bg-[#191a1f] border border-white/[0.1] focus:border-[#38bdf8] rounded-lg px-3.5 py-2.5 text-base sm:text-sm text-white placeholder-[#8a8f98]/60 outline-none transition-colors"
                          />
                          {normalizedIg.handle ? (
                            <p className="text-xs text-[#22c55e]">
                              {t('public.onboarding.wizard.deepStep1.detectedProfile', {
                                handle: normalizedIg.handle,
                                url: normalizedIg.url,
                              })}
                            </p>
                          ) : (
                            <label className="inline-flex items-center gap-2 pt-1 text-xs text-[#8a8f98] cursor-pointer select-none">
                              <input
                                type="checkbox"
                                data-testid="onboarding-fresh-account-checkbox"
                                checked={freshAccountConfirmed}
                                onChange={(e) => {
                                  setFreshAccountConfirmed(e.target.checked);
                                  setValidationError('');
                                }}
                                className="h-3.5 w-3.5 rounded border-white/25 bg-[#191a1f] accent-[#38bdf8]"
                              />
                              {t('public.onboarding.wizard.deepStep1.freshAccountCheck')}
                            </label>
                          )}
                        </div>

                        <div className="pt-2 border-t border-white/[0.09] space-y-2.5">
                          <label
                            htmlFor="onboarding-extra-link"
                            className="flex items-center gap-2 text-xs font-medium text-[#d0d6e0]"
                          >
                            <Globe className="w-3.5 h-3.5 text-[#8a8f98]" />
                            {t('public.onboarding.wizard.deepStep1.extraLinksLabel')}
                          </label>
                          <div className="flex flex-col sm:flex-row gap-2">
                            <input
                              id="onboarding-extra-link"
                              type="text"
                              value={newLinkDraft}
                              onChange={(e) => setNewLinkDraft(e.target.value)}
                              onKeyDown={(e) => {
                                if (e.key === 'Enter') {
                                  e.preventDefault();
                                  addReferenceLink();
                                }
                              }}
                              placeholder={t('public.onboarding.wizard.deepStep1.extraLinksPlaceholder')}
                              className="min-h-[44px] flex-1 bg-[#191a1f] border border-white/[0.1] focus:border-[#38bdf8] rounded-lg px-3.5 py-2 text-base sm:text-sm text-white placeholder-[#8a8f98]/60 outline-none transition-colors"
                            />
                            <button
                              type="button"
                              onClick={addReferenceLink}
                              disabled={referenceLinks.length >= 4}
                              className="inline-flex min-h-[44px] items-center justify-center gap-1.5 px-3.5 py-2 rounded-lg bg-[#191a1f] hover:border-white/[0.22] border border-white/[0.1] text-xs font-medium text-[#f7f8f8] disabled:opacity-40 transition-colors shrink-0 cursor-pointer"
                            >
                              <Plus className="w-3.5 h-3.5" />
                              {t('public.onboarding.wizard.deepStep1.addLink')}
                            </button>
                          </div>

                          {referenceLinks.length > 0 && (
                            <ul className="space-y-1.5 pt-1">
                              {referenceLinks.map((url) => (
                                <li
                                  key={url}
                                  className="flex items-center justify-between gap-2 px-3 py-2 rounded-lg bg-[#08090a] border border-white/[0.09] text-xs text-[#d0d6e0]"
                                >
                                  <span className="truncate">{url}</span>
                                  <button
                                    type="button"
                                    onClick={() => removeReferenceLink(url)}
                                    aria-label={t('public.onboarding.guided.removeItemAria', {
                                      item: url,
                                    })}
                                    className="text-[#8a8f98] hover:text-rose-400 transition-colors shrink-0 cursor-pointer"
                                  >
                                    <Trash2 className="w-3.5 h-3.5" />
                                  </button>
                                </li>
                              ))}
                            </ul>
                          )}
                        </div>
                      </div>
                    </div>
                  )}

                  {/* STEP 2: Multi-Select Niches, Occupations/Skills & Multi-Select Business Models */}
                  {!isQuickStart && stepIndex === 1 && (
                    <div className="space-y-6">
                      <div className="space-y-2 max-w-2xl">
                        <p className="text-xs font-semibold uppercase tracking-[0.14em] text-[#38bdf8]">
                          {t('public.onboarding.wizard.deepStep2.eyebrow')}
                        </p>
                        <h1 className="font-display text-2xl sm:text-3xl font-bold tracking-tight text-white text-balance">
                          {t('public.onboarding.wizard.deepStep2.title')}
                        </h1>
                        <p className="text-sm text-[#8a8f98] leading-relaxed">
                          {t('public.onboarding.wizard.deepStep2.subtitle')}
                        </p>
                      </div>

                      {/* 2A. Niches / Industries Multi-Select */}
                      <div className="space-y-3">
                        <div className="flex items-center justify-between gap-2">
                          <p className="text-xs font-semibold text-[#f7f8f8]">
                            {t('public.onboarding.wizard.deepStep2.nichesHeading')}
                          </p>
                          <span className="text-[11px] font-mono text-[#8a8f98]">
                            {t('public.onboarding.wizard.deepStep2.selectedCount', {
                              count: selectedPresetIds.length + customIndustries.length,
                            })}
                          </span>
                        </div>
                        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-2.5">
                          {domainPresets.map((preset) => {
                            const selected = selectedPresetIds.includes(preset.id);
                            const localized = getLocalizedNichePreset(preset.id, t, preset);
                            return (
                              <button
                                key={preset.id}
                                type="button"
                                aria-pressed={selected}
                                data-testid={`niche-card-${preset.id}`}
                                onClick={() => toggleNichePreset(preset.id)}
                                className={`text-left p-3.5 rounded-xl border transition-colors cursor-pointer ${
                                  selected
                                    ? 'bg-[#191a1f] border-[#38bdf8] text-white'
                                    : 'bg-[#111215] border-white/[0.09] text-[#d0d6e0] hover:border-white/[0.2]'
                                }`}
                              >
                                <div className="flex items-center justify-between gap-2 mb-1.5">
                                  <span className="text-sm font-semibold">{localized.shortLabel}</span>
                                  <span
                                    className={`inline-flex h-4 w-4 items-center justify-center rounded border shrink-0 transition-colors ${
                                      selected
                                        ? 'bg-[#38bdf8] border-[#38bdf8] text-[#08090a]'
                                        : 'border-white/25 bg-transparent'
                                    }`}
                                  >
                                    {selected && <Check className="w-3 h-3 stroke-[3]" />}
                                  </span>
                                </div>
                                <p className="text-xs text-[#8a8f98] leading-snug line-clamp-2">
                                  {localized.description}
                                </p>
                              </button>
                            );
                          })}
                        </div>

                        {/* Custom Industry Adder */}
                        <div className="bg-[#111215] border border-white/[0.09] rounded-xl p-4 space-y-3">
                          <div className="flex flex-col sm:flex-row gap-2">
                            <input
                              id="onboarding-custom-niche"
                              data-testid="onboarding-custom-niche-input"
                              type="text"
                              value={customIndustryDraft}
                              onChange={(e) => {
                                setCustomIndustryDraft(e.target.value);
                                setValidationError('');
                              }}
                              onKeyDown={(e) => {
                                if (e.key === 'Enter') {
                                  e.preventDefault();
                                  addCustomIndustry();
                                }
                              }}
                              placeholder={t('public.onboarding.wizard.deepStep2.customIndustryPlaceholder')}
                              className="min-h-[44px] flex-1 bg-[#191a1f] border border-white/[0.1] focus:border-[#38bdf8] rounded-lg px-3.5 py-2 text-base sm:text-sm text-white placeholder-[#8a8f98]/60 outline-none"
                            />
                            <button
                              type="button"
                              data-testid="onboarding-add-custom-niche-btn"
                              onClick={addCustomIndustry}
                              disabled={customIndustries.length >= 4}
                              className="inline-flex min-h-[44px] items-center justify-center gap-1.5 px-3.5 py-2 rounded-lg bg-[#191a1f] hover:border-white/[0.22] border border-white/[0.1] text-xs font-medium text-[#f7f8f8] disabled:opacity-40 transition-colors shrink-0 cursor-pointer"
                            >
                              <Plus className="w-3.5 h-3.5" />
                              {t('public.onboarding.wizard.deepStep2.addIndustry')}
                            </button>
                          </div>

                          {(selectedPresetIds.length > 0 || customIndustries.length > 0) && (
                            <div
                              data-testid="onboarding-selected-niches"
                              className="pt-2 border-t border-white/[0.09] flex flex-wrap items-center gap-1.5"
                            >
                              <span className="text-[11px] font-mono text-[#8a8f98] mr-1">
                                {t('public.onboarding.wizard.deepStep2.activeBlend')}
                              </span>
                              {selectedPresetIds.map((id) => {
                                const meta = getNichePresetMeta(id);
                                const localized = getLocalizedNichePreset(id, t, meta);
                                return (
                                  <button
                                    key={id}
                                    type="button"
                                    onClick={() => toggleNichePreset(id)}
                                    className="inline-flex items-center gap-1 px-2.5 py-1 rounded-md bg-[#38bdf8]/15 border border-[#38bdf8]/40 text-[11px] font-medium text-[#7dd3fc] hover:bg-[#38bdf8]/25 transition-colors cursor-pointer"
                                  >
                                    {localized.shortLabel}
                                    <X className="w-3 h-3" />
                                  </button>
                                );
                              })}
                              {customIndustries.map((industry) => (
                                <button
                                  key={industry}
                                  type="button"
                                  onClick={() => removeCustomIndustry(industry)}
                                  className="inline-flex items-center gap-1 px-2.5 py-1 rounded-md bg-[#22c55e]/15 border border-[#22c55e]/40 text-[11px] font-medium text-[#bbf7d0] hover:bg-[#22c55e]/25 transition-colors cursor-pointer"
                                >
                                  {getLocalizedNicheLabel(industry, t)}
                                  <X className="w-3 h-3" />
                                </button>
                              ))}
                            </div>
                          )}
                        </div>
                      </div>

                      {/* 2B. Multi-Select Occupations & Skills */}
                      <div className="bg-[#111215] border border-white/[0.09] rounded-xl p-4 sm:p-5 space-y-3">
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <p className="text-xs font-semibold text-[#f7f8f8] flex items-center gap-1.5">
                            <Briefcase className="w-3.5 h-3.5 text-[#22c55e]" />
                            {t('public.onboarding.wizard.deepStep2.occupationsHeading')}
                          </p>
                          <span className="text-[11px] font-mono text-[#8a8f98]">
                            {t('public.onboarding.wizard.deepStep2.occupationsHint')}
                          </span>
                        </div>
                        <div className="flex flex-wrap gap-2">
                          {OCCUPATION_SKILL_OPTIONS.map((role) => {
                            const active = selectedOccupations.includes(role);
                            return (
                              <button
                                key={role}
                                type="button"
                                aria-pressed={active}
                                data-testid={`occupation-option-${role.toLowerCase().replace(/[^a-z0-9]+/g, '-')}`}
                                onClick={() => toggleOccupation(role)}
                                className={`inline-flex min-h-[38px] items-center gap-1.5 px-3 py-1.5 rounded-lg border text-xs font-medium transition-colors cursor-pointer ${
                                  active
                                    ? 'bg-[#22c55e]/15 border-[#22c55e] text-[#bbf7d0]'
                                    : 'bg-[#08090a] border-white/[0.09] text-[#d0d6e0] hover:border-white/[0.2]'
                                }`}
                              >
                                {active && <Check className="w-3 h-3" />}
                                {getLocalizedOccupationLabel(role, t)}
                              </button>
                            );
                          })}
                          {customOccupationsOnly.map((role) => (
                            <button
                              key={role}
                              type="button"
                              onClick={() => toggleOccupation(role)}
                              className="inline-flex min-h-[38px] items-center gap-1 px-3 py-1.5 rounded-lg bg-[#22c55e]/15 border border-[#22c55e] text-xs font-medium text-[#bbf7d0] cursor-pointer"
                            >
                              {role}
                              <X className="w-3 h-3" />
                            </button>
                          ))}
                        </div>
                        <div className="flex flex-col sm:flex-row gap-2 pt-1">
                          <input
                            type="text"
                            data-testid="onboarding-custom-occupation-input"
                            value={customOccupationDraft}
                            onChange={(e) => setCustomOccupationDraft(e.target.value)}
                            onKeyDown={(e) => {
                              if (e.key === 'Enter') {
                                e.preventDefault();
                                addCustomOccupation();
                              }
                            }}
                            placeholder={t('public.onboarding.wizard.deepStep2.customOccupationPlaceholder')}
                            className="min-h-[44px] flex-1 bg-[#191a1f] border border-white/[0.1] focus:border-[#22c55e] rounded-lg px-3 py-1.5 text-base sm:text-xs text-white placeholder-[#8a8f98]/60 outline-none"
                          />
                          <button
                            type="button"
                            onClick={addCustomOccupation}
                            disabled={selectedOccupations.length >= 6}
                            className="inline-flex min-h-[44px] items-center justify-center gap-1 px-3 py-1.5 rounded-lg bg-[#191a1f] hover:border-white/[0.22] border border-white/[0.1] text-xs font-medium text-[#f7f8f8] disabled:opacity-40 shrink-0 cursor-pointer"
                          >
                            <Plus className="w-3.5 h-3.5" />
                            {t('public.onboarding.wizard.deepStep2.addSkill')}
                          </button>
                        </div>
                      </div>

                      {/* 2C. Multi-Select Business Models */}
                      <div className="space-y-2.5">
                        <div className="flex items-center justify-between gap-2">
                          <p className="text-xs font-semibold text-[#f7f8f8] flex items-center gap-1.5">
                            <Layers className="w-3.5 h-3.5 text-[#8a8f98]" />
                            {t('public.onboarding.wizard.deepStep2.businessHeading')}
                          </p>
                          <span className="text-[11px] font-mono text-[#8a8f98]">
                            {t('public.onboarding.wizard.deepStep2.activeCount', {
                              count: selectedBusinessModels.length,
                            })}
                          </span>
                        </div>
                        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2">
                          {BUSINESS_TYPE_OPTIONS.map((biz) => {
                            const selected = selectedBusinessModels.includes(biz.label);
                            const localizedBiz = getLocalizedBusinessType(biz.id, t, biz);
                            return (
                              <button
                                key={biz.id}
                                type="button"
                                aria-pressed={selected}
                                data-testid={`biz-option-${biz.id}`}
                                onClick={() => toggleBusinessModel(biz.label)}
                                className={`text-left px-3.5 py-3 rounded-lg border transition-colors cursor-pointer ${
                                  selected
                                    ? 'bg-[#191a1f] border-[#38bdf8] text-white'
                                    : 'bg-[#111215] border-white/[0.09] text-[#d0d6e0] hover:border-white/[0.2]'
                                }`}
                              >
                                <div className="flex items-center justify-between gap-2">
                                  <span className="text-xs font-semibold">{localizedBiz.label}</span>
                                  {selected && <Check className="w-3.5 h-3.5 text-[#38bdf8] shrink-0" />}
                                </div>
                                <div className="text-[11px] text-[#8a8f98] mt-0.5">
                                  {localizedBiz.description}
                                </div>
                              </button>
                            );
                          })}
                        </div>
                        <div className="flex flex-col sm:flex-row gap-2 pt-1">
                          <input
                            type="text"
                            data-testid="onboarding-custom-biz-input"
                            value={customBusinessModelDraft}
                            onChange={(e) => setCustomBusinessModelDraft(e.target.value)}
                            onKeyDown={(e) => {
                              if (e.key === 'Enter') {
                                e.preventDefault();
                                addCustomBusinessModel();
                              }
                            }}
                            placeholder={t('public.onboarding.wizard.deepStep2.customModelPlaceholder')}
                            className="min-h-[44px] flex-1 bg-[#191a1f] border border-white/[0.1] focus:border-[#38bdf8] rounded-lg px-3 py-1.5 text-base sm:text-xs text-white placeholder-[#8a8f98]/60 outline-none"
                          />
                          <button
                            type="button"
                            onClick={addCustomBusinessModel}
                            className="inline-flex min-h-[44px] items-center justify-center gap-1 px-3 py-1.5 rounded-lg bg-[#191a1f] hover:border-white/[0.22] border border-white/[0.1] text-xs font-medium text-[#f7f8f8] shrink-0 cursor-pointer"
                          >
                            <Plus className="w-3.5 h-3.5" />
                            {t('public.onboarding.wizard.deepStep2.addModel')}
                          </button>
                        </div>
                        {customModelsOnly.length > 0 && (
                          <div className="flex flex-wrap gap-1.5">
                            {customModelsOnly.map((m) => (
                              <button
                                key={m}
                                type="button"
                                onClick={() => toggleBusinessModel(m)}
                                className="inline-flex items-center gap-1 px-2.5 py-1 rounded-md bg-[#38bdf8]/15 border border-[#38bdf8]/40 text-[11px] text-[#7dd3fc] cursor-pointer"
                              >
                                {m}
                                <X className="w-3 h-3" />
                              </button>
                            ))}
                          </div>
                        )}
                      </div>
                    </div>
                  )}

                  {/* STEP 3: Primary Growth Objective */}
                  {stepIndex === 2 && (
                    <div className="space-y-6">
                      <div className="space-y-2 max-w-2xl">
                        <p className="text-xs font-semibold uppercase tracking-[0.14em] text-[#38bdf8]">
                          {t('public.onboarding.wizard.deepStep3.eyebrow')}
                        </p>
                        <h1 className="text-2xl sm:text-3xl font-semibold tracking-tight text-white">
                          {t('public.onboarding.wizard.deepStep3.title')}
                        </h1>
                        <p className="text-sm text-[#8a8f98] leading-relaxed">
                          {t('public.onboarding.wizard.deepStep3.subtitle')}
                        </p>
                      </div>

                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                        {GROWTH_OBJECTIVE_OPTIONS.map((goal) => {
                          const selected = primaryGrowthObjective === goal.id;
                          const localizedGoal = getLocalizedGrowthObjective(goal.id, t, goal);
                          return (
                            <button
                              key={goal.id}
                              type="button"
                              data-testid={`goal-card-${goal.id}`}
                              onClick={() => setPrimaryGrowthObjective(goal.id)}
                              className={`text-left p-4 rounded-xl border transition-colors cursor-pointer ${
                                selected
                                  ? 'bg-[#191a1f] border-[#38bdf8] text-white'
                                  : 'bg-[#111215] border-white/[0.09] text-[#d0d6e0] hover:border-white/[0.2]'
                              }`}
                            >
                              <div className="flex items-center justify-between gap-2 mb-1">
                                <span className="text-sm font-semibold flex items-center gap-2">
                                  <Target className="w-4 h-4 text-[#38bdf8] shrink-0" />
                                  {localizedGoal.label}
                                </span>
                                {selected && <Check className="w-4 h-4 text-[#38bdf8] shrink-0" />}
                              </div>
                              <p className="text-xs text-[#8a8f98] leading-relaxed">
                                {localizedGoal.description}
                              </p>
                            </button>
                          );
                        })}
                      </div>
                    </div>
                  )}

                  {/* STEP 4: Target Metrics & Timeline */}
                  {stepIndex === 3 && (
                    <div className="space-y-6">
                      <div className="space-y-2 max-w-2xl">
                        <p className="text-xs font-semibold uppercase tracking-[0.14em] text-[#38bdf8]">
                          {t('public.onboarding.wizard.deepStep4.eyebrow')}
                        </p>
                        <h1 className="text-2xl sm:text-3xl font-semibold tracking-tight text-white">
                          {t('public.onboarding.wizard.deepStep4.title')}
                        </h1>
                        <p className="text-sm text-[#8a8f98] leading-relaxed">
                          {t('public.onboarding.wizard.deepStep4.subtitle')}
                        </p>
                      </div>

                      <div className="grid gap-6 bg-[#111215] border border-white/[0.09] rounded-xl p-5 sm:p-6">
                        <div className="space-y-3">
                          <p className="text-xs font-medium text-[#d0d6e0] flex items-center gap-2">
                            <TrendingUp className="w-3.5 h-3.5 text-[#38bdf8]" />
                            {t('public.onboarding.wizard.deepStep4.milestoneLabel')}
                          </p>
                          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                            {FOLLOWER_MILESTONE_OPTIONS.map((milestone) => {
                              const selected = targetFollowersMilestone === milestone;
                              return (
                                <button
                                  key={milestone}
                                  type="button"
                                  onClick={() => setTargetFollowersMilestone(milestone)}
                                  className={`min-h-[44px] text-left px-3.5 py-2.5 rounded-lg border text-xs font-medium tabular-nums transition-colors cursor-pointer ${
                                    selected
                                      ? 'bg-[#191a1f] border-[#38bdf8] text-white'
                                      : 'bg-[#08090a] border-white/[0.09] text-[#d0d6e0] hover:border-white/[0.2]'
                                  }`}
                                >
                                  {getLocalizedMilestoneLabel(milestone, t)}
                                </button>
                              );
                            })}
                          </div>
                        </div>

                        <div className="pt-4 border-t border-white/[0.09] space-y-3">
                          <p className="text-xs font-medium text-[#d0d6e0] flex items-center gap-2">
                            <Zap className="w-3.5 h-3.5 text-[#22c55e]" />
                            {t('public.onboarding.wizard.deepStep4.cadenceLabel')}
                          </p>
                          <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
                            {WEEKLY_CADENCE_OPTIONS.map((cadence) => {
                              const selected = weeklyCadence === cadence;
                              return (
                                <button
                                  key={cadence}
                                  type="button"
                                  onClick={() => setWeeklyCadence(cadence)}
                                  className={`min-h-[44px] px-3 py-2.5 rounded-lg border text-xs font-medium tabular-nums transition-colors cursor-pointer ${
                                    selected
                                      ? 'bg-[#191a1f] border-[#38bdf8] text-white'
                                      : 'bg-[#08090a] border-white/[0.09] text-[#d0d6e0] hover:border-white/[0.2]'
                                  }`}
                                >
                                  {getLocalizedWeeklyCadenceLabel(cadence, t)}
                                </button>
                              );
                            })}
                          </div>
                        </div>
                      </div>
                    </div>
                  )}

                  {/* STEP 5: Brand Voices & Style (+ custom brand voice) */}
                  {stepIndex === 4 && (
                    <div className="space-y-6">
                      <div className="space-y-2 max-w-2xl">
                        <p className="text-xs font-semibold uppercase tracking-[0.14em] text-[#38bdf8]">
                          {t('public.onboarding.wizard.deepStep5.eyebrow')}
                        </p>
                        <h1 className="text-2xl sm:text-3xl font-semibold tracking-tight text-white">
                          {t('public.onboarding.wizard.deepStep5.title')}
                        </h1>
                        <p className="text-sm text-[#8a8f98] leading-relaxed">
                          {t('public.onboarding.wizard.deepStep5.subtitle')}
                        </p>
                      </div>

                      <div className="grid gap-5 bg-[#111215] border border-white/[0.09] rounded-xl p-5 sm:p-6">
                        <div className="space-y-2.5">
                          <p className="text-xs font-medium text-[#d0d6e0] flex items-center gap-2">
                            <Volume2 className="w-3.5 h-3.5 text-[#38bdf8]" />
                            {t('public.onboarding.wizard.deepStep5.voicesLabel')}
                          </p>
                          <div className="flex flex-wrap gap-2">
                            {TONE_ATTRIBUTE_OPTIONS.map((tone) => {
                              const active = brandVoices.includes(tone);
                              return (
                                <button
                                  key={tone}
                                  type="button"
                                  aria-pressed={active}
                                  onClick={() => toggleBrandVoice(tone)}
                                  className={`min-h-[38px] px-3 py-1.5 rounded-lg border text-xs font-medium transition-colors cursor-pointer ${
                                    active
                                      ? 'bg-[#38bdf8]/15 border-[#38bdf8] text-[#7dd3fc]'
                                      : 'bg-[#08090a] border-white/[0.09] text-[#d0d6e0] hover:border-white/[0.2]'
                                  }`}
                                >
                                  {getLocalizedToneLabel(tone, t)}
                                </button>
                              );
                            })}
                            {customVoicesOnly.map((voice) => (
                              <button
                                key={voice}
                                type="button"
                                onClick={() => toggleBrandVoice(voice)}
                                className="inline-flex min-h-[38px] items-center gap-1 px-3 py-1.5 rounded-lg bg-[#22c55e]/15 border border-[#22c55e] text-xs font-medium text-[#bbf7d0] cursor-pointer"
                              >
                                {voice}
                                <X className="w-3 h-3" />
                              </button>
                            ))}
                          </div>
                          <div className="flex flex-col sm:flex-row gap-2 pt-1">
                            <input
                              type="text"
                              data-testid="onboarding-custom-voice-input"
                              value={customVoiceDraft}
                              onChange={(e) => setCustomVoiceDraft(e.target.value)}
                              onKeyDown={(e) => {
                                if (e.key === 'Enter') {
                                  e.preventDefault();
                                  addCustomVoice();
                                }
                              }}
                              placeholder={t('public.onboarding.wizard.deepStep5.customVoicePlaceholder')}
                              className="min-h-[44px] flex-1 bg-[#191a1f] border border-white/[0.1] focus:border-[#38bdf8] rounded-lg px-3 py-1.5 text-base sm:text-xs text-white placeholder-[#8a8f98]/60 outline-none"
                            />
                            <button
                              type="button"
                              onClick={addCustomVoice}
                              className="inline-flex min-h-[44px] items-center justify-center gap-1 px-3 py-1.5 rounded-lg bg-[#191a1f] hover:border-white/[0.22] border border-white/[0.1] text-xs font-medium text-[#f7f8f8] shrink-0 cursor-pointer"
                            >
                              <Plus className="w-3.5 h-3.5" />
                              {t('public.onboarding.wizard.deepStep5.addVoice')}
                            </button>
                          </div>
                        </div>

                        <div className="space-y-2.5">
                          <p className="text-xs font-medium text-[#d0d6e0]">
                            {t('public.onboarding.wizard.deepStep5.cadenceLabel')}
                          </p>
                          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                            {SPEAKING_CADENCE_OPTIONS.map((opt) => {
                              const active = speakingCadence === opt.label;
                              const localizedCadence = getLocalizedSpeakingCadence(opt.id, t, opt);
                              return (
                                <button
                                  key={opt.id}
                                  type="button"
                                  onClick={() => setSpeakingCadence(opt.label)}
                                  className={`text-left px-3.5 py-2.5 rounded-lg border transition-colors cursor-pointer ${
                                    active
                                      ? 'bg-[#191a1f] border-[#38bdf8] text-white'
                                      : 'bg-[#08090a] border-white/[0.09] text-[#d0d6e0] hover:border-white/[0.2]'
                                  }`}
                                >
                                  <div className="text-xs font-semibold">{localizedCadence.label}</div>
                                  <div className="text-[11px] text-[#8a8f98] mt-0.5">
                                    {localizedCadence.description}
                                  </div>
                                </button>
                              );
                            })}
                          </div>
                        </div>

                        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-2 border-t border-white/[0.09]">
                          <div className="space-y-1.5">
                            <label
                              htmlFor="onboarding-audience"
                              className="block text-xs font-medium text-[#d0d6e0]"
                            >
                              {t('public.onboarding.wizard.deepStep5.audienceLabel')}
                            </label>
                            <input
                              id="onboarding-audience"
                              type="text"
                              value={targetAudience}
                              onChange={(e) => setTargetAudience(e.target.value)}
                              placeholder={t('public.onboarding.wizard.deepStep5.audiencePlaceholder')}
                              className="min-h-[44px] w-full bg-[#191a1f] border border-white/[0.1] focus:border-[#38bdf8] rounded-lg px-3 py-2 text-base sm:text-xs text-white placeholder-[#8a8f98]/60 outline-none"
                            />
                          </div>
                          <div className="space-y-1.5">
                            <label
                              htmlFor="onboarding-offer"
                              className="block text-xs font-medium text-[#d0d6e0]"
                            >
                              {t('public.onboarding.wizard.deepStep5.offerLabel')}
                            </label>
                            <input
                              id="onboarding-offer"
                              type="text"
                              value={coreOffer}
                              onChange={(e) => setCoreOffer(e.target.value)}
                              placeholder={t('public.onboarding.wizard.deepStep5.offerPlaceholder')}
                              className="min-h-[44px] w-full bg-[#191a1f] border border-white/[0.1] focus:border-[#38bdf8] rounded-lg px-3 py-2 text-base sm:text-xs text-white placeholder-[#8a8f98]/60 outline-none"
                            />
                          </div>
                        </div>

                        <div className="space-y-1.5">
                          <label
                            htmlFor="onboarding-sample"
                            className="block text-xs font-medium text-[#d0d6e0]"
                          >
                            {t('public.onboarding.wizard.deepStep5.sampleLabel')}
                          </label>
                          <textarea
                            id="onboarding-sample"
                            rows={2}
                            value={writingSample}
                            onChange={(e) => setWritingSample(e.target.value)}
                            placeholder={t('public.onboarding.wizard.deepStep5.samplePlaceholder')}
                            className="w-full bg-[#191a1f] border border-white/[0.1] focus:border-[#38bdf8] rounded-lg px-3 py-2 text-base sm:text-xs text-white placeholder-[#8a8f98]/60 outline-none resize-none"
                          />
                        </div>
                      </div>
                    </div>
                  )}

                  {/* STEP 6: Viral & Top-Performing Video Analysis */}
                  {stepIndex === 5 && (
                    <div className="space-y-6">
                      <div className="space-y-2 max-w-2xl">
                        <p className="text-xs font-semibold uppercase tracking-[0.14em] text-[#38bdf8]">
                          {t('public.onboarding.wizard.deepStep6.eyebrow')}
                        </p>
                        <h1 className="text-2xl sm:text-3xl font-semibold tracking-tight text-white">
                          {t('public.onboarding.wizard.deepStep6.title')}
                        </h1>
                        <p className="text-sm text-[#8a8f98] leading-relaxed">
                          {t('public.onboarding.wizard.deepStep6.subtitle')}
                        </p>
                      </div>

                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                        <button
                          type="button"
                          data-testid="viral-yes-btn"
                          onClick={() => setHasViralVideos(true)}
                          className={`text-left p-4 rounded-xl border transition-colors cursor-pointer ${
                            hasViralVideos
                              ? 'bg-[#191a1f] border-[#38bdf8] text-white'
                              : 'bg-[#111215] border-white/[0.09] text-[#d0d6e0] hover:border-white/[0.2]'
                          }`}
                        >
                          <div className="flex items-center justify-between gap-2 mb-1">
                            <span className="text-sm font-semibold flex items-center gap-2">
                              <Flame className="w-4 h-4 text-[#38bdf8]" />
                              {t('public.onboarding.wizard.deepStep6.yesTitle')}
                            </span>
                            {hasViralVideos && <Check className="w-4 h-4 text-[#38bdf8]" />}
                          </div>
                          <p className="text-xs text-[#8a8f98]">
                            {t('public.onboarding.wizard.deepStep6.yesDesc')}
                          </p>
                        </button>

                        <button
                          type="button"
                          data-testid="viral-no-btn"
                          onClick={() => {
                            setHasViralVideos(false);
                          }}
                          className={`text-left p-4 rounded-xl border transition-colors cursor-pointer ${
                            !hasViralVideos
                              ? 'bg-[#191a1f] border-[#22c55e] text-white'
                              : 'bg-[#111215] border-white/[0.09] text-[#d0d6e0] hover:border-white/[0.2]'
                          }`}
                        >
                          <div className="flex items-center justify-between gap-2 mb-1">
                            <span className="text-sm font-semibold flex items-center gap-2">
                              <Sparkles className="w-4 h-4 text-[#22c55e]" />
                              {t('public.onboarding.wizard.deepStep6.noTitle')}
                            </span>
                            {!hasViralVideos && <Check className="w-4 h-4 text-[#22c55e]" />}
                          </div>
                          <p className="text-xs text-[#8a8f98]">
                            {t('public.onboarding.wizard.deepStep6.noDesc')}
                          </p>
                        </button>
                      </div>

                      {hasViralVideos && (
                        <OnboardingWinnerStudio
                          initialHandle={normalizedIg.handle || instagramInput || savedHandle}
                          creatorDna={{
                            niche: resolvedNicheLabel,
                            targetAudience: targetAudience.trim(),
                            coreOffer: coreOffer.trim(),
                            brandVoices,
                            tabooWords:
                              activeProfileRecord?.personalization?.identityVoice?.tabooWords || [],
                            contentOutputLanguage:
                              activeProfileRecord?.personalization?.identityVoice
                                ?.contentOutputLanguage ||
                              UI_LANGUAGE_META[language]?.englishName ||
                              'English',
                          }}
                          winners={provenWinners}
                          onChangeWinners={(nextWinners, nextInsights) => {
                            setProvenWinners(nextWinners);
                            setViralInsights(nextInsights);
                          }}
                          viralInsights={viralInsights}
                          occupationsSkills={selectedOccupations}
                        />
                      )}
                    </div>
                  )}

                  {/* STEP 7: Current Bottleneck */}
                  {stepIndex === 6 && (
                    <div className="space-y-6">
                      <div className="space-y-2 max-w-2xl">
                        <p className="text-xs font-semibold uppercase tracking-[0.14em] text-[#38bdf8]">
                          {t('public.onboarding.wizard.deepStep7.eyebrow')}
                        </p>
                        <h1 className="text-2xl sm:text-3xl font-semibold tracking-tight text-white">
                          {t('public.onboarding.wizard.deepStep7.title')}
                        </h1>
                        <p className="text-sm text-[#8a8f98] leading-relaxed">
                          {t('public.onboarding.wizard.deepStep7.subtitle')}
                        </p>
                      </div>

                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                        {BOTTLENECK_OPTIONS.map((b) => {
                          const selected = currentBottleneck === b.id;
                          const localizedB = getLocalizedBottleneck(b.id, t, b);
                          return (
                            <button
                              key={b.id}
                              type="button"
                              data-testid={`bottleneck-card-${b.id}`}
                              onClick={() => setCurrentBottleneck(b.id)}
                              className={`text-left p-4 rounded-xl border transition-colors cursor-pointer ${
                                selected
                                  ? 'bg-[#191a1f] border-[#38bdf8] text-white'
                                  : 'bg-[#111215] border-white/[0.09] text-[#d0d6e0] hover:border-white/[0.2]'
                              }`}
                            >
                              <div className="flex items-center justify-between gap-2 mb-1">
                                <span className="text-sm font-semibold">{localizedB.label}</span>
                                {selected && <Check className="w-4 h-4 text-[#38bdf8] shrink-0" />}
                              </div>
                              <p className="text-xs text-[#8a8f98] leading-relaxed">
                                {localizedB.description}
                              </p>
                            </button>
                          );
                        })}
                      </div>
                    </div>
                  )}
            </section>

            {validationError && (
              <p
                role="alert"
                className="mt-4 text-xs text-rose-400 bg-rose-500/10 border border-rose-500/30 rounded-lg px-3.5 py-2"
              >
                {validationError}
              </p>
            )}
          </div>
        )}

        {/* AI SYNTHESIS STEPPER */}
        {phase === 'synthesizing' && (
          <div
            data-testid="onboarding-synthesizing"
            className="flex-1 flex flex-col items-center justify-center py-10 max-w-xl mx-auto w-full space-y-8"
          >
            <div className="text-center space-y-2">
              <div className="inline-flex h-12 w-12 items-center justify-center rounded-xl bg-[#38bdf8]/15 border border-[#38bdf8]/40 text-[#38bdf8] mx-auto">
                <Loader2 className="w-6 h-6 animate-spin" />
              </div>
              <h2 className="text-xl sm:text-2xl font-semibold text-white">
                {t('public.onboarding.wizard.synthesis.title', {
                  niche: getLocalizedNicheLabel(resolvedNicheLabel, t),
                })}
              </h2>
              <p className="text-xs sm:text-sm text-[#8a8f98]">
                {t('public.onboarding.wizard.synthesis.subtitle')}
              </p>
            </div>

            <div className="w-full bg-[#111215] border border-white/[0.09] rounded-xl p-5 space-y-3">
              {SYNTHESIS_STAGE_KEYS.map((stageKey, idx) => {
                const isComplete = idx < activeSynthesisStage;
                const isCurrent = idx === activeSynthesisStage;
                return (
                  <div
                    key={stageKey}
                    className={`flex items-center gap-3 px-3 py-2.5 rounded-lg border transition-colors ${
                      isCurrent
                        ? 'bg-[#191a1f] border-[#38bdf8]/50 text-white'
                        : isComplete
                          ? 'bg-[#08090a] border-white/[0.09] text-[#d0d6e0]'
                          : 'bg-transparent border-transparent text-[#8a8f98]'
                    }`}
                  >
                    {isComplete ? (
                      <CheckCircle2 className="w-4 h-4 text-[#22c55e] shrink-0" />
                    ) : isCurrent ? (
                      <Loader2 className="w-4 h-4 text-[#38bdf8] animate-spin shrink-0" />
                    ) : (
                      <div className="w-4 h-4 rounded-full border border-white/20 shrink-0" />
                    )}
                    <span className="text-xs font-medium">{t(stageKey)}</span>
                  </div>
                );
              })}

              {submittedLinksForDisplay.length > 0 && (
                <div className="pt-3 border-t border-white/[0.09] space-y-1.5">
                  <p className="text-[11px] uppercase tracking-wider text-[#8a8f98]">
                    {t('public.onboarding.wizard.synthesis.inspectingLinks')}
                  </p>
                  {submittedLinksForDisplay.map((link) => (
                    <div key={link} className="text-xs text-[#d0d6e0] truncate">
                      · {link}
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>
        )}

        {/* BRAND GROWTH BRIEF REVEAL */}
        {phase === 'reveal' && synthesizedProfile && (
          <motion.div
            data-testid="onboarding-reveal"
            initial={prefersReducedMotion ? { opacity: 1 } : { opacity: 0, y: 14 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ duration: 0.25, ease: 'easeOut' }}
            className="space-y-6"
          >
            <div className="space-y-2">
              <p className="text-xs font-semibold uppercase tracking-[0.14em] text-[#22c55e]">
                {t('public.onboarding.wizard.reveal.eyebrow')}
              </p>
              <h1 className="text-2xl sm:text-3xl font-semibold tracking-tight text-white">
                {t('public.onboarding.wizard.reveal.title', {
                  niche: getLocalizedNicheLabel(synthesizedProfile.aiContext.nicheLabel, t),
                })}
              </h1>
              <p className="text-sm text-[#8a8f98]">
                {synthesizedProfile.aiContext.creatorHandle}
                {synthesizedProfile.occupationsSkills && synthesizedProfile.occupationsSkills.length > 0
                  ? ` · ${synthesizedProfile.occupationsSkills.map((r) => getLocalizedOccupationLabel(r, t)).join(' + ')}`
                  : ''}
                {' · '}
                {synthesizedProfile.aiContext.businessTypeLabel}
                {' · '}
                {t('public.onboarding.wizard.reveal.focusPrefix', {
                  bottleneck: synthesizedProfile.aiContext.bottleneckLabel,
                })}
              </p>
              {synthesisNotice && (
                <p className="text-xs text-[#38bdf8]">{synthesisNotice}</p>
              )}
            </div>

            {/* Unified Strategic Synthesis Banner */}
            {synthesizedProfile.aiContext.strategicBlendNarrative && (
              <div className="bg-[#111215] border border-[#22c55e]/30 rounded-xl p-4 sm:p-5 space-y-1.5">
                <p className="text-[11px] font-semibold uppercase tracking-wider text-[#22c55e]">
                  {t('public.onboarding.wizard.reveal.strategicSynthesis')}
                </p>
                <p className="text-xs sm:text-sm text-[#f7f8f8] leading-relaxed">
                  {synthesizedProfile.aiContext.strategicBlendNarrative}
                </p>
              </div>
            )}

            {/* 4-Quadrant Growth Brief Grid */}
            <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
              <div className="bg-[#111215] border border-white/[0.09] rounded-xl p-4 space-y-1.5">
                <p className="text-[11px] font-semibold uppercase tracking-wider text-[#38bdf8]">
                  {t('public.onboarding.wizard.reveal.positioning')}
                </p>
                <p className="text-xs sm:text-sm text-[#f7f8f8] leading-relaxed">
                  {synthesizedProfile.aiContext.positioningStatement}
                </p>
              </div>
              <div className="bg-[#111215] border border-white/[0.09] rounded-xl p-4 space-y-1.5">
                <p className="text-[11px] font-semibold uppercase tracking-wider text-[#22c55e]">
                  {t('public.onboarding.wizard.reveal.voiceDna')}
                </p>
                <p className="text-xs sm:text-sm text-[#f7f8f8] leading-relaxed">
                  {synthesizedProfile.aiContext.voiceDnaSummary}
                </p>
              </div>
              <div className="bg-[#111215] border border-white/[0.09] rounded-xl p-4 space-y-1.5">
                <p className="text-[11px] font-semibold uppercase tracking-wider text-[#d0d6e0]">
                  {t('public.onboarding.wizard.reveal.retentionRule', {
                    bottleneck: synthesizedProfile.aiContext.bottleneckLabel,
                  })}
                </p>
                <p className="text-xs sm:text-sm text-[#d0d6e0] leading-relaxed">
                  {synthesizedProfile.aiContext.retentionRule}
                </p>
              </div>
              <div className="bg-[#111215] border border-white/[0.09] rounded-xl p-4 space-y-1.5">
                <p className="text-[11px] font-semibold uppercase tracking-wider text-[#d0d6e0]">
                  {t('public.onboarding.wizard.reveal.ctaPlaybook', {
                    goal: synthesizedProfile.aiContext.primaryGoalLabel,
                  })}
                </p>
                <p className="text-xs sm:text-sm text-[#d0d6e0] leading-relaxed">
                  {synthesizedProfile.aiContext.ctaPlaybook}
                </p>
              </div>
            </div>

            {/* Viral Winner DNA Summary if provided */}
            {(synthesizedProfile.viralVideoInsights ||
              (synthesizedProfile.provenWinners && synthesizedProfile.provenWinners.length > 0)) && (
              <div className="bg-[#111215] border border-[#38bdf8]/30 rounded-xl p-4 space-y-2">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-2 text-xs font-semibold uppercase tracking-wider text-[#38bdf8]">
                    <Flame className="w-3.5 h-3.5" />
                    {t('public.onboarding.wizard.reveal.provenViralBanner')}
                  </div>
                  {synthesizedProfile.provenWinners && synthesizedProfile.provenWinners.length > 0 && (
                    <span className="text-[11px] font-mono text-[#7dd3fc]">
                      {t('public.onboarding.wizard.reveal.savedWinners', {
                        label: t('plurals.winners', {
                          count: synthesizedProfile.provenWinners.length,
                        }),
                      })}
                    </span>
                  )}
                </div>
                <p className="text-xs text-[#d0d6e0] leading-relaxed">
                  {synthesizedProfile.viralVideoInsights?.repeatableFormula ||
                    synthesizedProfile.viralVideoInsights?.summary ||
                    synthesizedProfile.provenWinners?.[0]?.repeatableFormula ||
                    synthesizedProfile.provenWinners?.[0]?.whyItWorked}
                </p>
              </div>
            )}

            {/* 3 Niche-Tailored Viral Hook Angles */}
            <div className="bg-[#111215] border border-white/[0.09] rounded-xl p-5 space-y-3">
              <div className="flex items-center justify-between gap-2">
                <p className="text-xs font-semibold uppercase tracking-wider text-[#38bdf8]">
                  {t('public.onboarding.wizard.reveal.hookAnglesTitle')}
                </p>
                <span className="text-[11px] text-[#8a8f98] tabular-nums">
                  {t('public.onboarding.wizard.reveal.readyToScript', {
                    count: synthesizedProfile.aiContext.viralHookAngles.length,
                  })}
                </span>
              </div>
              <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
                {synthesizedProfile.aiContext.viralHookAngles.map((angle, idx) => (
                  <div
                    key={angle.id || idx}
                    className="bg-[#08090a] border border-white/[0.09] rounded-lg p-3.5 space-y-1.5"
                  >
                    <p className="text-[11px] font-semibold text-[#22c55e]">
                      0{idx + 1} · {angle.title}
                    </p>
                    <p className="text-xs font-medium text-white leading-snug">
                      “{angle.hookLine}”
                    </p>
                    <p className="text-[11px] text-[#8a8f98] leading-relaxed">
                      {t('public.onboarding.wizard.reveal.visualLabel', {
                        idea: angle.visualIdea,
                      })}
                    </p>
                  </div>
                ))}
              </div>
            </div>

          </motion.div>
        )}
        </div>
      </main>

      {/* 3. Sticky Frosted-Glass Bottom Action Footer */}
      {phase === 'steps' && (
        <footer
          data-testid="onboarding-sticky-footer"
          className="shrink-0 w-full border-t border-white/[0.08] bg-[#08090a]/92 backdrop-blur-xl z-20 px-4 sm:px-6 pt-3.5 pb-[calc(0.875rem+env(safe-area-inset-bottom))]"
        >
          <div className="max-w-4xl mx-auto flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={handleBackStep}
                disabled={stepIndex === 0 || isCompleting}
                className="inline-flex min-h-[44px] items-center gap-1.5 px-4 py-2.5 rounded-xl border border-white/[0.1] bg-white/[0.03] text-xs font-medium text-[#d0d6e0] hover:bg-white/[0.07] disabled:opacity-35 disabled:cursor-not-allowed transition-colors cursor-pointer"
              >
                <ArrowLeft className="w-3.5 h-3.5" />
                {t('actions.back')}
              </button>
              {!isRecalibrating && onSkip && (
                <button
                  type="button"
                  data-testid="onboarding-skip-footer-btn"
                  disabled={isCompleting}
                  onClick={() => void handleSkipForNow()}
                  className="inline-flex min-h-[44px] items-center gap-1.5 px-3.5 py-2.5 rounded-xl text-xs font-medium text-[#8a8f98] hover:text-white hover:bg-white/[0.05] transition-colors cursor-pointer disabled:opacity-50"
                >
                  <SkipForward className="w-3.5 h-3.5 text-[#38bdf8]" aria-hidden="true" />
                  {t('public.onboarding.wizard.footer.skipCalibration')}
                </button>
              )}
            </div>

            <button
              type="button"
              data-testid="onboarding-next-btn"
              disabled={isCompleting}
              onClick={handleNextStep}
              className="inline-flex min-h-[44px] items-center gap-2 px-5 py-2.5 rounded-xl bg-[#ffffff] hover:bg-[#e5e7eb] text-[#08090a] text-xs sm:text-sm font-semibold transition-colors cursor-pointer disabled:opacity-60"
            >
              {isCompleting ? (
                <>
                  <Loader2 className="w-4 h-4 animate-spin" />
                  {t('public.onboarding.wizard.footer.savingDna')}
                </>
              ) : stepIndex === activeStepLabels.length - 1 ? (
                <>
                  <Sparkles className="w-4 h-4" />
                  {isQuickStart
                    ? t('public.onboarding.wizard.footer.enterWorkspace')
                    : t('public.onboarding.wizard.footer.synthesizeEngine')}
                </>
              ) : (
                <>
                  {t('actions.continue')}
                  <ArrowRight className="w-4 h-4" />
                </>
              )}
            </button>
          </div>
        </footer>
      )}

      {phase === 'reveal' && synthesizedProfile && (
        <footer
          data-testid="onboarding-reveal-footer"
          className="shrink-0 w-full border-t border-white/[0.08] bg-[#08090a]/92 backdrop-blur-xl z-20 px-4 sm:px-6 pt-3.5 pb-[calc(0.875rem+env(safe-area-inset-bottom))]"
        >
          <div className="max-w-4xl mx-auto flex flex-col sm:flex-row items-stretch sm:items-center justify-between gap-3">
            <button
              type="button"
              data-testid="onboarding-enter-direct-btn"
              disabled={isCompleting}
              onClick={() => void commitCompletion(synthesizedProfile, { launchTour: false })}
              className="inline-flex min-h-[44px] items-center justify-center gap-2 px-4 py-2.5 rounded-xl border border-white/[0.12] bg-white/[0.03] hover:bg-white/[0.08] text-xs sm:text-sm font-medium text-[#d0d6e0] transition-colors cursor-pointer disabled:opacity-60"
            >
              {isCompleting ? (
                <>
                  <Loader2 className="w-4 h-4 animate-spin" />
                  {t('public.onboarding.wizard.footer.savingShort')}
                </>
              ) : (
                t('public.onboarding.wizard.footer.enterDirect')
              )}
            </button>
            <button
              type="button"
              data-testid="onboarding-start-tour-btn"
              disabled={isCompleting}
              onClick={() => void commitCompletion(synthesizedProfile, { launchTour: true })}
              className="inline-flex min-h-[44px] items-center justify-center gap-2 px-5 py-2.5 rounded-xl bg-[#ffffff] hover:bg-[#e5e7eb] text-[#08090a] text-xs sm:text-sm font-semibold transition-colors cursor-pointer disabled:opacity-60"
            >
              {isCompleting ? (
                <>
                  <Loader2 className="w-4 h-4 animate-spin" />
                  {t('public.onboarding.wizard.footer.savingShort')}
                </>
              ) : (
                <>
                  <Compass className="w-4 h-4" />
                  {t('public.onboarding.wizard.footer.startTour')}
                  <ArrowRight className="w-4 h-4" />
                </>
              )}
            </button>
          </div>
        </footer>
      )}
    </div>
  );
};
