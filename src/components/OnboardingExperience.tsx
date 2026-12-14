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
import { ObsidianSelect } from './ObsidianSelect';
import { normalizeHandle } from '../utils/handleUtils';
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
  isGuest?: boolean;
  onComplete: (profile: CreatorProfile, options: { launchTour: boolean }) => void | Promise<void>;
  onSkip?: (draftProfile: CreatorProfile) => void | Promise<void>;
  onCancelRecalibrate?: () => void;
}

type WizardPhase = 'steps' | 'synthesizing' | 'reveal';

const QUICK_STEP_LABELS = [
  'Niche & Goal',
  'Instagram (Optional)',
] as const;

const STEP_LABELS = [
  'Instagram',
  'Niches & Skills',
  'Growth Goal',
  'Targets',
  'Brand Voices',
  'Viral Winners',
  'Bottleneck',
] as const;

const SYNTHESIS_STAGES = [
  'Verifying Instagram handle & connected links',
  'Synthesizing combined niches, skills & business models',
  'Extracting viral winner hooks, pacing & audience triggers',
  'Generating your Brand Growth Brief & 3 native Hook Angles',
] as const;

const VIRAL_FORMAT_OPTIONS = [
  'Talking Head Explainer',
  'Split-Screen / Comparison',
  'Storytelling / Case Study',
  'Screen Recording / Demo',
  'Carousel / Visual Breakdown',
  'On-Location / Demonstration',
] as const;

