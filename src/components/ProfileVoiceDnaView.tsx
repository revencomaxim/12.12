import React, { useEffect, useMemo, useRef, useState } from 'react';
import { ObsidianSelect } from './ObsidianSelect';
import { OverlayPortal } from './OverlayPortal';
import { WorkspaceUsageCard } from './WorkspaceUsageCard';
import { LAYER_CLASS } from '../utils/layerScale';
import type { AuthUser as User } from '../types/auth';
import {
  Activity,
  Bot,
  Brain,
  Calendar,
  Camera,
  Check,
  ChevronDown,
  ChevronUp,
  Compass,
  Copy,
  Edit3,
  Globe,
  HelpCircle,
  Inbox,
  Layers,
  Loader2,
  LogIn,
  LogOut,
  Mic,
  Palette,
  Plus,
  RefreshCw,
  Settings,
  Shield,
  Sparkles,
  Star,
  Trash2,
  UserCheck,
  X,
} from 'lucide-react';
import { aiFetch } from '../utils/aiClientUtils';
import { VoiceDnaSettingsTab } from './VoiceDnaSettingsTab';
import { CreatorVisualKitPreview } from './CreatorVisualKitPreview';
import { CreatorDnaQuickStartStrip } from './CreatorDnaQuickStartStrip';
import {
  applyCreatorDnaPreset,
  type CreatorDnaPresetId,
} from '../utils/creatorDnaPulseModel';
import { useLanguage, useRequireNamespace } from '../i18n/LanguageContext';
import { formatShortDate } from '../i18n/formatters';
import {
  getLocalizedContentLanguageLabel,
  getLocalizedNicheLabel,
} from '../i18n/nicheLabels';
import type { CreatorProfile } from '../utils/onboardingUtils';
import type { VoiceDnaProfile } from '../utils/voiceDnaUtils';
import type { CreatorMemoryStore } from '../utils/creatorMemoryUtils';
import type { BrandProfile } from '../types/aiBoard';
import { normalizeBrandIdentity, type BrandIdentityProfile } from '../utils/brandDnaUtils';
import { normalizeHandle } from '../utils/handleUtils';
import { CAROUSEL_FONT_COMBINATIONS } from '../utils/carouselPhotoUtils';
import {
  ACTIVE_PLATFORM_OPTIONS,
  CONTENT_OUTPUT_LANGUAGE_PRESETS,
  CREATOR_ON_CAMERA_PERSONA_OPTIONS,
  DEFAULT_CREATOR_PERSONALIZATION,
  EDITING_SOFTWARE_OPTIONS,
  GEAR_PRIMARY_FORMAT_OPTIONS,
  LIGHTING_STYLE_PRESETS,
  normalizeCreatorOnCameraPersona,
  WEEKDAY_CODES,
  type ActivePlatformId,
  type CoachingStyle,
  type CreatorPersonalization,
  type CreatorProfileCollection,
  type CreatorProfileRecord,
  type DefaultRuntimeSec,
  type DefaultStartPageId,
  type DmAutopilotMode,
  type GearPrimaryFormat,
  type HashtagStrategy,
  type IgListFormat,
  type SavedCtaItem,
  type SavedCtaType,
  type ScrimIntensity,
  type SpeakingPaceWpm,
  type VisualKitAspectRatio,
  type VisualKitSlideCount,
  type WeekdayCode,
} from '../types/creatorPersonalization';
import {
  DEFAULT_NICHE_ALLOCATION_MODE,
  DEFAULT_VIRAL_PATTERN_MODE,
  MAX_SECONDARY_NICHES,
  VIRAL_PATTERN_MODE_OPTIONS,
  computeNicheQuotas,
  normalizeNicheAllocationMode,
  sanitizeSecondaryNiches,
  type NicheAllocationMode,
  type UserNichePlaybookRow,
  type ViralPatternMode,
} from '../types/nicheLearning';
import {
  hydrateCreatorProfileRecord,
  normalizeWatermarkHandle,
  sanitizeTabooWords,
} from '../utils/creatorProfiles';
import {
  getClientContentArchetypeLabel,
  getClientEditingStyleLabel,
  getClientVideoFormatLabel,
  type BrainPreferenceCategory,
  type UpdatedBrainPreferencesPayload,
} from '../constants/brainPreferences';
import {
  DAILY_TIME_WINDOW_OPTIONS,
  SKILL_COMPETENCY_KEYS,
  getLocalizedCreatorArchetypeOptions,
  getLocalizedSkillCompetencyLabel,
  getLocalizedWeeklyShootStyleOptions,
  getVerbosityDisplayLabel,
  normalizeCreatorArchetype,
  normalizeDailyTimeWindowMin,
  normalizeSkillMasteryProfile,
  normalizeVerbosityOverride,
  normalizeWeeklyShootStyle,
  resolveEffectiveVerbosity,
  type VerbosityOverrideMode,
} from '../utils/creatorMasteryProfile';

type DnaPersonalizationSubTab =
  | 'identity-voice'
  | 'gear-format'
  | 'visual-kit'
  | 'channels-rhythm'
  | 'ai-workspace';

const SUB_PILL_TABS: readonly {
  id: DnaPersonalizationSubTab;
  labelKey: string;
  icon: React.ComponentType<{ className?: string }>;
}[] = [
  { id: 'identity-voice', labelKey: 'settings:profileDna.subTabs.identity-voice', icon: UserCheck },
  { id: 'gear-format', labelKey: 'settings:profileDna.subTabs.gear-format', icon: Camera },
  { id: 'visual-kit', labelKey: 'settings:profileDna.subTabs.visual-kit', icon: Palette },
  { id: 'channels-rhythm', labelKey: 'settings:profileDna.subTabs.channels-rhythm', icon: Calendar },
  { id: 'ai-workspace', labelKey: 'settings:profileDna.subTabs.ai-workspace', icon: Bot },
];

const QUICK_TABOO_SUGGESTIONS = [
  'game-changer',
  'unlock',
  'crush it',
  'secret hack',
  'delve',
  'mind-blowing',
  'skyrocket',
];

const CTA_TYPE_LABEL_KEYS: Record<SavedCtaType, string> = {
  dm_keyword: 'settings:profileDna.savedCtas.types.dm_keyword',
  link: 'settings:profileDna.savedCtas.types.link',
  newsletter: 'settings:profileDna.savedCtas.types.newsletter',
  follow: 'settings:profileDna.savedCtas.types.follow',
  custom: 'settings:profileDna.savedCtas.types.custom',
};

interface ProfileVoiceDnaViewProps {
  user: User | null;
  isGuestSession: boolean;
  isSigningIn: boolean;
  scriptsCount?: number;
  guestRemainingMs?: number | null;
  onSignIn: () => Promise<void>;
  onSignOut: () => Promise<void>;
  onExitGuest: () => Promise<void> | void;
  creatorProfile: CreatorProfile | null;
  activeBrand?: BrandProfile | null;
  onSaveBrandIdentity?: (identity: BrandIdentityProfile) => Promise<void> | void;
  personalHelperName?: string;
  onChangePersonalHelperName?: (nextName: string) => void;
  voiceDna: VoiceDnaProfile | null;
  onUpdateVoiceDna: (next: VoiceDnaProfile | null) => void;
  creatorMemory: CreatorMemoryStore | null;
  onUpdateCreatorMemory: (next: CreatorMemoryStore) => void;
  onReanalyzeRadarProfile?: () => Promise<{
    nicheLabel: string;
    interestTags: string[];
    source: string;
    count: number;
    radarStatus: string;
  }>;
  onRecalibrateProfile: () => void;
  onRerunBrandAutoDetect?: () => void;
  onOpenFullSettings: () => void;
  onStartTour: () => void;
  onOpenDmInbox: () => void;
  onOpenChannelPulse?: () => void;
  onOpenScriptStudio?: () => void;
  profileCollection?: CreatorProfileCollection;
  activeProfileRecord?: CreatorProfileRecord | null;
  onSaveProfileRecord?: (record: CreatorProfileRecord) => Promise<void>;
  onSwitchProfile?: (profileId: string) => Promise<void>;
  onCreateProfile?: (name: string, niche?: string, instagramHandle?: string) => Promise<void>;
  onDuplicateProfile?: (profileId: string) => Promise<void>;
  onRenameProfile?: (profileId: string, nextName: string) => Promise<void>;
  onDeleteProfile?: (profileId: string) => Promise<void>;
  canViewSystemStatus?: boolean;
  onOpenSystemStatus?: () => void;
  advancedMode?: boolean;
  onToggleAdvancedMode?: (next: boolean) => void;
  onApplyBrainPreferencesUpdate?: (
    profileId: string,
    updated: UpdatedBrainPreferencesPayload
  ) => void;
}