export const OnboardingExperience: React.FC<OnboardingExperienceProps> = ({
  initialProfile,
  activeProfileRecord,
  isRecalibrating = false,
  isGuest = false,
  onComplete,
  onSkip,
  onCancelRecalibrate,
}) => {
  const { language, setLanguage } = useLanguage();
  const prefersReducedMotion = useReducedMotion();
  const isQuickStart = !isRecalibrating;
  const activeStepLabels = isQuickStart ? QUICK_STEP_LABELS : STEP_LABELS;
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

  // Step 6: Viral & Top-Performing Videos
  const [hasViralVideos, setHasViralVideos] = useState<boolean>(
    Boolean(initialProfile?.hasViralVideos || (initialProfile?.viralVideos?.length ?? 0) > 0)
  );
  const [viralVideos, setViralVideos] = useState<ViralVideoSubmission[]>(
    initialProfile?.viralVideos && initialProfile.viralVideos.length > 0
      ? initialProfile.viralVideos
      : []
  );
  const [viralTitleDraft, setViralTitleDraft] = useState<string>('');
  const [viralUrlDraft, setViralUrlDraft] = useState<string>('');
  const [viralViewsDraft, setViralViewsDraft] = useState<string>('');
  const [viralFormatDraft, setViralFormatDraft] = useState<string>(VIRAL_FORMAT_OPTIONS[0]);
  const [viralNotesDraft, setViralNotesDraft] = useState<string>('');
  const [viralInsights, setViralInsights] = useState<ViralVideoInsights | null>(
    initialProfile?.viralVideoInsights || null
  );
  const [isAnalyzingViral, setIsAnalyzingViral] = useState<boolean>(false);
  const [viralAnalyzeError, setViralAnalyzeError] = useState<string>('');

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
      setValidationError('Enter a valid website, YouTube, or TikTok URL (e.g. yoursite.com).');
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
      setValidationError('Enter at least 2 characters for your custom industry or sub-niche.');
      return;
    }
    setValidationError('');
    if (customIndustries.length >= 4) {
      setValidationError('You can add up to 4 custom industries alongside presets.');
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

  const addViralVideoEntry = (): ViralVideoSubmission[] => {
    const title = viralTitleDraft.trim().slice(0, 140);
    const notes = viralNotesDraft.trim().slice(0, 1500);
    const url = normalizeExternalUrl(viralUrlDraft);
    if (!title && !notes && !url) {
      setViralAnalyzeError('Add at least a video title, link, or notes on what worked.');
      return viralVideos;
    }
    setViralAnalyzeError('');
    const nextEntry: ViralVideoSubmission = {
      id: `viral-${Date.now().toString(36)}`,
      title: title || (url ? `Top Post (${new URL(url).hostname})` : `Top-Performing Post #${viralVideos.length + 1}`),
      ...(url ? { url } : {}),
      scriptOrNotes: notes,
      ...(viralViewsDraft.trim() ? { viewsLabel: viralViewsDraft.trim().slice(0, 40) } : {}),
      ...(viralFormatDraft ? { format: viralFormatDraft } : {}),
      ...(notes ? { engagementNotes: notes.slice(0, 200) } : {}),
    };
    const nextList = [...viralVideos, nextEntry].slice(0, 4);
    setViralVideos(nextList);
    setViralTitleDraft('');
    setViralUrlDraft('');
    setViralViewsDraft('');
    setViralNotesDraft('');
    setViralInsights(null);
    return nextList;
  };

  const removeViralVideoEntry = (id: string) => {
    setViralVideos((prev) => prev.filter((v) => v.id !== id));
    setViralInsights(null);
  };

  const handleAnalyzeViralWinners = async () => {
    let list = viralVideos;
    if (viralTitleDraft.trim() || viralNotesDraft.trim() || viralUrlDraft.trim()) {
      list = addViralVideoEntry();
    }
    if (list.length === 0) {
      setViralAnalyzeError('Add at least one top-performing video first so AI can extract your winning patterns.');
      return;
    }
    setViralAnalyzeError('');
    setIsAnalyzingViral(true);
    try {
      const res = await aiFetch(
        '/api/onboarding/analyze-viral',
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            viralVideos: list,
            niche: resolvedNicheLabel,
            occupationsSkills: selectedOccupations,
          }),
        },
        { disableAutoRetry: true }
      );
      const data = (await res.json()) as {
        viralVideoInsights?: ViralVideoInsights | null;
        error?: string;
      };
      if (!res.ok || !data.viralVideoInsights) {
        throw new Error(data.error || 'Could not analyze top videos.');
      }
      setViralInsights(data.viralVideoInsights);
    } catch (err) {
      setViralAnalyzeError(
        err instanceof Error ? err.message : 'Unable to analyze right now—we will still synthesize these in the final step.'
      );
    } finally {
      setIsAnalyzingViral(false);
    }
  };

  const buildDraftPayload = (overrides?: {
    customIndustries?: string[];
    occupations?: string[];
    businessModels?: string[];
    brandVoices?: string[];
    viralVideos?: ViralVideoSubmission[];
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
    const effectiveViralVideos = hasViralVideos ? (overrides?.viralVideos ?? viralVideos) : [];

    const resolved = resolveCombinedNicheSelection({
      selectedNichePresetIds: selectedPresetIds,
      customNiches: effectiveCustom,
    });
    const resolvedGoal: GrowthObjectiveId = primaryGrowthObjective || 'followers-subscribers';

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
      hasViralVideos: hasViralVideos && effectiveViralVideos.length > 0,
      viralVideos: effectiveViralVideos,
      viralVideoInsights: hasViralVideos ? viralInsights : null,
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
          setValidationError('Pick a niche chip or type your own niche to personalize YouTuMax.');
          return;
        }
        if (!primaryGrowthObjective) {
          setValidationError('Pick a primary goal so YouTuMax can tailor your hooks and CTAs.');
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
        setValidationError(
          'Enter your Instagram @handle or profile URL, or check "I’m launching a fresh account" to continue.'
        );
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
        setValidationError(
          'Select at least one industry or add your own custom industry so AI can calibrate your brand.'
        );
        return;
      }
    }
    if (stepIndex === 2 && !primaryGrowthObjective) {
      setValidationError('Pick your primary growth objective to continue.');
      return;
    }
    if (stepIndex === 4 && customVoiceDraft.trim().length >= 2) {
      addCustomVoice();
    }
    if (stepIndex === 5 && hasViralVideos) {
      if (viralTitleDraft.trim() || viralNotesDraft.trim() || viralUrlDraft.trim()) {
        addViralVideoEntry();
      }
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
      setActiveSynthesisStage((prev) => (prev < SYNTHESIS_STAGES.length - 1 ? prev + 1 : prev));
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
      setSynthesisNotice('Calibrated locally from your multi-dimensional profile — ready to roll.');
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

    setActiveSynthesisStage(SYNTHESIS_STAGES.length - 1);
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

  return (
    <div
      data-testid="onboarding-experience"
      className="fixed inset-0 z-[95] flex flex-col h-[100dvh] w-full overflow-hidden bg-[#07090D] text-[#E6EEF2] selection:bg-[#F28C28]/25 selection:text-white"
    >
      {/* 1. Sticky Top Calibration Header */}
      <header className="shrink-0 w-full border-b border-white/[0.08] bg-[#090C11]/92 backdrop-blur-xl z-20">
        <div className="max-w-4xl mx-auto px-4 sm:px-6 h-14 flex items-center justify-between gap-4">
          <div className="flex items-center gap-3 min-w-0">
            <span className="inline-flex h-8 px-2 items-center justify-center rounded-md bg-[#F28C28] text-[#0A0F14] font-bold text-xs tracking-wider shrink-0">
              YM
            </span>
            <div className="min-w-0">
              <p className="text-xs font-semibold tracking-wide text-[#E6EEF2] truncate">
                {isRecalibrating ? 'Deepen YouTuMax Creator Profile' : 'YouTuMax Quick Start'}
              </p>
              <p className="text-[11px] text-[#7D919E] truncate">
                {phase === 'steps'
                  ? `Step ${stepIndex + 1} of ${activeStepLabels.length} · ${activeStepLabels[stepIndex]}`
                  : phase === 'synthesizing'
                    ? 'Synthesizing Strategic Creator Profile'
                    : 'Calibrated Brand Growth Brief Ready'}
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2.5 shrink-0">
            <div
              role="group"
              aria-label="Language"
              className="inline-flex items-center bg-[#090F13] border border-[#24353F] rounded-md p-0.5 text-[11px] font-mono"
            >
              <button
                type="button"
                data-testid="onboarding-lang-en"
                onClick={() => setLanguage('en')}
                className={`px-2 py-1 rounded transition-colors cursor-pointer ${
                  language === 'en' ? 'bg-[#F28C28] text-[#070B0E] font-bold' : 'text-[#A2B3BC] hover:text-white'
                }`}
              >
                EN
              </button>
              <button
                type="button"
                data-testid="onboarding-lang-ro"
                onClick={() => setLanguage('ro')}
                className={`px-2 py-1 rounded transition-colors cursor-pointer ${
                  language === 'ro' ? 'bg-[#F28C28] text-[#070B0E] font-bold' : 'text-[#A2B3BC] hover:text-white'
                }`}
              >
                RO
              </button>
            </div>
            {isGuest && phase === 'steps' && (
              <span className="hidden sm:inline text-[11px] text-[#8DA2AF] tabular-nums">
                Guest Preview · 30m Session
              </span>
            )}
            {phase === 'steps' && isRecalibrating && onCancelRecalibrate ? (
              <button
                type="button"
                data-testid="onboarding-cancel-recalibrate-btn"
                onClick={onCancelRecalibrate}
                className="text-xs font-medium text-[#8DA2AF] hover:text-white transition-colors px-2.5 py-1.5 rounded-md hover:bg-[#131E26] cursor-pointer"
              >
                Cancel
              </button>
            ) : phase === 'steps' && onSkip ? (
              <button
                type="button"
                data-testid="onboarding-skip-btn"
                disabled={isCompleting}
                onClick={() => void handleSkipForNow()}
                className="inline-flex items-center gap-1.5 text-xs font-medium text-[#C5D4DD] hover:text-white bg-[#0D1418] hover:bg-[#142029] border border-[#243642] hover:border-[#2BB3C0] transition-colors px-3 py-1.5 rounded-md cursor-pointer disabled:opacity-50"
              >
                <SkipForward className="w-3.5 h-3.5 text-[#2BB3C0]" aria-hidden="true" />
                <span>Skip for now</span>
              </button>
            ) : phase === 'steps' ? (
              <span className="hidden md:inline text-[11px] font-mono text-[#7D919E]">
                Quick Setup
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
              aria-label="Onboarding calibration progress"
            >
              {activeStepLabels.map((label, idx) => {
                const isDone = idx < stepIndex;
                const isActive = idx === stepIndex;
                return (
                  <button
                    key={label}
                    type="button"
                    onClick={() => {
                      if (idx <= stepIndex) {
                        setStepIndex(idx);
                      }
                    }}
                    disabled={idx > stepIndex}
                    aria-label={`Step ${idx + 1}: ${label}`}
                    className="group flex flex-col gap-1 text-left focus:outline-none disabled:cursor-default"
                  >
                    <div
                      className={`h-1 w-full rounded-full transition-colors ${
                        isActive
                          ? 'bg-[#F28C28]'
                          : isDone
                            ? 'bg-[#2DD4BF]'
                            : 'bg-[#1B2831]'
                      }`}
                    />
                    <span
                      className={`hidden sm:block text-[10px] truncate transition-colors ${
                        isActive
                          ? 'text-[#F28C28] font-medium'
                          : isDone
                            ? 'text-[#9EB2BE]'
                            : 'text-[#556975]'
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
                        <p className="text-xs font-semibold uppercase tracking-[0.14em] text-[#F28C28]">
                          Step 1 of 2 · Niche &amp; Primary Goal
                        </p>
                        <h1 className="text-2xl sm:text-3xl font-semibold tracking-tight text-white">
                          What do you create &amp; who do you want to reach?
                        </h1>
                        <p className="text-sm text-[#95AAB7] leading-relaxed">
                          Pick your niche and primary goal to tailor YouTuMax right away. You can deepen your Voice DNA anytime inside the workspace.
                        </p>
                      </div>

                      <div className="bg-[#0D1418] border border-[#1C2A32] rounded-xl p-5 space-y-5">
                        <div className="space-y-2.5">
                          <label className="block text-xs font-medium text-[#C5D4DD]">
                            Pick your niche (or type your own below)
                          </label>
                          <div className="flex flex-wrap gap-2">
                            {domainPresets.slice(0, 10).map((preset) => {
                              const selected = selectedPresetIds.includes(preset.id);
                              return (
                                <button
                                  key={preset.id}
                                  type="button"
                                  data-testid={`quick-niche-chip-${preset.id}`}
                                  onClick={() => {
                                    toggleNichePreset(preset.id);
                                    setValidationError('');
                                  }}
                                  className={`px-3 py-1.5 rounded-lg border text-xs font-medium transition-colors cursor-pointer ${
                                    selected
                                      ? 'bg-[#16232B] border-[#F28C28] text-white'
                                      : 'bg-[#080D11] border-[#24343E] text-[#9EB2BE] hover:border-[#2BB3C0] hover:text-white'
                                  }`}
                                >
                                  {preset.label}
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
                              placeholder="e.g. Home Sourdough Baking, Personal Finance, Dog Training..."
                              className="w-full bg-[#080D11] border border-[#24343E] focus:border-[#F28C28] rounded-lg px-3.5 py-2.5 text-sm text-white placeholder-[#556975] outline-none"
                            />
                            <input
                              type="text"
                              data-testid="quick-audience-input"
                              value={quickAudienceNote}
                              onChange={(e) => setQuickAudienceNote(e.target.value)}
                              placeholder="Target audience (optional, e.g., busy home bakers, first-time dog owners)"
                              className="w-full bg-[#080D11] border border-[#24343E] focus:border-[#2BB3C0] rounded-lg px-3.5 py-2.5 text-sm text-white placeholder-[#556975] outline-none"
                            />
                          </div>
                        </div>

                        <div className="space-y-2.5 pt-2 border-t border-[#18242C]">
                          <label className="block text-xs font-medium text-[#C5D4DD]">
                            Primary goal right now
                          </label>
                          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                            {GROWTH_OBJECTIVE_OPTIONS.map((goal) => {
                              const selected = primaryGrowthObjective === goal.id;
                              return (
                                <button
                                  key={goal.id}
                                  type="button"
                                  data-testid={`quick-goal-card-${goal.id}`}
                                  onClick={() => setPrimaryGrowthObjective(goal.id)}
                                  className={`text-left p-3 rounded-lg border transition-colors cursor-pointer ${
                                    selected
                                      ? 'bg-[#161F25] border-[#F28C28] text-white'
                                      : 'bg-[#080D11] border-[#1C2A32] text-[#C5D4DD] hover:border-[#2E424F]'
                                  }`}
                                >
                                  <div className="flex items-center justify-between gap-2">
                                    <span className="text-xs font-semibold flex items-center gap-1.5">
                                      <Target className="w-3.5 h-3.5 text-[#F28C28] shrink-0" />
                                      {goal.label}
                                    </span>
                                    {selected && <Check className="w-3.5 h-3.5 text-[#F28C28] shrink-0" />}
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
                        <p className="text-xs font-semibold uppercase tracking-[0.14em] text-[#F28C28]">
                          Step 2 of 2 · Instagram Handle (Optional)
                        </p>
                        <h1 className="text-2xl sm:text-3xl font-semibold tracking-tight text-white">
                          Connect your Instagram or start fresh
                        </h1>
                        <p className="text-sm text-[#95AAB7] leading-relaxed">
                          Add your public handle to unlock live Daily Instagram Pulse metrics—or leave it blank to jump straight into YouTuMax.
                        </p>
                      </div>

                      <div className="bg-[#0D1418] border border-[#1C2A32] rounded-xl p-5 sm:p-6 space-y-4">
                        <div className="space-y-2">
                          <label
                            htmlFor="quick-ig-handle"
                            className="flex items-center gap-2 text-xs font-medium text-[#C5D4DD]"
                          >
                            <Instagram className="w-3.5 h-3.5 text-[#F28C28]" />
                            Instagram @handle or profile URL (optional)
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
                            placeholder="e.g. @yourhandle or https://instagram.com/yourhandle"
                            className="w-full bg-[#080D11] border border-[#24343E] focus:border-[#F28C28] rounded-lg px-3.5 py-2.5 text-sm text-white placeholder-[#556975] outline-none transition-colors"
                          />
                          {normalizedIg.handle && (
                            <p className="text-xs text-[#2DD4BF]">
                              Ready to track: {normalizedIg.handle}
                            </p>
                          )}
                        </div>

                        <label className="flex items-center gap-2.5 pt-2 border-t border-[#18242C] text-xs text-[#C5D4DD] cursor-pointer select-none">
                          <input
                            type="checkbox"
                            data-testid="onboarding-fresh-account-checkbox"
                            checked={freshAccountConfirmed}
                            onChange={(e) => {
                              setFreshAccountConfirmed(e.target.checked);
                              if (e.target.checked) setInstagramInput('');
                              setValidationError('');
                            }}
                            className="h-4 w-4 rounded border-[#2E424F] bg-[#080D11] accent-[#F28C28]"
                          />
                          <span>Starting fresh / skip Instagram for now</span>
                        </label>
                      </div>
                    </div>
                  )}

                  {/* DEEP CALIBRATION STEP 1: Instagram Identity */}
                  {!isQuickStart && stepIndex === 0 && (
                    <div className="space-y-6">
                      <div className="space-y-2 max-w-2xl">
                        <p className="text-xs font-semibold uppercase tracking-[0.14em] text-[#F28C28]">
                          01 / Instagram Identity
                        </p>
                        <h1 className="text-2xl sm:text-3xl font-semibold tracking-tight text-white">
                          Connect your Instagram handle & brand links
                        </h1>
                        <p className="text-sm text-[#95AAB7] leading-relaxed">
                          We inspect your public profile and optional links to calibrate hooks, positioning, and Daily Instagram Pulse—zero generic defaults.
                        </p>
                      </div>

                      <div className="grid gap-4 bg-[#0D1418] border border-[#1C2A32] rounded-xl p-5 sm:p-6">
                        <div className="space-y-2">
                          <label
                            htmlFor="onboarding-ig-handle"
                            className="flex items-center gap-2 text-xs font-medium text-[#C5D4DD]"
                          >
                            <Instagram className="w-3.5 h-3.5 text-[#F28C28]" />
                            Instagram @handle or profile URL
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
                            placeholder="e.g. @yourhandle or https://instagram.com/yourhandle"
                            className="w-full bg-[#080D11] border border-[#24343E] focus:border-[#F28C28] rounded-lg px-3.5 py-2.5 text-sm text-white placeholder-[#556975] outline-none transition-colors"
                          />
                          {normalizedIg.handle ? (
                            <p className="text-xs text-[#2DD4BF]">
                              Detected profile: {normalizedIg.handle} · {normalizedIg.url}
                            </p>
                          ) : (
                            <label className="inline-flex items-center gap-2 pt-1 text-xs text-[#95AAB7] cursor-pointer select-none">
                              <input
                                type="checkbox"
                                data-testid="onboarding-fresh-account-checkbox"
                                checked={freshAccountConfirmed}
                                onChange={(e) => {
                                  setFreshAccountConfirmed(e.target.checked);
                                  setValidationError('');
                                }}
                                className="h-3.5 w-3.5 rounded border-[#2E424F] bg-[#080D11] accent-[#F28C28]"
                              />
                              I’m launching a fresh Instagram account (no handle yet)
                            </label>
                          )}
                        </div>

                        <div className="pt-2 border-t border-[#18242C] space-y-2.5">
                          <label
                            htmlFor="onboarding-extra-link"
                            className="flex items-center gap-2 text-xs font-medium text-[#C5D4DD]"
                          >
                            <Globe className="w-3.5 h-3.5 text-[#8DA2AF]" />
                            Optional website, YouTube, or TikTok links (up to 4)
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
                              placeholder="https://yourwebsite.com or youtube.com/@channel"
                              className="flex-1 bg-[#080D11] border border-[#24343E] focus:border-[#F28C28] rounded-lg px-3.5 py-2 text-sm text-white placeholder-[#556975] outline-none transition-colors"
                            />
                            <button
                              type="button"
                              onClick={addReferenceLink}
                              disabled={referenceLinks.length >= 4}
                              className="inline-flex items-center justify-center gap-1.5 px-3.5 py-2 rounded-lg bg-[#16222A] hover:bg-[#1E2E38] border border-[#263844] text-xs font-medium text-[#E6EEF2] disabled:opacity-40 transition-colors shrink-0"
                            >
                              <Plus className="w-3.5 h-3.5" />
                              Add Link
                            </button>
                          </div>

                          {referenceLinks.length > 0 && (
                            <ul className="space-y-1.5 pt-1">
                              {referenceLinks.map((url) => (
                                <li
                                  key={url}
                                  className="flex items-center justify-between gap-2 px-3 py-2 rounded-lg bg-[#090F13] border border-[#1B2831] text-xs text-[#C5D4DD]"
                                >
                                  <span className="truncate">{url}</span>
                                  <button
                                    type="button"
                                    onClick={() => removeReferenceLink(url)}
                                    aria-label={`Remove ${url}`}
                                    className="text-[#7D919E] hover:text-rose-400 transition-colors shrink-0"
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
                        <p className="text-xs font-semibold uppercase tracking-[0.14em] text-[#F28C28]">
                          02 / Niches, Occupations & Business Models
                        </p>
                        <h1 className="font-display text-2xl sm:text-3xl font-bold tracking-tight text-white text-balance">
                          Combine your niches, skill stack, and models
                        </h1>
                        <p className="text-sm text-[#95AAB7] leading-relaxed">
                          Real creators rarely fit one box. Blend multiple industries (e.g. Fitness + Biology), multi-select your skills (e.g. Coach + Copywriter + Researcher), and choose every business model you run.
                        </p>
                      </div>

                      {/* 2A. Niches / Industries Multi-Select */}
                      <div className="space-y-3">
                        <div className="flex items-center justify-between gap-2">
                          <p className="text-xs font-semibold text-[#D6E3EB]">
                            1. Niches & Industries (select 1–4 + custom)
                          </p>
                          <span className="text-[11px] font-mono text-[#7D919E]">
                            {selectedPresetIds.length + customIndustries.length} selected
                          </span>
                        </div>
                        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-2.5">
                          {domainPresets.map((preset) => {
                            const selected = selectedPresetIds.includes(preset.id);
                            return (
                              <button
                                key={preset.id}
                                type="button"
                                aria-pressed={selected}
                                data-testid={`niche-card-${preset.id}`}
                                onClick={() => toggleNichePreset(preset.id)}
                                className={`text-left p-3.5 rounded-xl border transition-colors ${
                                  selected
                                    ? 'bg-[#161F25] border-[#F28C28] text-white'
                                    : 'bg-[#0D1418] border-[#1C2A32] text-[#C5D4DD] hover:border-[#2E424F]'
                                }`}
                              >
                                <div className="flex items-center justify-between gap-2 mb-1.5">
                                  <span className="text-sm font-semibold">{preset.shortLabel}</span>
                                  <span
                                    className={`inline-flex h-4 w-4 items-center justify-center rounded border shrink-0 transition-colors ${
                                      selected
                                        ? 'bg-[#F28C28] border-[#F28C28] text-[#080C0F]'
                                        : 'border-[#2E424F] bg-transparent'
                                    }`}
                                  >
                                    {selected && <Check className="w-3 h-3 stroke-[3]" />}
                                  </span>
                                </div>
                                <p className="text-xs text-[#889CA8] leading-snug line-clamp-2">
                                  {preset.description}
                                </p>
                              </button>
                            );
                          })}
                        </div>

                        {/* Custom Industry Adder */}
                        <div className="bg-[#0D1418] border border-[#1C2A32] rounded-xl p-4 space-y-3">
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
                              placeholder="Add custom industry (e.g. Calisthenics, Real Estate, Specialty Coffee, Personal Finance...)"
                              className="flex-1 bg-[#080D11] border border-[#24343E] focus:border-[#F28C28] rounded-lg px-3.5 py-2 text-xs sm:text-sm text-white placeholder-[#556975] outline-none"
                            />
                            <button
                              type="button"
                              data-testid="onboarding-add-custom-niche-btn"
                              onClick={addCustomIndustry}
                              disabled={customIndustries.length >= 4}
                              className="inline-flex items-center justify-center gap-1.5 px-3.5 py-2 rounded-lg bg-[#16222A] hover:bg-[#1E2E38] border border-[#263844] text-xs font-medium text-[#E6EEF2] disabled:opacity-40 transition-colors shrink-0"
                            >
                              <Plus className="w-3.5 h-3.5" />
                              Add Industry
                            </button>
                          </div>

                          {(selectedPresetIds.length > 0 || customIndustries.length > 0) && (
                            <div
                              data-testid="onboarding-selected-niches"
                              className="pt-2 border-t border-[#18242C] flex flex-wrap items-center gap-1.5"
                            >
                              <span className="text-[11px] font-mono text-[#7D919E] mr-1">
                                Active niche blend:
                              </span>
                              {selectedPresetIds.map((id) => {
                                const meta = getNichePresetMeta(id);
                                return (
                                  <button
                                    key={id}
                                    type="button"
                                    onClick={() => toggleNichePreset(id)}
                                    className="inline-flex items-center gap-1 px-2.5 py-1 rounded-md bg-[#F28C28]/15 border border-[#F28C28]/40 text-[11px] font-medium text-[#FFD3A8] hover:bg-[#F28C28]/25 transition-colors"
                                  >
                                    {meta.shortLabel}
                                    <X className="w-3 h-3" />
                                  </button>
                                );
                              })}
                              {customIndustries.map((industry) => (
                                <button
                                  key={industry}
                                  type="button"
                                  onClick={() => removeCustomIndustry(industry)}
                                  className="inline-flex items-center gap-1 px-2.5 py-1 rounded-md bg-[#2BB3C0]/15 border border-[#2BB3C0]/40 text-[11px] font-medium text-[#9EEAF2] hover:bg-[#2BB3C0]/25 transition-colors"
                                >
                                  {industry}
                                  <X className="w-3 h-3" />
                                </button>
                              ))}
                            </div>
                          )}
                        </div>
                      </div>

                      {/* 2B. Multi-Select Occupations & Skills */}
                      <div className="bg-[#0D1418] border border-[#1C2A32] rounded-xl p-4 sm:p-5 space-y-3">
                        <div className="flex items-center justify-between gap-2">
                          <p className="text-xs font-semibold text-[#D6E3EB] flex items-center gap-1.5">
                            <Briefcase className="w-3.5 h-3.5 text-[#2DD4BF]" />
                            2. Occupations & Skill Stack (multi-select up to 6)
                          </p>
                          <span className="text-[11px] font-mono text-[#7D919E]">
                            e.g. Coach + Copywriter + Researcher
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
                                className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border text-xs font-medium transition-colors ${
                                  active
                                    ? 'bg-[#2DD4BF]/15 border-[#2DD4BF] text-[#99F6E4]'
                                    : 'bg-[#090F13] border-[#1E2D36] text-[#A4B8C4] hover:border-[#2F4452]'
                                }`}
                              >
                                {active && <Check className="w-3 h-3" />}
                                {role}
                              </button>
                            );
                          })}
                          {customOccupationsOnly.map((role) => (
                            <button
                              key={role}
                              type="button"
                              onClick={() => toggleOccupation(role)}
                              className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg bg-[#2DD4BF]/15 border border-[#2DD4BF] text-xs font-medium text-[#99F6E4]"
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
                            placeholder="Add custom role or skill (e.g. Data Scientist, Dietitian, Podcast Host...)"
                            className="flex-1 bg-[#080D11] border border-[#24343E] focus:border-[#2DD4BF] rounded-lg px-3 py-1.5 text-xs text-white placeholder-[#556975] outline-none"
                          />
                          <button
                            type="button"
                            onClick={addCustomOccupation}
                            disabled={selectedOccupations.length >= 6}
                            className="inline-flex items-center justify-center gap-1 px-3 py-1.5 rounded-lg bg-[#16222A] hover:bg-[#1E2E38] border border-[#263844] text-xs font-medium text-[#E6EEF2] disabled:opacity-40 shrink-0"
                          >
                            <Plus className="w-3.5 h-3.5" />
                            Add Skill
                          </button>
                        </div>
                      </div>

                      {/* 2C. Multi-Select Business Models */}
                      <div className="space-y-2.5">
                        <div className="flex items-center justify-between gap-2">
                          <p className="text-xs font-semibold text-[#D6E3EB] flex items-center gap-1.5">
                            <Layers className="w-3.5 h-3.5 text-[#8DA2AF]" />
                            3. Business Models (select all that apply)
                          </p>
                          <span className="text-[11px] font-mono text-[#7D919E]">
                            {selectedBusinessModels.length} active
                          </span>
                        </div>
                        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2">
                          {BUSINESS_TYPE_OPTIONS.map((biz) => {
                            const selected = selectedBusinessModels.includes(biz.label);
                            return (
                              <button
                                key={biz.id}
                                type="button"
                                aria-pressed={selected}
                                data-testid={`biz-option-${biz.id}`}
                                onClick={() => toggleBusinessModel(biz.label)}
                                className={`text-left px-3.5 py-3 rounded-lg border transition-colors ${
                                  selected
                                    ? 'bg-[#161F25] border-[#F28C28] text-white'
                                    : 'bg-[#0D1418] border-[#1C2A32] text-[#C5D4DD] hover:border-[#2E424F]'
                                }`}
                              >
                                <div className="flex items-center justify-between gap-2">
                                  <span className="text-xs font-semibold">{biz.label}</span>
                                  {selected && <Check className="w-3.5 h-3.5 text-[#F28C28] shrink-0" />}
                                </div>
                                <div className="text-[11px] text-[#7D919E] mt-0.5">
                                  {biz.description}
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
                            placeholder="Optional custom model (e.g. Paid Newsletter, Sponsorships, Local Clinic...)"
                            className="flex-1 bg-[#080D11] border border-[#24343E] focus:border-[#F28C28] rounded-lg px-3 py-1.5 text-xs text-white placeholder-[#556975] outline-none"
                          />
                          <button
                            type="button"
                            onClick={addCustomBusinessModel}
                            className="inline-flex items-center justify-center gap-1 px-3 py-1.5 rounded-lg bg-[#16222A] hover:bg-[#1E2E38] border border-[#263844] text-xs font-medium text-[#E6EEF2] shrink-0"
                          >
                            <Plus className="w-3.5 h-3.5" />
                            Add Model
                          </button>
                        </div>
                        {customModelsOnly.length > 0 && (
                          <div className="flex flex-wrap gap-1.5">
                            {customModelsOnly.map((m) => (
                              <button
                                key={m}
                                type="button"
                                onClick={() => toggleBusinessModel(m)}
                                className="inline-flex items-center gap-1 px-2.5 py-1 rounded-md bg-[#F28C28]/15 border border-[#F28C28]/40 text-[11px] text-[#FFD3A8]"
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
                        <p className="text-xs font-semibold uppercase tracking-[0.14em] text-[#F28C28]">
                          03 / Primary Growth Objective
                        </p>
                        <h1 className="text-2xl sm:text-3xl font-semibold tracking-tight text-white">
                          What outcome matters most right now?
                        </h1>
                        <p className="text-sm text-[#95AAB7] leading-relaxed">
                          Your primary objective directly shapes how AI writes your CTAs, opening tension, and Today HQ priority actions.
                        </p>
                      </div>

                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                        {GROWTH_OBJECTIVE_OPTIONS.map((goal) => {
                          const selected = primaryGrowthObjective === goal.id;
                          return (
                            <button
                              key={goal.id}
                              type="button"
                              data-testid={`goal-card-${goal.id}`}
                              onClick={() => setPrimaryGrowthObjective(goal.id)}
                              className={`text-left p-4 rounded-xl border transition-colors ${
                                selected
                                  ? 'bg-[#161F25] border-[#F28C28] text-white'
                                  : 'bg-[#0D1418] border-[#1C2A32] text-[#C5D4DD] hover:border-[#2E424F]'
                              }`}
                            >
                              <div className="flex items-center justify-between gap-2 mb-1">
                                <span className="text-sm font-semibold flex items-center gap-2">
                                  <Target className="w-4 h-4 text-[#F28C28] shrink-0" />
                                  {goal.label}
                                </span>
                                {selected && <Check className="w-4 h-4 text-[#F28C28] shrink-0" />}
                              </div>
                              <p className="text-xs text-[#8DA2AF] leading-relaxed">
                                {goal.description}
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
                        <p className="text-xs font-semibold uppercase tracking-[0.14em] text-[#F28C28]">
                          04 / Target Metrics & Cadence
                        </p>
                        <h1 className="text-2xl sm:text-3xl font-semibold tracking-tight text-white">
                          Set your 6–12 month milestone & weekly rhythm
                        </h1>
                        <p className="text-sm text-[#95AAB7] leading-relaxed">
                          We calibrate your monthly Goal Tracker and batching recommendations around a cadence you can actually sustain.
                        </p>
                      </div>

                      <div className="grid gap-6 bg-[#0D1418] border border-[#1C2A32] rounded-xl p-5 sm:p-6">
                        <div className="space-y-3">
                          <p className="text-xs font-medium text-[#C5D4DD] flex items-center gap-2">
                            <TrendingUp className="w-3.5 h-3.5 text-[#F28C28]" />
                            6–12 month milestone
                          </p>
                          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                            {FOLLOWER_MILESTONE_OPTIONS.map((milestone) => {
                              const selected = targetFollowersMilestone === milestone;
                              return (
                                <button
                                  key={milestone}
                                  type="button"
                                  onClick={() => setTargetFollowersMilestone(milestone)}
                                  className={`text-left px-3.5 py-2.5 rounded-lg border text-xs font-medium tabular-nums transition-colors ${
                                    selected
                                      ? 'bg-[#161F25] border-[#F28C28] text-white'
                                      : 'bg-[#090F13] border-[#1E2D36] text-[#B8C9D4] hover:border-[#2F4452]'
                                  }`}
                                >
                                  {milestone}
                                </button>
                              );
                            })}
                          </div>
                        </div>

                        <div className="pt-4 border-t border-[#18242C] space-y-3">
                          <p className="text-xs font-medium text-[#C5D4DD] flex items-center gap-2">
                            <Zap className="w-3.5 h-3.5 text-[#2DD4BF]" />
                            Realistic weekly posting cadence
                          </p>
                          <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
                            {WEEKLY_CADENCE_OPTIONS.map((cadence) => {
                              const selected = weeklyCadence === cadence;
                              return (
                                <button
                                  key={cadence}
                                  type="button"
                                  onClick={() => setWeeklyCadence(cadence)}
                                  className={`px-3 py-2.5 rounded-lg border text-xs font-medium tabular-nums transition-colors ${
                                    selected
                                      ? 'bg-[#161F25] border-[#F28C28] text-white'
                                      : 'bg-[#090F13] border-[#1E2D36] text-[#B8C9D4] hover:border-[#2F4452]'
                                  }`}
                                >
                                  {cadence}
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
                        <p className="text-xs font-semibold uppercase tracking-[0.14em] text-[#F28C28]">
                          05 / Brand Voices & Delivery Style
                        </p>
                        <h1 className="text-2xl sm:text-3xl font-semibold tracking-tight text-white">
                          Dial in how your content should sound
                        </h1>
                        <p className="text-sm text-[#95AAB7] leading-relaxed">
                          Combine multiple brand voices or add your own custom voice descriptors so every script, board card, and YouTuMax AI Agent response sounds authentically like you.
                        </p>
                      </div>

                      <div className="grid gap-5 bg-[#0D1418] border border-[#1C2A32] rounded-xl p-5 sm:p-6">
                        <div className="space-y-2.5">
                          <p className="text-xs font-medium text-[#C5D4DD] flex items-center gap-2">
                            <Volume2 className="w-3.5 h-3.5 text-[#F28C28]" />
                            Brand voices (select 1–5 or add custom)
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
                                  className={`px-3 py-1.5 rounded-lg border text-xs font-medium transition-colors ${
                                    active
                                      ? 'bg-[#F28C28]/15 border-[#F28C28] text-[#FFD3A8]'
                                      : 'bg-[#090F13] border-[#1E2D36] text-[#A4B8C4] hover:border-[#2F4452]'
                                  }`}
                                >
                                  {tone}
                                </button>
                              );
                            })}
                            {customVoicesOnly.map((voice) => (
                              <button
                                key={voice}
                                type="button"
                                onClick={() => toggleBrandVoice(voice)}
                                className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg bg-[#2BB3C0]/15 border border-[#2BB3C0] text-xs font-medium text-[#9EEAF2]"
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
                              placeholder="Add custom brand voice (e.g. Dry Academic Wit, Empathetic Coach, Raw Lab Notes...)"
                              className="flex-1 bg-[#080D11] border border-[#24343E] focus:border-[#F28C28] rounded-lg px-3 py-1.5 text-xs text-white placeholder-[#556975] outline-none"
                            />
                            <button
                              type="button"
                              onClick={addCustomVoice}
                              className="inline-flex items-center justify-center gap-1 px-3 py-1.5 rounded-lg bg-[#16222A] hover:bg-[#1E2E38] border border-[#263844] text-xs font-medium text-[#E6EEF2] shrink-0"
                            >
                              <Plus className="w-3.5 h-3.5" />
                              Add Voice
                            </button>
                          </div>
                        </div>

                        <div className="space-y-2.5">
                          <p className="text-xs font-medium text-[#C5D4DD]">Speaking & pacing cadence</p>
                          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                            {SPEAKING_CADENCE_OPTIONS.map((opt) => {
                              const active = speakingCadence === opt.label;
                              return (
                                <button
                                  key={opt.id}
                                  type="button"
                                  onClick={() => setSpeakingCadence(opt.label)}
                                  className={`text-left px-3.5 py-2.5 rounded-lg border transition-colors ${
                                    active
                                      ? 'bg-[#161F25] border-[#F28C28] text-white'
                                      : 'bg-[#090F13] border-[#1E2D36] text-[#B8C9D4] hover:border-[#2F4452]'
                                  }`}
                                >
                                  <div className="text-xs font-semibold">{opt.label}</div>
                                  <div className="text-[11px] text-[#7D919E] mt-0.5">
                                    {opt.description}
                                  </div>
                                </button>
                              );
                            })}
                          </div>
                        </div>

                        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-2 border-t border-[#18242C]">
                          <div className="space-y-1.5">
                            <label
                              htmlFor="onboarding-audience"
                              className="block text-xs font-medium text-[#C5D4DD]"
                            >
                              Ideal audience (optional)
                            </label>
                            <input
                              id="onboarding-audience"
                              type="text"
                              value={targetAudience}
                              onChange={(e) => setTargetAudience(e.target.value)}
                              placeholder="e.g. Home bakers, solo creators, or everyday learners in your niche"
                              className="w-full bg-[#080D11] border border-[#24343E] focus:border-[#F28C28] rounded-lg px-3 py-2 text-xs text-white placeholder-[#556975] outline-none"
                            />
                          </div>
                          <div className="space-y-1.5">
                            <label
                              htmlFor="onboarding-offer"
                              className="block text-xs font-medium text-[#C5D4DD]"
                            >
                              Core offer or CTA target (optional)
                            </label>
                            <input
                              id="onboarding-offer"
                              type="text"
                              value={coreOffer}
                              onChange={(e) => setCoreOffer(e.target.value)}
                              placeholder="e.g. Newsletter, digital guide, product, or community"
                              className="w-full bg-[#080D11] border border-[#24343E] focus:border-[#F28C28] rounded-lg px-3 py-2 text-xs text-white placeholder-[#556975] outline-none"
                            />
                          </div>
                        </div>

                        <div className="space-y-1.5">
                          <label
                            htmlFor="onboarding-sample"
                            className="block text-xs font-medium text-[#C5D4DD]"
                          >
                            Paste 2–4 lines from a past script or caption (optional voice match)
                          </label>
                          <textarea
                            id="onboarding-sample"
                            rows={2}
                            value={writingSample}
                            onChange={(e) => setWritingSample(e.target.value)}
                            placeholder="Optional sample so AI mirrors your real sentence rhythm..."
                            className="w-full bg-[#080D11] border border-[#24343E] focus:border-[#F28C28] rounded-lg px-3 py-2 text-xs text-white placeholder-[#556975] outline-none resize-none"
                          />
                        </div>
                      </div>
                    </div>
                  )}

                  {/* STEP 6: Viral & Top-Performing Video Analysis */}
                  {stepIndex === 5 && (
                    <div className="space-y-6">
                      <div className="space-y-2 max-w-2xl">
                        <p className="text-xs font-semibold uppercase tracking-[0.14em] text-[#F28C28]">
                          06 / Proven Viral & Top-Performing Videos
                        </p>
                        <h1 className="text-2xl sm:text-3xl font-semibold tracking-tight text-white">
                          Have you previously gone viral or published top performers?
                        </h1>
                        <p className="text-sm text-[#95AAB7] leading-relaxed">
                          If you already have standout videos, share links, scripts, or quick notes on why they worked. AI extracts your proven hooks, pacing, and audience triggers so your entire workspace builds on what already resonates.
                        </p>
                      </div>

                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                        <button
                          type="button"
                          data-testid="viral-yes-btn"
                          onClick={() => setHasViralVideos(true)}
                          className={`text-left p-4 rounded-xl border transition-colors ${
                            hasViralVideos
                              ? 'bg-[#161F25] border-[#F28C28] text-white'
                              : 'bg-[#0D1418] border-[#1C2A32] text-[#C5D4DD] hover:border-[#2E424F]'
                          }`}
                        >
                          <div className="flex items-center justify-between gap-2 mb-1">
                            <span className="text-sm font-semibold flex items-center gap-2">
                              <Flame className="w-4 h-4 text-[#F28C28]" />
                              Yes — analyze my winners
                            </span>
                            {hasViralVideos && <Check className="w-4 h-4 text-[#F28C28]" />}
                          </div>
                          <p className="text-xs text-[#8DA2AF]">
                            Submit 1–4 top posts (links, titles, scripts, or notes) to extract your repeatable viral DNA.
                          </p>
                        </button>

                        <button
                          type="button"
                          data-testid="viral-no-btn"
                          onClick={() => {
                            setHasViralVideos(false);
                            setViralAnalyzeError('');
                          }}
                          className={`text-left p-4 rounded-xl border transition-colors ${
                            !hasViralVideos
                              ? 'bg-[#161F25] border-[#2DD4BF] text-white'
                              : 'bg-[#0D1418] border-[#1C2A32] text-[#C5D4DD] hover:border-[#2E424F]'
                          }`}
                        >
                          <div className="flex items-center justify-between gap-2 mb-1">
                            <span className="text-sm font-semibold flex items-center gap-2">
                              <Sparkles className="w-4 h-4 text-[#2DD4BF]" />
                              Not yet — build my first winners
                            </span>
                            {!hasViralVideos && <Check className="w-4 h-4 text-[#2DD4BF]" />}
                          </div>
                          <p className="text-xs text-[#8DA2AF]">
                            We will synthesize fresh high-retention angles directly from your niches, skills, and goals.
                          </p>
                        </button>
                      </div>

                      {hasViralVideos && (
                        <div className="bg-[#0D1418] border border-[#1C2A32] rounded-xl p-5 space-y-4">
                          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                            <div className="space-y-1">
                              <label className="block text-[11px] font-medium text-[#C5D4DD]">
                                Video title or core hook
                              </label>
                              <input
                                type="text"
                                data-testid="viral-title-input"
                                value={viralTitleDraft}
                                onChange={(e) => setViralTitleDraft(e.target.value)}
                                placeholder='e.g. "The 1 small shift that changed my results in week 2"'
                                className="w-full bg-[#080D11] border border-[#24343E] focus:border-[#F28C28] rounded-lg px-3 py-2 text-xs text-white placeholder-[#556975] outline-none"
                              />
                            </div>
                            <div className="space-y-1">
                              <label className="block text-[11px] font-medium text-[#C5D4DD]">
                                Link (optional — IG, TikTok, YouTube)
                              </label>
                              <input
                                type="text"
                                value={viralUrlDraft}
                                onChange={(e) => setViralUrlDraft(e.target.value)}
                                placeholder="https://instagram.com/reel/..."
                                className="w-full bg-[#080D11] border border-[#24343E] focus:border-[#F28C28] rounded-lg px-3 py-2 text-xs text-white placeholder-[#556975] outline-none"
                              />
                            </div>
                            <div className="space-y-1">
                              <label className="block text-[11px] font-medium text-[#C5D4DD]">
                                Verified views / engagement (optional)
                              </label>
                              <input
                                type="text"
                                value={viralViewsDraft}
                                onChange={(e) => setViralViewsDraft(e.target.value)}
                                placeholder="e.g. 180K views · 6.2K saves · 410 comments"
                                className="w-full bg-[#080D11] border border-[#24343E] focus:border-[#F28C28] rounded-lg px-3 py-2 text-xs text-white placeholder-[#556975] outline-none"
                              />
                            </div>
                            <div className="space-y-1">
                              <label className="block text-[11px] font-medium text-[#C5D4DD]">
                                Format
                              </label>
                              <ObsidianSelect
                                size="sm"
                                ariaLabel="Format"
                                value={viralFormatDraft}
                                onChange={setViralFormatDraft}
                                options={VIRAL_FORMAT_OPTIONS.map((fmt) => ({
                                  value: fmt,
                                  label: fmt,
                                }))}
                              />
                            </div>
                          </div>

                          <div className="space-y-1">
                            <label className="block text-[11px] font-medium text-[#C5D4DD]">
                              Script, transcript, or notes on why it worked
                            </label>
                            <textarea
                              rows={3}
                              data-testid="viral-notes-input"
                              value={viralNotesDraft}
                              onChange={(e) => setViralNotesDraft(e.target.value)}
                              placeholder="Paste the opening lines, script, or explain why viewers saved/commented/shared..."
                              className="w-full bg-[#080D11] border border-[#24343E] focus:border-[#F28C28] rounded-lg px-3 py-2 text-xs text-white placeholder-[#556975] outline-none resize-none"
                            />
                          </div>

                          <div className="flex flex-wrap items-center justify-between gap-2">
                            <button
                              type="button"
                              data-testid="viral-add-entry-btn"
                              onClick={() => addViralVideoEntry()}
                              disabled={viralVideos.length >= 4}
                              className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-[#16222A] hover:bg-[#1E2E38] border border-[#263844] text-xs font-medium text-[#E6EEF2] disabled:opacity-40 transition-colors"
                            >
                              <Plus className="w-3.5 h-3.5" />
                              Add Top Video ({viralVideos.length}/4)
                            </button>

                            <button
                              type="button"
                              data-testid="viral-analyze-ai-btn"
                              onClick={handleAnalyzeViralWinners}
                              disabled={isAnalyzingViral}
                              className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-[#F28C28]/15 hover:bg-[#F28C28]/25 border border-[#F28C28]/50 text-xs font-semibold text-[#FFD3A8] disabled:opacity-50 transition-colors"
                            >
                              {isAnalyzingViral ? (
                                <Loader2 className="w-3.5 h-3.5 animate-spin" />
                              ) : (
                                <Sparkles className="w-3.5 h-3.5" />
                              )}
                              {isAnalyzingViral ? 'Analyzing Winners...' : 'Extract Viral Patterns with AI'}
                            </button>
                          </div>

                          {viralAnalyzeError && (
                            <p className="text-xs text-amber-300">{viralAnalyzeError}</p>
                          )}

                          {viralVideos.length > 0 && (
                            <div className="space-y-2 pt-2 border-t border-[#18242C]">
                              <p className="text-[11px] font-mono uppercase tracking-wider text-[#7D919E]">
                                Added Winners ({viralVideos.length})
                              </p>
                              {viralVideos.map((v) => (
                                <div
                                  key={v.id}
                                  className="flex items-start justify-between gap-3 rounded-lg bg-[#090F13] border border-[#1B2831] px-3 py-2.5 text-xs"
                                >
                                  <div className="min-w-0 space-y-0.5">
                                    <div className="font-semibold text-white truncate">{v.title}</div>
                                    <div className="text-[11px] text-[#8DA2AF] flex flex-wrap gap-2">
                                      {v.viewsLabel && <span className="text-[#F28C28]">{v.viewsLabel}</span>}
                                      {v.format && <span>· {v.format}</span>}
                                    </div>
                                    {v.scriptOrNotes && (
                                      <p className="text-[11px] text-[#7D919E] line-clamp-2">
                                        {v.scriptOrNotes}
                                      </p>
                                    )}
                                  </div>
                                  <button
                                    type="button"
                                    onClick={() => removeViralVideoEntry(v.id)}
                                    aria-label={`Remove ${v.title}`}
                                    className="text-[#7D919E] hover:text-rose-400 p-1 shrink-0"
                                  >
                                    <Trash2 className="w-3.5 h-3.5" />
                                  </button>
                                </div>
                              ))}
                            </div>
                          )}

                          {viralInsights && (
                            <div
                              data-testid="viral-insights-preview"
                              className="rounded-xl bg-[#091318] border border-[#2DD4BF]/35 p-4 space-y-2.5"
                            >
                              <div className="flex items-center gap-2 text-xs font-semibold text-[#2DD4BF]">
                                <CheckCircle2 className="w-4 h-4 shrink-0" />
                                Extracted Proven Viral DNA (saved into your AI profile)
                              </div>
                              <p className="text-xs text-[#D6E3EB] leading-relaxed">
                                {viralInsights.summary}
                              </p>
                              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 pt-1 text-[11px]">
                                {viralInsights.provenHooks.length > 0 && (
                                  <div className="bg-[#0D171D] rounded-lg p-2.5 border border-[#1A2B35]">
                                    <div className="font-mono uppercase text-[#F28C28] mb-1">Proven Hooks</div>
                                    <ul className="space-y-1 text-[#C5D4DD]">
                                      {viralInsights.provenHooks.slice(0, 3).map((h, i) => (
                                        <li key={i}>• {h}</li>
                                      ))}
                                    </ul>
                                  </div>
                                )}
                                {viralInsights.audienceTriggers.length > 0 && (
                                  <div className="bg-[#0D171D] rounded-lg p-2.5 border border-[#1A2B35]">
                                    <div className="font-mono uppercase text-[#2DD4BF] mb-1">Audience Triggers</div>
                                    <ul className="space-y-1 text-[#C5D4DD]">
                                      {viralInsights.audienceTriggers.slice(0, 3).map((t, i) => (
                                        <li key={i}>• {t}</li>
                                      ))}
                                    </ul>
                                  </div>
                                )}
                              </div>
                            </div>
                          )}
                        </div>
                      )}
                    </div>
                  )}

                  {/* STEP 7: Current Bottleneck */}
                  {stepIndex === 6 && (
                    <div className="space-y-6">
                      <div className="space-y-2 max-w-2xl">
                        <p className="text-xs font-semibold uppercase tracking-[0.14em] text-[#F28C28]">
                          07 / Current #1 Bottleneck
                        </p>
                        <h1 className="text-2xl sm:text-3xl font-semibold tracking-tight text-white">
                          Where does your content lose momentum today?
                        </h1>
                        <p className="text-sm text-[#95AAB7] leading-relaxed">
                          We inject a dedicated guardrail into every backend AI route and prioritize your Today HQ roadmap around fixing this first.
                        </p>
                      </div>

                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                        {BOTTLENECK_OPTIONS.map((b) => {
                          const selected = currentBottleneck === b.id;
                          return (
                            <button
                              key={b.id}
                              type="button"
                              data-testid={`bottleneck-card-${b.id}`}
                              onClick={() => setCurrentBottleneck(b.id)}
                              className={`text-left p-4 rounded-xl border transition-colors ${
                                selected
                                  ? 'bg-[#161F25] border-[#F28C28] text-white'
                                  : 'bg-[#0D1418] border-[#1C2A32] text-[#C5D4DD] hover:border-[#2E424F]'
                              }`}
                            >
                              <div className="flex items-center justify-between gap-2 mb-1">
                                <span className="text-sm font-semibold">{b.label}</span>
                                {selected && <Check className="w-4 h-4 text-[#F28C28] shrink-0" />}
                              </div>
                              <p className="text-xs text-[#8DA2AF] leading-relaxed">
                                {b.description}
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
              <div className="inline-flex h-12 w-12 items-center justify-center rounded-xl bg-[#F28C28]/15 border border-[#F28C28]/40 text-[#F28C28] mx-auto">
                <Loader2 className="w-6 h-6 animate-spin" />
              </div>
              <h2 className="text-xl sm:text-2xl font-semibold text-white">
                Synthesizing your {resolvedNicheLabel} Growth Engine
              </h2>
              <p className="text-xs sm:text-sm text-[#8DA2AF]">
                Blending your niches, skill stack, brand voices, and viral patterns across Boards, Vault, Ideas, and YouTuMax AI Agent.
              </p>
            </div>

            <div className="w-full bg-[#0D1418] border border-[#1C2A32] rounded-xl p-5 space-y-3">
              {SYNTHESIS_STAGES.map((stageLabel, idx) => {
                const isComplete = idx < activeSynthesisStage;
                const isCurrent = idx === activeSynthesisStage;
                return (
                  <div
                    key={stageLabel}
                    className={`flex items-center gap-3 px-3 py-2.5 rounded-lg border transition-colors ${
                      isCurrent
                        ? 'bg-[#141F26] border-[#F28C28]/50 text-white'
                        : isComplete
                          ? 'bg-[#0A1116] border-[#1A2932] text-[#C5D4DD]'
                          : 'bg-transparent border-transparent text-[#556975]'
                    }`}
                  >
                    {isComplete ? (
                      <CheckCircle2 className="w-4 h-4 text-[#2DD4BF] shrink-0" />
                    ) : isCurrent ? (
                      <Loader2 className="w-4 h-4 text-[#F28C28] animate-spin shrink-0" />
                    ) : (
                      <div className="w-4 h-4 rounded-full border border-[#2A3B46] shrink-0" />
                    )}
                    <span className="text-xs font-medium">{stageLabel}</span>
                  </div>
                );
              })}

              {submittedLinksForDisplay.length > 0 && (
                <div className="pt-3 border-t border-[#18242C] space-y-1.5">
                  <p className="text-[11px] uppercase tracking-wider text-[#7D919E]">
                    Inspecting connected links
                  </p>
                  {submittedLinksForDisplay.map((link) => (
                    <div key={link} className="text-xs text-[#9EB2BE] truncate">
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
              <p className="text-xs font-semibold uppercase tracking-[0.14em] text-[#2DD4BF]">
                Calibration Complete · Unified Strategic Profile
              </p>
              <h1 className="text-2xl sm:text-3xl font-semibold tracking-tight text-white">
                Your {synthesizedProfile.aiContext.nicheLabel} OS is ready
              </h1>
              <p className="text-sm text-[#95AAB7]">
                {synthesizedProfile.aiContext.creatorHandle}
                {synthesizedProfile.occupationsSkills && synthesizedProfile.occupationsSkills.length > 0
                  ? ` · ${synthesizedProfile.occupationsSkills.join(' + ')}`
                  : ''}
                {' · '}
                {synthesizedProfile.aiContext.businessTypeLabel}
                {' · Focus: '}
                {synthesizedProfile.aiContext.bottleneckLabel}
              </p>
              {synthesisNotice && (
                <p className="text-xs text-[#F28C28]">{synthesisNotice}</p>
              )}
            </div>

            {/* Unified Strategic Synthesis Banner */}
            {synthesizedProfile.aiContext.strategicBlendNarrative && (
              <div className="bg-[#0F1920] border border-[#2DD4BF]/30 rounded-xl p-4 sm:p-5 space-y-1.5">
                <p className="text-[11px] font-semibold uppercase tracking-wider text-[#2DD4BF]">
                  Strategic Synthesis
                </p>
                <p className="text-xs sm:text-sm text-[#E9F2F5] leading-relaxed">
                  {synthesizedProfile.aiContext.strategicBlendNarrative}
                </p>
              </div>
            )}

            {/* 4-Quadrant Growth Brief Grid */}
            <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
              <div className="bg-[#0D1418] border border-[#1C2A32] rounded-xl p-4 space-y-1.5">
                <p className="text-[11px] font-semibold uppercase tracking-wider text-[#F28C28]">
                  Positioning
                </p>
                <p className="text-xs sm:text-sm text-[#E2ECEF] leading-relaxed">
                  {synthesizedProfile.aiContext.positioningStatement}
                </p>
              </div>
              <div className="bg-[#0D1418] border border-[#1C2A32] rounded-xl p-4 space-y-1.5">
                <p className="text-[11px] font-semibold uppercase tracking-wider text-[#2DD4BF]">
                  Voice DNA
                </p>
                <p className="text-xs sm:text-sm text-[#E2ECEF] leading-relaxed">
                  {synthesizedProfile.aiContext.voiceDnaSummary}
                </p>
              </div>
              <div className="bg-[#0D1418] border border-[#1C2A32] rounded-xl p-4 space-y-1.5">
                <p className="text-[11px] font-semibold uppercase tracking-wider text-[#C5D4DD]">
                  Retention Rule ({synthesizedProfile.aiContext.bottleneckLabel})
                </p>
                <p className="text-xs sm:text-sm text-[#D6E3EB] leading-relaxed">
                  {synthesizedProfile.aiContext.retentionRule}
                </p>
              </div>
              <div className="bg-[#0D1418] border border-[#1C2A32] rounded-xl p-4 space-y-1.5">
                <p className="text-[11px] font-semibold uppercase tracking-wider text-[#C5D4DD]">
                  CTA Playbook ({synthesizedProfile.aiContext.primaryGoalLabel})
                </p>
                <p className="text-xs sm:text-sm text-[#D6E3EB] leading-relaxed">
                  {synthesizedProfile.aiContext.ctaPlaybook}
                </p>
              </div>
            </div>

            {/* Viral Winner DNA Summary if provided */}
            {synthesizedProfile.viralVideoInsights && (
              <div className="bg-[#0D1418] border border-[#F28C28]/30 rounded-xl p-4 space-y-2">
                <div className="flex items-center gap-2 text-xs font-semibold uppercase tracking-wider text-[#F28C28]">
                  <Flame className="w-3.5 h-3.5" />
                  Proven Viral Video DNA Active Across Your Workspace
                </div>
                <p className="text-xs text-[#D6E3EB] leading-relaxed">
                  {synthesizedProfile.viralVideoInsights.repeatableFormula ||
                    synthesizedProfile.viralVideoInsights.summary}
                </p>
              </div>
            )}

            {/* 3 Niche-Tailored Viral Hook Angles */}
            <div className="bg-[#0D1418] border border-[#1C2A32] rounded-xl p-5 space-y-3">
              <div className="flex items-center justify-between gap-2">
                <p className="text-xs font-semibold uppercase tracking-wider text-[#F28C28]">
                  3 Tailored Viral Hook Angles Seeded Into Your Workspace
                </p>
                <span className="text-[11px] text-[#7D919E] tabular-nums">
                  {synthesizedProfile.aiContext.viralHookAngles.length} ready to script
                </span>
              </div>
              <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
                {synthesizedProfile.aiContext.viralHookAngles.map((angle, idx) => (
                  <div
                    key={angle.id || idx}
                    className="bg-[#090F13] border border-[#1B2831] rounded-lg p-3.5 space-y-1.5"
                  >
                    <p className="text-[11px] font-semibold text-[#2DD4BF]">
                      0{idx + 1} · {angle.title}
                    </p>
                    <p className="text-xs font-medium text-white leading-snug">
                      “{angle.hookLine}”
                    </p>
                    <p className="text-[11px] text-[#8DA2AF] leading-relaxed">
                      Visual: {angle.visualIdea}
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
          className="shrink-0 w-full border-t border-white/[0.08] bg-[#090C11]/92 backdrop-blur-xl z-20 px-4 sm:px-6 pt-3.5 pb-[calc(0.875rem+env(safe-area-inset-bottom))]"
        >
          <div className="max-w-4xl mx-auto flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={handleBackStep}
                disabled={stepIndex === 0 || isCompleting}
                className="inline-flex items-center gap-1.5 px-4 py-2.5 rounded-xl border border-white/[0.1] bg-white/[0.03] text-xs font-medium text-[#C5D4DD] hover:bg-white/[0.07] disabled:opacity-35 disabled:cursor-not-allowed transition-colors cursor-pointer"
              >
                <ArrowLeft className="w-3.5 h-3.5" />
                Back
              </button>
              {!isRecalibrating && onSkip && (
                <button
                  type="button"
                  data-testid="onboarding-skip-footer-btn"
                  disabled={isCompleting}
                  onClick={() => void handleSkipForNow()}
                  className="inline-flex items-center gap-1.5 px-3.5 py-2.5 rounded-xl text-xs font-medium text-[#95AAB7] hover:text-white hover:bg-white/[0.05] transition-colors cursor-pointer disabled:opacity-50"
                >
                  <SkipForward className="w-3.5 h-3.5 text-[#2BB3C0]" aria-hidden="true" />
                  Skip calibration
                </button>
              )}
            </div>

            <button
              type="button"
              data-testid="onboarding-next-btn"
              disabled={isCompleting}
              onClick={handleNextStep}
              className="inline-flex items-center gap-2 px-5 py-2.5 rounded-xl bg-[#F28C28] hover:bg-[#F79B3E] text-[#080C0F] text-xs sm:text-sm font-semibold transition-colors cursor-pointer disabled:opacity-60"
            >
              {isCompleting ? (
                <>
                  <Loader2 className="w-4 h-4 animate-spin" />
                  Saving your Creator DNA...
                </>
              ) : stepIndex === activeStepLabels.length - 1 ? (
                <>
                  <Sparkles className="w-4 h-4" />
                  {isQuickStart ? 'Enter YouTuMax Workspace' : 'Synthesize My Growth Engine'}
                </>
              ) : (
                <>
                  Continue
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
          className="shrink-0 w-full border-t border-white/[0.08] bg-[#090C11]/92 backdrop-blur-xl z-20 px-4 sm:px-6 pt-3.5 pb-[calc(0.875rem+env(safe-area-inset-bottom))]"
        >
          <div className="max-w-4xl mx-auto flex flex-col sm:flex-row items-stretch sm:items-center justify-between gap-3">
            <button
              type="button"
              data-testid="onboarding-enter-direct-btn"
              disabled={isCompleting}
              onClick={() => void commitCompletion(synthesizedProfile, { launchTour: false })}
              className="inline-flex items-center justify-center gap-2 px-4 py-2.5 rounded-xl border border-white/[0.12] bg-white/[0.03] hover:bg-white/[0.08] text-xs sm:text-sm font-medium text-[#D6E3EB] transition-colors cursor-pointer disabled:opacity-60"
            >
              {isCompleting ? (
                <>
                  <Loader2 className="w-4 h-4 animate-spin" />
                  Saving Creator DNA...
                </>
              ) : (
                'Enter Workspace Directly'
              )}
            </button>
            <button
              type="button"
              data-testid="onboarding-start-tour-btn"
              disabled={isCompleting}
              onClick={() => void commitCompletion(synthesizedProfile, { launchTour: true })}
              className="inline-flex items-center justify-center gap-2 px-5 py-2.5 rounded-xl bg-[#F28C28] hover:bg-[#F79B3E] text-[#080C0F] text-xs sm:text-sm font-semibold transition-colors cursor-pointer disabled:opacity-60"
            >
              {isCompleting ? (
                <>
                  <Loader2 className="w-4 h-4 animate-spin" />
                  Saving Creator DNA...
                </>
              ) : (
                <>
                  <Compass className="w-4 h-4" />
                  Start 3-Min Interactive Tour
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