export const ProfileVoiceDnaView: React.FC<ProfileVoiceDnaViewProps> = ({
  user,
  isGuestSession,
  isSigningIn,
  scriptsCount = 0,
  guestRemainingMs = null,
  onSignIn,
  onSignOut,
  onExitGuest,
  creatorProfile,
  activeBrand = null,
  onSaveBrandIdentity,
  personalHelperName = 'AI Helper',
  onChangePersonalHelperName,
  voiceDna,
  onUpdateVoiceDna,
  creatorMemory,
  onUpdateCreatorMemory,
  onReanalyzeRadarProfile,
  onRecalibrateProfile,
  onRerunBrandAutoDetect,
  onOpenFullSettings,
  onStartTour,
  onOpenDmInbox,
  onOpenChannelPulse,
  onOpenScriptStudio,
  profileCollection,
  activeProfileRecord,
  onSaveProfileRecord,
  onSwitchProfile,
  onCreateProfile,
  onDuplicateProfile,
  onRenameProfile,
  onDeleteProfile,
  canViewSystemStatus = false,
  onOpenSystemStatus,
  advancedMode = false,
  onToggleAdvancedMode,
  onApplyBrainPreferencesUpdate,
}) => {
  useRequireNamespace('settings');
  const { language, setLanguage, supportedLanguages, t } = useLanguage();
  const [activeSubTab, setActiveSubTab] =
    useState<DnaPersonalizationSubTab>('identity-voice');

  const resolvedRecord: CreatorProfileRecord = useMemo(() => {
    if (activeProfileRecord) return activeProfileRecord;
    return hydrateCreatorProfileRecord(
      {
        id: 'profile-primary',
        brandIdentity: normalizeBrandIdentity(
          creatorProfile?.brandIdentity,
          creatorProfile,
          activeBrand
        ),
        personalHelperName,
        voiceDna,
        creatorMemory,
      },
      1,
      { creatorProfile, activeBrand }
    );
  }, [activeProfileRecord, creatorProfile, activeBrand, personalHelperName, voiceDna, creatorMemory]);

  const [draft, setDraft] = useState<CreatorProfileRecord>(resolvedRecord);
  const [isDirty, setIsDirty] = useState(false);
  const [isSaving, setIsSaving] = useState(false);
  const [savedNotice, setSavedNotice] = useState<string | null>(null);
  const [saveError, setSaveError] = useState<string | null>(null);

  const [secondaryNicheInput, setSecondaryNicheInput] = useState('');

  // Sync draft when active profile switches or external hydration finishes without pending edits
  useEffect(() => {
    setDraft(resolvedRecord);
    setSecondaryNicheInput('');
    setIsDirty(false);
    setSaveError(null);
  }, [resolvedRecord.id, resolvedRecord.updatedAt]);

  // Read-only Learned Niche Playbook loader (strictly isolated from draft / form dirty state)
  type PlaybookCardStatus = 'active' | 'learning' | 'empty';
  type PlaybookSectionKey = 'formats' | 'hooks' | 'retention' | 'cta' | 'anti';
  interface ActiveLearningJobSummary {
    status: string;
    nicheLabel: string;
    completedVideos: number;
    targetVideos: number;
    updatedAt: string | null;
  }
  const [learnedPlaybookStatus, setLearnedPlaybookStatus] = useState<PlaybookCardStatus>('empty');
  const [learnedPlaybook, setLearnedPlaybook] = useState<UserNichePlaybookRow | null>(null);
  const [learnedActiveJob, setLearnedActiveJob] = useState<ActiveLearningJobSummary | null>(null);
  const [learnedPersonalWinnersCount, setLearnedPersonalWinnersCount] = useState(0);
  const [isLoadingPlaybook, setIsLoadingPlaybook] = useState(false);
  const [playbookReloadTick, setPlaybookReloadTick] = useState(0);
  const manualPlaybookRefreshRef = useRef(false);
  const [playbookCollapsed, setPlaybookCollapsed] = useState(true);
  const [activePlaybookTab, setActivePlaybookTab] = useState<PlaybookSectionKey>('formats');

  const activePlaybookProfileId = resolvedRecord.id;
  const isSignedInForPlaybook = Boolean(user?.uid && !isGuestSession);

  useEffect(() => {
    setLearnedPlaybook(null);
    setLearnedActiveJob(null);
    setLearnedPersonalWinnersCount(0);
    setLearnedPlaybookStatus('empty');

    if (!isSignedInForPlaybook || !activePlaybookProfileId) {
      setIsLoadingPlaybook(false);
      return;
    }

    const controller = new AbortController();
    setIsLoadingPlaybook(true);
    const shouldForceRefresh = manualPlaybookRefreshRef.current;
    manualPlaybookRefreshRef.current = false;

    void (async () => {
      try {
        const resp = await aiFetch(
          `/api/creator-brain/playbook?profileId=${encodeURIComponent(activePlaybookProfileId)}${
            shouldForceRefresh ? '&refresh=1' : ''
          }`,
          { signal: controller.signal }
        );
        if (controller.signal.aborted) return;
        if (!resp.ok) {
          setLearnedPlaybook(null);
          setLearnedActiveJob(null);
          setLearnedPersonalWinnersCount(0);
          setLearnedPlaybookStatus('empty');
          return;
        }
        const data = (await resp.json()) as {
          ok?: boolean;
          status?: PlaybookCardStatus;
          playbook?: UserNichePlaybookRow | null;
          activeJob?: ActiveLearningJobSummary | null;
          personalWinnersCount?: number;
        };
        if (controller.signal.aborted) return;
        const nextStatus: PlaybookCardStatus =
          data.status === 'active' || data.status === 'learning' ? data.status : 'empty';
        setLearnedPlaybookStatus(nextStatus);
        setLearnedPlaybook(data.playbook ?? null);
        setLearnedActiveJob(data.activeJob ?? null);
        setLearnedPersonalWinnersCount(
          typeof data.personalWinnersCount === 'number' && Number.isFinite(data.personalWinnersCount)
            ? Math.max(0, data.personalWinnersCount)
            : 0
        );
      } catch {
        if (!controller.signal.aborted) {
          setLearnedPlaybook(null);
          setLearnedActiveJob(null);
          setLearnedPersonalWinnersCount(0);
          setLearnedPlaybookStatus('empty');
        }
      } finally {
        if (!controller.signal.aborted) {
          setIsLoadingPlaybook(false);
        }
      }
    })();

    return () => {
      controller.abort();
    };
  }, [activePlaybookProfileId, isSignedInForPlaybook, user?.uid, playbookReloadTick]);

  // Multi-profile modals/inline drawers
  const [newProfileModalOpen, setNewProfileModalOpen] = useState(false);
  const [newProfileName, setNewProfileName] = useState('');
  const [newProfileNiche, setNewProfileNiche] = useState('');
  const [newProfileHandle, setNewProfileHandle] = useState('');
  const createProfileBtnRef = useRef<HTMLButtonElement | null>(null);
  const [isRenamingProfile, setIsRenamingProfile] = useState(false);
  const [renameDraft, setRenameDraft] = useState('');
  const [confirmDeleteOpen, setConfirmDeleteOpen] = useState(false);

  const closeNewProfileModal = () => {
    setNewProfileModalOpen(false);
    if (typeof window !== 'undefined') {
      window.requestAnimationFrame(() => createProfileBtnRef.current?.focus());
    }
  };

  useEffect(() => {
    if (!newProfileModalOpen || typeof window === 'undefined') return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        e.stopPropagation();
        closeNewProfileModal();
      }
    };
    window.addEventListener('keydown', onKeyDown, true);
    return () => window.removeEventListener('keydown', onKeyDown, true);
  }, [newProfileModalOpen]);

  // Sub-control inputs
  const [tabooInput, setTabooInput] = useState('');
  const [customOutputLang, setCustomOutputLang] = useState('');
  const [ctaLabelInput, setCtaLabelInput] = useState('');
  const [ctaTextInput, setCtaTextInput] = useState('');
  const [ctaTypeInput, setCtaTypeInput] = useState<SavedCtaType>('dm_keyword');
  const [editingCtaId, setEditingCtaId] = useState<string | null>(null);
  const [customLightingInput, setCustomLightingInput] = useState('');
  const [platformGuardNote, setPlatformGuardNote] = useState<string | null>(null);
  const [reanalyzing, setReanalyzing] = useState(false);
  const [reanalyzeNote, setReanalyzeNote] = useState<string | null>(null);

  const profilesList = profileCollection?.profiles || [resolvedRecord];
  const canDeleteProfile = profilesList.length > 1;

  const updateDraft = (updater: (prev: CreatorProfileRecord) => CreatorProfileRecord) => {
    setDraft((prev) => updater(prev));
    setIsDirty(true);
    setSavedNotice(null);
    setSaveError(null);
  };

  const updatePersonalization = <K extends keyof CreatorPersonalization>(
    block: K,
    patch: Partial<CreatorPersonalization[K]>
  ) => {
    updateDraft((prev) => ({
      ...prev,
      personalization: {
        ...prev.personalization,
        [block]: {
          ...prev.personalization[block],
          ...patch,
        },
      },
    }));
  };

  const handleSaveAll = async (e?: React.FormEvent) => {
    if (e) e.preventDefault();
    if (isSaving) return;
    setIsSaving(true);
    setSaveError(null);
    try {
      const normalizedWatermark = normalizeWatermarkHandle(
        draft.personalization.visualKit.watermarkHandle
      );
      const normalizedIgHandle = normalizeHandle(draft.instagramHandle);
      const normalizedPrimaryNiche = draft.niche.trim();
      const normalizedSecondaryNiches = sanitizeSecondaryNiches(
        draft.secondaryNiches,
        normalizedPrimaryNiche,
        MAX_SECONDARY_NICHES
      );
      const normalizedAllocationMode: NicheAllocationMode = normalizeNicheAllocationMode(
        draft.nicheAllocationMode
      );
      const cleanRecord: CreatorProfileRecord = {
        ...draft,
        name:
          draft.name.trim() ||
          draft.brandIdentity.brandName.trim() ||
          t('settings:profileDna.defaultMainProfileName'),
        instagramHandle: normalizedIgHandle,
        niche: normalizedPrimaryNiche,
        secondaryNiches: normalizedSecondaryNiches,
        nicheAllocationMode: normalizedAllocationMode,
        brandIdentity: normalizeBrandIdentity(draft.brandIdentity, creatorProfile, activeBrand),
        personalization: {
          ...draft.personalization,
          visualKit: {
            ...draft.personalization.visualKit,
            watermarkHandle: normalizedWatermark,
          },
        },
        updatedAt: new Date().toISOString(),
      };
      if (onSaveProfileRecord) {
        await onSaveProfileRecord(cleanRecord);
      } else if (onSaveBrandIdentity) {
        if (onChangePersonalHelperName && cleanRecord.personalHelperName !== personalHelperName) {
          onChangePersonalHelperName(cleanRecord.personalHelperName);
        }
        await onSaveBrandIdentity(cleanRecord.brandIdentity);
      }
      setDraft(cleanRecord);
      setIsDirty(false);
      setSavedNotice(t('settings:profileDna.savedBadge'));
      window.setTimeout(() => setSavedNotice(null), 3500);
    } catch (err) {
      setSaveError(
        err instanceof Error ? err.message : t('settings:profileDna.saveErrorFallback')
      );
    } finally {
      setIsSaving(false);
    }
  };

  const handleCreateNewProfile = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!onCreateProfile || !newProfileName.trim()) return;
    await onCreateProfile(
      newProfileName.trim(),
      newProfileNiche.trim(),
      normalizeHandle(newProfileHandle.trim())
    );
    setNewProfileName('');
    setNewProfileNiche('');
    setNewProfileHandle('');
    setNewProfileModalOpen(false);
  };

  const handleSubmitRename = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!onRenameProfile || !renameDraft.trim()) return;
    await onRenameProfile(draft.id, renameDraft.trim());
    setIsRenamingProfile(false);
  };

  const handleAddTabooWord = (rawWord?: string) => {
    const candidate = (rawWord ?? tabooInput).trim();
    if (!candidate) return;
    const next = sanitizeTabooWords([
      ...draft.personalization.identityVoice.tabooWords,
      candidate,
    ]);
    updatePersonalization('identityVoice', { tabooWords: next });
    if (!rawWord) setTabooInput('');
  };

  const [removingPreferenceKey, setRemovingPreferenceKey] = useState<string | null>(null);

  const handleRemoveLearnedPreference = async (
    category: BrainPreferenceCategory,
    value: string
  ) => {
    const key = `${category}:${value}`;
    if (removingPreferenceKey === key) return;
    setRemovingPreferenceKey(key);

    const curAiWs = draft.personalization.aiWorkspace;
    const curFormats = curAiWs.dislikedFormats || draft.dislikedFormats || [];
    const curStyles = curAiWs.dislikedStyles || draft.dislikedStyles || [];
    const curArchetypes = curAiWs.dislikedArchetypes || draft.dislikedArchetypes || [];
    const curTaboo = draft.personalization.identityVoice.tabooWords || [];

    const nextFormats =
      category === 'disliked_format' ? curFormats.filter((f) => f !== value) : curFormats;
    const nextStyles =
      category === 'disliked_style' ? curStyles.filter((s) => s !== value) : curStyles;
    const nextArchetypes =
      category === 'disliked_archetype' ? curArchetypes.filter((a) => a !== value) : curArchetypes;
    const nextTaboo =
      category === 'taboo_word'
        ? curTaboo.filter((w) => w.toLowerCase() !== value.toLowerCase())
        : curTaboo;

    // Optimistic local draft update
    setDraft((prev) => ({
      ...prev,
      dislikedFormats: nextFormats,
      dislikedStyles: nextStyles,
      dislikedArchetypes: nextArchetypes,
      personalization: {
        ...prev.personalization,
        identityVoice: {
          ...prev.personalization.identityVoice,
          tabooWords: nextTaboo,
        },
        aiWorkspace: {
          ...prev.personalization.aiWorkspace,
          dislikedFormats: nextFormats,
          dislikedStyles: nextStyles,
          dislikedArchetypes: nextArchetypes,
        },
      },
    }));

    try {
      const resp = await aiFetch('/api/creator-brain/preferences/remove', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          profileId: draft.id,
          category,
          value,
          clientBaseline: {
            tabooWords: curTaboo,
            dislikedFormats: curFormats,
            dislikedStyles: curStyles,
            dislikedArchetypes: curArchetypes,
            creatorMemory: creatorMemory || undefined,
          },
        }),
      });
      const data = (await resp.json()) as {
        ok?: boolean;
        updatedPreferences?: UpdatedBrainPreferencesPayload;
      };
      if (resp.ok && data.ok && data.updatedPreferences) {
        onApplyBrainPreferencesUpdate?.(draft.id, data.updatedPreferences);
      } else {
        onApplyBrainPreferencesUpdate?.(draft.id, {
          tabooWords: nextTaboo,
          dislikedFormats: nextFormats,
          dislikedStyles: nextStyles,
          dislikedArchetypes: nextArchetypes,
          creatorMemoryRules: [],
          creatorMemory: creatorMemory || undefined,
        });
      }
    } catch {
      onApplyBrainPreferencesUpdate?.(draft.id, {
        tabooWords: nextTaboo,
        dislikedFormats: nextFormats,
        dislikedStyles: nextStyles,
        dislikedArchetypes: nextArchetypes,
        creatorMemoryRules: [],
        creatorMemory: creatorMemory || undefined,
      });
    } finally {
      setRemovingPreferenceKey(null);
    }
  };

  const handleRemoveTabooWord = (word: string) => {
    updatePersonalization('identityVoice', {
      tabooWords: draft.personalization.identityVoice.tabooWords.filter((w) => w !== word),
    });
  };

  const handleSaveCtaItem = () => {
    const label = ctaLabelInput.trim() || ctaTextInput.trim().slice(0, 30);
    const text = ctaTextInput.trim();
    if (!text) return;
    const existing = draft.personalization.identityVoice.savedCtas;
    let nextCtas: SavedCtaItem[];
    if (editingCtaId) {
      nextCtas = existing.map((c) =>
        c.id === editingCtaId ? { ...c, label, text, type: ctaTypeInput } : c
      );
      setEditingCtaId(null);
    } else {
      const created: SavedCtaItem = {
        id: `cta-${Date.now()}`,
        label,
        text,
        type: ctaTypeInput,
        ...(existing.length === 0 ? { isDefault: true } : {}),
      };
      nextCtas = [...existing, created];
    }
    updatePersonalization('identityVoice', { savedCtas: nextCtas });
    setCtaLabelInput('');
    setCtaTextInput('');
  };

  const handleSetDefaultCta = (id: string) => {
    const nextCtas = draft.personalization.identityVoice.savedCtas.map((c) => ({
      ...c,
      isDefault: c.id === id,
    }));
    updatePersonalization('identityVoice', { savedCtas: nextCtas });
  };

  const handleDeleteCta = (id: string) => {
    const filtered = draft.personalization.identityVoice.savedCtas.filter((c) => c.id !== id);
    if (filtered.length > 0 && !filtered.some((c) => c.isDefault)) {
      filtered[0] = { ...filtered[0], isDefault: true };
    }
    updatePersonalization('identityVoice', { savedCtas: filtered });
  };

  const handleTogglePlatform = (platformId: ActivePlatformId) => {
    const current = draft.personalization.channelsRhythm.activePlatforms;
    const exists = current.includes(platformId);
    if (exists && current.length <= 1) {
      setPlatformGuardNote(t('settings:profileDna.channelsRhythm.platformGuardNote'));
      window.setTimeout(() => setPlatformGuardNote(null), 2400);
      return;
    }
    setPlatformGuardNote(null);
    const next = exists
      ? current.filter((p) => p !== platformId)
      : [...current, platformId];
    updatePersonalization('channelsRhythm', { activePlatforms: next });
  };

  const handleToggleDmFormat = (fmt: GearPrimaryFormat) => {
    const current = draft.personalization.aiWorkspace.dmPreferredFormats;
    const exists = current.includes(fmt);
    if (exists && current.length <= 1) return;
    updatePersonalization('aiWorkspace', {
      dmPreferredFormats: exists
        ? current.filter((f) => f !== fmt)
        : [...current, fmt],
    });
  };

  const handleToggleFilmingDay = (day: WeekdayCode) => {
    const current = draft.personalization.channelsRhythm.preferredFilmingDays;
    updatePersonalization('channelsRhythm', {
      preferredFilmingDays: current.includes(day)
        ? current.filter((d) => d !== day)
        : [...current, day],
    });
  };

  const handleReanalyze = async () => {
    if (!onReanalyzeRadarProfile || reanalyzing) return;
    setReanalyzing(true);
    setReanalyzeNote(null);
    try {
      const res = await onReanalyzeRadarProfile();
      setReanalyzeNote(
        t('settings:profileDna.radarCalibration.reanalyzeSuccess', {
          niche: getLocalizedNicheLabel(res.nicheLabel, t),
          interests: res.interestTags.length,
          count: res.count,
        })
      );
    } catch (err) {
      setReanalyzeNote(
        err instanceof Error
          ? err.message
          : t('settings:profileDna.radarCalibration.reanalyzeFailed')
      );
    } finally {
      setReanalyzing(false);
    }
  };

  const rawActiveNiche =
    draft.niche ||
    creatorProfile?.radarProfile?.nicheLabel ||
    creatorProfile?.aiContext?.nicheLabel ||
    creatorProfile?.niche ||
    '';

  const activeNicheDisplay = rawActiveNiche
    ? getLocalizedNicheLabel(rawActiveNiche, t)
    : t('settings:profileDna.brandIdentity.notCalibratedYet');

  const interestTags: string[] =
    draft.radarProfile?.interestTags ||
    creatorProfile?.radarProfile?.interestTags ||
    creatorProfile?.aiContext?.selectedNiches ||
    [];

  const idVoice = draft.personalization.identityVoice;
  const gear = draft.personalization.gearFormat;
  const visualKit = draft.personalization.visualKit;
  const channels = draft.personalization.channelsRhythm;
  const aiWs = draft.personalization.aiWorkspace;

  const isPresetOutputLang = (
    CONTENT_OUTPUT_LANGUAGE_PRESETS as readonly string[]
  ).includes(idVoice.contentOutputLanguage);

  const isPresetLighting = (LIGHTING_STYLE_PRESETS as readonly string[]).includes(
    gear.lightingStyle
  );

  const mixTotal =
    channels.contentMix.attract +
    channels.contentMix.nurture +
    channels.contentMix.positioning;

  return (
    <main
      data-testid="profile-voice-dna-view"
      className="relative w-full max-w-[1180px] mx-auto px-4 sm:px-6 md:pl-36 md:pr-8 py-6 md:py-8 space-y-6"
    >
      {/* Subtle Obsidian localized accent halo behind main header */}
      <div className="pointer-events-none hidden md:flex fixed inset-x-0 top-12 justify-center overflow-hidden opacity-25 -z-10">
        <div className="h-44 w-[36rem] rounded-full bg-[radial-gradient(ellipse_at_center,rgba(124,58,237,0.16)_0%,transparent_72%)]" />
      </div>

      {/* Floating-Glass Header + Multi-Profile Switcher Bar */}
      <header className="rounded-2xl bg-[#111215] border border-white/[0.09] p-5 md:p-6 space-y-5">
        <div className="flex flex-col xl:flex-row xl:items-center justify-between gap-4">
          <div className="space-y-1.5 min-w-0 flex-1">
            <div className="inline-flex flex-wrap items-center gap-1.5 text-[11px] font-mono uppercase tracking-[0.12em] sm:tracking-[0.14em] text-[#8a8f98]">
              <Sparkles className="w-3.5 h-3.5 shrink-0 text-[#c4b5fd]" />
              <span>{t('settings:profileDna.eyebrow')}</span>
            </div>
            <h1 className="text-xl sm:text-2xl font-semibold tracking-tight text-[#f7f8f8] truncate">
              {draft.name || t('settings:profileDna.defaultProfileName')}
            </h1>
            <p className="text-xs sm:text-[13px] text-[#8a8f98] max-w-2xl leading-relaxed">
              {t('settings:profileDna.headerSubtitle')}
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={onOpenDmInbox}
              className="inline-flex items-center justify-center gap-1.5 min-h-[44px] md:min-h-0 px-3.5 py-2 rounded-full bg-[#191a1f] border border-white/[0.09] hover:border-white/[0.16] text-xs font-medium text-[#d0d6e0] hover:text-[#f7f8f8] transition-colors cursor-pointer"
            >
              <Inbox className="w-3.5 h-3.5 text-[#8a8f98]" />
              <span>{t('settings:profileDna.dmInboxBtn')}</span>
            </button>
            <button
              type="button"
              onClick={onStartTour}
              className="inline-flex items-center justify-center gap-1.5 min-h-[44px] md:min-h-0 px-3.5 py-2 rounded-full bg-[#191a1f] border border-white/[0.09] hover:border-white/[0.16] text-xs font-medium text-[#d0d6e0] hover:text-[#f7f8f8] transition-colors cursor-pointer"
            >
              <HelpCircle className="w-3.5 h-3.5 text-[#8a8f98]" />
              <span>{t('settings:profileDna.replayTourBtn')}</span>
            </button>
            <button
              type="button"
              data-testid="profile-open-full-settings-btn"
              onClick={onOpenFullSettings}
              className="inline-flex items-center justify-center gap-1.5 min-h-[44px] md:min-h-0 px-3.5 py-2 rounded-full bg-[#191a1f] border border-white/[0.09] hover:border-white/[0.16] text-xs font-medium text-[#d0d6e0] hover:text-[#f7f8f8] transition-colors cursor-pointer"
            >
              <Settings className="w-3.5 h-3.5 text-[#8a8f98]" />
              <span>{t('settings:profileDna.studioSettingsBtn')}</span>
            </button>
            <button
              type="button"
              data-testid="save-brand-dna-btn"
              disabled={isSaving}
              onClick={() => void handleSaveAll()}
              className="inline-flex items-center justify-center gap-1.5 min-h-[44px] md:min-h-0 px-4 py-2 rounded-full bg-[#ffffff] hover:bg-[#e5e7eb] text-[#08090a] text-xs font-semibold active:scale-[0.98] disabled:opacity-60 transition-colors cursor-pointer"
            >
              {isSaving ? (
                <>
                  <Loader2 className="w-3.5 h-3.5 animate-spin" />
                  <span>{t('settings:profileDna.savingBtn')}</span>
                </>
              ) : (
                <>
                  {isDirty && (
                    <span
                      data-testid="profile-unsaved-dot"
                      className="w-2 h-2 rounded-full bg-[#7c3aed] animate-pulse"
                    />
                  )}
                  <Check className="w-3.5 h-3.5" />
                  <span>{savedNotice || t('settings:profileDna.saveProfileBtn')}</span>
                </>
              )}
            </button>
          </div>
        </div>

        {/* Multi-Profile Switcher & CRUD Pills */}
        <div className="pt-4 border-t border-white/[0.08] flex flex-wrap items-center justify-between gap-3">
          <div className="flex flex-wrap items-center gap-2 min-w-0">
            <span className="text-[11px] font-mono uppercase tracking-wider text-[#8a8f98] mr-1">
              {t('settings:profileDna.profilesLabel')}
            </span>
            {profilesList.map((profile) => {
              const isSelected = profile.id === draft.id;
              const showDistinctHandle =
                Boolean(profile.instagramHandle) &&
                profile.instagramHandle.trim().toLowerCase() !== profile.name.trim().toLowerCase();
              return (
                <button
                  key={profile.id}
                  type="button"
                  data-testid={`profile-switch-pill-${profile.id}`}
                  onClick={() => onSwitchProfile && void onSwitchProfile(profile.id)}
                  className={`inline-flex items-center gap-2 min-h-[44px] md:min-h-0 px-3.5 py-1.5 rounded-full text-xs font-medium transition-colors cursor-pointer ${
                    isSelected
                      ? 'bg-[#191a1f] border border-white/[0.2] text-[#f7f8f8]'
                      : 'bg-transparent border border-white/[0.09] text-[#8a8f98] hover:text-[#f7f8f8] hover:border-white/[0.16]'
                  }`}
                >
                  <span
                    className={`w-1.5 h-1.5 rounded-full ${
                      isSelected ? 'bg-[#22c55e]' : 'bg-[#8a8f98]/50'
                    }`}
                  />
                  <span className="truncate max-w-[140px]">{profile.name}</span>
                  {showDistinctHandle && (
                    <span className="text-[10px] font-mono text-[#64748B] hidden sm:inline">
                      {profile.instagramHandle}
                    </span>
                  )}
                </button>
              );
            })}
          </div>

          <div className="flex flex-wrap items-center gap-2 md:gap-1.5">
            {onCreateProfile && (
              <button
                ref={createProfileBtnRef}
                type="button"
                data-testid="profile-create-btn"
                onClick={() => setNewProfileModalOpen((v) => !v)}
                className="inline-flex items-center justify-center gap-1.5 min-h-[44px] md:min-h-0 px-3.5 md:px-3 py-1.5 rounded-full bg-cyan-500/12 border border-cyan-400/30 hover:border-cyan-400/60 text-xs md:text-[11px] font-medium text-cyan-200 cursor-pointer transition-colors"
              >
                <Plus className="w-3.5 h-3.5 md:w-3 md:h-3" />
                <span>{t('settings:profileDna.newProfileBtn')}</span>
              </button>
            )}
            {onDuplicateProfile && (
              <button
                type="button"
                data-testid="profile-duplicate-btn"
                onClick={() => void onDuplicateProfile(draft.id)}
                className="inline-flex items-center justify-center gap-1.5 min-h-[44px] md:min-h-0 px-3.5 md:px-3 py-1.5 rounded-full bg-white/[0.04] border border-white/[0.08] hover:border-white/[0.2] text-xs md:text-[11px] text-[#CBD5E1] cursor-pointer transition-colors"
              >
                <Copy className="w-3.5 h-3.5 md:w-3 md:h-3" />
                <span>{t('settings:profileDna.duplicateBtn')}</span>
              </button>
            )}
            {onRenameProfile && (
              <button
                type="button"
                data-testid="profile-rename-btn"
                onClick={() => {
                  setRenameDraft(draft.name);
                  setIsRenamingProfile((v) => !v);
                }}
                className="inline-flex items-center justify-center gap-1.5 min-h-[44px] md:min-h-0 px-3.5 md:px-3 py-1.5 rounded-full bg-white/[0.04] border border-white/[0.08] hover:border-white/[0.2] text-xs md:text-[11px] text-[#CBD5E1] cursor-pointer transition-colors"
              >
                <Edit3 className="w-3.5 h-3.5 md:w-3 md:h-3" />
                <span>{t('settings:profileDna.renameBtn')}</span>
              </button>
            )}
            {onDeleteProfile && canDeleteProfile && (
              <button
                type="button"
                data-testid="profile-delete-btn"
                onClick={() => setConfirmDeleteOpen((v) => !v)}
                className="inline-flex items-center justify-center gap-1.5 min-h-[44px] md:min-h-0 px-3.5 md:px-3 py-1.5 rounded-full bg-red-500/10 border border-red-500/25 hover:border-red-400/60 text-xs md:text-[11px] text-red-300 cursor-pointer transition-colors"
              >
                <Trash2 className="w-3.5 h-3.5 md:w-3 md:h-3" />
                <span>{t('settings:profileDna.deleteBtn')}</span>
              </button>
            )}
          </div>
        </div>

        {/* DNA Readiness Meter, Missing-Field Jumps & 1-Tap Quick-Start Presets */}
        <CreatorDnaQuickStartStrip
          record={draft}
          activeSubTab={activeSubTab}
          onSelectSubTab={(tab) => setActiveSubTab(tab)}
          onApplyPreset={(presetId: CreatorDnaPresetId, mode) => {
            updateDraft((prev) => applyCreatorDnaPreset(prev, presetId, mode));
          }}
          onOpenChannelPulse={onOpenChannelPulse}
          onOpenScriptStudio={onOpenScriptStudio}
        />

        {/* Portaled Accessible Create Profile Modal */}
        {newProfileModalOpen && (
          <OverlayPortal
            tier="MODAL_DIALOG"
            overlayId="profile-create-modal"
            onForceClose={closeNewProfileModal}
            lockScroll
          >
            <div
              className={`fixed inset-0 ${LAYER_CLASS.MODAL_DIALOG} flex items-center justify-center bg-black/75 p-4 backdrop-blur-sm`}
              onClick={closeNewProfileModal}
            >
              <div
                role="dialog"
                aria-modal="true"
                aria-label={t('settings:profileDna.createModal.dialogAria')}
                data-testid="profile-create-modal"
                onClick={(e) => e.stopPropagation()}
                className="w-full max-w-md rounded-2xl bg-[#0D1016] border border-cyan-400/35 p-5 shadow-2xl space-y-4"
              >
                <div className="flex items-center justify-between gap-3 border-b border-white/[0.08] pb-3">
                  <div>
                    <span className="font-mono text-[10px] uppercase tracking-widest text-cyan-300">
                      {t('settings:profileDna.createModal.eyebrow')}
                    </span>
                    <h3 className="text-sm font-semibold text-[#F8FAFC] mt-0.5">
                      {t('settings:profileDna.createModal.title')}
                    </h3>
                  </div>
                  <button
                    type="button"
                    aria-label={t('settings:profileDna.createModal.closeAria')}
                    onClick={closeNewProfileModal}
                    className="inline-flex items-center justify-center min-h-[38px] min-w-[38px] rounded-lg bg-white/[0.05] text-[#94A3B8] hover:text-white cursor-pointer"
                  >
                    <X className="w-4 h-4" />
                  </button>
                </div>

                <form
                  onSubmit={(e) => void handleCreateNewProfile(e)}
                  className="space-y-3"
                >
                  <label className="block space-y-1">
                    <span className="text-[11px] text-[#94A3B8]">{t('settings:profileDna.createModal.nameLabel')}</span>
                    <input
                      autoFocus
                      type="text"
                      required
                      value={newProfileName}
                      onChange={(e) => setNewProfileName(e.target.value)}
                      placeholder={t('settings:profileDna.createModal.namePlaceholder')}
                      className="w-full rounded-xl bg-[#11161F] border border-white/[0.1] px-3 py-2 text-xs text-[#F8FAFC] focus:border-cyan-400 focus:outline-none"
                    />
                  </label>
                  <label className="block space-y-1">
                    <span className="text-[11px] text-[#94A3B8]">{t('settings:profileDna.createModal.handleLabel')}</span>
                    <input
                      type="text"
                      value={newProfileHandle}
                      onChange={(e) => setNewProfileHandle(e.target.value)}
                      placeholder={t('settings:profileDna.createModal.handlePlaceholder')}
                      className="w-full rounded-xl bg-[#11161F] border border-white/[0.1] px-3 py-2 text-xs text-[#F8FAFC] focus:border-cyan-400 focus:outline-none"
                    />
                  </label>
                  <label className="block space-y-1">
                    <span className="text-[11px] text-[#94A3B8]">{t('settings:profileDna.createModal.nicheLabel')}</span>
                    <input
                      type="text"
                      value={newProfileNiche}
                      onChange={(e) => setNewProfileNiche(e.target.value)}
                      placeholder={t('settings:profileDna.createModal.nichePlaceholder')}
                      className="w-full rounded-xl bg-[#11161F] border border-white/[0.1] px-3 py-2 text-xs text-[#F8FAFC] focus:border-cyan-400 focus:outline-none"
                    />
                  </label>
                  <div className="flex items-center justify-end gap-2 pt-2 border-t border-white/[0.08]">
                    <button
                      type="button"
                      onClick={closeNewProfileModal}
                      className="px-3.5 py-2 rounded-xl border border-white/[0.08] text-xs text-[#94A3B8] hover:text-white cursor-pointer"
                    >
                      {t('settings:profileDna.createModal.cancelBtn')}
                    </button>
                    <button
                      type="submit"
                      className="px-4 py-2 rounded-xl bg-cyan-400 text-[#090B0E] text-xs font-semibold cursor-pointer hover:bg-cyan-300"
                    >
                      {t('settings:profileDna.createModal.createBtn')}
                    </button>
                  </div>
                </form>
              </div>
            </div>
          </OverlayPortal>
        )}

        {isRenamingProfile && (
          <form
            onSubmit={(e) => void handleSubmitRename(e)}
            className="rounded-2xl bg-[#090C11] border border-sky-400/30 p-3.5 flex flex-wrap items-center gap-2"
          >
            <input
              type="text"
              required
              value={renameDraft}
              onChange={(e) => setRenameDraft(e.target.value)}
              placeholder={t('settings:profileDna.renameForm.placeholder')}
              className="flex-1 min-w-[200px] rounded-xl bg-[#11161F] border border-white/[0.1] px-3 py-2 text-xs text-[#F8FAFC] focus:border-sky-400 focus:outline-none"
            />
            <button
              type="submit"
              className="px-4 py-2 rounded-xl bg-sky-500 text-[#090B0E] text-xs font-semibold cursor-pointer"
            >
              {t('settings:profileDna.renameForm.applyBtn')}
            </button>
            <button
              type="button"
              onClick={() => setIsRenamingProfile(false)}
              className="px-3 py-2 rounded-xl bg-white/[0.05] text-xs text-[#94A3B8] cursor-pointer"
            >
              {t('settings:profileDna.renameForm.cancelBtn')}
            </button>
          </form>
        )}

        {confirmDeleteOpen && canDeleteProfile && (
          <div className="rounded-2xl bg-red-500/10 border border-red-500/30 p-3.5 flex flex-wrap items-center justify-between gap-3">
            <span className="text-xs text-red-200">
              {t('settings:profileDna.deleteConfirm.promptBefore')}
              <strong>{draft.name}</strong>
              {t('settings:profileDna.deleteConfirm.promptAfter')}
            </span>
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => {
                  setConfirmDeleteOpen(false);
                  if (onDeleteProfile) void onDeleteProfile(draft.id);
                }}
                className="px-3.5 py-1.5 rounded-xl bg-red-500 text-white text-xs font-semibold cursor-pointer"
              >
                {t('settings:profileDna.deleteConfirm.confirmBtn')}
              </button>
              <button
                type="button"
                onClick={() => setConfirmDeleteOpen(false)}
                className="px-3.5 py-1.5 rounded-xl bg-white/[0.06] text-xs text-[#CBD5E1] cursor-pointer"
              >
                {t('settings:profileDna.deleteConfirm.cancelBtn')}
              </button>
            </div>
          </div>
        )}

        {saveError && (
          <div className="rounded-2xl bg-red-500/10 border border-red-500/30 px-4 py-2.5 text-xs text-red-200">
            {saveError}
          </div>
        )}
      </header>

      {/* 5 Floating Glass Sub-Pills Navigation */}
      <nav
        aria-label={t('settings:profileDna.subTabsAria')}
        className="flex justify-center"
      >
        <div className="inline-flex flex-wrap items-center justify-center gap-1.5 p-1.5 rounded-2xl md:rounded-full bg-[#111215] border border-white/[0.09]">
          {SUB_PILL_TABS.map((tab) => {
            const Icon = tab.icon;
            const active = activeSubTab === tab.id;
            return (
              <button
                key={tab.id}
                type="button"
                data-testid={`dna-subpill-${tab.id}`}
                onClick={() => setActiveSubTab(tab.id)}
                className={`inline-flex items-center gap-2 min-h-[44px] md:min-h-0 px-4 py-2 rounded-full text-xs font-medium transition-none cursor-pointer ${
                  active
                    ? 'bg-[#ffffff] text-[#08090a] font-semibold'
                    : 'text-[#8a8f98] hover:text-[#f7f8f8] hover:bg-white/[0.04]'
                }`}
              >
                <Icon className="w-3.5 h-3.5" />
                <span>{t(tab.labelKey)}</span>
              </button>
            );
          })}
        </div>
      </nav>

      {/* ============================================================
          TAB 1: IDENTITY & VOICE
          ============================================================ */}
      {activeSubTab === 'identity-voice' && (
        <div className="space-y-5">
          {/* Core Brand Identity + Output Language */}
          <section
            data-testid="profile-brand-identity-section"
            className="rounded-2xl bg-[#111215] border border-white/[0.09] p-5 md:p-6 space-y-5"
          >
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 pb-4 border-b border-white/[0.06]">
              <div className="flex items-center gap-2.5">
                <div className="w-8 h-8 rounded-2xl bg-sky-500/15 border border-sky-400/30 flex items-center justify-center">
                  <UserCheck className="w-4 h-4 text-sky-400" />
                </div>
                <div>
                  <h2 className="text-sm font-semibold text-[#F8FAFC]">
                    {t('settings:profileDna.brandIdentity.title')}
                  </h2>
                  <p className="text-xs text-[#94A3B8]">
                    {t('settings:profileDna.brandIdentity.subtitle')}
                  </p>
                </div>
              </div>
              {savedNotice && (
                <span
                  data-testid="brand-dna-saved-badge"
                  className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-emerald-500/15 border border-emerald-400/30 text-xs font-medium text-emerald-300"
                >
                  <Check className="w-3.5 h-3.5" />
                  {savedNotice}
                </span>
              )}
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              <label className="block space-y-1.5">
                <span className="text-[11px] font-mono uppercase tracking-wider text-[#94A3B8]">
                  {t('settings:profileDna.brandIdentity.brandNameLabel')}
                </span>
                <input
                  type="text"
                  data-testid="brand-dna-name-input"
                  value={draft.brandIdentity.brandName}
                  onChange={(e) =>
                    updateDraft((p) => ({
                      ...p,
                      name: e.target.value,
                      brandIdentity: { ...p.brandIdentity, brandName: e.target.value },
                    }))
                  }
                  placeholder={t('settings:profileDna.brandIdentity.brandNamePlaceholder')}
                  className="w-full rounded-2xl border border-white/[0.08] bg-[#191a1f] px-3.5 py-2.5 text-base sm:text-sm text-[#f7f8f8] placeholder:text-[#8a8f98] focus:border-[#7c3aed] focus:outline-none"
                />
              </label>

              <label className="block space-y-1.5">
                <span className="text-[11px] font-mono uppercase tracking-wider text-[#94A3B8]">
                  {t('settings:profileDna.brandIdentity.handleLabel')}
                </span>
                <input
                  type="text"
                  value={draft.instagramHandle}
                  onChange={(e) =>
                    updateDraft((p) => ({ ...p, instagramHandle: e.target.value }))
                  }
                  placeholder={t('settings:profileDna.brandIdentity.handlePlaceholder')}
                  className="w-full rounded-2xl border border-white/[0.08] bg-[#191a1f] px-3.5 py-2.5 text-base sm:text-sm text-[#f7f8f8] placeholder:text-[#8a8f98] focus:border-[#7c3aed] focus:outline-none"
                />
              </label>

              <label className="block space-y-1.5">
                <span className="text-[11px] font-mono uppercase tracking-wider text-[#94A3B8]">
                  {t('settings:profileDna.brandIdentity.targetAudienceLabel')}
                </span>
                <textarea
                  rows={2}
                  data-testid="brand-dna-audience-input"
                  value={draft.brandIdentity.targetAudience}
                  onChange={(e) =>
                    updateDraft((p) => ({
                      ...p,
                      brandIdentity: { ...p.brandIdentity, targetAudience: e.target.value },
                    }))
                  }
                  placeholder={t('settings:profileDna.brandIdentity.targetAudiencePlaceholder')}
                  className="w-full rounded-2xl border border-white/[0.08] bg-[#191a1f] px-3.5 py-2.5 text-base sm:text-sm text-[#f7f8f8] placeholder:text-[#8a8f98] focus:border-[#7c3aed] focus:outline-none resize-none"
                />
              </label>

              <label className="block space-y-1.5">
                <span className="text-[11px] font-mono uppercase tracking-wider text-[#94A3B8]">
                  {t('settings:profileDna.brandIdentity.primaryNicheLabel')}
                </span>
                <input
                  type="text"
                  data-testid="brand-dna-primary-niche-input"
                  value={draft.niche}
                  onChange={(e) => {
                    const nextPrimary = e.target.value;
                    updateDraft((p) => ({
                      ...p,
                      niche: nextPrimary,
                      secondaryNiches: sanitizeSecondaryNiches(
                        p.secondaryNiches,
                        nextPrimary,
                        MAX_SECONDARY_NICHES
                      ),
                    }));
                  }}
                  placeholder={t('settings:profileDna.brandIdentity.primaryNichePlaceholder')}
                  className="w-full rounded-2xl border border-white/[0.08] bg-[#191a1f] px-3.5 py-2.5 text-base sm:text-sm text-[#f7f8f8] placeholder:text-[#8a8f98] focus:border-[#7c3aed] focus:outline-none"
                />
              </label>

              {/* Optional On-Camera Persona Selector */}
              <div
                data-testid="creator-dna-persona-section"
                className="md:col-span-2 rounded-2xl border border-white/[0.08] bg-[#07090D] p-3.5 sm:p-4 space-y-2.5"
              >
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-2">
                    <span className="text-[11px] font-mono uppercase tracking-wider text-[#94A3B8]">
                      {t('settings:profileDna.brandIdentity.personaTitle')}
                    </span>
                    <span className="text-[10px] font-mono uppercase tracking-wider text-[#64748B]">
                      {t('settings:profileDna.brandIdentity.optionalTag')}
                    </span>
                  </div>
                  {normalizeCreatorOnCameraPersona(draft.personalization.identityVoice.creatorPersona) !== 'any' && (
                    <button
                      type="button"
                      data-testid="creator-dna-persona-clear-btn"
                      onClick={() =>
                        updateDraft((p) => ({
                          ...p,
                          personalization: {
                            ...p.personalization,
                            identityVoice: {
                              ...p.personalization.identityVoice,
                              creatorPersona: 'any',
                            },
                          },
                        }))
                      }
                      className="min-h-[44px] sm:min-h-[28px] px-2.5 text-xs sm:text-[11px] text-[#94A3B8] hover:text-[#F8FAFC] transition-colors cursor-pointer"
                    >
                      {t('settings:profileDna.brandIdentity.clearBtn')}
                    </button>
                  )}
                </div>
                <div
                  role="radiogroup"
                  aria-label={t('settings:profileDna.brandIdentity.personaTitle')}
                  className="flex flex-wrap items-center gap-2"
                >
                  {CREATOR_ON_CAMERA_PERSONA_OPTIONS.map((opt) => {
                    const activePersona = normalizeCreatorOnCameraPersona(
                      draft.personalization.identityVoice.creatorPersona
                    );
                    const isSelected = activePersona === opt.id;
                    return (
                      <button
                        key={opt.id}
                        type="button"
                        role="radio"
                        aria-checked={isSelected}
                        data-testid={`creator-dna-persona-pill-${opt.id}`}
                        onClick={() =>
                          updateDraft((p) => ({
                            ...p,
                            personalization: {
                              ...p.personalization,
                              identityVoice: {
                                ...p.personalization.identityVoice,
                                creatorPersona: opt.id,
                              },
                            },
                          }))
                        }
                        className={`min-h-[44px] sm:min-h-[36px] px-3.5 py-2 rounded-xl border text-xs font-medium transition-colors cursor-pointer ${
                          isSelected
                            ? 'bg-sky-500/15 border-sky-400/55 text-sky-200 font-semibold'
                            : 'bg-[#0E131B] border-white/[0.08] text-[#94A3B8] hover:text-[#F8FAFC] hover:border-white/[0.16]'
                        }`}
                      >
                        {t(`settings:profileDna.brandIdentity.personas.${opt.id}`)}
                      </button>
                    );
                  })}
                </div>
                <p className="text-[11px] text-[#64748B] leading-relaxed">
                  {t('settings:profileDna.brandIdentity.personaHint')}
                </p>
              </div>

              {/* Secondary Niches (Up to 3) & 30-Video Learning Split — Desktop Only */}
              {(() => {
                const draftSecondaryNiches = sanitizeSecondaryNiches(
                  draft.secondaryNiches,
                  draft.niche,
                  MAX_SECONDARY_NICHES
                );
                const draftAllocationMode = normalizeNicheAllocationMode(
                  draft.nicheAllocationMode ?? DEFAULT_NICHE_ALLOCATION_MODE
                );
                const trimmedCandidate = secondaryNicheInput.replace(/\s+/g, ' ').trim();
                const primaryKey = draft.niche.replace(/\s+/g, ' ').trim().toLowerCase();
                const isDuplicateCandidate =
                  Boolean(trimmedCandidate) &&
                  (trimmedCandidate.toLowerCase() === primaryKey ||
                    draftSecondaryNiches.some(
                      (item) => item.toLowerCase() === trimmedCandidate.toLowerCase()
                    ));
                const canAddSecondary =
                  draftSecondaryNiches.length < MAX_SECONDARY_NICHES &&
                  Boolean(trimmedCandidate) &&
                  !isDuplicateCandidate;

                const handleAddSecondaryNiche = () => {
                  if (!canAddSecondary) return;
                  const nextList = sanitizeSecondaryNiches(
                    [...draftSecondaryNiches, trimmedCandidate],
                    draft.niche,
                    MAX_SECONDARY_NICHES
                  );
                  updateDraft((p) => ({
                    ...p,
                    secondaryNiches: nextList,
                  }));
                  setSecondaryNicheInput('');
                };

                const handleRemoveSecondaryNiche = (nicheToRemove: string) => {
                  const key = nicheToRemove.toLowerCase();
                  updateDraft((p) => ({
                    ...p,
                    secondaryNiches: sanitizeSecondaryNiches(
                      (p.secondaryNiches || []).filter((item) => item.toLowerCase() !== key),
                      p.niche,
                      MAX_SECONDARY_NICHES
                    ),
                  }));
                };

                const fallbackPrimaryNiche = t('settings:profileDna.brandIdentity.primaryNicheFallback');
                const weightedPreview = computeNicheQuotas(
                  draft.niche || fallbackPrimaryNiche,
                  draftSecondaryNiches,
                  'weighted',
                  30
                );
                const balancedPreview = computeNicheQuotas(
                  draft.niche || fallbackPrimaryNiche,
                  draftSecondaryNiches,
                  'balanced',
                  30
                );

                return (
                  <div
                    data-testid="creator-dna-secondary-niches-section"
                    className="hidden md:block rounded-2xl border border-white/[0.08] bg-[#07090D]/80 p-3.5 space-y-3"
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-[11px] font-mono uppercase tracking-wider text-[#94A3B8]">
                        {t('settings:profileDna.brandIdentity.secondaryNichesTitle')}
                      </span>
                      <span
                        data-testid="creator-dna-niche-counter"
                        className="px-2 py-0.5 rounded-md bg-white/[0.04] border border-white/[0.08] font-mono text-[10px] text-sky-300"
                      >
                        {t('settings:profileDna.brandIdentity.nicheCounter', {
                          count: draftSecondaryNiches.length,
                          max: MAX_SECONDARY_NICHES,
                        })}
                      </span>
                    </div>

                    {draftSecondaryNiches.length > 0 && (
                      <div className="flex flex-wrap gap-1.5" data-testid="creator-dna-secondary-niche-list">
                        {draftSecondaryNiches.map((sec) => {
                          const displaySec = getLocalizedNicheLabel(sec, t);
                          return (
                            <span
                              key={sec}
                              className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-xl bg-[#11161F] border border-white/[0.1] text-xs text-[#F8FAFC]"
                            >
                              <span>{displaySec}</span>
                              <button
                                type="button"
                                aria-label={t('settings:profileDna.brandIdentity.removeSecondaryNicheAria', {
                                  niche: displaySec,
                                })}
                                onClick={() => handleRemoveSecondaryNiche(sec)}
                                className="text-[#64748B] hover:text-red-300 cursor-pointer transition-colors"
                              >
                                <X className="w-3 h-3" />
                              </button>
                            </span>
                          );
                        })}
                      </div>
                    )}

                    <div className="flex items-center gap-2">
                      <input
                        type="text"
                        data-testid="creator-dna-secondary-niche-input"
                        value={secondaryNicheInput}
                        disabled={draftSecondaryNiches.length >= MAX_SECONDARY_NICHES}
                        onChange={(e) => setSecondaryNicheInput(e.target.value)}
                        onKeyDown={(e) => {
                          if (e.key === 'Enter') {
                            e.preventDefault();
                            handleAddSecondaryNiche();
                          }
                        }}
                        placeholder={
                          draftSecondaryNiches.length >= MAX_SECONDARY_NICHES
                            ? t('settings:profileDna.brandIdentity.secondaryMaxPlaceholder')
                            : t('settings:profileDna.brandIdentity.secondaryAddPlaceholder')
                        }
                        className="flex-1 min-w-0 rounded-xl border border-white/[0.08] bg-[#0B0F17] px-3 py-2 text-base md:text-xs text-[#F8FAFC] placeholder:text-[#475569] focus:border-sky-400/60 focus:outline-none disabled:opacity-50"
                      />
                      <button
                        type="button"
                        data-testid="creator-dna-add-secondary-niche-btn"
                        disabled={!canAddSecondary}
                        onClick={handleAddSecondaryNiche}
                        className="inline-flex items-center gap-1 px-3 py-2 rounded-xl bg-[#11161F] border border-white/[0.1] text-xs font-medium text-[#F8FAFC] hover:border-sky-400/50 disabled:opacity-40 disabled:cursor-not-allowed cursor-pointer transition-colors shrink-0"
                      >
                        <Plus className="w-3.5 h-3.5" />
                        <span>{t('settings:profileDna.brandIdentity.addBtn')}</span>
                      </button>
                    </div>

                    {isDuplicateCandidate && (
                      <p className="text-[11px] text-sky-300">
                        {t('settings:profileDna.brandIdentity.duplicateNicheNote')}
                      </p>
                    )}

                    <p
                      data-testid="creator-dna-multi-profile-helper"
                      className="text-[11px] text-[#64748B] leading-relaxed"
                    >
                      {t('settings:profileDna.brandIdentity.multiProfileHelper')}
                    </p>

                    {draftSecondaryNiches.length >= 1 && (
                      <div
                        data-testid="creator-dna-allocation-mode-section"
                        className="pt-2.5 border-t border-white/[0.06] space-y-2"
                      >
                        <div className="flex items-center justify-between gap-2">
                          <span className="text-[11px] font-mono uppercase tracking-wider text-[#94A3B8]">
                            {t('settings:profileDna.brandIdentity.learningSplitTitle')}
                          </span>
                          <span className="text-[10px] font-mono text-[#64748B]">
                            {t('settings:profileDna.brandIdentity.activePillarsCount', {
                              count: weightedPreview.length,
                            })}
                          </span>
                        </div>
                        <div className="grid grid-cols-2 gap-2">
                          <button
                            type="button"
                            data-testid="niche-allocation-weighted-btn"
                            onClick={() =>
                              updateDraft((p) => ({ ...p, nicheAllocationMode: 'weighted' }))
                            }
                            className={`text-left rounded-xl border px-3 py-2 transition-colors cursor-pointer ${
                              draftAllocationMode === 'weighted'
                                ? 'bg-sky-500/12 border-sky-400/45 text-[#F8FAFC]'
                                : 'bg-[#0B0F17] border-white/[0.08] text-[#94A3B8] hover:border-white/20'
                            }`}
                          >
                            <div className="text-xs font-semibold">
                              {t('settings:profileDna.brandIdentity.weightedLabel')}
                            </div>
                            <div className="text-[11px] font-mono text-sky-300/90 mt-0.5">
                              {t('settings:profileDna.brandIdentity.videosSplit', {
                                split: weightedPreview.map((q) => q.quota).join(' / '),
                              })}
                            </div>
                          </button>

                          <button
                            type="button"
                            data-testid="niche-allocation-balanced-btn"
                            onClick={() =>
                              updateDraft((p) => ({ ...p, nicheAllocationMode: 'balanced' }))
                            }
                            className={`text-left rounded-xl border px-3 py-2 transition-colors cursor-pointer ${
                              draftAllocationMode === 'balanced'
                                ? 'bg-sky-500/12 border-sky-400/45 text-[#F8FAFC]'
                                : 'bg-[#0B0F17] border-white/[0.08] text-[#94A3B8] hover:border-white/20'
                            }`}
                          >
                            <div className="text-xs font-semibold">
                              {t('settings:profileDna.brandIdentity.balancedLabel')}
                            </div>
                            <div className="text-[11px] font-mono text-cyan-300/90 mt-0.5">
                              {t('settings:profileDna.brandIdentity.videosSplit', {
                                split: balancedPreview.map((q) => q.quota).join(' / '),
                              })}
                            </div>
                          </button>
                        </div>
                      </div>
                    )}
                  </div>
                );
              })()}

              <label className="block space-y-1.5">
                <span className="text-[11px] font-mono uppercase tracking-wider text-[#94A3B8]">
                  {t('settings:profileDna.brandIdentity.positioningLabel')}
                </span>
                <textarea
                  rows={2}
                  data-testid="brand-dna-positioning-input"
                  value={draft.brandIdentity.positioning}
                  onChange={(e) =>
                    updateDraft((p) => ({
                      ...p,
                      brandIdentity: { ...p.brandIdentity, positioning: e.target.value },
                    }))
                  }
                  placeholder={t('settings:profileDna.brandIdentity.positioningPlaceholder')}
                  className="w-full rounded-2xl border border-white/[0.08] bg-[#191a1f] px-3.5 py-2.5 text-base sm:text-sm text-[#f7f8f8] placeholder:text-[#8a8f98] focus:border-[#7c3aed] focus:outline-none resize-none"
                />
              </label>

              <label className="block space-y-1.5">
                <span className="text-[11px] font-mono uppercase tracking-wider text-[#94A3B8]">
                  {t('settings:profileDna.brandIdentity.visualVibeLabel')}
                </span>
                <textarea
                  rows={2}
                  data-testid="brand-dna-visual-vibe-input"
                  value={draft.brandIdentity.visualVibe}
                  onChange={(e) =>
                    updateDraft((p) => ({
                      ...p,
                      brandIdentity: { ...p.brandIdentity, visualVibe: e.target.value },
                    }))
                  }
                  placeholder={t('settings:profileDna.brandIdentity.visualVibePlaceholder')}
                  className="w-full rounded-2xl border border-white/[0.08] bg-[#191a1f] px-3.5 py-2.5 text-base sm:text-sm text-[#f7f8f8] placeholder:text-[#8a8f98] focus:border-[#7c3aed] focus:outline-none resize-none"
                />
              </label>

              <label className="block space-y-1.5">
                <span className="text-[11px] font-mono uppercase tracking-wider text-[#94A3B8]">
                  {t('settings:profileDna.brandIdentity.coreOffersLabel')}
                </span>
                <textarea
                  rows={2}
                  data-testid="brand-dna-offers-input"
                  value={draft.brandIdentity.coreOffers}
                  onChange={(e) =>
                    updateDraft((p) => ({
                      ...p,
                      brandIdentity: { ...p.brandIdentity, coreOffers: e.target.value },
                    }))
                  }
                  placeholder={t('settings:profileDna.brandIdentity.coreOffersPlaceholder')}
                  className="w-full rounded-2xl border border-white/[0.08] bg-[#191a1f] px-3.5 py-2.5 text-base sm:text-sm text-[#f7f8f8] placeholder:text-[#8a8f98] focus:border-[#7c3aed] focus:outline-none resize-none"
                />
              </label>

              <label className="block space-y-1.5">
                <span className="text-[11px] font-mono uppercase tracking-wider text-[#94A3B8]">
                  {t('settings:profileDna.brandIdentity.toneOfVoiceLabel')}
                </span>
                <textarea
                  rows={2}
                  data-testid="brand-dna-tone-input"
                  value={draft.brandIdentity.toneOfVoice}
                  onChange={(e) =>
                    updateDraft((p) => ({
                      ...p,
                      brandIdentity: { ...p.brandIdentity, toneOfVoice: e.target.value },
                    }))
                  }
                  placeholder={t('settings:profileDna.brandIdentity.toneOfVoicePlaceholder')}
                  className="w-full rounded-2xl border border-white/[0.08] bg-[#191a1f] px-3.5 py-2.5 text-base sm:text-sm text-[#f7f8f8] placeholder:text-[#8a8f98] focus:border-[#7c3aed] focus:outline-none resize-none"
                />
              </label>

              <label className="block space-y-1.5">
                <span className="text-[11px] font-mono uppercase tracking-wider text-[#94A3B8]">
                  {t('settings:profileDna.brandIdentity.helperNameLabel')}
                </span>
                <input
                  type="text"
                  maxLength={24}
                  data-testid="brand-dna-helper-name-input"
                  value={draft.personalHelperName}
                  onChange={(e) =>
                    updateDraft((p) => ({ ...p, personalHelperName: e.target.value }))
                  }
                  placeholder={t('settings:profileDna.brandIdentity.helperNamePlaceholder')}
                  className="w-full rounded-2xl border border-white/[0.08] bg-[#191a1f] px-3.5 py-2.5 text-base sm:text-sm text-[#f7f8f8] placeholder:text-[#8a8f98] focus:border-[#7c3aed] focus:outline-none"
                />
              </label>

              {/* Content Output Language (Strictly separate from Workspace UI Language) */}
              <div className="space-y-1.5">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="text-[11px] font-mono uppercase tracking-wider text-cyan-300">
                    {t('settings:profileDna.brandIdentity.contentOutputLanguageLabel')}
                  </span>
                  <span className="text-[10px] text-[#64748B]">
                    {t('settings:profileDna.brandIdentity.contentOutputLanguageHint')}
                  </span>
                </div>
                <div className="flex flex-wrap gap-1.5">
                  {CONTENT_OUTPUT_LANGUAGE_PRESETS.map((lang) => (
                    <button
                      key={lang}
                      type="button"
                      data-testid={`content-output-lang-${lang.toLowerCase()}`}
                      onClick={() =>
                        updatePersonalization('identityVoice', {
                          contentOutputLanguage: lang,
                        })
                      }
                      className={`px-3 py-1.5 rounded-full text-xs font-medium transition-all cursor-pointer ${
                        idVoice.contentOutputLanguage === lang
                          ? 'bg-cyan-400 text-[#090B0E] font-semibold'
                          : 'bg-[#07090D] border border-white/[0.08] text-[#94A3B8] hover:text-white'
                      }`}
                    >
                      {getLocalizedContentLanguageLabel(lang, t)}
                    </button>
                  ))}
                </div>
                <div className="flex items-center gap-2 pt-1">
                  <input
                    type="text"
                    value={!isPresetOutputLang ? idVoice.contentOutputLanguage : customOutputLang}
                    onChange={(e) => {
                      setCustomOutputLang(e.target.value);
                      if (e.target.value.trim()) {
                        updatePersonalization('identityVoice', {
                          contentOutputLanguage: e.target.value.trim(),
                        });
                      }
                    }}
                    placeholder={t('settings:profileDna.brandIdentity.customOutputLanguagePlaceholder')}
                    className="w-full rounded-xl border border-white/[0.08] bg-[#07090D] px-3 py-1.5 text-base md:text-xs text-[#E2E8F0] placeholder:text-[#475569] focus:border-cyan-400/60 focus:outline-none"
                  />
                </div>
              </div>
            </div>
          </section>

          {/* Creator Stage & Coaching Style (5 Archetypes + Daily Time Window + 3-Tier Mastery Verbosity) */}
          {(() => {
            const activeArchetype = normalizeCreatorArchetype(aiWs.creatorArchetype);
            const activeTimeWindow = normalizeDailyTimeWindowMin(aiWs.dailyTimeWindowMin);
            const activeShootStyle = normalizeWeeklyShootStyle(aiWs.weeklyShootStyle);
            const activeVerbosityOverride = normalizeVerbosityOverride(
              aiWs.coachingVerbosityOverride
            );
            const masteryProfile = normalizeSkillMasteryProfile(aiWs.skillMastery);
            const resolvedVerbosity = resolveEffectiveVerbosity(
              masteryProfile,
              activeVerbosityOverride
            );
            return (
              <section
                data-testid="creator-stage-coaching-section"
                className="rounded-2xl bg-[#111215] border border-white/[0.09] p-5 md:p-6 space-y-5"
              >
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pb-4 border-b border-white/[0.08]">
                  <div className="flex items-center gap-2.5 min-w-0">
                    <div className="w-8 h-8 rounded-xl bg-violet-500/15 border border-violet-400/30 flex items-center justify-center shrink-0">
                      <Brain className="w-4 h-4 text-violet-400" />
                    </div>
                    <div className="min-w-0">
                      <h2 className="text-sm font-semibold text-[#f7f8f8]">
                        {t('settings:profileDna.stageCoaching.title')}
                      </h2>
                      <p className="text-xs text-[#8a8f98]">
                        {t('settings:profileDna.stageCoaching.subtitle')}
                      </p>
                    </div>
                  </div>
                  <div className="flex items-center gap-2 shrink-0">
                    <span
                      data-testid="coaching-verbosity-badge"
                      className="inline-flex items-center px-2.5 py-1 rounded-full border border-sky-400/30 bg-sky-500/10 text-[11px] font-medium text-sky-300 whitespace-nowrap"
                    >
                      {activeVerbosityOverride === 'auto'
                        ? t('settings:mastery.verbosity.autoPrefix', {
                            label: getVerbosityDisplayLabel(resolvedVerbosity.mode, t),
                          })
                        : getVerbosityDisplayLabel(resolvedVerbosity.mode, t)}
                    </span>
                    {isDirty && (
                      <button
                        type="button"
                        data-testid="creator-stage-save-btn"
                        disabled={isSaving}
                        onClick={() => void handleSaveAll()}
                        className="inline-flex items-center justify-center min-h-[44px] sm:min-h-[34px] px-3.5 rounded-lg bg-[#ffffff] hover:bg-[#e5e7eb] text-[#08090a] text-xs font-semibold cursor-pointer transition-colors disabled:opacity-60 whitespace-nowrap"
                      >
                        {isSaving
                          ? t('settings:profileDna.stageCoaching.savingBtn')
                          : t('settings:profileDna.stageCoaching.saveChangesBtn')}
                      </button>
                    )}
                  </div>
                </div>

                {/* 5 Creator Archetypes */}
                <div className="space-y-2">
                  <span className="text-[11px] font-mono uppercase tracking-wider text-[#8a8f98]">
                    {t('settings:profileDna.stageCoaching.archetypeLabel')}
                  </span>
                  <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2.5">
                    {getLocalizedCreatorArchetypeOptions(t).map((opt) => {
                      const isSelected = activeArchetype === opt.id;
                      return (
                        <button
                          key={opt.id}
                          type="button"
                          data-testid={`archetype-option-${opt.id}`}
                          aria-pressed={isSelected}
                          onClick={() =>
                            updatePersonalization('aiWorkspace', {
                              creatorArchetype: opt.id,
                            })
                          }
                          className={`min-h-[44px] text-left rounded-xl border p-3 transition-colors cursor-pointer space-y-1 ${
                            isSelected
                              ? 'bg-[#191a1f] border-white/35 text-[#f7f8f8]'
                              : 'bg-[#08090a] border-white/[0.09] text-[#d0d6e0] hover:border-white/[0.18]'
                          }`}
                        >
                          <div className="flex items-center justify-between gap-2">
                            <span className="text-xs font-semibold text-[#f7f8f8] leading-snug">
                              {opt.label}
                            </span>
                            <span
                              className={`inline-flex items-center px-1.5 py-0.5 rounded text-[10px] font-mono whitespace-nowrap border ${
                                isSelected
                                  ? 'bg-[#ffffff] text-[#08090a] border-transparent font-semibold'
                                  : 'bg-[#191a1f] text-[#8a8f98] border-white/[0.09]'
                              }`}
                            >
                              {opt.stageBadge}
                            </span>
                          </div>
                          <p className="text-[11px] text-[#8a8f98] leading-relaxed">
                            {opt.description}
                          </p>
                        </button>
                      );
                    })}
                  </div>
                </div>

                {/* Daily Time Window + Weekly Shoot Style + Coaching Verbosity */}
                <div className="grid grid-cols-1 lg:grid-cols-3 gap-4 pt-3 border-t border-white/[0.08]">
                  <div className="space-y-2">
                    <span className="text-[11px] font-mono uppercase tracking-wider text-[#8a8f98]">
                      {t('settings:profileDna.stageCoaching.dailyTimeWindowLabel')}
                    </span>
                    <div className="grid grid-cols-4 gap-1.5">
                      {DAILY_TIME_WINDOW_OPTIONS.map((mins) => {
                        const isSelected = activeTimeWindow === mins;
                        return (
                          <button
                            key={mins}
                            type="button"
                            data-testid={`daily-time-window-${mins}`}
                            aria-pressed={isSelected}
                            onClick={() =>
                              updatePersonalization('aiWorkspace', {
                                dailyTimeWindowMin: mins,
                              })
                            }
                            className={`min-h-[44px] sm:min-h-[36px] rounded-lg border text-xs font-mono tabular-nums transition-colors cursor-pointer ${
                              isSelected
                                ? 'bg-[#ffffff] text-[#08090a] border-transparent font-semibold'
                                : 'bg-[#191a1f] border-white/[0.09] text-[#d0d6e0] hover:border-white/[0.18]'
                            }`}
                          >
                            {t('settings:profileDna.stageCoaching.minutesShort', { mins })}
                          </button>
                        );
                      })}
                    </div>
                  </div>

                  <div className="space-y-2">
                    <span className="text-[11px] font-mono uppercase tracking-wider text-[#8a8f98]">
                      {t('settings:profileDna.stageCoaching.weeklyShootStyleLabel')}
                    </span>
                    <div className="grid grid-cols-2 gap-1.5">
                      {getLocalizedWeeklyShootStyleOptions(t).map((opt) => {
                        const isSelected = activeShootStyle === opt.id;
                        return (
                          <button
                            key={opt.id}
                            type="button"
                            data-testid={`weekly-shoot-style-${opt.id}`}
                            aria-pressed={isSelected}
                            onClick={() =>
                              updatePersonalization('aiWorkspace', {
                                weeklyShootStyle: opt.id,
                              })
                            }
                            className={`min-h-[44px] sm:min-h-[36px] px-2.5 rounded-lg border text-xs font-medium transition-colors cursor-pointer whitespace-nowrap ${
                              isSelected
                                ? 'bg-[#ffffff] text-[#08090a] border-transparent font-semibold'
                                : 'bg-[#191a1f] border-white/[0.09] text-[#d0d6e0] hover:border-white/[0.18]'
                            }`}
                          >
                            {opt.label}
                          </button>
                        );
                      })}
                    </div>
                  </div>

                  <div className="space-y-2">
                    <span className="text-[11px] font-mono uppercase tracking-wider text-[#8a8f98]">
                      {t('settings:profileDna.stageCoaching.coachingVerbosityLabel')}
                    </span>
                    <div className="grid grid-cols-4 gap-1.5">
                      {(
                        [
                          { id: 'auto' as VerbosityOverrideMode, label: t('settings:mastery.verbosity.short.auto') },
                          { id: 'novice_full' as VerbosityOverrideMode, label: t('settings:mastery.verbosity.short.novice_full') },
                          { id: 'developing_fading' as VerbosityOverrideMode, label: t('settings:mastery.verbosity.short.developing_fading') },
                          { id: 'mastered_shorthand' as VerbosityOverrideMode, label: t('settings:mastery.verbosity.short.mastered_shorthand') },
                        ] as const
                      ).map((opt) => {
                        const isSelected = activeVerbosityOverride === opt.id;
                        return (
                          <button
                            key={opt.id}
                            type="button"
                            data-testid={`verbosity-override-${opt.id}`}
                            aria-pressed={isSelected}
                            onClick={() =>
                              updatePersonalization('aiWorkspace', {
                                coachingVerbosityOverride: opt.id,
                              })
                            }
                            className={`min-h-[44px] sm:min-h-[36px] px-2 rounded-lg border text-xs font-medium transition-colors cursor-pointer whitespace-nowrap ${
                              isSelected
                                ? 'bg-[#ffffff] text-[#08090a] border-transparent font-semibold'
                                : 'bg-[#191a1f] border-white/[0.09] text-[#d0d6e0] hover:border-white/[0.18]'
                            }`}
                          >
                            {opt.label}
                          </button>
                        );
                      })}
                    </div>
                  </div>
                </div>

                {/* 6-Competency Mastery Snapshot (Auto-Updated From Pre-Flight Audits) */}
                <div className="pt-3 border-t border-white/[0.08] space-y-2">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-[11px] font-mono uppercase tracking-wider text-[#8a8f98]">
                      {t('settings:profileDna.stageCoaching.masteryHeading')}
                    </span>
                    <span className="text-[11px] font-mono text-[#d0d6e0] tabular-nums">
                      {t('settings:profileDna.stageCoaching.avgScore', {
                        score: resolvedVerbosity.avgScore,
                      })}
                    </span>
                  </div>
                  <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-2">
                    {SKILL_COMPETENCY_KEYS.map((key) => {
                      const score = masteryProfile[key];
                      const barColor =
                        score >= 75
                          ? 'bg-emerald-400'
                          : score >= 40
                            ? 'bg-sky-400'
                            : 'bg-violet-400';
                      return (
                        <div
                          key={key}
                          className="rounded-lg bg-[#08090a] border border-white/[0.08] p-2 space-y-1.5"
                        >
                          <div className="flex items-center justify-between gap-1 text-[11px]">
                            <span className="text-[#8a8f98] truncate">
                              {getLocalizedSkillCompetencyLabel(key, t)}
                            </span>
                            <span className="font-mono text-[#f7f8f8] tabular-nums">{score}</span>
                          </div>
                          <div className="h-1 w-full rounded-full bg-[#191a1f] overflow-hidden">
                            <div
                              className={`h-full rounded-full ${barColor}`}
                              style={{ width: `${score}%` }}
                            />
                          </div>
                        </div>
                      );
                    })}
                  </div>
                </div>
              </section>
            );
          })()}

          {/* Taboo Words + Saved CTAs Library (2 columns on desktop) */}
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
            {/* Taboo Words */}
            <section className="rounded-2xl bg-[#111215] border border-white/[0.09] p-5 space-y-4">
              <div>
                <h3 className="text-sm font-semibold text-[#F8FAFC]">
                  {t('settings:profileDna.tabooWords.title')}
                </h3>
                <p className="text-xs text-[#94A3B8] mt-0.5">
                  {t('settings:profileDna.tabooWords.subtitle')}
                </p>
              </div>

              <div className="flex items-center gap-2">
                <input
                  type="text"
                  data-testid="taboo-word-input"
                  value={tabooInput}
                  onChange={(e) => setTabooInput(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') {
                      e.preventDefault();
                      handleAddTabooWord();
                    }
                  }}
                  placeholder={t('settings:profileDna.tabooWords.inputPlaceholder')}
                  className="flex-1 min-w-0 rounded-2xl border border-white/[0.08] bg-[#07090D] px-3.5 py-2 text-base md:text-xs text-[#F8FAFC] placeholder:text-[#475569] focus:border-sky-400/60 focus:outline-none"
                />
                <button
                  type="button"
                  data-testid="taboo-word-add-btn"
                  onClick={() => handleAddTabooWord()}
                  className="px-3.5 py-2 rounded-2xl bg-sky-500/20 border border-sky-400/40 text-xs font-semibold text-sky-300 hover:bg-sky-500/30 cursor-pointer"
                >
                  {t('settings:profileDna.tabooWords.addBtn')}
                </button>
              </div>

              <div className="flex flex-wrap gap-1.5 min-h-[32px]">
                {idVoice.tabooWords.length === 0 ? (
                  <span className="text-xs text-[#64748B] italic">
                    {t('settings:profileDna.tabooWords.emptyState')}
                  </span>
                ) : (
                  idVoice.tabooWords.map((word) => (
                    <span
                      key={word}
                      className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-red-500/12 border border-red-400/30 text-xs text-red-200"
                    >
                      <span>{word}</span>
                      <button
                        type="button"
                        onClick={() => handleRemoveTabooWord(word)}
                        className="hover:text-white cursor-pointer"
                        aria-label={t('settings:profileDna.tabooWords.removeAria', { word })}
                      >
                        <X className="w-3 h-3" />
                      </button>
                    </span>
                  ))
                )}
              </div>

              <div className="pt-2 border-t border-white/[0.06] space-y-1.5">
                <div className="text-[10px] font-mono uppercase tracking-wider text-[#64748B]">
                  {t('settings:profileDna.tabooWords.quickBansLabel')}
                </div>
                <div className="flex flex-wrap gap-1.5">
                  {t('settings:profileDna.tabooWords.quickBansList')
                    .split('|')
                    .map((s) => s.trim())
                    .filter(
                      (s) =>
                        s.length > 0 &&
                        !idVoice.tabooWords.some((w) => w.toLowerCase() === s.toLowerCase())
                    )
                    .map((suggestion) => (
                    <button
                      key={suggestion}
                      type="button"
                      onClick={() => handleAddTabooWord(suggestion)}
                      className="px-2.5 py-1 rounded-full bg-white/[0.03] border border-white/[0.08] hover:border-sky-400/40 text-[11px] text-[#94A3B8] hover:text-sky-200 cursor-pointer transition-colors"
                    >
                      + {suggestion}
                    </button>
                  ))}
                </div>
              </div>
            </section>

            {/* Saved CTAs Library */}
            <section className="rounded-2xl bg-[#111215] border border-white/[0.09] p-5 space-y-4">
              <div>
                <h3 className="text-sm font-semibold text-[#F8FAFC]">
                  {t('settings:profileDna.savedCtas.title')}
                </h3>
                <p className="text-xs text-[#94A3B8] mt-0.5">
                  {t('settings:profileDna.savedCtas.subtitle')}
                </p>
              </div>

              <div className="space-y-2 rounded-2xl bg-[#07090D] border border-white/[0.06] p-3">
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                  <input
                    type="text"
                    value={ctaLabelInput}
                    onChange={(e) => setCtaLabelInput(e.target.value)}
                    placeholder={t('settings:profileDna.savedCtas.labelPlaceholder')}
                    className="rounded-xl bg-[#11161F] border border-white/[0.08] px-3 py-2 sm:py-1.5 text-base sm:text-xs text-[#F8FAFC] placeholder:text-[#475569] focus:border-cyan-400/60 focus:outline-none"
                  />
                  <ObsidianSelect
                    ariaLabel={t('settings:profileDna.savedCtas.typeAria')}
                    size="sm"
                    value={ctaTypeInput}
                    onChange={(nextVal) => setCtaTypeInput(nextVal as SavedCtaType)}
                    options={Object.entries(CTA_TYPE_LABEL_KEYS).map(([k, key]) => ({
                      value: k,
                      label: t(key),
                    }))}
                  />
                </div>
                <div className="flex items-center gap-2">
                  <input
                    type="text"
                    data-testid="saved-cta-text-input"
                    value={ctaTextInput}
                    onChange={(e) => setCtaTextInput(e.target.value)}
                    placeholder={t('settings:profileDna.savedCtas.textPlaceholder')}
                    className="flex-1 rounded-xl bg-[#11161F] border border-white/[0.08] px-3 py-2 sm:py-1.5 text-base sm:text-xs text-[#F8FAFC] placeholder:text-[#475569] focus:border-cyan-400/60 focus:outline-none"
                  />
                  <button
                    type="button"
                    data-testid="saved-cta-save-btn"
                    onClick={handleSaveCtaItem}
                    className="px-3.5 py-1.5 rounded-xl bg-cyan-400 text-[#090B0E] text-xs font-semibold hover:bg-cyan-300 cursor-pointer"
                  >
                    {editingCtaId
                      ? t('settings:profileDna.savedCtas.updateBtn')
                      : t('settings:profileDna.savedCtas.addCtaBtn')}
                  </button>
                </div>
              </div>

              <div className="space-y-2 max-h-[210px] overflow-y-auto pr-1">
                {idVoice.savedCtas.length === 0 ? (
                  <p className="text-xs text-[#64748B] italic py-2">
                    {t('settings:profileDna.savedCtas.emptyState')}
                  </p>
                ) : (
                  idVoice.savedCtas.map((cta) => (
                    <div
                      key={cta.id}
                      className="rounded-2xl bg-[#07090D]/90 border border-white/[0.07] p-3 flex items-start justify-between gap-2"
                    >
                      <div className="min-w-0 space-y-0.5">
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="text-xs font-semibold text-[#F8FAFC]">
                            {cta.label}
                          </span>
                          <span className="text-[10px] font-mono px-2 py-0.5 rounded-full bg-white/[0.05] text-[#94A3B8]">
                            {t(CTA_TYPE_LABEL_KEYS[cta.type])}
                          </span>
                          {cta.isDefault && (
                            <span className="text-[10px] font-mono px-2 py-0.5 rounded-full bg-sky-500/20 text-sky-300">
                              {t('settings:profileDna.savedCtas.defaultBadge')}
                            </span>
                          )}
                        </div>
                        <p className="text-xs text-[#CBD5E1] break-words">{cta.text}</p>
                      </div>
                      <div className="flex items-center gap-1 shrink-0">
                        <button
                          type="button"
                          onClick={() => handleSetDefaultCta(cta.id)}
                          title={t('settings:profileDna.savedCtas.setDefaultTooltip')}
                          aria-label={t('settings:profileDna.savedCtas.setDefaultTooltip')}
                          className={`p-1.5 rounded-xl cursor-pointer transition-colors ${
                            cta.isDefault
                              ? 'text-sky-400 bg-sky-500/15'
                              : 'text-[#64748B] hover:text-sky-300 bg-white/[0.03]'
                          }`}
                        >
                          <Star className="w-3.5 h-3.5" />
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            setEditingCtaId(cta.id);
                            setCtaLabelInput(cta.label);
                            setCtaTextInput(cta.text);
                            setCtaTypeInput(cta.type);
                          }}
                          title={t('settings:profileDna.savedCtas.editTooltip')}
                          aria-label={t('settings:profileDna.savedCtas.editTooltip')}
                          className="p-1.5 rounded-xl text-[#64748B] hover:text-white bg-white/[0.03] cursor-pointer"
                        >
                          <Edit3 className="w-3.5 h-3.5" />
                        </button>
                        <button
                          type="button"
                          onClick={() => handleDeleteCta(cta.id)}
                          title={t('settings:profileDna.savedCtas.deleteTooltip')}
                          aria-label={t('settings:profileDna.savedCtas.deleteTooltip')}
                          className="p-1.5 rounded-xl text-[#64748B] hover:text-red-300 bg-white/[0.03] cursor-pointer"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    </div>
                  ))
                )}
              </div>
            </section>
          </div>

          {/* VideoRadar Calibration Card */}
          <section className="rounded-2xl bg-[#111215] border border-white/[0.09] p-5 space-y-4">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <div>
                <div className="text-[11px] font-mono uppercase tracking-wider text-sky-400">
                  {t('settings:profileDna.radarCalibration.eyebrow')}
                </div>
                <h3 className="text-base font-semibold text-[#F8FAFC] mt-0.5">
                  {activeNicheDisplay}
                </h3>
              </div>
              <div className="flex flex-wrap items-center gap-2 shrink-0">
                {onReanalyzeRadarProfile && (
                  <button
                    type="button"
                    data-testid="profile-reanalyze-btn"
                    disabled={reanalyzing}
                    onClick={() => void handleReanalyze()}
                    className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-full bg-cyan-500/12 border border-cyan-400/35 hover:border-cyan-400 text-xs font-medium text-cyan-200 cursor-pointer disabled:opacity-50"
                  >
                    {reanalyzing ? (
                      <Loader2 className="w-3.5 h-3.5 animate-spin text-sky-400" />
                    ) : (
                      <RefreshCw className="w-3.5 h-3.5 text-cyan-300" />
                    )}
                    <span>{t('settings:profileDna.radarCalibration.refreshInterestsBtn')}</span>
                  </button>
                )}
                {onRerunBrandAutoDetect && (
                  <button
                    type="button"
                    data-testid="profile-rerun-brand-autodetect-btn"
                    onClick={onRerunBrandAutoDetect}
                    className="hidden md:inline-flex items-center gap-1.5 px-3.5 py-2 rounded-full bg-sky-500/12 border border-sky-400/35 hover:border-sky-400 text-xs font-medium text-sky-200 cursor-pointer"
                  >
                    <Sparkles className="w-3.5 h-3.5 text-violet-400" />
                    <span>{t('settings:profileDna.radarCalibration.autoDetectBrandBtn')}</span>
                  </button>
                )}
                <button
                  type="button"
                  onClick={onRecalibrateProfile}
                  className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-full bg-white/[0.04] border border-white/[0.08] hover:border-sky-400/40 text-xs font-medium text-[#CBD5E1] cursor-pointer"
                >
                  <Compass className="w-3.5 h-3.5 text-sky-400" />
                  <span>{t('settings:profileDna.radarCalibration.recalibrateBtn')}</span>
                </button>
              </div>
            </div>

            {interestTags.length > 0 && (
              <div className="flex flex-wrap gap-1.5">
                {interestTags.map((tag) => (
                  <span
                    key={tag}
                    className="px-3 py-1 rounded-full bg-white/[0.04] border border-white/[0.08] font-mono text-[11px] text-[#CBD5E1]"
                  >
                    #{getLocalizedNicheLabel(tag, t)}
                  </span>
                ))}
              </div>
            )}

            {reanalyzeNote && (
              <div className="rounded-2xl bg-cyan-500/10 border border-cyan-400/30 px-3.5 py-2 text-xs text-cyan-200 font-mono">
                {reanalyzeNote}
              </div>
            )}
          </section>

          {/* Learned Dislikes & Preferences (Desktop only — Mobile Freeze < 768px) */}
          {(() => {
            const learnedFormats =
              draft.personalization.aiWorkspace.dislikedFormats || draft.dislikedFormats || [];
            const learnedStyles =
              draft.personalization.aiWorkspace.dislikedStyles || draft.dislikedStyles || [];
            const learnedArchetypes =
              draft.personalization.aiWorkspace.dislikedArchetypes ||
              draft.dislikedArchetypes ||
              [];
            const totalDislikes =
              learnedFormats.length + learnedStyles.length + learnedArchetypes.length;
            return (
              <section
                data-testid="dna-learned-preferences-section"
                className="hidden md:block rounded-2xl bg-[#111215] border border-white/[0.09] p-5 md:p-6 space-y-4"
              >
                <div className="flex items-start justify-between gap-4 pb-3 border-b border-white/[0.06]">
                  <div className="flex items-center gap-2.5">
                    <Brain className="w-4 h-4 text-[#8b5cf6] shrink-0" />
                    <div>
                      <h2 className="text-sm font-semibold text-[#F8FAFC]">
                        {t('settings:profileDna.learnedPreferences.title')}
                      </h2>
                      <p className="text-xs text-[#94A3B8] mt-0.5">
                        {t('settings:profileDna.learnedPreferences.subtitle')}
                      </p>
                    </div>
                  </div>
                  <span className="text-[11px] font-mono text-[#94A3B8] shrink-0">
                    {t('settings:profileDna.learnedPreferences.countsSummary', {
                      dislikes: totalDislikes,
                      taboo: idVoice.tabooWords.length,
                    })}
                  </span>
                </div>

                <div className="grid grid-cols-3 gap-4">
                  {/* Disliked Formats */}
                  <div
                    data-testid="dna-disliked-formats"
                    className="rounded-2xl bg-[#07090D] border border-white/[0.06] p-3.5 space-y-2.5"
                  >
                    <div className="text-[11px] font-mono uppercase tracking-wider text-[#94A3B8]">
                      {t('settings:profileDna.learnedPreferences.dislikedFormatsTitle')}
                    </div>
                    {learnedFormats.length === 0 ? (
                      <p className="text-xs text-[#64748B] italic">
                        {t('settings:profileDna.learnedPreferences.noneLearnedYet')}
                      </p>
                    ) : (
                      <div className="flex flex-wrap gap-1.5">
                        {learnedFormats.map((fmt) => {
                          const label = getClientVideoFormatLabel(fmt);
                          const isBusy = removingPreferenceKey === `disliked_format:${fmt}`;
                          return (
                            <span
                              key={fmt}
                              data-testid={`dna-disliked-format-chip-${fmt}`}
                              className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-sky-500/12 border border-sky-400/30 text-xs text-sky-200"
                            >
                              <span>{label}</span>
                              <button
                                type="button"
                                disabled={isBusy}
                                onClick={() => void handleRemoveLearnedPreference('disliked_format', fmt)}
                                className="hover:text-white cursor-pointer disabled:opacity-40"
                                aria-label={t('settings:profileDna.learnedPreferences.removeFormatAria', { label })}
                              >
                                <X className="w-3 h-3" />
                              </button>
                            </span>
                          );
                        })}
                      </div>
                    )}
                  </div>

                  {/* Disliked Visual Styles */}
                  <div
                    data-testid="dna-disliked-styles"
                    className="rounded-2xl bg-[#07090D] border border-white/[0.06] p-3.5 space-y-2.5"
                  >
                    <div className="text-[11px] font-mono uppercase tracking-wider text-[#94A3B8]">
                      {t('settings:profileDna.learnedPreferences.dislikedStylesTitle')}
                    </div>
                    {learnedStyles.length === 0 ? (
                      <p className="text-xs text-[#64748B] italic">
                        {t('settings:profileDna.learnedPreferences.noneLearnedYet')}
                      </p>
                    ) : (
                      <div className="flex flex-wrap gap-1.5">
                        {learnedStyles.map((st) => {
                          const label = getClientEditingStyleLabel(st);
                          const isBusy = removingPreferenceKey === `disliked_style:${st}`;
                          return (
                            <span
                              key={st}
                              data-testid={`dna-disliked-style-chip-${st}`}
                              className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-sky-500/12 border border-sky-400/30 text-xs text-sky-200"
                            >
                              <span>{label}</span>
                              <button
                                type="button"
                                disabled={isBusy}
                                onClick={() => void handleRemoveLearnedPreference('disliked_style', st)}
                                className="hover:text-white cursor-pointer disabled:opacity-40"
                                aria-label={t('settings:profileDna.learnedPreferences.removeStyleAria', { label })}
                              >
                                <X className="w-3 h-3" />
                              </button>
                            </span>
                          );
                        })}
                      </div>
                    )}
                  </div>

                  {/* Disliked Archetypes */}
                  <div
                    data-testid="dna-disliked-archetypes"
                    className="rounded-2xl bg-[#07090D] border border-white/[0.06] p-3.5 space-y-2.5"
                  >
                    <div className="text-[11px] font-mono uppercase tracking-wider text-[#94A3B8]">
                      {t('settings:profileDna.learnedPreferences.dislikedArchetypesTitle')}
                    </div>
                    {learnedArchetypes.length === 0 ? (
                      <p className="text-xs text-[#64748B] italic">
                        {t('settings:profileDna.learnedPreferences.noneLearnedYet')}
                      </p>
                    ) : (
                      <div className="flex flex-wrap gap-1.5">
                        {learnedArchetypes.map((arch) => {
                          const label = getClientContentArchetypeLabel(arch);
                          const isBusy = removingPreferenceKey === `disliked_archetype:${arch}`;
                          return (
                            <span
                              key={arch}
                              data-testid={`dna-disliked-archetype-chip-${arch}`}
                              className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-violet-500/12 border border-violet-400/30 text-xs text-violet-200"
                            >
                              <span>{label}</span>
                              <button
                                type="button"
                                disabled={isBusy}
                                onClick={() =>
                                  void handleRemoveLearnedPreference('disliked_archetype', arch)
                                }
                                className="hover:text-white cursor-pointer disabled:opacity-40"
                                aria-label={t('settings:profileDna.learnedPreferences.removeArchetypeAria', { label })}
                              >
                                <X className="w-3 h-3" />
                              </button>
                            </span>
                          );
                        })}
                      </div>
                    )}
                  </div>
                </div>

                <p className="text-[11px] text-[#64748B]">
                  {t('settings:profileDna.learnedPreferences.footerNote')}
                </p>
              </section>
            );
          })()}

          {/* Voice DNA & Creator Memory */}
          <section className="rounded-2xl bg-[#111215] border border-white/[0.09] p-5 md:p-6">
            <div className="flex items-center gap-2.5 mb-4 pb-3 border-b border-white/[0.06]">
              <Mic className="w-4 h-4 text-sky-400" />
              <h2 className="text-sm font-semibold text-[#F8FAFC]">
                {t('settings:profileDna.voiceDnaSectionTitle')}
              </h2>
            </div>
            <VoiceDnaSettingsTab
              voiceDna={voiceDna}
              onUpdateVoiceDna={onUpdateVoiceDna}
              creatorNiche={draft.niche || creatorProfile?.niche}
              creatorMemory={creatorMemory}
              onUpdateCreatorMemory={onUpdateCreatorMemory}
            />
          </section>
        </div>
      )}

      {/* ============================================================
          TAB 2: GEAR & FORMAT
          ============================================================ */}
      {activeSubTab === 'gear-format' && (
        <section
          data-testid="dna-panel-gear-format"
          className="rounded-2xl bg-[#111215] border border-white/[0.09] p-5 md:p-6 space-y-6"
        >
          <div className="flex items-center gap-2.5 pb-4 border-b border-white/[0.06]">
            <div className="w-8 h-8 rounded-2xl bg-sky-500/15 border border-sky-400/30 flex items-center justify-center">
              <Camera className="w-4 h-4 text-sky-400" />
            </div>
            <div>
              <h2 className="text-sm font-semibold text-[#F8FAFC]">
                {t('settings:profileDna.gearFormat.title')}
              </h2>
              <p className="text-xs text-[#94A3B8]">
                {t('settings:profileDna.gearFormat.subtitle')}
              </p>
            </div>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
            <label className="block space-y-1.5">
              <span className="text-[11px] font-mono uppercase tracking-wider text-[#94A3B8]">
                {t('settings:profileDna.gearFormat.cameraBodyLabel')}
              </span>
              <input
                type="text"
                value={gear.cameraBody}
                onChange={(e) => updatePersonalization('gearFormat', { cameraBody: e.target.value })}
                placeholder={t('settings:profileDna.gearFormat.cameraBodyPlaceholder')}
                className="w-full rounded-2xl border border-white/[0.08] bg-[#191a1f] px-3.5 py-2.5 text-base sm:text-sm text-[#f7f8f8] placeholder:text-[#8a8f98] focus:border-[#7c3aed] focus:outline-none"
              />
            </label>

            <label className="block space-y-1.5">
              <span className="text-[11px] font-mono uppercase tracking-wider text-[#94A3B8]">
                {t('settings:profileDna.gearFormat.primaryLensLabel')}
              </span>
              <input
                type="text"
                value={gear.primaryLens}
                onChange={(e) => updatePersonalization('gearFormat', { primaryLens: e.target.value })}
                placeholder={t('settings:profileDna.gearFormat.primaryLensPlaceholder')}
                className="w-full rounded-2xl border border-white/[0.08] bg-[#191a1f] px-3.5 py-2.5 text-base sm:text-sm text-[#f7f8f8] placeholder:text-[#8a8f98] focus:border-[#7c3aed] focus:outline-none"
              />
            </label>

            <label className="block space-y-1.5">
              <span className="text-[11px] font-mono uppercase tracking-wider text-[#94A3B8]">
                {t('settings:profileDna.gearFormat.microphoneLabel')}
              </span>
              <input
                type="text"
                value={gear.microphone}
                onChange={(e) => updatePersonalization('gearFormat', { microphone: e.target.value })}
                placeholder={t('settings:profileDna.gearFormat.microphonePlaceholder')}
                className="w-full rounded-2xl border border-white/[0.08] bg-[#191a1f] px-3.5 py-2.5 text-base sm:text-sm text-[#f7f8f8] placeholder:text-[#8a8f98] focus:border-[#7c3aed] focus:outline-none"
              />
            </label>
          </div>

          {/* Lighting Style Presets + Custom */}
          <div className="space-y-2">
            <span className="text-[11px] font-mono uppercase tracking-wider text-[#94A3B8]">
              {t('settings:profileDna.gearFormat.lightingStyleLabel')}
            </span>
            <div className="flex flex-wrap gap-2">
              {LIGHTING_STYLE_PRESETS.map((preset) => (
                <button
                  key={preset}
                  type="button"
                  onClick={() => updatePersonalization('gearFormat', { lightingStyle: preset })}
                  className={`px-3.5 py-1.5 rounded-full text-xs font-medium transition-all cursor-pointer ${
                    gear.lightingStyle === preset
                      ? 'bg-sky-500 text-[#090B0E] font-semibold'
                      : 'bg-[#07090D] border border-white/[0.08] text-[#94A3B8] hover:text-white'
                  }`}
                >
                  {t(`settings:profileDna.gearFormat.lightingPresets.${preset}`, { defaultValue: preset })}
                </button>
              ))}
            </div>
            <input
              type="text"
              value={!isPresetLighting ? gear.lightingStyle : customLightingInput}
              onChange={(e) => {
                setCustomLightingInput(e.target.value);
                if (e.target.value.trim()) {
                  updatePersonalization('gearFormat', { lightingStyle: e.target.value });
                }
              }}
              placeholder={t('settings:profileDna.gearFormat.customLightingPlaceholder')}
              className="w-full sm:max-w-md rounded-2xl border border-white/[0.08] bg-[#07090D] px-3.5 py-2 text-base md:text-xs text-[#F8FAFC] placeholder:text-[#475569] focus:border-sky-400/60 focus:outline-none"
            />
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-5 pt-2 border-t border-white/[0.06]">
            {/* Editing Software */}
            <div className="space-y-2">
              <span className="text-[11px] font-mono uppercase tracking-wider text-[#94A3B8]">
                {t('settings:profileDna.gearFormat.editingSoftwareLabel')}
              </span>
              <div className="flex flex-wrap gap-1.5">
                {EDITING_SOFTWARE_OPTIONS.map((nle) => (
                  <button
                    key={nle}
                    type="button"
                    data-testid={`gear-nle-${nle.toLowerCase().replace(/\s+/g, '-')}`}
                    onClick={() => updatePersonalization('gearFormat', { editingSoftware: nle })}
                    className={`px-3 py-1.5 rounded-full text-xs font-medium cursor-pointer transition-all ${
                      gear.editingSoftware === nle
                        ? 'bg-cyan-400 text-[#090B0E] font-semibold'
                        : 'bg-[#07090D] border border-white/[0.08] text-[#94A3B8] hover:text-white'
                    }`}
                  >
                    {nle === 'Other' ? t('settings:profileDna.gearFormat.otherMobileApp') : nle}
                  </button>
                ))}
              </div>
            </div>

            {/* Default Audio Export Format */}
            <div className="space-y-2">
              <span className="text-[11px] font-mono uppercase tracking-wider text-[#94A3B8]">
                {t('settings:profileDna.gearFormat.audioDownloadLabel')}
              </span>
              <div className="flex items-center gap-2">
                {(['m4a', 'wav'] as const).map((fmt) => (
                  <button
                    key={fmt}
                    type="button"
                    data-testid={`gear-audio-${fmt}`}
                    onClick={() =>
                      updatePersonalization('gearFormat', { defaultAudioFormat: fmt })
                    }
                    className={`flex-1 py-2 px-3 rounded-2xl text-xs font-mono font-semibold cursor-pointer transition-all ${
                      gear.defaultAudioFormat === fmt
                        ? 'bg-sky-500 text-[#090B0E]'
                        : 'bg-[#07090D] border border-white/[0.08] text-[#94A3B8] hover:text-white'
                    }`}
                  >
                    {fmt === 'm4a'
                      ? t('settings:profileDna.gearFormat.audioStandard')
                      : t('settings:profileDna.gearFormat.audioUncompressed')}
                  </button>
                ))}
              </div>
            </div>

            {/* Speaking Pace WPM */}
            <div className="space-y-2">
              <span className="text-[11px] font-mono uppercase tracking-wider text-[#94A3B8]">
                {t('settings:profileDna.gearFormat.speakingPaceLabel')}
              </span>
              <div className="grid grid-cols-3 gap-1.5">
                {([
                  { wpm: 125 as SpeakingPaceWpm, label: t('settings:profileDna.gearFormat.paceCalm') },
                  { wpm: 150 as SpeakingPaceWpm, label: t('settings:profileDna.gearFormat.paceNormal') },
                  { wpm: 175 as SpeakingPaceWpm, label: t('settings:profileDna.gearFormat.paceFast') },
                ]).map((opt) => (
                  <button
                    key={opt.wpm}
                    type="button"
                    data-testid={`gear-wpm-${opt.wpm}`}
                    onClick={() =>
                      updatePersonalization('gearFormat', { speakingPaceWpm: opt.wpm })
                    }
                    className={`py-2 px-2 rounded-2xl text-[11px] font-semibold cursor-pointer transition-all ${
                      gear.speakingPaceWpm === opt.wpm
                        ? 'bg-cyan-400 text-[#090B0E]'
                        : 'bg-[#07090D] border border-white/[0.08] text-[#94A3B8] hover:text-white'
                    }`}
                  >
                    {opt.label}
                  </button>
                ))}
              </div>
            </div>
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-2 gap-5 pt-2 border-t border-white/[0.06]">
            {/* Primary Video Format */}
            <div className="space-y-2">
              <span className="text-[11px] font-mono uppercase tracking-wider text-[#94A3B8]">
                {t('settings:profileDna.gearFormat.primaryFormatLabel')}
              </span>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                {GEAR_PRIMARY_FORMAT_OPTIONS.map((fmt) => (
                  <button
                    key={fmt.id}
                    type="button"
                    data-testid={`gear-format-${fmt.id}`}
                    onClick={() =>
                      updatePersonalization('gearFormat', { primaryFormat: fmt.id })
                    }
                    className={`text-left rounded-2xl p-3 border transition-all cursor-pointer ${
                      gear.primaryFormat === fmt.id
                        ? 'bg-sky-500/15 border-sky-400/50 text-sky-200'
                        : 'bg-[#07090D] border-white/[0.08] text-[#CBD5E1] hover:border-white/[0.2]'
                    }`}
                  >
                    <div className="text-xs font-semibold">
                      {t(`settings:profileDna.gearFormat.formats.${fmt.id}.label`)}
                    </div>
                    <div className="text-[11px] text-[#94A3B8] mt-0.5">
                      {t(`settings:profileDna.gearFormat.formats.${fmt.id}.hint`)}
                    </div>
                  </button>
                ))}
              </div>
            </div>

            {/* Default Script Runtime */}
            <div className="space-y-2">
              <span className="text-[11px] font-mono uppercase tracking-wider text-[#94A3B8]">
                {t('settings:profileDna.gearFormat.defaultRuntimeLabel')}
              </span>
              <div className="grid grid-cols-5 gap-2">
                {([20, 30, 45, 60, 90] as DefaultRuntimeSec[]).map((sec) => (
                  <button
                    key={sec}
                    type="button"
                    data-testid={`gear-runtime-${sec}`}
                    onClick={() =>
                      updatePersonalization('gearFormat', { defaultRuntimeSec: sec })
                    }
                    className={`py-2.5 rounded-2xl text-xs font-mono font-semibold cursor-pointer transition-all ${
                      gear.defaultRuntimeSec === sec
                        ? 'bg-sky-500 text-[#090B0E]'
                        : 'bg-[#07090D] border border-white/[0.08] text-[#94A3B8] hover:text-white'
                    }`}
                  >
                    {t('settings:profileDna.gearFormat.secondsShort', { sec })}
                  </button>
                ))}
              </div>
              <p className="text-[11px] text-[#64748B] pt-1">
                {t('settings:profileDna.gearFormat.runtimeNote')}
              </p>
            </div>
          </div>
        </section>
      )}

      {/* ============================================================
          TAB 3: VISUAL KIT
          ============================================================ */}
      {activeSubTab === 'visual-kit' && (
        <div
          data-testid="dna-panel-visual-kit"
          className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-start"
        >
          <section className="lg:col-span-7 rounded-2xl bg-[#111215] border border-white/[0.09] p-5 md:p-6 space-y-5">
            <div className="flex items-center gap-2.5 pb-4 border-b border-white/[0.06]">
              <div className="w-8 h-8 rounded-2xl bg-cyan-500/15 border border-cyan-400/30 flex items-center justify-center">
                <Layers className="w-4 h-4 text-cyan-400" />
              </div>
              <div>
                <h2 className="text-sm font-semibold text-[#F8FAFC]">
                  {t('settings:profileDna.visualKit.title')}
                </h2>
                <p className="text-xs text-[#94A3B8]">
                  {t('settings:profileDna.visualKit.subtitle')}
                </p>
              </div>
            </div>

            {/* Colors */}
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <label className="space-y-1.5">
                <span className="text-[11px] font-mono uppercase tracking-wider text-[#94A3B8]">
                  {t('settings:profileDna.visualKit.primaryAccentLabel')}
                </span>
                <div className="flex items-center gap-2 rounded-2xl border border-white/[0.08] bg-[#07090D] px-3 py-2">
                  <input
                    type="color"
                    value={visualKit.primaryAccentHex}
                    onChange={(e) =>
                      updatePersonalization('visualKit', {
                        primaryAccentHex: e.target.value.toUpperCase(),
                      })
                    }
                    className="w-7 h-7 rounded-lg bg-transparent border-0 cursor-pointer"
                  />
                  <input
                    type="text"
                    value={visualKit.primaryAccentHex}
                    onChange={(e) =>
                      updatePersonalization('visualKit', { primaryAccentHex: e.target.value })
                    }
                    className="flex-1 bg-transparent font-mono text-xs text-[#F8FAFC] focus:outline-none uppercase"
                  />
                </div>
              </label>

              <label className="space-y-1.5">
                <span className="text-[11px] font-mono uppercase tracking-wider text-[#94A3B8]">
                  {t('settings:profileDna.visualKit.secondaryAccentLabel')}
                </span>
                <div className="flex items-center gap-2 rounded-2xl border border-white/[0.08] bg-[#07090D] px-3 py-2">
                  <input
                    type="color"
                    value={visualKit.secondaryAccentHex}
                    onChange={(e) =>
                      updatePersonalization('visualKit', {
                        secondaryAccentHex: e.target.value.toUpperCase(),
                      })
                    }
                    className="w-7 h-7 rounded-lg bg-transparent border-0 cursor-pointer"
                  />
                  <input
                    type="text"
                    value={visualKit.secondaryAccentHex}
                    onChange={(e) =>
                      updatePersonalization('visualKit', { secondaryAccentHex: e.target.value })
                    }
                    className="flex-1 bg-transparent font-mono text-xs text-[#F8FAFC] focus:outline-none uppercase"
                  />
                </div>
              </label>
            </div>

            {/* Font Pairing */}
            <div className="block space-y-1.5">
              <span className="text-[11px] font-mono uppercase tracking-wider text-[#94A3B8]">
                {t('settings:profileDna.visualKit.typographyLabel')}
              </span>
              <ObsidianSelect
                ariaLabel={t('settings:profileDna.visualKit.typographyLabel')}
                data-testid="visual-kit-font-select"
                value={visualKit.fontPairingId}
                onChange={(nextVal) =>
                  updatePersonalization('visualKit', { fontPairingId: nextVal })
                }
                options={(['editorial', 'bold', 'modern', 'warm'] as const).flatMap((cat) =>
                  CAROUSEL_FONT_COMBINATIONS.filter((c) => c.category === cat).map((combo) => ({
                    value: combo.id,
                    label: `${combo.name} — ${combo.headlineFont} + ${combo.bodyFont} (${combo.vibeTag})`,
                    group: t(`settings:profileDna.visualKit.fontGroups.${cat}`),
                  }))
                )}
              />
            </div>

            {/* Aspect Ratio & Slide Count & Scrim */}
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
              <div className="space-y-1.5">
                <span className="text-[11px] font-mono uppercase tracking-wider text-[#94A3B8]">
                  {t('settings:profileDna.visualKit.aspectRatioLabel')}
                </span>
                <div className="flex gap-1.5">
                  {(['4:5', '3:4', '16:9'] as VisualKitAspectRatio[]).map((ratio) => (
                    <button
                      key={ratio}
                      type="button"
                      onClick={() =>
                        updatePersonalization('visualKit', { defaultAspectRatio: ratio })
                      }
                      className={`flex-1 py-2 rounded-xl text-xs font-mono font-semibold cursor-pointer ${
                        visualKit.defaultAspectRatio === ratio
                          ? 'bg-cyan-400 text-[#090B0E]'
                          : 'bg-[#07090D] border border-white/[0.08] text-[#94A3B8]'
                      }`}
                    >
                      {ratio}
                    </button>
                  ))}
                </div>
              </div>

              <div className="space-y-1.5">
                <span className="text-[11px] font-mono uppercase tracking-wider text-[#94A3B8]">
                  {t('settings:profileDna.visualKit.defaultSlidesLabel')}
                </span>
                <div className="flex gap-1.5">
                  {([5, 7, 10] as VisualKitSlideCount[]).map((count) => (
                    <button
                      key={count}
                      type="button"
                      onClick={() =>
                        updatePersonalization('visualKit', { defaultSlideCount: count })
                      }
                      className={`flex-1 py-2 rounded-xl text-xs font-mono font-semibold cursor-pointer ${
                        visualKit.defaultSlideCount === count
                          ? 'bg-sky-500 text-[#090B0E]'
                          : 'bg-[#07090D] border border-white/[0.08] text-[#94A3B8]'
                      }`}
                    >
                      {count}
                    </button>
                  ))}
                </div>
              </div>

              <div className="space-y-1.5">
                <span className="text-[11px] font-mono uppercase tracking-wider text-[#94A3B8]">
                  {t('settings:profileDna.visualKit.scrimDarknessLabel')}
                </span>
                <div className="flex gap-1.5">
                  {(['subtle', 'balanced', 'deep'] as ScrimIntensity[]).map((scrim) => (
                    <button
                      key={scrim}
                      type="button"
                      onClick={() =>
                        updatePersonalization('visualKit', { scrimIntensity: scrim })
                      }
                      className={`flex-1 py-2 rounded-xl text-[11px] font-medium cursor-pointer ${
                        visualKit.scrimIntensity === scrim
                          ? 'bg-sky-500 text-[#090B0E] font-semibold'
                          : 'bg-[#07090D] border border-white/[0.08] text-[#94A3B8]'
                      }`}
                    >
                      {t(`settings:profileDna.visualKit.scrimLevels.${scrim}`)}
                    </button>
                  ))}
                </div>
              </div>
            </div>

            {/* Watermark Handle + Toggle */}
            <div className="pt-2 border-t border-white/[0.06] flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <label className="flex-1 space-y-1.5">
                <span className="text-[11px] font-mono uppercase tracking-wider text-[#94A3B8]">
                  {t('settings:profileDna.visualKit.watermarkHandleLabel')}
                </span>
                <input
                  type="text"
                  value={visualKit.watermarkHandle}
                  onChange={(e) =>
                    updatePersonalization('visualKit', { watermarkHandle: e.target.value })
                  }
                  placeholder={t('settings:profileDna.brandIdentity.handlePlaceholder')}
                  className="w-full rounded-2xl border border-white/[0.08] bg-[#07090D] px-3.5 py-2 text-base md:text-xs text-[#F8FAFC] placeholder:text-[#475569] focus:border-cyan-400/60 focus:outline-none"
                />
              </label>

              <button
                type="button"
                onClick={() =>
                  updatePersonalization('visualKit', { showWatermark: !visualKit.showWatermark })
                }
                className={`mt-4 inline-flex items-center gap-2 px-4 py-2 rounded-full border text-xs font-medium cursor-pointer transition-all ${
                  visualKit.showWatermark
                    ? 'bg-cyan-500/15 border-cyan-400/40 text-cyan-200'
                    : 'bg-white/[0.04] border-white/[0.08] text-[#94A3B8]'
                }`}
              >
                <span
                  className={`w-2 h-2 rounded-full ${
                    visualKit.showWatermark ? 'bg-cyan-400' : 'bg-[#475569]'
                  }`}
                />
                <span>{t('settings:profileDna.visualKit.showWatermarkBtn')}</span>
              </button>
            </div>
          </section>

          <div className="lg:col-span-5">
            <CreatorVisualKitPreview
              visualKit={visualKit}
              profileName={draft.brandIdentity.brandName || draft.name}
              niche={draft.niche}
              instagramHandle={draft.instagramHandle}
            />
          </div>
        </div>
      )}

      {/* ============================================================
          TAB 4: CHANNELS & RHYTHM
          ============================================================ */}
      {activeSubTab === 'channels-rhythm' && (
        <section
          data-testid="dna-panel-channels-rhythm"
          className="rounded-2xl bg-[#111215] border border-white/[0.09] p-5 md:p-6 space-y-6"
        >
          <div className="flex items-center gap-2.5 pb-4 border-b border-white/[0.06]">
            <div className="w-8 h-8 rounded-2xl bg-sky-500/15 border border-sky-400/30 flex items-center justify-center">
              <Calendar className="w-4 h-4 text-sky-400" />
            </div>
            <div>
              <h2 className="text-sm font-semibold text-[#F8FAFC]">
                {t('settings:profileDna.channelsRhythm.title')}
              </h2>
              <p className="text-xs text-[#94A3B8]">
                {t('settings:profileDna.channelsRhythm.subtitle')}
              </p>
            </div>
          </div>

          {/* Active Platforms */}
          <div className="space-y-2">
            <div className="flex items-center justify-between gap-2">
              <span className="text-[11px] font-mono uppercase tracking-wider text-[#94A3B8]">
                {t('settings:profileDna.channelsRhythm.activeChannelsLabel')}
              </span>
              {platformGuardNote && (
                <span className="text-xs text-sky-300">{platformGuardNote}</span>
              )}
            </div>
            <div className="flex flex-wrap gap-2">
              {ACTIVE_PLATFORM_OPTIONS.map((plat) => {
                const selected = channels.activePlatforms.includes(plat.id);
                return (
                  <button
                    key={plat.id}
                    type="button"
                    data-testid={`channel-platform-${plat.id}`}
                    onClick={() => handleTogglePlatform(plat.id)}
                    className={`px-4 py-2 rounded-full text-xs font-medium transition-none cursor-pointer ${
                      selected
                        ? 'bg-sky-500 text-[#090B0E] font-semibold'
                        : 'bg-[#07090D] border border-white/[0.08] text-[#94A3B8] hover:text-white'
                    }`}
                  >
                    {plat.label}
                  </button>
                );
              })}
            </div>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-5 pt-2 border-t border-white/[0.06]">
            {/* Default IG List Format */}
            <div className="space-y-2">
              <span className="text-[11px] font-mono uppercase tracking-wider text-[#94A3B8]">
                {t('settings:profileDna.channelsRhythm.igCaptionFormatLabel')}
              </span>
              <div className="grid grid-cols-3 gap-2">
                {([
                  { id: 'emoji' as IgListFormat, label: t('settings:profileDna.channelsRhythm.igFormats.emoji') },
                  { id: 'steps' as IgListFormat, label: t('settings:profileDna.channelsRhythm.igFormats.steps') },
                  { id: 'minimal' as IgListFormat, label: t('settings:profileDna.channelsRhythm.igFormats.minimal') },
                ]).map((opt) => (
                  <button
                    key={opt.id}
                    type="button"
                    onClick={() =>
                      updatePersonalization('channelsRhythm', { igListFormat: opt.id })
                    }
                    className={`py-2 px-2.5 rounded-2xl text-[11px] sm:text-xs font-medium whitespace-nowrap transition-none cursor-pointer ${
                      channels.igListFormat === opt.id
                        ? 'bg-cyan-400 text-[#090B0E] font-semibold'
                        : 'bg-[#07090D] border border-white/[0.08] text-[#94A3B8]'
                    }`}
                  >
                    {opt.label}
                  </button>
                ))}
              </div>
            </div>

            {/* Hashtag Strategy */}
            <div className="space-y-2">
              <span className="text-[11px] font-mono uppercase tracking-wider text-[#94A3B8]">
                {t('settings:profileDna.channelsRhythm.hashtagStrategyLabel')}
              </span>
              <div className="grid grid-cols-3 gap-2">
                {([
                  { id: 'none' as HashtagStrategy, label: t('settings:profileDna.channelsRhythm.hashtagStrategies.none') },
                  { id: 'niche_3_5' as HashtagStrategy, label: t('settings:profileDna.channelsRhythm.hashtagStrategies.niche_3_5') },
                  { id: 'full' as HashtagStrategy, label: t('settings:profileDna.channelsRhythm.hashtagStrategies.full') },
                ]).map((opt) => (
                  <button
                    key={opt.id}
                    type="button"
                    onClick={() =>
                      updatePersonalization('channelsRhythm', { hashtagStrategy: opt.id })
                    }
                    className={`py-2 px-2.5 rounded-2xl text-[11px] sm:text-xs font-medium whitespace-nowrap transition-none cursor-pointer ${
                      channels.hashtagStrategy === opt.id
                        ? 'bg-cyan-400 text-[#090B0E] font-semibold'
                        : 'bg-[#07090D] border border-white/[0.08] text-[#94A3B8]'
                    }`}
                  >
                    {opt.label}
                  </button>
                ))}
              </div>
            </div>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-3 gap-5 pt-2 border-t border-white/[0.06]">
            {/* Weekly Goal Stepper */}
            <div className="space-y-2">
              <span className="text-[11px] font-mono uppercase tracking-wider text-[#94A3B8]">
                {t('settings:profileDna.channelsRhythm.weeklyGoalLabel')}
              </span>
              <div className="flex items-center gap-3 rounded-2xl border border-white/[0.08] bg-[#07090D] px-3 py-2">
                <button
                  type="button"
                  onClick={() =>
                    updatePersonalization('channelsRhythm', {
                      weeklyPostingGoal: Math.max(1, channels.weeklyPostingGoal - 1),
                    })
                  }
                  className="w-8 h-8 rounded-xl bg-white/[0.06] text-white font-semibold hover:bg-white/[0.12] cursor-pointer"
                >
                  −
                </button>
                <span className="flex-1 text-center font-mono text-sm font-semibold text-sky-300">
                  {t('settings:profileDna.channelsRhythm.postsPerWeek', {
                    count: channels.weeklyPostingGoal,
                  })}
                </span>
                <button
                  type="button"
                  onClick={() =>
                    updatePersonalization('channelsRhythm', {
                      weeklyPostingGoal: Math.min(14, channels.weeklyPostingGoal + 1),
                    })
                  }
                  className="w-8 h-8 rounded-xl bg-white/[0.06] text-white font-semibold hover:bg-white/[0.12] cursor-pointer"
                >
                  +
                </button>
              </div>
            </div>

            {/* Default Posting Time */}
            <label className="space-y-2">
              <span className="text-[11px] font-mono uppercase tracking-wider text-[#94A3B8]">
                {t('settings:profileDna.channelsRhythm.defaultPostingTimeLabel')}
              </span>
              <input
                type="time"
                value={channels.defaultPostingTime}
                onChange={(e) =>
                  updatePersonalization('channelsRhythm', {
                    defaultPostingTime: e.target.value,
                  })
                }
                className="w-full rounded-2xl border border-white/[0.08] bg-[#07090D] px-3.5 py-2.5 font-mono text-sm text-[#F8FAFC] focus:border-sky-400/60 focus:outline-none"
              />
            </label>

            {/* Preferred Filming Days */}
            <div className="space-y-2">
              <span className="text-[11px] font-mono uppercase tracking-wider text-[#94A3B8]">
                {t('settings:profileDna.channelsRhythm.preferredFilmingDaysLabel')}
              </span>
              <div className="grid grid-cols-7 gap-1.5">
                {WEEKDAY_CODES.map((day) => {
                  const selected = channels.preferredFilmingDays.includes(day);
                  return (
                    <button
                      key={day}
                      type="button"
                      onClick={() => handleToggleFilmingDay(day)}
                      className={`py-1.5 px-1 rounded-xl text-[11px] font-mono text-center cursor-pointer transition-colors ${
                        selected
                          ? 'bg-sky-500 text-[#090B0E] font-semibold'
                          : 'bg-[#07090D] border border-white/[0.08] text-[#94A3B8] hover:border-white/[0.18]'
                      }`}
                    >
                      {t(`settings:profileDna.channelsRhythm.weekdays.${day}`)}
                    </button>
                  );
                })}
              </div>
            </div>
          </div>

          {/* Content Mix Ratios */}
          <div className="pt-2 border-t border-white/[0.06] space-y-2">
            <div className="flex items-center justify-between text-xs">
              <span className="text-[11px] font-mono uppercase tracking-wider text-[#94A3B8]">
                {t('settings:profileDna.channelsRhythm.funnelMixLabel')}
              </span>
              <span className="font-mono text-[#64748B]">
                {t('settings:profileDna.channelsRhythm.funnelTotal', { total: mixTotal })}
              </span>
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              {([
                {
                  key: 'attract',
                  label: t('settings:profileDna.channelsRhythm.funnelAttract'),
                  color: 'text-sky-300',
                },
                {
                  key: 'nurture',
                  label: t('settings:profileDna.channelsRhythm.funnelNurture'),
                  color: 'text-cyan-300',
                },
                {
                  key: 'positioning',
                  label: t('settings:profileDna.channelsRhythm.funnelPositioning'),
                  color: 'text-emerald-300',
                },
              ] as const).map((item) => (
                <label
                  key={item.key}
                  className="rounded-2xl bg-[#07090D] border border-white/[0.08] p-3 flex items-center justify-between gap-2"
                >
                  <span className={`text-xs font-medium ${item.color}`}>{item.label}</span>
                  <input
                    type="number"
                    min={0}
                    max={100}
                    value={channels.contentMix[item.key]}
                    onChange={(e) =>
                      updatePersonalization('channelsRhythm', {
                        contentMix: {
                          ...channels.contentMix,
                          [item.key]: Math.max(0, Math.min(100, Number(e.target.value) || 0)),
                        },
                      })
                    }
                    className="w-16 rounded-xl bg-[#11161F] border border-white/[0.1] px-2 py-1 text-right font-mono text-xs text-white focus:outline-none"
                  />
                </label>
              ))}
            </div>
          </div>
        </section>
      )}

      {/* ============================================================
          TAB 5: AI & WORKSPACE
          ============================================================ */}
      {activeSubTab === 'ai-workspace' && (
        <div data-testid="dna-panel-ai-workspace" className="space-y-5">
          <section className="rounded-2xl bg-[#111215] border border-white/[0.09] p-5 md:p-6 space-y-6">
            <div className="flex items-center gap-2.5 pb-4 border-b border-white/[0.06]">
              <div className="w-8 h-8 rounded-2xl bg-cyan-500/15 border border-cyan-400/30 flex items-center justify-center">
                <Bot className="w-4 h-4 text-cyan-400" />
              </div>
              <div>
                <h2 className="text-sm font-semibold text-[#F8FAFC]">
                  {t('settings:profileDna.aiWorkspace.title')}
                </h2>
                <p className="text-xs text-[#94A3B8]">
                  {t('settings:profileDna.aiWorkspace.subtitle')}
                </p>
              </div>
            </div>

            {onToggleAdvancedMode && (
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 rounded-2xl bg-[#0B0E11] border border-white/[0.08] p-4">
                <div className="space-y-1 min-w-0">
                  <div className="text-sm font-semibold text-[#F3F5F7]">
                    {t('settings:profileDna.aiWorkspace.advancedStudiosTitle')}
                  </div>
                  <p className="text-xs text-[#8D99A6]">
                    {advancedMode
                      ? t('settings:profileDna.aiWorkspace.advancedStudiosOnDesc')
                      : t('settings:profileDna.aiWorkspace.advancedStudiosOffDesc')}
                  </p>
                </div>
                <button
                  type="button"
                  role="switch"
                  aria-checked={advancedMode}
                  data-testid="dna-advanced-mode-toggle"
                  onClick={() => onToggleAdvancedMode(!advancedMode)}
                  className="inline-flex items-center gap-2.5 min-h-[44px] px-3.5 py-2 rounded-xl bg-[#191a1f] border border-white/[0.09] hover:border-white/[0.16] cursor-pointer shrink-0"
                >
                  <span className="text-xs font-medium text-[#f7f8f8] whitespace-nowrap">
                    {advancedMode
                      ? t('settings:profileDna.aiWorkspace.fullSuite')
                      : t('settings:profileDna.aiWorkspace.coreLoop')}
                  </span>
                  <span
                    aria-hidden="true"
                    className={`relative inline-flex h-5 w-9 shrink-0 items-center rounded-full transition-colors ${
                      advancedMode ? 'bg-[#7c3aed]' : 'bg-white/[0.16]'
                    }`}
                  >
                    <span
                      className={`inline-block h-3.5 w-3.5 transform rounded-full bg-[#ffffff] transition-transform ${
                        advancedMode ? 'translate-x-[18px]' : 'translate-x-[3px]'
                      }`}
                    />
                  </span>
                </button>
              </div>
            )}

            <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
              {/* DM Auto-Pilot Mode */}
              <div className="space-y-2">
                <span className="text-[11px] font-mono uppercase tracking-wider text-[#94A3B8]">
                  {t('settings:profileDna.aiWorkspace.dmAutopilotLabel')}
                </span>
                <div className="grid grid-cols-2 gap-2">
                  {([
                    { id: 'default' as DmAutopilotMode, label: t('settings:profileDna.aiWorkspace.dmAutopilotModes.default') },
                    { id: 'hook' as DmAutopilotMode, label: t('settings:profileDna.aiWorkspace.dmAutopilotModes.hook') },
                    { id: 'lighting' as DmAutopilotMode, label: t('settings:profileDna.aiWorkspace.dmAutopilotModes.lighting') },
                    { id: 'board' as DmAutopilotMode, label: t('settings:profileDna.aiWorkspace.dmAutopilotModes.board') },
                  ]).map((opt) => (
                    <button
                      key={opt.id}
                      type="button"
                      data-testid={`dm-autopilot-${opt.id}`}
                      onClick={() =>
                        updatePersonalization('aiWorkspace', { dmAutopilotMode: opt.id })
                      }
                      className={`py-2.5 px-3 rounded-2xl text-xs font-medium text-left cursor-pointer transition-none ${
                        aiWs.dmAutopilotMode === opt.id
                          ? 'bg-cyan-400 text-[#090B0E] font-semibold'
                          : 'bg-[#07090D] border border-white/[0.08] text-[#CBD5E1]'
                      }`}
                    >
                      {opt.label}
                    </button>
                  ))}
                </div>
              </div>

              {/* DM Preferred Production Formats */}
              <div className="space-y-2">
                <span className="text-[11px] font-mono uppercase tracking-wider text-[#94A3B8]">
                  {t('settings:profileDna.aiWorkspace.dmPreferredFormatsLabel')}
                </span>
                <div className="grid grid-cols-2 gap-2">
                  {GEAR_PRIMARY_FORMAT_OPTIONS.map((fmt) => {
                    const active = aiWs.dmPreferredFormats.includes(fmt.id);
                    return (
                      <button
                        key={fmt.id}
                        type="button"
                        onClick={() => handleToggleDmFormat(fmt.id)}
                        className={`py-2.5 px-3 rounded-2xl text-xs font-medium text-left cursor-pointer transition-none ${
                          active
                            ? 'bg-sky-500/20 border border-sky-400/50 text-sky-200'
                            : 'bg-[#07090D] border border-white/[0.08] text-[#94A3B8]'
                        }`}
                      >
                        {t(`settings:profileDna.gearFormat.formats.${fmt.id}.label`)}
                      </button>
                    );
                  })}
                </div>
              </div>
            </div>

            <div className="grid grid-cols-1 lg:grid-cols-2 gap-5 pt-2 border-t border-white/[0.06]">
              {/* Coaching Style */}
              <div className="space-y-2">
                <span className="text-[11px] font-mono uppercase tracking-wider text-[#94A3B8]">
                  {t('settings:profileDna.aiWorkspace.coachingStyleLabel')}
                </span>
                <div className="grid grid-cols-3 gap-2">
                  {([
                    { id: 'direct_director' as CoachingStyle, label: t('settings:profileDna.aiWorkspace.coachingStyles.direct_director') },
                    { id: 'calm_strategist' as CoachingStyle, label: t('settings:profileDna.aiWorkspace.coachingStyles.calm_strategist') },
                    { id: 'fast_executor' as CoachingStyle, label: t('settings:profileDna.aiWorkspace.coachingStyles.fast_executor') },
                  ]).map((opt) => (
                    <button
                      key={opt.id}
                      type="button"
                      onClick={() =>
                        updatePersonalization('aiWorkspace', { coachingStyle: opt.id })
                      }
                      className={`py-2 px-3 rounded-2xl text-xs font-medium cursor-pointer ${
                        aiWs.coachingStyle === opt.id
                          ? 'bg-sky-500 text-[#090B0E] font-semibold'
                          : 'bg-[#07090D] border border-white/[0.08] text-[#94A3B8]'
                      }`}
                    >
                      {opt.label}
                    </button>
                  ))}
                </div>
              </div>

              {/* Desktop Default Start Page */}
              <div className="space-y-2">
                <span className="text-[11px] font-mono uppercase tracking-wider text-[#94A3B8]">
                  {t('settings:profileDna.aiWorkspace.defaultStartPageLabel')}
                </span>
                <ObsidianSelect
                  ariaLabel={t('settings:profileDna.aiWorkspace.defaultStartPageAria')}
                  data-testid="default-start-page-select"
                  value={aiWs.defaultStartPage}
                  onChange={(nextVal) =>
                    updatePersonalization('aiWorkspace', {
                      defaultStartPage: nextVal as DefaultStartPageId,
                    })
                  }
                  options={[
                    { value: 'discover', label: t('settings:profileDna.aiWorkspace.startPages.discover') },
                    { value: 'pulse', label: t('settings:profileDna.aiWorkspace.startPages.pulse') },
                    { value: 'studio', label: t('settings:profileDna.aiWorkspace.startPages.studio') },
                    { value: 'script-studio', label: t('settings:profileDna.aiWorkspace.startPages.script-studio') },
                    { value: 'brainstorm', label: t('settings:profileDna.aiWorkspace.startPages.brainstorm') },
                    { value: 'pipeline', label: t('settings:profileDna.aiWorkspace.startPages.pipeline') },
                  ]}
                />
              </div>
            </div>

            {/* Viral Pattern Mode (Respect & Debate Style Lock) */}
            <div className="pt-3 border-t border-white/[0.06] grid grid-cols-1 lg:grid-cols-2 gap-4 items-start">
              <div className="space-y-2">
                <span className="text-[11px] font-mono uppercase tracking-wider text-[#94A3B8]">
                  {t('settings:profileDna.aiWorkspace.viralPatternModeLabel')}
                </span>
                <ObsidianSelect
                  ariaLabel={t('settings:profileDna.aiWorkspace.viralPatternModeAria')}
                  data-testid="viral-pattern-mode-select"
                  value={aiWs.viralPatternMode || DEFAULT_VIRAL_PATTERN_MODE}
                  onChange={(nextVal) =>
                    updatePersonalization('aiWorkspace', {
                      viralPatternMode: nextVal as ViralPatternMode,
                    })
                  }
                  options={VIRAL_PATTERN_MODE_OPTIONS.map((opt) => ({
                    value: opt.value,
                    label: t(`settings:profileDna.aiWorkspace.viralPatternModes.${opt.value}.label`),
                  }))}
                />
              </div>
              <div className="rounded-2xl bg-[#07090D] border border-white/[0.08] px-3.5 py-2.5 text-xs text-[#94A3B8] leading-relaxed lg:mt-6">
                {t(
                  `settings:profileDna.aiWorkspace.viralPatternModes.${
                    (
                      VIRAL_PATTERN_MODE_OPTIONS.find(
                        (o) => o.value === (aiWs.viralPatternMode || DEFAULT_VIRAL_PATTERN_MODE)
                      ) || VIRAL_PATTERN_MODE_OPTIONS[0]
                    ).value
                  }.description`
                )}
              </div>
            </div>

            {/* Learned Niche Playbook (Read-Only, Desktop Only) */}
            <div
              className="hidden md:block pt-3 border-t border-white/[0.06]"
              data-testid="learned-niche-playbook-card"
            >
              <div className="rounded-2xl bg-[#07090D] border border-white/[0.08] p-4 space-y-3">
                <div className="flex items-center justify-between gap-3">
                  <div className="flex items-center gap-2.5 min-w-0">
                    <div className="w-7 h-7 rounded-xl bg-sky-500/10 border border-sky-400/25 flex items-center justify-center shrink-0">
                      <Brain className="w-3.5 h-3.5 text-violet-400" />
                    </div>
                    <div className="min-w-0">
                      <div className="flex items-center gap-2 flex-wrap">
                        <span className="text-xs font-semibold text-[#F8FAFC]">
                          {t('settings:profileDna.aiWorkspace.playbook.title')}
                        </span>
                        <span className="text-[10px] font-mono uppercase tracking-wider text-[#64748B]">
                          {t('settings:profileDna.aiWorkspace.playbook.readOnlyBadge')}
                        </span>
                        {(learnedPlaybookStatus === 'empty' || learnedPlaybookStatus === 'learning') &&
                          learnedPersonalWinnersCount > 0 && (
                            <span
                              data-testid="personal-winners-active-badge"
                              className="inline-flex items-center px-2 py-0.5 rounded-md bg-emerald-500/10 border border-emerald-400/20 text-[10px] font-medium text-emerald-300"
                            >
                              {t('settings:profileDna.aiWorkspace.playbook.personalWinnersActive', {
                                count: learnedPersonalWinnersCount,
                              })}
                            </span>
                          )}
                      </div>
                      {learnedPlaybookStatus === 'active' && learnedPlaybook && (
                        <p className="text-[11px] text-[#94A3B8] truncate">
                          {learnedPlaybook.niche_label
                            ? getLocalizedNicheLabel(learnedPlaybook.niche_label, t)
                            : t('settings:profileDna.aiWorkspace.playbook.activeNicheFallback')}{' '}
                          ·{' '}
                          {t('settings:profileDna.aiWorkspace.playbook.analyzedVideosSummary', {
                            count: Number(learnedPlaybook.videos_analyzed || 0),
                          })}
                          {Number(learnedPlaybook.personal_winners_count || 0) > 0
                            ? ` · ${t('settings:profileDna.aiWorkspace.playbook.personalWinnersSummary', {
                                count: Number(learnedPlaybook.personal_winners_count || 0),
                              })}`
                            : ''}
                          {learnedPlaybook.updated_at
                            ? ` · ${t('settings:profileDna.aiWorkspace.playbook.updatedDate', {
                                date: formatShortDate(learnedPlaybook.updated_at, language),
                              })}`
                            : ''}
                        </p>
                      )}
                    </div>
                  </div>

                  <div className="flex items-center gap-2 shrink-0">
                    {learnedPlaybookStatus === 'active' && learnedPlaybook && (
                      <button
                        type="button"
                        data-testid="toggle-playbook-details-btn"
                        onClick={() => setPlaybookCollapsed((prev) => !prev)}
                        className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-xl bg-[#11161F] border border-white/[0.08] text-[11px] font-medium text-[#CBD5E1] hover:border-white/20 cursor-pointer transition-colors"
                      >
                        <span>
                          {playbookCollapsed
                            ? t('settings:profileDna.aiWorkspace.playbook.inspectPatternsBtn')
                            : t('settings:profileDna.aiWorkspace.playbook.collapseBtn')}
                        </span>
                        {playbookCollapsed ? (
                          <ChevronDown className="w-3.5 h-3.5" />
                        ) : (
                          <ChevronUp className="w-3.5 h-3.5" />
                        )}
                      </button>
                    )}
                    <button
                      type="button"
                      aria-label={t('settings:profileDna.aiWorkspace.playbook.refreshAria')}
                      data-testid="refresh-learned-playbook-btn"
                      disabled={!isSignedInForPlaybook || isLoadingPlaybook}
                      onClick={() => {
                        manualPlaybookRefreshRef.current = true;
                        setPlaybookReloadTick((n) => n + 1);
                      }}
                      className="p-1.5 rounded-xl bg-[#11161F] border border-white/[0.08] text-[#94A3B8] hover:text-white hover:border-white/20 disabled:opacity-40 cursor-pointer transition-colors"
                    >
                      <RefreshCw
                        className={`w-3.5 h-3.5 ${isLoadingPlaybook ? 'animate-spin text-sky-400' : ''}`}
                      />
                    </button>
                  </div>
                </div>

                {learnedPlaybookStatus === 'learning' && (
                  <div className="flex items-center gap-2.5 rounded-xl bg-[#0D1117] border border-sky-500/20 px-3 py-2 text-xs text-sky-200">
                    <Loader2 className="w-3.5 h-3.5 animate-spin text-sky-400 shrink-0" />
                    <span>
                      {t('settings:profileDna.aiWorkspace.playbook.learningInProgress', {
                        completed: learnedActiveJob?.completedVideos ?? 0,
                        target: learnedActiveJob?.targetVideos ?? 30,
                        nicheSuffix: learnedActiveJob?.nicheLabel
                          ? ` · ${getLocalizedNicheLabel(learnedActiveJob.nicheLabel, t)}`
                          : '',
                      })}
                    </span>
                  </div>
                )}

                {learnedPlaybookStatus === 'empty' && !isLoadingPlaybook && (
                  <p className="text-xs text-[#64748B]">
                    {t('settings:profileDna.aiWorkspace.playbook.emptyNote')}
                  </p>
                )}

                {isLoadingPlaybook && learnedPlaybookStatus === 'empty' && (
                  <p className="text-xs text-[#64748B]">
                    {t('settings:profileDna.aiWorkspace.playbook.checkingNote')}
                  </p>
                )}

                {learnedPlaybookStatus === 'active' &&
                  learnedPlaybook &&
                  Array.isArray(learnedPlaybook.pillar_breakdowns) &&
                  learnedPlaybook.pillar_breakdowns.length > 0 && (
                    <div
                      data-testid="learned-playbook-pillar-tags"
                      className="flex flex-wrap items-center gap-1.5 pt-1"
                    >
                      {learnedPlaybook.pillar_breakdowns.map((pillar, idx) => (
                        <span
                          key={`${pillar.niche}-${idx}`}
                          className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-[#0D1117] border border-white/[0.08] text-[11px] text-[#CBD5E1]"
                        >
                          <span className="font-medium text-[#F8FAFC]">
                            {getLocalizedNicheLabel(pillar.niche, t)}
                          </span>
                          <span className="font-mono text-[10px] text-sky-300">
                            {t('settings:profileDna.aiWorkspace.playbook.videosShortCount', {
                              count: pillar.videoCount,
                            })}
                          </span>
                        </span>
                      ))}
                    </div>
                  )}

                {learnedPlaybookStatus === 'active' &&
                  learnedPlaybook &&
                  !playbookCollapsed && (
                    <div className="pt-2 border-t border-white/[0.06] space-y-3">
                      <div className="flex flex-wrap gap-1.5">
                        {(
                          [
                            { id: 'formats', label: t('settings:profileDna.aiWorkspace.playbook.tabs.formats') },
                            { id: 'hooks', label: t('settings:profileDna.aiWorkspace.playbook.tabs.hooks') },
                            { id: 'retention', label: t('settings:profileDna.aiWorkspace.playbook.tabs.retention') },
                            { id: 'cta', label: t('settings:profileDna.aiWorkspace.playbook.tabs.cta') },
                            { id: 'anti', label: t('settings:profileDna.aiWorkspace.playbook.tabs.anti') },
                          ] as const
                        ).map((tab) => (
                          <button
                            key={tab.id}
                            type="button"
                            onClick={() => setActivePlaybookTab(tab.id)}
                            className={`px-3 py-1 rounded-xl text-[11px] font-medium border cursor-pointer transition-colors ${
                              activePlaybookTab === tab.id
                                ? 'bg-sky-500/15 border-sky-400/40 text-sky-200'
                                : 'bg-[#0D1117] border-white/[0.08] text-[#94A3B8] hover:text-white'
                            }`}
                          >
                            {tab.label}
                          </button>
                        ))}
                      </div>

                      {activePlaybookTab === 'formats' && (
                        <div className="grid grid-cols-1 lg:grid-cols-2 gap-2.5">
                          {(learnedPlaybook.top_formats || []).length === 0 ? (
                            <p className="text-xs text-[#64748B]">
                              {t('settings:profileDna.aiWorkspace.playbook.noFormats')}
                            </p>
                          ) : (
                            (learnedPlaybook.top_formats || []).slice(0, 6).map((fmt, idx) => (
                              <div
                                key={`${fmt.format_subtype}-${idx}`}
                                className="rounded-xl bg-[#0D1117] border border-white/[0.06] p-3 space-y-1"
                              >
                                <div className="flex items-center justify-between gap-2 text-xs font-medium text-[#F8FAFC]">
                                  <span>{fmt.format_subtype}</span>
                                  {fmt.share_label && (
                                    <span className="text-[11px] font-mono text-sky-400">
                                      {fmt.share_label}
                                    </span>
                                  )}
                                </div>
                                <p className="text-[11px] text-[#94A3B8] leading-relaxed">
                                  {fmt.why_it_wins}
                                </p>
                                {fmt.best_when && (
                                  <p className="text-[11px] text-[#64748B]">
                                    {t('settings:profileDna.aiWorkspace.playbook.bestWhen', {
                                      text: fmt.best_when,
                                    })}
                                  </p>
                                )}
                              </div>
                            ))
                          )}
                        </div>
                      )}

                      {activePlaybookTab === 'hooks' && (
                        <div className="space-y-2">
                          {(learnedPlaybook.winning_hook_patterns || []).length === 0 ? (
                            <p className="text-xs text-[#64748B]">
                              {t('settings:profileDna.aiWorkspace.playbook.noHooks')}
                            </p>
                          ) : (
                            (learnedPlaybook.winning_hook_patterns || [])
                              .slice(0, 6)
                              .map((hk, idx) => (
                                <div
                                  key={`${hk.hook_type}-${idx}`}
                                  className="rounded-xl bg-[#0D1117] border border-white/[0.06] p-3 space-y-1"
                                >
                                  <div className="text-[11px] font-mono uppercase tracking-wider text-sky-400">
                                    {hk.hook_type}
                                  </div>
                                  <p className="text-xs text-[#F8FAFC]">{hk.spoken_template}</p>
                                  {(hk.on_screen_text_template || hk.visual_interrupt) && (
                                    <p className="text-[11px] text-[#94A3B8]">
                                      {hk.on_screen_text_template
                                        ? t('settings:profileDna.aiWorkspace.playbook.onScreenPrefix', {
                                            text: hk.on_screen_text_template,
                                          })
                                        : ''}
                                      {hk.on_screen_text_template && hk.visual_interrupt
                                        ? ' · '
                                        : ''}
                                      {hk.visual_interrupt
                                        ? t('settings:profileDna.aiWorkspace.playbook.visualPrefix', {
                                            text: hk.visual_interrupt,
                                          })
                                        : ''}
                                    </p>
                                  )}
                                </div>
                              ))
                          )}
                        </div>
                      )}

                      {activePlaybookTab === 'retention' && (
                        <div className="space-y-2.5">
                          {learnedPlaybook.spoken_delivery_profile && (
                            <div className="rounded-xl bg-[#0D1117] border border-white/[0.06] p-3 text-[11px] text-[#CBD5E1] flex flex-wrap gap-x-4 gap-y-1">
                              {learnedPlaybook.spoken_delivery_profile.target_wpm_range && (
                                <span>
                                  {t('settings:profileDna.aiWorkspace.playbook.pacePrefix', {
                                    text: learnedPlaybook.spoken_delivery_profile.target_wpm_range,
                                  })}
                                </span>
                              )}
                              {learnedPlaybook.spoken_delivery_profile.sentence_rhythm && (
                                <span>
                                  {t('settings:profileDna.aiWorkspace.playbook.rhythmPrefix', {
                                    text: learnedPlaybook.spoken_delivery_profile.sentence_rhythm,
                                  })}
                                </span>
                              )}
                            </div>
                          )}
                          <ul className="space-y-1.5 text-xs text-[#CBD5E1]">
                            {(learnedPlaybook.retention_rules || []).slice(0, 8).map((rule, idx) => (
                              <li
                                key={`ret-${idx}`}
                                className="rounded-xl bg-[#0D1117] border border-white/[0.06] px-3 py-2"
                              >
                                {rule}
                              </li>
                            ))}
                          </ul>
                        </div>
                      )}

                      {activePlaybookTab === 'cta' && (
                        <div className="space-y-2">
                          {(learnedPlaybook.cta_playbook || []).length === 0 ? (
                            <p className="text-xs text-[#64748B]">
                              {t('settings:profileDna.aiWorkspace.playbook.noCta')}
                            </p>
                          ) : (
                            (learnedPlaybook.cta_playbook || []).slice(0, 6).map((cta, idx) => (
                              <div
                                key={`${cta.cta_type}-${idx}`}
                                className="rounded-xl bg-[#0D1117] border border-white/[0.06] p-3 space-y-1"
                              >
                                <div className="text-[11px] font-mono uppercase tracking-wider text-cyan-300">
                                  {cta.cta_type}
                                  {cta.timing ? ` · ${cta.timing}` : ''}
                                </div>
                                <p className="text-xs text-[#F8FAFC]">{cta.pattern}</p>
                              </div>
                            ))
                          )}
                        </div>
                      )}

                      {activePlaybookTab === 'anti' && (
                        <ul className="space-y-1.5 text-xs text-[#CBD5E1]">
                          {(learnedPlaybook.anti_patterns || []).length === 0 ? (
                            <li className="text-[#64748B]">
                              {t('settings:profileDna.aiWorkspace.playbook.noAnti')}
                            </li>
                          ) : (
                            (learnedPlaybook.anti_patterns || []).slice(0, 8).map((item, idx) => (
                              <li
                                key={`anti-${idx}`}
                                className="rounded-xl bg-[#0D1117] border border-rose-500/15 px-3 py-2 text-rose-100/90"
                              >
                                {item}
                              </li>
                            ))
                          )}
                        </ul>
                      )}
                    </div>
                  )}
              </div>
            </div>

            {/* Auto-Reference Channel Pulse Winners Toggle + Interface Language */}
            <div className="pt-3 border-t border-white/[0.06] flex flex-col md:flex-row md:items-center justify-between gap-4">
              <button
                type="button"
                data-testid="toggle-pulse-auto-reference"
                onClick={() =>
                  updatePersonalization('aiWorkspace', {
                    autoReferencePulseWinners: !aiWs.autoReferencePulseWinners,
                  })
                }
                className={`inline-flex items-center gap-2.5 px-4 py-2.5 rounded-2xl border text-xs font-medium cursor-pointer transition-all ${
                  aiWs.autoReferencePulseWinners
                    ? 'bg-cyan-500/15 border-cyan-400/40 text-cyan-200'
                    : 'bg-[#07090D] border-white/[0.08] text-[#94A3B8]'
                }`}
              >
                <span
                  className={`w-2.5 h-2.5 rounded-full ${
                    aiWs.autoReferencePulseWinners ? 'bg-cyan-400' : 'bg-[#475569]'
                  }`}
                />
                <span>{t('settings:profileDna.aiWorkspace.autoReferencePulseBtn')}</span>
              </button>

              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2.5 rounded-2xl bg-[#08090a] border border-white/[0.09] px-3.5 py-2.5">
                <div className="flex flex-wrap items-center gap-2 text-xs text-[#d0d6e0] shrink-0">
                  <Globe className="w-3.5 h-3.5 text-[#38bdf8] shrink-0" />
                  <span>{t('settings:profileDna.aiWorkspace.interfaceLanguageTitle')}</span>
                  <span className="text-[10px] text-[#8a8f98]">
                    {t('settings:profileDna.aiWorkspace.interfaceLanguageHint')}
                  </span>
                </div>
                <div
                  className="flex flex-wrap items-center gap-1.5"
                  role="group"
                  aria-label={t('settings:profileDna.aiWorkspace.interfaceLanguageAria')}
                >
                  {supportedLanguages.map((langOpt) => (
                    <button
                      key={langOpt.code}
                      type="button"
                      title={langOpt.nativeName}
                      onClick={() => setLanguage(langOpt.code)}
                      className={`min-h-[40px] sm:min-h-[30px] px-2.5 py-1 text-[11px] font-mono rounded-lg border cursor-pointer transition-colors ${
                        language === langOpt.code
                          ? 'bg-[#ffffff] text-[#08090a] border-[#ffffff] font-semibold'
                          : 'bg-[#191a1f] text-[#d0d6e0] border-white/[0.09] hover:border-white/[0.2] hover:text-[#f7f8f8]'
                      }`}
                    >
                      {langOpt.shortLabel}
                    </button>
                  ))}
                </div>
              </div>
            </div>
          </section>

          <WorkspaceUsageCard
            variant="full"
            isGuestSession={isGuestSession}
            scriptsCount={scriptsCount}
            guestRemainingMs={guestRemainingMs}
            onUpgradeOrSignIn={() => void onSignIn()}
          />

          {/* Account & Session Card (with strictly gated Admin-only System Status button) */}
          <section className="rounded-2xl bg-[#111215] border border-white/[0.09] p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
            <div className="min-w-0 space-y-1">
              <div className="text-[11px] font-mono uppercase tracking-wider text-[#64748B]">
                {t('settings:profileDna.account.eyebrow')}
              </div>
              {user ? (
                <>
                  <div className="text-sm font-semibold text-[#F8FAFC] truncate">
                    {user.displayName || user.email || t('settings:profileDna.account.signedInCreatorFallback')}
                  </div>
                  <div className="text-xs font-mono text-[#94A3B8] truncate">
                    {user.email || t('settings:profileDna.account.cloudSyncEnabledFallback')}
                  </div>
                </>
              ) : (
                <div className="text-xs text-[#CBD5E1]">
                  {isGuestSession
                    ? t('settings:profileDna.account.guestSandboxNote')
                    : t('settings:profileDna.account.notSignedInNote')}
                </div>
              )}
            </div>

            <div className="flex flex-wrap items-center gap-2 shrink-0">
              {canViewSystemStatus && onOpenSystemStatus && (
                <button
                  type="button"
                  data-testid="dna-admin-system-status-btn"
                  onClick={onOpenSystemStatus}
                  className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-full bg-white/[0.04] border border-white/[0.1] hover:border-sky-400/50 text-xs font-medium text-[#E2E8F0] cursor-pointer"
                >
                  <Shield className="w-3.5 h-3.5 text-sky-400" />
                  <Activity className="w-3.5 h-3.5 text-cyan-400" />
                  <span>{t('settings:profileDna.account.systemStatusAdminBtn')}</span>
                </button>
              )}

              {user ? (
                <button
                  type="button"
                  onClick={() => void onSignOut()}
                  className="inline-flex items-center gap-1.5 px-4 py-2 rounded-full border border-red-500/30 bg-red-500/10 hover:bg-red-500/20 text-xs font-semibold text-red-200 cursor-pointer"
                >
                  <LogOut className="w-3.5 h-3.5" />
                  <span>{t('settings:profileDna.account.signOutBtn')}</span>
                </button>
              ) : (
                <>
                  <button
                    type="button"
                    disabled={isSigningIn}
                    onClick={() => void onSignIn()}
                    className="inline-flex items-center gap-1.5 px-4 py-2 rounded-full bg-sky-500 text-[#090B0E] text-xs font-semibold cursor-pointer disabled:opacity-50"
                  >
                    <LogIn className="w-3.5 h-3.5" />
                    <span>
                      {isSigningIn
                        ? t('settings:profileDna.account.signingInBtn')
                        : t('settings:profileDna.account.signInGoogleBtn')}
                    </span>
                  </button>
                  {isGuestSession && (
                    <button
                      type="button"
                      onClick={() => void onExitGuest()}
                      className="px-4 py-2 rounded-full border border-white/[0.1] text-xs text-[#94A3B8] hover:text-white cursor-pointer"
                    >
                      {t('settings:profileDna.account.exitGuestBtn')}
                    </button>
                  )}
                </>
              )}
            </div>
          </section>
        </div>
      )}
    </main>
  );
};
