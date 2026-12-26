import { Suspense, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { registerLegacyTranslations, useLanguage, useRequireNamespace, translateFromActiveLanguage } from './i18n/LanguageContext';
import { TRANSLATIONS } from './i18n/translations';
import { normalizeUiLanguage, type UiLanguage } from './i18n/supportedLanguages';
import type { AuthUser as User } from './types/auth';

// Register legacy EN/RO workspace strings lazily inside App.tsx chunk so anonymous `/` never pays for them
registerLegacyTranslations(TRANSLATIONS);
import { lazyWithRetry } from './utils/chunkLoadRecovery';
import { MotionConfig } from 'motion/react';
import {
  ArrowLeft,
  ArrowRight,
  CheckCircle2,
  ChevronDown,
  Clapperboard,
  Loader2,
  MailCheck,
  RefreshCw,
  Plus,
  Clock,
  X,
  Keyboard,
} from 'lucide-react';
import { ObsidianSelect } from './components/ObsidianSelect';
import { VaultSubnavBar } from './components/VaultSubnavBar';
import { VAULT_HOOK_CATEGORIES } from './data/vaultHookBank';
import {
  getVaultSubnavCategoryOptions,
  resolveVaultCategoryOnModeChange,
} from './utils/vaultSubnavFilterUtils';
import { MobileSheet } from './components/layout/MobileSheet';
import { ActiveReminderClock } from './components/ActiveReminderClock';
import { isAdminUser } from './utils/adminAccess';
import { WorkspaceShell } from './components/layout/WorkspaceShell';
import { BillingWalletProvider } from './contexts/BillingWalletContext';
import { UpgradeOrTopUpSheet } from './components/UpgradeOrTopUpSheet';
import type { FloatingDockItemId } from './components/layout/floatingDockUtils';
import {
  WorkspaceTopStrip,
  type WorkspaceResumeTarget,
} from './components/layout/WorkspaceTopStrip';
import { DnaTransitionBridge } from './components/onboarding/DnaTransitionBridge';
import {
  loadFirstVideoChecklist,
  saveFirstVideoChecklist,
  type FirstVideoChecklistState,
} from './utils/firstVideoChecklist';
import { getLinkAnalysisStageLabel } from './utils/videoAnalyzerLinkUtils';
import {
  mapGlobalReelToBriefInput,
  normalizeGeneratedScriptForStudio,
} from './utils/scriptBriefModalUtils';
import {
  inferCreatedScriptArtifactKind,
  resolveCreateLaunchpadOnNavigation,
  resolveDirectOpenDestination,
  type CreatedArtifactTarget,
} from './utils/directCreatedOpen';
import {
  cloneScriptBlueprintForDuplicate,
  sanitizeLegacyBoardOnboardingCopy,
  sanitizeObsidianBoardAccentColor,
} from './utils/qaWave3Helpers';
import type { BriefReferenceReelInput, ScriptBriefMode } from './types/scriptBrief';
import {
  DEFAULT_SUB_TABS,
  hasBlockedUrlSyncParams,
  isSurfaceAdvancedOnly,
  mapLegacyTabToWorkspace,
  mapWorkspaceToLegacyTab,
  parseWorkspaceLocationFromUrl,
  resetWorkspaceScrollPosition,
  resolveAgentNavigateTarget,
  resolveAskPersonalHelperAction,
  resolveCanonicalSurfaceKey,
  serializeWorkspaceHistoryState,
  syncWorkspaceUrl,
  type ActiveTab,
  type WorkspaceSection,
  type WorkspaceSubTab,
  type WorkspaceSubTabMap,
  type WorkspaceToolRegistryItem,
} from './components/layout/workspaceNavigation';
import type { GlobalAudioTrackRow } from './utils/audioLibraryUtils';
import {
  syncBrandIdentityToBrandProfile,
  type BrandIdentityProfile,
} from './utils/brandDnaUtils';
import {
  normalizeCreatorOnCameraPersona,
  type CreatorOnCameraPersona,
  type CreatorPersonalization,
  type CreatorProfileCollection,
  type CreatorProfileRecord,
  type DefaultStartPageId,
} from './types/creatorPersonalization';
import {
  ACTIVE_PROFILE_ID_STORAGE_KEY,
  CREATOR_PROFILES_STORAGE_KEY,
  createProfileRecord,
  deleteProfileRecord,
  duplicateProfileRecord,
  extractDmPersonalizationSlice,
  getActiveCreatorPersonalization,
  getActiveCreatorProfile,
  getDefaultCtaItem,
  hydrateProfileCollection,
  loadProfileCollectionFromStorage,
  mapGearFormatToProductionFormat,
  mapIgListFormatToCaptionStyle,
  renameProfileRecord,
  saveProfileCollectionToStorage,
  switchActiveProfile,
  updateProfileInCollection,
} from './utils/creatorProfiles';
import {
  hydrateCreatorDnaFromOnboarding,
  mergeRadarAnalysisSafely,
} from './utils/onboardingHydration';
import {
  decodeClientReviewToken,
  extractReviewTokenFromSearch,
} from './utils/clientReviewModel';
import { computePerformancePlaybookAnalytics } from './utils/performancePlaybookModel';
import { computeRadarNicheSignature } from './utils/videoRadarNicheUtils';
import {
  convertTypedAgentScriptToBlueprint,
  validateStructuredScriptImport,
  extractTypedScriptFromAssistantText,
  mapProductionFormatToAgentFormat,
  syncScriptSpokenFieldsFromTimeline,
  type SelectedBoardCardSummary,
  type TypedAgentScriptPayload,
} from './utils/agentScriptPipelineUtils';
import {
  buildCanonicalWorkspaceSnapshot,
  loadScopedSavedStories,
  upsertScopedSavedStory,
  type PersistedQuickStorySequence,
} from './utils/agentWorkspaceSnapshot';
import {
  dispatchAgentUiCommand,
  emitEcosystemEvent,
  getLinkedAssets,
  linkAssetToAgent,
  resetEcosystemBusState,
  subscribeAgentUiCommand,
  subscribeEcosystemEvent,
  switchLinkedAssetsScope,
  unlinkAssetFromAgent,
  updateLiveWorkspaceState,
  type AgentActionReceiptItem,
  type MobileOpenSheetId,
} from './utils/ecosystemBus';
import type { ProactiveNudgeChip } from './utils/proactiveNudgesClient';
import {
  buildAutoSyncedPerformancePatch,
  matchPulsePostsToScripts,
} from './utils/heartLoopAutoSync';
import { extractPrimaryHookText } from './utils/performancePlaybookModel';
import {
  buildProfileStorageKey,
  buildUserStorageKey,
  clearActiveStorageScope,
  getActiveStorageScope,
  getScopedJson,
  purgeAllPrivateWorkspaceStorage,
  purgeUserScopedStorage,
  setActiveStorageScope,
  setScopedJson,
} from './utils/scopedStorage';
import {
  buildImmutableScriptPreImage,
  reconcileNoteDeleteCascade,
  reconcileScriptDeleteCascade,
  reconcileScriptRenameCascade,
} from './utils/agentWriteGuard';
import { MinimizedVideoDetailsHost } from './components/MinimizedVideoDetailsHost';
import { clearMinimizedVideoDetails } from './utils/minimizedVideoDetailsStore';
import { useSystemHealth } from './hooks/useSystemHealth';
import {
  computeNextCardDropPosition,
  createStrategyBoardItem,
  fetchStrategyBoardItems,
} from './utils/strategyBoardItemsClient';
import { OverlayProvider, OverlayPortal } from './components/OverlayPortal';
import { LAYER_CLASS } from './utils/layerScale';
import {
  buildActiveProjectCopilotContext,
  readAdvancedModePreference,
  writeAdvancedModePreference,
  type CopilotQuickModeId,
} from './utils/todayHqUtils';
import type { VoiceToolExecutionResult } from './components/LiveVoicePanel';
import {
  LiveToolCallPayload,
  sanitizeStudioTab,
  sanitizeVoiceNoteCategory,
  sanitizeVoiceReminderPreset,
} from './utils/liveVoiceUtils';
import {
  aiFetch,
  clearRateLimitNotice,
  getActiveRoutingProfileId,
  loadStoredReasoningLevel,
  persistReasoningLevel,
  resolveCloudReasoningLevel,
  setActiveCreatorAIContext,
  setActiveCreatorMemory,
  setActiveProfileRoutingContext,
  setActiveVoiceDna,
  setAiAuthRefreshProvider,
  setAiAuthTokenProvider,
  subscribeRateLimitEvents,
  type RateLimitNotice,
} from './utils/aiClientUtils';
import {
  loadStoredVoiceDna,
  saveStoredVoiceDna,
  type VoiceDnaProfile,
} from './utils/voiceDnaUtils';
import { warmRadarQueueInBackground } from './services/radar/radarSessionQueue';
import {
  createEmptyCreatorMemoryStore,
  extractBrightDataSignalsForMemory,
  formatCreatorMemoryPrefixBlock,
  loadStoredCreatorMemory,
  mergeCreatorMemoryDeterministic,
  sanitizeCreatorMemoryStore,
  saveStoredCreatorMemory,
  syncSettingsIntoCreatorMemory,
  type CreatorMemoryStore,
} from './utils/creatorMemoryUtils';
import {
  buildActiveViewContext,
  resolveCanonicalActiveViewKey,
  type CopilotPendingConfirmation,
  type NextMoveActionChip,
  type PulseOutlierInsight,
} from './utils/copilotAgentUtils';
import type { CopilotStructuredMutation } from './services/copilotCrossAppAgent';
import {
  compressVideoFileClientSide,
  computeVideoFileSha256,
  inspectBrowserVideoFile,
  type VideoShieldMetadata,
} from './utils/videoCompressionUtils';
import {
  normalizeSixTextHooks,
  resolvePitchTargetDurationSeconds,
  validateGeneratedScriptCompleteness,
} from './utils/scriptGenerationGuard';
import {
  hydrateAiBoardBlueprintThumbnails,
  hydrateVideoAnalysisThumbnails,
  saveBlueprintThumbnailsToDb,
  stripAiBoardBlueprintThumbnailsForStorage,
  stripVideoAnalysisThumbnailsForStorage,
} from './utils/blueprintThumbnailDb';
import type { SelectedPlanPayload } from './components/landing/LandingPage';
import {
  buildSubscriptionLookupKey,
  type PaidPublicPlanTier,
} from './utils/landingMinimalModel';
import {
  billingCycleToInterval,
  consumePendingCheckoutPlan,
  intervalToBillingCycle,
  peekPendingCheckoutPlan,
  readStoredLandingAttribution,
} from './utils/landingCheckoutHandoff';
import type { PublicBillingCycle } from './utils/publicPricingCatalog';
import type { GuidedConfirmedDnaPayload } from './components/OnboardingBrandGuidedFlow';
import {
  buildNicheBrandProfile,
  buildNicheStarterScript,
  buildPersonalizedStyleDNA,
  buildPersonalizedVaultItems,
  buildPersonalizedVaultScripts,
  hasResolvedOnboarding,
  isFilmmakingNiche,
  sanitizeCreatorProfilePayload,
  shouldShowOnboardingGate,
  type CreatorProfile,
  type RecommendedFirstAction,
} from './utils/onboardingUtils';
import {
  FIRST_OUTPUT_READY_TOAST_MESSAGE,
  dismissFirstWinActivationBanner,
  isFirstWinActivationBannerDismissed,
  resolvePostOnboardingDestination,
  shouldShowFirstWinActivationBanner,
} from './utils/onboardingActivation';
import { subscribeBillingEvents } from './utils/billingEvents';
import type { VideoRadarFormatFilter } from './utils/videoRadarFormats';
import {
  loadCalibrationRecordFromStorage,
  mergeCalibrationProfiles,
  profileBelongsToIdentity,
  saveCalibrationRecordToStorage,
  stampProfileWithIdentity,
  type CalibrationUserIdentity,
} from './utils/calibrationMemory';
import type { BrainstormToolTab } from './utils/brainstormToolkitUtils';
import type { ImageNoteModalInitialTarget } from './types/imageNotes';
import type {
  QuickNoteBoardRouteOptions,
  QuickNoteSavePayload,
} from './components/QuickNoteCaptureModal';
import {
  buildCreatorNervousSystemContext,
  buildFormatFidelitySystemPrompt,
  formatNervousSystemPrompt,
  upsertBusinessDnaCardOnBoard,
  upsertInspirationReferenceCardOnBoard,
  type InspirationAnalysisResult,
  type InspirationReelInput,
} from './utils/creatorNervousSystem';
import type { StudioInspirationStatus } from './components/CircularAnalyzingBadge';
import { ReminderBanner } from './components/ReminderBanner';
import {
  PersonalHelperPill,
  type PersonalHelperPillProps,
} from './components/layout/PersonalHelperPill';
import {
  buildPersonalHelperBrief,
  DEFAULT_PERSONAL_HELPER_NAME,
  loadPersonalHelperName,
  sanitizePersonalHelperName,
  savePersonalHelperName,
  type PersonalHelperBrief,
  type PersonalHelperMove,
  type PulseWinnerSummary,
} from './utils/personalHelperBrief';
import {
  clearResolvedTriggers,
  computeDirectorGuidancePlan,
  DIRECTOR_TRACKED_OUTLIERS_EVENT,
  dismissDirectorMove,
  loadCachedTrackedOutliers,
  loadDirectorGuidanceState,
  recordDirectorMoveShown,
  saveDirectorGuidanceState,
  snoozeDirectorMove,
  type DirectorGuidanceMove,
  type DirectorGuidancePlan,
  type DirectorLoggedPostSnapshotItem,
  type DirectorMetricMismatchInsight,
  type DirectorNudgeHistoryMap,
  type DirectorTrackedOutlierSummary,
  type DirectorTriggerId,
} from './utils/directorGuidanceEngine';
import {
  buildPulseReelGlobalItem,
  computePulseSignals,
  dedupePulseReels,
} from './utils/pulseAnalytics';
import type { AnalyzedLinkMetadata } from './components/VideoAnalyzerView';
import type { AnalyzeScriptPerformanceInput } from './components/ScriptLearningAnalyzerSection';
import type { ReelContextAttachResult } from './components/ReelContextAttachModal';
import { ConfirmDialog } from './components/ConfirmDialog';
import {
  BUILT_IN_STYLE_PROFILES,
  DEFAULT_STYLE_DNA,
  REFERENCE_SCRIPTS,
} from './data/referenceScripts';
import {
  ensureBuiltInStyleProfiles,
  filterCustomStyleProfiles,
  isBuiltInStyleId,
  isLegacyRemovedStyleProfile,
  normalizeActiveStyleId,
} from './utils/styleDnaUtils';
import { formatHookBankScriptMeta } from './utils/hookBankUtils';
import {
  CarouselDeck,
  CarouselReferenceBlueprint,
  createBlankCarouselDeck,
  sanitizeCarouselSlides,
} from './utils/carouselUtils';
import { CarouselStyleReference, haveCarouselSlideOrderChanged } from './utils/carouselPhotoUtils';
import {
  CarouselFavoriteKind,
  CarouselFavorites,
  EMPTY_CAROUSEL_FAVORITES,
  mergeCarouselFavorites,
  sanitizeCarouselFavorites,
  toggleCarouselFavorite,
} from './utils/carouselFavoritesUtils';
import {
  BrainstormIdea,
  BrainstormSession,
  CalendarPlanCategory,
  CalendarPlanItem,
  ChatModelId,
  ChatThread,
  DirectorRolePreset,
  FocusSprintRecord,
  GoogleDocExportResult,
  IdeaNote,
  IdeaNoteCategory,
  IdeaNoteImageAttachment,
  IdeaNotePriority,
  MusicTrackRecord,
  PerformanceOutcome,
  ProductionBoard,
  ProductionFormat,
  ProductionSettings,
  ProductionStage,
  ReasoningLevel,
  ReminderPreset,
  ResumeActivityRecord,
  SceneLocation,
  ScenePlan,
  ScriptBlueprint,
  ScriptLearningInsight,
  StyleDNA,
  VideoAnalysisJobState,
  VideoAnalysisResult,
} from './types/script';
import { readyProjectToScriptBlueprint } from './utils/productionFormatUtils';
import {
  buildStarterProjectForFormat,
  resolvePostAdaptShelfRouting,
  type StudioShelfId,
} from './utils/scriptStudioUtils';
import type { VideoRadarFormatId } from './utils/videoRadarFormats';
import { pickNextVisibleScriptId, setScriptArchiveState } from './utils/scriptArchiveUtils';
import {
  buildReferenceSummaryWithBangers,
  mergeReferenceVaultScripts,
  pickSafeActiveScriptId,
} from './utils/vaultUtils';
import {
  createBlankProductionBoard,
  createStoryboardFromScript,
  syncScriptChangesToStoryboard,
  syncStoryboardChangesToScript,
} from './utils/storyboardUtils';
import { resolveCreatorHandleForPreview } from './utils/captionUtils';
import {
  BUILT_IN_STUDIO_ROOM_PRESETS,
  scenePlanToScriptBlueprint,
  scenePlanToStoryboard,
  upgradeDefaultGymLocationIfStale,
  upgradeStarterScenePlanIfStale,
} from './utils/sceneDirectorUtils';
import {
  buildCarouselToScriptPayload,
  buildPerformanceInsightsForAI,
  buildScriptRevisionPayload,
  buildScriptToCarouselPayload,
  computeWeeklyConsistencyStats,
  sanitizeProductionSettings,
} from './utils/workflowUtils';
import { computePersonalViralFormula } from './utils/viralFormulaUtils';
import {
  clonePacingToScriptBlueprint,
  clonePacingToStoryboardBoard,
} from './utils/videoPacingUtils';
import {
  formatVisualBlueprintForCopilotMention,
  normalizeVisualBlueprintResult,
  scanVideoVisualCutsInBrowser,
} from './utils/visualBlueprintUtils';
import {
  applyVisualKitToCarouselDeck,
  populateDeckSlideDesignsFromCopy,
} from './utils/carouselFeaturesUtils';
import {
  calculateVideoChunkCount,
  createBlankBlueprint,
  formatFileSizeLabel,
  inferVideoMimeType,
  MAX_VIDEO_UPLOAD_BYTES,
  parseJsonResponse,
  VIDEO_UPLOAD_CHUNK_BYTES,
} from './utils/scriptUtils';
import {
  CarouselNoteSeed,
  computeReminderPreset,
  deriveNoteTitle,
  getDueReminderNotes,
  getNoteImages,
  mergeIdeaNotePatch,
  normalizeNotePriority,
  noteToBrainstormPrompt,
  noteToCarouselSeed,
  sanitizeIdeaNoteForStorage,
  sanitizeNoteHashtags,
  sanitizeNoteImages,
} from './utils/notesUtils';
import {
  buildCalendarTaskFromNote,
  createStarterCalendarItems,
  toLocalDateKey,
} from './utils/plannerUtils';
import {
  clearAllScriptStorage,
  loadScriptsFromStorage,
  syncScriptsToStorage,
} from './utils/scriptStorage';
import {
  countPendingSyncIds,
  loadPersistedPendingSyncIds,
  mergeInitialSyncCollection,
  reconcileLiveCloudSnapshot,
  savePersistedPendingSyncIds,
} from './utils/syncMergeUtils';
import {
  countTotalWorkspaceBackupItems,
  createWorkspaceBackupEnvelope,
  parseWorkspaceBackupEnvelope,
  triggerWorkspaceBackupDownload,
} from './utils/workspaceBackupUtils';
import {
  DEFAULT_ROOT_LOCATION,
  formatMobileLocationTitle,
  getMobileBackButtonLabel,
  isLibrarySubTab,
  normalizeStudioTab,
  pushMobileNavLocation,
  resolveMobileBackTarget,
  sameMobileLocation,
  type CarouselWorkspaceMode,
  type LibrarySubTab,
  type MobileNavLocation,
  type StudioMobileScreen,
  type StudioViewMode,
} from './utils/mobileNavUtils';
import {
  collectReferencedCarouselPhotoIds,
  computeImageSyncSummary,
  planAutoDocSyncQueue,
} from './utils/syncEngineUtils';
import {
  compressBlobForCloudSync,
  dataUrlToBlob,
  deleteCarouselPhotoDb,
  hasCarouselPhotoBlob,
  listLocalCarouselPhotoIds,
  loadCarouselPhotoBlob,
  purgeCarouselPhotoDb,
  saveCarouselPhotoBlob,
} from './utils/carouselPhotoStorage';
import {
  DEVICE_OVERRIDE_STORAGE_KEY,
  DeviceOverrideOption,
  resolveActiveCaptureDevice,
} from './utils/deviceUtils';
import { clearAllUserLocalStorageKeys } from './lib/googleAuthUtils';
import {
  buildStandaloneGoogleSignInUrl,
  googleSignIn,
  googleSignInWithRedirect,
  GoogleAuthFlowError,
  hasOAuthCallbackParams,
  initAuth,
  isRunningInsideIframe,
  logout,
  purgeBrowserSupabaseAuthStorage,
  readPendingUrlGoogleSignInAction,
  registerWithEmail,
  reloadCurrentUser,
  resendVerificationEmail,
  resetPassword,
  signInWithEmail,
  stripGoogleSignInQueryParam,
} from './lib/googleAuth';
import {
  classifyAuthTransition,
  shouldPreserveInMemoryCreatorProfile,
} from './utils/authSessionLifecycleUtils';
import {
  deleteCalendarTaskFromCloud,
  deleteCarouselDeckFromCloud,
  deleteCarouselStyleRefFromCloud,
  deleteChatThreadFromCloud,
  deleteNoteFromCloud,
  deleteProductionBoardFromCloud,
  deleteSceneLocationFromCloud,
  deleteScenePlanFromCloud,
  deleteScriptFromCloud,
  deleteScriptLearningFromCloud,
  saveBrainstormToCloud,
  saveCalendarTaskToCloud,
  saveAiBoardToCloud,
  saveBrandProfileToCloud,
  saveCarouselBlueprintToCloud,
  saveCarouselDeckToCloud,
  saveCarouselPhotoToCloud,
  saveCarouselStyleRefToCloud,
  saveChatThreadToCloud,
  saveFocusSprintToCloud,
  saveMusicTrackToCloud,
  saveNoteToCloud,
  saveProductionBoardToCloud,
  saveSceneLocationToCloud,
  saveScenePlanToCloud,
  saveScriptLearningToCloud,
  saveScriptToCloud,
  saveStyleToCloud,
  saveVaultItemToCloud,
  saveVideoAnalysisToCloud,
  saveWorkspaceSettingsToCloud,
  loadCreatorProfileFromCloud,
  saveCreatorProfileToCloud,
  deleteAiBoardFromCloud,
  deleteBrandProfileFromCloud,
  deleteStyleFromCloud,
  deleteVaultItemFromCloud,
  deleteVideoAnalysisFromCloud,
  isUnauthorizedCloudSyncError,
  registerCloudSyncUnauthorizedHandler,
  saveInstagramReelContextToCloud,
  subscribeToUserCloudData,
  syncUserProfile,
  type WorkspaceCloudState,
} from './lib/cloudSqlSync';
import { getSupabaseAccessToken } from './lib/supabaseClient';
import type { EmailRegisterOutcome } from './components/landing/AuthModal';
import type { CarouselPhotoCloudRecord } from './types/script';
import type { UpdatedBrainPreferencesPayload } from './constants/brainPreferences';
import type { PendingBoardImportRequest } from './components/BoardImportModal';
import type { QuickPickSubjectChip } from './components/VaultHookBankView';

// Lazy-loaded heavy views & modals to keep initial entry bundle fast (with stale-chunk recovery)
const LandingPage = lazyWithRetry(() =>
  import('./components/landing/LandingPage').then((m) => ({ default: m.LandingPage }))
);
const OnboardingExperience = lazyWithRetry(() =>
  import('./components/OnboardingExperience').then((m) => ({ default: m.OnboardingExperience }))
);
const InteractiveStudioTour = lazyWithRetry(() =>
  import('./components/InteractiveStudioTour').then((m) => ({ default: m.InteractiveStudioTour }))
);
const HomeDashboardView = lazyWithRetry(() =>
  import('./components/HomeDashboardView').then((m) => ({ default: m.HomeDashboardView }))
);
const ReelsResearchFeedView = lazyWithRetry(() =>
  import('./components/ReelsResearchFeedView').then((m) => ({ default: m.ReelsResearchFeedView }))
);
const TrackedChannelsIntelligenceView = lazyWithRetry(() =>
  import('./components/TrackedChannelsIntelligenceView').then((m) => ({
    default: m.TrackedChannelsIntelligenceView,
  }))
);
const LibraryProjectsHistoryView = lazyWithRetry(() =>
  import('./components/LibraryProjectsHistoryView').then((m) => ({
    default: m.LibraryProjectsHistoryView,
  }))
);
const ScriptStudioView = lazyWithRetry(() =>
  import('./components/ScriptStudioView').then((m) => ({ default: m.ScriptStudioView }))
);
const StoryboardStudioView = lazyWithRetry(() =>
  import('./components/StoryboardStudioView').then((m) => ({ default: m.StoryboardStudioView }))
);
const VideoAnalyzerView = lazyWithRetry(() =>
  import('./components/VideoAnalyzerView').then((m) => ({ default: m.VideoAnalyzerView }))
);
const VideoEditorWorkspaceView = lazyWithRetry(() =>
  import('./components/VideoEditorWorkspaceView').then((m) => ({
    default: m.VideoEditorWorkspaceView,
  }))
);
const CarouselStudioView = lazyWithRetry(() =>
  import('./components/CarouselStudioView').then((m) => ({ default: m.CarouselStudioView }))
);
const VisualStoryStudioView = lazyWithRetry(() =>
  import('./components/visual-studio/VisualStoryStudioView').then((m) => ({
    default: m.VisualStoryStudioView,
  }))
);
const AiBoardWorkspaceView = lazyWithRetry(() =>
  import('./components/AiBoardWorkspaceView').then((m) => ({ default: m.AiBoardWorkspaceView }))
);
const AiBoardContentStudioView = lazyWithRetry(() =>
  import('./components/AiBoardContentStudioView').then((m) => ({ default: m.AiBoardContentStudioView }))
);
const AiBoardCopilotDrawer = lazyWithRetry(() =>
  import('./components/AiBoardCopilotDrawer').then((m) => ({ default: m.AiBoardCopilotDrawer }))
);
const SoundLabView = lazyWithRetry(() =>
  import('./components/SoundLabView').then((m) => ({ default: m.SoundLabView }))
);
const SoundsLibraryView = lazyWithRetry(() =>
  import('./components/SoundsLibraryView').then((m) => ({ default: m.SoundsLibraryView }))
);
const SfxVaultView = lazyWithRetry(() =>
  import('./components/SfxVaultView').then((m) => ({ default: m.SfxVaultView }))
);
const BrainstormView = lazyWithRetry(() =>
  import('./components/BrainstormView').then((m) => ({ default: m.BrainstormView }))
);
const IdeaNotesView = lazyWithRetry(() =>
  import('./components/IdeaNotesView').then((m) => ({ default: m.IdeaNotesView }))
);
const SavedVaultHooksView = lazyWithRetry(() =>
  import('./components/SavedVaultHooksView').then((m) => ({ default: m.SavedVaultHooksView }))
);
const VaultHookBankView = lazyWithRetry(() =>
  import('./components/VaultHookBankView').then((m) => ({ default: m.VaultHookBankView }))
);
const ReferenceVaultView = lazyWithRetry(() =>
  import('./components/ReferenceVaultView').then((m) => ({ default: m.ReferenceVaultView }))
);
const GoogleDocsView = lazyWithRetry(() =>
  import('./components/GoogleDocsView').then((m) => ({ default: m.GoogleDocsView }))
);
const ChannelPerformanceView = lazyWithRetry(() =>
  import('./components/ChannelPerformanceView').then((m) => ({ default: m.ChannelPerformanceView }))
);
const ScheduleFocusView = lazyWithRetry(() =>
  import('./components/ScheduleFocusView').then((m) => ({ default: m.ScheduleFocusView }))
);
const ProfileVoiceDnaView = lazyWithRetry(() =>
  import('./components/ProfileVoiceDnaView').then((m) => ({ default: m.ProfileVoiceDnaView }))
);
const SystemStatusView = lazyWithRetry(() =>
  import('./components/SystemStatusView').then((m) => ({ default: m.SystemStatusView }))
);
const WorkspacePlanUsageView = lazyWithRetry(() =>
  import('./components/WorkspacePlanUsageView').then((m) => ({ default: m.WorkspacePlanUsageView }))
);
const InstagramDmInboxView = lazyWithRetry(() =>
  import('./components/InstagramDmInboxView').then((m) => ({ default: m.InstagramDmInboxView }))
);
const PipelineBoardSection = lazyWithRetry(() =>
  import('./components/PipelineBoardSection').then((m) => ({ default: m.PipelineBoardSection }))
);
const WeeklyContentPlannerView = lazyWithRetry(() =>
  import('./components/WeeklyContentPlannerView').then((m) => ({
    default: m.WeeklyContentPlannerView,
  }))
);
const PerformancePlaybookHubView = lazyWithRetry(() =>
  import('./components/PerformancePlaybookHubView').then((m) => ({
    default: m.PerformancePlaybookHubView,
  }))
);
const StudioSettingsModal = lazyWithRetry(() =>
  import('./components/StudioSettingsModal').then((m) => ({ default: m.StudioSettingsModal }))
);
const FilmingModeModal = lazyWithRetry(() =>
  import('./components/FilmingModeModal').then((m) => ({ default: m.FilmingModeModal }))
);
const ScriptBriefInterviewModal = lazyWithRetry(() =>
  import('./components/ScriptBriefInterviewModal').then((m) => ({ default: m.ScriptBriefInterviewModal }))
);
const ReelToScriptExpressModal = lazyWithRetry(() =>
  import('./components/ReelToScriptExpressModal').then((m) => ({ default: m.ReelToScriptExpressModal }))
);
const ClientReviewModeView = lazyWithRetry(() =>
  import('./components/ClientReviewModeView').then((m) => ({ default: m.ClientReviewModeView }))
);
const AiSkillTrainerModal = lazyWithRetry(() =>
  import('./components/AiSkillTrainerModal').then((m) => ({ default: m.AiSkillTrainerModal }))
);
const BoardImportModal = lazyWithRetry(() =>
  import('./components/BoardImportModal').then((m) => ({ default: m.BoardImportModal }))
);
const ReelContextAttachModal = lazyWithRetry(() =>
  import('./components/ReelContextAttachModal').then((m) => ({ default: m.ReelContextAttachModal }))
);
const ReelNativePlayerModal = lazyWithRetry(() =>
  import('./components/ReelNativePlayerModal').then((m) => ({ default: m.ReelNativePlayerModal }))
);
const QuickJumpModal = lazyWithRetry(() =>
  import('./components/QuickJumpModal').then((m) => ({ default: m.QuickJumpModal }))
);
const QuickIgStoriesModal = lazyWithRetry(() =>
  import('./components/QuickIgStoriesModal').then((m) => ({ default: m.QuickIgStoriesModal }))
);
const ImageNoteCaptureModal = lazyWithRetry(() =>
  import('./components/ImageNoteCaptureModal').then((m) => ({ default: m.ImageNoteCaptureModal }))
);
const QuickNoteCaptureModal = lazyWithRetry(() =>
  import('./components/QuickNoteCaptureModal').then((m) => ({ default: m.QuickNoteCaptureModal }))
);

const LazyViewFallback = () => (
  <div className="min-h-[40vh] w-full flex items-center justify-center bg-[#0B0E11] text-[#8D99A6]">
    <div className="inline-flex items-center gap-2 text-xs font-mono">
      <Loader2 className="w-4 h-4 text-[#38bdf8] animate-spin" />
      <span>{translateFromActiveLanguage('workspace:appShell.loadingView')}</span>
    </div>
  </div>
);

const LazyBootFallback = () => (
  <div className="min-h-[100dvh] bg-[#070B0E] text-[#F1F5F6] flex flex-col items-center justify-center gap-4 px-6">
    <div className="font-display text-3xl font-bold tracking-[0.03em]">
      YouTu<span className="text-[#38bdf8]">Max</span>
    </div>
    <div className="inline-flex items-center gap-2 text-xs font-mono text-[#7D939E]">
      <Loader2 className="w-4 h-4 text-[#2BB3C0] animate-spin" />
      <span>{translateFromActiveLanguage('workspace:appShell.loadingYoutumax')}</span>
    </div>
  </div>
);
import {
  formatBreakdownBeatLine,
  formatCompactMetric,
  formatEngagementPercent,
  formatOutlierMultiplier,
  getSafeInstagramPermalink,
  getSafeR2MediaUrl,
  normalizeReelAiBreakdown,
  type DissectReelPayload,
  type GlobalCreatorItem,
  type GlobalReelItem,
  type ReelWorkspaceTransferPayload,
} from './types/reelsFeed';
import {
  createCleanBoardWithImportedNode,
  placeImportedNodeIntoExistingBoard,
} from './utils/boardImportUtils';
import { buildWorkspaceMentionCatalog } from './utils/workspaceMentionsUtils';
import type {
  AiBoard,
  AiBoardFolder,
  AiBoardNode,
  ReadyProjectPayload,
  AiCustomSkill,
  BoardChatToolMode,
  BoardTemplate,
  BoardThemeMode,
  BoardWorkspaceSection,
  BrandProfile,
  CopilotSelectedContext,
  CopilotWorkspaceAction,
  ReferenceVideoItem,
  SlashPromptItem,
  StudioPostProject,
  VaultItem,
  VaultItemKind,
  VisualBlueprintBoardData,
} from './types/aiBoard';
import {
  BOARD_TEMPLATES,
  DEFAULT_OTTERCREW_BRAND_ID,
  STARTER_STUDIO_POSTS,
  createDefaultOtterCrewBrand,
  createStarterOtterCrewBoard,
  createStarterVaultItems,
} from './data/aiBoardTemplates';
import { LinkedAssetToast } from './components/LinkedAssetToast';
import type { WorkspaceSearchMatch } from './utils/rootNetworkUtils';
import {
  BOARD_GROUP_CARD_GAP,
  BOARD_GROUP_PAD_BOTTOM,
  BOARD_GROUP_PAD_TOP,
  BOARD_GROUP_PAD_X,
  buildFullWorkspaceContextSnapshot,
  buildReferenceVideoPosterSvgDataUrl,
  convertBoardOutputToCarouselDeck,
  convertBoardOutputToScriptBlueprint,
  createDefaultGuidedBoard,
  getGroupMemberNodeIds,
  getUpcomingWeekScheduleBlock,
  migrateLegacyBrandText,
  resolveVideoEmbedInfo,
  sanitizeCustomSkillForCloud,
  wireAllBoardSourcesToChat,
} from './utils/aiBoardUtils';
import {
  applyBulkVerifiedViews,
  applyManualVerifiedViews,
  applyReelContextToPulseState,
  buildBoardNodeFromInstagramSuggestion,
  extractInstagramUsername,
  extractSharedInstagramHandle,
  loadInstagramPulseState,
  mergeCachedEnrichedMetrics,
  mergeCloudReelContextsIntoPulseState,
  mergeDailyPulseResult,
  sanitizeInstagramPulseForCloud,
  saveInstagramPulseState,
  type CachedEnrichedMetricEntry,
  type InstagramBoardSuggestion,
  type InstagramDailyPulseState,
  type InstagramDailySnapshot,
  type InstagramPulseAnalysis,
  type InstagramPulsePost,
  type InstagramPulseReminder,
  type InstagramReelContextRecord,
  type PulseTimelineWindow,
} from './utils/instagramPulseUtils';
import { formatChannelPulseErrorMessage } from './utils/channelPulseViewMath';
import {
  buildContextAwareDissectionPrompt,
  evaluateReelContextStatus,
  getReelDisplayTitle,
  getReelFormattedPostedDate,
  getReelPermalink,
} from './utils/reelOutlierUtils';
import {
  compressVideoFileForBoard,
  saveCompressedMediaBlob,
} from './utils/mediaCompressionUtils';
import {
  GUEST_MAX_DURATION_MS,
  clampGuestExpiry,
  getGuestRemainingMs,
  isGuestSessionExpired,
  type GuestSessionState,
} from './utils/guestSessionUtils';

function migrateLegacyBrandProfile(b: BrandProfile): BrandProfile {
  return {
    ...b,
    name: migrateLegacyBrandText(b.name),
    handle: migrateLegacyBrandText(b.handle),
    coreOffer: migrateLegacyBrandText(b.coreOffer),
    voiceSummary: migrateLegacyBrandText(b.voiceSummary),
  };
}

function migrateLegacyAiBoard(board: AiBoard): AiBoard {
  return {
    ...board,
    title: migrateLegacyBrandText(board.title),
    description: migrateLegacyBrandText(board.description),
    groups: Array.isArray(board.groups)
      ? board.groups.map((g) => ({
          ...g,
          accentColor: sanitizeObsidianBoardAccentColor(g.accentColor),
        }))
      : board.groups,
    nodes: board.nodes.map((n) => ({
      ...n,
      title: migrateLegacyBrandText(n.title),
      content: sanitizeLegacyBoardOnboardingCopy(migrateLegacyBrandText(n.content)),
      accentColor: sanitizeObsidianBoardAccentColor(n.accentColor),
      ...(Array.isArray(n.highlights)
        ? {
            highlights: n.highlights.map((h) => sanitizeLegacyBoardOnboardingCopy(h)),
          }
        : {}),
      ...(n.chatMessages
        ? {
            chatMessages: n.chatMessages.map((m) => ({
              ...m,
              text: sanitizeLegacyBoardOnboardingCopy(migrateLegacyBrandText(m.text)),
            })),
          }
        : {}),
    })),
  };
}

function migrateLegacyVaultItem(v: VaultItem): VaultItem {
  return {
    ...v,
    title: migrateLegacyBrandText(v.title),
    creatorHandle: v.creatorHandle ? migrateLegacyBrandText(v.creatorHandle) : v.creatorHandle,
    whyItWorks: migrateLegacyBrandText(v.whyItWorks),
  };
}

const STORAGE_KEYS = {
  scripts: 'cutline_saved_scripts_v1',
  activeScriptId: 'cutline_active_script_id_v1',
  styles: 'cutline_style_profiles_v1',
  activeStyle: 'cutline_active_style_v1',
  brainstorms: 'cutline_brainstorm_history_v1',
  exports: 'cutline_doc_exports_v1',
  chats: 'cutline_director_chats_v1',
  tracks: 'cutline_music_tracks_v1',
  videoAnalysis: 'cutline_last_video_analysis_v1',
  videoAnalysesHistory: 'cutline_video_analyses_history_v1',
  activeVideoJob: 'cutline_active_video_job_v1',
  notes: 'cutline_idea_notes_v1',
  calendarTasks: 'cutline_calendar_tasks_v1',
  browserAlerts: 'cutline_notes_browser_alerts_v1',
  ultraEcoMode: 'cutline_ultra_eco_mode_v1',
  carouselDecks: 'cutline_carousel_decks_v1',
  carouselBlueprints: 'cutline_carousel_blueprints_v1',
  carouselStyleRefs: 'cutline_carousel_style_refs_v1',
  carouselFavorites: 'cutline_carousel_favorites_v1',
  focusSprints: 'cutline_focus_sprints_v1',
  scriptLearnings: 'cutline_script_learnings_v1',
  lastActivity: 'cutline_last_activity_v1',
  productionSettings: 'cutline_production_settings_v1',
  productionBoards: 'cutline_production_boards_v1',
  activeBoardId: 'cutline_active_board_id_v1',
  sceneLocations: 'cutline_scene_locations_v1',
  activeSceneLocationId: 'cutline_active_scene_location_id_v1',
  scenePlans: 'cutline_scene_plans_v1',
  activeScenePlanId: 'cutline_active_scene_plan_id_v1',
  autoDocSyncEnabled: 'cutline_auto_doc_sync_v1',
  autoImageSyncEnabled: 'cutline_auto_image_sync_v1',
  aiBoardBrands: 'cutline_ai_board_brands_v1',
  activeAiBrandId: 'cutline_active_ai_brand_id_v1',
  aiBoards: 'cutline_ai_boards_v1',
  activeAiBoardId: 'cutline_active_ai_board_id_v1',
  aiBoardFolders: 'cutline_ai_board_folders_v1',
  aiBoardVault: 'cutline_ai_board_vault_v1',
  aiBoardTheme: 'cutline_ai_board_theme_v1',
  aiCustomSkills: 'cutline_ai_custom_skills_v1',
  activeAiSkillId: 'cutline_active_ai_skill_id_v1',
  creatorProfile: 'cutline_creator_profile_v1',
  workspaceUpdatedAt: 'cutline_workspace_updated_at_v1',
};

function createStarterCustomSkills(): AiCustomSkill[] {
  const nowIso = new Date().toISOString();
  return [
    {
      id: 'skill-cinematic-storyteller',
      name: 'Cinematic Voice Storyteller',
      tagline: 'Atmospheric visual scenes, voiceover pacing, psychological tension, and sound design',
      userPrompt:
        'Your today\'s skill is to be a professional storyteller combining cinematic scenes, voices, atmospheric pacing, and emotional hooks.',
      scope: 'today',
      dateKey: nowIso.slice(0, 10),
      researchSummary:
        'Master-level synthesis of solo cinematic filmmaking and psychological storytelling: open in-media-res with a sensory visual frame before the first spoken syllable, use low-register intimate voiceover pacing with deliberate 0.6s silence beats before revelations, pair every abstract psychological truth with a concrete physical metaphor on screen, and drive retention via acoustic & visual contrast.',
      corePrinciples: [
        'Show the physical consequence in the first 1.5 seconds before stating the thesis.',
        'Treat voiceover as an intimate midnight conversation to one person — never a loud broadcast pitch.',
        'Insert a 0.5–0.8s micro-pause + ambient foley swell right before the psychological turn.',
        'Match every emotional shift with a camera focal length or lighting contrast change.',
        'Close on a lingering philosophical or actionable loop that rewards re-watching.',
      ],
      frameworks: [
        {
          title: 'The 4-Act Micro-Cinema Arc (40–60s)',
          steps: [
            '0–3s Sensory Cold Open: Static atmospheric frame + diegetic room tone + 1 contrarian spoken line',
            '3–14s The Invisible Conflict: Name the internal psychological friction the viewer feels but hasn\'t articulated',
            '14–30s Visual Proof & Shift: Tight macro B-roll sequence + intimate voiceover revelation',
            '30–45s Resonant Resolution: Callback to frame 1 with a new lens + natural save/comment trigger',
          ],
        },
        {
          title: 'Voice & Sound Layering Stack',
          steps: [
            'Layer 1: Warm close-mic voiceover with crisp consonant clarity and unhurried cadence',
            'Layer 2: Diegetic tactile foley (shutter click, footsteps, room hum, pen on paper)',
            'Layer 3: Sub-bass drone or minimalist piano motif that drops out 1 second before the climax line',
          ],
        },
      ],
      signatureTechniques: [
        'Top/Bottom visual contrast frame pairing a common habit with its hidden psychological driver',
        'Whisper-to-statement vocal dynamic shift on the core takeaway sentence',
        'Hard cut to black or silent macro shot for 0.6 seconds at the midpoint retention dip',
        'First-person sensory detail ("At 2:14 AM, staring at the timeline...") instead of generic advice',
      ],
      antiPatterns: [
        'Never open with "Hey guys, today we are talking about..." or hyperactive YouTuber energy',
        'Never use wall-to-wall stock music that drowns out vocal texture and foley',
        'Never explain what the viewer is already seeing on screen — let image and voice carry separate layers',
      ],
      createdAt: nowIso,
      updatedAt: nowIso,
    },
  ];
}

function resolveScopedAppStorageKey(key: string): string {
  const uid = getActiveStorageScope().userId;
  if (!uid) return key;
  return buildUserStorageKey(uid, key);
}

function loadJson<T>(key: string, fallback: T): T {
  try {
    const scopedKey = resolveScopedAppStorageKey(key);
    const raw = window.localStorage.getItem(scopedKey);
    if (!raw) return fallback;
    return JSON.parse(raw) as T;
  } catch {
    return fallback;
  }
}

function saveJsonScoped(key: string, value: unknown): void {
  try {
    const scopedKey = resolveScopedAppStorageKey(key);
    window.localStorage.setItem(scopedKey, JSON.stringify(value));
  } catch {
    // ignore quota errors
  }
}

function removeJsonScoped(key: string): void {
  try {
    const scopedKey = resolveScopedAppStorageKey(key);
    window.localStorage.removeItem(scopedKey);
  } catch {
    // ignore storage errors
  }
}

function buildVirtualBrandFromProfile(
  profile: CreatorProfileRecord | null | undefined,
  creatorProfile: CreatorProfile | null | undefined
): BrandProfile {
  const nowIso = new Date().toISOString();
  const brandName =
    profile?.brandIdentity?.brandName?.trim() ||
    profile?.name?.trim() ||
    creatorProfile?.brandIdentity?.brandName?.trim() ||
    'My Workspace';
  const niche =
    profile?.niche?.trim() ||
    creatorProfile?.niche?.trim() ||
    '';
  const handle =
    profile?.instagramHandle?.trim() ||
    creatorProfile?.instagramHandle?.trim() ||
    '';
  return {
    id: profile?.id ? `virtual-brand-${profile.id}` : 'virtual-brand-primary',
    name: brandName,
    handle: handle ? (handle.startsWith('@') ? handle : `@${handle}`) : '',
    avatarColor: '#38bdf8',
    tagline: profile?.brandIdentity?.positioning?.trim() || niche,
    niche,
    targetAudience:
      profile?.brandIdentity?.targetAudience?.trim() ||
      creatorProfile?.brandVoiceStyle?.targetAudience ||
      '',
    voiceSummary:
      profile?.brandIdentity?.toneOfVoice?.trim() ||
      creatorProfile?.aiContext?.voiceDnaSummary ||
      '',
    toneAttributes: creatorProfile?.brandVoiceStyle?.toneAttributes || [],
    speakingStyle: creatorProfile?.brandVoiceStyle?.speakingCadence || '',
    avoidRules: creatorProfile?.brandVoiceStyle?.avoidRules || [],
    topPhrases: [],
    coreOffer:
      profile?.brandIdentity?.coreOffers?.trim() ||
      creatorProfile?.brandVoiceStyle?.coreOffer ||
      '',
    socialLinks: {
      instagram: handle || '',
      youtube: '',
      tiktok: '',
      linkedin: '',
      website: '',
    },
    sampleScripts: [],
    createdAt: profile?.createdAt || nowIso,
    updatedAt: profile?.updatedAt || nowIso,
  };
}

function createInitialSession(nicheOverride?: string): BrainstormSession {
  return {
    id: `session-${Date.now()}`,
    rawThought: '',
    niche: nicheOverride || 'Instagram Growth & High-Retention Short-Form Content',
    targetDurationSeconds: 40,
    questions: [],
    ideas: [],
    updatedAt: new Date().toISOString(),
  };
}

function createInitialChatThread(
  model: ChatModelId = 'gemini-4-hydrogen',
  rolePreset: DirectorRolePreset = 'script-director'
): ChatThread {
  const now = new Date().toISOString();
  return {
    id: `chat-${Date.now()}`,
    title: 'New Director Session',
    model,
    rolePreset,
    messages: [],
    createdAt: now,
    updatedAt: now,
  };
}

function createStarterSavedScript(): ScriptBlueprint {
  const now = new Date().toISOString();
  return {
    id: 'starter-day-31',
    dayNumber: 1,
    seriesTotal: 30,
    title: 'Why Most Reels Lose 70% of Viewers in 2 Seconds',
    subtitle: 'The Visual Proof Opening Framework',
    category: 'Hooks & Retention',
    targetLength: '~40 seconds',
    goal: 'Show why slow verbal intros lose viewer attention and how leading with concrete visual proof + a clear curiosity opening line locks attention through the payoff.',
    studioSetup: {
      framingAndLighting:
        'Clean eye-level talking-head framing with clear visual proof or on-screen example ready for beat 1.',
      bRollNeeded:
        'Before-and-after retention graph or clear split-screen comparing a weak intro against an immediate proof-first hook.',
    },
    timeline: [
      {
        id: 's31-b1',
        timeSegment: '0:00 – 0:04',
        section: 'Visual Hook',
        visualCue: 'Show the final result or sharp contrast visual immediately on frame 1',
        onScreenText: 'STOP SLOW INTROS',
        spokenScript:
          'Most creators lose 70 percent of their audience before they even finish their first sentence.',
      },
      {
        id: 's31-b2',
        timeSegment: '0:04 – 0:06',
        section: 'Retention Hook',
        visualCue: 'Tight punch-in with bold contrast text highlighting the real mechanism',
        onScreenText: 'PROOF BEFORE CONTEXT',
        spokenScript: 'Viewers do not stay for greetings—they stay for an open loop they need closed.',
      },
      {
        id: 's31-b3',
        timeSegment: '0:06 – 0:16',
        section: 'Step 1',
        visualCue: 'Screen recording or visual breakdown showing the first 3 seconds trimmed down',
        onScreenText: '1. CUT THE WARM-UP',
        spokenScript:
          'First, delete every throat-clearing phrase like "Hey guys today I want to talk about" and start mid-insight.',
      },
      {
        id: 's31-b4',
        timeSegment: '0:16 – 0:26',
        section: 'Step 2',
        visualCue: 'Side-by-side comparison of vague claim vs concrete visual proof',
        onScreenText: '2. SHOW THE RESULT FIRST',
        spokenScript:
          'Second, put the finished outcome or surprising mistake on screen in second one so curiosity pulls them forward.',
      },
      {
        id: 's31-b5',
        timeSegment: '0:26 – 0:36',
        section: 'Step 3',
        visualCue: 'Beat-by-beat pacing highlight shifting visuals every 3 to 4 seconds',
        onScreenText: '3. RESET ATTENTION EVERY 4S',
        spokenScript:
          'Third, change visual framing or on-screen text every four seconds so the brain never hits a flat spot.',
      },
      {
        id: 's31-b6',
        timeSegment: '0:36 – 0:40',
        section: 'Final CTA',
        visualCue: 'Direct eye contact with clean callout text at lower third',
        onScreenText: 'SAVE THIS CHECKLIST',
        spokenScript:
          'Save this checklist before scripting your next Reel, and follow for the full breakdown on turning saves into followers.',
      },
    ],
    caption: `Why most Reels lose 70% of viewers in the first 2 seconds.

Great insights fail when they are buried behind a slow intro. Use this 3-part opening checklist before recording your next Reel:
1. Cut the warm-up line and start right on the tension.
2. Put visual proof on frame 1 before explaining the mechanism.
3. Reset visual momentum every 3–4 seconds until the final payoff.

Save this checklist for your next script and follow for more repeatable growth systems.`,
    source: 'generated',
    createdAt: now,
    updatedAt: now,
  };
}

export default function App() {
  useRequireNamespace('workspace');
  useRequireNamespace('explore');
  useRequireNamespace('board');
  useRequireNamespace('settings');
  useRequireNamespace('studio');
  useRequireNamespace('visual');
  const { language: activeUiLanguage, setLanguage: setAppUiLanguage, t: appT } = useLanguage();
  const uiLanguageRef = useRef<UiLanguage>(activeUiLanguage);
  const uiLanguageInitialMountRef = useRef(true);
  const uiLanguageUserChangedRef = useRef(false);
  const isAutostartPreview = useMemo(() => {
    try {
      return new URLSearchParams(window.location.search).get('autostart') === '1';
    } catch {
      return false;
    }
  }, []);

  const [landingPreviewActive, setLandingPreviewActive] = useState<boolean>(() => {
    try {
      const url = new URL(window.location.href);
      return url.searchParams.get('landing') === '1' || url.pathname === '/landing';
    } catch {
      return false;
    }
  });

  const initialAuthOpen = useMemo(() => {
    try {
      const params = new URLSearchParams(window.location.search);
      return Boolean(params.get('ytm_google_auth')) || params.get('auth') === '1';
    } catch {
      return false;
    }
  }, []);

  const initialSelectedPlan = useMemo<SelectedPlanPayload | null>(() => {
    try {
      const pendingV1 = peekPendingCheckoutPlan();
      if (pendingV1) {
        return {
          tier: pendingV1.planId,
          billingCycle: intervalToBillingCycle(pendingV1.interval),
        };
      }
      const raw = window.sessionStorage.getItem('youtumax_selected_plan');
      if (!raw) return null;
      const parsed = JSON.parse(raw) as Partial<SelectedPlanPayload>;
      if (
        (parsed.tier === 'free' ||
          parsed.tier === 'starter' ||
          parsed.tier === 'creator' ||
          parsed.tier === 'pro' ||
          parsed.tier === 'studio') &&
        (parsed.billingCycle === 'monthly' || parsed.billingCycle === 'yearly')
      ) {
        return { tier: parsed.tier, billingCycle: parsed.billingCycle };
      }
      return null;
    } catch {
      return null;
    }
  }, []);

  const exitLandingPreviewToWorkspace = useCallback(() => {
    setLandingPreviewActive(false);
    try {
      const url = new URL(window.location.href);
      let changed = false;
      if (url.searchParams.get('landing') === '1') {
        url.searchParams.delete('landing');
        changed = true;
      }
      if (url.pathname === '/landing') {
        url.pathname = '/';
        changed = true;
      }
      if (changed) {
        window.history.replaceState({}, '', url.toString());
      }
    } catch {
      // ignore history errors
    }
  }, []);

  const initialWorkspaceLocation = useMemo(
    () =>
      parseWorkspaceLocationFromUrl(
        typeof window !== 'undefined' ? window.location.href : 'http://localhost/'
      ),
    []
  );

  const [activeSection, setActiveSection] = useState<WorkspaceSection>(
    initialWorkspaceLocation.section
  );
  const [activeSubTabs, setActiveSubTabs] = useState<WorkspaceSubTabMap>(
    initialWorkspaceLocation.subTabs
  );
  const [discoverTrackedMode, setDiscoverTrackedMode] = useState<'creators' | 'my-channel'>(
    () => initialWorkspaceLocation.discoverTrackedMode || 'creators'
  );
  const [discoverSoundsMode, setDiscoverSoundsMode] = useState<'library' | 'sound-lab' | 'sfx-vault'>('library');
  const [vaultBlueprintsMode, setVaultBlueprintsMode] = useState<
    'blueprints' | 'hooks' | 'analyzer' | 'dm-inbox' | 'docs'
  >('blueprints');
  const [vaultCategoryFilter, setVaultCategoryFilter] = useState<string>('All');
  const [studioScriptsMode, setStudioScriptsMode] = useState<
    'scripts' | 'brainstorm' | 'storyboard'
  >(() => initialWorkspaceLocation.studioScriptsMode || 'scripts');
  const [storyboardPickerScriptId, setStoryboardPickerScriptId] = useState<string>('');
  const [pipelineMode, setPipelineMode] = useState<'shoot-board' | 'timeline'>(
    () => initialWorkspaceLocation.pipelineMode || 'shoot-board'
  );
  const [planSubView, setPlanSubView] = useState<'weekly' | 'shoot-board' | 'results' | 'timeline'>(() =>
    initialWorkspaceLocation.pipelineMode === 'timeline' ? 'timeline' : 'weekly'
  );

  const [activeTab, setActiveTab] = useState<ActiveTab>(() =>
    mapWorkspaceToLegacyTab(
      initialWorkspaceLocation.section,
      initialWorkspaceLocation.subTabs[initialWorkspaceLocation.section]
    )
  );
  const [librarySubTab, setLibrarySubTab] = useState<LibrarySubTab>('vault');
  const [studioMobileScreen, setStudioMobileScreen] = useState<StudioMobileScreen>('overview');
  const [studioViewMode, setStudioViewMode] = useState<StudioViewMode>('editor');
  const [postAdaptStudioToast, setPostAdaptStudioToast] = useState<{
    id: string;
    message: string;
    shelfId: StudioShelfId;
  } | null>(null);
  const [autoSelectShelfScriptId, setAutoSelectShelfScriptId] = useState<string | null>(null);
  const [studioNewProjectNonce, setStudioNewProjectNonce] = useState<number>(0);
  const [showCreateLaunchpad, setShowCreateLaunchpad] = useState<boolean>(true);
  const directOpenArtifactGuardUntilRef = useRef<number>(0);
  useEffect(() => {
    if (!postAdaptStudioToast) return;
    const timer = window.setTimeout(() => {
      setPostAdaptStudioToast((prev) => (prev?.id === postAdaptStudioToast.id ? null : prev));
    }, 5200);
    return () => window.clearTimeout(timer);
  }, [postAdaptStudioToast]);
  const [carouselWorkspaceMode, setCarouselWorkspaceMode] =
    useState<CarouselWorkspaceMode>('photo-designer');
  const [analyzerMode, setAnalyzerMode] = useState<'video' | 'script-learning'>('video');
  const [navHistory, setNavHistory] = useState<MobileNavLocation[]>([]);

  const [studioDesktopAgentOpen, setStudioDesktopAgentOpen] = useState<boolean>(false);
  const allowNextStudioAgentOpenRef = useRef<boolean>(false);
  const [contentStudioRepurposeSeed, setContentStudioRepurposeSeed] = useState<{
    title: string;
    content: string;
  } | null>(null);
  const [pendingAdaptRequest, setPendingAdaptRequest] = useState<{
    requestId: string;
    reel: GlobalReelItem;
  } | null>(null);
  const [studioInspirationStatus, setStudioInspirationStatus] =
    useState<StudioInspirationStatus | null>(null);
  const [lastAdaptedReel, setLastAdaptedReel] = useState<GlobalReelItem | null>(null);
  const [pendingAgentStarter, setPendingAgentStarter] = useState<{
    requestId: string;
    text: string;
    reelTitle: string;
    creatorHandle?: string;
    analysis?: InspirationAnalysisResult | null;
  } | null>(null);
  const activeAdaptRequestIdRef = useRef<string | null>(null);
  const adaptPhaseTimersRef = useRef<number[]>([]);

  useEffect(() => {
    if (activeSection === 'studio' && activeSubTabs.studio === 'ai-agent') {
      setMrCopilotOpen(false);
      if (allowNextStudioAgentOpenRef.current) {
        allowNextStudioAgentOpenRef.current = false;
      } else {
        setStudioDesktopAgentOpen(false);
      }
    }
  }, [activeSection, activeSubTabs.studio]);

  const isAdminRef = useRef<boolean>(false);
  const [mobileSheetDismissNonce, setMobileSheetDismissNonce] = useState(0);
  const [activeMobileShellSheet, setActiveMobileShellSheet] =
    useState<MobileOpenSheetId>(null);
  const [isMobileViewport, setIsMobileViewport] = useState<boolean>(() =>
    typeof window !== 'undefined' ? window.innerWidth < 768 : false
  );

  useEffect(() => {
    if (typeof window === 'undefined') return;
    const syncViewport = () => setIsMobileViewport(window.innerWidth < 768);
    window.addEventListener('resize', syncViewport);
    return () => window.removeEventListener('resize', syncViewport);
  }, []);

  const dismissBlockingMobileOverlays = useCallback(() => {
    if (typeof window !== 'undefined' && window.innerWidth < 768) {
      setMrCopilotOpen(false);
    }
    setMobileSheetDismissNonce((n) => n + 1);
  }, []);

  interface NavigateWorkspaceOptions {
    discoverTrackedMode?: 'creators' | 'my-channel';
    discoverSoundsMode?: 'library' | 'sfx-vault' | 'sound-lab';
    vaultBlueprintsMode?: 'blueprints' | 'hooks' | 'analyzer' | 'dm-inbox' | 'docs';
    studioScriptsMode?: 'scripts' | 'brainstorm' | 'storyboard';
    pipelineMode?: 'shoot-board' | 'timeline';
    studioViewMode?: 'editor' | 'pipeline';
    studioMobileScreen?: StudioMobileScreen;
    replace?: boolean;
    fromPopstate?: boolean;
    skipScrollReset?: boolean;
  }

  const navigateWorkspace = useCallback(
    (
      section: WorkspaceSection,
      subTab?: WorkspaceSubTab,
      opts?: NavigateWorkspaceOptions
    ) => {
      const targetSubTab: WorkspaceSubTab = subTab ?? activeSubTabs[section];
      const effectiveSubTab: WorkspaceSubTab =
        section === 'dna' && targetSubTab === 'system-status' && !isAdminRef.current
          ? ('profile' as WorkspaceSubTab)
          : targetSubTab;

      setActiveSection(section);
      setActiveSubTabs((prev) =>
        prev[section] === effectiveSubTab ? prev : { ...prev, [section]: effectiveSubTab }
      );

      if (opts?.discoverSoundsMode) {
        setDiscoverSoundsMode(opts.discoverSoundsMode);
      } else if (section === 'discover' && effectiveSubTab === 'sounds') {
        setDiscoverSoundsMode('library');
      }

      if (opts?.discoverTrackedMode) {
        setDiscoverTrackedMode(opts.discoverTrackedMode);
      } else if (section === 'discover' && effectiveSubTab === 'tracked') {
        setDiscoverTrackedMode('creators');
      }

      if (opts?.studioScriptsMode) {
        setStudioScriptsMode(opts.studioScriptsMode);
      } else if (section === 'studio' && effectiveSubTab === 'scripts') {
        setStudioScriptsMode('scripts');
      }

      if (opts?.studioViewMode) {
        setStudioViewMode(opts.studioViewMode);
      } else if (section === 'studio' && effectiveSubTab === 'scripts') {
        setStudioViewMode('editor');
      }

      if (opts?.studioMobileScreen) {
        setStudioMobileScreen(opts.studioMobileScreen);
      }

      if (opts?.pipelineMode) {
        setPipelineMode(opts.pipelineMode);
        if (opts.pipelineMode === 'timeline') {
          setPlanSubView('timeline');
        }
      }

      if (opts?.vaultBlueprintsMode) {
        setVaultBlueprintsMode(opts.vaultBlueprintsMode);
      } else if (
        section === 'vault' &&
        effectiveSubTab === 'blueprints' &&
        (vaultBlueprintsMode === 'analyzer' || vaultBlueprintsMode === 'dm-inbox')
      ) {
        setVaultBlueprintsMode('blueprints');
      }

      if (section === 'studio' && effectiveSubTab === 'ai-agent') {
        setMrCopilotOpen(false);
      }

      // Auto-dismiss blocking mobile sheets (Command Hub, Helper, Quick-Create, AI Agent) on navigation
      dismissBlockingMobileOverlays();

      const nextLegacyTab: ActiveTab =
        section === 'discover' &&
        effectiveSubTab === 'tracked' &&
        opts?.discoverTrackedMode === 'my-channel'
          ? 'performance'
          : section === 'studio' &&
              effectiveSubTab === 'scripts' &&
              opts?.studioScriptsMode === 'brainstorm'
            ? 'brainstorm'
            : section === 'studio' &&
                effectiveSubTab === 'scripts' &&
                opts?.studioScriptsMode === 'storyboard'
              ? 'storyboard'
              : mapWorkspaceToLegacyTab(section, effectiveSubTab);
      setActiveTab(nextLegacyTab);

      if (!opts?.fromPopstate && typeof window !== 'undefined' && window.history) {
        const histPayload = serializeWorkspaceHistoryState({
          section,
          subTab: effectiveSubTab,
          discoverTrackedMode: opts?.discoverTrackedMode,
          discoverSoundsMode: opts?.discoverSoundsMode,
          studioScriptsMode: opts?.studioScriptsMode,
          pipelineMode: opts?.pipelineMode,
        });
        try {
          if (opts?.replace && typeof window.history.replaceState === 'function') {
            window.history.replaceState(histPayload, '');
          } else if (typeof window.history.pushState === 'function') {
            window.history.pushState(histPayload, '');
          }
        } catch {
          // ignore sandboxed iframe history restrictions
        }
      }

      if (!opts?.skipScrollReset) {
        resetWorkspaceScrollPosition();
      }
    },
    [activeSubTabs, vaultBlueprintsMode, dismissBlockingMobileOverlays]
  );

  const navigateWorkspaceRef = useRef(navigateWorkspace);
  navigateWorkspaceRef.current = navigateWorkspace;

  const handleSelectWorkspaceSection = useCallback(
    (section: WorkspaceSection) => {
      if (section === 'studio') {
        directOpenArtifactGuardUntilRef.current = 0;
        setShowCreateLaunchpad((prev) =>
          resolveCreateLaunchpadOnNavigation({
            currentShowLaunchpad: prev,
            intent: 'explicit_create_nav',
            targetSection: 'studio',
            targetSubTab: 'scripts',
          })
        );
        navigateWorkspace('studio', 'scripts', { studioScriptsMode: 'scripts' });
        return;
      }
      navigateWorkspace(section, activeSubTabs[section]);
    },
    [activeSubTabs, navigateWorkspace]
  );

  const handleSelectWorkspaceSubTab = useCallback(
    (section: WorkspaceSection, subTab: WorkspaceSubTab) => {
      if (section === 'studio' && subTab === 'scripts') {
        directOpenArtifactGuardUntilRef.current = 0;
        setShowCreateLaunchpad((prev) =>
          resolveCreateLaunchpadOnNavigation({
            currentShowLaunchpad: prev,
            intent: 'explicit_create_nav',
            targetSection: section,
            targetSubTab: subTab,
          })
        );
      }
      navigateWorkspace(section, subTab);
    },
    [navigateWorkspace]
  );

  const handleOpenSfxVault = useCallback(() => {
    navigateWorkspace('discover', 'sounds', { discoverSoundsMode: 'sfx-vault' });
  }, [navigateWorkspace]);

  const handleSelectHubTool = useCallback(
    (item: WorkspaceToolRegistryItem) => {
      if (item.actionType === 'open-settings') {
        setSettingsModalOpen(true);
        return;
      }
      navigateWorkspace(item.section, item.subTab, {
        discoverTrackedMode: item.discoverTrackedMode,
        discoverSoundsMode: item.discoverSoundsMode,
        studioScriptsMode: item.studioScriptsMode,
        pipelineMode: item.pipelineMode,
      });
    },
    [navigateWorkspace]
  );

  const handleSelectFloatingDockItem = useCallback(
    (id: FloatingDockItemId) => {
      switch (id) {
        case 'discover': {
          const nextSubTab =
            activeSubTabs.discover === 'tracked' ? 'videoradar' : activeSubTabs.discover;
          navigateWorkspace('discover', nextSubTab, { discoverTrackedMode: 'creators' });
          break;
        }
        case 'brainstorm': {
          navigateWorkspace('studio', 'scripts', { studioScriptsMode: 'brainstorm' });
          break;
        }
        case 'vault': {
          const nextSubTab =
            activeSubTabs.vault === 'quick-notes' ? 'projects' : activeSubTabs.vault;
          navigateWorkspace('vault', nextSubTab, {
            vaultBlueprintsMode:
              nextSubTab === 'blueprints' &&
              (vaultBlueprintsMode === 'analyzer' || vaultBlueprintsMode === 'dm-inbox')
                ? 'blueprints'
                : undefined,
          });
          break;
        }
        case 'dm-inbox': {
          navigateWorkspace('dm-inbox', 'inbox');
          break;
        }
        case 'video-analyzer': {
          navigateWorkspace('video-analyzer', 'analyzer');
          break;
        }
        case 'video-editor': {
          navigateWorkspace('video-editor', 'editor');
          break;
        }
        case 'studio': {
          directOpenArtifactGuardUntilRef.current = 0;
          setShowCreateLaunchpad((prev) =>
            resolveCreateLaunchpadOnNavigation({
              currentShowLaunchpad: prev,
              intent: 'explicit_create_nav',
              targetSection: 'studio',
              targetSubTab: 'scripts',
            })
          );
          navigateWorkspace('studio', 'scripts', {
            studioScriptsMode: 'scripts',
            studioViewMode: 'editor',
          });
          break;
        }
        case 'carousels': {
          navigateWorkspace('studio', 'carousels');
          break;
        }
        case 'content-studio': {
          navigateWorkspace('content-studio', 'studio');
          break;
        }
        case 'pipeline': {
          navigateWorkspace('pipeline', 'board', { pipelineMode: 'shoot-board' });
          break;
        }
        case 'pulse': {
          navigateWorkspace('discover', 'tracked', { discoverTrackedMode: 'my-channel' });
          break;
        }
        case 'calendar': {
          navigateWorkspace('pipeline', 'board', { pipelineMode: 'timeline' });
          break;
        }
        case 'notes': {
          navigateWorkspace('vault', 'quick-notes');
          break;
        }
        case 'storyboard': {
          navigateWorkspace('studio', 'scripts', { studioScriptsMode: 'storyboard' });
          break;
        }
        case 'dna': {
          const safeDnaTab =
            activeSubTabs.dna === 'system-status' && !isAdminRef.current
              ? 'profile'
              : activeSubTabs.dna;
          navigateWorkspace('dna', safeDnaTab);
          break;
        }
      }
    },
    [activeSubTabs, vaultBlueprintsMode, navigateWorkspace]
  );

  // Standalone Video Editor workspace optional linked script ID (null = Freeform / No Script)
  const [videoEditorScriptId, setVideoEditorScriptId] = useState<string | null>(null);
  const handleOpenVideoEditor = useCallback(
    (scriptId?: string | null) => {
      if (scriptId !== undefined) {
        setVideoEditorScriptId(scriptId || null);
      }
      navigateWorkspace('video-editor', 'editor');
    },
    [navigateWorkspace]
  );

  // Fresh post-Creator DNA transition bridge (strictly in-memory, never triggered on refresh)
  const [dnaBridgeNiche, setDnaBridgeNiche] = useState<string | null>(null);
  const [focusedRadarFormatFilter, setFocusedRadarFormatFilter] =
    useState<VideoRadarFormatFilter | null>(null);
  const [firstWinBannerDismissed, setFirstWinBannerDismissed] = useState<boolean>(() =>
    isFirstWinActivationBannerDismissed()
  );
  const [emailVerificationGateMessage, setEmailVerificationGateMessage] = useState<string | null>(
    null
  );
  const [resendVerificationCooldownSec, setResendVerificationCooldownSec] = useState<number>(0);
  const [onboardingSevenDayBanner, setOnboardingSevenDayBanner] = useState<{
    niche: string;
    taskCount: number;
    starterScriptId?: string;
  } | null>(null);
  const dnaBridgeLaunchTourRef = useRef(false);
  const handleCompleteDnaBridge = useCallback(() => {
    setDnaBridgeNiche(null);
    if (dnaBridgeLaunchTourRef.current) {
      dnaBridgeLaunchTourRef.current = false;
      setProductTourOpen(true);
    }
  }, []);

  useEffect(() => {
    if (resendVerificationCooldownSec <= 0 || typeof window === 'undefined') return;
    const timer = window.setInterval(() => {
      setResendVerificationCooldownSec((prev) => (prev <= 1 ? 0 : prev - 1));
    }, 1000);
    return () => window.clearInterval(timer);
  }, [resendVerificationCooldownSec]);

  useEffect(() => {
    return subscribeBillingEvents((event) => {
      if (event.type === 'email_verification_required') {
        setEmailVerificationGateMessage(event.message);
      }
    });
  }, []);

  // One-time dismissible "First Video" 3-step momentum checklist persisted in localStorage
  const [firstVideoChecklist, setFirstVideoChecklist] = useState<FirstVideoChecklistState>(() =>
    loadFirstVideoChecklist(true)
  );
  const updateFirstVideoChecklist = useCallback((patch: Partial<FirstVideoChecklistState>) => {
    setFirstVideoChecklist((prev) => {
      const next: FirstVideoChecklistState = { ...prev, ...patch };
      saveFirstVideoChecklist(next);
      return next;
    });
  }, []);

  // Dark-room Pipeline confirmation toast (positioned safely above mobile bottom nav)
  const [pipelineToast, setPipelineToast] = useState<{
    title: string;
    kind: 'script' | 'carousel';
  } | null>(null);
  const pipelineToastTimerRef = useRef<number | null>(null);
  const showPipelineToast = useCallback((title: string, kind: 'script' | 'carousel') => {
    if (pipelineToastTimerRef.current) {
      window.clearTimeout(pipelineToastTimerRef.current);
    }
    setPipelineToast({ title: title.trim() || (kind === 'script' ? 'Untitled Script' : 'Untitled Carousel'), kind });
    pipelineToastTimerRef.current = window.setTimeout(() => {
      setPipelineToast(null);
      pipelineToastTimerRef.current = null;
    }, 5200);
  }, []);

  useEffect(() => {
    return () => {
      if (pipelineToastTimerRef.current) {
        window.clearTimeout(pipelineToastTimerRef.current);
      }
    };
  }, []);

  const currentMobileLocation = useMemo<MobileNavLocation>(() => {
    if (activeTab === 'studio') {
      return {
        tab: 'studio',
        subView: studioViewMode === 'pipeline' ? 'pipeline' : studioMobileScreen,
      };
    }
    if (activeTab === 'library') {
      return { tab: 'library', subView: librarySubTab };
    }
    if (activeTab === 'carousels') {
      return { tab: 'carousels', subView: carouselWorkspaceMode };
    }
    return { tab: activeTab };
  }, [activeTab, studioMobileScreen, studioViewMode, librarySubTab, carouselWorkspaceMode]);

  const navHistoryRef = useRef<MobileNavLocation[]>(navHistory);
  navHistoryRef.current = navHistory;
  const currentMobileLocationRef = useRef<MobileNavLocation>(currentMobileLocation);
  currentMobileLocationRef.current = currentMobileLocation;

  const applyMobileLocationState = (
    loc: MobileNavLocation,
    options?: { fromPopstate?: boolean; replace?: boolean }
  ) => {
    const safeTab = normalizeStudioTab(loc.tab);
    if (safeTab === 'library' && isLibrarySubTab(loc.subView)) {
      setLibrarySubTab(loc.subView);
    } else if (
      safeTab === 'carousels' &&
      (loc.subView === 'photo-designer' || loc.subView === 'script-planner')
    ) {
      setCarouselWorkspaceMode(loc.subView);
    }

    const mapped = mapLegacyTabToWorkspace(safeTab, loc.subView);
    if (mapped.vaultBlueprintsMode === 'dm-inbox') {
      navigateWorkspaceRef.current('dm-inbox', 'inbox', {
        fromPopstate: options?.fromPopstate,
        replace: options?.replace,
      });
      return;
    }
    if (mapped.vaultBlueprintsMode === 'analyzer') {
      navigateWorkspaceRef.current('video-analyzer', 'analyzer', {
        fromPopstate: options?.fromPopstate,
        replace: options?.replace,
      });
      return;
    }

    navigateWorkspaceRef.current(mapped.section, mapped.subTab, {
      discoverTrackedMode: mapped.discoverTrackedMode,
      discoverSoundsMode: mapped.discoverSoundsMode,
      vaultBlueprintsMode: mapped.vaultBlueprintsMode,
      studioScriptsMode: mapped.studioScriptsMode,
      pipelineMode: mapped.pipelineMode,
      studioViewMode:
        safeTab === 'studio'
          ? loc.subView === 'pipeline'
            ? 'pipeline'
            : 'editor'
          : undefined,
      studioMobileScreen:
        safeTab === 'studio'
          ? loc.subView === 'editor'
            ? 'editor'
            : 'overview'
          : undefined,
      fromPopstate: options?.fromPopstate,
      replace: options?.replace,
    });
  };

  const navigateToLocation = (
    next: MobileNavLocation,
    options?: { fromPopstate?: boolean; skipHistory?: boolean }
  ) => {
    const normalizedNext: MobileNavLocation = {
      ...next,
      tab: normalizeStudioTab(next.tab),
    };
    const prev = currentMobileLocationRef.current;
    if (!options?.skipHistory && !sameMobileLocation(prev, normalizedNext)) {
      setNavHistory((stack) => pushMobileNavLocation(stack, prev));
    }
    applyMobileLocationState(normalizedNext, {
      fromPopstate: options?.fromPopstate,
      replace: options?.skipHistory,
    });
  };

  const navigateTab = (
    tab: ActiveTab,
    options?: {
      studioScreen?: StudioMobileScreen;
      studioMode?: StudioViewMode;
      libraryTab?: LibrarySubTab;
      carouselMode?: CarouselWorkspaceMode;
    }
  ) => {
    const safeTab = normalizeStudioTab(tab);
    if (safeTab === 'studio') {
      navigateToLocation({
        tab: 'studio',
        subView:
          options?.studioMode === 'pipeline'
            ? 'pipeline'
            : (options?.studioScreen ?? 'overview'),
      });
      return;
    }
    if (safeTab === 'library') {
      navigateToLocation({
        tab: 'library',
        subView: options?.libraryTab ?? librarySubTab,
      });
      return;
    }
    if (safeTab === 'carousels') {
      navigateToLocation({
        tab: 'carousels',
        subView: options?.carouselMode ?? carouselWorkspaceMode,
      });
      return;
    }
    navigateToLocation({ tab });
  };

  const handleMobileBack = (options?: { fromPopstate?: boolean }) => {
    const { canGoBack, target, nextStack } = resolveMobileBackTarget(
      navHistoryRef.current,
      currentMobileLocationRef.current
    );
    if (!canGoBack || !target) return;
    setNavHistory(nextStack);
    applyMobileLocationState(target, {
      fromPopstate: options?.fromPopstate,
      replace: !options?.fromPopstate,
    });
  };

  useEffect(() => {
    if (typeof window === 'undefined') return;
    try {
      const initialHist = serializeWorkspaceHistoryState({
        section: initialWorkspaceLocation.section,
        subTab: initialWorkspaceLocation.subTabs[initialWorkspaceLocation.section],
        discoverTrackedMode: initialWorkspaceLocation.discoverTrackedMode,
        studioScriptsMode: initialWorkspaceLocation.studioScriptsMode,
        pipelineMode: initialWorkspaceLocation.pipelineMode,
      });
      window.history.replaceState(initialHist, '');
    } catch {
      // ignore
    }
    const onPopState = (event: PopStateEvent) => {
      const stateNav = (event.state as {
        ytmWorkspaceNav?: {
          section: WorkspaceSection;
          subTab: WorkspaceSubTab;
          discoverTrackedMode?: 'creators' | 'my-channel';
          discoverSoundsMode?: 'library' | 'sfx-vault' | 'sound-lab';
          studioScriptsMode?: 'scripts' | 'brainstorm' | 'storyboard';
          pipelineMode?: 'shoot-board' | 'timeline';
        };
      } | null)?.ytmWorkspaceNav;

      if (stateNav && stateNav.section) {
        navigateWorkspaceRef.current(stateNav.section, stateNav.subTab, {
          discoverTrackedMode: stateNav.discoverTrackedMode,
          discoverSoundsMode: stateNav.discoverSoundsMode,
          studioScriptsMode: stateNav.studioScriptsMode,
          pipelineMode: stateNav.pipelineMode,
          fromPopstate: true,
        });
        return;
      }

      const parsedUrlLoc = parseWorkspaceLocationFromUrl(window.location.href);
      navigateWorkspaceRef.current(
        parsedUrlLoc.section,
        parsedUrlLoc.subTabs[parsedUrlLoc.section],
        {
          discoverTrackedMode: parsedUrlLoc.discoverTrackedMode,
          studioScriptsMode: parsedUrlLoc.studioScriptsMode,
          pipelineMode: parsedUrlLoc.pipelineMode,
          fromPopstate: true,
        }
      );
    };
    window.addEventListener('popstate', onPopState);
    return () => window.removeEventListener('popstate', onPopState);
  }, []);

  const mobileBackResolution = useMemo(
    () => resolveMobileBackTarget(navHistory, currentMobileLocation),
    [navHistory, currentMobileLocation]
  );
  const mobileBackLabel = useMemo(
    () => getMobileBackButtonLabel(navHistory, currentMobileLocation),
    [navHistory, currentMobileLocation]
  );
  const currentMobileLocationLabel = useMemo(
    () => formatMobileLocationTitle(currentMobileLocation),
    [currentMobileLocation]
  );

  // Lifted Persistent Video Analyzer state (survives tab switches & runs in background)
  const [analyzerFile, setAnalyzerFile] = useState<File | null>(null);
  const [analyzerPreviewUrl, setAnalyzerPreviewUrl] = useState<string | null>(null);
  const [analyzerLinkMeta, setAnalyzerLinkMeta] = useState<AnalyzedLinkMetadata | null>(null);
  const [analyzerVideoMeta, setAnalyzerVideoMeta] = useState<VideoShieldMetadata | null>(null);
  const [analyzerHighDetail, setAnalyzerHighDetail] = useState<boolean>(false);
  const [analyzerBrandNotes, setAnalyzerBrandNotes] = useState('');
  const [analyzerTargetSeconds, setAnalyzerTargetSeconds] = useState<number>(40);
  const [analyzerJob, setAnalyzerJob] = useState<VideoAnalysisJobState | null>(() =>
    loadJson<VideoAnalysisJobState | null>(STORAGE_KEYS.activeVideoJob, null)
  );
  // Start cleanly in upload/history state — never auto-open a phantom previous breakdown on initial mount
  const [analyzerResult, setAnalyzerResult] = useState<VideoAnalysisResult | null>(null);
  const [savedAnalyses, setSavedAnalyses] = useState<VideoAnalysisResult[]>(() =>
    loadJson<VideoAnalysisResult[]>(STORAGE_KEYS.videoAnalysesHistory, [])
  );
  const [analyzerError, setAnalyzerError] = useState<string | null>(null);
  const [hasUnreadAnalysis, setHasUnreadAnalysis] = useState(false);

  const activeTabRef = useRef<ActiveTab>(activeTab);
  activeTabRef.current = activeTab;
  const googleUserRef = useRef<User | null>(null);
  const canPersistWorkspaceLocallyRef = useRef<boolean>(false);

  const analyzerPreviewUrlRef = useRef<string | null>(null);
  analyzerPreviewUrlRef.current = analyzerPreviewUrl;

  useEffect(() => {
    resetWorkspaceScrollPosition();
    if (activeTab === 'analyzer' || activeSection === 'video-analyzer') {
      setHasUnreadAnalysis(false);
    }
  }, [activeTab, activeSection]);

  useEffect(() => {
    return () => {
      if (analyzerPreviewUrlRef.current) {
        URL.revokeObjectURL(analyzerPreviewUrlRef.current);
      }
    };
  }, []);

  const hydratedAnalysisAttemptRef = useRef<Set<string>>(new Set());
  const hydratedBoardAttemptRef = useRef<Set<string>>(new Set());

  useEffect(() => {
    if (!canPersistWorkspaceLocallyRef.current) return;
    try {
      if (analyzerResult) {
        const { stripped, extracted } = stripVideoAnalysisThumbnailsForStorage(analyzerResult);
        if (extracted.length > 0) {
          void saveBlueprintThumbnailsToDb(extracted);
        }
        saveJsonScoped(STORAGE_KEYS.videoAnalysis, stripped);
      } else {
        removeJsonScoped(STORAGE_KEYS.videoAnalysis);
      }
    } catch {
      // ignore storage quota errors
    }
  }, [analyzerResult]);

  useEffect(() => {
    if (!analyzerResult || !Array.isArray(analyzerResult.scenes) || analyzerResult.scenes.length === 0) {
      return;
    }
    const missingCount = analyzerResult.scenes.filter(
      (sc) =>
        (Boolean(sc.thumbnailId) && !sc.thumbnailDataUrl) ||
        (Boolean(sc.customImageId) && !sc.customImageDataUrl)
    ).length;
    if (missingCount === 0) return;

    const attemptKey = `${analyzerResult.id}:${missingCount}`;
    if (hydratedAnalysisAttemptRef.current.has(attemptKey)) return;
    hydratedAnalysisAttemptRef.current.add(attemptKey);

    let cancelled = false;
    void hydrateVideoAnalysisThumbnails(analyzerResult).then((hydrated) => {
      if (cancelled || hydrated === analyzerResult) return;
      setAnalyzerResult((prev) => (prev && prev.id === analyzerResult.id ? hydrated : prev));
    });
    return () => {
      cancelled = true;
    };
  }, [analyzerResult]);

  useEffect(() => {
    if (!canPersistWorkspaceLocallyRef.current) return;
    try {
      const isActive =
        analyzerJob &&
        (analyzerJob.status === 'uploading_to_ai' ||
          analyzerJob.status === 'processing_video' ||
          analyzerJob.status === 'analyzing');
      if (isActive) {
        saveJsonScoped(STORAGE_KEYS.activeVideoJob, analyzerJob);
      } else {
        removeJsonScoped(STORAGE_KEYS.activeVideoJob);
      }
    } catch {
      // ignore storage quota errors
    }
  }, [analyzerJob]);

  // Background polling loop for active server video analysis job (keeps running across all tabs)
  const pollingJobId =
    analyzerJob &&
    analyzerJob.jobId &&
    analyzerJob.jobId !== 'initializing' &&
    analyzerJob.jobId !== 'link-initializing' &&
    !analyzerJob.jobId.startsWith('link-done-') &&
    (analyzerJob.status === 'uploading_to_ai' ||
      analyzerJob.status === 'processing_video' ||
      analyzerJob.status === 'analyzing')
      ? analyzerJob.jobId
      : null;

  useEffect(() => {
    if (!pollingJobId) return;
    let cancelled = false;

    const pollOnce = async () => {
      try {
        const res = await aiFetch(`/api/video/jobs/${pollingJobId}`);
        const data = await parseJsonResponse<{
          jobId?: string;
          fileName?: string;
          status?: VideoAnalysisJobState['status'];
          stageLabel?: string;
          progressPercent?: number;
          result?: VideoAnalysisResult;
          error?: string;
        }>(res);

        if (cancelled) return;

        if (!res.ok) {
          if (res.status === 404) {
            setAnalyzerJob(null);
            removeJsonScoped(STORAGE_KEYS.activeVideoJob);
            return;
          }
          throw new Error(data.error || 'Unable to check background analysis progress.');
        }

        const nextStatus = data.status || 'analyzing';
        setAnalyzerJob((prev) => ({
          jobId: pollingJobId,
          fileName: data.fileName || prev?.fileName || 'reference-video',
          status: nextStatus,
          stageLabel: data.stageLabel || prev?.stageLabel || 'Analyzing video...',
          progressPercent: typeof data.progressPercent === 'number' ? data.progressPercent : prev?.progressPercent ?? 50,
          error: data.error,
        }));

        if (nextStatus === 'completed' && data.result) {
          const completedResult = data.result;
          setAnalyzerResult(completedResult);
          setSavedAnalyses((prev) => [
            completedResult,
            ...prev.filter((item) => item.id !== completedResult.id),
          ].slice(0, 20));
          setAnalyzerError(null);
          if (googleUserRef.current?.emailVerified) {
            trackCloudWrite(
              'analyses',
              completedResult.id,
              saveVideoAnalysisToCloud(googleUserRef.current.uid, completedResult),
              'Failed to save video analysis to cloud.'
            );
          }
          if (activeTabRef.current !== 'analyzer') {
            setHasUnreadAnalysis(true);
          }
        } else if (nextStatus === 'failed') {
          setAnalyzerError(data.error || 'Video analysis failed. Please try again.');
        }
      } catch (err) {
        if (!cancelled) {
          setAnalyzerError(err instanceof Error ? err.message : 'Lost connection while polling video analysis.');
          setAnalyzerJob((prev) => (prev ? { ...prev, status: 'failed', stageLabel: 'Connection interrupted' } : null));
        }
      }
    };

    void pollOnce();
    const timer = window.setInterval(() => {
      void pollOnce();
    }, 2000);

    return () => {
      cancelled = true;
      window.clearInterval(timer);
    };
  }, [pollingJobId]);

  // Persisted Style DNA profiles (includes universal Creator Core base blueprint + user custom styles)
  const [styleProfiles, setStyleProfiles] = useState<StyleDNA[]>(() => {
    const loaded = loadJson<StyleDNA[]>(STORAGE_KEYS.styles, []);
    return ensureBuiltInStyleProfiles(loaded);
  });

  const [activeStyleId, setActiveStyleId] = useState<string>(() =>
    normalizeActiveStyleId(loadJson<string>(STORAGE_KEYS.activeStyle, DEFAULT_STYLE_DNA.id))
  );

  // Persisted Saved Scripts Library (starts cleanly empty for fresh accounts — zero demo seeding)
  const initialScriptStorageRef = useRef<ReturnType<typeof loadScriptsFromStorage> | null>(null);
  if (initialScriptStorageRef.current === null) {
    initialScriptStorageRef.current = loadScriptsFromStorage(window.localStorage, []);
  }
  const [savedScripts, setSavedScripts] = useState<ScriptBlueprint[]>(
    () => initialScriptStorageRef.current!.scripts
  );
  const scriptStorageFingerprintsRef = useRef<Record<string, string>>(
    initialScriptStorageRef.current.fingerprints
  );
  const scriptStorageOrderedIdsRef = useRef<string[]>(
    initialScriptStorageRef.current.scripts.map((s) => s.id)
  );

  const [activeScriptId, setActiveScriptId] = useState<string>(() => {
    const storedId = loadJson<string>(STORAGE_KEYS.activeScriptId, '');
    return pickSafeActiveScriptId(savedScripts, storedId, { preferNonArchived: true });
  });

  // Pass 5: Auto-check FIRST VIDEO checklist "3. Draft First Script" (3/3) immediately whenever >= 1 active script exists
  useEffect(() => {
    const hasActiveScript = savedScripts.some((s) => !s.archived);
    if (hasActiveScript && !firstVideoChecklist.draftedScript) {
      updateFirstVideoChecklist({ draftedScript: true });
    }
  }, [savedScripts, firstVideoChecklist.draftedScript, updateFirstVideoChecklist]);

  useEffect(() => {
    if (!canPersistWorkspaceLocallyRef.current) return;
    saveJsonScoped(STORAGE_KEYS.activeScriptId, activeScriptId);
  }, [activeScriptId]);

  // Brainstorming state & history
  const [brainstormHistory, setBrainstormHistory] = useState<BrainstormSession[]>(() =>
    loadJson<BrainstormSession[]>(STORAGE_KEYS.brainstorms, [])
  );

  const [currentSession, setCurrentSession] = useState<BrainstormSession>(() =>
    createInitialSession()
  );

  // Multi-turn AI Director Chat threads (100% locked to gemini-4-hydrogen)
  const [chatThreads, setChatThreads] = useState<ChatThread[]>(() => {
    const loaded = loadJson<ChatThread[]>(STORAGE_KEYS.chats, []).map((t) => ({
      ...t,
      model: 'gemini-4-hydrogen' as ChatModelId,
    }));
    return loaded.length > 0 ? loaded : [createInitialChatThread()];
  });
  const [activeChatId, setActiveChatId] = useState<string>(() => chatThreads[0]?.id ?? '');

  // Soundtrack & SFX Blueprint history (100% locked to gemini-4-hydrogen)
  const [musicTracks, setMusicTracks] = useState<MusicTrackRecord[]>(() =>
    loadJson<MusicTrackRecord[]>(STORAGE_KEYS.tracks, []).map((track) => ({
      ...track,
      model: 'gemini-4-hydrogen',
    }))
  );

  // Zero-friction ADHD Idea Notes & Automatic Reminders
  const [ideaNotes, setIdeaNotes] = useState<IdeaNote[]>(() =>
    loadJson<IdeaNote[]>(STORAGE_KEYS.notes, []).map(sanitizeIdeaNoteForStorage)
  );
  // Daily Production Calendar & Progress Tasks (clean empty default for fresh accounts)
  const [calendarTasks, setCalendarTasks] = useState<CalendarPlanItem[]>(() => {
    const loaded = loadJson<CalendarPlanItem[]>(STORAGE_KEYS.calendarTasks, []);
    return Array.isArray(loaded) ? loaded : [];
  });
  const [homeFocusedDateKey, setHomeFocusedDateKey] = useState<string | null>(null);
  const [focusedTimelineTab, setFocusedTimelineTab] = useState<string | null>(null);
  const [focusedRadarReelShortcode, setFocusedRadarReelShortcode] = useState<string | null>(null);
  const [focusedRadarSearchQuery, setFocusedRadarSearchQuery] = useState<string | null>(null);
  const [radarFreshResetNonce, setRadarFreshResetNonce] = useState(0);
  const triggerFreshRadarReset = useCallback(() => {
    setRadarFreshResetNonce((prev) => prev + 1);
  }, []);
  const isVideoRadarActive =
    activeSection === 'discover' && activeSubTabs.discover === 'videoradar';
  // Normal tab return to VideoRadar uses Smart Resume (instant 0ms resume from Session Queue).
  // Explicit fresh reset runs ONLY on brand logo click, active VideoRadar tab re-tap, Batch New, or filter changes.
  const handleBrandLogoClick = useCallback(() => {
    setFocusedRadarReelShortcode(null);
    setFocusedRadarSearchQuery(null);
    triggerFreshRadarReset();
    if (isVideoRadarActive) {
      return;
    }
    setDiscoverTrackedMode('creators');
    setActiveSection('discover');
    setActiveSubTabs((prev) => ({ ...prev, discover: 'videoradar' }));
    setActiveTab(mapWorkspaceToLegacyTab('discover', 'videoradar'));
  }, [isVideoRadarActive, triggerFreshRadarReset]);
  const [quickNoteOpen, setQuickNoteOpen] = useState(false);
  const [quickIgStoriesOpen, setQuickIgStoriesOpen] = useState(false);
  const [mobileStoryboardPickerOpen, setMobileStoryboardPickerOpen] = useState(false);
  const [savedQuickStories, setSavedQuickStories] = useState<PersistedQuickStorySequence[]>([]);
  const [activeQuickStoryId, setActiveQuickStoryId] = useState<string | null>(null);
  const [brainstormToolRequest, setBrainstormToolRequest] = useState<{
    tool: BrainstormToolTab;
    id: number;
  } | null>(null);
  const [quickNoteInitialFiles, setQuickNoteInitialFiles] = useState<File[]>([]);
  const [reminderNowMs, setReminderNowMs] = useState<number>(() => Date.now());
  const [browserAlertsEnabled, setBrowserAlertsEnabled] = useState<boolean>(() =>
    loadJson<boolean>(STORAGE_KEYS.browserAlerts, false)
  );
  const [notificationPermission, setNotificationPermission] = useState<
    NotificationPermission | 'unsupported'
  >(() =>
    typeof window !== 'undefined' && 'Notification' in window
      ? Notification.permission
      : 'unsupported'
  );
  const notifiedReminderKeysRef = useRef<Set<string>>(new Set());

  // Gemini 4 Hydrogen Reasoning Depth (LOW | MEDIUM | HIGH — user-switchable anytime)
  const [reasoningLevel, setReasoningLevel] = useState<ReasoningLevel>(() =>
    loadStoredReasoningLevel()
  );
  const ultraEcoMode = reasoningLevel === 'LOW';

  // Global HTTP 429 free-tier cooldown banner state
  const [rateLimitNotice, setRateLimitNotice] = useState<RateLimitNotice | null>(null);
  const [rateLimitCountdownSec, setRateLimitCountdownSec] = useState<number>(0);

  useEffect(() => {
    return subscribeRateLimitEvents((notice) => {
      setRateLimitNotice(notice);
      if (notice) {
        setRateLimitCountdownSec(
          Math.max(1, Math.ceil((notice.expiresAt - Date.now()) / 1000))
        );
      } else {
        setRateLimitCountdownSec(0);
      }
    });
  }, []);

  useEffect(() => {
    if (!rateLimitNotice) return;
    const tick = () => {
      const remaining = Math.ceil((rateLimitNotice.expiresAt - Date.now()) / 1000);
      if (remaining <= 0) {
        clearRateLimitNotice();
      } else {
        setRateLimitCountdownSec(remaining);
      }
    };
    tick();
    const timer = window.setInterval(tick, 1000);
    return () => window.clearInterval(timer);
  }, [rateLimitNotice]);

  // Device tagging preference for Idea Notes (defaults to automatic detection)
  const [deviceOverride, setDeviceOverride] = useState<DeviceOverrideOption>(() => {
    try {
      const raw = window.localStorage.getItem(DEVICE_OVERRIDE_STORAGE_KEY);
      if (
        raw === 'auto' ||
        raw === 'iphone' ||
        raw === 'phone' ||
        raw === 'ipad' ||
        raw === 'laptop' ||
        raw === 'desktop'
      ) {
        return raw;
      }
      return 'auto';
    } catch {
      return 'auto';
    }
  });
  const activeCaptureDevice = useMemo(
    () => resolveActiveCaptureDevice(deviceOverride),
    [deviceOverride]
  );

  useEffect(() => {
    if (!canPersistWorkspaceLocallyRef.current) return;
    try {
      window.localStorage.setItem(DEVICE_OVERRIDE_STORAGE_KEY, deviceOverride);
    } catch {
      // ignore storage quota errors
    }
  }, [deviceOverride]);

  // Instagram Carousel Studio decks & reverse-engineered creator blueprints (clean empty default)
  const [carouselDecks, setCarouselDecks] = useState<CarouselDeck[]>(() => {
    const loaded = loadJson<CarouselDeck[]>(STORAGE_KEYS.carouselDecks, []);
    return Array.isArray(loaded) ? loaded : [];
  });
  const [activeCarouselDeckId, setActiveCarouselDeckId] = useState<string>(
    () => carouselDecks[0]?.id ?? ''
  );
  const [carouselBlueprints, setCarouselBlueprints] = useState<CarouselReferenceBlueprint[]>(() =>
    loadJson<CarouselReferenceBlueprint[]>(STORAGE_KEYS.carouselBlueprints, [])
  );
  const [carouselStyleRefs, setCarouselStyleRefs] = useState<CarouselStyleReference[]>(() =>
    loadJson<CarouselStyleReference[]>(STORAGE_KEYS.carouselStyleRefs, [])
  );
  const [carouselFavorites, setCarouselFavorites] = useState<CarouselFavorites>(() =>
    sanitizeCarouselFavorites(loadJson<unknown>(STORAGE_KEYS.carouselFavorites, EMPTY_CAROUSEL_FAVORITES))
  );
  const carouselFavoritesRef = useRef<CarouselFavorites>(carouselFavorites);
  carouselFavoritesRef.current = carouselFavorites;
  const [pendingCarouselSeed, setPendingCarouselSeed] = useState<CarouselNoteSeed | null>(null);
  const [pendingVisualStudioSeed, setPendingVisualStudioSeed] = useState<
    import('./components/visual-studio/types').VisualStudioSeedPayload | null
  >(null);
  const [pendingAgentVisualProject, setPendingAgentVisualProject] = useState<
    import('./components/visual-studio/types').VisualProjectState | null
  >(null);
  const [pendingInspectorTabRequest, setPendingInspectorTabRequest] = useState<{
    id: number;
    tab: 'brief' | 'shoot' | 'caption' | 'edit' | 'results';
    openSheet?: boolean;
  } | null>(null);

  const handleOpenVisualStudio = useCallback(
    (seed: import('./components/visual-studio/types').VisualStudioSeedPayload) => {
      setPendingVisualStudioSeed(seed);
      setActiveSection('studio');
      setActiveSubTabs((prev) => ({ ...prev, studio: 'visual-studio' }));
      setActiveTab('studio');
    },
    []
  );

  useEffect(() => {
    if (!canPersistWorkspaceLocallyRef.current) return;
    saveJsonScoped(STORAGE_KEYS.ultraEcoMode, ultraEcoMode);
  }, [ultraEcoMode]);

  useEffect(() => {
    if (!canPersistWorkspaceLocallyRef.current) return;
    saveJsonScoped(STORAGE_KEYS.carouselDecks, carouselDecks);
  }, [carouselDecks]);

  useEffect(() => {
    if (!canPersistWorkspaceLocallyRef.current) return;
    try {
      window.localStorage.setItem(
        STORAGE_KEYS.carouselBlueprints,
        JSON.stringify(carouselBlueprints)
      );
    } catch {
      // ignore storage quota errors
    }
  }, [carouselBlueprints]);

  useEffect(() => {
    if (!canPersistWorkspaceLocallyRef.current) return;
    try {
      window.localStorage.setItem(
        STORAGE_KEYS.carouselStyleRefs,
        JSON.stringify(carouselStyleRefs)
      );
    } catch {
      // ignore storage quota errors
    }
  }, [carouselStyleRefs]);

  useEffect(() => {
    if (!canPersistWorkspaceLocallyRef.current) return;
    try {
      window.localStorage.setItem(
        STORAGE_KEYS.carouselFavorites,
        JSON.stringify(carouselFavorites)
      );
    } catch {
      // ignore storage quota errors
    }
  }, [carouselFavorites]);

  // Visual Storyboard & Cinematic Production Boards (clean empty default for fresh accounts)
  const [productionBoards, setProductionBoards] = useState<ProductionBoard[]>(() => {
    const loaded = loadJson<ProductionBoard[]>(STORAGE_KEYS.productionBoards, []);
    return Array.isArray(loaded) ? loaded : [];
  });
  const [activeBoardId, setActiveBoardId] = useState<string>(() => {
    const stored = loadJson<string>(STORAGE_KEYS.activeBoardId, '');
    if (stored && productionBoards.some((b) => b.id === stored)) return stored;
    return productionBoards[0]?.id ?? '';
  });

  useEffect(() => {
    if (!canPersistWorkspaceLocallyRef.current) return;
    try {
      window.localStorage.setItem(
        STORAGE_KEYS.productionBoards,
        JSON.stringify(productionBoards.slice(0, 30))
      );
    } catch {
      // ignore storage quota errors
    }
  }, [productionBoards]);

  useEffect(() => {
    if (!canPersistWorkspaceLocallyRef.current) return;
    saveJsonScoped(STORAGE_KEYS.activeBoardId, activeBoardId);
  }, [activeBoardId]);

  // Location-Aware Scene Director & 3D Floor Map
  const [sceneLocations, setSceneLocations] = useState<SceneLocation[]>(() => {
    const loaded = loadJson<SceneLocation[]>(STORAGE_KEYS.sceneLocations, []);
    return upgradeDefaultGymLocationIfStale(Array.isArray(loaded) ? loaded : []);
  });
  const [activeSceneLocationId, setActiveSceneLocationId] = useState<string>(() => {
    const stored = loadJson<string>(STORAGE_KEYS.activeSceneLocationId, '');
    if (stored && sceneLocations.some((l) => l.id === stored)) return stored;
    return sceneLocations[0]?.id ?? BUILT_IN_STUDIO_ROOM_PRESETS[0].id;
  });

  const [scenePlans, setScenePlans] = useState<ScenePlan[]>(() => {
    const loaded = loadJson<ScenePlan[]>(STORAGE_KEYS.scenePlans, []);
    return upgradeStarterScenePlanIfStale(
      Array.isArray(loaded) ? loaded : [],
      BUILT_IN_STUDIO_ROOM_PRESETS[0]
    );
  });
  const [activeScenePlanId, setActiveScenePlanId] = useState<string>(() => {
    const stored = loadJson<string>(STORAGE_KEYS.activeScenePlanId, '');
    if (stored && scenePlans.some((p) => p.id === stored)) return stored;
    return scenePlans[0]?.id ?? '';
  });

  // Opt-in example script pack for Reference Vault (new users start clean)
  const [examplePackLoaded, setExamplePackLoaded] = useState<boolean>(() => {
    try {
      return window.localStorage.getItem('youtumax_example_pack_loaded') === 'true';
    } catch {
      return false;
    }
  });
  const handleLoadExamplePack = () => {
    setExamplePackLoaded(true);
    try {
      window.localStorage.setItem('youtumax_example_pack_loaded', 'true');
    } catch {
      // ignore storage quota errors
    }
  };

  useEffect(() => {
    if (!canPersistWorkspaceLocallyRef.current) return;
    try {
      window.localStorage.setItem(
        STORAGE_KEYS.sceneLocations,
        JSON.stringify(sceneLocations.slice(0, 20))
      );
    } catch {
      // ignore storage quota errors
    }
  }, [sceneLocations]);

  useEffect(() => {
    if (!canPersistWorkspaceLocallyRef.current) return;
    try {
      window.localStorage.setItem(
        STORAGE_KEYS.activeSceneLocationId,
        JSON.stringify(activeSceneLocationId)
      );
    } catch {
      // ignore storage quota errors
    }
  }, [activeSceneLocationId]);

  useEffect(() => {
    if (!canPersistWorkspaceLocallyRef.current) return;
    try {
      window.localStorage.setItem(
        STORAGE_KEYS.scenePlans,
        JSON.stringify(scenePlans.slice(0, 30))
      );
    } catch {
      // ignore storage quota errors
    }
  }, [scenePlans]);

  useEffect(() => {
    if (!canPersistWorkspaceLocallyRef.current) return;
    saveJsonScoped(STORAGE_KEYS.activeScenePlanId, activeScenePlanId);
  }, [activeScenePlanId]);

  // Loading states for AI script generation, script redo/revision & 1-click Script <-> Carousel repurpose
  const [draftingIdeaId, setDraftingIdeaId] = useState<string | null>(null);
  const [isGeneratingQuick, setIsGeneratingQuick] = useState(false);
  const [isRevisingScript, setIsRevisingScript] = useState(false);
  const [isRepurposingToCarousel, setIsRepurposingToCarousel] = useState(false);
  const [isRepurposingToScript, setIsRepurposingToScript] = useState(false);
  const [repurposeError, setRepurposeError] = useState<string | null>(null);

  // Studio Settings: Manual Video Goal Tracker + Optional Series Mode (Day X of Y)
  const [productionSettings, setProductionSettings] = useState<ProductionSettings>(() =>
    sanitizeProductionSettings(
      loadJson<Partial<ProductionSettings> | null>(STORAGE_KEYS.productionSettings, null)
    )
  );
  const [settingsModalOpen, setSettingsModalOpen] = useState(false);

  // Shoot-Day Filming Mode overlay + ADHD Focus Sprint history + Resume tracker
  const [filmingScriptId, setFilmingScriptId] = useState<string | null>(null);
  const [filmingVisualBlueprint, setFilmingVisualBlueprint] = useState<VideoAnalysisResult | null>(null);
  const [filmingBlueprintOrderMode, setFilmingBlueprintOrderMode] = useState<
    'chronological' | 'setup-grouped'
  >('chronological');
  const [focusSprints, setFocusSprints] = useState<FocusSprintRecord[]>(() =>
    loadJson<FocusSprintRecord[]>(STORAGE_KEYS.focusSprints, [])
  );
  const [scriptLearnings, setScriptLearnings] = useState<ScriptLearningInsight[]>(() =>
    loadJson<ScriptLearningInsight[]>(STORAGE_KEYS.scriptLearnings, [])
  );
  const [isAnalyzingScriptPerformance, setIsAnalyzingScriptPerformance] = useState(false);
  const [scriptAnalysisError, setScriptAnalysisError] = useState<string | null>(null);
  const [lastActivity, setLastActivity] = useState<ResumeActivityRecord | null>(() =>
    loadJson<ResumeActivityRecord | null>(STORAGE_KEYS.lastActivity, null)
  );

  useEffect(() => {
    if (!canPersistWorkspaceLocallyRef.current) return;
    try {
      window.localStorage.setItem(
        STORAGE_KEYS.productionSettings,
        JSON.stringify(productionSettings)
      );
    } catch {
      // ignore storage quota errors
    }
  }, [productionSettings]);

  const handleUpdateProductionSettings = (next: ProductionSettings) => {
    const sanitized = sanitizeProductionSettings(next);
    setProductionSettings(sanitized);
    persistWorkspaceDebounced({ productionSettings: sanitized });
  };

  useEffect(() => {
    if (!canPersistWorkspaceLocallyRef.current) return;
    saveJsonScoped(STORAGE_KEYS.focusSprints, focusSprints.slice(0, 200));
  }, [focusSprints]);

  useEffect(() => {
    if (!canPersistWorkspaceLocallyRef.current) return;
    try {
      window.localStorage.setItem(
        STORAGE_KEYS.scriptLearnings,
        JSON.stringify(scriptLearnings.slice(0, 100))
      );
    } catch {
      // ignore storage quota errors
    }
  }, [scriptLearnings]);

  useEffect(() => {
    if (!canPersistWorkspaceLocallyRef.current) return;
    try {
      if (lastActivity) {
        saveJsonScoped(STORAGE_KEYS.lastActivity, lastActivity);
      } else {
        removeJsonScoped(STORAGE_KEYS.lastActivity);
      }
    } catch {
      // ignore storage quota errors
    }
  }, [lastActivity]);

  // Visual AI Board (clean empty defaults for fresh accounts — zero ottercrew auto-seeding)
  const [aiBoardBrands, setAiBoardBrands] = useState<BrandProfile[]>(() => {
    const stored = loadJson<BrandProfile[]>(STORAGE_KEYS.aiBoardBrands, []);
    return Array.isArray(stored) ? stored.map(migrateLegacyBrandProfile) : [];
  });
  const [activeAiBrandId, setActiveAiBrandId] = useState<string>(() => {
    const stored = loadJson<string>(STORAGE_KEYS.activeAiBrandId, '');
    return stored || '';
  });
  const [aiBoards, setAiBoards] = useState<AiBoard[]>(() => {
    const stored = loadJson<AiBoard[]>(STORAGE_KEYS.aiBoards, []);
    return Array.isArray(stored) ? stored.map(migrateLegacyAiBoard) : [];
  });
  const [activeAiBoardId, setActiveAiBoardId] = useState<string>(() => {
    const stored = loadJson<string>(STORAGE_KEYS.activeAiBoardId, '');
    return stored || '';
  });
  const [aiBoardFolders, setAiBoardFolders] = useState<AiBoardFolder[]>(() => {
    const stored = loadJson<AiBoardFolder[]>(STORAGE_KEYS.aiBoardFolders, []);
    return Array.isArray(stored) ? stored.map((f) => ({ ...f, name: migrateLegacyBrandText(f.name) })) : [];
  });
  const [aiBoardVault, setAiBoardVault] = useState<VaultItem[]>(() => {
    const stored = loadJson<VaultItem[]>(STORAGE_KEYS.aiBoardVault, []);
    return Array.isArray(stored) ? stored.map(migrateLegacyVaultItem) : [];
  });
  const [aiBoardTheme, setAiBoardTheme] = useState<BoardThemeMode>(() => {
    const stored = loadJson<BoardThemeMode>(STORAGE_KEYS.aiBoardTheme, 'dark');
    return stored === 'light' ? 'light' : 'dark';
  });
  const aiBoardSaveTimersRef = useRef<Record<string, number>>({});
  const [selectedBoardNodeIds, setSelectedBoardNodeIds] = useState<string[]>([]);

  const { allBoardCards, selectedBoardCards } = useMemo(() => {
    const activeBoard = aiBoards.find((b) => b.id === activeAiBoardId) || aiBoards[0];
    if (!activeBoard) {
      return { allBoardCards: [] as SelectedBoardCardSummary[], selectedBoardCards: [] as SelectedBoardCardSummary[] };
    }
    const groupTitleByNodeId = new Map<string, string>();
    for (const g of activeBoard.groups || []) {
      const gx = g.x;
      const gy = g.y;
      const gw = g.width;
      const gh = g.height;
      for (const n of activeBoard.nodes || []) {
        const cx = n.x + n.width / 2;
        const cy = n.y + n.height / 2;
        if (cx >= gx && cx <= gx + gw && cy >= gy && cy <= gy + gh) {
          groupTitleByNodeId.set(n.id, g.title);
        }
      }
    }
    const cards: SelectedBoardCardSummary[] = (activeBoard.nodes || [])
      .filter((n) => n.kind !== 'chat')
      .map((n) => {
        const bodyParts = [
          n.content || '',
          Array.isArray(n.highlights) && n.highlights.length > 0
            ? `Highlights: ${n.highlights.join(' · ')}`
            : '',
          n.sourceUrl ? `Source: ${n.sourceUrl}` : '',
        ].filter(Boolean);
        const grpTitle = groupTitleByNodeId.get(n.id);
        return {
          id: n.id,
          title: n.title || 'Untitled Card',
          kind: n.kind,
          content: bodyParts.join('\n').trim().slice(0, 1200),
          ...(grpTitle ? { groupTitle: grpTitle } : {}),
        };
      });
    const selectedSet = new Set(selectedBoardNodeIds);
    const selected = cards.filter((c) => selectedSet.has(c.id));
    return { allBoardCards: cards, selectedBoardCards: selected };
  }, [aiBoards, activeAiBoardId, selectedBoardNodeIds]);

  // Nervous System: publish live workspace state snapshot (0ms, 0 tokens)
  // Global Unified YouTuMax AI Agent + Advanced/Developer Mode (OFF by default)
  const [mrCopilotOpen, setMrCopilotOpen] = useState(false);
  const [quickJumpOpen, setQuickJumpOpen] = useState(false);
  const [shortcutsModalOpen, setShortcutsModalOpen] = useState(false);
  const [isFullscreen, setIsFullscreen] = useState(false);
  const [playingJumpReel, setPlayingJumpReel] = useState<GlobalReelItem | null>(null);
  const [quickJumpReels, setQuickJumpReels] = useState<GlobalReelItem[]>([]);
  const [quickJumpCreators, setQuickJumpCreators] = useState<GlobalCreatorItem[]>([]);
  const [structuringScriptNotice, setStructuringScriptNotice] = useState<string | null>(null);
  const [pendingBoardImport, setPendingBoardImport] = useState<PendingBoardImportRequest | null>(
    null
  );
  const [boardImportToast, setBoardImportToast] = useState<string | null>(null);
  const boardImportToastTimerRef = useRef<number | null>(null);
  const [boardFocusNodeRequest, setBoardFocusNodeRequest] = useState<{
    nodeId: string;
    id: number;
  } | null>(null);
  const [boardMobileTabRequest, setBoardMobileTabRequest] = useState<{
    tab: 'canvas' | 'sources' | 'chat';
    id: number;
  } | null>(null);
  const showBoardImportToast = useCallback((message: string) => {
    setBoardImportToast(message);
    if (boardImportToastTimerRef.current) {
      window.clearTimeout(boardImportToastTimerRef.current);
    }
    boardImportToastTimerRef.current = window.setTimeout(() => {
      setBoardImportToast(null);
      boardImportToastTimerRef.current = null;
    }, 3200);
  }, []);
  const [advancedMode, setAdvancedMode] = useState<boolean>(() => readAdvancedModePreference());
  const [copilotPendingMode, setCopilotPendingMode] = useState<{
    mode: CopilotQuickModeId;
    autoPrompt?: string;
    draftPrefill?: string;
    id: number;
  } | null>(null);
  const handleToggleAdvancedMode = useCallback(
    (next: boolean) => {
      setAdvancedMode(next);
      writeAdvancedModePreference(next);
      if (!next) {
        const currentSurface = resolveCanonicalSurfaceKey({
          activeSection,
          activeSubTabs,
          discoverTrackedMode,
          discoverSoundsMode,
          studioScriptsMode,
          pipelineMode,
        });
        if (isSurfaceAdvancedOnly(currentSurface)) {
          if (activeSection === 'discover' || activeSection === 'video-analyzer') {
            setDiscoverSoundsMode('library');
            navigateWorkspace('discover', 'videoradar');
          } else if (activeSection === 'pipeline' || activeSection === 'dm-inbox') {
            navigateWorkspace('pipeline', 'board', { pipelineMode: 'shoot-board' });
          } else if (activeSection === 'vault') {
            navigateWorkspace('vault', 'saved-reels');
          } else {
            navigateWorkspace('studio', 'scripts', { studioScriptsMode: 'scripts' });
          }
        }
        showBoardImportToast(
          'Focused Core Loop enabled — Advanced Studios tucked away (restore anytime in Dock or DNA).'
        );
      } else {
        showBoardImportToast('Advanced Studios unlocked across navigation and AI Agent.');
      }
    },
    [
      activeSection,
      activeSubTabs,
      discoverTrackedMode,
      discoverSoundsMode,
      studioScriptsMode,
      pipelineMode,
      navigateWorkspace,
      showBoardImportToast,
    ]
  );
  const handleOpenCopilotWithMode = useCallback(
    (mode: CopilotQuickModeId, autoPrompt?: string) => {
      if (activeSection === 'studio' && activeSubTabs.studio === 'ai-agent') {
        setMrCopilotOpen(false);
        allowNextStudioAgentOpenRef.current = true;
        setStudioDesktopAgentOpen(true);
        setAiBoardSection('canvas');
        setBoardMobileTabRequest({ tab: 'chat', id: Date.now() });
      } else {
        setMrCopilotOpen(true);
      }
      setCopilotPendingMode({ mode, autoPrompt, id: Date.now() });
    },
    [activeSection, activeSubTabs.studio]
  );
  const [copilotContext, setCopilotContext] = useState<CopilotSelectedContext | null>(null);
  const [copilotRecentActions, setCopilotRecentActions] = useState<string[]>([]);
  const [aiBoardSection, setAiBoardSection] = useState<BoardWorkspaceSection>('canvas');
  const [aiBoardSectionLabel, setAiBoardSectionLabel] = useState<string>('Active Board');
  const [workspaceSessionEpoch, setWorkspaceSessionEpoch] = useState<number>(1);
  const [aiCustomTemplates, setAiCustomTemplates] = useState<BoardTemplate[]>(() =>
    loadJson<BoardTemplate[]>('cutline_ai_board_custom_templates_v1', [])
  );
  const [aiStudioPosts, setAiStudioPosts] = useState<StudioPostProject[]>(() =>
    loadJson<StudioPostProject[]>('cutline_mr_agent_studio_posts_v1', [])
  );
  const [aiScoutedVideos, setAiScoutedVideos] = useState<ReferenceVideoItem[]>(() =>
    loadJson<ReferenceVideoItem[]>('cutline_ai_board_scouted_videos_v1', [])
  );

  useEffect(() => {
    if (!canPersistWorkspaceLocallyRef.current) return;
    saveJsonScoped('cutline_ai_board_custom_templates_v1', aiCustomTemplates.slice(0, 60));
  }, [aiCustomTemplates]);

  useEffect(() => {
    if (!canPersistWorkspaceLocallyRef.current) return;
    saveJsonScoped('cutline_mr_agent_studio_posts_v1', aiStudioPosts.slice(0, 80));
  }, [aiStudioPosts]);

  useEffect(() => {
    if (!canPersistWorkspaceLocallyRef.current) return;
    saveJsonScoped('cutline_ai_board_scouted_videos_v1', aiScoutedVideos.slice(0, 60));
  }, [aiScoutedVideos]);

  const handleSaveCustomBoardTemplate = (tpl: BoardTemplate) => {
    setAiCustomTemplates((prev) => [tpl, ...prev.filter((p) => p.id !== tpl.id)]);
  };
  const handleDeleteCustomBoardTemplate = (id: string) => {
    setAiCustomTemplates((prev) => prev.filter((p) => p.id !== id));
  };
  const handleSaveStudioPost = (post: StudioPostProject) => {
    setAiStudioPosts((prev) => [post, ...prev.filter((p) => p.id !== post.id)]);
  };
  const handleUpdateStudioPostStatus = (id: string, status: StudioPostProject['status']) => {
    setAiStudioPosts((prev) =>
      prev.map((p) => (p.id === id ? { ...p, status, updatedAt: new Date().toISOString() } : p))
    );
  };
  const handleDeleteStudioPost = (id: string) => {
    setAiStudioPosts((prev) => prev.filter((p) => p.id !== id));
  };

  const [aiCustomSkills, setAiCustomSkills] = useState<AiCustomSkill[]>(() => {
    const stored = loadJson<AiCustomSkill[]>(STORAGE_KEYS.aiCustomSkills, []);
    if (Array.isArray(stored) && stored.length > 0) return stored.map(sanitizeCustomSkillForCloud);
    return createStarterCustomSkills();
  });
  const [activeAiSkillId, setActiveAiSkillId] = useState<string | null>(() =>
    loadJson<string | null>(STORAGE_KEYS.activeAiSkillId, null)
  );
  const [skillTrainerOpen, setSkillTrainerOpen] = useState(false);
  const [focusedNoteId, setFocusedNoteId] = useState<string | null>(null);
  const [studioSyncHydrating, setStudioSyncHydrating] = useState<boolean>(false);

  // Creator Onboarding Profile & Guided Product Tour State
  const [creatorProfile, setCreatorProfile] = useState<CreatorProfile | null>(null);
  const creatorProfileRef = useRef<CreatorProfile | null>(creatorProfile);
  creatorProfileRef.current = creatorProfile;
  const [personalHelperName, setPersonalHelperName] = useState<string>(() =>
    loadPersonalHelperName()
  );
  const [voiceDna, setVoiceDna] = useState<VoiceDnaProfile | null>(() => loadStoredVoiceDna());
  const [creatorMemory, setCreatorMemory] = useState<CreatorMemoryStore>(() =>
    loadStoredCreatorMemory()
  );
  const creatorMemoryRef = useRef<CreatorMemoryStore>(creatorMemory);
  creatorMemoryRef.current = creatorMemory;
  const [cloudProfileHydrated, setCloudProfileHydrated] = useState<boolean>(false);
  const hydratedProfileUidRef = useRef<string | null>(null);
  const [onboardingForceOpen, setOnboardingForceOpen] = useState<boolean>(false);
  const [onboardingAutoDetectMode, setOnboardingAutoDetectMode] = useState<boolean>(false);
  const [productTourOpen, setProductTourOpen] = useState<boolean>(false);
  const [imageNoteModalOpen, setImageNoteModalOpen] = useState<boolean>(false);
  const [imageNoteInitialTarget, setImageNoteInitialTarget] =
    useState<ImageNoteModalInitialTarget | null>(null);
  const [imageNotesRefreshKey, setImageNotesRefreshKey] = useState<number>(0);
  const [scriptBriefModalState, setScriptBriefModalState] = useState<{
    isOpen: boolean;
    mode: ScriptBriefMode;
    referenceReel: BriefReferenceReelInput | null;
    sourceReelItem?: GlobalReelItem | null;
    initialBrief?: {
      answers?: Record<string, string | string[]>;
      mustIncludeLine?: string;
    } | null;
  } | null>(null);
  const [expressReelModalState, setExpressReelModalState] = useState<{
    isOpen: boolean;
    sourceReel: GlobalReelItem | null;
    initialTopicHint?: string;
    extraPerformanceHints?: string[];
  } | null>(null);
  const standaloneClientReviewSnapshot = useMemo(() => {
    if (typeof window === 'undefined') return null;
    const token = extractReviewTokenFromSearch(window.location.search);
    return decodeClientReviewToken(token);
  }, []);
  const winningPerformanceHints = useMemo(() => {
    const hints: string[] = [];
    const analytics = computePerformancePlaybookAnalytics(
      savedScripts.filter((s) => !s.archived)
    );
    for (const signal of analytics.synthesizedTakeaways) {
      if (signal && !hints.includes(signal)) hints.push(signal);
    }
    for (const insight of scriptLearnings) {
      if (!insight.activeForAI) continue;
      for (const rule of insight.reusableRulesForAI || []) {
        const clean = rule.trim();
        if (clean && !hints.includes(clean)) hints.push(clean);
      }
      if (insight.hookFormulaLearned?.trim() && !hints.includes(insight.hookFormulaLearned.trim())) {
        hints.push(insight.hookFormulaLearned.trim());
      }
    }
    for (const extra of expressReelModalState?.extraPerformanceHints || []) {
      const clean = extra.trim();
      if (clean && !hints.includes(clean)) hints.unshift(clean);
    }
    return hints.slice(0, 6);
  }, [savedScripts, scriptLearnings, expressReelModalState?.extraPerformanceHints]);

  const [creatorProfiles, setCreatorProfiles] = useState<CreatorProfileCollection>(() =>
    loadProfileCollectionFromStorage({
      creatorProfile,
      activeBrand:
        aiBoardBrands.find((b) => b.id === activeAiBrandId) || aiBoardBrands[0] || null,
      cameraGear: productionSettings.cameraGear,
    })
  );
  const creatorProfilesRef = useRef<CreatorProfileCollection>(creatorProfiles);
  creatorProfilesRef.current = creatorProfiles;
  const activeCreatorProfileRecord = useMemo(
    () => getActiveCreatorProfile(creatorProfiles),
    [creatorProfiles]
  );
  const activePersonalization = useMemo(
    () => getActiveCreatorPersonalization(creatorProfiles),
    [creatorProfiles]
  );
  const resolvedActiveBrand = useMemo<BrandProfile>(
    () =>
      aiBoardBrands.find((b) => b.id === activeAiBrandId) ||
      aiBoardBrands[0] ||
      buildVirtualBrandFromProfile(activeCreatorProfileRecord, creatorProfile),
    [aiBoardBrands, activeAiBrandId, activeCreatorProfileRecord, creatorProfile]
  );

  useEffect(() => {
    setActiveProfileRoutingContext({
      profileId: activeCreatorProfileRecord?.id || 'profile-primary',
      viralPatternMode: activePersonalization.aiWorkspace.viralPatternMode || 'respect_debate',
    });
  }, [activeCreatorProfileRecord?.id, activePersonalization.aiWorkspace.viralPatternMode]);

  useEffect(() => {
    const resolvedProfileId =
      creatorProfilesRef.current?.activeProfileId || activeCreatorProfileRecord?.id || 'default';
    const canonicalSurface = resolveCanonicalSurfaceKey({
      activeSection,
      activeSubTabs,
      discoverTrackedMode,
      discoverSoundsMode,
      studioScriptsMode,
      pipelineMode,
    });
    const openMobileSheet: MobileOpenSheetId =
      isMobileViewport && mrCopilotOpen
        ? 'ai-agent'
        : isMobileViewport
          ? activeMobileShellSheet
          : null;
    updateLiveWorkspaceState({
      activePage: canonicalSurface,
      activeSurface: canonicalSurface,
      activeSection,
      activeSubTab: activeSubTabs[activeSection],
      isMobileViewport,
      openMobileSheet,
      activeProfileId: resolvedProfileId,
      activeScriptId:
        activeSection === 'video-editor' ? videoEditorScriptId || null : activeScriptId || null,
      activeCarouselDeckId: activeCarouselDeckId || null,
      activeNoteId: focusedNoteId || null,
      selectedBoardCardIds: selectedBoardNodeIds,
    });
  }, [
    activeSection,
    activeSubTabs,
    discoverTrackedMode,
    discoverSoundsMode,
    studioScriptsMode,
    pipelineMode,
    isMobileViewport,
    mrCopilotOpen,
    activeMobileShellSheet,
    activeScriptId,
    activeCarouselDeckId,
    focusedNoteId,
    selectedBoardNodeIds,
    activeCreatorProfileRecord?.id,
  ]);

  // Live Four-Hands EcosystemBus: merge server-written scripts guarded by updatedAt so autosave never clobbers Agent writes
  useEffect(() => {
    return subscribeEcosystemEvent('scripts:updated', (payload) => {
      const incoming = payload.scriptRecord as Record<string, any> | undefined;
      if (!incoming || !incoming.id) return;
      const incomingId = String(incoming.id);
      const incomingUpdatedMs = Date.parse(String(payload.updatedAt || incoming.updatedAt || '')) || Date.now();
      setSavedScripts((prev) => {
        const idx = prev.findIndex((s) => s.id === incomingId);
        if (idx >= 0) {
          const existing = prev[idx];
          const existingUpdatedMs = Date.parse(String((existing as any).updatedAt || '')) || 0;
          if (existingUpdatedMs > incomingUpdatedMs) {
            return prev;
          }
          const next = [...prev];
          next[idx] = { ...existing, ...incoming } as ScriptBlueprint;
          return next;
        }
        return [incoming as ScriptBlueprint, ...prev];
      });
    });
  }, []);

  useEffect(() => {
    return subscribeEcosystemEvent('visual_studio:updated', (payload) => {
      if (payload.visualProject && Array.isArray((payload.visualProject as any).slides)) {
        setPendingAgentVisualProject(
          payload.visualProject as unknown as import('./components/visual-studio/types').VisualProjectState
        );
      } else {
        setPendingAgentVisualProject(null);
      }
    });
  }, []);

  // Hand 2 Live UI Pilot: execute AgentUiCommand live without page reload (unified across desktop & mobile)
  useEffect(() => {
    return subscribeAgentUiCommand((cmd) => {
      if (cmd.command === 'navigate') {
        const resolved = resolveAgentNavigateTarget(
          cmd.targetView,
          cmd.subTarget,
          cmd.studioMode
        );
        if (cmd.targetView === 'studio' && cmd.entityId) {
          setActiveScriptId(cmd.entityId);
        }
        if (cmd.inspectorTab) {
          const mappedTab =
            cmd.inspectorTab === 'results'
              ? 'results'
              : cmd.inspectorTab === 'caption' || cmd.inspectorTab === 'publish'
                ? 'caption'
                : cmd.inspectorTab === 'edit'
                  ? 'edit'
                  : cmd.inspectorTab === 'shoot' || cmd.inspectorTab === 'hooks' || cmd.inspectorTab === 'sfx'
                    ? 'shoot'
                    : 'brief';
          setPendingInspectorTabRequest({ id: Date.now(), tab: mappedTab, openSheet: true });
        }
        if (resolved.openFilming) {
          const targetScriptId = cmd.entityId || activeScriptId || savedScripts[0]?.id || null;
          if (targetScriptId) setFilmingScriptId(targetScriptId);
        }
        const targetSurfaceKey =
          resolved.discoverTrackedMode === 'my-channel'
            ? 'pulse'
            : resolved.discoverTrackedMode === 'creators'
              ? 'tracked'
              : resolved.discoverSoundsMode === 'sound-lab'
                ? 'sound-lab'
                : resolved.studioScriptsMode === 'storyboard'
                  ? 'storyboard'
                  : resolved.studioScriptsMode === 'brainstorm'
                    ? 'brainstorm'
                    : resolved.subTab === 'ai-agent'
                      ? 'aiboard'
                      : resolved.subTab === 'visual-studio'
                        ? 'visual-studio'
                        : resolved.subTab;
        if (!advancedMode && isSurfaceAdvancedOnly(targetSurfaceKey)) {
          handleToggleAdvancedMode(true);
        }
        navigateWorkspace(resolved.section, resolved.subTab, {
          discoverTrackedMode: resolved.discoverTrackedMode,
          discoverSoundsMode: resolved.discoverSoundsMode,
          studioScriptsMode: resolved.studioScriptsMode,
          pipelineMode: resolved.pipelineMode,
          studioViewMode: resolved.studioViewMode,
          studioMobileScreen:
            resolved.section === 'studio' && resolved.subTab === 'scripts'
              ? 'editor'
              : undefined,
        });
        return;
      }

      if (cmd.command === 'radar_set_filters') {
        const alreadyOnRadar =
          activeSection === 'discover' && activeSubTabs.discover === 'videoradar';
        dismissBlockingMobileOverlays();
        if (!alreadyOnRadar) {
          navigateWorkspace('discover', 'videoradar');
          // Re-dispatch once ReelsResearchFeedView mounts so filter state applies cleanly
          window.setTimeout(() => {
            dispatchAgentUiCommand(cmd);
          }, 180);
        }
        return;
      }

      if (cmd.command === 'open_entity') {
        if (cmd.entityType === 'script') {
          setActiveScriptId(cmd.entityId);
          navigateWorkspace('studio', 'scripts', {
            studioScriptsMode: 'scripts',
            studioViewMode: 'editor',
            studioMobileScreen: 'editor',
          });
        } else if (cmd.entityType === 'board_card') {
          navigateWorkspace('studio', 'ai-agent');
          setBoardFocusNodeRequest({ nodeId: cmd.entityId, id: Date.now() });
        } else if (cmd.entityType === 'sfx_cue') {
          navigateWorkspace('discover', 'sounds', { discoverSoundsMode: 'sfx-vault' });
        } else if (cmd.entityType === 'reel') {
          navigateWorkspace('discover', 'videoradar');
        } else if (cmd.entityType === 'visual_project') {
          navigateWorkspace('studio', 'visual-studio');
        } else if (cmd.entityType === 'image_note') {
          setFocusedNoteId(cmd.entityId);
          navigateWorkspace('vault', 'quick-notes');
        }
        return;
      }

      if (cmd.command === 'highlight_element') {
        const rawSel = String(cmd.selector || '').trim();
        if (!rawSel) return;
        const safeEsc = rawSel.replace(/"/g, '\\"');
        const el =
          document.querySelector(`[data-entity-id="${safeEsc}"]`) ||
          document.querySelector(`[data-testid="${safeEsc}"]`) ||
          document.querySelector(`[data-testid="board-card-${safeEsc}"]`);
        if (el instanceof HTMLElement) {
          el.scrollIntoView({ behavior: 'smooth', block: 'center' });
          el.classList.add('ring-2', 'ring-[#38bdf8]', 'transition-all');
          window.setTimeout(() => {
            el.classList.remove('ring-2', 'ring-[#38bdf8]');
          }, cmd.durationMs || 2600);
        }
        if (cmd.label) {
          showBoardImportToast(cmd.label);
        }
      }
    });
  }, [
    activeSection,
    activeSubTabs.discover,
    activeScriptId,
    savedScripts,
    advancedMode,
    handleToggleAdvancedMode,
    navigateWorkspace,
    dismissBlockingMobileOverlays,
    showBoardImportToast,
  ]);

  const enqueueBackgroundNicheLearning = useCallback(
    (record: CreatorProfileRecord | null | undefined, profileOverride?: CreatorProfile | null) => {
      if (!record) return;
      const niche = String(
        record.niche || profileOverride?.niche || profileOverride?.aiContext?.nicheLabel || ''
      ).trim();
      if (!niche) return;
      const p = record.personalization;
      const gearParts = [
        p?.gearFormat?.cameraBody,
        p?.gearFormat?.primaryLens,
        p?.gearFormat?.microphone,
        p?.gearFormat?.lightingStyle,
      ]
        .filter((s): s is string => typeof s === 'string' && s.trim().length > 0)
        .join(' · ');

      void aiFetch('/api/niche-learning/enqueue', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          profileId: record.id,
          secondaryNiches: Array.isArray(record.secondaryNiches) ? record.secondaryNiches.slice(0, 3) : [],
          nicheAllocationMode: record.nicheAllocationMode === 'balanced' ? 'balanced' : 'weighted',
          creatorDna: {
            niche,
            secondaryNiches: Array.isArray(record.secondaryNiches) ? record.secondaryNiches.slice(0, 3) : [],
            nicheAllocationMode: record.nicheAllocationMode === 'balanced' ? 'balanced' : 'weighted',
            targetAudience:
              record.brandIdentity?.targetAudience ||
              profileOverride?.brandVoiceStyle?.targetAudience ||
              '',
            coreOffer:
              record.brandIdentity?.coreOffers ||
              profileOverride?.brandVoiceStyle?.coreOffer ||
              '',
            toneOfVoice:
              record.brandIdentity?.toneOfVoice ||
              profileOverride?.brandIdentity?.toneOfVoice ||
              '',
            brandVoices: profileOverride?.brandVoices || [],
            cameraGear: gearParts,
            editingSoftware: p?.gearFormat?.editingSoftware || '',
            speakingPaceWpm: p?.gearFormat?.speakingPaceWpm || 150,
            tabooWords: p?.identityVoice?.tabooWords || [],
            contentOutputLanguage: p?.identityVoice?.contentOutputLanguage || 'English',
            provenWinners: record.provenWinners || profileOverride?.provenWinners || [],
          },
        }),
      }).catch(() => {
        // Non-blocking background job trigger — never interrupts primary save UX
      });
    },
    []
  );

  useEffect(() => {
    if (!canPersistWorkspaceLocallyRef.current) return;
    saveProfileCollectionToStorage(creatorProfiles, undefined, googleUserRef.current?.uid || null);
  }, [creatorProfiles]);

  const getActiveCalibrationIdentity = (
    userOverride?: User | null,
    guestOverride?: boolean
  ): CalibrationUserIdentity => {
    const activeUser = userOverride !== undefined ? userOverride : googleUserRef.current;
    if (activeUser) {
      return {
        uid: activeUser.uid,
        email: activeUser.email,
        displayName: activeUser.displayName,
        isGuest: false,
      };
    }
    return {
      isGuest: guestOverride !== undefined ? guestOverride : true,
    };
  };

  const restoreRememberedCalibrationForIdentity = (
    identity: CalibrationUserIdentity
  ): CreatorProfile | null => {
    const remembered = loadCalibrationRecordFromStorage(identity);
    if (remembered?.profile && hasResolvedOnboarding(remembered.profile)) {
      return remembered.profile;
    }
    // Backward-compatible one-time migration from legacy unscoped creatorProfile storage
    const legacyRaw = loadJson<CreatorProfile | null>(STORAGE_KEYS.creatorProfile, null);
    if (legacyRaw) {
      const legacy = sanitizeCreatorProfilePayload(legacyRaw);
      const isUnclaimedLegacy = !legacy.userUid && !legacy.calibratedByUid && !legacy.calibratedByEmail;
      if (hasResolvedOnboarding(legacy) && (profileBelongsToIdentity(legacy, identity) || isUnclaimedLegacy)) {
        const action = legacy.onboardingCompletedAt ? 'completed' : 'skipped';
        const migrated = stampProfileWithIdentity(
          legacy,
          identity,
          action,
          legacy.onboardingCompletedAt || legacy.onboardingSkippedAt || legacy.updatedAt
        );
        saveCalibrationRecordToStorage(identity, migrated);
        return migrated;
      }
    }
    return null;
  };

  // Sync Supabase Auth access token (or active guest preview token) + transparent 401 refresh into global aiFetch layer
  useEffect(() => {
    setAiAuthTokenProvider(async () => {
      try {
        const supabaseToken = await getSupabaseAccessToken();
        if (supabaseToken) {
          return supabaseToken;
        }
        return guestTokenRef.current || null;
      } catch {
        return guestTokenRef.current || null;
      }
    });
    setAiAuthRefreshProvider(async () => {
      try {
        const refreshed = await getSupabaseAccessToken(true);
        return refreshed || null;
      } catch {
        return null;
      }
    });
    return () => {
      setAiAuthTokenProvider(null);
      setAiAuthRefreshProvider(null);
    };
  }, []);

  useEffect(() => {
    setActiveCreatorAIContext(creatorProfile?.aiContext || null);
    const profileVoice = creatorProfile?.voiceDna || creatorProfile?.aiContext?.voiceDna || null;
    if (profileVoice) {
      setVoiceDna((prev) => {
        if (!prev) return profileVoice;
        const prevTs = Date.parse(prev.updatedAt || '');
        const incomingTs = Date.parse(profileVoice.updatedAt || '');
        if (!Number.isNaN(incomingTs) && (Number.isNaN(prevTs) || incomingTs > prevTs)) {
          return profileVoice;
        }
        return prev;
      });
    }
    if (!canPersistWorkspaceLocallyRef.current) return;
    try {
      if (creatorProfile) {
        saveJsonScoped(STORAGE_KEYS.creatorProfile, creatorProfile);
      } else {
        removeJsonScoped(STORAGE_KEYS.creatorProfile);
      }
    } catch {
      // ignore storage quota errors
    }
  }, [creatorProfile]);

  useEffect(() => {
    setActiveVoiceDna(voiceDna);
    if (!canPersistWorkspaceLocallyRef.current) return;
    saveStoredVoiceDna(voiceDna);
  }, [voiceDna]);

  const handleUpdateVoiceDna = useCallback(
    (next: VoiceDnaProfile | null) => {
      setVoiceDna(next);
      setActiveVoiceDna(next);
      saveStoredVoiceDna(next);
      setCreatorProfile((prev) => {
        if (!prev) return prev;
        const updated: CreatorProfile = {
          ...prev,
          voiceDna: next,
          aiContext: {
            ...prev.aiContext,
            voiceDna: next,
          },
          updatedAt: new Date().toISOString(),
        };
        const activeUid = googleUserRef.current?.uid;
        if (activeUid) {
          saveCreatorProfileToCloud(activeUid, updated).catch(() => {});
        }
        return updated;
      });
    },
    []
  );

  useEffect(() => {
    setActiveCreatorMemory(creatorMemory);
    if (!canPersistWorkspaceLocallyRef.current) return;
    const scope = getActiveStorageScope();
    saveStoredCreatorMemory(creatorMemory, scope.userId || undefined, scope.profileId || undefined);
  }, [creatorMemory]);

  const handleUpdateCreatorMemory = useCallback((next: CreatorMemoryStore) => {
    const scope = getActiveStorageScope();
    const activeUid = currentUserIdRef.current || googleUserRef.current?.uid || scope.userId || undefined;
    const activePid = creatorProfilesRef.current?.activeProfileId || scope.profileId || undefined;
    creatorMemoryRef.current = next;
    setCreatorMemory(next);
    setActiveCreatorMemory(next);
    saveStoredCreatorMemory(next, activeUid, activePid);
    if (activePid) {
      const nextCollection = updateProfileInCollection(
        creatorProfilesRef.current,
        activePid,
        (rec) => ({
          ...rec,
          creatorMemory: next,
        })
      );
      creatorProfilesRef.current = nextCollection;
      setCreatorProfiles(nextCollection);
      if (canPersistWorkspaceLocallyRef.current) {
        saveProfileCollectionToStorage(nextCollection, undefined, activeUid);
      }
    }
    setCreatorProfile((prev) => {
      if (!prev) return prev;
      const updated: CreatorProfile = {
        ...prev,
        creatorMemory: next,
        aiContext: {
          ...prev.aiContext,
          creatorMemory: next,
        },
        updatedAt: new Date().toISOString(),
      };
      if (activeUid) {
        saveCreatorProfileToCloud(activeUid, updated).catch(() => {});
      }
      return updated;
    });
  }, []);

  // Auto-sync saved Camera Gear, primary content pillars, and current goal into Creator Memory activeContext
  useEffect(() => {
    const synced = syncSettingsIntoCreatorMemory({
      currentMemory: creatorMemoryRef.current,
      creatorProfile,
      cameraGear: productionSettings.cameraGear,
    });
    if (
      formatCreatorMemoryPrefixBlock(synced) !==
      formatCreatorMemoryPrefixBlock(creatorMemoryRef.current)
    ) {
      const scope = getActiveStorageScope();
      creatorMemoryRef.current = synced;
      setCreatorMemory(synced);
      setActiveCreatorMemory(synced);
      if (canPersistWorkspaceLocallyRef.current) {
        saveStoredCreatorMemory(synced, scope.userId || undefined, scope.profileId || undefined);
      }
    }
  }, [
    productionSettings.cameraGear,
    creatorProfile,
  ]);

  // Daily Instagram Pulse (once-per-day shared Instagram page analytics + reminders + board ideas)
  const [igPulseState, setIgPulseState] = useState<InstagramDailyPulseState>(() =>
    loadInstagramPulseState(extractSharedInstagramHandle(aiBoardBrands, activeAiBrandId))
  );
  const igPulseStateRef = useRef<InstagramDailyPulseState>(igPulseState);
  igPulseStateRef.current = igPulseState;
  const [isSyncingIgPulse, setIsSyncingIgPulse] = useState(false);
  const isSyncingIgPulseRef = useRef(false);
  const [igPulseError, setIgPulseError] = useState<string | null>(null);
  const [lastHeartAutoSyncSummary, setLastHeartAutoSyncSummary] = useState<string | null>(null);
  const igAutoSyncAttemptedRef = useRef(false);
  const igHydratedBucketRef = useRef<string | null>(null);
  const cloudReelContextsRef = useRef<InstagramReelContextRecord[]>([]);
  const [boardPendingAttachInsight, setBoardPendingAttachInsight] =
    useState<PulseOutlierInsight | null>(null);

  // External chat handoff (e.g. Video Analyzer -> MR Agent Chat)
  const [aiBoardExternalPrompt, setAiBoardExternalPrompt] = useState<{
    text: string;
    toolMode?: BoardChatToolMode;
    id: number;
  } | null>(null);

  useEffect(() => {
    igPulseStateRef.current = igPulseState;
    if (!canPersistWorkspaceLocallyRef.current) return;
    saveInstagramPulseState(igPulseState);
  }, [igPulseState]);

  useEffect(() => {
    if (!canPersistWorkspaceLocallyRef.current) return;
    try {
      saveJsonScoped(STORAGE_KEYS.aiCustomSkills, aiCustomSkills.slice(0, 24));
      saveJsonScoped(STORAGE_KEYS.activeAiSkillId, activeAiSkillId);
    } catch {
      // ignore storage quota errors
    }
  }, [aiCustomSkills, activeAiSkillId]);

  const handleSaveTrainedSkill = (skill: AiCustomSkill, activateNow: boolean) => {
    const clean = sanitizeCustomSkillForCloud(skill);
    setAiCustomSkills((prev) => {
      const exists = prev.some((s) => s.id === clean.id);
      return exists ? prev.map((s) => (s.id === clean.id ? clean : s)) : [clean, ...prev];
    });
    if (activateNow) {
      setActiveAiSkillId(clean.id);
    }
  };

  const handleDeleteTrainedSkill = (skillId: string) => {
    setAiCustomSkills((prev) => prev.filter((s) => s.id !== skillId));
    setActiveAiSkillId((prev) => (prev === skillId ? null : prev));
  };

  const handleSelectCopilotContext = (ctx: CopilotSelectedContext) => {
    setCopilotContext(ctx);
    setCopilotRecentActions((prev) => [
      ...prev.slice(-7),
      `Selected ${ctx.kind}: ${ctx.title}`,
    ]);
  };

  useEffect(() => {
    if (!canPersistWorkspaceLocallyRef.current) return;
    try {
      saveJsonScoped(STORAGE_KEYS.aiBoardBrands, aiBoardBrands.slice(0, 20));
      saveJsonScoped(STORAGE_KEYS.activeAiBrandId, activeAiBrandId);
    } catch {
      // ignore quota errors
    }
  }, [aiBoardBrands, activeAiBrandId]);

  useEffect(() => {
    if (!canPersistWorkspaceLocallyRef.current) return;
    try {
      const extractedAll: Array<{ id: string; blueprintId: string; dataUrl: string }> = [];
      const strippedBoards = aiBoards.slice(0, 30).map((b) => {
        const { stripped, extracted } = stripAiBoardBlueprintThumbnailsForStorage(b);
        if (extracted.length > 0) extractedAll.push(...extracted);
        return stripped;
      });
      if (extractedAll.length > 0) {
        void saveBlueprintThumbnailsToDb(extractedAll);
      }
      saveJsonScoped(STORAGE_KEYS.aiBoards, strippedBoards);
      saveJsonScoped(STORAGE_KEYS.activeAiBoardId, activeAiBoardId);
    } catch {
      // ignore quota errors
    }
  }, [aiBoards, activeAiBoardId]);

  useEffect(() => {
    const activeBoard = aiBoards.find((b) => b.id === activeAiBoardId);
    if (!activeBoard) return;
    let missingCount = 0;
    for (const node of activeBoard.nodes || []) {
      if (node.kind !== 'visual-blueprint' || !node.visualBlueprintData?.scenes?.length) continue;
      for (const sc of node.visualBlueprintData.scenes) {
        if (
          (Boolean(sc.thumbnailId) && !sc.thumbnailDataUrl) ||
          (Boolean(sc.customImageId) && !sc.customImageDataUrl)
        ) {
          missingCount += 1;
        }
      }
    }
    if (missingCount === 0) return;

    const attemptKey = `${activeBoard.id}:${missingCount}`;
    if (hydratedBoardAttemptRef.current.has(attemptKey)) return;
    hydratedBoardAttemptRef.current.add(attemptKey);

    let cancelled = false;
    void hydrateAiBoardBlueprintThumbnails(activeBoard).then((hydrated) => {
      if (cancelled || hydrated === activeBoard) return;
      setAiBoards((prev) => prev.map((b) => (b.id === activeBoard.id ? hydrated : b)));
    });
    return () => {
      cancelled = true;
    };
  }, [aiBoards, activeAiBoardId]);

  useEffect(() => {
    if (!canPersistWorkspaceLocallyRef.current) return;
    saveJsonScoped(STORAGE_KEYS.aiBoardFolders, aiBoardFolders.slice(0, 100));
  }, [aiBoardFolders]);

  useEffect(() => {
    if (!canPersistWorkspaceLocallyRef.current) return;
    saveJsonScoped(STORAGE_KEYS.aiBoardVault, aiBoardVault.slice(0, 120));
  }, [aiBoardVault]);

  useEffect(() => {
    if (!canPersistWorkspaceLocallyRef.current) return;
    saveJsonScoped(STORAGE_KEYS.aiBoardTheme, aiBoardTheme);
  }, [aiBoardTheme]);

  // Persistent Supabase Auth (Google OAuth + Email/Password) & Google Docs token (strictly in memory)
  const [authReady, setAuthReady] = useState(false);
  const [googleUser, setGoogleUser] = useState<User | null>(null);
  const currentUserIdRef = useRef<string | null>(null);
  const currentUserEmailVerifiedRef = useRef<boolean>(false);
  const hasBootstrappedRef = useRef<boolean>(false);
  const isSigningOutRef = useRef<boolean>(false);
  const revokedSessionGuardRef = useRef<boolean>(false);
  const [guestChecked, setGuestChecked] = useState(false);
  const [guestSession, setGuestSession] = useState<GuestSessionState | null>(null);
  const [guestRemainingMs, setGuestRemainingMs] = useState<number | null>(null);
  const [isStartingGuest, setIsStartingGuest] = useState(false);
  const [guestNotice, setGuestNotice] = useState<string | null>(null);
  const guestTokenRef = useRef<string | null>(null);
  const guestSessionRef = useRef<GuestSessionState | null>(null);
  guestSessionRef.current = guestSession;
  const [emailVerifiedTick, setEmailVerifiedTick] = useState(0);
  const [verificationStatusMessage, setVerificationStatusMessage] = useState<string | null>(null);
  const [isRefreshingVerification, setIsRefreshingVerification] = useState(false);
  const [accessToken, setAccessToken] = useState<string | null>(null);
  const [isSigningIn, setIsSigningIn] = useState(false);
  const [authError, setAuthError] = useState<string | null>(null);
  const [authErrorMeta, setAuthErrorMeta] = useState<{
    inIframeBlocked: boolean;
    canOfferRedirect: boolean;
    oauthUrl?: string;
  } | null>(null);
  const [cloudError, setCloudError] = useState<string | null>(null);
  const [cloudQuotaPaused, setCloudQuotaPaused] = useState<boolean>(false);
  const [cloudSyncRetryTick, setCloudSyncRetryTick] = useState(0);
  const [docsSelectedScriptId, setDocsSelectedScriptId] = useState<string>(
    () => savedScripts[0]?.id ?? ''
  );
  const [exportHistory, setExportHistory] = useState<GoogleDocExportResult[]>(() =>
    loadJson<GoogleDocExportResult[]>(STORAGE_KEYS.exports, [])
  );

  // Auto Google Doc Sync & Auto Carousel Image Sync states
  const [autoDocSyncEnabled, setAutoDocSyncEnabled] = useState<boolean>(() =>
    loadJson<boolean>(STORAGE_KEYS.autoDocSyncEnabled, false)
  );
  const [autoImageSyncEnabled, setAutoImageSyncEnabled] = useState<boolean>(() =>
    loadJson<boolean>(STORAGE_KEYS.autoImageSyncEnabled, true)
  );
  const [pendingDocSyncConfirm, setPendingDocSyncConfirm] = useState<
    { kind: 'enable-global' } | { kind: 'sync-single'; scriptId: string } | null
  >(null);
  const [docSyncingIds, setDocSyncingIds] = useState<Set<string>>(() => new Set());
  const [docSyncErrorMap, setDocSyncErrorMap] = useState<Record<string, string>>({});
  const [isAutoSyncingDocs, setIsAutoSyncingDocs] = useState(false);

  const [cloudPhotoIds, setCloudPhotoIds] = useState<Set<string>>(() => new Set());
  const [localPhotoIds, setLocalPhotoIds] = useState<Set<string>>(() => new Set());
  const [photoSyncVersion, setPhotoSyncVersion] = useState(0);
  const [isSyncingImages, setIsSyncingImages] = useState(false);

  const canProbeSystemHealth = Boolean(googleUser || guestSession || isAutostartPreview);
  canPersistWorkspaceLocallyRef.current = canProbeSystemHealth && !isSigningOutRef.current;

  // Smart Background Pre-Batching while working in other tabs (Studio, Vault, Board, Carousels, etc.).
  // `warmRadarQueueInBackground` strictly enforces all 5 guardrails: visible tab, active auth/guest
  // session, <16 unseen queued videos, single-flight lock, and 3-minute cooldown.
  const hasActiveRadarSession = Boolean(googleUser || guestSession);
  useEffect(() => {
    if (isVideoRadarActive || !hasActiveRadarSession) return;
    const timerId = window.setTimeout(() => {
      void warmRadarQueueInBackground({
        hasActiveSession: hasActiveRadarSession,
      });
    }, 2500);
    return () => window.clearTimeout(timerId);
  }, [isVideoRadarActive, hasActiveRadarSession, activeSection, activeSubTabs]);
  const {
    health: systemHealth,
    loading: systemHealthLoading,
    syncingKeys: systemHealthSyncingKeys,
    checkingKeys: systemHealthCheckingKeys,
    pruningKeys: systemHealthPruningKeys,
    error: systemHealthError,
    status: systemStatus,
    refresh: refreshSystemHealth,
    syncScrapeCreatorsKeys,
    checkScrapeCreatorsKeys,
    pruneDeadScrapeCreatorsKeys,
  } = useSystemHealth(60_000, canProbeSystemHealth);

  const isAdmin = useMemo(() => isAdminUser(googleUser?.email), [googleUser?.email]);
  isAdminRef.current = isAdmin;

  // Enforce admin-only access for System Status inside Creator DNA
  useEffect(() => {
    if (isAdmin) return;
    if (activeSection === 'dna' && activeSubTabs.dna === 'system-status') {
      setActiveSubTabs((prev) => ({ ...prev, dna: 'profile' }));
      setActiveTab('profile');
    } else if (activeTab === 'system-status') {
      setActiveTab('profile');
    }
  }, [isAdmin, activeSection, activeSubTabs.dna, activeTab]);

  // Honor Default Start Page from active Creator Profile across BOTH desktop & mobile ONLY when URL has no explicit route
  const appliedStartPageBootRef = useRef(false);
  useEffect(() => {
    if (appliedStartPageBootRef.current) return;
    appliedStartPageBootRef.current = true;
    if (typeof window === 'undefined') return;
    if (hasBlockedUrlSyncParams(window.location.href)) return;
    try {
      const params = new URL(window.location.href).searchParams;
      if (params.has('section') || params.has('tab') || params.has('mode')) return;
    } catch {
      return;
    }
    const startPage: DefaultStartPageId =
      activePersonalization?.aiWorkspace?.defaultStartPage || 'discover';
    if (startPage === 'discover') return;
    if (startPage === 'pulse') {
      navigateWorkspaceRef.current('discover', 'tracked', {
        discoverTrackedMode: 'my-channel',
        replace: true,
      });
    } else if (startPage === 'brainstorm') {
      navigateWorkspaceRef.current('studio', 'scripts', {
        studioScriptsMode: 'brainstorm',
        replace: true,
      });
    } else if (startPage === 'studio') {
      navigateWorkspaceRef.current('studio', 'ai-agent', { replace: true });
    } else if (startPage === 'script-studio') {
      navigateWorkspaceRef.current('studio', 'scripts', {
        studioScriptsMode: 'scripts',
        replace: true,
      });
    } else if (startPage === 'pipeline') {
      navigateWorkspaceRef.current('pipeline', 'board', {
        pipelineMode: 'shoot-board',
        replace: true,
      });
    }
  }, [activePersonalization]);

  useEffect(() => {
    if (
      isAdmin &&
      (activeTab === 'system-status' ||
        (activeSection === 'dna' && activeSubTabs.dna === 'system-status')) &&
      canProbeSystemHealth
    ) {
      void refreshSystemHealth();
    }
  }, [isAdmin, activeTab, activeSection, activeSubTabs.dna, canProbeSystemHealth, refreshSystemHealth]);

  useEffect(() => {
    if (!canProbeSystemHealth || landingPreviewActive) return;
    syncWorkspaceUrl(activeSection, activeSubTabs[activeSection], {
      discoverTrackedMode,
      studioScriptsMode,
      pipelineMode,
    });
  }, [
    canProbeSystemHealth,
    landingPreviewActive,
    activeSection,
    activeSubTabs,
    discoverTrackedMode,
    studioScriptsMode,
    pipelineMode,
  ]);

  const autoDocSyncEnabledRef = useRef(autoDocSyncEnabled);
  autoDocSyncEnabledRef.current = autoDocSyncEnabled;
  const autoImageSyncEnabledRef = useRef(autoImageSyncEnabled);
  autoImageSyncEnabledRef.current = autoImageSyncEnabled;
  const cloudPhotosRef = useRef<Map<string, CarouselPhotoCloudRecord>>(new Map());
  const docSyncInFlightRef = useRef<Set<string>>(new Set());
  const permanentlyFailedPhotoSyncIdsRef = useRef<Set<string>>(new Set());

  useEffect(() => {
    permanentlyFailedPhotoSyncIdsRef.current.clear();
  }, [googleUser?.uid]);

  useEffect(() => {
    if (!canPersistWorkspaceLocallyRef.current) return;
    try {
      window.localStorage.setItem(
        STORAGE_KEYS.autoDocSyncEnabled,
        JSON.stringify(autoDocSyncEnabled)
      );
    } catch {
      // ignore
    }
  }, [autoDocSyncEnabled]);

  useEffect(() => {
    if (!canPersistWorkspaceLocallyRef.current) return;
    try {
      window.localStorage.setItem(
        STORAGE_KEYS.autoImageSyncEnabled,
        JSON.stringify(autoImageSyncEnabled)
      );
    } catch {
      // ignore
    }
  }, [autoImageSyncEnabled]);

  googleUserRef.current = googleUser;

  const dueReminderNotes = useMemo(
    () => getDueReminderNotes(ideaNotes, reminderNowMs),
    [ideaNotes, reminderNowMs]
  );

  // Reminder ticker is isolated in <ActiveReminderClock /> so root App.tsx
  // never runs an idle 30s re-render timer when 0 reminders are scheduled.

  // Scroll workspace container back to top whenever switching primary tabs/sections
  useEffect(() => {
    resetWorkspaceScrollPosition();
  }, [activeSection, activeTab]);

  // Global Cmd/Ctrl + K Quick Jump shortcut & ? Keyboard Shortcuts modal
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        setQuickJumpOpen((prev) => !prev);
        return;
      }
      const target = e.target as HTMLElement | null;
      const tag = target?.tagName?.toUpperCase() || '';
      const isEditable =
        tag === 'INPUT' ||
        tag === 'TEXTAREA' ||
        tag === 'SELECT' ||
        Boolean(target?.isContentEditable);
      if (!isEditable && e.key === '?') {
        e.preventDefault();
        setShortcutsModalOpen((prev) => !prev);
      } else if (e.key === 'Escape' && shortcutsModalOpen) {
        e.preventDefault();
        setShortcutsModalOpen(false);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [shortcutsModalOpen]);

  useEffect(() => {
    const onFullscreenChange = () => {
      setIsFullscreen(Boolean(document.fullscreenElement));
    };
    document.addEventListener('fullscreenchange', onFullscreenChange);
    return () => document.removeEventListener('fullscreenchange', onFullscreenChange);
  }, []);

  useEffect(() => {
    if (!quickJumpOpen || quickJumpReels.length > 0) return;
    let cancelled = false;
    void aiFetch('/api/reels/feed?limit=24', { method: 'GET' })
      .then((res) => (res.ok ? res.json() : null))
      .then((data: { reels?: GlobalReelItem[]; creators?: GlobalCreatorItem[] } | null) => {
        if (cancelled || !data) return;
        if (Array.isArray(data.reels)) setQuickJumpReels(data.reels);
        if (Array.isArray(data.creators)) setQuickJumpCreators(data.creators);
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, [quickJumpOpen, quickJumpReels.length]);

  // Optional native browser notifications when opted-in and a reminder comes due
  useEffect(() => {
    if (
      !browserAlertsEnabled ||
      typeof window === 'undefined' ||
      !('Notification' in window) ||
      Notification.permission !== 'granted'
    ) {
      return;
    }
    for (const note of dueReminderNotes) {
      const key = `${note.id}:${note.remindAt}`;
      if (notifiedReminderKeysRef.current.has(key)) continue;
      notifiedReminderKeysRef.current.add(key);
      try {
        const notif = new Notification(`YouTuMax Idea Reminder`, {
          body: note.title,
          tag: note.id,
        });
        notif.onclick = () => {
          window.focus();
          setActiveTab('notes');
        };
      } catch {
        // Ignore browsers where Notification constructor is restricted in iframes
      }
    }
  }, [browserAlertsEnabled, dueReminderNotes]);

  const scriptSaveTimersRef = useRef<Record<string, number>>({});
  const carouselSaveTimersRef = useRef<Record<string, number>>({});
  const boardSaveTimersRef = useRef<Record<string, number>>({});
  const scenePlanSaveTimersRef = useRef<Record<string, number>>({});
  const brainstormSaveTimerRef = useRef<number | null>(null);
  const workspaceSaveTimerRef = useRef<number | null>(null);
  const workspaceSyncReadyRef = useRef(false);

  const activeStyle = useMemo(
    () => styleProfiles.find((p) => p.id === activeStyleId) ?? styleProfiles[0],
    [styleProfiles, activeStyleId]
  );

  const activeScript = useMemo(
    () =>
      savedScripts.find((s) => s.id === activeScriptId) ??
      savedScripts.find((s) => !s.archived) ??
      savedScripts[0],
    [savedScripts, activeScriptId]
  );

  // Reference Vault adapts to the user's calibrated niches & auto-vaulted Bangers.
  // Built-in example scripts are opt-in via "Load Example Pack" so new users start clean.
  const effectiveVaultScripts = useMemo(() => {
    const personalized = creatorProfile?.onboardingCompletedAt
      ? buildPersonalizedVaultScripts(creatorProfile)
      : [];
    const baseRefs = examplePackLoaded
      ? [...personalized, ...REFERENCE_SCRIPTS]
      : personalized;
    return mergeReferenceVaultScripts(baseRefs, savedScripts);
  }, [creatorProfile, savedScripts, examplePackLoaded]);

  const filmingScript = useMemo(
    () => (filmingScriptId ? savedScripts.find((s) => s.id === filmingScriptId) ?? null : null),
    [filmingScriptId, savedScripts]
  );

  const consistencyStats = useMemo(
    () => computeWeeklyConsistencyStats(savedScripts, focusSprints, reminderNowMs),
    [savedScripts, focusSprints, reminderNowMs]
  );

  const viralFormula = useMemo(
    () => computePersonalViralFormula(savedScripts, scriptLearnings),
    [savedScripts, scriptLearnings]
  );

  const performanceInsights = useMemo(() => {
    const base = buildPerformanceInsightsForAI(savedScripts, scriptLearnings);
    const mergedDigest = [base.promptDigest, viralFormula.promptBiasText]
      .filter(Boolean)
      .join('\n\n')
      .slice(0, 1800);
    return {
      ...base,
      promptDigest: mergedDigest,
    };
  }, [savedScripts, scriptLearnings, viralFormula.promptBiasText]);

  const recordResumeActivity = (
    tab: ResumeActivityRecord['tab'],
    itemTitle: string,
    actionLabel: string,
    itemId?: string
  ) => {
    const nextActivity: ResumeActivityRecord = {
      tab,
      itemId,
      itemTitle: itemTitle.trim() || 'Untitled Draft',
      actionLabel,
      updatedAt: new Date().toISOString(),
    };
    setLastActivity(nextActivity);
    persistWorkspaceDebounced({ lastActivity: nextActivity });
  };

  // Keep latest collection snapshots in refs for conflict-free initial backfill & synchronous update handlers
  const savedScriptsRef = useRef(savedScripts);
  savedScriptsRef.current = savedScripts;
  const styleProfilesRef = useRef(styleProfiles);
  styleProfilesRef.current = styleProfiles;
  const brainstormHistoryRef = useRef(brainstormHistory);
  brainstormHistoryRef.current = brainstormHistory;
  const chatThreadsRef = useRef(chatThreads);
  chatThreadsRef.current = chatThreads;
  const musicTracksRef = useRef(musicTracks);
  musicTracksRef.current = musicTracks;
  const savedAnalysesRef = useRef(savedAnalyses);
  savedAnalysesRef.current = savedAnalyses;
  const ideaNotesRef = useRef(ideaNotes);
  ideaNotesRef.current = ideaNotes;
  const calendarTasksRef = useRef(calendarTasks);
  calendarTasksRef.current = calendarTasks;
  const carouselDecksRef = useRef(carouselDecks);
  carouselDecksRef.current = carouselDecks;
  const carouselBlueprintsRef = useRef(carouselBlueprints);
  carouselBlueprintsRef.current = carouselBlueprints;
  const carouselStyleRefsRef = useRef(carouselStyleRefs);
  carouselStyleRefsRef.current = carouselStyleRefs;
  const focusSprintsRef = useRef(focusSprints);
  focusSprintsRef.current = focusSprints;
  const scriptLearningsRef = useRef(scriptLearnings);
  scriptLearningsRef.current = scriptLearnings;
  const productionBoardsRef = useRef(productionBoards);
  productionBoardsRef.current = productionBoards;
  const sceneLocationsRef = useRef(sceneLocations);
  sceneLocationsRef.current = sceneLocations;
  const scenePlansRef = useRef(scenePlans);
  scenePlansRef.current = scenePlans;
  const productionSettingsRef = useRef(productionSettings);
  productionSettingsRef.current = productionSettings;
  const activeStyleIdRef = useRef(activeStyleId);
  activeStyleIdRef.current = activeStyleId;
  const activeScriptIdRef = useRef(activeScriptId);
  activeScriptIdRef.current = activeScriptId;
  const activeCarouselDeckIdRef = useRef(activeCarouselDeckId);
  activeCarouselDeckIdRef.current = activeCarouselDeckId;
  const ultraEcoModeRef = useRef(ultraEcoMode);
  ultraEcoModeRef.current = ultraEcoMode;
  const reasoningLevelRef = useRef(reasoningLevel);
  reasoningLevelRef.current = reasoningLevel;
  const browserAlertsEnabledRef = useRef(browserAlertsEnabled);
  browserAlertsEnabledRef.current = browserAlertsEnabled;
  const lastActivityRef = useRef(lastActivity);
  lastActivityRef.current = lastActivity;
  const exportHistoryRef = useRef(exportHistory);
  exportHistoryRef.current = exportHistory;
  const aiBoardBrandsRef = useRef(aiBoardBrands);
  aiBoardBrandsRef.current = aiBoardBrands;
  const aiBoardsRef = useRef(aiBoards);
  aiBoardsRef.current = aiBoards;
  const aiBoardFoldersRef = useRef(aiBoardFolders);
  aiBoardFoldersRef.current = aiBoardFolders;
  const aiBoardVaultRef = useRef(aiBoardVault);
  aiBoardVaultRef.current = aiBoardVault;

  const SYNC_COLLECTION_KEYS = [
    'scripts',
    'styles',
    'brainstorms',
    'chats',
    'tracks',
    'analyses',
    'notes',
    'calendarTasks',
    'carousels',
    'carouselBlueprints',
    'carouselStyleRefs',
    'sprints',
    'scriptLearnings',
    'productionBoards',
    'sceneLocations',
    'scenePlans',
    'brandProfiles',
    'aiBoards',
    'vaultItems',
    'settings',
  ] as const;

  type SyncCollectionKey = (typeof SYNC_COLLECTION_KEYS)[number];

  const makeCollectionSetMap = (): Record<SyncCollectionKey, Set<string>> => ({
    scripts: new Set(),
    styles: new Set(),
    brainstorms: new Set(),
    chats: new Set(),
    tracks: new Set(),
    analyses: new Set(),
    notes: new Set(),
    calendarTasks: new Set(),
    carousels: new Set(),
    carouselBlueprints: new Set(),
    carouselStyleRefs: new Set(),
    sprints: new Set(),
    scriptLearnings: new Set(),
    productionBoards: new Set(),
    sceneLocations: new Set(),
    scenePlans: new Set(),
    brandProfiles: new Set(),
    aiBoards: new Set(),
    vaultItems: new Set(),
    settings: new Set(),
  });

  const makeCollectionCountMap = (): Record<SyncCollectionKey, Map<string, number>> => ({
    scripts: new Map(),
    styles: new Map(),
    brainstorms: new Map(),
    chats: new Map(),
    tracks: new Map(),
    analyses: new Map(),
    notes: new Map(),
    calendarTasks: new Map(),
    carousels: new Map(),
    carouselBlueprints: new Map(),
    carouselStyleRefs: new Map(),
    sprints: new Map(),
    scriptLearnings: new Map(),
    productionBoards: new Map(),
    sceneLocations: new Map(),
    scenePlans: new Map(),
    brandProfiles: new Map(),
    aiBoards: new Map(),
    vaultItems: new Map(),
    settings: new Map(),
  });

  const pendingUploadsRef = useRef<Record<SyncCollectionKey, Set<string>>>(makeCollectionSetMap());

  // Tracks any locally created/edited doc whose cloud write is pending or happened offline,
  // persisted in localStorage so reloads or quota-reset days never discard offline edits!
  const unsyncedLocalIdsRef = useRef<Record<SyncCollectionKey, Set<string>>>(
    loadPersistedPendingSyncIds(
      typeof window !== 'undefined' ? window.localStorage : undefined,
      SYNC_COLLECTION_KEYS
    ) as Record<SyncCollectionKey, Set<string>>
  );
  const [pendingCloudSyncCount, setPendingCloudSyncCount] = useState<number>(() =>
    countPendingSyncIds(unsyncedLocalIdsRef.current)
  );

  const syncPendingQueueToStorage = () => {
    const count = savePersistedPendingSyncIds(
      typeof window !== 'undefined' ? window.localStorage : undefined,
      unsyncedLocalIdsRef.current
    );
    setPendingCloudSyncCount(count);
  };

  const pruneSettledUnsyncedIds = (
    collectionKey: SyncCollectionKey,
    queuedIdsToUpload: string[]
  ) => {
    const unsyncedSet = unsyncedLocalIdsRef.current[collectionKey];
    if (unsyncedSet.size === 0) return;
    const keepSet = new Set(queuedIdsToUpload);
    let changed = false;
    for (const id of Array.from(unsyncedSet)) {
      if (!keepSet.has(id)) {
        unsyncedSet.delete(id);
        changed = true;
      }
    }
    if (changed) {
      syncPendingQueueToStorage();
    }
  };

  const pendingUploadCountsRef = useRef<Record<SyncCollectionKey, Map<string, number>>>(
    makeCollectionCountMap()
  );

  // Tracks whether the user has explicitly selected a script in this session so initial cloud hydration never snaps back
  const userSelectedScriptRef = useRef(false);
  const pendingCloudActiveScriptIdRef = useRef<string | null>(null);
  const workspacePendingOverridesRef = useRef<Partial<Omit<WorkspaceCloudState, 'updatedAt'>>>({});

  const [liveVoiceActive, setLiveVoiceActive] = useState(false);
  const [endLiveSignal, setEndLiveSignal] = useState(0);

  const trackCloudWrite = (
    collectionKey: SyncCollectionKey,
    docId: string,
    writePromise: Promise<void>,
    fallbackErrorMessage: string
  ) => {
    if (isSigningOutRef.current || revokedSessionGuardRef.current) {
      return;
    }
    const pendingSet = pendingUploadsRef.current[collectionKey];
    const countsMap = pendingUploadCountsRef.current[collectionKey];
    const unsyncedSet = unsyncedLocalIdsRef.current[collectionKey];
    const reportCloudErr = (err: unknown, fallbackMessage: string) => {
      if (isUnauthorizedCloudSyncError(err) || revokedSessionGuardRef.current) {
        return;
      }
      setCloudError(err instanceof Error ? err.message : fallbackMessage);
    };

    countsMap.set(docId, (countsMap.get(docId) ?? 0) + 1);
    pendingSet.add(docId);
    writePromise
      .then(() => {
        unsyncedSet.delete(docId);
        syncPendingQueueToStorage();
        setCloudError(null);
      })
      .catch((err) => {
        if (!isUnauthorizedCloudSyncError(err) && !revokedSessionGuardRef.current) {
          unsyncedSet.add(docId);
          syncPendingQueueToStorage();
        }
        reportCloudErr(err, fallbackErrorMessage);
      })
      .finally(() => {
        const remaining = (countsMap.get(docId) ?? 1) - 1;
        if (remaining <= 0) {
          countsMap.delete(docId);
          pendingSet.delete(docId);
        } else {
          countsMap.set(docId, remaining);
        }
      });
  };

  function persistWorkspaceDebounced(
    overrides?: Partial<Omit<WorkspaceCloudState, 'updatedAt'>>,
    immediate = false
  ) {
    saveJsonScoped(STORAGE_KEYS.workspaceUpdatedAt, new Date().toISOString());
    if (overrides) {
      workspacePendingOverridesRef.current = {
        ...workspacePendingOverridesRef.current,
        ...overrides,
      };
    }
    const user = googleUserRef.current;
    if (!user?.emailVerified) return;
    if (workspaceSaveTimerRef.current) {
      window.clearTimeout(workspaceSaveTimerRef.current);
      workspaceSaveTimerRef.current = null;
    }
    const flush = () => {
      workspaceSaveTimerRef.current = null;
      const current = googleUserRef.current;
      const mergedOverrides = workspacePendingOverridesRef.current;
      workspacePendingOverridesRef.current = {};
      if (!current?.emailVerified) return;
      // Always build payload at flush time from latest refs + accumulated overrides so stale timers never overwrite fresh selection
      const payload: Omit<WorkspaceCloudState, 'updatedAt'> = {
        productionSettings: mergedOverrides.productionSettings ?? productionSettingsRef.current,
        activeStyleId: mergedOverrides.activeStyleId ?? activeStyleIdRef.current,
        activeScriptId: mergedOverrides.activeScriptId ?? activeScriptIdRef.current,
        activeCarouselDeckId: mergedOverrides.activeCarouselDeckId ?? activeCarouselDeckIdRef.current,
        ultraEcoMode: mergedOverrides.ultraEcoMode ?? ultraEcoModeRef.current,
        reasoningLevel: mergedOverrides.reasoningLevel ?? reasoningLevelRef.current,
        browserAlertsEnabled: mergedOverrides.browserAlertsEnabled ?? browserAlertsEnabledRef.current,
        autoDocSyncEnabled: mergedOverrides.autoDocSyncEnabled ?? autoDocSyncEnabledRef.current,
        autoImageSyncEnabled:
          mergedOverrides.autoImageSyncEnabled ?? autoImageSyncEnabledRef.current,
        carouselFavorites: mergedOverrides.carouselFavorites ?? carouselFavoritesRef.current,
        lastActivity:
          'lastActivity' in mergedOverrides
            ? mergedOverrides.lastActivity ?? null
            : lastActivityRef.current,
        exportHistory: mergedOverrides.exportHistory ?? exportHistoryRef.current,
        creatorMemory: mergedOverrides.creatorMemory ?? creatorMemoryRef.current,
        instagramPulse:
          'instagramPulse' in mergedOverrides
            ? mergedOverrides.instagramPulse ?? null
            : sanitizeInstagramPulseForCloud(igPulseStateRef.current),
        creatorProfiles: mergedOverrides.creatorProfiles ?? creatorProfilesRef.current,
        uiLanguage: mergedOverrides.uiLanguage ?? uiLanguageRef.current,
      };
      const writePromise = saveWorkspaceSettingsToCloud(current.uid, payload);
      trackCloudWrite(
        'settings',
        'workspace',
        writePromise,
        'Failed to sync studio settings & preferences to cloud.'
      );
      return writePromise;
    };
    if (immediate) {
      return flush() ?? Promise.resolve();
    } else {
      workspaceSaveTimerRef.current = window.setTimeout(() => {
        void flush();
      }, 300);
      return Promise.resolve();
    }
  }

  useEffect(() => {
    const prev = uiLanguageRef.current;
    uiLanguageRef.current = activeUiLanguage;
    if (uiLanguageInitialMountRef.current) {
      uiLanguageInitialMountRef.current = false;
      return;
    }
    if (prev !== activeUiLanguage) {
      uiLanguageUserChangedRef.current = true;
      if (googleUserRef.current?.emailVerified) {
        persistWorkspaceDebounced({ uiLanguage: activeUiLanguage });
      }
    }
  }, [activeUiLanguage]);

  const handleToggleCarouselFavorite = (kind: CarouselFavoriteKind, id: string) => {
    const next = toggleCarouselFavorite(carouselFavoritesRef.current, kind, id);
    carouselFavoritesRef.current = next;
    setCarouselFavorites(next);
    persistWorkspaceDebounced({ carouselFavorites: next });
  };

  const handleSelectScript = (id: string, recordActivity = false) => {
    userSelectedScriptRef.current = true;
    pendingCloudActiveScriptIdRef.current = null;
    activeScriptIdRef.current = id;
    setActiveScriptId(id);
    setDocsSelectedScriptId(id);
    setAutoSelectShelfScriptId(id);
    if (recordActivity) {
      setShowCreateLaunchpad(false);
    }
    saveJsonScoped(STORAGE_KEYS.activeScriptId, id);
    if (recordActivity) {
      const sc = savedScriptsRef.current.find((s) => s.id === id);
      if (sc) {
        recordResumeActivity('studio', sc.title, 'Continue Script', sc.id);
      }
    }
    persistWorkspaceDebounced({ activeScriptId: id });
  };

  /**
   * Single unified post-creation navigation helper.
   * Guarantees any newly created Script, Shot List, or Storyboard lands
   * directly inside its editor/canvas — never on the Create launchpad or
   * Library -> Projects list — on both desktop and mobile (390x844).
   */
  const openCreatedArtifactDirectly = (target: CreatedArtifactTarget) => {
    const dest = resolveDirectOpenDestination(target);
    directOpenArtifactGuardUntilRef.current = Date.now() + 1200;

    setShowCreateLaunchpad((prev) =>
      resolveCreateLaunchpadOnNavigation({
        currentShowLaunchpad: prev,
        intent: 'direct_open_created',
        targetSection: dest.section,
        targetSubTab: dest.subTab,
        directOpenGuardActive: true,
      })
    );

    if (dest.activeScriptId) {
      userSelectedScriptRef.current = true;
      activeScriptIdRef.current = dest.activeScriptId;
      setActiveScriptId(dest.activeScriptId);
      setDocsSelectedScriptId(dest.activeScriptId);
      setAutoSelectShelfScriptId(dest.activeScriptId);
      saveJsonScoped(STORAGE_KEYS.activeScriptId, dest.activeScriptId);
      const sc = savedScriptsRef.current.find((s) => s.id === dest.activeScriptId);
      if (sc) {
        recordResumeActivity('studio', sc.title, 'Continue Script', sc.id);
      }
      persistWorkspaceDebounced({ activeScriptId: dest.activeScriptId });
    }

    if (dest.activeBoardId) {
      setActiveBoardId(dest.activeBoardId);
      const bd = productionBoardsRef.current.find((b) => b.id === dest.activeBoardId);
      if (bd) {
        setStoryboardPickerScriptId(bd.linkedScriptId || '');
        recordResumeActivity(
          'storyboard',
          bd.title || 'Production Board',
          'Continue Storyboard',
          bd.id
        );
      }
    }

    // Dismiss creation modals & overlays so the newly created item is immediately visible
    setScriptBriefModalState(null);
    setExpressReelModalState(null);
    setPlayingJumpReel(null);
    setMrCopilotOpen(false);
    clearMinimizedVideoDetails();

    if (dest.section === 'video-editor' && dest.activeScriptId) {
      handleOpenVideoEditor(dest.activeScriptId);
      return;
    }

    navigateWorkspaceRef.current(dest.section, dest.subTab, {
      studioScriptsMode: dest.studioScriptsMode,
      studioViewMode: dest.studioViewMode,
      studioMobileScreen: dest.studioMobileScreen,
    });
  };

  // Persistent Auth observer (stays logged in across reloads via Supabase session persistence).
  // Guards against silent TOKEN_REFRESHED / INITIAL_SESSION / duplicate SIGNED_IN events on
  // tab focus or iPhone unlock so active workspace state, scroll position, and media never reset.
  useEffect(() => {
    let settled = false;
    const isOAuthCallbackBoot =
      typeof window !== 'undefined' && hasOAuthCallbackParams(window.location.href);
    const fallbackTimer = window.setTimeout(() => {
      if (!settled) {
        hasBootstrappedRef.current = true;
        setAuthReady(true);
      }
    }, isOAuthCallbackBoot ? 10_000 : 3_000);
    const unsub = initAuth(
      (user, token, meta) => {
        settled = true;
        window.clearTimeout(fallbackTimer);

        if (isSigningOutRef.current && user) {
          return;
        }

        const prevUserId = currentUserIdRef.current;
        const nextUserId = user?.uid ?? null;
        const transition = classifyAuthTransition({
          event: meta?.event || 'INITIAL_SESSION',
          hasBootstrapped: hasBootstrappedRef.current,
          prevUserId,
          nextUserId,
          prevEmailVerified: currentUserEmailVerifiedRef.current,
          nextEmailVerified: Boolean(user?.emailVerified),
        });

        // Silent session refresh for the same signed-in user: update token quietly
        // without re-hydrating workspace, overwriting creatorProfile, or flashing loaders.
        if (transition === 'silent-refresh') {
          setAccessToken((prev) => (prev === token ? prev : token));
          return;
        }

        hasBootstrappedRef.current = true;
        currentUserIdRef.current = nextUserId;
        currentUserEmailVerifiedRef.current = Boolean(user?.emailVerified);

        if (transition === 'signed-out') {
          hydratedProfileUidRef.current = null;
          purgeBrowserSupabaseAuthStorage();
          if (prevUserId) {
            purgeUserScopedStorage(prevUserId);
          }
          purgeAllPrivateWorkspaceStorage();
          clearActiveStorageScope();
          setGoogleUser(null);
          setAccessToken(null);
          setAuthReady(true);
          setIsSigningIn(false);
          clearMinimizedVideoDetails();
          resetWorkspaceToCleanStarter({ clearLocalStorage: true });
          clearAllUserLocalStorageKeys();
          void deleteCarouselPhotoDb();
          return;
        }

        // Genuine account switch (userA -> userB): synchronously isolate per-user state BEFORE hydrating incoming user
        if (transition === 'user-changed' && prevUserId !== null && nextUserId !== prevUserId) {
          hydratedProfileUidRef.current = null;
          if (prevUserId) {
            purgeUserScopedStorage(prevUserId);
          }
          purgeAllPrivateWorkspaceStorage({ preserveSupabaseAuth: true });
          clearMinimizedVideoDetails();
          resetWorkspaceToCleanStarter({ clearLocalStorage: true });
        }

        // Bind active storage scope to the incoming user BEFORE rendering or hydrating
        if (nextUserId) {
          const restoredProfiles = loadProfileCollectionFromStorage(undefined, undefined, nextUserId);
          setActiveStorageScope(nextUserId, restoredProfiles.activeProfileId);
          switchLinkedAssetsScope(nextUserId, restoredProfiles.activeProfileId);
          creatorProfilesRef.current = restoredProfiles;
          setCreatorProfiles(restoredProfiles);
          const restoredActive = getActiveCreatorProfile(restoredProfiles);
          if (restoredActive) {
            const profileMem = restoredActive.creatorMemory
              ? restoredActive.creatorMemory
              : loadStoredCreatorMemory(nextUserId, restoredActive.id);
            creatorMemoryRef.current = profileMem;
            setCreatorMemory(profileMem);
            setActiveCreatorMemory(profileMem);
            const profileVoice = restoredActive.voiceDna ?? loadStoredVoiceDna(nextUserId, restoredActive.id);
            setVoiceDna(profileVoice);
            setActiveVoiceDna(profileVoice);
          }
        }

        setGoogleUser(user);
        setAccessToken(token);
        setAuthReady(true);
        if (user) {
          revokedSessionGuardRef.current = false;
          setAuthError(null);
          setAuthErrorMeta(null);
          setIsSigningIn(false);
          // Real authenticated account overrides any prior temporary guest preview
          setGuestSession(null);
          setGuestRemainingMs(null);
          setGuestNotice(null);
          // Immediately restore THIS user's memorized calibration (or clear previous user's profile)
          const userIdentity: CalibrationUserIdentity = {
            uid: user.uid,
            email: user.email,
            displayName: user.displayName,
            isGuest: false,
          };
          const rememberedProfile = restoreRememberedCalibrationForIdentity(userIdentity);
          if (
            rememberedProfile ||
            !shouldPreserveInMemoryCreatorProfile(creatorProfileRef.current, null, user.uid)
          ) {
            setCreatorProfile(rememberedProfile);
          }
          if (guestTokenRef.current) {
            const priorToken = guestTokenRef.current;
            guestTokenRef.current = null;
            void fetch('/api/auth/guest/logout', {
              method: 'POST',
              credentials: 'include',
              headers: {
                'Content-Type': 'application/json',
                'X-Requested-With': 'fetch',
                Authorization: `Bearer ${priorToken}`,
              },
              body: '{}',
            }).catch(() => {});
          }
        }
      },
      (flowErr) => {
        settled = true;
        window.clearTimeout(fallbackTimer);
        hasBootstrappedRef.current = true;
        setAuthReady(true);
        setIsSigningIn(false);
        setAuthError(flowErr.message);
        setAuthErrorMeta({
          inIframeBlocked: flowErr.isPopupBlocked && flowErr.inIframe,
          canOfferRedirect: !flowErr.inIframe,
          oauthUrl: flowErr.authUrl,
        });
      }
    );
    return () => {
      window.clearTimeout(fallbackTimer);
      unsub();
    };
  }, []);

  // When opened via the new-tab non-popup fallback link (`?ytm_google_auth=signin|docs`),
  // strip the query param and automatically initiate top-level same-tab redirect sign-in.
  useEffect(() => {
    if (!authReady || googleUser || isAutostartPreview) return;
    if (isRunningInsideIframe()) return;
    const pendingAction = readPendingUrlGoogleSignInAction(window.location.search);
    if (!pendingAction) return;

    const cleanHref = stripGoogleSignInQueryParam(window.location.href);
    window.history.replaceState({}, '', cleanHref);
    setAuthError(null);
    setAuthErrorMeta(null);
    setIsSigningIn(true);
    void googleSignInWithRedirect({ requireDocsScope: pendingAction.requireDocsScope }).catch(
      (err) => {
        const flowErr = err instanceof GoogleAuthFlowError ? err : null;
        setAuthError(err instanceof Error ? err.message : 'Google sign-in could not be started.');
        setAuthErrorMeta({
          inIframeBlocked: Boolean(flowErr?.isPopupBlocked && flowErr?.inIframe),
          canOfferRedirect: flowErr ? !flowErr.inIframe : true,
          oauthUrl: flowErr?.authUrl,
        });
        setIsSigningIn(false);
      }
    );
  }, [authReady, googleUser, isAutostartPreview]);

  const [pendingCheckoutRedirectLabel, setPendingCheckoutRedirectLabel] = useState<string | null>(
    null
  );

  const handleDirectPaidCheckout = useCallback(
    async (tier: PaidPublicPlanTier, billingCycle: PublicBillingCycle) => {
      const token = await getSupabaseAccessToken();
      const lookupKey = buildSubscriptionLookupKey(tier, billingCycle);
      const interval = billingCycleToInterval(billingCycle);
      const attribution = readStoredLandingAttribution();
      const res = await fetch('/api/billing/checkout', {
        method: 'POST',
        credentials: 'include',
        headers: {
          'Content-Type': 'application/json',
          ...(token ? { Authorization: `Bearer ${token}` } : {}),
          'X-Requested-With': 'fetch',
        },
        body: JSON.stringify({
          kind: 'subscription',
          planId: tier,
          interval,
          lookupKey,
          ...attribution,
        }),
      });
      const data = (await res.json().catch(() => ({}))) as { url?: string; error?: string };
      if (!res.ok || !data.url) {
        throw new Error(data.error || 'Could not start Stripe Checkout session.');
      }
      window.location.assign(data.url);
    },
    []
  );

  // 2-click paid plan checkout: right after sign-in/sign-up completes, consume pending plan once,
  // skip if the user already has an active subscription on that exact tier, otherwise open Stripe Checkout.
  const pendingCheckoutTriggeredRef = useRef(false);
  useEffect(() => {
    if (!googleUser || isAutostartPreview || pendingCheckoutTriggeredRef.current) return;
    const pending = consumePendingCheckoutPlan();
    if (!pending) return;
    pendingCheckoutTriggeredRef.current = true;
    let cancelled = false;

    const runPostAuthCheckout = async () => {
      try {
        const token = await getSupabaseAccessToken();
        const statusRes = await fetch('/api/billing/status', {
          credentials: 'include',
          headers: token ? { Authorization: `Bearer ${token}` } : undefined,
        });
        if (statusRes.ok) {
          const statusData = (await statusRes.json().catch(() => null)) as {
            wallet?: { planTier?: string; subscriptionStatus?: string };
          } | null;
          const activeTier = statusData?.wallet?.planTier;
          const activeStatus = statusData?.wallet?.subscriptionStatus;
          if (
            (activeStatus === 'active' || activeStatus === 'trialing') &&
            activeTier === pending.planId
          ) {
            return;
          }
        }
      } catch {
        // Proceed to checkout if status check fails transiently
      }

      if (cancelled) return;
      setPendingCheckoutRedirectLabel('Opening secure Stripe checkout...');
      try {
        await handleDirectPaidCheckout(
          pending.planId,
          intervalToBillingCycle(pending.interval)
        );
      } catch (err) {
        console.error('[billing] Automatic post-auth checkout failed:', err);
        if (!cancelled) {
          setPendingCheckoutRedirectLabel(null);
          showBoardImportToast(
            'Could not open Stripe checkout — you can upgrade anytime in Plan & Usage.'
          );
        }
      }
    };

    void runPostAuthCheckout();
    return () => {
      cancelled = true;
    };
  }, [googleUser, isAutostartPreview, handleDirectPaidCheckout, showBoardImportToast]);

  // Restore active 30-minute guest sandbox session across page reloads if server cookie is valid
  useEffect(() => {
    let cancelled = false;
    const checkGuestStatus = async () => {
      try {
        const res = await fetch('/api/auth/guest/status', {
          credentials: 'include',
        });
        if (!res.ok) return;
        const data = (await res.json()) as {
          active?: boolean;
          expired?: boolean;
          expiresAtMs?: number;
          serverNowMs?: number;
          maxDurationMs?: number;
        };
        if (cancelled || googleUserRef.current) return;
        if (data.active && typeof data.expiresAtMs === 'number') {
          const nowMs = Date.now();
          const remainingMs = getGuestRemainingMs(data.expiresAtMs, data.serverNowMs ?? nowMs);
          if (remainingMs > 0) {
            const localExpiresAtMs = clampGuestExpiry(nowMs, nowMs + remainingMs);
            resetWorkspaceToCleanStarter({
              clearLocalStorage: false,
              preserveCalibrationProfile: true,
              preserveLocation: true,
            });
            const rememberedGuest = restoreRememberedCalibrationForIdentity({ isGuest: true });
            setCreatorProfile(rememberedGuest);
            setGuestSession({
              issuedAtMs: nowMs,
              expiresAtMs: localExpiresAtMs,
              maxDurationMs: GUEST_MAX_DURATION_MS,
            });
            setGuestRemainingMs(remainingMs);
            setGuestNotice(null);
          } else {
            setGuestSession(null);
            setGuestRemainingMs(null);
            setGuestNotice(
              'Your 30-minute guest test session has ended. Sign in with Google to save your work permanently.'
            );
          }
        } else if (data.expired) {
          setGuestNotice(
            'Your 30-minute guest test session has ended. Sign in with Google to save your work permanently.'
          );
        }
      } catch {
        // ignore network failures on initial guest status check
      } finally {
        if (!cancelled) {
          setGuestChecked(true);
        }
      }
    };
    void checkGuestStatus();
    return () => {
      cancelled = true;
    };
  }, []);

  // Real-time Cloud Sync (Database + WebSocket) whenever user is authenticated & verified
  const syncedUid = googleUser?.emailVerified ? googleUser.uid : null;
  useEffect(() => {
    const uid = syncedUid || googleUser?.uid || 'guest';
    const profileId = activeCreatorProfileRecord?.id || 'default';
    setSavedQuickStories(loadScopedSavedStories(uid, profileId));
    setActiveQuickStoryId(null);
  }, [syncedUid, googleUser?.uid, activeCreatorProfileRecord?.id]);

  // Also hydrate creator calibration profile directly for signed-in users whose email is not yet verified
  useEffect(() => {
    if (!googleUser || syncedUid) return;
    let cancelled = false;
    const activeIdentity = getActiveCalibrationIdentity(googleUser, false);
    const localProfile = loadCalibrationRecordFromStorage(activeIdentity)?.profile || null;
    if (localProfile) {
      setCreatorProfile(localProfile);
    }
    if (hydratedProfileUidRef.current !== googleUser.uid) {
      setCloudProfileHydrated(false);
    }
    void loadCreatorProfileFromCloud()
      .then((cloudProfile) => {
        if (cancelled) return;
        const merged = mergeCalibrationProfiles(localProfile, cloudProfile);
        if (merged) {
          const stamped = sanitizeCreatorProfilePayload({
            ...merged,
            userUid: googleUser.uid,
            calibratedByUid: googleUser.uid,
            calibratedByEmail: merged.calibratedByEmail || googleUser.email || undefined,
            calibratedByName: merged.calibratedByName || googleUser.displayName || undefined,
          });
          setCreatorProfile(stamped);
          saveCalibrationRecordToStorage(activeIdentity, stamped);
          if (!cloudProfile && hasResolvedOnboarding(stamped)) {
            saveCreatorProfileToCloud(googleUser.uid, stamped).catch(() => {});
          }
        }
      })
      .catch(() => {
        // Keep local remembered calibration when cloud is unavailable
      })
      .finally(() => {
        if (!cancelled) {
          hydratedProfileUidRef.current = googleUser.uid;
          setCloudProfileHydrated(true);
        }
      });
    return () => {
      cancelled = true;
    };
  }, [googleUser?.uid, syncedUid]);

  useEffect(() => {
    const currentUser = googleUserRef.current;
    if (!syncedUid || !currentUser || !currentUser.emailVerified) {
      workspaceSyncReadyRef.current = false;
      setStudioSyncHydrating(false);
      return;
    }
    // Only show initial hydration gate before the first profile sync for this user;
    // background retries or reconnects must NEVER unmount WorkspaceShell.
    if (hydratedProfileUidRef.current !== syncedUid) {
      setCloudProfileHydrated(false);
    }

    const uid = syncedUid;
    workspaceSyncReadyRef.current = false;
    setStudioSyncHydrating(true);
    const hydrationFallbackTimer = window.setTimeout(() => {
      setStudioSyncHydrating(false);
    }, 8000);
    const initialDone: Record<SyncCollectionKey, boolean> = {
      scripts: false,
      styles: false,
      brainstorms: false,
      chats: false,
      tracks: false,
      analyses: false,
      notes: false,
      calendarTasks: false,
      carousels: false,
      carouselBlueprints: false,
      carouselStyleRefs: false,
      sprints: false,
      scriptLearnings: false,
      productionBoards: false,
      sceneLocations: false,
      scenePlans: false,
      brandProfiles: false,
      aiBoards: false,
      vaultItems: false,
      settings: false,
    };

    setCloudError(null);
    syncUserProfile(currentUser).catch((err) => {
      setCloudError(err instanceof Error ? err.message : 'Cloud profile sync error.');
    });

    const unsub = subscribeToUserCloudData(uid, {
      onScripts: (cloudScripts) => {
        let nextScripts: ScriptBlueprint[];
        if (!initialDone.scripts) {
          initialDone.scripts = true;
          const { merged, toUpload } = mergeInitialSyncCollection(
            savedScriptsRef.current,
            cloudScripts,
            {
              shouldUploadLocal: (s) =>
                s.id !== 'starter-day-31' &&
                !s.id.startsWith('starter-') &&
                unsyncedLocalIdsRef.current.scripts.has(s.id),
              unsyncedLocalIds: unsyncedLocalIdsRef.current.scripts,
            }
          );
          pruneSettledUnsyncedIds('scripts', toUpload.map((x) => x.id));
          for (const localScript of toUpload) {
            trackCloudWrite(
              'scripts',
              localScript.id,
              saveScriptToCloud(uid, localScript),
              'Failed to sync local script to cloud.'
            );
          }
          nextScripts = merged;
        } else {
          const reconciled = reconcileLiveCloudSnapshot(
            savedScriptsRef.current,
            cloudScripts,
            pendingUploadsRef.current.scripts,
            { unsyncedLocalIds: unsyncedLocalIdsRef.current.scripts }
          );
          nextScripts = reconciled;
        }
        setSavedScripts(nextScripts);
        setActiveScriptId((curr) => {
          const preferredId = userSelectedScriptRef.current
            ? activeScriptIdRef.current || curr
            : pendingCloudActiveScriptIdRef.current || activeScriptIdRef.current || curr;
          const safeId = pickSafeActiveScriptId(nextScripts, preferredId, {
            preferNonArchived: false,
          });
          if (pendingCloudActiveScriptIdRef.current && safeId === pendingCloudActiveScriptIdRef.current) {
            pendingCloudActiveScriptIdRef.current = null;
          }
          activeScriptIdRef.current = safeId;
          return safeId;
        });
        setDocsSelectedScriptId((curr) =>
          pickSafeActiveScriptId(nextScripts, activeScriptIdRef.current || curr, {
            preferNonArchived: true,
          })
        );
      },
      onStyles: (cloudStyles) => {
        let customStyles: StyleDNA[];
        if (!initialDone.styles) {
          initialDone.styles = true;
          const { merged, toUpload } = mergeInitialSyncCollection(
            styleProfilesRef.current,
            cloudStyles,
            {
              shouldUploadLocal: (s) =>
                !isBuiltInStyleId(s.id) && !isLegacyRemovedStyleProfile(s),
              preserveOrder: true,
              unsyncedLocalIds: unsyncedLocalIdsRef.current.styles,
            }
          );
          pruneSettledUnsyncedIds('styles', toUpload.map((x) => x.id));
          for (const localStyle of toUpload) {
            trackCloudWrite(
              'styles',
              localStyle.id,
              saveStyleToCloud(uid, localStyle),
              'Failed to sync local style profile to cloud.'
            );
          }
          customStyles = filterCustomStyleProfiles(merged);
        } else {
          customStyles = reconcileLiveCloudSnapshot(
            filterCustomStyleProfiles(styleProfilesRef.current),
            filterCustomStyleProfiles(cloudStyles),
            pendingUploadsRef.current.styles,
            { preserveOrder: true, unsyncedLocalIds: unsyncedLocalIdsRef.current.styles }
          );
        }
        const nextProfiles = [...BUILT_IN_STYLE_PROFILES, ...customStyles];
        setStyleProfiles(nextProfiles);
        setActiveStyleId((curr) => {
          const normalized = normalizeActiveStyleId(curr);
          return nextProfiles.some((p) => p.id === normalized)
            ? normalized
            : DEFAULT_STYLE_DNA.id;
        });
      },
      onBrainstorms: (cloudSessions) => {
        if (!initialDone.brainstorms) {
          initialDone.brainstorms = true;
          const { merged, toUpload } = mergeInitialSyncCollection(
            brainstormHistoryRef.current,
            cloudSessions,
            { unsyncedLocalIds: unsyncedLocalIdsRef.current.brainstorms }
          );
          pruneSettledUnsyncedIds('brainstorms', toUpload.map((x) => x.id));
          for (const localSession of toUpload) {
            trackCloudWrite(
              'brainstorms',
              localSession.id,
              saveBrainstormToCloud(uid, localSession),
              'Failed to sync local brainstorm session to cloud.'
            );
          }
          setBrainstormHistory(merged.slice(0, 12));
        } else {
          const reconciled = reconcileLiveCloudSnapshot(
            brainstormHistoryRef.current,
            cloudSessions,
            pendingUploadsRef.current.brainstorms,
            { unsyncedLocalIds: unsyncedLocalIdsRef.current.brainstorms }
          );
          setBrainstormHistory(reconciled.slice(0, 12));
        }
      },
      onChats: (cloudThreads) => {
        let nextThreads: ChatThread[];
        if (!initialDone.chats) {
          initialDone.chats = true;
          const { merged, toUpload } = mergeInitialSyncCollection(
            chatThreadsRef.current,
            cloudThreads,
            {
              shouldUploadLocal: (t) => t.messages.length > 0,
              unsyncedLocalIds: unsyncedLocalIdsRef.current.chats,
            }
          );
          pruneSettledUnsyncedIds('chats', toUpload.map((x) => x.id));
          for (const localThread of toUpload) {
            trackCloudWrite(
              'chats',
              localThread.id,
              saveChatThreadToCloud(uid, localThread),
              'Failed to sync local AI Director chat to cloud.'
            );
          }
          nextThreads = merged.length > 0 ? merged : chatThreadsRef.current;
        } else {
          const reconciled = reconcileLiveCloudSnapshot(
            chatThreadsRef.current,
            cloudThreads,
            pendingUploadsRef.current.chats,
            { unsyncedLocalIds: unsyncedLocalIdsRef.current.chats }
          );
          nextThreads = reconciled.length > 0 ? reconciled : [createInitialChatThread()];
        }
        setChatThreads(nextThreads);
        setActiveChatId((curr) =>
          nextThreads.some((t) => t.id === curr) ? curr : (nextThreads[0]?.id ?? '')
        );
      },
      onTracks: (cloudTracks) => {
        const audioById = new Map(musicTracksRef.current.map((t) => [t.id, t.audioDataUrl]));
        let nextTracks: MusicTrackRecord[];
        if (!initialDone.tracks) {
          initialDone.tracks = true;
          const { merged, toUpload } = mergeInitialSyncCollection(
            musicTracksRef.current,
            cloudTracks,
            { unsyncedLocalIds: unsyncedLocalIdsRef.current.tracks }
          );
          pruneSettledUnsyncedIds('tracks', toUpload.map((x) => x.id));
          for (const localTrack of toUpload) {
            trackCloudWrite(
              'tracks',
              localTrack.id,
              saveMusicTrackToCloud(uid, localTrack),
              'Failed to sync local music track to cloud.'
            );
          }
          nextTracks = merged;
        } else {
          nextTracks = reconcileLiveCloudSnapshot(
            musicTracksRef.current,
            cloudTracks,
            pendingUploadsRef.current.tracks,
            { unsyncedLocalIds: unsyncedLocalIdsRef.current.tracks }
          );
        }
        setMusicTracks(
          nextTracks.map((ct) => ({
            ...ct,
            audioDataUrl: ct.audioDataUrl ?? audioById.get(ct.id),
          }))
        );
      },
      onAnalyses: (cloudAnalyses) => {
        let nextAnalyses: VideoAnalysisResult[];
        if (!initialDone.analyses) {
          initialDone.analyses = true;
          const { merged, toUpload } = mergeInitialSyncCollection(
            savedAnalysesRef.current.map((a) => ({ ...a, updatedAt: a.analyzedAt })),
            cloudAnalyses.map((a) => ({ ...a, updatedAt: a.analyzedAt })),
            { unsyncedLocalIds: unsyncedLocalIdsRef.current.analyses }
          );
          pruneSettledUnsyncedIds('analyses', toUpload.map((x) => x.id));
          for (const localAnalysis of toUpload) {
            trackCloudWrite(
              'analyses',
              localAnalysis.id,
              saveVideoAnalysisToCloud(uid, localAnalysis),
              'Failed to sync local video analysis to cloud.'
            );
          }
          nextAnalyses = merged;
        } else {
          nextAnalyses = reconcileLiveCloudSnapshot(
            savedAnalysesRef.current.map((a) => ({ ...a, updatedAt: a.analyzedAt })),
            cloudAnalyses.map((a) => ({ ...a, updatedAt: a.analyzedAt })),
            pendingUploadsRef.current.analyses,
            { unsyncedLocalIds: unsyncedLocalIdsRef.current.analyses }
          );
        }
        setSavedAnalyses(nextAnalyses);
        setAnalyzerResult((curr) =>
          curr && nextAnalyses.some((a) => a.id === curr.id) ? curr : curr
        );
      },
      onNotes: (cloudNotes) => {
        if (!initialDone.notes) {
          initialDone.notes = true;
          const { merged, toUpload } = mergeInitialSyncCollection(
            ideaNotesRef.current,
            cloudNotes,
            { unsyncedLocalIds: unsyncedLocalIdsRef.current.notes }
          );
          pruneSettledUnsyncedIds('notes', toUpload.map((x) => x.id));
          for (const localNote of toUpload) {
            trackCloudWrite(
              'notes',
              localNote.id,
              saveNoteToCloud(uid, localNote),
              'Failed to sync local idea note to cloud.'
            );
          }
          setIdeaNotes(merged);
        } else {
          const reconciled = reconcileLiveCloudSnapshot(
            ideaNotesRef.current,
            cloudNotes,
            pendingUploadsRef.current.notes,
            { unsyncedLocalIds: unsyncedLocalIdsRef.current.notes }
          );
          setIdeaNotes(reconciled);
        }
      },
      onCalendarTasks: (cloudTasks) => {
        if (!initialDone.calendarTasks) {
          initialDone.calendarTasks = true;
          const { merged, toUpload } = mergeInitialSyncCollection(
            calendarTasksRef.current,
            cloudTasks,
            {
              shouldUploadLocal: (t) =>
                !t.id.startsWith('starter-plan-') &&
                unsyncedLocalIdsRef.current.calendarTasks.has(t.id),
              unsyncedLocalIds: unsyncedLocalIdsRef.current.calendarTasks,
            }
          );
          pruneSettledUnsyncedIds('calendarTasks', toUpload.map((x) => x.id));
          for (const localTask of toUpload) {
            trackCloudWrite(
              'calendarTasks',
              localTask.id,
              saveCalendarTaskToCloud(uid, localTask),
              'Failed to sync local calendar task to cloud.'
            );
          }
          setCalendarTasks(merged);
        } else {
          const reconciled = reconcileLiveCloudSnapshot(
            calendarTasksRef.current,
            cloudTasks,
            pendingUploadsRef.current.calendarTasks,
            { unsyncedLocalIds: unsyncedLocalIdsRef.current.calendarTasks }
          );
          setCalendarTasks(reconciled);
        }
      },
      onCarousels: (cloudDecks) => {
        let nextDecks: CarouselDeck[];
        if (!initialDone.carousels) {
          initialDone.carousels = true;
          const { merged, toUpload } = mergeInitialSyncCollection(
            carouselDecksRef.current,
            cloudDecks,
            {
              shouldUploadLocal: (d) => unsyncedLocalIdsRef.current.carousels.has(d.id),
              unsyncedLocalIds: unsyncedLocalIdsRef.current.carousels,
            }
          );
          pruneSettledUnsyncedIds('carousels', toUpload.map((x) => x.id));
          for (const localDeck of toUpload) {
            trackCloudWrite(
              'carousels',
              localDeck.id,
              saveCarouselDeckToCloud(uid, localDeck),
              'Failed to sync local carousel deck to cloud.'
            );
          }
          nextDecks = merged;
        } else {
          const reconciled = reconcileLiveCloudSnapshot(
            carouselDecksRef.current,
            cloudDecks,
            pendingUploadsRef.current.carousels,
            { unsyncedLocalIds: unsyncedLocalIdsRef.current.carousels }
          );
          nextDecks = reconciled;
        }
        setCarouselDecks(nextDecks);
        setActiveCarouselDeckId((curr) =>
          nextDecks.some((d) => d.id === curr) ? curr : (nextDecks[0]?.id ?? '')
        );
      },
      onCarouselBlueprints: (cloudBlueprints) => {
        if (!initialDone.carouselBlueprints) {
          initialDone.carouselBlueprints = true;
          const { merged, toUpload } = mergeInitialSyncCollection(
            carouselBlueprintsRef.current.map((b) => ({ ...b, updatedAt: b.createdAt })),
            cloudBlueprints.map((b) => ({ ...b, updatedAt: b.createdAt })),
            { unsyncedLocalIds: unsyncedLocalIdsRef.current.carouselBlueprints }
          );
          pruneSettledUnsyncedIds('carouselBlueprints', toUpload.map((x) => x.id));
          for (const localBp of toUpload) {
            trackCloudWrite(
              'carouselBlueprints',
              localBp.id,
              saveCarouselBlueprintToCloud(uid, localBp),
              'Failed to sync carousel blueprint to cloud.'
            );
          }
          setCarouselBlueprints(merged.slice(0, 12));
        } else {
          const reconciled = reconcileLiveCloudSnapshot(
            carouselBlueprintsRef.current.map((b) => ({ ...b, updatedAt: b.createdAt })),
            cloudBlueprints.map((b) => ({ ...b, updatedAt: b.createdAt })),
            pendingUploadsRef.current.carouselBlueprints,
            { unsyncedLocalIds: unsyncedLocalIdsRef.current.carouselBlueprints }
          );
          setCarouselBlueprints(reconciled.slice(0, 12));
        }
      },
      onCarouselStyleRefs: (cloudRefs) => {
        if (!initialDone.carouselStyleRefs) {
          initialDone.carouselStyleRefs = true;
          const { merged, toUpload } = mergeInitialSyncCollection(
            carouselStyleRefsRef.current.map((r) => ({ ...r, updatedAt: r.createdAt })),
            cloudRefs.map((r) => ({ ...r, updatedAt: r.createdAt })),
            { unsyncedLocalIds: unsyncedLocalIdsRef.current.carouselStyleRefs }
          );
          pruneSettledUnsyncedIds('carouselStyleRefs', toUpload.map((x) => x.id));
          for (const localRef of toUpload) {
            trackCloudWrite(
              'carouselStyleRefs',
              localRef.id,
              saveCarouselStyleRefToCloud(uid, localRef),
              'Failed to sync carousel style reference to cloud.'
            );
          }
          setCarouselStyleRefs(merged.slice(0, 24));
        } else {
          const reconciled = reconcileLiveCloudSnapshot(
            carouselStyleRefsRef.current.map((r) => ({ ...r, updatedAt: r.createdAt })),
            cloudRefs.map((r) => ({ ...r, updatedAt: r.createdAt })),
            pendingUploadsRef.current.carouselStyleRefs,
            { unsyncedLocalIds: unsyncedLocalIdsRef.current.carouselStyleRefs }
          );
          setCarouselStyleRefs(reconciled.slice(0, 24));
        }
      },
      onSprints: (cloudSprints) => {
        if (!initialDone.sprints) {
          initialDone.sprints = true;
          const { merged, toUpload } = mergeInitialSyncCollection(
            focusSprintsRef.current.map((s) => ({ ...s, updatedAt: s.completedAt })),
            cloudSprints.map((s) => ({ ...s, updatedAt: s.completedAt })),
            { unsyncedLocalIds: unsyncedLocalIdsRef.current.sprints }
          );
          pruneSettledUnsyncedIds('sprints', toUpload.map((x) => x.id));
          for (const localSprint of toUpload) {
            trackCloudWrite(
              'sprints',
              localSprint.id,
              saveFocusSprintToCloud(uid, localSprint),
              'Failed to sync focus sprint to cloud.'
            );
          }
          setFocusSprints(merged.slice(0, 200));
        } else {
          const reconciled = reconcileLiveCloudSnapshot(
            focusSprintsRef.current.map((s) => ({ ...s, updatedAt: s.completedAt })),
            cloudSprints.map((s) => ({ ...s, updatedAt: s.completedAt })),
            pendingUploadsRef.current.sprints,
            { unsyncedLocalIds: unsyncedLocalIdsRef.current.sprints }
          );
          setFocusSprints(reconciled.slice(0, 200));
        }
      },
      onScriptLearnings: (cloudLearnings) => {
        if (!initialDone.scriptLearnings) {
          initialDone.scriptLearnings = true;
          const { merged, toUpload } = mergeInitialSyncCollection(
            scriptLearningsRef.current,
            cloudLearnings,
            { unsyncedLocalIds: unsyncedLocalIdsRef.current.scriptLearnings }
          );
          pruneSettledUnsyncedIds('scriptLearnings', toUpload.map((x) => x.id));
          for (const localLearning of toUpload) {
            trackCloudWrite(
              'scriptLearnings',
              localLearning.id,
              saveScriptLearningToCloud(uid, localLearning),
              'Failed to sync AI script learning to cloud.'
            );
          }
          setScriptLearnings(merged.slice(0, 100));
        } else {
          const reconciled = reconcileLiveCloudSnapshot(
            scriptLearningsRef.current,
            cloudLearnings,
            pendingUploadsRef.current.scriptLearnings,
            { unsyncedLocalIds: unsyncedLocalIdsRef.current.scriptLearnings }
          );
          setScriptLearnings(reconciled.slice(0, 100));
        }
      },
      onProductionBoards: (cloudBoards) => {
        let nextBoards: ProductionBoard[];
        if (!initialDone.productionBoards) {
          initialDone.productionBoards = true;
          const { merged, toUpload } = mergeInitialSyncCollection(
            productionBoardsRef.current,
            cloudBoards,
            {
              shouldUploadLocal: (b) =>
                b.linkedScriptId !== 'starter-day-31' &&
                unsyncedLocalIdsRef.current.productionBoards.has(b.id),
              unsyncedLocalIds: unsyncedLocalIdsRef.current.productionBoards,
            }
          );
          pruneSettledUnsyncedIds('productionBoards', toUpload.map((x) => x.id));
          for (const localBoard of toUpload) {
            trackCloudWrite(
              'productionBoards',
              localBoard.id,
              saveProductionBoardToCloud(uid, localBoard),
              'Failed to sync production board to cloud.'
            );
          }
          nextBoards = merged;
        } else {
          const reconciled = reconcileLiveCloudSnapshot(
            productionBoardsRef.current,
            cloudBoards,
            pendingUploadsRef.current.productionBoards,
            { unsyncedLocalIds: unsyncedLocalIdsRef.current.productionBoards }
          );
          nextBoards = reconciled;
        }
        setProductionBoards(nextBoards.slice(0, 30));
        setActiveBoardId((curr) =>
          nextBoards.some((b) => b.id === curr) ? curr : (nextBoards[0]?.id ?? '')
        );
      },
      onSceneLocations: (cloudLocations) => {
        let nextLocations: SceneLocation[];
        if (!initialDone.sceneLocations) {
          initialDone.sceneLocations = true;
          const { merged, toUpload } = mergeInitialSyncCollection(
            sceneLocationsRef.current,
            cloudLocations,
            {
              shouldUploadLocal: (loc) =>
                !loc.isDefaultGym && unsyncedLocalIdsRef.current.sceneLocations.has(loc.id),
              unsyncedLocalIds: unsyncedLocalIdsRef.current.sceneLocations,
            }
          );
          pruneSettledUnsyncedIds('sceneLocations', toUpload.map((x) => x.id));
          for (const localLoc of toUpload) {
            trackCloudWrite(
              'sceneLocations',
              localLoc.id,
              saveSceneLocationToCloud(uid, localLoc),
              'Failed to sync mapped location to cloud.'
            );
          }
          nextLocations = merged.length > 0 ? merged : sceneLocationsRef.current;
        } else {
          const reconciled = reconcileLiveCloudSnapshot(
            sceneLocationsRef.current,
            cloudLocations,
            pendingUploadsRef.current.sceneLocations,
            { unsyncedLocalIds: unsyncedLocalIdsRef.current.sceneLocations }
          );
          nextLocations = reconciled.length > 0 ? reconciled : [BUILT_IN_STUDIO_ROOM_PRESETS[0]];
        }
        nextLocations = upgradeDefaultGymLocationIfStale(nextLocations);
        setSceneLocations(nextLocations.slice(0, 20));
        setActiveSceneLocationId((curr) =>
          nextLocations.some((l) => l.id === curr) ? curr : (nextLocations[0]?.id ?? BUILT_IN_STUDIO_ROOM_PRESETS[0].id)
        );
      },
      onScenePlans: (cloudPlans) => {
        let nextPlans: ScenePlan[];
        if (!initialDone.scenePlans) {
          initialDone.scenePlans = true;
          const { merged, toUpload } = mergeInitialSyncCollection(
            scenePlansRef.current,
            cloudPlans,
            {
              shouldUploadLocal: (p) =>
                p.id !== 'scene-plan-push-day-starter' ||
                p.createdAt !== p.updatedAt,
              unsyncedLocalIds: unsyncedLocalIdsRef.current.scenePlans,
            }
          );
          pruneSettledUnsyncedIds('scenePlans', toUpload.map((x) => x.id));
          for (const localPlan of toUpload) {
            trackCloudWrite(
              'scenePlans',
              localPlan.id,
              saveScenePlanToCloud(uid, localPlan),
              'Failed to sync scene plan to cloud.'
            );
          }
          nextPlans = merged.length > 0 ? merged : scenePlansRef.current;
        } else {
          const reconciled = reconcileLiveCloudSnapshot(
            scenePlansRef.current,
            cloudPlans,
            pendingUploadsRef.current.scenePlans,
            { unsyncedLocalIds: unsyncedLocalIdsRef.current.scenePlans }
          );
          nextPlans = reconciled;
        }
        nextPlans = upgradeStarterScenePlanIfStale(nextPlans, BUILT_IN_STUDIO_ROOM_PRESETS[0]);
        setScenePlans(nextPlans.slice(0, 30));
        setActiveScenePlanId((curr) =>
          nextPlans.some((p) => p.id === curr) ? curr : (nextPlans[0]?.id ?? '')
        );
      },
      onBrandProfiles: (cloudBrands) => {
        let nextBrands: BrandProfile[];
        if (!initialDone.brandProfiles) {
          initialDone.brandProfiles = true;
          const { merged, toUpload } = mergeInitialSyncCollection(
            aiBoardBrandsRef.current,
            cloudBrands.map(migrateLegacyBrandProfile),
            {
              shouldUploadLocal: (b) =>
                b.id !== DEFAULT_OTTERCREW_BRAND_ID &&
                unsyncedLocalIdsRef.current.brandProfiles.has(b.id),
              preserveOrder: true,
              unsyncedLocalIds: unsyncedLocalIdsRef.current.brandProfiles,
            }
          );
          pruneSettledUnsyncedIds('brandProfiles', toUpload.map((x) => x.id));
          for (const localBrand of toUpload) {
            trackCloudWrite(
              'brandProfiles',
              localBrand.id,
              saveBrandProfileToCloud(uid, localBrand),
              'Failed to sync brand profile to cloud.'
            );
          }
          nextBrands = merged;
        } else {
          nextBrands = reconcileLiveCloudSnapshot(
            aiBoardBrandsRef.current,
            cloudBrands.map(migrateLegacyBrandProfile),
            pendingUploadsRef.current.brandProfiles,
            { preserveOrder: true, unsyncedLocalIds: unsyncedLocalIdsRef.current.brandProfiles }
          );
        }
        setAiBoardBrands(nextBrands.map(migrateLegacyBrandProfile));
        setActiveAiBrandId((curr) =>
          nextBrands.some((b) => b.id === curr) ? curr : (nextBrands[0]?.id ?? '')
        );
      },
      onAiBoards: (cloudBoards) => {
        let nextBoards: AiBoard[];
        if (!initialDone.aiBoards) {
          initialDone.aiBoards = true;
          const { merged, toUpload } = mergeInitialSyncCollection(
            aiBoardsRef.current,
            cloudBoards.map(migrateLegacyAiBoard),
            {
              shouldUploadLocal: (b) =>
                b.id !== 'board-ottercrew-starter' &&
                unsyncedLocalIdsRef.current.aiBoards.has(b.id),
              unsyncedLocalIds: unsyncedLocalIdsRef.current.aiBoards,
            }
          );
          pruneSettledUnsyncedIds('aiBoards', toUpload.map((x) => x.id));
          for (const localBoard of toUpload) {
            trackCloudWrite(
              'aiBoards',
              localBoard.id,
              saveAiBoardToCloud(uid, localBoard),
              'Failed to sync YouTuMax Agent to cloud.'
            );
          }
          nextBoards = merged;
        } else {
          nextBoards = reconcileLiveCloudSnapshot(
            aiBoardsRef.current,
            cloudBoards.map(migrateLegacyAiBoard),
            pendingUploadsRef.current.aiBoards,
            { unsyncedLocalIds: unsyncedLocalIdsRef.current.aiBoards }
          );
        }
        setAiBoards(nextBoards.slice(0, 30).map(migrateLegacyAiBoard));
        setActiveAiBoardId((curr) =>
          nextBoards.some((b) => b.id === curr) ? curr : (nextBoards[0]?.id ?? '')
        );
      },
      onVaultItems: (cloudVault) => {
        let nextVault: VaultItem[];
        if (!initialDone.vaultItems) {
          initialDone.vaultItems = true;
          const { merged, toUpload } = mergeInitialSyncCollection(
            aiBoardVaultRef.current,
            cloudVault.map(migrateLegacyVaultItem),
            {
              shouldUploadLocal: (v) =>
                !v.id.startsWith('vault-starter-') &&
                !v.id.startsWith('vault-otter-') &&
                unsyncedLocalIdsRef.current.vaultItems.has(v.id),
              unsyncedLocalIds: unsyncedLocalIdsRef.current.vaultItems,
            }
          );
          pruneSettledUnsyncedIds('vaultItems', toUpload.map((x) => x.id));
          for (const localVault of toUpload) {
            trackCloudWrite(
              'vaultItems',
              localVault.id,
              saveVaultItemToCloud(uid, localVault),
              'Failed to sync swipe vault item to cloud.'
            );
          }
          nextVault = merged;
        } else {
          nextVault = reconcileLiveCloudSnapshot(
            aiBoardVaultRef.current,
            cloudVault.map(migrateLegacyVaultItem),
            pendingUploadsRef.current.vaultItems,
            { unsyncedLocalIds: unsyncedLocalIdsRef.current.vaultItems }
          );
        }
        setAiBoardVault(nextVault.slice(0, 120).map(migrateLegacyVaultItem));
      },
      onWorkspaceSettings: (cloudSettings) => {
        if (!initialDone.settings) {
          initialDone.settings = true;
          workspaceSyncReadyRef.current = true;
          setStudioSyncHydrating(false);
          if (!cloudSettings) {
            if (unsyncedLocalIdsRef.current.settings.has('workspace')) {
              persistWorkspaceDebounced(undefined, true);
            }
            return;
          }
          const localWorkspaceTs = loadJson<string>(STORAGE_KEYS.workspaceUpdatedAt, '');
          const localSettingsNewer =
            unsyncedLocalIdsRef.current.settings.has('workspace') ||
            (Boolean(localWorkspaceTs) &&
              Boolean(cloudSettings.updatedAt) &&
              Date.parse(localWorkspaceTs) - Date.parse(cloudSettings.updatedAt) > 2000);
          if (localSettingsNewer) {
            persistWorkspaceDebounced(undefined, true);
            return;
          }
          if (unsyncedLocalIdsRef.current.settings.has('workspace')) {
            unsyncedLocalIdsRef.current.settings.delete('workspace');
            syncPendingQueueToStorage();
          }
          setProductionSettings(cloudSettings.productionSettings);
          const resolvedInitialLevel = resolveCloudReasoningLevel(
            reasoningLevelRef.current,
            cloudSettings.reasoningLevel,
            cloudSettings.ultraEcoMode
          );
          reasoningLevelRef.current = resolvedInitialLevel;
          ultraEcoModeRef.current = resolvedInitialLevel === 'LOW';
          setReasoningLevel(persistReasoningLevel(resolvedInitialLevel));
          setBrowserAlertsEnabled(cloudSettings.browserAlertsEnabled);
          setAutoDocSyncEnabled(Boolean(cloudSettings.autoDocSyncEnabled));
          setAutoImageSyncEnabled(cloudSettings.autoImageSyncEnabled !== false);
          if (cloudSettings.activeStyleId) {
            setActiveStyleId(cloudSettings.activeStyleId);
          }
          if (cloudSettings.activeScriptId && !userSelectedScriptRef.current) {
            const matchedInLoaded = savedScriptsRef.current.some(
              (s) => s.id === cloudSettings.activeScriptId
            );
            if (!matchedInLoaded) {
              pendingCloudActiveScriptIdRef.current = cloudSettings.activeScriptId;
            }
            const safeInitialId = pickSafeActiveScriptId(
              savedScriptsRef.current,
              cloudSettings.activeScriptId,
              { preferNonArchived: true }
            );
            if (safeInitialId) {
              activeScriptIdRef.current = safeInitialId;
              setActiveScriptId(safeInitialId);
            }
          }
          if (cloudSettings.activeCarouselDeckId) {
            setActiveCarouselDeckId(cloudSettings.activeCarouselDeckId);
          }
          if (cloudSettings.uiLanguage && !uiLanguageUserChangedRef.current) {
            const hydratedLang = normalizeUiLanguage(cloudSettings.uiLanguage);
            if (hydratedLang !== uiLanguageRef.current) {
              uiLanguageRef.current = hydratedLang;
              setAppUiLanguage(hydratedLang);
            }
          }
          // Merge export history (keep cloud + any unsynced local exports)
          const mergedExports = [...cloudSettings.exportHistory];
          const seenDocIds = new Set(mergedExports.map((e) => e.documentId));
          let localExportsAdded = false;
          for (const localExp of exportHistoryRef.current) {
            if (!seenDocIds.has(localExp.documentId)) {
              mergedExports.push(localExp);
              seenDocIds.add(localExp.documentId);
              localExportsAdded = true;
            }
          }
          const finalExports = mergedExports.slice(0, 15);
          setExportHistory(finalExports);
          // Merge local + cloud carousel favorites so offline stars are never lost
          const cloudFavs = sanitizeCarouselFavorites(cloudSettings.carouselFavorites);
          const mergedFavs = mergeCarouselFavorites(carouselFavoritesRef.current, cloudFavs);
          const localFavsAdded =
            mergedFavs.fonts.length !== cloudFavs.fonts.length ||
            mergedFavs.colorCombos.length !== cloudFavs.colorCombos.length ||
            mergedFavs.stylePresets.length !== cloudFavs.stylePresets.length;
          carouselFavoritesRef.current = mergedFavs;
          setCarouselFavorites(mergedFavs);
          // Pick whichever lastActivity is newer
          const localLast = lastActivityRef.current;
          const cloudLast = cloudSettings.lastActivity;
          let finalLast = cloudLast ?? localLast;
          if (localLast && cloudLast) {
            finalLast = localLast.updatedAt > cloudLast.updatedAt ? localLast : cloudLast;
          }
          setLastActivity(finalLast ?? null);
          const cloudPulse = cloudSettings.instagramPulse
            ? sanitizeInstagramPulseForCloud(cloudSettings.instagramPulse)
            : null;
          if (cloudSettings.creatorProfiles?.profiles?.length) {
            const localCols = creatorProfilesRef.current;
            const cloudCols = hydrateProfileCollection(cloudSettings.creatorProfiles);
            const cloudTs = Date.parse(cloudCols.updatedAt || '');
            const localTs = Date.parse(localCols.updatedAt || '');
            const shouldAdoptCloudCols =
              cloudCols.profiles.length > localCols.profiles.length ||
              cloudCols.activeProfileId !== localCols.activeProfileId ||
              (!Number.isNaN(cloudTs) && (Number.isNaN(localTs) || cloudTs >= localTs));
            if (shouldAdoptCloudCols) {
              creatorProfilesRef.current = cloudCols;
              setCreatorProfiles(cloudCols);
              saveProfileCollectionToStorage(cloudCols, undefined, uid);
              const activeRec = getActiveCreatorProfile(cloudCols);
              if (activeRec) {
                setActiveStorageScope(uid, activeRec.id);
                switchLinkedAssetsScope(uid, activeRec.id);
                const scopedMem =
                  activeRec.creatorMemory ||
                  loadStoredCreatorMemory(uid, activeRec.id) ||
                  createEmptyCreatorMemoryStore();
                creatorMemoryRef.current = scopedMem;
                setCreatorMemory(scopedMem);
                setActiveCreatorMemory(scopedMem);
                const scopedVoice =
                  activeRec.voiceDna ?? loadStoredVoiceDna(uid, activeRec.id) ?? null;
                setVoiceDna(scopedVoice);
                setActiveVoiceDna(scopedVoice);
                if (activeRec.activeStyleId) {
                  setActiveStyleId(activeRec.activeStyleId);
                }
                const savedBrainstorm = getScopedJson<BrainstormSession | null>(
                  buildProfileStorageKey(uid, activeRec.id, 'brainstorm_session'),
                  null
                );
                if (savedBrainstorm) {
                  setCurrentSession(savedBrainstorm);
                } else {
                  setCurrentSession(createInitialSession(activeRec.niche || ''));
                }
              }
            }
          }
          if (cloudPulse?.latestSnapshot) {
            setIgPulseState((prev) => {
              const prevSnap = prev.latestSnapshot;
              const cloudSnap = cloudPulse.latestSnapshot!;
              const prevTs = prevSnap?.syncedAt ? Date.parse(prevSnap.syncedAt) : 0;
              const cloudTs = cloudSnap.syncedAt ? Date.parse(cloudSnap.syncedAt) : 0;
              const shouldAdoptCloud =
                !prevSnap ||
                cloudTs > prevTs ||
                (prevSnap.recentPosts.length === 0 && cloudSnap.recentPosts.length > 0);
              if (!shouldAdoptCloud) return prev;
              const merged = {
                ...cloudPulse,
                instagramUrlOrHandle:
                  cloudPulse.instagramUrlOrHandle ||
                  prev.instagramUrlOrHandle ||
                  cloudSnap.profileUrl,
                manualVerifiedViews: {
                  ...(cloudPulse.manualVerifiedViews || {}),
                  ...(prev.manualVerifiedViews || {}),
                },
              };
              return cloudReelContextsRef.current.length > 0
                ? mergeCloudReelContextsIntoPulseState(merged, cloudReelContextsRef.current)
                : merged;
            });
          }
          if (
            localExportsAdded ||
            localFavsAdded ||
            (localLast && (!cloudLast || localLast.updatedAt > cloudLast.updatedAt))
          ) {
            persistWorkspaceDebounced(
              {
                productionSettings: cloudSettings.productionSettings,
                activeStyleId: cloudSettings.activeStyleId || activeStyleIdRef.current,
                activeScriptId: activeScriptIdRef.current,
                activeCarouselDeckId:
                  cloudSettings.activeCarouselDeckId || activeCarouselDeckIdRef.current,
                ultraEcoMode: resolvedInitialLevel === 'LOW',
                reasoningLevel: resolvedInitialLevel,
                browserAlertsEnabled: cloudSettings.browserAlertsEnabled,
                autoDocSyncEnabled: Boolean(cloudSettings.autoDocSyncEnabled),
                autoImageSyncEnabled: cloudSettings.autoImageSyncEnabled !== false,
                carouselFavorites: mergedFavs,
                lastActivity: finalLast ?? null,
                exportHistory: finalExports,
              },
              true
            );
          }
          return;
        }

        // On live cloud workspace updates, NEVER overwrite activeScriptId / activeCarouselDeckId / activeStyleId:
        // local UI navigation selection must never snap back from a stale in-flight workspace echo!
        if (
          cloudSettings &&
          !workspaceSaveTimerRef.current &&
          !pendingUploadsRef.current.settings.has('workspace') &&
          !unsyncedLocalIdsRef.current.settings.has('workspace')
        ) {
          setProductionSettings(cloudSettings.productionSettings);
          const resolvedLiveLevel = resolveCloudReasoningLevel(
            reasoningLevelRef.current,
            cloudSettings.reasoningLevel,
            cloudSettings.ultraEcoMode
          );
          reasoningLevelRef.current = resolvedLiveLevel;
          ultraEcoModeRef.current = resolvedLiveLevel === 'LOW';
          setReasoningLevel(persistReasoningLevel(resolvedLiveLevel));
          setBrowserAlertsEnabled(cloudSettings.browserAlertsEnabled);
          setAutoDocSyncEnabled(Boolean(cloudSettings.autoDocSyncEnabled));
          setAutoImageSyncEnabled(cloudSettings.autoImageSyncEnabled !== false);
          if (cloudSettings.carouselFavorites) {
            const safeCloudFavs = sanitizeCarouselFavorites(cloudSettings.carouselFavorites);
            carouselFavoritesRef.current = safeCloudFavs;
            setCarouselFavorites(safeCloudFavs);
          }
          if (cloudSettings.exportHistory.length > 0) {
            setExportHistory(cloudSettings.exportHistory);
          }
          if (cloudSettings.lastActivity) {
            setLastActivity(cloudSettings.lastActivity);
          }
          if (cloudSettings.creatorProfiles?.profiles?.length) {
            const cloudCols = hydrateProfileCollection(cloudSettings.creatorProfiles);
            const cloudTs = Date.parse(cloudCols.updatedAt || '');
            const localTs = Date.parse(creatorProfilesRef.current.updatedAt || '');
            if (!Number.isNaN(cloudTs) && (Number.isNaN(localTs) || cloudTs > localTs)) {
              creatorProfilesRef.current = cloudCols;
              setCreatorProfiles(cloudCols);
              saveProfileCollectionToStorage(cloudCols);
            }
          }
        }
      },
      onCarouselPhotos: (cloudPhotos) => {
        const nextMap = new Map<string, CarouselPhotoCloudRecord>();
        const idSet = new Set<string>();
        for (const p of cloudPhotos) {
          nextMap.set(p.photoId, p);
          idSet.add(p.photoId);
        }
        cloudPhotosRef.current = nextMap;
        setCloudPhotoIds(idSet);

        if (autoImageSyncEnabledRef.current && cloudPhotos.length > 0) {
          void (async () => {
            let hydratedAny = false;
            for (const photo of cloudPhotos) {
              try {
                const exists = await hasCarouselPhotoBlob(photo.photoId);
                if (!exists) {
                  const blob = dataUrlToBlob(photo.dataUrl);
                  await saveCarouselPhotoBlob(photo.photoId, blob);
                  hydratedAny = true;
                }
              } catch {
                // ignore malformed cloud blob
              }
            }
            if (hydratedAny) {
              const keys = await listLocalCarouselPhotoIds();
              setLocalPhotoIds(new Set(keys));
              setPhotoSyncVersion((v) => v + 1);
            }
          })();
        }
      },
      onCreatorProfile: (cloudProfile) => {
        hydratedProfileUidRef.current = uid;
        setCloudProfileHydrated(true);
        const activeIdentity = getActiveCalibrationIdentity(currentUser, false);
        const localProfile = loadCalibrationRecordFromStorage(activeIdentity)?.profile || null;
        const rawCloudPos = [
          (cloudProfile as { brandIdentity?: { positioning?: string } } | null | undefined)
            ?.brandIdentity?.positioning || '',
          cloudProfile?.aiContext?.positioningStatement || '',
        ].join(' ');
        const hadLegacyCreatorPlaceholder =
          /(?:^|[^\w])@creator\b/i.test(rawCloudPos) ||
          /\.\s+get\s+clear\s+results\b/i.test(rawCloudPos);
        const cleanCloud = cloudProfile ? sanitizeCreatorProfilePayload(cloudProfile) : null;
        const merged = mergeCalibrationProfiles(localProfile, cleanCloud);
        if (merged) {
          const stamped = sanitizeCreatorProfilePayload({
            ...merged,
            userUid: currentUser.uid,
            calibratedByUid: currentUser.uid,
            calibratedByEmail: merged.calibratedByEmail || currentUser.email || undefined,
            calibratedByName: merged.calibratedByName || currentUser.displayName || undefined,
          });
          setCreatorProfile(stamped);
          saveCalibrationRecordToStorage(activeIdentity, stamped);
          const curProfiles = creatorProfilesRef.current;
          const p0 = curProfiles.profiles[0];
          if (
            curProfiles.profiles.length === 1 &&
            p0?.id === 'profile-primary' &&
            !p0.brandIdentity.positioning &&
            !p0.instagramHandle
          ) {
            const seeded = hydrateProfileCollection(null, {
              creatorProfile: stamped,
              activeBrand:
                aiBoardBrandsRef.current.find((b) => b.id === activeAiBrandId) ||
                aiBoardBrandsRef.current[0] ||
                null,
              cameraGear: productionSettingsRef.current.cameraGear,
            });
            creatorProfilesRef.current = seeded;
            setCreatorProfiles(seeded);
          }
          if (
            (hasResolvedOnboarding(stamped) &&
              (!cleanCloud ||
                (stamped.onboardingCompletedAt && !cleanCloud.onboardingCompletedAt))) ||
            hadLegacyCreatorPlaceholder
          ) {
            saveCreatorProfileToCloud(uid, stamped).catch(() => {});
          }
        } else if (
          !shouldPreserveInMemoryCreatorProfile(creatorProfileRef.current, null, currentUser.uid)
        ) {
          setCreatorProfile(null);
        }
      },
      onInstagramReelContexts: (records) => {
        cloudReelContextsRef.current = records;
        if (records.length > 0) {
          setIgPulseState((prev) => mergeCloudReelContextsIntoPulseState(prev, records));
        }
      },
      onError: (err) => {
        hydratedProfileUidRef.current = uid;
        setCloudProfileHydrated(true);
        setStudioSyncHydrating(false);
        if (isUnauthorizedCloudSyncError(err)) {
          return;
        }
        setCloudError(err.message);
      },
    });

    return () => {
      window.clearTimeout(hydrationFallbackTimer);
      unsub();
    };
  }, [syncedUid, emailVerifiedTick, cloudSyncRetryTick]);

  // Refresh known local IndexedDB photo IDs
  const refreshLocalPhotoIds = async () => {
    const keys = await listLocalCarouselPhotoIds();
    setLocalPhotoIds(new Set(keys));
    return keys;
  };

  useEffect(() => {
    if (!canPersistWorkspaceLocallyRef.current) return;
    void refreshLocalPhotoIds();
  }, [carouselDecks, canProbeSystemHealth]);

  const imageSyncSummary = useMemo(
    () => computeImageSyncSummary(carouselDecks, cloudPhotoIds, localPhotoIds),
    [carouselDecks, cloudPhotoIds, localPhotoIds]
  );

  const handleCarouselPhotoUploaded = async (
    photoId: string,
    blob: Blob,
    fileName: string
  ) => {
    setLocalPhotoIds((prev) => new Set([...prev, photoId]));
    permanentlyFailedPhotoSyncIdsRef.current.delete(photoId);
    const currentUser = googleUserRef.current;
    if (
      !autoImageSyncEnabledRef.current ||
      !currentUser?.emailVerified ||
      isSigningOutRef.current ||
      revokedSessionGuardRef.current
    ) {
      return;
    }
    try {
      const compressed = await compressBlobForCloudSync(blob, 320_000, fileName);
      await saveCarouselPhotoToCloud(currentUser.uid, {
        photoId,
        fileName,
        mimeType: compressed.mimeType,
        width: compressed.width,
        height: compressed.height,
        byteSize: compressed.byteSize,
        dataUrl: compressed.dataUrl,
      });
      setCloudPhotoIds((prev) => new Set([...prev, photoId]));
    } catch (err) {
      if (isUnauthorizedCloudSyncError(err) || revokedSessionGuardRef.current) {
        return;
      }
      const msg = err instanceof Error ? err.message : 'Failed to sync carousel photo to cloud.';
      if (
        msg.toLowerCase().includes('decode') ||
        msg.toLowerCase().includes('heic') ||
        msg.toLowerCase().includes('empty')
      ) {
        permanentlyFailedPhotoSyncIdsRef.current.add(photoId);
      }
      setCloudError(msg);
    }
  };

  const handleSyncImagesNow = async (manual = false) => {
    const currentUser = googleUserRef.current;
    if (
      !currentUser?.emailVerified ||
      isSyncingImages ||
      isSigningOutRef.current ||
      revokedSessionGuardRef.current
    ) {
      return;
    }
    if (manual) {
      permanentlyFailedPhotoSyncIdsRef.current.clear();
    }
    setIsSyncingImages(true);
    let firstSyncError: string | null = null;
    let syncedAnyCount = 0;
    try {
      const referencedIds = collectReferencedCarouselPhotoIds(carouselDecksRef.current);
      let hydratedAny = false;
      for (const photoId of referencedIds) {
        try {
          const existsLocally = await hasCarouselPhotoBlob(photoId);
          if (!existsLocally) {
            const cloudRecord = cloudPhotosRef.current.get(photoId);
            if (cloudRecord?.dataUrl) {
              const blob = dataUrlToBlob(cloudRecord.dataUrl);
              await saveCarouselPhotoBlob(photoId, blob);
              hydratedAny = true;
            }
            continue;
          }
          if (!cloudPhotosRef.current.has(photoId)) {
            if (!manual && permanentlyFailedPhotoSyncIdsRef.current.has(photoId)) {
              continue;
            }
            const localBlob = await loadCarouselPhotoBlob(photoId);
            if (localBlob) {
              const compressed = await compressBlobForCloudSync(localBlob, 320_000);
              await saveCarouselPhotoToCloud(currentUser.uid, {
                photoId,
                fileName: `${photoId}.webp`,
                mimeType: compressed.mimeType,
                width: compressed.width,
                height: compressed.height,
                byteSize: compressed.byteSize,
                dataUrl: compressed.dataUrl,
              });
              permanentlyFailedPhotoSyncIdsRef.current.delete(photoId);
              setCloudPhotoIds((prev) => new Set([...prev, photoId]));
              syncedAnyCount += 1;
            }
          }
        } catch (photoErr) {
          const msg =
            photoErr instanceof Error ? photoErr.message : 'Failed syncing carousel photo.';
          const isDecodeIssue =
            msg.toLowerCase().includes('decode') ||
            msg.toLowerCase().includes('heic') ||
            msg.toLowerCase().includes('empty');
          if (isDecodeIssue) {
            permanentlyFailedPhotoSyncIdsRef.current.add(photoId);
          }
          if (!firstSyncError) {
            firstSyncError = msg;
          }
        }
      }
      await refreshLocalPhotoIds();
      if (hydratedAny) {
        setPhotoSyncVersion((v) => v + 1);
      }
      if (firstSyncError) {
        if (manual || syncedAnyCount === 0) {
          setCloudError(firstSyncError);
        }
      } else {
        setCloudError((prev) =>
          prev &&
          (prev.toLowerCase().includes('decode photo') ||
            prev.toLowerCase().includes('heic') ||
            prev.toLowerCase().includes('carousel photo'))
            ? null
            : prev
        );
      }
    } catch (err) {
      if (isUnauthorizedCloudSyncError(err) || revokedSessionGuardRef.current) {
        return;
      }
      setCloudError(err instanceof Error ? err.message : 'Failed syncing carousel photos.');
    } finally {
      setIsSyncingImages(false);
    }
  };

  // Automatic backfill upload for referenced local photos not yet in cloud
  useEffect(() => {
    if (
      !autoImageSyncEnabled ||
      !syncedUid ||
      isSigningOutRef.current ||
      revokedSessionGuardRef.current
    ) {
      return;
    }
    if (imageSyncSummary.missingFromCloud === 0 && imageSyncSummary.missingLocally === 0) return;
    const timer = window.setTimeout(() => {
      void handleSyncImagesNow(false);
    }, 800);
    return () => window.clearTimeout(timer);
  }, [autoImageSyncEnabled, syncedUid, imageSyncSummary.missingFromCloud, imageSyncSummary.missingLocally]);

  // Granular compressed localStorage sync for scripts (minimizes memory & write churn on low-end mobile devices)
  const flushScriptsToLocalStorage = (scriptsToSync: ScriptBlueprint[]) => {
    if (!canPersistWorkspaceLocallyRef.current) return;
    const result = syncScriptsToStorage(
      window.localStorage,
      scriptsToSync,
      scriptStorageFingerprintsRef.current,
      scriptStorageOrderedIdsRef.current,
      currentUserIdRef.current || undefined
    );
    scriptStorageFingerprintsRef.current = result.fingerprints;
    scriptStorageOrderedIdsRef.current = scriptsToSync.map((s) => s.id);
  };

  useEffect(() => {
    if (!canPersistWorkspaceLocallyRef.current) return;
    const prevIds = scriptStorageOrderedIdsRef.current;
    const isStructuralChange =
      prevIds.length !== savedScripts.length ||
      prevIds.some((id, idx) => id !== savedScripts[idx]?.id);

    // Flush immediately when creating/deleting/reordering scripts; lightly debounce rapid keystrokes
    if (isStructuralChange) {
      flushScriptsToLocalStorage(savedScripts);
      return;
    }

    const timer = window.setTimeout(() => {
      flushScriptsToLocalStorage(savedScripts);
    }, 220);

    return () => {
      window.clearTimeout(timer);
    };
  }, [savedScripts]);

  // Guarantee any pending debounced script edit is flushed cleanly before tab close or mobile backgrounding
  useEffect(() => {
    const handleFlush = () => {
      if (!canPersistWorkspaceLocallyRef.current) return;
      flushScriptsToLocalStorage(savedScriptsRef.current);
    };
    const handleVisibilityChange = () => {
      if (document.visibilityState === 'hidden') {
        handleFlush();
      }
    };
    window.addEventListener('pagehide', handleFlush);
    window.addEventListener('beforeunload', handleFlush);
    document.addEventListener('visibilitychange', handleVisibilityChange);
    return () => {
      window.removeEventListener('pagehide', handleFlush);
      window.removeEventListener('beforeunload', handleFlush);
      document.removeEventListener('visibilitychange', handleVisibilityChange);
    };
  }, []);

  useEffect(() => {
    if (!canPersistWorkspaceLocallyRef.current) return;
    saveJsonScoped(STORAGE_KEYS.styles, styleProfiles);
  }, [styleProfiles]);

  useEffect(() => {
    if (!canPersistWorkspaceLocallyRef.current) return;
    saveJsonScoped(STORAGE_KEYS.activeStyle, activeStyleId);
  }, [activeStyleId]);

  useEffect(() => {
    if (!canPersistWorkspaceLocallyRef.current) return;
    saveJsonScoped(STORAGE_KEYS.brainstorms, brainstormHistory);
  }, [brainstormHistory]);

  useEffect(() => {
    if (!canPersistWorkspaceLocallyRef.current) return;
    saveJsonScoped(STORAGE_KEYS.exports, exportHistory);
  }, [exportHistory]);

  useEffect(() => {
    if (!canPersistWorkspaceLocallyRef.current) return;
    saveJsonScoped(STORAGE_KEYS.chats, chatThreads);
  }, [chatThreads]);

  useEffect(() => {
    if (!canPersistWorkspaceLocallyRef.current) return;
    const metadataOnly = musicTracks.map(({ audioDataUrl: _audio, ...rest }) => rest);
    saveJsonScoped(STORAGE_KEYS.tracks, metadataOnly);
  }, [musicTracks]);

  useEffect(() => {
    if (!canPersistWorkspaceLocallyRef.current) return;
    try {
      const extractedAll: Array<{ id: string; blueprintId: string; dataUrl: string }> = [];
      const strippedHistory = savedAnalyses.slice(0, 20).map((item) => {
        const { stripped, extracted } = stripVideoAnalysisThumbnailsForStorage(item);
        if (extracted.length > 0) extractedAll.push(...extracted);
        return stripped;
      });
      if (extractedAll.length > 0) {
        void saveBlueprintThumbnailsToDb(extractedAll);
      }
      saveJsonScoped(STORAGE_KEYS.videoAnalysesHistory, strippedHistory);
    } catch {
      // ignore storage quota errors
    }
  }, [savedAnalyses]);

  useEffect(() => {
    if (!canPersistWorkspaceLocallyRef.current) return;
    try {
      saveJsonScoped(STORAGE_KEYS.notes, ideaNotes.map(sanitizeIdeaNoteForStorage));
    } catch {
      // ignore storage quota errors
    }
  }, [ideaNotes]);

  useEffect(() => {
    if (!canPersistWorkspaceLocallyRef.current) return;
    try {
      saveJsonScoped(STORAGE_KEYS.calendarTasks, calendarTasks);
    } catch {
      // ignore storage quota errors
    }
  }, [calendarTasks]);

  useEffect(() => {
    if (!canPersistWorkspaceLocallyRef.current) return;
    try {
      saveJsonScoped(STORAGE_KEYS.browserAlerts, browserAlertsEnabled);
    } catch {
      // ignore
    }
  }, [browserAlertsEnabled]);

  const persistScriptDebounced = (script: ScriptBlueprint) => {
    if (!googleUser?.emailVerified) return;
    const existingTimer = scriptSaveTimersRef.current[script.id];
    if (existingTimer) window.clearTimeout(existingTimer);
    scriptSaveTimersRef.current[script.id] = window.setTimeout(() => {
      trackCloudWrite(
        'scripts',
        script.id,
        saveScriptToCloud(googleUser.uid, script),
        'Failed to save script to cloud.'
      );
    }, 600);
  };

  const buildReferenceSummary = () => {
    return buildReferenceSummaryWithBangers(effectiveVaultScripts);
  };

  const handleUpdateSession = (updated: BrainstormSession) => {
    setCurrentSession(updated);
    if (canPersistWorkspaceLocallyRef.current) {
      const scope = getActiveStorageScope();
      const uid = currentUserIdRef.current || scope.userId || 'local';
      const pid = creatorProfilesRef.current?.activeProfileId || scope.profileId || 'default';
      setScopedJson(buildProfileStorageKey(uid, pid, 'brainstorm_session'), updated);
    }
    if (updated.rawThought.trim() && (updated.questions.length > 0 || updated.ideas.length > 0)) {
      setBrainstormHistory((prev) => {
        const filtered = prev.filter((item) => item.id !== updated.id);
        return [updated, ...filtered].slice(0, 12);
      });
      if (googleUser?.emailVerified) {
        if (brainstormSaveTimerRef.current) {
          window.clearTimeout(brainstormSaveTimerRef.current);
        }
        brainstormSaveTimerRef.current = window.setTimeout(() => {
          trackCloudWrite(
            'brainstorms',
            updated.id,
            saveBrainstormToCloud(googleUser.uid, updated),
            'Failed to save brainstorm session to cloud.'
          );
        }, 700);
      }
    }
  };

  const draftScriptCore = async (params: {
    idea: BrainstormIdea;
    targetDurationSeconds: number;
    personalNotes: string;
    category: string;
    seriesTotal?: number;
    videoFormat?: string;
    editingStyle?: string;
    contentArchetype?: string;
  }) => {
    setDraftingIdeaId(params.idea.id);
    try {
      const nextDayNumber =
        params.idea.dayNumber ?? savedScripts.reduce((m, s) => Math.max(m, s.dayNumber), 30) + 1;
      const targetSeriesTotal = params.seriesTotal ?? productionSettings.seriesTotal;
      const effectiveTargetSeconds = resolvePitchTargetDurationSeconds({
        pitchTargetLength: params.idea.targetLength,
        selectedDurationSeconds: params.targetDurationSeconds,
        styleTargetSeconds: activeStyle.targetDurationSeconds,
        fallbackSeconds: 50,
      });

      const res = await aiFetch('/api/scripts/generate', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          topic: params.idea.title,
          subtitle: params.idea.subtitle,
          contrarianAngle: params.idea.contrarianAngle,
          visualHookConcept: params.idea.visualHookConcept,
          secretSauceTwist: params.idea.secretSauceTwist,
          whyOriginal: params.idea.whyOriginal,
          nextDayBridge: params.idea.nextDayBridge,
          pitchTargetLength: params.idea.targetLength,
          personalNotes: params.personalNotes,
          category: params.category,
          dayNumber: nextDayNumber,
          seriesTotal: targetSeriesTotal,
          seriesModeEnabled: productionSettings.seriesModeEnabled,
          targetDurationSeconds: effectiveTargetSeconds,
          styleDNA: activeStyle,
          referenceSummary: buildReferenceSummary(),
          performanceContext: performanceInsights.promptDigest || undefined,
          ecoMode: ultraEcoMode,
          speakingPaceWpm: activePersonalization.gearFormat.speakingPaceWpm,
          contentOutputLanguage: activePersonalization.identityVoice.contentOutputLanguage,
          tabooWords: activePersonalization.identityVoice.tabooWords,
          gearSummary: [
            activePersonalization.gearFormat.cameraBody,
            activePersonalization.gearFormat.primaryLens,
            activePersonalization.gearFormat.microphone,
          ]
            .filter(Boolean)
            .join(' · '),
          editingSoftware: activePersonalization.gearFormat.editingSoftware,
          defaultCta: getDefaultCtaItem(activePersonalization)?.text || undefined,
          ...(params.videoFormat && params.videoFormat !== 'auto'
            ? { videoFormat: params.videoFormat }
            : {}),
          ...(params.editingStyle && params.editingStyle !== 'auto'
            ? { editingStyle: params.editingStyle }
            : {}),
          ...(params.contentArchetype && params.contentArchetype !== 'auto'
            ? { contentArchetype: params.contentArchetype }
            : {}),
        }),
      });
      const data = await parseJsonResponse<Record<string, unknown>>(res);
      if (!res.ok) {
        const errCode = typeof data.code === 'string' && data.code ? `[${data.code}] ` : '';
        const errText =
          typeof data.error === 'string' && data.error.trim()
            ? data.error.trim()
            : 'Could not generate full script.';
        throw new Error(errText.startsWith(errCode) ? errText : `${errCode}${errText}`);
      }

      // Strict client-side completeness gate (never open/save a truncated 1-beat draft)
      const completeness = validateGeneratedScriptCompleteness(data, {
        targetDurationSeconds: effectiveTargetSeconds,
      });
      if (!completeness.ok) {
        throw new Error(completeness.summary);
      }

      const resolvedDurationSec = resolvePitchTargetDurationSeconds({
        pitchTargetLength:
          typeof data.targetDurationSeconds === 'number'
            ? data.targetDurationSeconds
            : typeof data.targetLength === 'string'
              ? data.targetLength
              : null,
        selectedDurationSeconds: effectiveTargetSeconds,
        fallbackSeconds: 50,
      });

      const now = new Date().toISOString();
      const rawTimeline = Array.isArray(data.timeline)
        ? (data.timeline as Array<Omit<ScriptBlueprint['timeline'][number], 'id'>>)
        : [];
      const normalizedHooks = normalizeSixTextHooks(data.textHooks);
      const newScript: ScriptBlueprint = {
        id: `gen-${Date.now()}`,
        dayNumber: typeof data.dayNumber === 'number' ? data.dayNumber : nextDayNumber,
        seriesTotal: typeof data.seriesTotal === 'number' ? data.seriesTotal : targetSeriesTotal,
        title: (typeof data.title === 'string' && data.title.trim()) || params.idea.title,
        subtitle: (typeof data.subtitle === 'string' && data.subtitle.trim()) || params.idea.subtitle,
        category: (typeof data.category === 'string' && data.category.trim()) || params.category,
        targetDurationSeconds: resolvedDurationSec,
        targetLength: `~${resolvedDurationSec} seconds`,
        goal: (typeof data.goal === 'string' && data.goal.trim()) || params.idea.contrarianAngle,
        studioSetup: (data.studioSetup as ScriptBlueprint['studioSetup']) || {
          framingAndLighting: activeStyle.defaultFraming,
          bRollNeeded: params.idea.visualHookConcept,
        },
        timeline: rawTimeline.map((b, i) => ({
          ...b,
          id: `b-${Date.now()}-${i}`,
        })),
        textHooks: normalizedHooks.map((h, i) => ({
          ...h,
          id: h.id || `hook-${Date.now()}-${i}`,
        })),
        caption: typeof data.caption === 'string' ? data.caption : '',
        source: 'generated',
        createdAt: now,
        updatedAt: now,
      };

      const nextScripts = [newScript, ...savedScriptsRef.current];
      savedScriptsRef.current = nextScripts;
      setSavedScripts(nextScripts);
      openCreatedArtifactDirectly({
        ...inferCreatedScriptArtifactKind(newScript),
        id: newScript.id,
      });
      if (typeof window !== 'undefined') {
        const prefersReducedMotion =
          typeof window.matchMedia === 'function' &&
          window.matchMedia('(prefers-reduced-motion: reduce)').matches;
        window.requestAnimationFrame(() => {
          window.scrollTo({ top: 0, behavior: prefersReducedMotion ? 'auto' : 'smooth' });
        });
      }
      if (googleUser?.emailVerified) {
        trackCloudWrite(
          'scripts',
          newScript.id,
          saveScriptToCloud(googleUser.uid, newScript),
          'Failed to save generated script to cloud.'
        );
      }
    } finally {
      setDraftingIdeaId(null);
    }
  };

  const handleDraftScriptFromIdea = async (idea: BrainstormIdea, session: BrainstormSession) => {
    const qaNotes = session.questions
      .filter((q) => q.answer.trim())
      .map((q) => `${q.question} -> ${q.answer.trim()}`)
      .join('\n');

    const resolvedTargetSeconds = resolvePitchTargetDurationSeconds({
      pitchTargetLength: idea.targetLength,
      selectedDurationSeconds: session.targetDurationSeconds,
      styleTargetSeconds: activeStyle.targetDurationSeconds,
      fallbackSeconds: 50,
    });

    await draftScriptCore({
      idea,
      targetDurationSeconds: resolvedTargetSeconds,
      personalNotes: `Raw creator thought: ${session.rawThought}\n${qaNotes}`,
      category: session.niche.split(',')[0]?.trim() || 'Custom Production',
      seriesTotal: session.seriesTotal,
      videoFormat: session.videoFormat,
      editingStyle: session.editingStyle,
      contentArchetype: session.contentArchetype,
    });
  };

  const handleDraftScriptFromAnalyzer = async (
    idea: BrainstormIdea,
    targetSeconds: number,
    sourceNotes: string
  ) => {
    const resolvedTargetSeconds = resolvePitchTargetDurationSeconds({
      pitchTargetLength: idea.targetLength,
      selectedDurationSeconds: targetSeconds,
      styleTargetSeconds: activeStyle.targetDurationSeconds,
      fallbackSeconds: 50,
    });
    await draftScriptCore({
      idea,
      targetDurationSeconds: resolvedTargetSeconds,
      personalNotes: sourceNotes,
      category: 'Adapted Viral Blueprint',
    });
  };

  const handleQuickGenerateScript = async (payload: {
    topic: string;
    personalNotes: string;
    dayNumber: number;
    seriesTotal: number;
    targetDurationSeconds: number;
    styleId?: string;
    videoFormat?: string;
    editingStyle?: string;
    contentArchetype?: string;
  }) => {
    setIsGeneratingQuick(true);
    try {
      const selectedStyle =
        (payload.styleId && styleProfiles.find((p) => p.id === payload.styleId)) || activeStyle;
      const effectiveTargetSeconds = resolvePitchTargetDurationSeconds({
        selectedDurationSeconds: payload.targetDurationSeconds,
        styleTargetSeconds: selectedStyle.targetDurationSeconds,
        fallbackSeconds: 50,
      });
      const res = await aiFetch('/api/scripts/generate', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          topic: payload.topic,
          personalNotes: payload.personalNotes,
          dayNumber: payload.dayNumber,
          seriesTotal: payload.seriesTotal,
          seriesModeEnabled: productionSettings.seriesModeEnabled,
          targetDurationSeconds: effectiveTargetSeconds,
          styleDNA: selectedStyle,
          referenceSummary: buildReferenceSummary(),
          performanceContext: performanceInsights.promptDigest || undefined,
          ecoMode: ultraEcoMode,
          speakingPaceWpm: activePersonalization.gearFormat.speakingPaceWpm,
          contentOutputLanguage: activePersonalization.identityVoice.contentOutputLanguage,
          tabooWords: activePersonalization.identityVoice.tabooWords,
          gearSummary: [
            activePersonalization.gearFormat.cameraBody,
            activePersonalization.gearFormat.primaryLens,
            activePersonalization.gearFormat.microphone,
          ]
            .filter(Boolean)
            .join(' · '),
          editingSoftware: activePersonalization.gearFormat.editingSoftware,
          defaultCta: getDefaultCtaItem(activePersonalization)?.text || undefined,
          ...(payload.videoFormat && payload.videoFormat !== 'auto'
            ? { videoFormat: payload.videoFormat }
            : {}),
          ...(payload.editingStyle && payload.editingStyle !== 'auto'
            ? { editingStyle: payload.editingStyle }
            : {}),
          ...(payload.contentArchetype && payload.contentArchetype !== 'auto'
            ? { contentArchetype: payload.contentArchetype }
            : {}),
        }),
      });
      const data = await parseJsonResponse<Record<string, unknown>>(res);
      if (!res.ok) {
        throw new Error(
          (typeof data.error === 'string' && data.error.trim()) || 'Failed to generate script.'
        );
      }

      const completeness = validateGeneratedScriptCompleteness(data, {
        targetDurationSeconds: effectiveTargetSeconds,
      });
      if (!completeness.ok) {
        throw new Error(completeness.summary);
      }

      const resolvedDurationSec = resolvePitchTargetDurationSeconds({
        pitchTargetLength:
          typeof data.targetDurationSeconds === 'number'
            ? data.targetDurationSeconds
            : typeof data.targetLength === 'string'
              ? data.targetLength
              : null,
        selectedDurationSeconds: effectiveTargetSeconds,
        fallbackSeconds: 50,
      });

      const now = new Date().toISOString();
      const rawTimeline = Array.isArray(data.timeline)
        ? (data.timeline as Array<Omit<ScriptBlueprint['timeline'][number], 'id'>>)
        : [];
      const normalizedHooks = normalizeSixTextHooks(data.textHooks);
      const newScript: ScriptBlueprint = {
        id: `quick-${Date.now()}`,
        dayNumber: typeof data.dayNumber === 'number' ? data.dayNumber : payload.dayNumber,
        seriesTotal: typeof data.seriesTotal === 'number' ? data.seriesTotal : payload.seriesTotal,
        title: (typeof data.title === 'string' && data.title.trim()) || payload.topic,
        subtitle: typeof data.subtitle === 'string' ? data.subtitle : '',
        category: (typeof data.category === 'string' && data.category.trim()) || 'Custom Production',
        targetDurationSeconds: resolvedDurationSec,
        targetLength: `~${resolvedDurationSec} seconds`,
        goal: typeof data.goal === 'string' ? data.goal : '',
        studioSetup: (data.studioSetup as ScriptBlueprint['studioSetup']) || {
          framingAndLighting: activeStyle.defaultFraming,
          bRollNeeded: '',
        },
        timeline: rawTimeline.map((b, i) => ({
          ...b,
          id: `qb-${Date.now()}-${i}`,
        })),
        textHooks: normalizedHooks.map((h, i) => ({
          ...h,
          id: h.id || `qhook-${Date.now()}-${i}`,
        })),
        caption: typeof data.caption === 'string' ? data.caption : '',
        source: 'generated',
        createdAt: now,
        updatedAt: now,
      };

      const nextScripts = [newScript, ...savedScriptsRef.current];
      savedScriptsRef.current = nextScripts;
      setSavedScripts(nextScripts);
      openCreatedArtifactDirectly({
        ...inferCreatedScriptArtifactKind(newScript),
        id: newScript.id,
      });
      if (googleUser?.emailVerified) {
        trackCloudWrite(
          'scripts',
          newScript.id,
          saveScriptToCloud(googleUser.uid, newScript),
          'Failed to save generated script to cloud.'
        );
      }
    } finally {
      setIsGeneratingQuick(false);
    }
  };

  const handleCreateBlankScript = () => {
    const maxDay = savedScripts.reduce((m, s) => Math.max(m, s.dayNumber), 30);
    const nextDay = productionSettings.seriesModeEnabled ? maxDay + 1 : 1;
    const gear = activePersonalization.gearFormat;
    const gearFramingParts = [
      gear.lightingStyle?.trim(),
      [gear.cameraBody?.trim(), gear.primaryLens?.trim()].filter(Boolean).join(' · '),
      gear.microphone?.trim() ? `Audio: ${gear.microphone.trim()}` : '',
    ].filter(Boolean);
    const personalizedFraming =
      gearFramingParts.length > 0 ? gearFramingParts.join(' | ') : activeStyle.defaultFraming;
    const blank = createBlankBlueprint(nextDay, 30, personalizedFraming, {
      seriesModeEnabled: productionSettings.seriesModeEnabled,
      targetDurationSeconds: gear.defaultRuntimeSec,
      productionFormat: mapGearFormatToProductionFormat(gear.primaryFormat),
    });
    const nextScripts = [blank, ...savedScriptsRef.current];
    savedScriptsRef.current = nextScripts;
    setSavedScripts(nextScripts);
    openCreatedArtifactDirectly({
      kind: 'script',
      id: blank.id,
    });
    if (googleUser?.emailVerified) {
      trackCloudWrite(
        'scripts',
        blank.id,
        saveScriptToCloud(googleUser.uid, blank),
        'Failed to save new script to cloud.'
      );
    }
  };

  const handleDuplicateScript = (sourceScript: ScriptBlueprint) => {
    const copySuffix = translateFromActiveLanguage('studio:scriptStudio.copySuffix') || ' (Copy)';
    const duplicated = cloneScriptBlueprintForDuplicate(sourceScript, copySuffix);
    const nextScripts = [duplicated, ...savedScriptsRef.current];
    savedScriptsRef.current = nextScripts;
    setSavedScripts(nextScripts);
    openCreatedArtifactDirectly({
      kind: 'script',
      id: duplicated.id,
    });
    if (googleUser?.emailVerified) {
      trackCloudWrite(
        'scripts',
        duplicated.id,
        saveScriptToCloud(googleUser.uid, duplicated),
        'Failed to save duplicated script to cloud.'
      );
    }
  };

  const handleCreateProjectForFormat = (
    formatId: VideoRadarFormatId,
    _options?: { shelfId?: StudioShelfId }
  ): ScriptBlueprint => {
    const maxDay = savedScriptsRef.current.reduce((m, s) => Math.max(m, s.dayNumber), 30);
    const nextDay = productionSettings.seriesModeEnabled ? maxDay + 1 : 1;
    const gear = activePersonalization.gearFormat;
    const gearFramingParts = [
      gear.lightingStyle?.trim(),
      [gear.cameraBody?.trim(), gear.primaryLens?.trim()].filter(Boolean).join(' · '),
      gear.microphone?.trim() ? `Audio: ${gear.microphone.trim()}` : '',
    ].filter(Boolean);
    const personalizedFraming =
      gearFramingParts.length > 0 ? gearFramingParts.join(' | ') : activeStyle.defaultFraming;
    const created = buildStarterProjectForFormat(formatId, {
      dayNumber: nextDay,
      seriesTotal: productionSettings.seriesTotal || 30,
      defaultFraming: personalizedFraming,
      targetDurationSeconds: gear.defaultRuntimeSec,
      seriesModeEnabled: productionSettings.seriesModeEnabled,
    });
    const nextScripts = [created, ...savedScriptsRef.current];
    savedScriptsRef.current = nextScripts;
    setSavedScripts(nextScripts);
    openCreatedArtifactDirectly({
      ...inferCreatedScriptArtifactKind(created),
      id: created.id,
    });
    if (googleUser?.emailVerified) {
      trackCloudWrite(
        'scripts',
        created.id,
        saveScriptToCloud(googleUser.uid, created),
        'Failed to save new project to cloud.'
      );
    }
    return created;
  };

  const handleUpdateScript = (updated: ScriptBlueprint) => {
    const previous = savedScriptsRef.current.find((s) => s.id === updated.id);
    let finalUpdated = updated;
    if (
      previous &&
      (!updated.productionStage ||
        updated.productionStage === 'idea' ||
        updated.productionStage === 'scripted')
    ) {
      const prevSpoken =
        previous.full_spoken_script ||
        (previous.timeline || []).map((b) => b.spokenScript || '').join('\n');
      const nextSpoken =
        updated.full_spoken_script ||
        (updated.timeline || []).map((b) => b.spokenScript || '').join('\n');
      if (
        prevSpoken !== nextSpoken &&
        (updated.editRevisionCount ?? previous.editRevisionCount ?? 0) ===
          (previous.editRevisionCount ?? 0)
      ) {
        finalUpdated = {
          ...updated,
          editRevisionCount: (previous.editRevisionCount ?? 0) + 1,
        };
      }
    }
    const nextScripts = savedScriptsRef.current.map((s) => (s.id === finalUpdated.id ? finalUpdated : s));
    savedScriptsRef.current = nextScripts;
    setSavedScripts(nextScripts);
    recordResumeActivity('studio', finalUpdated.title || `Day ${finalUpdated.dayNumber}`, 'Continue Script', finalUpdated.id);
    persistScriptDebounced(finalUpdated);

    // Rename cascade: propagate script title rename to linked Timeline/Calendar tasks & Storyboards
    if (previous && previous.title !== updated.title) {
      const renameCascade = reconcileScriptRenameCascade(
        updated.id,
        previous.title,
        updated.title,
        calendarTasksRef.current,
        productionBoardsRef.current
      );
      if (renameCascade.changedCalendarTasks.length > 0) {
        calendarTasksRef.current = renameCascade.calendarTasks;
        setCalendarTasks(renameCascade.calendarTasks);
        if (googleUserRef.current?.emailVerified) {
          for (const task of renameCascade.changedCalendarTasks) {
            trackCloudWrite(
              'calendarTasks',
              task.id,
              saveCalendarTaskToCloud(googleUserRef.current.uid, task),
              'Failed to sync renamed calendar task to cloud.'
            );
          }
        }
        emitEcosystemEvent('timeline:updated', {
          source: 'script-rename',
          scriptId: updated.id,
        });
      }
      if (renameCascade.changedProductionBoards.length > 0) {
        productionBoardsRef.current = renameCascade.productionBoards;
        setProductionBoards(renameCascade.productionBoards);
        for (const board of renameCascade.changedProductionBoards) {
          persistBoardDebounced(board);
        }
      }
      if (copilotContext?.kind === 'script' && copilotContext.id === updated.id) {
        setCopilotContext((curr) =>
          curr && curr.id === updated.id ? { ...curr, title: updated.title } : curr
        );
      }
    }

    // Bidirectional sync: propagate script title / spoken / visual / on-screen changes to any linked Storyboard
    const linkedBoards = productionBoardsRef.current.filter((b) => b.linkedScriptId === updated.id);
    if (linkedBoards.length > 0) {
      const updatedBoardMap = new Map<string, ProductionBoard>();
      for (const board of linkedBoards) {
        const synced = syncScriptChangesToStoryboard(updated, board);
        if (synced.changed) {
          updatedBoardMap.set(board.id, synced.board);
        }
      }
      if (updatedBoardMap.size > 0) {
        const nextBoards = productionBoardsRef.current.map((b) => updatedBoardMap.get(b.id) ?? b);
        productionBoardsRef.current = nextBoards;
        setProductionBoards(nextBoards);
        for (const syncedBoard of updatedBoardMap.values()) {
          persistBoardDebounced(syncedBoard);
        }
      }
    }
    emitEcosystemEvent('scripts:updated', {
      source: 'script-studio',
      scriptId: updated.id,
    });
  };

  const handleDeleteScript = (id: string) => {
    unsyncedLocalIdsRef.current.scripts.delete(id);
    syncPendingQueueToStorage();
    const nextScripts = savedScriptsRef.current.filter((s) => s.id !== id);
    savedScriptsRef.current = nextScripts;
    setSavedScripts(nextScripts);
    if (activeScriptIdRef.current === id) {
      const nextSafeId = pickSafeActiveScriptId(nextScripts, '', { preferNonArchived: true });
      handleSelectScript(nextSafeId);
    }
    if (docsSelectedScriptId === id) {
      setDocsSelectedScriptId(pickSafeActiveScriptId(nextScripts, '', { preferNonArchived: true }));
    }
    if (copilotContext?.kind === 'script' && copilotContext.id === id) {
      setCopilotContext(null);
    }
    if (filmingScriptId === id) {
      setFilmingScriptId(null);
    }
    unlinkAssetFromAgent('script', id);

    // Delete cascade: cleanly detach linkedScriptId from Timeline/Calendar tasks & Storyboards
    const deleteCascade = reconcileScriptDeleteCascade(
      id,
      calendarTasksRef.current,
      productionBoardsRef.current
    );
    if (deleteCascade.changedCalendarTasks.length > 0) {
      calendarTasksRef.current = deleteCascade.calendarTasks;
      setCalendarTasks(deleteCascade.calendarTasks);
      if (googleUserRef.current?.emailVerified) {
        for (const task of deleteCascade.changedCalendarTasks) {
          trackCloudWrite(
            'calendarTasks',
            task.id,
            saveCalendarTaskToCloud(googleUserRef.current.uid, task),
            'Failed to detach deleted script from calendar task.'
          );
        }
      }
      emitEcosystemEvent('timeline:updated', {
        source: 'script-delete',
        scriptId: id,
      });
    }
    if (deleteCascade.changedProductionBoards.length > 0) {
      productionBoardsRef.current = deleteCascade.productionBoards;
      setProductionBoards(deleteCascade.productionBoards);
      for (const board of deleteCascade.changedProductionBoards) {
        persistBoardDebounced(board);
      }
    }

    if (googleUser?.emailVerified) {
      deleteScriptFromCloud(googleUser.uid, id).catch((err) => {
        setCloudError(err instanceof Error ? err.message : 'Failed to delete script from cloud.');
      });
    }
    emitEcosystemEvent('scripts:updated', {
      source: 'script-delete',
      scriptId: id,
    });
  };

  const handleToggleArchiveScript = (scriptId: string, archived: boolean) => {
    const target = savedScriptsRef.current.find((s) => s.id === scriptId);
    if (!target) return;
    const updated = setScriptArchiveState(target, archived);
    const existingTimer = scriptSaveTimersRef.current[scriptId];
    if (existingTimer) {
      window.clearTimeout(existingTimer);
      delete scriptSaveTimersRef.current[scriptId];
    }
    const nextScripts = savedScriptsRef.current.map((s) => (s.id === scriptId ? updated : s));
    setSavedScripts(nextScripts);
    if (archived && activeScriptIdRef.current === scriptId) {
      const nextActiveId = pickNextVisibleScriptId(savedScriptsRef.current, scriptId, 'active');
      if (nextActiveId) {
        handleSelectScript(nextActiveId);
      }
    }
    if (googleUserRef.current?.emailVerified) {
      trackCloudWrite(
        'scripts',
        updated.id,
        saveScriptToCloud(googleUserRef.current.uid, updated),
        archived
          ? 'Failed to archive script in cloud.'
          : 'Failed to restore script in cloud.'
      );
    }
  };

  const handleCloneReferenceToStudio = (refScript: ScriptBlueprint) => {
    const maxDay = savedScripts.reduce((m, s) => Math.max(m, s.dayNumber), 30);
    const now = new Date().toISOString();
    const cloned: ScriptBlueprint = {
      ...refScript,
      id: `clone-${Date.now()}`,
      dayNumber: maxDay + 1,
      title: `${refScript.title} (Custom Adaptation)`,
      timeline: refScript.timeline.map((b, i) => ({ ...b, id: `cl-${Date.now()}-${i}` })),
      source: 'custom',
      createdAt: now,
      updatedAt: now,
    };
    const nextScripts = [cloned, ...savedScriptsRef.current];
    savedScriptsRef.current = nextScripts;
    setSavedScripts(nextScripts);
    openCreatedArtifactDirectly({
      ...inferCreatedScriptArtifactKind(cloned),
      id: cloned.id,
    });
    if (googleUser?.emailVerified) {
      trackCloudWrite(
        'scripts',
        cloned.id,
        saveScriptToCloud(googleUser.uid, cloned),
        'Failed to save cloned script to cloud.'
      );
    }
  };

  const handleBrainstormFromReference = (refScript: ScriptBlueprint) => {
    setCurrentSession({
      id: `session-${Date.now()}`,
      rawThought: `Build an original sequel or fresh contrarian spin-off inspired by Day ${refScript.dayNumber} (${refScript.title} — ${refScript.subtitle}).`,
      niche: refScript.category,
      targetDurationSeconds: 40,
      questions: [],
      ideas: [],
      updatedAt: new Date().toISOString(),
    });
    navigateTab('brainstorm');
  };

  const handleSendTextToBrainstorm = (rawThought: string, targetSeconds = 40) => {
    setCurrentSession({
      id: `session-${Date.now()}`,
      rawThought,
      niche: creatorProfile?.niche || 'Creator Growth & Short-Form Video',
      targetDurationSeconds: targetSeconds,
      questions: [],
      ideas: [],
      updatedAt: new Date().toISOString(),
    });
    navigateTab('brainstorm');
  };

  const handleGoogleSignIn = async (requireDocsScope = true) => {
    setAuthError(null);
    setAuthErrorMeta(null);
    setIsSigningIn(true);
    try {
      const outcome = await googleSignIn({ requireDocsScope });
      if (outcome.status === 'redirecting') {
        // Same-tab redirect is in flight; keep loading indicator until navigation completes.
        return;
      }
      setGoogleUser(outcome.user);
      setAccessToken(outcome.accessToken);
      setIsSigningIn(false);
      exitLandingPreviewToWorkspace();
    } catch (err) {
      if (requireDocsScope) {
        setAccessToken(null);
      }
      const flowErr = err instanceof GoogleAuthFlowError ? err : null;
      setAuthError(
        err instanceof Error ? err.message : 'Google sign-in was cancelled or blocked.'
      );
      setAuthErrorMeta({
        inIframeBlocked: Boolean(flowErr?.isPopupBlocked && flowErr?.inIframe),
        canOfferRedirect: flowErr ? !flowErr.inIframe : !isRunningInsideIframe(),
        oauthUrl: flowErr?.authUrl,
      });
      setIsSigningIn(false);
    }
  };

  const handleGoogleSignInRedirect = async (requireDocsScope = false) => {
    setAuthError(null);
    setAuthErrorMeta(null);
    setIsSigningIn(true);
    try {
      const outcome = await googleSignInWithRedirect({ requireDocsScope });
      if (outcome.status === 'redirecting') {
        return;
      }
      setIsSigningIn(false);
    } catch (err) {
      if (requireDocsScope) {
        setAccessToken(null);
      }
      const flowErr = err instanceof GoogleAuthFlowError ? err : null;
      setAuthError(
        err instanceof Error ? err.message : 'Google sign-in redirect could not be started.'
      );
      setAuthErrorMeta({
        inIframeBlocked: Boolean(flowErr?.isPopupBlocked && flowErr?.inIframe),
        canOfferRedirect: flowErr ? !flowErr.inIframe : !isRunningInsideIframe(),
        oauthUrl: flowErr?.authUrl,
      });
      setIsSigningIn(false);
    }
  };

  const handleEmailSignIn = async (email: string, password: string) => {
    setAuthError(null);
    const user = await signInWithEmail(email, password);
    setGoogleUser(user);
    setAccessToken(null);
    exitLandingPreviewToWorkspace();
  };

  const handleEmailRegister = async (
    name: string,
    email: string,
    password: string
  ): Promise<EmailRegisterOutcome | void> => {
    setAuthError(null);
    const { user, verificationSent, needsEmailConfirmation } = await registerWithEmail(
      name,
      email,
      password
    );
    if (needsEmailConfirmation || !user) {
      const message = `Account created! Check ${email} for your confirmation link, then sign in.`;
      setVerificationStatusMessage(message);
      return {
        needsEmailConfirmation: true,
        message,
      };
    }
    setGoogleUser(user);
    setAccessToken(null);
    if (verificationSent) {
      setVerificationStatusMessage(
        `We sent a verification link to ${email}. Click the link in your inbox, then tap "Refresh Verification" to unlock cloud sync.`
      );
    }
    exitLandingPreviewToWorkspace();
  };

  const handleResetPassword = async (email: string) => {
    await resetPassword(email);
  };

  const handleResendVerification = async () => {
    if (resendVerificationCooldownSec > 0) return;
    setVerificationStatusMessage(null);
    try {
      await resendVerificationEmail();
      setResendVerificationCooldownSec(60);
      setVerificationStatusMessage(
        'Verification email sent. Check your inbox and spam folder, then tap Refresh.'
      );
    } catch (err) {
      setVerificationStatusMessage(
        err instanceof Error ? err.message : 'Could not resend verification email.'
      );
    }
  };

  const handleRefreshVerification = async () => {
    setIsRefreshingVerification(true);
    setVerificationStatusMessage(null);
    try {
      const refreshed = await reloadCurrentUser();
      if (refreshed?.emailVerified) {
        setGoogleUser(refreshed);
        setEmailVerificationGateMessage(null);
        setEmailVerifiedTick((n) => n + 1);
      } else {
        setVerificationStatusMessage(
          'Email is not verified yet. Open the link we sent to your inbox first, then tap Refresh.'
        );
      }
    } catch (err) {
      setVerificationStatusMessage(
        err instanceof Error ? err.message : 'Could not refresh verification status.'
      );
    } finally {
      setIsRefreshingVerification(false);
    }
  };

  const resetWorkspaceToCleanStarter = ({
    clearLocalStorage = true,
    preserveCalibrationProfile = false,
    preserveLocation = false,
  }: {
    clearLocalStorage?: boolean;
    preserveCalibrationProfile?: boolean;
    preserveLocation?: boolean;
  } = {}) => {
    if (workspaceSaveTimerRef.current) {
      window.clearTimeout(workspaceSaveTimerRef.current);
      workspaceSaveTimerRef.current = null;
    }
    Object.values(aiBoardSaveTimersRef.current).forEach((timerId) => {
      window.clearTimeout(timerId);
    });
    aiBoardSaveTimersRef.current = {};
    (Object.keys(unsyncedLocalIdsRef.current) as SyncCollectionKey[]).forEach((collectionKey) => {
      unsyncedLocalIdsRef.current[collectionKey].clear();
    });
    permanentlyFailedPhotoSyncIdsRef.current.clear();
    copilotUndoSnapshotsRef.current.clear();
    resetEcosystemBusState();
    if (clearLocalStorage) {
      clearAllScriptStorage(window.localStorage);
      scriptStorageFingerprintsRef.current = {};
      scriptStorageOrderedIdsRef.current = [];
      purgeAllPrivateWorkspaceStorage({ preserveSupabaseAuth: true });
      syncPendingQueueToStorage();
    }
    savedScriptsRef.current = [];
    setSavedScripts([]);
    activeScriptIdRef.current = '';
    setActiveScriptId('');
    setDocsSelectedScriptId('');
    setStyleProfiles([...BUILT_IN_STYLE_PROFILES]);
    setActiveStyleId(DEFAULT_STYLE_DNA.id);
    setBrainstormHistory([]);
    setCurrentSession(createInitialSession(''));
    const freshThread = createInitialChatThread();
    setChatThreads([freshThread]);
    setActiveChatId(freshThread.id);
    setMusicTracks([]);
    setSavedAnalyses([]);
    setAnalyzerResult(null);
    setAnalyzerJob(null);
    setExportHistory([]);
    ideaNotesRef.current = [];
    setIdeaNotes([]);
    calendarTasksRef.current = [];
    setCalendarTasks([]);
    setQuickNoteOpen(false);
    carouselDecksRef.current = [];
    setCarouselDecks([]);
    setActiveCarouselDeckId('');
    setCarouselBlueprints([]);
    setFocusSprints([]);
    setScriptLearnings([]);
    setScriptAnalysisError(null);
    productionBoardsRef.current = [];
    setProductionBoards([]);
    setActiveBoardId('');
    setSceneLocations([BUILT_IN_STUDIO_ROOM_PRESETS[0]]);
    setActiveSceneLocationId(BUILT_IN_STUDIO_ROOM_PRESETS[0].id);
    setScenePlans([]);
    setActiveScenePlanId('');
    aiBoardBrandsRef.current = [];
    setAiBoardBrands([]);
    setActiveAiBrandId('');
    aiBoardsRef.current = [];
    setAiBoards([]);
    setActiveAiBoardId('');
    setAiBoardFolders([]);
    aiBoardVaultRef.current = [];
    setAiBoardVault([]);
    setAiStudioPosts([]);
    setAiCustomTemplates([]);
    setAiScoutedVideos([]);
    setAiCustomSkills(createStarterCustomSkills());
    setActiveAiSkillId(null);
    const emptyMemory = createEmptyCreatorMemoryStore();
    creatorMemoryRef.current = emptyMemory;
    setCreatorMemory(emptyMemory);
    setActiveCreatorMemory(emptyMemory);
    setVoiceDna(null);
    setActiveVoiceDna(null);
    setCopilotContext(null);
    setCopilotRecentActions([]);
    setIgPulseState(loadInstagramPulseState(''));
    setIgPulseError(null);
    igAutoSyncAttemptedRef.current = false;
    igHydratedBucketRef.current = null;
    setLastActivity(null);
    setFilmingScriptId(null);
    setRepurposeError(null);
    setAutoDocSyncEnabled(false);
    setAutoImageSyncEnabled(true);
    setPendingDocSyncConfirm(null);
    setDocSyncErrorMap({});
    cloudPhotosRef.current = new Map();
    setCloudPhotoIds(new Set());
    setExamplePackLoaded(false);
    if (!preserveCalibrationProfile) {
      creatorProfileRef.current = null;
      setCreatorProfile(null);
      setActiveCreatorAIContext(null);
      const cleanProfiles = hydrateProfileCollection(null);
      creatorProfilesRef.current = cleanProfiles;
      setCreatorProfiles(cleanProfiles);
    }
    setPersonalHelperName(DEFAULT_PERSONAL_HELPER_NAME);
    hydratedProfileUidRef.current = null;
    setCloudProfileHydrated(false);
    setOnboardingForceOpen(false);
    setProductTourOpen(false);
    if (!preserveLocation) {
      setActiveSection('discover');
      setActiveSubTabs({ ...DEFAULT_SUB_TABS });
      setActiveTab('videoradar');
    }
    setWorkspaceSessionEpoch((epoch) => epoch + 1);
  };

  // Save calibrated Creator Profile upon completing Onboarding without auto-seeding demo records.
  // Preserves ALL existing user scripts, boards, notes, carousels, and custom brands.
  // Awaits canonical Creator DNA hydration & cloud persistence BEFORE unmounting onboarding or navigating.
  const handleCompleteOnboarding = async (
    profile: CreatorProfile,
    options: {
      launchTour: boolean;
      alreadyConfirmedOnServer?: boolean;
      confirmedDna?: GuidedConfirmedDnaPayload;
    }
  ) => {
    const activeIdentity = getActiveCalibrationIdentity();
    const nowIso = new Date().toISOString();
    const stampedProfile = stampProfileWithIdentity(
      profile,
      activeIdentity,
      'completed',
      profile.onboardingCompletedAt || nowIso
    );

    const activeBrand =
      aiBoardBrands.find((b) => b.id === activeAiBrandId) || aiBoardBrands[0] || null;
    const hydrated = hydrateCreatorDnaFromOnboarding({
      onboardingProfile: stampedProfile,
      existingCollection: creatorProfilesRef.current,
      existingCreatorProfile: creatorProfileRef.current,
      activeBrand,
      personalHelperName,
      nowIso,
    });

    const cleanProfile = hydrated.creatorProfile;
    let patchedActiveRecord = hydrated.profileRecord;
    let nextProfilesCollection = hydrated.collection;

    if (options.confirmedDna) {
      const dna = options.confirmedDna;
      const cleanSecondary = Array.from(
        new Set(
          (dna.secondaryNiches || [])
            .map((n) => String(n || '').trim())
            .filter(
              (n) =>
                n.length > 0 &&
                n.toLowerCase() !== String(dna.primaryNiche || '').trim().toLowerCase()
            )
        )
      ).slice(0, 3);
      const cleanTaboo = Array.from(
        new Set((dna.tabooWords || []).map((w) => String(w || '').trim()).filter(Boolean))
      ).slice(0, 20);
      const cleanLanguage = String(dna.contentOutputLanguage || 'English').trim() || 'English';
      const cleanExtraNote = String(dna.extraNotes || '').trim();
      const existingMemory = patchedActiveRecord.creatorMemory;
      const existingActiveContext = existingMemory?.activeContext || [];
      const nextActiveContext =
        cleanExtraNote &&
        !existingActiveContext.some(
          (r) => String(r.text || '').trim().toLowerCase() === cleanExtraNote.toLowerCase()
        )
          ? [
              ...existingActiveContext,
              {
                id: `onboarding-rule-${Date.now()}`,
                category: 'activeContext' as const,
                memoryGroup: 'rules_preferences' as const,
                text: cleanExtraNote,
                source: 'user' as const,
                pinned: true,
                updatedAtIso: nowIso,
              },
            ]
          : existingActiveContext;
      const nextMemory: CreatorMemoryStore | null = cleanExtraNote
        ? {
            version: existingMemory?.version || 1,
            updatedAtIso: nowIso,
            provenPatterns: existingMemory?.provenPatterns || [],
            avoidList: existingMemory?.avoidList || [],
            activeContext: nextActiveContext,
          }
        : existingMemory;

      patchedActiveRecord = {
        ...patchedActiveRecord,
        niche: dna.primaryNiche || patchedActiveRecord.niche,
        secondaryNiches: cleanSecondary,
        nicheAllocationMode: dna.nicheAllocationMode === 'balanced' ? 'balanced' : 'weighted',
        instagramHandle: dna.instagramHandle || patchedActiveRecord.instagramHandle,
        brandIdentity: {
          ...patchedActiveRecord.brandIdentity,
          brandName: dna.brandSummary || patchedActiveRecord.brandIdentity.brandName,
          positioning: dna.brandSummary || patchedActiveRecord.brandIdentity.positioning,
          targetAudience: dna.targetAudience || patchedActiveRecord.brandIdentity.targetAudience,
          coreOffers: dna.businessModelAndOffer || patchedActiveRecord.brandIdentity.coreOffers,
          toneOfVoice: dna.voiceAndTone || patchedActiveRecord.brandIdentity.toneOfVoice,
        },
        creatorMemory: nextMemory,
        personalization: {
          ...patchedActiveRecord.personalization,
          identityVoice: {
            ...patchedActiveRecord.personalization.identityVoice,
            contentOutputLanguage: cleanLanguage,
            tabooWords:
              cleanTaboo.length > 0
                ? cleanTaboo
                : patchedActiveRecord.personalization.identityVoice.tabooWords,
          },
          gearFormat: {
            ...patchedActiveRecord.personalization.gearFormat,
            cameraBody:
              dna.gearFormat || patchedActiveRecord.personalization.gearFormat.cameraBody,
          },
        },
        updatedAt: nowIso,
      };

      nextProfilesCollection = {
        ...hydrated.collection,
        profiles: hydrated.collection.profiles.map((rec) =>
          rec.id === patchedActiveRecord.id ? patchedActiveRecord : rec
        ),
        updatedAt: nowIso,
      };

      if (nextMemory) {
        setCreatorMemory(nextMemory);
      }
    }

    // 1. Update in-memory refs + React state + Pass 1 scoped localStorage synchronously
    creatorProfileRef.current = cleanProfile;
    setCreatorProfile(cleanProfile);
    setActiveCreatorAIContext(cleanProfile.aiContext);
    saveCalibrationRecordToStorage(activeIdentity, cleanProfile);

    creatorProfilesRef.current = nextProfilesCollection;
    setCreatorProfiles(nextProfilesCollection);
    const activeUid = googleUserRef.current?.uid || syncedUid;
    if (canPersistWorkspaceLocallyRef.current) {
      saveProfileCollectionToStorage(nextProfilesCollection, undefined, activeUid || undefined);
    }

    // 2. Calibrate active Brainstorm session niche without auto-seeding demo scripts/boards/vault items
    setCurrentSession((prev) => ({
      ...prev,
      niche: cleanProfile.niche || cleanProfile.aiContext.nicheLabel || prev.niche,
      updatedAt: nowIso,
    }));

    // 3. Sync Instagram Pulse target URL if user entered an Instagram handle/URL
    setIgPulseError(null);
    if (cleanProfile.instagramUrl) {
      setIgPulseState((prev) => ({
        ...prev,
        instagramUrlOrHandle: cleanProfile.instagramUrl,
      }));
    }

    // 4. AWAIT critical cloud persistence BEFORE closing onboarding or navigating so zero writes abort on unmount
    const criticalSaves: Promise<unknown>[] = [];
    if (activeUid) {
      criticalSaves.push(
        saveCreatorProfileToCloud(activeUid, cleanProfile).catch((err) => {
          setCloudError(err instanceof Error ? err.message : 'Failed to save creator profile.');
        })
      );
    }
    criticalSaves.push(
      Promise.resolve(
        persistWorkspaceDebounced({ creatorProfiles: nextProfilesCollection }, true)
      ).catch(() => {})
    );
    await Promise.allSettled(criticalSaves);

    // 5. Route directly to VideoRadar pre-filtered to niche / preferred format (zero fake 7-day calendar scripts)
    setOnboardingForceOpen(false);
    setOnboardingAutoDetectMode(false);
    updateFirstVideoChecklist({ dnaMapped: true });
    const resolvedBridgeNiche =
      options.confirmedDna?.primaryNiche ||
      patchedActiveRecord?.niche ||
      cleanProfile.radarProfile?.nicheLabel ||
      cleanProfile.niche ||
      cleanProfile.aiContext?.nicheLabel ||
      'your niche';
    dnaBridgeLaunchTourRef.current = Boolean(options.launchTour);

    const postOnboardingDest = resolvePostOnboardingDestination({
      primaryNiche: resolvedBridgeNiche,
      preferredFormat: options.confirmedDna?.preferredFormat,
      detectedFormats: options.confirmedDna?.detectedFormats,
    });

    setOnboardingSevenDayBanner(null);
    if (postOnboardingDest.preferredFormat !== 'all') {
      setFocusedRadarFormatFilter(postOnboardingDest.preferredFormat);
    }
    setDnaBridgeNiche(resolvedBridgeNiche);
    navigateTab('videoradar');

    // 6. Decoupled background VideoRadar warm-up + 30-video Niche Auto-Learner AFTER navigation —
    // skipped when POST /api/onboarding/confirm-profile already launched them with confirmed language & niches.
    if (!options.alreadyConfirmedOnServer) {
      window.setTimeout(() => {
        void runRadarProfileAnalysisAndBootstrap(cleanProfile).catch(() => {});
        enqueueBackgroundNicheLearning(patchedActiveRecord, cleanProfile);
      }, 120);
    }
  };

  // Single structured Gemini onboarding analysis + non-blocking DB-first VideoRadar warm-up
  const runRadarProfileAnalysisAndBootstrap = async (
    targetProfile: CreatorProfile
  ): Promise<{
    nicheLabel: string;
    interestTags: string[];
    source: string;
    count: number;
    radarStatus: string;
  }> => {
    const activeProfileRec = getActiveCreatorProfile(creatorProfilesRef.current);
    const activeProfId = activeProfileRec?.id || creatorProfilesRef.current.activeProfileId || 'default';
    const activeSecondary = Array.isArray(activeProfileRec?.secondaryNiches)
      ? activeProfileRec.secondaryNiches.slice(0, 3)
      : [];
    const activeLanguage =
      activeProfileRec?.personalization?.identityVoice?.contentOutputLanguage || 'English';
    const primaryNicheInput =
      targetProfile.niche || targetProfile.aiContext?.nicheLabel || activeProfileRec?.niche || '';
    const audienceInput =
      targetProfile.brandVoiceStyle?.targetAudience ||
      targetProfile.brandIdentity?.targetAudience ||
      activeProfileRec?.brandIdentity?.targetAudience ||
      '';
    const sig = computeRadarNicheSignature({
      primaryNiche: primaryNicheInput,
      secondaryNiches: activeSecondary,
      targetAudience: audienceInput,
      language: activeLanguage,
    });
    const analyzePayload = {
      profileId: activeProfId,
      nicheSignature: sig,
      niche: targetProfile.niche || targetProfile.aiContext?.nicheLabel || '',
      niches: targetProfile.niches || [],
      customNiches: targetProfile.customNiches || [],
      occupationsSkills: targetProfile.occupationsSkills || [],
      businessModels: targetProfile.businessModels || [],
      brandVoices:
        targetProfile.brandVoices || targetProfile.brandVoiceStyle?.toneAttributes || [],
      speakingCadence: targetProfile.brandVoiceStyle?.speakingCadence || '',
      targetAudience: targetProfile.brandVoiceStyle?.targetAudience || '',
      coreOffer: targetProfile.brandVoiceStyle?.coreOffer || '',
      primaryGrowthObjective: targetProfile.primaryGrowthObjective || '',
      instagramHandle: targetProfile.instagramHandle || '',
      voiceDnaSummary:
        targetProfile.aiContext?.voiceDnaSummary ||
        [targetProfile.voiceDna?.toneAndEnergy, targetProfile.voiceDna?.pacingAndRhythm]
          .filter(Boolean)
          .join(' · ') ||
        '',
      writingSample: targetProfile.brandVoiceStyle?.writingSample || '',
      triggerBootstrap: false,
    };

    const analyzeRes = await aiFetch('/api/radar/analyze-profile', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(analyzePayload),
    });
    const analyzed = await analyzeRes.json().catch(() => ({}));
    if (!analyzeRes.ok) {
      throw new Error(analyzed.error || 'Could not analyze creator profile for VideoRadar.');
    }

    const nicheLabel = String(
      analyzed.niche_label || targetProfile.niche || targetProfile.aiContext?.nicheLabel || ''
    ).trim();
    const nicheKey = String(analyzed.niche_key || '').trim();
    const voiceSummary = String(analyzed.voice_summary || '').trim();
    const interestTags: string[] = Array.isArray(analyzed.interest_tags)
      ? analyzed.interest_tags.map((t: unknown) => String(t || '').trim()).filter(Boolean)
      : [];

    if (nicheLabel && nicheKey) {
      const merged = mergeRadarAnalysisSafely({
        currentProfile: creatorProfileRef.current || targetProfile,
        currentCollection: creatorProfilesRef.current,
        analyzed: {
          niche_label: nicheLabel,
          niche_key: nicheKey,
          voice_summary: voiceSummary,
          interest_tags: interestTags,
        },
      });
      const activeIdentity = getActiveCalibrationIdentity();
      creatorProfileRef.current = merged.creatorProfile;
      setCreatorProfile(merged.creatorProfile);
      saveCalibrationRecordToStorage(activeIdentity, merged.creatorProfile);

      const activeUid = googleUserRef.current?.uid || syncedUid;
      if (merged.collection) {
        creatorProfilesRef.current = merged.collection;
        setCreatorProfiles(merged.collection);
        if (canPersistWorkspaceLocallyRef.current) {
          saveProfileCollectionToStorage(merged.collection, undefined, activeUid || undefined);
        }
        persistWorkspaceDebounced({ creatorProfiles: merged.collection });
      }
      if (activeUid) {
        saveCreatorProfileToCloud(activeUid, merged.creatorProfile).catch(() => {});
      }
    }

    const bootstrapRes = await aiFetch('/api/radar/bootstrap', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        profileId: activeProfId,
        nicheSignature: sig,
        secondaryNiches: activeSecondary,
        targetAudience: audienceInput,
        language: activeLanguage,
        nicheKey,
        nicheLabel,
        interestTags,
        voiceSummary,
      }),
    });
    const bootstrapData = await bootstrapRes.json().catch(() => ({}));
    if (!bootstrapRes.ok) {
      throw new Error(bootstrapData.error || 'Could not warm up VideoRadar library.');
    }

    return {
      nicheLabel: String(bootstrapData.nicheLabel || nicheLabel),
      interestTags: Array.isArray(bootstrapData.interestTags)
        ? bootstrapData.interestTags
        : interestTags,
      source: String(bootstrapData.source || 'database'),
      count: typeof bootstrapData.count === 'number' ? bootstrapData.count : 0,
      radarStatus: String(bootstrapData.radarStatus || 'ready'),
    };
  };

  // Remember skipped calibration (who, when, and any partial info entered) so users aren't prompted repeatedly
  const handleSkipOnboarding = async (draftProfile: CreatorProfile) => {
    const activeIdentity = getActiveCalibrationIdentity();
    const nowIso = new Date().toISOString();
    const stamped = stampProfileWithIdentity(draftProfile, activeIdentity, 'skipped');
    const activeBrand =
      aiBoardBrands.find((b) => b.id === activeAiBrandId) || aiBoardBrands[0] || null;
    const hydrated = hydrateCreatorDnaFromOnboarding({
      onboardingProfile: stamped,
      existingCollection: creatorProfilesRef.current,
      existingCreatorProfile: creatorProfileRef.current,
      activeBrand,
      personalHelperName,
      nowIso,
    });
    const cleanProfile = hydrated.creatorProfile;
    const nextProfilesCollection = hydrated.collection;

    creatorProfileRef.current = cleanProfile;
    setCreatorProfile(cleanProfile);
    setActiveCreatorAIContext(cleanProfile.aiContext);
    saveCalibrationRecordToStorage(activeIdentity, cleanProfile);

    creatorProfilesRef.current = nextProfilesCollection;
    setCreatorProfiles(nextProfilesCollection);
    const activeUid = googleUserRef.current?.uid || syncedUid;
    if (canPersistWorkspaceLocallyRef.current) {
      saveProfileCollectionToStorage(nextProfilesCollection, undefined, activeUid || undefined);
    }

    const criticalSaves: Promise<unknown>[] = [];
    if (activeUid) {
      criticalSaves.push(saveCreatorProfileToCloud(activeUid, cleanProfile).catch(() => {}));
    }
    criticalSaves.push(
      Promise.resolve(
        persistWorkspaceDebounced({ creatorProfiles: nextProfilesCollection }, true)
      ).catch(() => {})
    );
    await Promise.allSettled(criticalSaves);

    setOnboardingForceOpen(false);
    setOnboardingAutoDetectMode(false);
    if (cleanProfile.instagramUrl) {
      setIgPulseState((prev) => ({
        ...prev,
        instagramUrlOrHandle: cleanProfile.instagramUrl,
      }));
    }

    navigateTab('videoradar');
  };

  // Returning users (whether calibrated or skipped) opening "Recalibrate / Complete Calibration" can cancel back
  const handleCancelRecalibrate = () => {
    if (onboardingForceOpen && hasResolvedOnboarding(creatorProfile)) {
      setOnboardingForceOpen(false);
      setOnboardingAutoDetectMode(false);
    }
  };

  const stampTourCompleted = () => {
    if (!creatorProfile) return;
    const activeIdentity = getActiveCalibrationIdentity();
    const updated = sanitizeCreatorProfilePayload({
      ...creatorProfile,
      tourCompletedAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
    });
    setCreatorProfile(updated);
    saveCalibrationRecordToStorage(activeIdentity, updated);
    const activeUid = googleUserRef.current?.uid || syncedUid;
    if (activeUid) {
      saveCreatorProfileToCloud(activeUid, updated).catch(() => {});
    }
  };

  const handleSkipProductTour = () => {
    setProductTourOpen(false);
    stampTourCompleted();
  };

  const handleFinishProductTour = (prefillHook: string) => {
    setProductTourOpen(false);
    stampTourCompleted();
    const cleanedHook = prefillHook.trim();
    if (cleanedHook) {
      setCurrentSession((prev) => ({
        ...prev,
        rawThought: cleanedHook,
        niche: creatorProfile?.niche || prev.niche,
        updatedAt: new Date().toISOString(),
      }));
    }
    navigateWorkspace('discover', 'videoradar');
  };

  const handleStartQuickAction = (action: RecommendedFirstAction) => {
    if (action.prefillThought) {
      setCurrentSession((prev) => ({
        ...prev,
        rawThought: action.prefillThought || prev.rawThought,
        niche: creatorProfile?.niche || prev.niche,
        updatedAt: new Date().toISOString(),
      }));
    }
    navigateTab(action.targetTab);
  };

  const handleNavigatePipelineStage = (stageTab: 'brainstorm' | 'studio' | 'aiboard' | 'home') => {
    navigateTab(stageTab);
  };

  const handleExitGuestMode = async (reason: 'manual' | 'expired' = 'manual') => {
    const token = guestTokenRef.current;
    guestTokenRef.current = null;
    setGuestSession(null);
    setGuestRemainingMs(null);
    setAuthError(null);
    setCloudError(null);
    setGuestNotice(
      reason === 'expired'
        ? 'Your 30-minute guest test session has ended. Sign in with Google to save your work permanently.'
        : null
    );
    resetWorkspaceToCleanStarter({ clearLocalStorage: true });
    try {
      window.sessionStorage.removeItem('youtumax_guest_active');
    } catch {
      // ignore storage errors
    }
    try {
      await fetch('/api/auth/guest/logout', {
        method: 'POST',
        credentials: 'include',
        headers: {
          'Content-Type': 'application/json',
          'X-Requested-With': 'fetch',
          ...(token ? { Authorization: `Bearer ${token}` } : {}),
        },
        body: '{}',
      });
    } catch {
      // ignore network error on cleanup
    }
  };

  const handleEnterGuestMode = async () => {
    setAuthError(null);
    setGuestNotice(null);
    setIsStartingGuest(true);
    try {
      const res = await fetch('/api/auth/guest', {
        method: 'POST',
        credentials: 'include',
        headers: {
          'Content-Type': 'application/json',
          'X-Requested-With': 'fetch',
        },
        body: '{}',
      });
      const data = (await res.json()) as {
        ok?: boolean;
        token?: string;
        expiresAtMs?: number;
        serverNowMs?: number;
        maxDurationMs?: number;
        error?: string;
      };
      if (!res.ok || !data.ok || typeof data.expiresAtMs !== 'number') {
        throw new Error(data.error || 'Could not start temporary guest session.');
      }
      const clientNow = Date.now();
      const remainingMs = getGuestRemainingMs(data.expiresAtMs, data.serverNowMs ?? clientNow);
      const localExpiresAtMs = clampGuestExpiry(clientNow, clientNow + remainingMs);
      guestTokenRef.current = typeof data.token === 'string' ? data.token : null;
      resetWorkspaceToCleanStarter({ clearLocalStorage: true });
      const rememberedGuest = restoreRememberedCalibrationForIdentity({ isGuest: true });
      if (rememberedGuest) {
        setCreatorProfile(rememberedGuest);
      }
      try {
        window.sessionStorage.setItem('youtumax_guest_active', '1');
      } catch {
        // ignore storage errors
      }
      setGuestSession({
        issuedAtMs: clientNow,
        expiresAtMs: localExpiresAtMs,
        maxDurationMs: GUEST_MAX_DURATION_MS,
      });
      setGuestRemainingMs(remainingMs);
      setGuestChecked(true);
    } catch (err) {
      setAuthError(
        err instanceof Error ? err.message : 'Unable to start 30-minute guest preview.'
      );
    } finally {
      setIsStartingGuest(false);
    }
  };

  // Enforce strict 30-minute guest countdown + automatic sandbox expiration
  useEffect(() => {
    if (!guestSession || googleUser) {
      setGuestRemainingMs(null);
      return;
    }

    let expiring = false;
    const syncTimer = () => {
      if (expiring) return;
      const nowMs = Date.now();
      if (isGuestSessionExpired(guestSession.expiresAtMs, nowMs)) {
        expiring = true;
        void handleExitGuestMode('expired');
        return;
      }
      setGuestRemainingMs(getGuestRemainingMs(guestSession.expiresAtMs, nowMs));
    };

    const verifyServerStatus = async () => {
      if (expiring) return;
      try {
        const token = guestTokenRef.current;
        const res = await fetch('/api/auth/guest/status', {
          credentials: 'include',
          headers: token ? { Authorization: `Bearer ${token}` } : undefined,
        });
        if (!res.ok) return;
        const data = (await res.json()) as {
          active?: boolean;
          expired?: boolean;
          expiresAtMs?: number;
          serverNowMs?: number;
        };
        if (!data.active && !expiring) {
          expiring = true;
          void handleExitGuestMode('expired');
        } else if (data.active && typeof data.expiresAtMs === 'number') {
          const clientNow = Date.now();
          const serverRem = getGuestRemainingMs(data.expiresAtMs, data.serverNowMs ?? clientNow);
          if (serverRem <= 0 && !expiring) {
            expiring = true;
            void handleExitGuestMode('expired');
          } else {
            setGuestRemainingMs(serverRem);
          }
        }
      } catch {
        // fallback to client monotonic cutoff when offline
      }
    };

    syncTimer();
    const tickInterval = window.setInterval(syncTimer, 1000);
    const serverInterval = window.setInterval(() => {
      void verifyServerStatus();
    }, 30_000);
    const handleVisibility = () => {
      if (typeof document !== 'undefined' && document.visibilityState === 'hidden') return;
      syncTimer();
      void verifyServerStatus();
    };
    window.addEventListener('focus', handleVisibility);
    document.addEventListener('visibilitychange', handleVisibility);

    return () => {
      window.clearInterval(tickInterval);
      window.clearInterval(serverInterval);
      window.removeEventListener('focus', handleVisibility);
      document.removeEventListener('visibilitychange', handleVisibility);
    };
  }, [guestSession, googleUser]);

  const handleGoogleSignOut = async (options?: { skipRemoteRevoke?: boolean }) => {
    if (isSigningOutRef.current) return;
    isSigningOutRef.current = true;
    // Immediately freeze all localStorage/IndexedDB persistence effects before mutating state
    canPersistWorkspaceLocallyRef.current = false;
    const outgoingUid = currentUserIdRef.current || googleUserRef.current?.uid || null;
    try {
      // Synchronously purge Supabase localStorage/sessionStorage auth keys, ALL scoped & legacy
      // private user storage keys (ytm:v3:*, cutline_*, youtumax_*, mr_*, sb-*), and IndexedDB FIRST
      // so an immediate reload or account switch never sees lingering Account A data.
      if (outgoingUid) {
        purgeUserScopedStorage(outgoingUid);
      }
      purgeAllPrivateWorkspaceStorage();
      clearActiveStorageScope();
      resetEcosystemBusState();
      purgeBrowserSupabaseAuthStorage();
      currentUserIdRef.current = null;
      currentUserEmailVerifiedRef.current = false;
      hydratedProfileUidRef.current = null;
      guestTokenRef.current = null;
      setGoogleUser(null);
      setAccessToken(null);
      setGuestSession(null);
      setGuestRemainingMs(null);
      setGuestNotice(null);
      setAuthError(null);
      setAuthErrorMeta(null);
      setCloudError(null);
      setVerificationStatusMessage(null);
      setIsSigningIn(false);
      // Clear any minimized Video Details sheet in memory on sign-out
      clearMinimizedVideoDetails();
      // Isolate local state so switching accounts on a shared phone/laptop never leaks previous drafts
      resetWorkspaceToCleanStarter({ clearLocalStorage: true });
      clearAllUserLocalStorageKeys();
      // Reset URL query params cleanly to `/`
      if (typeof window !== 'undefined' && typeof window.history?.replaceState === 'function') {
        try {
          window.history.replaceState(null, '', '/');
        } catch {
          // ignore sandbox history limits
        }
      }
      await purgeCarouselPhotoDb();
      await logout({ skipRemoteRevoke: Boolean(options?.skipRemoteRevoke) });
      // Final synchronous sweep after remote revoke in case any async callback touched storage
      purgeAllPrivateWorkspaceStorage();
      clearAllUserLocalStorageKeys();
    } finally {
      isSigningOutRef.current = false;
    }
  };

  useEffect(() => {
    registerCloudSyncUnauthorizedHandler(() => {
      if (revokedSessionGuardRef.current || isSigningOutRef.current) {
        return;
      }
      if (!currentUserIdRef.current && !googleUserRef.current) {
        return;
      }
      revokedSessionGuardRef.current = true;
      void handleGoogleSignOut({ skipRemoteRevoke: true });
    });
    return () => {
      registerCloudSyncUnauthorizedHandler(null);
    };
  }, []);

  const handleAnalyzeScriptPerformance = async (input: AnalyzeScriptPerformanceInput) => {
    setIsAnalyzingScriptPerformance(true);
    setScriptAnalysisError(null);
    try {
      const hasNumericMetrics =
        (typeof input.views === 'number' && input.views > 0) ||
        (typeof input.likes === 'number' && input.likes > 0) ||
        (typeof input.saves === 'number' && input.saves > 0) ||
        (typeof input.shares === 'number' && input.shares > 0) ||
        (typeof input.followersGained === 'number' && input.followersGained > 0);
      const isUntested =
        input.isHypothesisCheck === true ||
        input.outcome === 'untested' ||
        ((input.outcome === 'banger' || input.outcome === 'solid') && !hasNumericMetrics);
      const effectiveOutcome: PerformanceOutcome = isUntested ? 'untested' : input.outcome;

      const res = await aiFetch('/api/scripts/analyze-performance', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          ...(input.sourceScriptId ? { scriptId: input.sourceScriptId } : {}),
          title: input.title,
          scriptText: input.scriptText,
          outcome: effectiveOutcome,
          views: input.views,
          likes: input.likes,
          comments: (input as any).comments,
          saves: input.saves,
          shares: input.shares,
          followersGained: input.followersGained,
          retentionRatePercent: input.retentionRatePercent,
          creatorNotes: input.creatorNotes,
          isHypothesisCheck: isUntested,
          ecoMode: ultraEcoModeRef.current,
          ...(input.forceRefresh ? { forceRefresh: true } : {}),
        }),
      });
      const data = await parseJsonResponse<{
        verdictSummary?: string;
        whatWorked?: string[];
        whatDidNotWork?: string[];
        hookFormulaLearned?: string;
        pacingPatternLearned?: string;
        ctaAndSaveTrigger?: string;
        reusableRulesForAI?: string[];
        error?: string;
      }>(res);
      if (!res.ok) {
        throw new Error(data.error || 'Could not analyze script performance.');
      }

      const nowIso = new Date().toISOString();
      const existingForSource = input.sourceScriptId
        ? scriptLearningsRef.current.find((l) => l.sourceScriptId === input.sourceScriptId)
        : undefined;

      const learning: ScriptLearningInsight = {
        id: existingForSource?.id || `learn-${Date.now()}`,
        ...(input.sourceScriptId ? { sourceScriptId: input.sourceScriptId } : {}),
        title: input.title.trim().slice(0, 200) || 'Analyzed Script',
        outcome: effectiveOutcome,
        ...(typeof input.views === 'number' ? { views: input.views } : {}),
        ...(typeof input.likes === 'number' ? { likes: input.likes } : {}),
        ...(typeof input.saves === 'number' ? { saves: input.saves } : {}),
        ...(typeof input.shares === 'number' ? { shares: input.shares } : {}),
        ...(typeof input.followersGained === 'number'
          ? { followersGained: input.followersGained }
          : {}),
        ...(typeof input.retentionRatePercent === 'number'
          ? { retentionRatePercent: input.retentionRatePercent }
          : {}),
        verdictSummary: String(data.verdictSummary || '').trim(),
        whatWorked: Array.isArray(data.whatWorked)
          ? data.whatWorked.map(String).filter(Boolean).slice(0, 8)
          : [],
        whatDidNotWork: Array.isArray(data.whatDidNotWork)
          ? data.whatDidNotWork.map(String).filter(Boolean).slice(0, 8)
          : [],
        hookFormulaLearned: String(data.hookFormulaLearned || '').trim(),
        pacingPatternLearned: String(data.pacingPatternLearned || '').trim(),
        ctaAndSaveTrigger: String(data.ctaAndSaveTrigger || '').trim(),
        reusableRulesForAI: Array.isArray(data.reusableRulesForAI)
          ? data.reusableRulesForAI.map(String).filter(Boolean).slice(0, 8)
          : [],
        activeForAI: !isUntested,
        analyzedAt: nowIso,
        updatedAt: nowIso,
      };

      setScriptLearnings((prev) => [
        learning,
        ...prev.filter((item) => item.id !== learning.id),
      ].slice(0, 100));

      if (syncedUid && !isUntested) {
        trackCloudWrite(
          'scriptLearnings',
          learning.id,
          saveScriptLearningToCloud(syncedUid, learning),
          'Failed to save AI script learning to cloud.'
        );
      }
    } catch (err) {
      setScriptAnalysisError(
        err instanceof Error ? err.message : 'Script performance analysis failed.'
      );
    } finally {
      setIsAnalyzingScriptPerformance(false);
    }
  };

  const handleToggleScriptLearningActive = (learningId: string) => {
    const target = scriptLearningsRef.current.find((l) => l.id === learningId);
    if (!target) return;
    const hasMetrics =
      (typeof target.views === 'number' && target.views > 0) ||
      (typeof target.likes === 'number' && target.likes > 0) ||
      (typeof target.saves === 'number' && target.saves > 0) ||
      (typeof target.shares === 'number' && target.shares > 0) ||
      (typeof target.followersGained === 'number' && target.followersGained > 0);
    if (
      target.outcome === 'untested' ||
      ((target.outcome === 'banger' || target.outcome === 'solid') && !hasMetrics)
    ) {
      return;
    }
    const updated: ScriptLearningInsight = {
      ...target,
      activeForAI: target.activeForAI === false,
      updatedAt: new Date().toISOString(),
    };
    setScriptLearnings((prev) => prev.map((l) => (l.id === learningId ? updated : l)));
    if (syncedUid) {
      trackCloudWrite(
        'scriptLearnings',
        updated.id,
        saveScriptLearningToCloud(syncedUid, updated),
        'Failed to update AI script learning status in cloud.'
      );
    }
  };

  const handleDeleteScriptLearning = (learningId: string) => {
    setScriptLearnings((prev) => prev.filter((l) => l.id !== learningId));
    unsyncedLocalIdsRef.current.scriptLearnings.delete(learningId);
    syncPendingQueueToStorage();
    if (syncedUid) {
      deleteScriptLearningFromCloud(syncedUid, learningId).catch((err) => {
        setCloudError(err instanceof Error ? err.message : 'Failed to delete AI learning from cloud.');
      });
    }
  };

  const handleChangeReasoningLevel = (level: ReasoningLevel) => {
    const next = persistReasoningLevel(level);
    reasoningLevelRef.current = next;
    ultraEcoModeRef.current = next === 'LOW';
    setReasoningLevel(next);
    persistWorkspaceDebounced({ ultraEcoMode: next === 'LOW', reasoningLevel: next });
  };

  const handleSelectStyleProfile = (id: string) => {
    setActiveStyleId(id);
    const activePid = creatorProfilesRef.current?.activeProfileId;
    if (activePid) {
      const nextCollection = updateProfileInCollection(
        creatorProfilesRef.current,
        activePid,
        (rec) => ({
          ...rec,
          activeStyleId: id,
        })
      );
      creatorProfilesRef.current = nextCollection;
      setCreatorProfiles(nextCollection);
      if (canPersistWorkspaceLocallyRef.current) {
        saveProfileCollectionToStorage(
          nextCollection,
          undefined,
          currentUserIdRef.current || undefined
        );
      }
      persistWorkspaceDebounced({ activeStyleId: id, creatorProfiles: nextCollection });
    } else {
      persistWorkspaceDebounced({ activeStyleId: id });
    }
  };

  const persistCarouselDebounced = (deck: CarouselDeck, immediate = false) => {
    const user = googleUserRef.current;
    if (!user?.emailVerified) return;
    const existingTimer = carouselSaveTimersRef.current[deck.id];
    if (existingTimer) window.clearTimeout(existingTimer);
    const write = () => {
      const current = googleUserRef.current;
      if (!current?.emailVerified) return;
      trackCloudWrite(
        'carousels',
        deck.id,
        saveCarouselDeckToCloud(current.uid, deck),
        'Failed to save carousel deck to cloud.'
      );
    };
    if (immediate) {
      write();
    } else {
      carouselSaveTimersRef.current[deck.id] = window.setTimeout(write, 450);
    }
  };

  const handleSaveCarouselDeck = (deck: CarouselDeck) => {
    const existing = carouselDecksRef.current.find((d) => d.id === deck.id);
    const isNew = !existing;
    const structureChanged = haveCarouselSlideOrderChanged(existing?.slides, deck.slides);
    const nextDecks = existing
      ? carouselDecksRef.current.map((d) => (d.id === deck.id ? deck : d))
      : [deck, ...carouselDecksRef.current];
    carouselDecksRef.current = nextDecks;
    setCarouselDecks(nextDecks);
    saveJsonScoped(STORAGE_KEYS.carouselDecks, nextDecks);
    setActiveCarouselDeckId(deck.id);
    recordResumeActivity('carousels', deck.title || 'Carousel Deck', 'Continue Carousel', deck.id);
    persistCarouselDebounced(deck, isNew || structureChanged);
  };

  const handleAdvanceCarouselStage = (deck: CarouselDeck, nextStage: ProductionStage) => {
    const updatedDeck: CarouselDeck = {
      ...deck,
      productionStage: nextStage,
      updatedAt: new Date().toISOString(),
    };
    setCarouselDecks((prev) => {
      const exists = prev.some((d) => d.id === updatedDeck.id);
      return exists
        ? prev.map((d) => (d.id === updatedDeck.id ? updatedDeck : d))
        : [updatedDeck, ...prev];
    });
    persistCarouselDebounced(updatedDeck, true);
  };

  const handleCompleteFocusSprint = (record: FocusSprintRecord) => {
    setFocusSprints((prev) => [record, ...prev].slice(0, 200));
    setReminderNowMs(Date.now());
    if (googleUserRef.current?.emailVerified) {
      trackCloudWrite(
        'sprints',
        record.id,
        saveFocusSprintToCloud(googleUserRef.current.uid, record),
        'Failed to sync focus sprint to cloud.'
      );
    }
  };

  const persistBoardDebounced = (board: ProductionBoard, immediate = false) => {
    const user = googleUserRef.current;
    if (!user?.emailVerified) return;
    const existingTimer = boardSaveTimersRef.current[board.id];
    if (existingTimer) window.clearTimeout(existingTimer);
    const write = () => {
      const current = googleUserRef.current;
      if (!current?.emailVerified) return;
      trackCloudWrite(
        'productionBoards',
        board.id,
        saveProductionBoardToCloud(current.uid, board),
        'Failed to save production board to cloud.'
      );
    };
    if (immediate) {
      write();
    } else {
      boardSaveTimersRef.current[board.id] = window.setTimeout(write, 500);
    }
  };

  const handleSaveProductionBoard = (board: ProductionBoard) => {
    const isNew = !productionBoardsRef.current.some((b) => b.id === board.id);
    const nextBoards = isNew
      ? [board, ...productionBoardsRef.current].slice(0, 30)
      : productionBoardsRef.current.map((b) => (b.id === board.id ? board : b));
    productionBoardsRef.current = nextBoards;
    setProductionBoards(nextBoards);
    setActiveBoardId(board.id);
    recordResumeActivity('storyboard', board.title || 'Production Board', 'Continue Storyboard', board.id);
    persistBoardDebounced(board, isNew);

    // Bidirectional sync: propagate Storyboard edits back to the linked Script Studio blueprint
    if (board.linkedScriptId) {
      const linkedScript = savedScriptsRef.current.find((s) => s.id === board.linkedScriptId);
      if (linkedScript) {
        const synced = syncStoryboardChangesToScript(board, linkedScript);
        if (synced.changed) {
          const nextScripts = savedScriptsRef.current.map((s) =>
            s.id === synced.script.id ? synced.script : s
          );
          savedScriptsRef.current = nextScripts;
          setSavedScripts(nextScripts);
          persistScriptDebounced(synced.script);
        }
      }
    }
  };

  // --- Poppy-Style Visual AI Board Handlers ---
  const persistAiBoardDebounced = (board: AiBoard, immediate = false) => {
    const user = googleUserRef.current;
    if (!user?.emailVerified) return;
    const prevTimer = aiBoardSaveTimersRef.current[board.id];
    if (prevTimer) window.clearTimeout(prevTimer);
    const run = () => {
      const curr = googleUserRef.current;
      if (!curr?.emailVerified) return;
      trackCloudWrite(
        'aiBoards',
        board.id,
        saveAiBoardToCloud(curr.uid, board),
        'Failed to sync YouTuMax Agent to cloud.'
      );
    };
    if (immediate) {
      run();
    } else {
      aiBoardSaveTimersRef.current[board.id] = window.setTimeout(run, 650);
    }
  };

  const handleSaveAiBrand = (brand: BrandProfile) => {
    setAiBoardBrands((prev) => {
      const exists = prev.some((b) => b.id === brand.id);
      return exists ? prev.map((b) => (b.id === brand.id ? brand : b)) : [...prev, brand];
    });
    const user = googleUserRef.current;
    if (user?.emailVerified) {
      trackCloudWrite(
        'brandProfiles',
        brand.id,
        saveBrandProfileToCloud(user.uid, brand),
        'Failed to save brand profile to cloud.'
      );
    }
  };

  const handleSaveBrandIdentity = async (identity: BrandIdentityProfile): Promise<void> => {
    const nowIso = new Date().toISOString();
    const activeBrand =
      aiBoardBrands.find((b) => b.id === activeAiBrandId) ||
      aiBoardBrands[0] ||
      createDefaultOtterCrewBrand();
    const syncedBrand = syncBrandIdentityToBrandProfile(activeBrand, identity, nowIso);
    const nextBrands = aiBoardBrands.some((b) => b.id === syncedBrand.id)
      ? aiBoardBrands.map((b) => (b.id === syncedBrand.id ? syncedBrand : b))
      : [...aiBoardBrands, syncedBrand];
    setAiBoardBrands(nextBrands);
    try {
      window.localStorage.setItem(
        STORAGE_KEYS.aiBoardBrands,
        JSON.stringify(nextBrands.slice(0, 20))
      );
    } catch {
      // ignore storage quota errors
    }

    const prevProfile = creatorProfileRef.current;
    const baseProfile = prevProfile
      ? sanitizeCreatorProfilePayload({
          ...prevProfile,
          brandIdentity: identity,
          brandVoiceStyle: {
            ...prevProfile.brandVoiceStyle,
            targetAudience: identity.targetAudience || prevProfile.brandVoiceStyle.targetAudience,
            coreOffer: identity.coreOffers || prevProfile.brandVoiceStyle.coreOffer,
          },
          aiContext: {
            ...prevProfile.aiContext,
            positioningStatement: identity.positioning || prevProfile.aiContext.positioningStatement,
            voiceDnaSummary: identity.toneOfVoice || prevProfile.aiContext.voiceDnaSummary,
            visualFramingGuidance: identity.visualVibe || prevProfile.aiContext.visualFramingGuidance,
            brandIdentity: identity,
          },
          updatedAt: nowIso,
        })
      : sanitizeCreatorProfilePayload({
          niche: identity.positioning || syncedBrand.niche || 'Creator Storytelling',
          brandIdentity: identity,
          personalHelperName,
          brandVoiceStyle: {
            toneAttributes: syncedBrand.toneAttributes || [],
            speakingCadence: syncedBrand.speakingStyle || '',
            targetAudience: identity.targetAudience || syncedBrand.targetAudience,
            coreOffer: identity.coreOffers || syncedBrand.coreOffer,
            avoidRules: syncedBrand.avoidRules || [],
          },
          onboardingSkippedAt: nowIso,
          updatedAt: nowIso,
        });

    let stampedProfile: CreatorProfile | null = null;
    if (baseProfile) {
      const activeIdentity = getActiveCalibrationIdentity();
      stampedProfile = stampProfileWithIdentity(
        baseProfile,
        activeIdentity,
        baseProfile.onboardingCompletedAt ? 'completed' : 'skipped',
        nowIso
      );
      creatorProfileRef.current = stampedProfile;
      setCreatorProfile(stampedProfile);
      setActiveCreatorAIContext(stampedProfile.aiContext);
      saveJsonScoped(STORAGE_KEYS.creatorProfile, stampedProfile);
      saveCalibrationRecordToStorage(activeIdentity, stampedProfile);
    }

    const activeRec = getActiveCreatorProfile(creatorProfilesRef.current);
    if (activeRec) {
      const prevAud = String(activeRec.brandIdentity?.targetAudience || '').trim();
      const nextAud = String(identity.targetAudience || '').trim();
      const nextCol = updateProfileInCollection(creatorProfilesRef.current, activeRec.id, (rec) => ({
        ...rec,
        brandIdentity: identity,
        updatedAt: nowIso,
      }));
      creatorProfilesRef.current = nextCol;
      setCreatorProfiles(nextCol);
      if (canPersistWorkspaceLocallyRef.current) {
        saveProfileCollectionToStorage(nextCol, undefined, googleUserRef.current?.uid || null);
      }
      persistWorkspaceDebounced({ creatorProfiles: nextCol });
      if (prevAud.toLowerCase() !== nextAud.toLowerCase()) {
        const nextSig = computeRadarNicheSignature({
          primaryNiche: activeRec.niche || stampedProfile?.niche || '',
          secondaryNiches: activeRec.secondaryNiches || [],
          targetAudience: nextAud,
          language: activeRec.personalization?.identityVoice?.contentOutputLanguage || 'English',
        });
        void aiFetch('/api/radar/invalidate', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ profileId: activeRec.id, nicheSignature: nextSig }),
        }).catch(() => {});
      }
    }

    const user = googleUserRef.current;
    if (user?.uid && !isSigningOutRef.current && !revokedSessionGuardRef.current) {
      const cloudTasks: Promise<unknown>[] = [];
      if (user.emailVerified) {
        cloudTasks.push(
          saveBrandProfileToCloud(user.uid, syncedBrand)
            .then(() => {
              unsyncedLocalIdsRef.current.brandProfiles.delete(syncedBrand.id);
              syncPendingQueueToStorage();
            })
            .catch((err) => {
              if (!isUnauthorizedCloudSyncError(err)) {
                unsyncedLocalIdsRef.current.brandProfiles.add(syncedBrand.id);
                syncPendingQueueToStorage();
              }
              throw err;
            })
        );
      }
      if (stampedProfile) {
        cloudTasks.push(saveCreatorProfileToCloud(user.uid, stampedProfile));
      }
      await Promise.all(cloudTasks);
    }

    showBoardImportToast('Saved Brand Identity & DNA across AI Agent, Scripts & Analyzer');
  };

  const applyCreatorProfileRecordToWorkspace = async (
    record: CreatorProfileRecord,
    nextCollection: CreatorProfileCollection,
    options?: { syncCloud?: boolean; toastMessage?: string }
  ): Promise<void> => {
    const nowIso = new Date().toISOString();
    const activeUid = currentUserIdRef.current || googleUserRef.current?.uid || undefined;

    // 1. Update active storage & linked-assets scope FIRST so all subsequent reads/writes stay strictly partitioned by (userId, activeProfileId)
    setActiveStorageScope(activeUid || null, record.id);
    switchLinkedAssetsScope(activeUid || null, record.id);

    creatorProfilesRef.current = nextCollection;
    setCreatorProfiles(nextCollection);
    if (canPersistWorkspaceLocallyRef.current) {
      saveProfileCollectionToStorage(nextCollection, undefined, activeUid);
    }

    // Only sync onto an existing user brand if one exists; never auto-seed brand-ottercrew
    let syncedBrand: BrandProfile | null = null;
    if (aiBoardBrandsRef.current.length > 0) {
      const activeBrand =
        aiBoardBrandsRef.current.find((b) => b.id === activeAiBrandId) ||
        aiBoardBrandsRef.current[0];
      syncedBrand = {
        ...syncBrandIdentityToBrandProfile(activeBrand, record.brandIdentity, nowIso),
        handle: record.instagramHandle || '',
        niche: record.niche || '',
      };
      const nextBrands = aiBoardBrandsRef.current.map((b) =>
        b.id === syncedBrand!.id ? syncedBrand! : b
      );
      aiBoardBrandsRef.current = nextBrands;
      setAiBoardBrands(nextBrands);
      if (canPersistWorkspaceLocallyRef.current) {
        saveJsonScoped(STORAGE_KEYS.aiBoardBrands, nextBrands.slice(0, 20));
      }
    }

    const helperClean = savePersonalHelperName(record.personalHelperName || 'AI Helper');
    setPersonalHelperName(helperClean);

    // 2. Partition Voice DNA & Creator Memory strictly per (userId, activeProfileId) — NEVER keep Profile 1 memory on Profile 2
    const nextVoiceDna =
      record.voiceDna !== undefined
        ? record.voiceDna
        : loadStoredVoiceDna(activeUid, record.id);
    setVoiceDna(nextVoiceDna ?? null);
    setActiveVoiceDna(nextVoiceDna ?? null);
    if (canPersistWorkspaceLocallyRef.current) {
      saveStoredVoiceDna(nextVoiceDna ?? null, activeUid, record.id);
    }

    const nextMemory =
      record.creatorMemory ||
      loadStoredCreatorMemory(activeUid, record.id) ||
      createEmptyCreatorMemoryStore();
    creatorMemoryRef.current = nextMemory;
    setCreatorMemory(nextMemory);
    setActiveCreatorMemory(nextMemory);
    if (canPersistWorkspaceLocallyRef.current) {
      saveStoredCreatorMemory(nextMemory, activeUid, record.id);
    }

    // 3. Partition Reference Blueprint / Style selection & Brainstorm session strictly per profile
    const nextStyleId = record.activeStyleId || DEFAULT_STYLE_DNA.id;
    setActiveStyleId(nextStyleId);
    const scopedBrainstormKey = buildProfileStorageKey(
      activeUid || 'local',
      record.id,
      'brainstorm_session'
    );
    const savedBrainstorm = getScopedJson<BrainstormSession | null>(scopedBrainstormKey, null);
    setCurrentSession(
      savedBrainstorm
        ? { ...savedBrainstorm, niche: record.niche || savedBrainstorm.niche || '' }
        : createInitialSession(record.niche || '')
    );

    // 4. Partition Instagram Pulse state strictly per (userId, activeProfileId)
    setIgPulseState(loadInstagramPulseState(record.instagramHandle || '', activeUid, record.id));
    setIgPulseError(null);

    const gearCam = record.personalization.gearFormat.cameraBody?.trim() || '';
    const nextProductionSettings = sanitizeProductionSettings({
      ...productionSettingsRef.current,
      cameraGear: gearCam,
    });
    if (nextProductionSettings.cameraGear !== productionSettingsRef.current.cameraGear) {
      setProductionSettings(nextProductionSettings);
    }

    // 5. Build ONE canonical CreatorProfile strictly from `record` (ZERO fallback to prevProfile / Profile 1!)
    const dmSlice = extractDmPersonalizationSlice(record.personalization);
    const prevOnboardingCompletedAt = creatorProfileRef.current?.onboardingCompletedAt;
    const baseProfile = sanitizeCreatorProfilePayload({
      instagramHandle: record.instagramHandle || '',
      niche: record.niche || '',
      personalHelperName: helperClean,
      brandIdentity: record.brandIdentity,
      voiceDna: nextVoiceDna ?? undefined,
      creatorMemory: nextMemory,
      radarProfile: record.radarProfile ?? undefined,
      brandVoiceStyle: {
        toneAttributes: syncedBrand?.toneAttributes || [],
        speakingCadence: syncedBrand?.speakingStyle || '',
        targetAudience: record.brandIdentity.targetAudience || '',
        coreOffer: record.brandIdentity.coreOffers || '',
        avoidRules: syncedBrand?.avoidRules || [],
      },
      aiContext: {
        creatorHandle: record.instagramHandle || '',
        nicheLabel: record.niche || record.radarProfile?.nicheLabel || '',
        positioningStatement: record.brandIdentity.positioning || '',
        voiceDnaSummary: record.brandIdentity.toneOfVoice || '',
        visualFramingGuidance: record.brandIdentity.visualVibe || '',
        brandIdentity: record.brandIdentity,
        voiceDna: nextVoiceDna ?? undefined,
        creatorMemory: nextMemory,
        dmPersonalization: dmSlice,
      },
      dmPersonalization: dmSlice,
      ...(prevOnboardingCompletedAt
        ? { onboardingCompletedAt: prevOnboardingCompletedAt }
        : { onboardingSkippedAt: nowIso }),
      updatedAt: nowIso,
    });

    const activeIdentity = getActiveCalibrationIdentity();
    const stampedProfile = stampProfileWithIdentity(
      baseProfile,
      activeIdentity,
      baseProfile.onboardingCompletedAt ? 'completed' : 'skipped',
      nowIso
    );
    creatorProfileRef.current = stampedProfile;
    setCreatorProfile(stampedProfile);
    setActiveCreatorAIContext(stampedProfile.aiContext);
    if (canPersistWorkspaceLocallyRef.current) {
      saveJsonScoped(STORAGE_KEYS.creatorProfile, stampedProfile);
    }
    saveCalibrationRecordToStorage(activeIdentity, stampedProfile);

    persistWorkspaceDebounced(
      {
        creatorProfiles: nextCollection,
        productionSettings: nextProductionSettings,
        activeStyleId: nextStyleId,
        creatorMemory: nextMemory,
      },
      true
    );

    if (options?.syncCloud !== false) {
      const user = googleUserRef.current;
      if (user?.uid && !isSigningOutRef.current && !revokedSessionGuardRef.current) {
        const cloudTasks: Promise<unknown>[] = [saveCreatorProfileToCloud(user.uid, stampedProfile)];
        if (user.emailVerified && syncedBrand) {
          cloudTasks.push(
            saveBrandProfileToCloud(user.uid, syncedBrand).catch(() => {})
          );
        }
        await Promise.all(cloudTasks);
      }
    }

    if (options?.toastMessage) {
      showBoardImportToast(options.toastMessage);
    }
  };

  const handleSaveActiveProfileRecord = async (
    updatedRecord: CreatorProfileRecord
  ): Promise<void> => {
    const previousRecord = creatorProfilesRef.current.profiles.find(
      (p) => p.id === updatedRecord.id
    );
    const prevNiche = String(previousRecord?.niche || '').trim().toLowerCase();
    const nextNiche = String(updatedRecord.niche || '').trim().toLowerCase();
    const nicheChanged = prevNiche !== nextNiche;
    const preservedRadar = nicheChanged
      ? null
      : updatedRecord.radarProfile ??
        previousRecord?.radarProfile ??
        creatorProfileRef.current?.radarProfile ??
        null;

    const nextCollection = updateProfileInCollection(
      creatorProfilesRef.current,
      updatedRecord.id,
      () => ({
        ...updatedRecord,
        voiceDna,
        creatorMemory,
        activeStyleId,
        radarProfile: preservedRadar,
      })
    );
    const saved =
      nextCollection.profiles.find((p) => p.id === updatedRecord.id) || updatedRecord;
    await applyCreatorProfileRecordToWorkspace(saved, nextCollection, {
      toastMessage: `Saved "${saved.name}" across AI Agent, Scripts, Carousels & Inbox`,
    });

    // Fire-and-forget 30-video Niche Auto-Learner + immediate VideoRadar cache invalidation when DNA niche/pillars/audience/language change
    const prevSecondaryKey = (previousRecord?.secondaryNiches || [])
      .map((s) => s.trim().toLowerCase())
      .join('|');
    const nextSecondaryKey = (saved.secondaryNiches || [])
      .map((s) => s.trim().toLowerCase())
      .join('|');
    const prevMode = previousRecord?.nicheAllocationMode === 'balanced' ? 'balanced' : 'weighted';
    const nextMode = saved.nicheAllocationMode === 'balanced' ? 'balanced' : 'weighted';
    const prevSignature = computeRadarNicheSignature({
      primaryNiche: previousRecord?.niche || '',
      secondaryNiches: previousRecord?.secondaryNiches || [],
      targetAudience: previousRecord?.brandIdentity?.targetAudience || '',
      language: previousRecord?.personalization?.identityVoice?.contentOutputLanguage || 'English',
      creatorPersona: previousRecord?.personalization?.identityVoice?.creatorPersona || 'any',
    });
    const nextSignature = computeRadarNicheSignature({
      primaryNiche: saved.niche || '',
      secondaryNiches: saved.secondaryNiches || [],
      targetAudience: saved.brandIdentity?.targetAudience || '',
      language: saved.personalization?.identityVoice?.contentOutputLanguage || 'English',
      creatorPersona: saved.personalization?.identityVoice?.creatorPersona || 'any',
    });
    if (prevSignature !== nextSignature || nicheChanged) {
      void aiFetch('/api/radar/invalidate', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          profileId: saved.id,
          nicheSignature: nextSignature,
        }),
      }).catch(() => {});
    }
    if (
      nextNiche &&
      (nicheChanged ||
        nextSecondaryKey !== prevSecondaryKey ||
        nextMode !== prevMode)
    ) {
      enqueueBackgroundNicheLearning(saved, creatorProfileRef.current);
    }
  };

  // Set 4: Sync confirmed / removed conversational Creator Brain preferences into the exact target profile
  const handleApplyBrainPreferencesUpdate = (
    targetProfileId: string,
    updated: UpdatedBrainPreferencesPayload
  ): void => {
    const cleanTargetId =
      targetProfileId && targetProfileId !== 'default'
        ? targetProfileId
        : creatorProfilesRef.current.activeProfileId;
    const nowIso = new Date().toISOString();

    const nextCollection = updateProfileInCollection(
      creatorProfilesRef.current,
      cleanTargetId,
      (rec) => {
        const nextCreatorMemory = updated.creatorMemory
          ? sanitizeCreatorMemoryStore(updated.creatorMemory)
          : rec.creatorMemory;
        return {
          ...rec,
          dislikedFormats: [...updated.dislikedFormats],
          dislikedStyles: [...updated.dislikedStyles],
          dislikedArchetypes: [...updated.dislikedArchetypes],
          creatorMemory: nextCreatorMemory,
          personalization: {
            ...rec.personalization,
            identityVoice: {
              ...rec.personalization.identityVoice,
              tabooWords: [...updated.tabooWords],
            },
            aiWorkspace: {
              ...rec.personalization.aiWorkspace,
              dislikedFormats: [...updated.dislikedFormats],
              dislikedStyles: [...updated.dislikedStyles],
              dislikedArchetypes: [...updated.dislikedArchetypes],
            },
          },
          updatedAt: nowIso,
        };
      }
    );

    const updatedRec =
      nextCollection.profiles.find((p) => p.id === cleanTargetId) ||
      getActiveCreatorProfile(nextCollection);

    if (
      updatedRec &&
      updatedRec.id === creatorProfilesRef.current.activeProfileId
    ) {
      void applyCreatorProfileRecordToWorkspace(updatedRec, nextCollection);
    } else {
      setCreatorProfiles(nextCollection);
      creatorProfilesRef.current = nextCollection;
    }
  };

  const handleSwitchCreatorProfile = async (targetProfileId: string): Promise<void> => {
    const outgoingId = creatorProfilesRef.current.activeProfileId;
    const activeUid = currentUserIdRef.current || googleUserRef.current?.uid || undefined;
    // Snapshot outgoing profile's live memory, voice DNA, style, and brainstorm session before switching
    let baseCollection = creatorProfilesRef.current;
    if (outgoingId && outgoingId !== targetProfileId) {
      if (canPersistWorkspaceLocallyRef.current) {
        setScopedJson(
          buildProfileStorageKey(activeUid || 'local', outgoingId, 'brainstorm_session'),
          currentSession
        );
      }
      baseCollection = updateProfileInCollection(baseCollection, outgoingId, (rec) => ({
        ...rec,
        voiceDna: voiceDna ?? rec.voiceDna ?? null,
        creatorMemory: creatorMemoryRef.current || rec.creatorMemory || createEmptyCreatorMemoryStore(),
        activeStyleId,
      }));
    }
    const nextCollection = switchActiveProfile(baseCollection, targetProfileId);
    const target = getActiveCreatorProfile(nextCollection);
    if (!target) return;
    await applyCreatorProfileRecordToWorkspace(target, nextCollection, {
      toastMessage: `Switched active profile to "${target.name}"`,
    });
  };

  const handleCreateCreatorProfile = async (
    name: string,
    niche?: string,
    instagramHandle?: string
  ): Promise<void> => {
    const outgoingId = creatorProfilesRef.current.activeProfileId;
    const activeUid = currentUserIdRef.current || googleUserRef.current?.uid || undefined;
    let baseCollection = creatorProfilesRef.current;
    if (outgoingId) {
      if (canPersistWorkspaceLocallyRef.current) {
        setScopedJson(
          buildProfileStorageKey(activeUid || 'local', outgoingId, 'brainstorm_session'),
          currentSession
        );
      }
      baseCollection = updateProfileInCollection(baseCollection, outgoingId, (rec) => ({
        ...rec,
        voiceDna: voiceDna ?? rec.voiceDna ?? null,
        creatorMemory: creatorMemoryRef.current || rec.creatorMemory || createEmptyCreatorMemoryStore(),
        activeStyleId,
      }));
    }
    const { collection: nextCollection, created } = createProfileRecord(
      baseCollection,
      name,
      { niche, instagramHandle, seedFromActiveDefaults: false }
    );
    await applyCreatorProfileRecordToWorkspace(created, nextCollection, {
      toastMessage: `Created & activated profile "${created.name}"`,
    });

    if (created.niche && created.niche.trim()) {
      enqueueBackgroundNicheLearning(created, creatorProfileRef.current);
    }
  };

  const handleDuplicateCreatorProfile = async (sourceProfileId: string): Promise<void> => {
    const { collection: nextCollection, created } = duplicateProfileRecord(
      creatorProfilesRef.current,
      sourceProfileId
    );
    if (!created) return;
    await applyCreatorProfileRecordToWorkspace(created, nextCollection, {
      toastMessage: `Duplicated profile as "${created.name}"`,
    });
  };

  const handleRenameCreatorProfile = async (
    profileId: string,
    nextName: string
  ): Promise<void> => {
    const nextCollection = renameProfileRecord(
      creatorProfilesRef.current,
      profileId,
      nextName
    );
    const active = getActiveCreatorProfile(nextCollection);
    if (active && active.id === profileId) {
      await applyCreatorProfileRecordToWorkspace(active, nextCollection, {
        toastMessage: `Renamed profile to "${active.name}"`,
      });
    } else {
      creatorProfilesRef.current = nextCollection;
      setCreatorProfiles(nextCollection);
      persistWorkspaceDebounced({ creatorProfiles: nextCollection }, true);
    }
  };

  const handleDeleteCreatorProfile = async (profileId: string): Promise<void> => {
    const { collection: nextCollection, deleted } = deleteProfileRecord(
      creatorProfilesRef.current,
      profileId
    );
    if (!deleted) return;
    const active = getActiveCreatorProfile(nextCollection);
    if (active) {
      await applyCreatorProfileRecordToWorkspace(active, nextCollection, {
        toastMessage: `Profile deleted · Active profile "${active.name}"`,
      });
    }
  };

  // Keep personalHelperName hydrated from Cloud-synced CreatorProfile when present
  useEffect(() => {
    const cloudHelperName = creatorProfile?.personalHelperName;
    if (cloudHelperName && cloudHelperName.trim()) {
      const clean = sanitizePersonalHelperName(cloudHelperName);
      setPersonalHelperName((prev) => {
        if (prev === clean) return prev;
        savePersonalHelperName(clean);
        return clean;
      });
    }
  }, [creatorProfile?.personalHelperName]);

  const handleUpdatePersonalHelperName = (nextRawName: string) => {
    const clean = savePersonalHelperName(nextRawName);
    setPersonalHelperName(clean);
    const prevProfile = creatorProfileRef.current;
    if (prevProfile && prevProfile.personalHelperName !== clean) {
      const nowIso = new Date().toISOString();
      const updatedProfile = sanitizeCreatorProfilePayload({
        ...prevProfile,
        personalHelperName: clean,
        updatedAt: nowIso,
      });
      const activeIdentity = getActiveCalibrationIdentity();
      const stamped = stampProfileWithIdentity(
        updatedProfile,
        activeIdentity,
        updatedProfile.onboardingCompletedAt ? 'completed' : 'skipped',
        nowIso
      );
      creatorProfileRef.current = stamped;
      setCreatorProfile(stamped);
      saveJsonScoped(STORAGE_KEYS.creatorProfile, stamped);
      saveCalibrationRecordToStorage(activeIdentity, stamped);
      const user = googleUserRef.current;
      if (user?.uid && !isSigningOutRef.current && !revokedSessionGuardRef.current) {
        saveCreatorProfileToCloud(user.uid, stamped).catch(() => {});
      }
    }
  };

  const handleDeleteAiBrand = (brandId: string) => {
    if (brandId === DEFAULT_OTTERCREW_BRAND_ID) return;
    unsyncedLocalIdsRef.current.brandProfiles.delete(brandId);
    syncPendingQueueToStorage();
    setAiBoardBrands((prev) => {
      const next = prev.filter((b) => b.id !== brandId);
      return next.length > 0 ? next : [createDefaultOtterCrewBrand()];
    });
    setActiveAiBrandId((curr) => (curr === brandId ? DEFAULT_OTTERCREW_BRAND_ID : curr));
    const user = googleUserRef.current;
    if (user?.emailVerified) {
      deleteBrandProfileFromCloud(user.uid, brandId).catch(() => {});
    }
  };

  const handleCreateAiBoard = (board: AiBoard) => {
    setAiBoards((prev) => [board, ...prev].slice(0, 30));
    setActiveAiBoardId(board.id);
    recordResumeActivity('aiboard', board.title, 'Continue YouTuMax Agent', board.id);
    persistAiBoardDebounced(board, true);
  };

  const handleUpdateAiBoard = (
    boardId: string,
    updater: (prev: AiBoard) => AiBoard,
    options?: { immediate?: boolean }
  ) => {
    setAiBoards((prev) =>
      prev.map((b) => {
        if (b.id !== boardId) return b;
        const updated = updater(b);
        persistAiBoardDebounced(updated, Boolean(options?.immediate));
        return updated;
      })
    );
  };

  const handleDeleteAiBoard = (boardId: string) => {
    const prevTimer = aiBoardSaveTimersRef.current[boardId];
    if (prevTimer) {
      window.clearTimeout(prevTimer);
      delete aiBoardSaveTimersRef.current[boardId];
    }
    unsyncedLocalIdsRef.current.aiBoards.delete(boardId);
    syncPendingQueueToStorage();
    setAiBoards((prev) => {
      const next = prev.filter((b) => b.id !== boardId);
      if (next.length === 0) {
        const starter = createStarterOtterCrewBoard();
        setActiveAiBoardId(starter.id);
        return [starter];
      }
      if (activeAiBoardId === boardId) {
        setActiveAiBoardId(next[0].id);
      }
      return next;
    });
    const user = googleUserRef.current;
    if (user?.emailVerified) {
      deleteAiBoardFromCloud(user.uid, boardId).catch(() => {});
    }
  };

  const handleCreateAiBoardFolder = (name: string) => {
    const palette = ['#38bdf8', '#2BB3C0', '#6366F1', '#10B981', '#EC4899'];
    setAiBoardFolders((prev) => [
      ...prev,
      {
        id: `folder-${Date.now()}`,
        name: name.slice(0, 60),
        color: palette[prev.length % palette.length],
        createdAt: new Date().toISOString(),
      },
    ]);
  };

  const handleRenameAiBoardFolder = (folderId: string, nextName: string) => {
    const cleaned = nextName.trim().slice(0, 60);
    if (!cleaned) return;
    setAiBoardFolders((prev) =>
      prev.map((f) => (f.id === folderId ? { ...f, name: cleaned } : f))
    );
  };

  const handleDeleteAiBoardFolder = (folderId: string) => {
    setAiBoardFolders((prev) => prev.filter((f) => f.id !== folderId));
    setAiBoards((prev) =>
      prev.map((b) =>
        b.folderId === folderId
          ? { ...b, folderId: undefined, updatedAt: new Date().toISOString() }
          : b
      )
    );
  };

  const handleAddAiVaultItem = (item: VaultItem) => {
    setAiBoardVault((prev) => [item, ...prev].slice(0, 120));
    const user = googleUserRef.current;
    if (user?.emailVerified) {
      trackCloudWrite(
        'vaultItems',
        item.id,
        saveVaultItemToCloud(user.uid, item),
        'Failed to save swipe to cloud.'
      );
    }
  };

  const handleDeleteAiVaultItem = (itemId: string) => {
    unsyncedLocalIdsRef.current.vaultItems.delete(itemId);
    syncPendingQueueToStorage();
    setAiBoardVault((prev) => prev.filter((i) => i.id !== itemId));
    const user = googleUserRef.current;
    if (user?.emailVerified) {
      deleteVaultItemFromCloud(user.uid, itemId).catch(() => {});
    }
  };

  const handleCreateScriptFromAiBoard = async (
    title: string,
    content: string,
    options?: {
      conversationContext?: string;
      readyProject?: ReadyProjectPayload;
      productionFormat?: ProductionFormat;
      sourceChatNodeId?: string;
      cameraGear?: string;
      typedScript?: TypedAgentScriptPayload;
    }
  ) => {
    const activeBrand = aiBoardBrands.find((b) => b.id === activeAiBrandId) || aiBoardBrands[0];
    const brandName = activeBrand?.name || creatorProfile?.aiContext?.nicheLabel || 'YouTuMax';
    const dayNumber = savedScripts.length + 1;
    const seriesTotal = productionSettings.seriesTotal || 30;
    const rawContent = (content || '').trim();

    let nextScript: ScriptBlueprint | null = null;

    // 1. Primary Lossless Path: Direct TypedAgentScriptPayload handoff (validated & sanitized)
    if (options?.typedScript && options.typedScript.sections.length > 0) {
      const validation = validateStructuredScriptImport(options.typedScript);
      if (validation.valid) {
        nextScript = convertTypedAgentScriptToBlueprint({
          payload: options.typedScript,
          brandName,
          dayNumber,
          seriesTotal,
          sourceChatNodeId: options.sourceChatNodeId,
        });
      }
    } else if (options?.readyProject?.hasValidDeliverable && options.readyProject.items.length >= 2) {
      // 2. Structured Ready Post card conversion (synced with lossless spoken fields)
      const converted = readyProjectToScriptBlueprint({
        payload: options.readyProject,
        brandName,
        dayNumber,
        seriesTotal,
        sourceChatNodeId: options.sourceChatNodeId,
      });
      nextScript = {
        ...converted,
        ...syncScriptSpokenFieldsFromTimeline(converted.timeline),
      };
    } else if (rawContent) {
      // 3. Deterministic Lossless Text-to-TypedScript Extraction (validated to reject corrupted imports)
      const formatOverride = options?.productionFormat
        ? mapProductionFormatToAgentFormat(options.productionFormat, true)
        : undefined;
      const extractedTyped = extractTypedScriptFromAssistantText({
        text: rawContent,
        explicitFormat: formatOverride,
        titleHint: title || 'AI Script Draft',
      });
      const validation = validateStructuredScriptImport(extractedTyped);
      if (validation.valid) {
        nextScript = convertTypedAgentScriptToBlueprint({
          payload: extractedTyped,
          brandName,
          dayNumber,
          seriesTotal,
          sourceChatNodeId: options?.sourceChatNodeId,
        });
      }
    }

    if (!nextScript) return;

    const nextScripts = [nextScript!, ...savedScriptsRef.current];
    savedScriptsRef.current = nextScripts;
    setSavedScripts(nextScripts);
    if (googleUserRef.current?.emailVerified) {
      trackCloudWrite(
        'scripts',
        nextScript.id,
        saveScriptToCloud(googleUserRef.current.uid, nextScript),
        'Failed to save converted script to cloud.'
      );
    }
    openCreatedArtifactDirectly({
      ...inferCreatedScriptArtifactKind(nextScript),
      id: nextScript.id,
    });
  };

  const handleStartFilmingFromReadyPost = (readyProject: ReadyProjectPayload) => {
    const activeBrand = aiBoardBrands.find((b) => b.id === activeAiBrandId) || aiBoardBrands[0];
    const brandName = activeBrand?.name || creatorProfile?.aiContext?.nicheLabel || 'YouTuMax';
    const dayNumber = savedScripts.length + 1;
    const seriesTotal = productionSettings.seriesTotal || 30;
    const nextScript = readyProjectToScriptBlueprint({
      payload: readyProject,
      brandName,
      dayNumber,
      seriesTotal,
    });
    setSavedScripts((prev) => [nextScript, ...prev]);
    setActiveScriptId(nextScript.id);
    if (googleUserRef.current?.emailVerified) {
      trackCloudWrite(
        'scripts',
        nextScript.id,
        saveScriptToCloud(googleUserRef.current.uid, nextScript),
        'Failed to save script before launching Filming Mode.'
      );
    }
    setFilmingVisualBlueprint(null);
    setFilmingScriptId(nextScript.id);
  };

  const handleCreateCarouselFromAiBoard = (title: string, content: string) => {
    const activeBrand = aiBoardBrands.find((b) => b.id === activeAiBrandId) || aiBoardBrands[0];
    const rawDeck = convertBoardOutputToCarouselDeck({
      title,
      content,
      brandName: activeBrand?.name || 'My Workspace',
      aspectRatio: activePersonalization.visualKit.defaultAspectRatio,
    });
    const nextDeck = applyVisualKitToCarouselDeck(
      rawDeck,
      activePersonalization.visualKit,
      { defaultCta: getDefaultCtaItem(activePersonalization)?.text || '' }
    );
    setCarouselDecks((prev) => [nextDeck, ...prev]);
    setActiveCarouselDeckId(nextDeck.id);
    if (googleUserRef.current?.emailVerified) {
      saveCarouselDeckToCloud(googleUserRef.current.uid, nextDeck).catch(() => {});
    }
    navigateTab('carousels', { carouselMode: 'photo-designer' });
  };

  const handleScheduleCalendarFromAiBoard = (params: {
    dateKey: string;
    title: string;
    notes: string;
  }) => {
    handleCreateCalendarTask({
      dateKey: params.dateKey,
      title: params.title,
      notes: params.notes,
      category: 'post',
      priority: 'normal',
    });
  };

  const handleRescheduleCalendarTask = (taskId: string, nextDateKey: string) => {
    setCalendarTasks((prev) =>
      prev.map((t) =>
        t.id === taskId ? { ...t, dateKey: nextDateKey, updatedAt: new Date().toISOString() } : t
      )
    );
  };

  // Daily Instagram Pulse sync & actions
  const handleChangeIgPulseUrl = (nextUrl: string) => {
    setIgPulseState((prev) => ({ ...prev, instagramUrlOrHandle: nextUrl }));
  };

  const handleToggleIgPulseAutoSync = (enabled: boolean) => {
    setIgPulseState((prev) => ({ ...prev, autoSyncDaily: enabled }));
  };

  const handleChangeIgPulseTimelineWindow = (timelineWindow: PulseTimelineWindow) => {
    setIgPulseState((prev) => ({ ...prev, timelineWindow }));
    const snap = igPulseState.latestSnapshot;
    if (snap?.username && (snap.recentPosts?.length || 0) < 25) {
      const codes = (snap.recentPosts || []).map((p) => p.shortcode);
      void hydrateCachedInstagramMetrics(codes, snap.username);
    }
  };

  const handleUpdateIgPostVerifiedViews = (shortcode: string, exactViews: number | null) => {
    setIgPulseState((prev) => applyManualVerifiedViews(prev, shortcode, exactViews));
  };

  const handleApplyBulkVerifiedIgViews = (viewsByShortcode: Record<string, number>) => {
    setIgPulseState((prev) => applyBulkVerifiedViews(prev, viewsByShortcode));
  };

  const [sharedCustomPrompts, setSharedCustomPrompts] = useState<SlashPromptItem[]>(() => {
    try {
      const raw = localStorage.getItem('cutline_ai_board_custom_prompts_v1');
      if (!raw) return [];
      const parsed = JSON.parse(raw);
      return Array.isArray(parsed) ? (parsed as SlashPromptItem[]) : [];
    } catch {
      return [];
    }
  });

  useEffect(() => {
    if (!canPersistWorkspaceLocallyRef.current) return;
    try {
      localStorage.setItem('cutline_ai_board_custom_prompts_v1', JSON.stringify(sharedCustomPrompts));
    } catch {
      // ignore storage quota
    }
  }, [sharedCustomPrompts]);

  const handleSaveSharedCustomPrompt = (prompt: SlashPromptItem) => {
    setSharedCustomPrompts((prev) => [prompt, ...prev.filter((p) => p.id !== prompt.id)]);
  };

  const handleDeleteSharedCustomPrompt = (id: string) => {
    setSharedCustomPrompts((prev) => prev.filter((p) => p.id !== id));
  };

  const igMetricsPollTimerRef = useRef<number | null>(null);

  const hydrateCachedInstagramMetrics = useCallback(
    async (shortcodes: string[], username?: string) => {
      const clean = Array.from(
        new Set(shortcodes.map((s) => s.trim()).filter((s) => /^[A-Za-z0-9_-]{5,32}$/.test(s)))
      ).slice(0, 30);
      const cleanUser = (username || '').trim().replace(/^@/, '');
      if (clean.length === 0 && !cleanUser) return 0;
      try {
        const params = new URLSearchParams();
        if (clean.length > 0) params.set('shortcodes', clean.join(','));
        if (cleanUser) params.set('username', cleanUser);
        const resp = await aiFetch(`/api/instagram/videos/metrics?${params.toString()}`);
        if (!resp.ok) return 0;
        const payload = (await resp.json()) as {
          metrics?: Record<string, CachedEnrichedMetricEntry>;
          profilePosts?: InstagramPulsePost[];
          pendingCount?: number;
          brightDataConfigured?: boolean;
          lastError?: string | null;
        };
        const pending = Number(payload.pendingCount || 0);
        setIgPulseState((prev) => {
          const hydrated = mergeCachedEnrichedMetrics(prev, payload.metrics || {}, {
            clearStalePending: pending === 0,
            extraProfilePosts: Array.isArray(payload.profilePosts)
              ? payload.profilePosts
              : undefined,
            fallbackUsername: cleanUser || undefined,
          });
          if (hydrated === prev) return prev;
          return cloudReelContextsRef.current.length > 0
            ? mergeCloudReelContextsIntoPulseState(hydrated, cloudReelContextsRef.current)
            : hydrated;
        });
        if (payload.lastError && pending === 0) {
          setIgPulseError(payload.lastError);
        }
        return pending;
      } catch {
        return 0;
      }
    },
    []
  );

  const startIgMetricsPolling = useCallback(
    (shortcodes: string[], initialDelayMs = 4000, username?: string) => {
      const clean = Array.from(
        new Set(shortcodes.map((s) => s.trim()).filter((s) => /^[A-Za-z0-9_-]{5,32}$/.test(s)))
      ).slice(0, 30);
      const cleanUser = (username || '').trim().replace(/^@/, '');
      if (clean.length === 0 && !cleanUser) return;
      if (igMetricsPollTimerRef.current) {
        window.clearTimeout(igMetricsPollTimerRef.current);
        igMetricsPollTimerRef.current = null;
      }
      const pollMetrics = (attempt: number) => {
        if (attempt > 40) {
          setIgPulseState((prev) =>
            mergeCachedEnrichedMetrics(prev, {}, { clearStalePending: true })
          );
          igMetricsPollTimerRef.current = null;
          return;
        }
        const delayMs = attempt === 1 ? initialDelayMs : 6000;
        igMetricsPollTimerRef.current = window.setTimeout(() => {
          void hydrateCachedInstagramMetrics(clean, cleanUser || undefined).then(
            (pending: number) => {
              if (pending > 0) {
                pollMetrics(attempt + 1);
              } else {
                igMetricsPollTimerRef.current = null;
              }
            }
          );
        }, delayMs);
      };
      pollMetrics(1);
    },
    [hydrateCachedInstagramMetrics]
  );

  useEffect(() => {
    return () => {
      if (igMetricsPollTimerRef.current) {
        window.clearTimeout(igMetricsPollTimerRef.current);
        igMetricsPollTimerRef.current = null;
      }
    };
  }, []);

  const handleSyncInstagramPulse = async (
    overrideUrl?: string,
    options?: { forceRefresh?: boolean }
  ) => {
    if (isSyncingIgPulse || isSyncingIgPulseRef.current) return;
    const targetUrl = (overrideUrl || igPulseState.instagramUrlOrHandle || '').trim();
    if (!targetUrl) return;
    if (igMetricsPollTimerRef.current) {
      window.clearTimeout(igMetricsPollTimerRef.current);
      igMetricsPollTimerRef.current = null;
    }
    isSyncingIgPulseRef.current = true;
    setIsSyncingIgPulse(true);
    setIgPulseError(null);
    try {
      const activeBrand = aiBoardBrands.find((b) => b.id === activeAiBrandId) || aiBoardBrands[0];
      const todayDateKey = toLocalDateKey(Date.now());
      const liveCreatorDna = buildCreatorNervousSystemContext(
        creatorProfile,
        activeBrand,
        igPulseState,
        personalHelperName,
        activePersonalization
      );
      const pulseController = new AbortController();
      const pulseTimeoutId = window.setTimeout(() => pulseController.abort(), 48_000);
      let res: Response;
      try {
        res = await aiFetch('/api/instagram/daily-pulse', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          signal: pulseController.signal,
          body: JSON.stringify({
            instagramUrlOrHandle: targetUrl,
            previousSnapshot: igPulseState.latestSnapshot,
            manualVerifiedViews: igPulseState.manualVerifiedViews || {},
            timelineWindow: igPulseState.timelineWindow || '30d',
            brandName:
              liveCreatorDna.brandName ||
              activeBrand?.name ||
              creatorProfile?.instagramHandle ||
              'Creator Studio',
            brandNiche:
              liveCreatorDna.niche ||
              activeBrand?.niche ||
              creatorProfile?.niche ||
              'Creator & Content Growth',
            brandVoiceSummary: liveCreatorDna.voiceAndTone || activeBrand?.voiceSummary || '',
            creatorDnaContext: liveCreatorDna,
            todayDateKey,
            ultraEcoMode,
            ...(options?.forceRefresh ? { forceRefresh: true } : {}),
          }),
        });
      } catch (fetchErr) {
        if (fetchErr instanceof DOMException && fetchErr.name === 'AbortError') {
          throw new Error(
            formatChannelPulseErrorMessage('CHANNEL_SYNC_TIMEOUT', null, {
              hasPreviousSnapshot: Boolean(igPulseState.latestSnapshot),
            })
          );
        }
        throw fetchErr;
      } finally {
        window.clearTimeout(pulseTimeoutId);
      }
      const data = await parseJsonResponse<{
        snapshot?: InstagramDailySnapshot;
        analysis?: InstagramPulseAnalysis;
        enrichmentQueuedCount?: number;
        error?: string;
        code?: string;
        refunded?: boolean;
      }>(res);
      if (!res.ok || !data.snapshot || !data.analysis) {
        const refunded =
          res.headers.get('X-Credits-Refunded') === 'true' || Boolean(data.refunded);
        throw new Error(
          formatChannelPulseErrorMessage(data.code, data.error, {
            refunded,
            hasPreviousSnapshot: Boolean(igPulseState.latestSnapshot),
          })
        );
      }
      setIgPulseState((prev) => {
        const nextPulse = mergeCloudReelContextsIntoPulseState(
          mergeDailyPulseResult(prev, data.snapshot!, data.analysis!),
          cloudReelContextsRef.current
        );
        persistWorkspaceDebounced({
          instagramPulse: sanitizeInstagramPulseForCloud(nextPulse),
        });
        return nextPulse;
      });

      // Phase 2 Auto-Learning Heart Loop: match live Instagram Reels back to saved scripts & distill Brain rules automatically
      const syncedPosts = Array.isArray(data.snapshot?.recentPosts)
        ? data.snapshot.recentPosts
        : [];
      if (syncedPosts.length > 0 && savedScriptsRef.current.length > 0) {
        const scriptMatches = matchPulsePostsToScripts(syncedPosts, savedScriptsRef.current);
        const nowIso = new Date().toISOString();
        let updatedMatchesCount = 0;
        const brainDistillBatch: Array<Record<string, unknown>> = [];

        for (const match of scriptMatches) {
          const patch = buildAutoSyncedPerformancePatch(match, nowIso);
          if (patch.changed) {
            updatedMatchesCount += 1;
            handleUpdateScript({
              ...match.script,
              productionStage: 'posted',
              performanceLog: patch.nextLog,
              updatedAt: nowIso,
            });
          }
          if (patch.shouldDistillBrain) {
            const scriptText = (match.script.timeline || [])
              .map((b) => b.spokenScript || b.voiceover || b.onScreenText || b.visualCue)
              .filter(Boolean)
              .join('\n');
            brainDistillBatch.push({
              scriptId: match.script.id,
              scriptTitle: match.script.title,
              hookText: extractPrimaryHookText(match.script),
              scriptText,
              beats: match.script.timeline || [],
              format: match.script.productionFormat || match.script.format,
              idealLength: match.script.targetLength,
              structureArchetype: match.script.structureArchetype,
              appliedRuleIds: match.script.appliedRuleIds || [],
              outcome: patch.nextLog.outcome,
              views: patch.nextLog.views,
              likes: patch.nextLog.likes,
              comments: patch.nextLog.comments,
              saves: patch.nextLog.saves,
              shares: patch.nextLog.shares,
              followersGained: patch.nextLog.followersGained,
              lesson: patch.nextLog.lesson,
              evidenceSummary: match.evidenceSummary,
            });
          }
        }

        if (updatedMatchesCount > 0) {
          setLastHeartAutoSyncSummary(
            `Auto-synced live Instagram metrics onto ${updatedMatchesCount} ${
              updatedMatchesCount === 1 ? 'script' : 'scripts'
            }.`
          );
          emitEcosystemEvent('scripts:updated', {
            source: 'instagram-heart-auto-sync',
          });
        }

        if (brainDistillBatch.length > 0) {
          const activePid = activeCreatorProfileRecord?.id || 'profile-primary';
          void aiFetch('/api/heart/auto-sync-results', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
              profileId: activePid,
              matches: brainDistillBatch.slice(0, 5),
            }),
          })
            .then(async (heartRes) => {
              if (!heartRes.ok) return;
              const heartData = (await heartRes.json().catch(() => ({}))) as {
                trainedCount?: number;
                goldenExemplarsPromoted?: number;
              };
              if ((heartData.trainedCount ?? 0) > 0) {
                const exemplarNote =
                  (heartData.goldenExemplarsPromoted ?? 0) > 0
                    ? ` and promoted ${heartData.goldenExemplarsPromoted} Golden ${
                        heartData.goldenExemplarsPromoted === 1 ? 'Exemplar' : 'Exemplars'
                      }`
                    : '';
                setLastHeartAutoSyncSummary(
                  `Auto-synced ${updatedMatchesCount || brainDistillBatch.length} Reels, trained ${
                    heartData.trainedCount
                  } new Brain ${heartData.trainedCount === 1 ? 'rule' : 'rules'}${exemplarNote}.`
                );
                emitEcosystemEvent('scripts:updated', {
                  source: 'instagram-heart-auto-sync-trained',
                });
              }
            })
            .catch(() => {});
        }
      }

      // Distill new Bright Data top-performing / underperforming signals into Self-Cleaning Creator Memory
      const brightDataSignals = extractBrightDataSignalsForMemory({
        snapshot: data.snapshot,
        analysis: data.analysis,
      });
      if (brightDataSignals.length > 0) {
        const localMerged = mergeCreatorMemoryDeterministic({
          currentMemory: creatorMemoryRef.current,
          newSignals: brightDataSignals,
        });
        handleUpdateCreatorMemory(localMerged);
        void aiFetch('/api/creator-memory/merge', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            currentMemory: creatorMemoryRef.current,
            newSignals: brightDataSignals,
          }),
        })
          .then(async (mergeResp) => {
            if (!mergeResp.ok) return;
            const mergedPayload = (await mergeResp.json().catch(() => ({}))) as {
              creatorMemory?: CreatorMemoryStore;
            };
            if (mergedPayload?.creatorMemory) {
              handleUpdateCreatorMemory(mergedPayload.creatorMemory);
            }
          })
          .catch(() => {});
      }

      const hasPendingPosts = (data.snapshot.recentPosts || []).some(
        (p) => p.enrichmentStatus === 'pending' && (p.viewCount === null || p.viewCount <= 0)
      );

      // If Bright Data batch enrichment was queued or is already in-flight, poll cached DB metrics every 6s until ready
      if ((data.enrichmentQueuedCount && data.enrichmentQueuedCount > 0) || hasPendingPosts) {
        const codes = (data.snapshot.recentPosts || []).map((p) => p.shortcode);
        startIgMetricsPolling(codes, 4000, data.snapshot.username);
      }
    } catch (err) {
      setIgPulseError(err instanceof Error ? err.message : 'Instagram sync failed.');
    } finally {
      isSyncingIgPulseRef.current = false;
      setIsSyncingIgPulse(false);
    }
  };

  // On page load and when auth / Creator DNA handle resolves: NEVER scrape Instagram — only read cached background-enriched DB metrics.
  const connectedPulseHandle = useMemo(() => {
    return (
      extractInstagramUsername(igPulseState.latestSnapshot?.username) ||
      extractInstagramUsername(igPulseState.instagramUrlOrHandle) ||
      extractInstagramUsername(creatorProfile?.instagramHandle) ||
      extractInstagramUsername(creatorProfile?.aiContext?.creatorHandle) ||
      extractInstagramUsername(extractSharedInstagramHandle(aiBoardBrands, activeAiBrandId))
    );
  }, [
    igPulseState.latestSnapshot?.username,
    igPulseState.instagramUrlOrHandle,
    creatorProfile?.instagramHandle,
    creatorProfile?.aiContext?.creatorHandle,
    aiBoardBrands,
    activeAiBrandId,
  ]);

  useEffect(() => {
    const authBucketKey = syncedUid || googleUser?.uid || '__guest__';
    const hydrationKey = `${authBucketKey}:${connectedPulseHandle || '__none__'}`;
    if (igAutoSyncAttemptedRef.current && igHydratedBucketRef.current === hydrationKey) {
      return;
    }
    const storedCodes = (igPulseState.latestSnapshot?.recentPosts || []).map((p) => p.shortcode);
    const storedUsername = igPulseState.latestSnapshot?.username || connectedPulseHandle;
    if (storedCodes.length === 0 && !storedUsername) {
      return;
    }
    igAutoSyncAttemptedRef.current = true;
    igHydratedBucketRef.current = hydrationKey;
    void hydrateCachedInstagramMetrics(storedCodes, storedUsername).then((pending: number) => {
      if (pending > 0) {
        startIgMetricsPolling(storedCodes, 4000, storedUsername);
      }
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [syncedUid, googleUser?.uid, connectedPulseHandle]);

  const handleScheduleIgPulseReminder = (reminder: InstagramPulseReminder) => {
    handleCreateCalendarTask({
      dateKey: reminder.dateKey || toLocalDateKey(Date.now()),
      title: reminder.title,
      notes: reminder.notes,
      category: reminder.category || 'film',
      priority: reminder.priority || 'normal',
    });
    setIgPulseState((prev) => ({
      ...prev,
      scheduledReminderIds: Array.from(new Set([...(prev.scheduledReminderIds || []), reminder.id])),
    }));
  };

  const handleScheduleAllIgPulseReminders = (reminders: InstagramPulseReminder[]) => {
    const existing = new Set(igPulseState.scheduledReminderIds || []);
    const addedIds: string[] = [];
    for (const r of reminders) {
      if (existing.has(r.id)) continue;
      handleCreateCalendarTask({
        dateKey: r.dateKey || toLocalDateKey(Date.now()),
        title: r.title,
        notes: r.notes,
        category: r.category || 'film',
        priority: r.priority || 'normal',
      });
      addedIds.push(r.id);
    }
    if (addedIds.length > 0) {
      setIgPulseState((prev) => ({
        ...prev,
        scheduledReminderIds: Array.from(new Set([...(prev.scheduledReminderIds || []), ...addedIds])),
      }));
    }
  };

  const dropIgPulseSuggestionsInternal = (suggestions: InstagramBoardSuggestion[]) => {
    const targetBoard = aiBoards.find((b) => b.id === activeAiBoardId) || aiBoards[0];
    if (!targetBoard || suggestions.length === 0) return;
    let lastInsertedId = '';
    handleUpdateAiBoard(targetBoard.id, (prev) => {
      let runningBoard = prev;
      for (let idx = 0; idx < suggestions.length; idx += 1) {
        const built = buildBoardNodeFromInstagramSuggestion(suggestions[idx], idx, { x: 80, y: 120 });
        const placed = placeImportedNodeIntoExistingBoard(runningBoard, {
          kind: built.kind,
          title: built.title,
          content: built.content,
          platform: built.platform,
          highlights: built.highlights,
          width: built.width,
          height: built.height,
          accentColor: '#38bdf8',
          edgeLabel: 'IG Pulse',
        });
        runningBoard = placed.board;
        lastInsertedId = placed.importedNodeId;
      }
      return runningBoard;
    });
    if (lastInsertedId) {
      setBoardFocusNodeRequest({ nodeId: lastInsertedId, id: Date.now() });
    }
    setIgPulseState((prev) => ({
      ...prev,
      droppedSuggestionIds: Array.from(
        new Set([...(prev.droppedSuggestionIds || []), ...suggestions.map((s) => s.id)])
      ),
    }));
  };

  const handleDropIgPulseSuggestion = (suggestion: InstagramBoardSuggestion) => {
    const built = buildBoardNodeFromInstagramSuggestion(suggestion, 0, { x: 80, y: 120 });
    setPendingBoardImport({
      sourceLabel: 'Instagram Pulse',
      defaultBoardTitle: suggestion.title,
      nodeSpec: {
        kind: built.kind,
        title: built.title,
        content: built.content,
        platform: built.platform,
        highlights: built.highlights,
        width: built.width,
        height: built.height,
        accentColor: '#38bdf8',
        edgeLabel: 'IG Pulse',
      },
    });
    setIgPulseState((prev) => ({
      ...prev,
      droppedSuggestionIds: Array.from(
        new Set([...(prev.droppedSuggestionIds || []), suggestion.id])
      ),
    }));
  };

  const handleDropAllIgPulseSuggestions = (suggestions: InstagramBoardSuggestion[]) => {
    dropIgPulseSuggestionsInternal(suggestions);
  };

  // Video Analyzer -> MR Agent Board / MR Agent Chat / Notes / Studio Copilot
  const formatVideoAnalysisForTransfer = (
    analysis: VideoAnalysisResult | null,
    videoFile: File | null
  ): { title: string; body: string; highlights: string[] } => {
    const baseName = analysis?.fileName || videoFile?.name || 'Analyzed Video';
    if (!analysis) {
      return {
        title: baseName,
        body: `Uploaded video reference: ${baseName}${videoFile ? ` (${formatFileSizeLabel(videoFile.size)})` : ''}`,
        highlights: ['Uploaded Video Reference'],
      };
    }
    const shotsPreview = (analysis.shotByShot || [])
      .slice(0, 6)
      .map(
        (s) =>
          `• [${s.timestamp}] ${s.shotType}: ${s.visualDetail}${s.audioAndText ? ` — "${s.audioAndText}"` : ''} (${s.retentionPurpose})`
      )
      .join('\n');
    const adaptChecklist = (analysis.brandAdaptationChecklist || [])
      .slice(0, 5)
      .map((c) => `• ${c.elementFromVideo} → ${c.howToApplyToRevencoFilm}`)
      .join('\n');
    const body = [
      `SUMMARY (${analysis.estimatedDuration}): ${analysis.summary}`,
      `WHY IT WORKED: ${analysis.overallScoreWhyItWorked}`,
      `HOOK DECONSTRUCTION:\n• Visual: ${analysis.hookDeconstruction.visualHook}\n• Spoken: ${analysis.hookDeconstruction.spokenHook}\n• On-Screen Text: ${analysis.hookDeconstruction.onScreenTextStyle}\n• Audio/SFX: ${analysis.hookDeconstruction.audioAndSfxHook}`,
      `PACING & EDITING:\n• Cut Cadence: ${analysis.pacingAndEditing.averageCutCadence}\n• B-Roll Ratio: ${analysis.pacingAndEditing.bRollRatio}\n• Camera/Lighting: ${analysis.pacingAndEditing.cameraAndLighting}\n• Sound: ${analysis.pacingAndEditing.soundDesignAndMusic}\n• Retention Triggers: ${(analysis.pacingAndEditing.retentionTriggers || []).join('; ')}`,
      shotsPreview ? `SHOT-BY-SHOT BEATS:\n${shotsPreview}` : '',
      adaptChecklist ? `BRAND ADAPTATION CHECKLIST:\n${adaptChecklist}` : '',
    ]
      .filter(Boolean)
      .join('\n\n');
    const highlights = [
      analysis.hookDeconstruction.visualHook,
      analysis.hookDeconstruction.spokenHook,
      `Cut cadence: ${analysis.pacingAndEditing.averageCutCadence}`,
      analysis.overallScoreWhyItWorked,
    ]
      .filter(Boolean)
      .slice(0, 4);
    return { title: `Video Breakdown: ${baseName}`, body, highlights };
  };

  const handleTransferAnalyzerToBoard = async (payload: {
    boardId: string;
    groupId?: string;
    newGroupTitle?: string;
    openChat?: boolean;
    analysis: VideoAnalysisResult | null;
    videoFile: File | null;
    previewUrl: string | null;
  }) => {
    const targetBoard =
      aiBoards.find((b) => b.id === payload.boardId) ||
      aiBoards.find((b) => b.id === activeAiBoardId) ||
      aiBoards[0];
    if (!targetBoard) return;

    const { title, body, highlights } = formatVideoAnalysisForTransfer(
      payload.analysis,
      payload.videoFile
    );

    let localMediaId: string | undefined;
    let compressionLabel: string | undefined;
    let thumbnailDataUrl: string | undefined;

    if (payload.videoFile) {
      try {
        const compressed = await compressVideoFileForBoard(payload.videoFile, 'ultra');
        localMediaId = compressed.localMediaId;
        compressionLabel = compressed.badgeText;
        thumbnailDataUrl = compressed.posterDataUrl || compressed.frames[0]?.dataUrl;
      } catch {
        // If browser cannot re-encode video, still store original video blob if reasonably small
        if (payload.videoFile.size <= 35 * 1024 * 1024) {
          try {
            const mediaId = `vid-transfer-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
            await saveCompressedMediaBlob(mediaId, payload.videoFile);
            localMediaId = mediaId;
            compressionLabel = `${formatFileSizeLabel(payload.videoFile.size)} original`;
          } catch {
            // ignore IDB quota errors
          }
        }
      }
    }

    const nowIso = new Date().toISOString();
    handleUpdateAiBoard(targetBoard.id, (prev) => {
      let nextGroups = [...prev.groups];
      let targetGroup = payload.groupId
        ? nextGroups.find((g) => g.id === payload.groupId)
        : undefined;

      if (payload.newGroupTitle?.trim()) {
        const maxRight = nextGroups.reduce((m, g) => Math.max(m, g.x + g.width), 44);
        const createdGroup = {
          id: `grp-transfer-${Date.now()}`,
          icon: '🎬',
          title: payload.newGroupTitle.trim().slice(0, 64),
          subtitle: 'Transferred from Video Analyzer',
          x: Math.min(maxRight + 36, 980),
          y: 44,
          width: 390,
          height: 410,
          accentColor: '#2BB3C0',
          createdAt: nowIso,
        };
        nextGroups.push(createdGroup);
        targetGroup = createdGroup;
      } else if (!targetGroup) {
        targetGroup =
          nextGroups.find((g) => /inspir/i.test(g.title)) || nextGroups[0];
      }

      let spawnX = 80;
      let spawnY = 120;
      const cardHeight = localMediaId || thumbnailDataUrl ? 340 : 250;
      if (targetGroup) {
        const members = prev.nodes.filter((n) => {
          if (n.kind === 'chat') return false;
          const cx = n.x + n.width / 2;
          const cy = n.y + n.height / 2;
          return (
            cx >= targetGroup!.x &&
            cx <= targetGroup!.x + targetGroup!.width &&
            cy >= targetGroup!.y &&
            cy <= targetGroup!.y + targetGroup!.height
          );
        });
        const maxBottom = members.reduce(
          (m, n) => Math.max(m, n.y + n.height),
          targetGroup.y + 60
        );
        spawnX = targetGroup.x + 20;
        spawnY = members.length > 0 ? maxBottom + 18 : targetGroup.y + 72;
        const requiredHeight = Math.max(
          targetGroup.height,
          spawnY + cardHeight + 24 - targetGroup.y
        );
        nextGroups = nextGroups.map((g) =>
          g.id === targetGroup!.id ? { ...g, height: requiredHeight } : g
        );
      }

      const maxZ = Math.max(1, ...prev.nodes.map((n) => n.zIndex || 1)) + 1;
      const nodeId = `node-analyzer-${Date.now()}`;
      const newNode = {
        id: nodeId,
        kind: (localMediaId ? 'file' : 'note') as 'file' | 'note',
        title,
        x: spawnX,
        y: spawnY,
        width: 350,
        height: cardHeight,
        zIndex: maxZ,
        accentColor: '#2BB3C0',
        content: body,
        highlights,
        ...(localMediaId ? { localMediaId } : {}),
        ...(compressionLabel ? { compressionLabel } : {}),
        ...(thumbnailDataUrl ? { imageDataUrl: thumbnailDataUrl } : {}),
        ...(payload.videoFile ? { fileName: payload.videoFile.name, fileMimeType: payload.videoFile.type } : {}),
        createdAt: nowIso,
        updatedAt: nowIso,
      };

      const nextEdges = [...prev.edges];
      const primaryChat = prev.nodes.find((n) => n.kind === 'chat');
      if (primaryChat) {
        if (targetGroup) {
          const alreadyWired = nextEdges.some(
            (e) =>
              e.sourceType === 'group' &&
              e.sourceId === targetGroup!.id &&
              e.targetId === primaryChat.id
          );
          if (!alreadyWired) {
            nextEdges.push({
              id: `edge-transfer-${Date.now()}`,
              sourceId: targetGroup.id,
              sourceType: 'group',
              targetId: primaryChat.id,
              label: targetGroup.title,
            });
          }
        } else {
          nextEdges.push({
            id: `edge-transfer-${Date.now()}`,
            sourceId: nodeId,
            sourceType: 'node',
            targetId: primaryChat.id,
            label: 'Video Analysis',
          });
        }
      }

      return {
        ...prev,
        updatedAt: nowIso,
        groups: nextGroups,
        nodes: [...prev.nodes, newNode],
        edges: nextEdges,
      };
    });

    setActiveAiBoardId(targetBoard.id);
    if (payload.openChat) {
      setAiBoardExternalPrompt({
        id: Date.now(),
        toolMode: 'short-script',
        text: `Using the transferred Video Analysis "${title}" now wired to this board, break down our strongest 3 remix angles in my brand voice and draft a shot-by-shot script matching its pacing & retention mechanics.`,
      });
    }
    navigateTab('aiboard');
  };

  const handleTransferAnalyzerToNotes = (
    analysis: VideoAnalysisResult | null,
    videoFile: File | null
  ) => {
    const { title, body } = formatVideoAnalysisForTransfer(analysis, videoFile);
    handleCreateIdeaNote({
      title,
      content: body,
      category: 'film-idea',
      priority: 'important',
      remindAt: null,
      pinned: true,
    });
    navigateTab('notes');
  };

  const handleTransferAnalyzerToCopilot = (
    analysis: VideoAnalysisResult | null,
    videoFile: File | null
  ) => {
    const { title, body } = formatVideoAnalysisForTransfer(analysis, videoFile);
    handleSelectCopilotContext({
      kind: 'video',
      title,
      subtitle: 'Transferred from Video Analyzer',
      snippet: body.slice(0, 2600),
    });
    setMrCopilotOpen(true);
  };

  const handleUpdateAnalyzerResult = (updated: VideoAnalysisResult) => {
    setAnalyzerResult(updated);
    setSavedAnalyses((prev) => {
      const idx = prev.findIndex((item) => item.id === updated.id);
      if (idx === -1) return prev;
      const next = [...prev];
      next[idx] = updated;
      return next;
    });
  };

  const handleConfirmBoardImportNew = (boardTitle: string) => {
    if (!pendingBoardImport) return;
    const activeBrand = aiBoardBrands.find((b) => b.id === activeAiBrandId) || aiBoardBrands[0];
    const created = createCleanBoardWithImportedNode({
      title: boardTitle,
      brand: activeBrand,
      nodeSpec: pendingBoardImport.nodeSpec,
    });
    handleCreateAiBoard(created.board);
    setAiBoardSection('canvas');
    navigateTab('aiboard');
    setBoardFocusNodeRequest({ nodeId: created.importedNodeId, id: Date.now() });
    setPendingBoardImport(null);
    showBoardImportToast(`Created board "${created.board.title}"`);
  };

  const handleConfirmBoardImportExisting = (boardId: string) => {
    if (!pendingBoardImport) return;
    const targetBoard = aiBoards.find((b) => b.id === boardId && !b.deletedAt);
    if (!targetBoard) return;
    let importedNodeId = '';
    handleUpdateAiBoard(targetBoard.id, (prev) => {
      const placed = placeImportedNodeIntoExistingBoard(prev, pendingBoardImport.nodeSpec);
      importedNodeId = placed.importedNodeId;
      return placed.board;
    });
    setActiveAiBoardId(targetBoard.id);
    setAiBoardSection('canvas');
    navigateTab('aiboard');
    if (importedNodeId) {
      setBoardFocusNodeRequest({ nodeId: importedNodeId, id: Date.now() });
    }
    setPendingBoardImport(null);
    showBoardImportToast(`Added to "${targetBoard.title}"`);
  };

  const handleImportBlueprintToBoard = async (analysis: VideoAnalysisResult) => {
    const normalized = normalizeVisualBlueprintResult(analysis);
    const nowIso = new Date().toISOString();
    const bpData: VisualBlueprintBoardData = {
      sourceAnalysisId: normalized.id,
      videoTitle: normalized.fileName || 'Reference Video Blueprint',
      blueprintSummary: normalized.blueprintSummary!,
      critique: normalized.critique,
      scenes: normalized.scenes || [],
      ...(normalized.remixedConcept ? { remixedConcept: normalized.remixedConcept } : {}),
      ...(normalized.remixedVoiceover ? { remixedVoiceover: normalized.remixedVoiceover } : {}),
      importedAtIso: nowIso,
    };

    const summaryText = formatVisualBlueprintForCopilotMention(bpData).slice(0, 3600);
    setPendingBoardImport({
      sourceLabel: 'Video Analyzer',
      defaultBoardTitle: bpData.videoTitle,
      nodeSpec: {
        kind: 'visual-blueprint',
        title: `Blueprint: ${bpData.videoTitle}`,
        content: summaryText,
        width: 370,
        height: 285,
        accentColor: '#38bdf8',
        edgeLabel: 'Visual Blueprint',
        highlights: [
          `${bpData.blueprintSummary.totalCuts} visual cuts · ${bpData.blueprintSummary.averageShotLengthSec}s avg`,
          `${bpData.blueprintSummary.hookCutsFirst3Sec} hook cuts (<3s)`,
          bpData.remixedConcept ? `Remix: ${bpData.remixedConcept}` : bpData.blueprintSummary.pacingStyle,
        ].filter(Boolean),
        visualBlueprintData: bpData,
      },
    });
  };

  const handleAskCopilotAboutBlueprint = (node: AiBoardNode) => {
    const bp = node.visualBlueprintData;
    const rawTitle = (bp?.videoTitle || node.title || 'Visual Blueprint')
      .replace(/^Blueprint:\s*/i, '')
      .replace(/[@\r\n]+/g, ' ')
      .trim()
      .slice(0, 48);
    const cleanTitle = rawTitle || 'Visual Blueprint';
    const summarySnippet = bp
      ? formatVisualBlueprintForCopilotMention(bp).slice(0, 2400)
      : node.content.slice(0, 2400);

    handleSelectCopilotContext({
      kind: 'visual-blueprint',
      id: node.id,
      title: bp?.videoTitle || node.title,
      subtitle: bp
        ? `${bp.blueprintSummary.totalCuts} cuts · ${bp.blueprintSummary.averageShotLengthSec}s avg cut`
        : 'Visual Blueprint Card',
      snippet: summarySnippet,
    });
    setMrCopilotOpen(false);
    setBoardMobileTabRequest({ tab: 'chat', id: Date.now() });
    setCopilotPendingMode({
      id: Date.now(),
      mode: 'general',
      draftPrefill: `@Blueprint: ${cleanTitle} `,
    });
  };

  const handleSendCopilotVideoToInspiration = (video: ReferenceVideoItem) => {
    const activeBrand = aiBoardBrands.find((b) => b.id === activeAiBrandId) || aiBoardBrands[0];
    const embedInfo = resolveVideoEmbedInfo(video.sourceUrl);
    const liveThumb = video.thumbnailUrl || embedInfo.thumbnailUrl;
    setPendingBoardImport({
      sourceLabel: 'YouTuMax AI Agent',
      defaultBoardTitle: video.title,
      nodeSpec: {
        kind: 'link',
        title: video.title,
        content: `Creator: ${video.creatorHandle}\nHook: ${video.openingHook}\n${activeBrand?.name || 'Brand'} Fit: ${video.voiceFitReason}`,
        platform: video.platform,
        creatorHandle: video.creatorHandle,
        ...(video.sourceUrl ? { sourceUrl: video.sourceUrl } : {}),
        ...(liveThumb
          ? { thumbnailUrl: liveThumb }
          : { imageDataUrl: buildReferenceVideoPosterSvgDataUrl(video) }),
        ...(video.viewsLabel ? { viewsLabel: video.viewsLabel } : {}),
        width: 355,
        height: 295,
        accentColor: '#38bdf8',
        edgeLabel: 'Reference Video',
      },
    });
  };

  const handleDropCopilotReplyToBoard = (title: string, content: string) => {
    setPendingBoardImport({
      sourceLabel: 'YouTuMax AI Agent',
      defaultBoardTitle: title,
      nodeSpec: {
        kind: 'output',
        title,
        content,
        width: 350,
        height: 225,
        accentColor: '#38bdf8',
        edgeLabel: 'Copilot Strategy',
      },
    });
  };

  const copilotMentionCatalog = useMemo(
    () =>
      buildWorkspaceMentionCatalog({
        board: aiBoards.find((b) => b.id === activeAiBoardId) || aiBoards[0] || null,
        scripts: savedScripts,
        brainstormSessions: brainstormHistory,
        carouselDecks,
        ideaNotes,
        vaultItems: aiBoardVault,
      }),
    [aiBoards, activeAiBoardId, savedScripts, brainstormHistory, carouselDecks, ideaNotes, aiBoardVault]
  );

  const localWorkspaceSearchAssets = useMemo<WorkspaceSearchMatch[]>(() => {
    const out: WorkspaceSearchMatch[] = [];

    for (const script of savedScripts) {
      if (!script?.id) continue;
      out.push({
        id: script.id,
        type: 'script',
        title: script.title || 'Untitled Script',
        subtitle: `${script.format || script.productionFormat || 'talking_head'} · ${script.timeline?.length || 0} beats`,
        payload: {
          format: script.format || script.productionFormat,
          full_spoken_script:
            script.full_spoken_script ||
            (script.timeline || [])
              .map((b) => b.spokenScript)
              .filter(Boolean)
              .join('\n\n'),
          timeline: script.timeline,
        },
      });
    }

    for (const tpl of [...aiCustomTemplates, ...BOARD_TEMPLATES]) {
      if (!tpl?.id) continue;
      out.push({
        id: tpl.id,
        type: 'template',
        title: tpl.title,
        subtitle: `${tpl.category} · ${tpl.formatLabel}`,
        payload: {
          category: tpl.category,
          format: tpl.formatLabel,
          description: tpl.description,
          structure: Array.isArray(tpl.groupNames) ? tpl.groupNames.join(' -> ') : '',
          prompt: tpl.starterPrompt,
        },
      });
    }

    for (const pr of sharedCustomPrompts) {
      if (!pr?.id) continue;
      out.push({
        id: pr.id,
        type: 'template',
        title: pr.label,
        subtitle: `${pr.command} · ${pr.category}`,
        payload: {
          command: pr.command,
          description: pr.description,
          prompt: pr.promptText,
        },
      });
    }

    for (const item of aiBoardVault) {
      if (!item?.id) continue;
      out.push({
        id: item.id,
        type: 'hook',
        title: item.title,
        subtitle: `${item.kind.toUpperCase()} · ${item.platform}`,
        payload: {
          content: item.content,
          whyItWorks: item.whyItWorks,
          platform: item.platform,
          sourceUrl: item.sourceUrl,
        },
      });
    }

    const activeBoardObj = aiBoards.find((b) => b.id === activeAiBoardId) || aiBoards[0];
    if (activeBoardObj) {
      for (const node of activeBoardObj.nodes) {
        if (!node?.id) continue;
        out.push({
          id: node.id,
          type: 'board_item',
          title: node.title || 'Board Note',
          subtitle: `${node.platform || node.kind} · ${activeBoardObj.title}`,
          payload: {
            content: node.content,
            highlights: node.highlights,
            sourceUrl: node.sourceUrl,
          },
        });
      }
    }

    for (const task of calendarTasks) {
      if (!task?.id) continue;
      out.push({
        id: task.id,
        type: 'timeline',
        title: task.title,
        subtitle: `${task.category} · ${task.dateKey}${task.completed ? ' · Done' : ''}`,
        payload: {
          date: task.dateKey,
          category: task.category,
          status: task.completed ? 'completed' : 'scheduled',
          notes: task.notes || '',
        },
      });
    }

    for (const note of ideaNotes) {
      if (!note?.id) continue;
      out.push({
        id: note.id,
        type: 'timeline',
        title: note.title || 'Priority Note',
        subtitle: `Priority Note · ${note.category}`,
        payload: {
          content: note.content,
          category: note.category,
          status: note.status,
        },
      });
    }

    return out;
  }, [
    savedScripts,
    aiCustomTemplates,
    sharedCustomPrompts,
    aiBoardVault,
    aiBoards,
    activeAiBoardId,
    calendarTasks,
    ideaNotes,
  ]);

  const fullWorkspaceSummary = useMemo(
    () =>
      buildFullWorkspaceContextSnapshot({
        boards: aiBoards,
        activeBoardId: activeAiBoardId,
        brands: aiBoardBrands,
        activeBrandId: activeAiBrandId,
        vaultItems: aiBoardVault,
        studioPosts: aiStudioPosts.map((p) => ({
          id: p.id,
          title: p.title,
          status: p.status,
          targetChannels: p.targetChannels,
          scheduledDateKey: p.scheduledDateKey,
          content: p.postText,
        })),
        customTemplates: aiCustomTemplates.map((t) => ({
          id: t.id,
          title: t.title,
          category: t.category,
          formatLabel: t.formatLabel,
        })),
        ideaNotes: ideaNotes.map((n) => ({
          id: n.id,
          title: n.title,
          content: n.content,
          category: n.category,
          pinned: n.pinned,
          updatedAt: n.updatedAt,
        })),
        scripts: savedScripts,
        activeScriptId,
        carouselDecks,
        scoutedVideos: aiScoutedVideos.map((v) => ({
          title: v.title,
          creatorHandle: v.creatorHandle,
          platform: v.platform,
          sourceUrl: v.sourceUrl,
          openingHook: v.openingHook,
          visualFormula: v.visualFormula,
        })),
        igPulseSnapshot: igPulseState.latestSnapshot
          ? {
              username: igPulseState.latestSnapshot.username,
              followersCount: igPulseState.latestSnapshot.followersCount,
              totalViews: igPulseState.latestSnapshot.totalViews,
              totalLikes: igPulseState.latestSnapshot.totalLikes,
              avgEngagementRate: igPulseState.latestSnapshot.avgEngagementRate,
              recentPosts: igPulseState.latestSnapshot.recentPosts.map((p) => ({
                shortcode: p.shortcode,
                title: p.title,
                viewCount: p.viewCount,
                likeCount: p.likeCount,
                isVideo: p.isVideo,
              })),
            }
          : null,
        brainstormSessions: brainstormHistory.map((b) => ({
          rawThought: b.rawThought,
          ideas: b.ideas.map((id) => ({
            title: id.title,
            contrarianAngle: id.contrarianAngle,
          })),
        })),
        calendarTasks: calendarTasks.map((t) => ({
          id: t.id,
          title: t.title,
          dateKey: t.dateKey,
          completed: t.completed,
        })),
        scriptLearnings: scriptLearnings.map((l) => ({
          title: l.title,
          verdictSummary: l.verdictSummary,
          hookFormulaLearned: l.hookFormulaLearned,
          reusableRulesForAI: l.reusableRulesForAI,
        })),
      }),
    [
      aiBoards,
      activeAiBoardId,
      aiBoardBrands,
      activeAiBrandId,
      aiBoardVault,
      aiStudioPosts,
      aiCustomTemplates,
      aiScoutedVideos,
      igPulseState.latestSnapshot,
      brainstormHistory,
      ideaNotes,
      savedScripts,
      activeScriptId,
      carouselDecks,
      calendarTasks,
      scriptLearnings,
    ]
  );

  const handleExecuteCopilotActions = (actions: CopilotWorkspaceAction[]) => {
    const nowIso = new Date().toISOString();
    const activeBrand = aiBoardBrands.find((b) => b.id === activeAiBrandId) || aiBoardBrands[0];
    const scheduleInfo = getUpcomingWeekScheduleBlock();

    const validSubSections = new Set<BoardWorkspaceSection>([
      'canvas',
      'videos',
      'ig-pulse',
      'prompts',
      'boards',
      'vault',
      'studio',
      'templates',
      'deleted',
    ]);

    for (const act of actions) {
      if (act.type === 'save_to_vault') {
        const lowerTitle = `${act.title} ${(act.tags || []).join(' ')}`.toLowerCase();
        const inferredVaultKind: VaultItemKind =
          act.vaultKind ||
          (act.sourceUrl
            ? 'video'
            : lowerTitle.includes('hook') || lowerTitle.includes('cold open')
              ? 'hook'
              : lowerTitle.includes('carousel') || lowerTitle.includes('slide')
                ? 'carousel'
                : lowerTitle.includes('creator') || act.creatorHandle
                  ? 'creator'
                  : 'note');
        handleAddAiVaultItem({
          id: `vault-copilot-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
          brandId: activeBrand?.id || DEFAULT_OTTERCREW_BRAND_ID,
          kind: inferredVaultKind,
          title: act.title,
          platform: act.platform || 'instagram',
          ...(act.sourceUrl ? { sourceUrl: act.sourceUrl } : {}),
          ...(act.creatorHandle ? { creatorHandle: act.creatorHandle } : {}),
          content: act.content || act.title,
          whyItWorks: act.whyItWorks || 'Generated & saved by YouTuMax AI Agent',
          tags: act.tags && act.tags.length > 0 ? act.tags : ['copilot', inferredVaultKind],
          createdAt: nowIso,
          updatedAt: nowIso,
        });
      } else if (act.type === 'create_board_group') {
        const targetBoard = aiBoards.find((b) => b.id === activeAiBoardId) || aiBoards[0];
        if (targetBoard) {
          handleUpdateAiBoard(targetBoard.id, (prev) => {
            const maxX = prev.groups.reduce((m, g) => Math.max(m, g.x + g.width), 40);
            const newGrpX = prev.groups.length > 0 ? maxX + 48 : 80;
            const newGrpY = 80;
            const grpTitle = act.groupTitle || act.title || 'New Strategy Group';
            const grpId = `grp-cp-${Date.now()}-${Math.random().toString(36).slice(2, 5)}`;
            const maxZ = Math.max(1, ...prev.nodes.map((n) => n.zIndex || 1)) + 1;
            const starterNode = act.content
              ? [
                  {
                    id: `node-cpgrp-${Date.now()}-${Math.random().toString(36).slice(2, 5)}`,
                    kind: (act.cardKind || 'note') as 'note' | 'link' | 'output',
                    title: act.title || grpTitle,
                    x: newGrpX + 20,
                    y: newGrpY + 72,
                    width: 340,
                    height: 210,
                    zIndex: maxZ,
                    accentColor: '#2BB3C0',
                    content: act.content,
                    createdAt: nowIso,
                    updatedAt: nowIso,
                  },
                ]
              : [];
            const nextBoard: AiBoard = {
              ...prev,
              updatedAt: nowIso,
              groups: [
                ...prev.groups,
                {
                  id: grpId,
                  title: grpTitle,
                  x: newGrpX,
                  y: newGrpY,
                  width: 390,
                  height: starterNode.length > 0 ? 330 : 280,
                  accentColor: '#2BB3C0',
                  createdAt: nowIso,
                },
              ],
              nodes: [...prev.nodes, ...starterNode],
            };
            return wireAllBoardSourcesToChat(nextBoard, undefined, nowIso);
          });
        }
      } else if (act.type === 'create_strategy_board') {
        const created = createDefaultGuidedBoard({
          brand: activeBrand,
          boardCount: aiBoards.filter((b) => !b.deletedAt).length + 1,
        });
        const customized: AiBoard = {
          ...created,
          title: act.title || created.title,
          description: act.whyItWorks || act.content?.slice(0, 180) || created.description,
          nodes: act.content
            ? [
                ...created.nodes,
                {
                  id: `node-cpboard-${Date.now()}`,
                  kind: 'note',
                  title: `${act.title} — Campaign Brief`,
                  x: (created.groups[0]?.x ?? 80) + 20,
                  y: (created.groups[0]?.y ?? 80) + 74,
                  width: 340,
                  height: 220,
                  zIndex: 10,
                  accentColor: '#38bdf8',
                  content: act.content,
                  createdAt: nowIso,
                  updatedAt: nowIso,
                },
              ]
            : created.nodes,
        };
        const wired = wireAllBoardSourcesToChat(customized, undefined, nowIso);
        handleCreateAiBoard(wired);
        setAiBoardSection('canvas');
        setAiBoardSectionLabel('Active Board');
      } else if (act.type === 'create_studio_post') {
        const channels =
          act.studioChannels && act.studioChannels.length > 0
            ? act.studioChannels
            : [act.platform && act.platform !== 'other' ? act.platform : 'instagram'];
        handleSaveStudioPost({
          id: `studio-cp-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
          brandId: activeBrand?.id || DEFAULT_OTTERCREW_BRAND_ID,
          boardId: activeAiBoardId,
          title: act.title,
          postText: act.content || act.whyItWorks || act.title,
          status: act.scheduledDateKey || act.targetDateKey ? 'scheduled' : 'draft',
          targetChannels: channels,
          ...(act.scheduledDateKey || act.targetDateKey
            ? { scheduledDateKey: act.scheduledDateKey || act.targetDateKey }
            : {}),
          createdAt: nowIso,
          updatedAt: nowIso,
        });
      } else if (act.type === 'create_board_template') {
        const rawCat = (act.niche || '').toLowerCase();
        const category: BoardTemplate['category'] = rawCat.includes('funnel') || rawCat.includes('sales')
          ? 'Sales'
          : rawCat.includes('carousel')
            ? 'Carousels'
            : rawCat.includes('youtube')
              ? 'YouTube'
              : rawCat.includes('ad') || rawCat.includes('hook')
                ? 'Ads & Hooks'
                : rawCat.includes('newsletter') || rawCat.includes('vsl')
                  ? 'Newsletters & VSLs'
                  : rawCat.includes('copy')
                    ? 'Copywriting'
                    : rawCat.includes('reel') || rawCat.includes('tiktok')
                      ? 'IG Reels / TikTok'
                      : 'Marketing';
        handleSaveCustomBoardTemplate({
          id: `tpl-cp-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
          title: act.title,
          category,
          formatLabel: 'Custom AI Template',
          description:
            act.whyItWorks ||
            `Custom workflow template generated by YouTuMax AI Agent for ${activeBrand?.name || 'your brand'}.`,
          starterPrompt:
            act.content || `Use all connected notes and inspiration to execute "${act.title}".`,
          groupNames: [act.groupTitle || 'Inspiration & Swipes', 'Execution & Hooks'],
          sampleCardTitle: `${act.title} — Blueprint`,
          sampleCardContent: act.content || act.whyItWorks || act.title,
          toolMode: 'chat',
          tags: act.tags && act.tags.length > 0 ? act.tags : ['custom', 'copilot'],
          authorName: activeBrand?.name || 'Creator Studio',
        });
      } else if (act.type === 'create_brand_profile') {
        const cleanHandle = (act.creatorHandle || `@${act.title.toLowerCase().replace(/[^a-z0-9]+/g, '')}`).slice(0, 40);
        const newBrand: BrandProfile = {
          id: `brand-cp-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
          name: act.title,
          handle: cleanHandle.startsWith('@') ? cleanHandle : `@${cleanHandle}`,
          niche: act.niche || activeBrand?.niche || 'Creator Storytelling',
          avatarColor: '#2BB3C0',
          socialLinks: { instagram: '', youtube: '', tiktok: '', linkedin: '', website: '' },
          voiceSummary: act.voiceSummary || act.content || activeBrand?.voiceSummary || 'Sharp, practical, authentic creator voice.',
          toneAttributes: act.tags && act.tags.length > 0 ? act.tags : ['Direct', 'Visual-First', 'Authentic'],
          speakingStyle: activeBrand?.speakingStyle || 'Punchy spoken cadence with visual proof.',
          topPhrases: act.tags && act.tags.length > 0 ? act.tags : ['Show proof first', 'Cut the fluff'],
          targetAudience: activeBrand?.targetAudience || 'Ambitious creators & builders',
          coreOffer: act.whyItWorks || activeBrand?.coreOffer || 'Signature content ecosystem',
          avoidRules: ['Generic AI hype', 'Clickbait without payoff'],
          sampleScripts: [],
          createdAt: nowIso,
          updatedAt: nowIso,
        };
        handleSaveAiBrand(newBrand);
        setActiveAiBrandId(newBrand.id);
      } else if (act.type === 'create_board_card') {
        const targetBoard = aiBoards.find((b) => b.id === activeAiBoardId && !b.deletedAt) || aiBoards[0];
        if (targetBoard) {
          let insertedId = '';
          handleUpdateAiBoard(targetBoard.id, (prev) => {
            const placed = placeImportedNodeIntoExistingBoard(prev, {
              kind: act.cardKind || 'note',
              title: act.title,
              content: act.content || act.whyItWorks || act.title,
              ...(act.sourceUrl ? { sourceUrl: act.sourceUrl } : {}),
              width: 350,
              height: 225,
              accentColor: '#38bdf8',
              edgeLabel: act.groupTitle || 'Agent Card',
            });
            insertedId = placed.importedNodeId;
            return placed.board;
          });
          if (insertedId) {
            setBoardFocusNodeRequest({ nodeId: insertedId, id: Date.now() });
          }
          showBoardImportToast(`Added "${act.title}" to "${targetBoard.title}"`);
        }
      } else if (act.type === 'wire_all_board_sources') {
        const targetBoard = aiBoards.find((b) => b.id === activeAiBoardId) || aiBoards[0];
        if (targetBoard) {
          handleUpdateAiBoard(targetBoard.id, (prev) =>
            wireAllBoardSourcesToChat(prev, undefined, nowIso)
          );
        }
      } else if (act.type === 'create_idea_note') {
        handleCreateIdeaNote({
          title: act.title,
          content: act.content || act.whyItWorks || act.title,
          category: 'film-idea',
          priority: 'important',
          remindAt: null,
          pinned: true,
        });
      } else if (act.type === 'create_script_draft') {
        handleCreateScriptFromAiBoard(act.title, act.content || act.title);
        const dateKey = act.targetDateKey || act.scheduledDateKey;
        if (dateKey) {
          handleScheduleCalendarFromAiBoard({
            dateKey,
            title: act.title,
            notes: act.content || 'Scheduled by YouTuMax AI Agent',
          });
        }
      } else if (act.type === 'move_or_schedule_item') {
        const targetDateKey =
          act.targetDateKey || act.scheduledDateKey || scheduleInfo.nextMondayKey;
        const query = (
          act.sourceItemTitle ||
          act.title ||
          copilotContext?.title ||
          savedScripts[0]?.title ||
          'Script Shoot'
        )
          .trim()
          .toLowerCase();

        // 1. Check if an existing calendarTask matches
        const existingTask =
          calendarTasksRef.current.find(
            (t) =>
              (copilotContext?.kind === 'calendar-task' && t.id === copilotContext.id) ||
              t.title.toLowerCase().includes(query) ||
              query.includes(t.title.toLowerCase())
          ) || null;

        if (existingTask) {
          handleUpdateCalendarTask(existingTask.id, {
            dateKey: targetDateKey,
            ...(act.content ? { notes: act.content.slice(0, 1000) } : {}),
          });
        } else {
          // 2. Match against savedScripts or carouselDecks and create/move onto targetDateKey
          const matchedScript =
            savedScripts.find(
              (s) =>
                (copilotContext?.kind === 'script' && s.id === copilotContext.id) ||
                s.title.toLowerCase().includes(query) ||
                query.includes(s.title.toLowerCase())
            ) || savedScripts[0];

          const itemTitle =
            act.sourceItemTitle ||
            matchedScript?.title ||
            copilotContext?.title ||
            act.title ||
            'Scheduled Script';

          handleCreateCalendarTask({
            dateKey: targetDateKey,
            title: itemTitle,
            notes:
              act.content ||
              (matchedScript ? `Linked script: ${matchedScript.title} (${matchedScript.targetLength})` : 'Moved by YouTuMax AI Agent'),
            category: 'post',
            priority: 'important',
            ...(matchedScript ? { linkedScriptId: matchedScript.id } : {}),
          });
        }
        setHomeFocusedDateKey(targetDateKey);
      } else if (act.type === 'create_carousel_draft') {
        handleCreateCarouselFromAiBoard(act.title, act.content || act.title);
      } else if (act.type === 'schedule_calendar_post') {
        const targetDate = act.scheduledDateKey || act.targetDateKey || scheduleInfo.todayKey;
        handleScheduleCalendarFromAiBoard({
          dateKey: targetDate,
          title: act.title,
          notes: act.content || act.whyItWorks || 'Scheduled via YouTuMax AI Agent',
        });
        setHomeFocusedDateKey(targetDate);
      } else if (act.type === 'run_brainstorm') {
        const rawBody = act.content || act.whyItWorks || act.title;
        handleCreateIdeaNote({
          title: `Brainstorm: ${act.title}`,
          content: rawBody,
          category: 'film-idea',
          priority: 'important',
          remindAt: null,
          pinned: true,
        });
        const lines = rawBody
          .split('\n')
          .map((l) => l.replace(/^[\-*#\d.)\s]+/, '').trim())
          .filter((l) => l.length > 8);
        const sessionIdeas: BrainstormIdea[] = (lines.length > 0 ? lines.slice(0, 4) : [act.title]).map(
          (line, idx) => ({
            id: `bs-cp-${Date.now()}-${idx}`,
            title: line.slice(0, 90),
            subtitle: `YouTuMax AI Agent Brainstorm Concept #${idx + 1}`,
            contrarianAngle: line,
            visualHookConcept: 'High-contrast 0-3s visual pattern interrupt + tight talking-head cut',
            secretSauceTwist: 'Anchored to active Brand Voice DNA and wired board context',
            whyOriginal: 'Synthesized live from Brand Voice DNA and wired workspace context',
            nextDayBridge: 'Save this breakdown for Part 2',
            targetLength: '45s',
          })
        );
        const newSession: BrainstormSession = {
          id: `bs-session-cp-${Date.now()}`,
          rawThought: act.title,
          niche: activeBrand?.niche || 'Filmmaking & Visual Storytelling',
          questions: [],
          ideas: sessionIdeas,
          updatedAt: nowIso,
        };
        setBrainstormHistory((prev) => [newSession, ...prev].slice(0, 30));
      } else if (act.type === 'activate_or_train_skill') {
        const needle = (act.skillName || act.title || '').toLowerCase();
        const existingSkill = aiCustomSkills.find(
          (s) =>
            s.name.toLowerCase().includes(needle) ||
            needle.includes(s.name.toLowerCase())
        );
        if (existingSkill) {
          setActiveAiSkillId(existingSkill.id);
        } else {
          const newSkill = sanitizeCustomSkillForCloud({
            id: `skill-${Date.now()}`,
            name: act.skillName || act.title || 'Custom Specialist Skill',
            tagline: 'Trained directly from YouTuMax AI Agent conversation',
            userPrompt: act.skillPrompt || act.content || act.title,
            scope: 'today',
            dateKey: nowIso.slice(0, 10),
            researchSummary:
              act.content ||
              `Acting as an elite specialist in ${act.skillName || act.title}: combining domain mastery, signature visual/verbal frameworks, and high-retention execution.`,
            corePrinciples: [
              `Operate at top-1% practitioner level in ${act.skillName || act.title}.`,
              'Ground every hook, scene, and spoken line in concrete sensory proof.',
              'Match the creator Brand Voice DNA seamlessly.',
            ],
            frameworks: [
              {
                title: `${act.skillName || act.title} Execution Loop`,
                steps: ['Hook & Sensory Setup', 'Core Specialist Mechanism', 'Visual/Verbal Payoff'],
              },
            ],
            signatureTechniques: ['High-contrast opening tension', 'Precision pacing & rhythm'],
            antiPatterns: ['Generic surface-level advice', 'Robotic AI filler'],
            createdAt: nowIso,
            updatedAt: nowIso,
          });
          handleSaveTrainedSkill(newSkill, true);
        }
      } else if (act.type === 'navigate_view' && act.targetView) {
        const v = act.targetView.toLowerCase();
        const sub = (act.targetSubSection || '').toLowerCase() as BoardWorkspaceSection;
        if (v === 'aiboard') {
          if (sub && validSubSections.has(sub)) {
            setAiBoardSection(sub);
          }
          navigateTab('aiboard');
        } else if (v === 'studio') {
          if (sub === ('pipeline' as unknown as BoardWorkspaceSection)) {
            setStudioViewMode('pipeline');
            navigateTab('studio');
          } else if (sub === ('editor' as unknown as BoardWorkspaceSection)) {
            setStudioViewMode('editor');
            navigateTab('studio', { studioScreen: 'editor' });
          } else {
            navigateTab('studio');
          }
        } else if (
          v === 'home' ||
          v === 'brainstorm' ||
          v === 'notes' ||
          v === 'storyboard' ||
          v === 'carousels' ||
          v === 'analyzer' ||
          v === 'sound'
        ) {
          navigateTab(v as ActiveTab);
        } else if (v === 'vault' || v === 'library') {
          if (sub === 'vault') {
            setAiBoardSection('vault');
            navigateTab('aiboard');
          } else {
            navigateTab('library', { libraryTab: 'vault' });
          }
        }
      }
    }
  };

  const copilotActiveViewContext = useMemo(() => {
    const viewLabel =
      activeTab === 'aiboard'
        ? !aiBoardSectionLabel ||
          aiBoardSectionLabel === 'AI Agent Board' ||
          aiBoardSectionLabel === 'Active Board'
          ? 'AI Agent Board'
          : `AI Agent Board · ${aiBoardSectionLabel}`
        : activeTab === 'videoradar'
          ? appT('workspace:activeViews.videoRadarFeed')
          : activeTab === 'tracked'
            ? 'Tracked Creators'
            : activeTab === 'schedule' || activeTab === 'home'
              ? 'Schedule & Focus · Planner'
              : activeTab === 'notes'
                ? 'Schedule & Focus · Priority Notes'
                : activeTab === 'performance'
                  ? 'My Channel Performance'
                  : activeTab === 'vault' || activeTab === 'library'
                    ? 'Saved Vault & Hooks'
                    : activeTab === 'profile'
                      ? 'Profile & Brand DNA'
                      : activeTab === 'system-status'
                        ? 'System Status'
                        : activeTab === 'studio'
                          ? 'Script Studio · Editor'
                          : activeTab === 'carousels'
                            ? 'Carousel Studio'
                            : activeTab === 'analyzer'
                              ? analyzerMode === 'script-learning'
                                ? 'Script Analyzer · Learnings'
                                : 'Video Analyzer · Breakdown'
                              : String(activeTab).toUpperCase();
    const activeCarousel =
      carouselDecks.find((d) => d.id === activeCarouselDeckId) || carouselDecks[0] || null;
    return buildActiveViewContext({
      activePage: activeTab,
      activeViewLabel: viewLabel,
      activeScript,
      activeVisualBlueprint: analyzerResult,
      activeVisualBlueprintId: analyzerResult?.id || null,
      activeVisualBlueprintTitle:
        analyzerResult?.fileName || analyzerResult?.remixedConcept || null,
      activeCarousel,
      selectedContext: copilotContext
        ? {
            kind: copilotContext.kind,
            id: copilotContext.id,
            title: copilotContext.title,
            summary: copilotContext.snippet,
          }
        : null,
    });
  }, [
    activeTab,
    aiBoardSectionLabel,
    analyzerMode,
    activeScript,
    analyzerResult,
    carouselDecks,
    activeCarouselDeckId,
    copilotContext,
  ]);

  const copilotUndoSnapshotsRef = useRef<
    Map<
      string,
      {
        savedScripts: ScriptBlueprint[];
        activeScriptId: string;
        calendarTasks: CalendarPlanItem[];
        productionBoards: ProductionBoard[];
        carouselDecks: CarouselDeck[];
        activeCarouselDeckId: string;
        analyzerResult: VideoAnalysisResult | null;
        aiBoards: AiBoard[];
        aiStudioPosts: StudioPostProject[];
        creatorMemory: CreatorMemoryStore;
        createdScriptIds: string[];
        updatedScriptPreImages: ScriptBlueprint[];
        createdCarouselIds: string[];
        updatedCarouselPreImages: CarouselDeck[];
      }
    >
  >(new Map());

  const handleApplyCopilotAgentMutations = (
    mutations: CopilotStructuredMutation[]
  ): { undoSnapshotId?: string; undoLabel?: string } | void => {
    if (!Array.isArray(mutations) || mutations.length === 0) return;
    const undoSnapshotId = `undo-c2-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
    const preScriptsSnapshot = JSON.parse(JSON.stringify(savedScriptsRef.current)) as ScriptBlueprint[];
    const preCalendarSnapshot = JSON.parse(JSON.stringify(calendarTasksRef.current)) as CalendarPlanItem[];
    const preBoardsSnapshot = JSON.parse(JSON.stringify(productionBoardsRef.current)) as ProductionBoard[];
    const preCarouselsSnapshot = JSON.parse(JSON.stringify(carouselDecksRef.current)) as CarouselDeck[];
    const createdScriptIds: string[] = [];
    const updatedScriptPreImages: ScriptBlueprint[] = [];
    const createdCarouselIds: string[] = [];
    const updatedCarouselPreImages: CarouselDeck[] = [];

    const nowIso = new Date().toISOString();

    for (const mut of mutations) {
      if (mut.kind === 'upsert_script' && mut.scriptPayload) {
        const sp = mut.scriptPayload;
        const timeline: ScriptBlueprint['timeline'] = (sp.beats || []).map((b, idx) => ({
          id: `beat-${idx + 1}-${Date.now()}`,
          timeSegment: b.timeRange || `${idx * 3}-${(idx + 1) * 3}s`,
          section: idx === 0 ? 'Hook' : idx === (sp.beats?.length || 1) - 1 ? 'Payoff & CTA' : `Beat ${idx + 1}`,
          visualCue: [b.visualCue || 'Medium shot', b.bRollIdeas ? `B-Roll: ${b.bRollIdeas}` : '']
            .filter(Boolean)
            .join(' · '),
          onScreenText: b.onScreenText || '',
          spokenScript: b.spokenLine || '',
          ...(b.cameraAndFraming ? { cameraAndFraming: b.cameraAndFraming } : {}),
          ...(b.actionAndLighting ? { actionAndLighting: b.actionAndLighting } : {}),
          ...(b.audioOrCutCue ? { audioOrCutCue: b.audioOrCutCue } : {}),
          ...(b.voiceover ? { voiceover: b.voiceover } : {}),
          ...(b.notesOrDeliverable ? { notesOrDeliverable: b.notesOrDeliverable } : {}),
        }));
        const firstBeat = timeline[0];

        // Strict separation: ONLY update an existing script when mut.isUpdate === true AND an explicit targetId matches.
        // create_script (isUpdate !== true) ALWAYS mints a brand-new unique scriptId so it can NEVER overwrite activeScriptId.
        const existing =
          mut.isUpdate === true && (mut.targetId || sp.id)
            ? savedScriptsRef.current.find((s) => s.id === (mut.targetId || sp.id))
            : undefined;

        if (existing) {
          updatedScriptPreImages.push(buildImmutableScriptPreImage(existing));
          const updated: ScriptBlueprint = {
            ...existing,
            title: sp.title || existing.title,
            targetLength: sp.targetLength || existing.targetLength,
            goal: sp.episodeGoal || existing.goal,
            ...(sp.productionFormat ? { productionFormat: sp.productionFormat } : {}),
            ...(sp.audioDirection ? { audioDirection: sp.audioDirection } : {}),
            textHooks: firstBeat
              ? [
                  {
                    id: `hook-c2-${Date.now()}`,
                    style: 'curious',
                    label: 'Voice-DNA Hook',
                    text: firstBeat.onScreenText || firstBeat.spokenScript || sp.title,
                  },
                  ...(existing.textHooks || []).slice(1, 3),
                ]
              : existing.textHooks,
            timeline: timeline.length > 0 ? timeline : existing.timeline,
            updatedAt: nowIso,
          };
          handleUpdateScript(updated);
          handleSelectScript(updated.id);
        } else {
          const freshId =
            sp.id && !savedScriptsRef.current.some((s) => s.id === sp.id)
              ? sp.id
              : `script-agent-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
          const maxDay = savedScriptsRef.current.reduce((m, s) => Math.max(m, s.dayNumber || 0), 0);
          const blank = createBlankBlueprint(maxDay + 1);
          const created: ScriptBlueprint = {
            ...blank,
            id: freshId,
            title: sp.title || 'Voice-DNA Script Draft',
            targetLength: sp.targetLength || '30s',
            goal: sp.episodeGoal || sp.title || 'High-retention short-form episode',
            ...(sp.productionFormat ? { productionFormat: sp.productionFormat } : {}),
            ...(sp.audioDirection ? { audioDirection: sp.audioDirection } : {}),
            productionStage: 'scripted',
            textHooks: [
              {
                id: `hook-c2-${Date.now()}`,
                style: 'curious',
                label: 'Voice-DNA Hook',
                text: firstBeat?.onScreenText || firstBeat?.spokenScript || sp.title || 'Voice-DNA Hook',
              },
            ],
            timeline: timeline.length > 0 ? timeline : blank.timeline,
            updatedAt: nowIso,
          };
          createdScriptIds.push(created.id);
          const nextScripts = [created, ...savedScriptsRef.current];
          savedScriptsRef.current = nextScripts;
          setSavedScripts(nextScripts);
          handleSelectScript(created.id, true);
          setDocsSelectedScriptId(created.id);
          if (googleUserRef.current?.emailVerified) {
            trackCloudWrite(
              'scripts',
              created.id,
              saveScriptToCloud(googleUserRef.current.uid, created),
              'Failed to save new AI Agent script to cloud.'
            );
          }
          emitEcosystemEvent('scripts:updated', {
            source: 'ai-agent',
            scriptId: created.id,
          });
        }
      } else if (mut.kind === 'upsert_carousel' && mut.carouselPayload) {
        const cp = mut.carouselPayload;
        const targetId = cp.id || `carousel-c2-${Date.now()}`;
        const existing = carouselDecksRef.current.find((d) => d.id === targetId);
        if (existing) {
          updatedCarouselPreImages.push(JSON.parse(JSON.stringify(existing)));
        } else {
          createdCarouselIds.push(targetId);
        }
        const mappedSlides = sanitizeCarouselSlides(
          (cp.slides || []).map((sl, idx) => ({
            id: `slide-c2-${idx + 1}-${Date.now()}`,
            slideNumber: sl.slideNumber || idx + 1,
            role: sl.role || (idx === 0 ? 'Hook' : idx === 6 ? 'CTA' : 'Insight'),
            headline: sl.headline || `Slide ${idx + 1}`,
            bodyCopy: sl.body || '',
            visualDirection: sl.visualCue || 'High-contrast editorial layout',
            layoutCue: idx === 0 ? 'SWIPE →' : `${idx + 1}/7`,
          }))
        );
        const baseDeck: CarouselDeck = existing
          ? {
              ...existing,
              title: cp.title || existing.title,
              subtitle: cp.subtitle || existing.subtitle,
              slides: mappedSlides,
              updatedAt: nowIso,
            }
          : {
              ...createBlankCarouselDeck(mappedSlides.length || 7),
              id: targetId,
              title: cp.title || '7-Slide Carousel Draft',
              subtitle: cp.subtitle || cp.title || '7-Slide Authority Carousel',
              slides: mappedSlides,
              updatedAt: nowIso,
            };
        const styled = populateDeckSlideDesignsFromCopy(baseDeck);
        handleSaveCarouselDeck(styled);
        setActiveCarouselDeckId(styled.id);
      } else if (mut.kind === 'upsert_stories' && mut.storiesPayload) {
        const st = mut.storiesPayload;
        const resolvedUid = syncedUid || googleUser?.uid || 'guest';
        const resolvedProfileId = activeCreatorProfileRecord?.id || 'default';
        const storyId = st.id || `stories-c2-${Date.now()}`;
        const mappedStoryFrames = (st.frames || []).map((f, idx) => ({
          frameNumber: Number(f.frameNumber) || idx + 1,
          frameRole: String(f.frameRole || `Frame ${idx + 1}`),
          visualCue: String(f.spokenOrVisualDirection || ''),
          onScreenText: String(f.onScreenText || ''),
          spokenLine: String(f.spokenOrVisualDirection || ''),
          interactiveSticker: String(f.interactiveSticker || ''),
        }));
        const nextStories = upsertScopedSavedStory(resolvedUid, resolvedProfileId, {
          id: storyId,
          title: st.title || 'Instagram Story Sequence',
          vibe: 'AI Agent Draft',
          frames: mappedStoryFrames,
          createdAt: nowIso,
          source: 'ai-agent',
        });
        setSavedQuickStories(nextStories);
        setActiveQuickStoryId(storyId);

        const formattedFrames = (st.frames || [])
          .map(
            (f) =>
              `Frame ${f.frameNumber} (${f.frameRole}):\n• On-Screen: ${f.onScreenText}\n• Direction: ${f.spokenOrVisualDirection}\n• Sticker: ${f.interactiveSticker}`
          )
          .join('\n\n');
        handleSaveStudioPost({
          id: storyId,
          brandId: activeAiBrandId || resolvedActiveBrand.id,
          boardId: activeAiBoardId,
          title: st.title || 'Instagram Story Sequence',
          postText: formattedFrames,
          status: 'draft',
          targetChannels: ['instagram'],
          createdAt: nowIso,
          updatedAt: nowIso,
        });
      } else if (mut.kind === 'remix_blueprint' && mut.blueprintRemixPayload && analyzerResult) {
        const rp = mut.blueprintRemixPayload;
        const updateMap = new Map(
          (rp.sceneUpdates || []).map((u) => [Number(u.sceneNumber), u])
        );
        const updatedScenes = (analyzerResult.scenes || []).map((sc, idx) => {
          const num = Number(sc.sceneNumber) || idx + 1;
          const patch = updateMap.get(num);
          if (!patch) return sc;
          return {
            ...sc,
            yourRecreation: patch.yourRecreation || sc.yourRecreation,
            onScreenText: patch.onScreenText || sc.onScreenText,
            ...(patch.spokenLine
              ? { cutAndAudioTrigger: `${sc.cutAndAudioTrigger || ''} · VO: ${patch.spokenLine}`.trim() }
              : {}),
          };
        });
        handleUpdateAnalyzerResult({
          ...analyzerResult,
          remixedConcept: rp.concept,
          scenes: updatedScenes,
        });
      } else if (mut.kind === 'pin_board_card' && mut.boardCardPayload) {
        const bp = mut.boardCardPayload;
        const activeBrand = resolvedActiveBrand;
        const nodeSpec = {
          kind: (bp.cardKind || 'note') as AiBoardNode['kind'],
          title: bp.title,
          content: bp.content,
          width: 355,
          height: 240,
          accentColor: '#38bdf8',
          edgeLabel: bp.groupTitle || 'Agent Note',
        };
        if (bp.targetBoard === 'new') {
          const created = createCleanBoardWithImportedNode({
            title: bp.newBoardTitle || bp.title,
            brand: activeBrand,
            nodeSpec,
          });
          handleCreateAiBoard(created.board);
          setBoardFocusNodeRequest({ nodeId: created.importedNodeId, id: Date.now() });
          showBoardImportToast(`Created board "${created.board.title}"`);
        } else {
          const targetBoard =
            (bp.boardId && aiBoards.find((b) => b.id === bp.boardId && !b.deletedAt)) ||
            aiBoards.find((b) => b.id === activeAiBoardId && !b.deletedAt) ||
            aiBoards[0];
          if (targetBoard) {
            let insertedId = '';
            handleUpdateAiBoard(targetBoard.id, (prev) => {
              const placed = placeImportedNodeIntoExistingBoard(prev, nodeSpec);
              insertedId = placed.importedNodeId;
              return placed.board;
            });
            setActiveAiBoardId(targetBoard.id);
            if (insertedId) {
              setBoardFocusNodeRequest({ nodeId: insertedId, id: Date.now() });
            }
            showBoardImportToast(`Added "${bp.title}" to "${targetBoard.title}"`);
          }
        }
      } else if (mut.kind === 'send_to_filming_mode' && mut.filmingModePayload) {
        const fp = mut.filmingModePayload;
        if (fp.source === 'blueprint' && analyzerResult) {
          setFilmingScriptId(null);
          setFilmingBlueprintOrderMode(fp.orderMode || 'setup-grouped');
          setFilmingVisualBlueprint(normalizeVisualBlueprintResult(analyzerResult));
        } else {
          const targetScriptId =
            (fp.sourceId && savedScriptsRef.current.some((s) => s.id === fp.sourceId) ? fp.sourceId : null) ||
            activeScriptId;
          setFilmingVisualBlueprint(null);
          setFilmingScriptId(targetScriptId);
        }
      } else if (mut.kind === 'update_creator_memory' && mut.creatorMemoryPayload) {
        handleUpdateCreatorMemory(mut.creatorMemoryPayload.store);
      }
    }

    copilotUndoSnapshotsRef.current.set(undoSnapshotId, {
      savedScripts: preScriptsSnapshot,
      activeScriptId,
      calendarTasks: preCalendarSnapshot,
      productionBoards: preBoardsSnapshot,
      carouselDecks: preCarouselsSnapshot,
      activeCarouselDeckId,
      analyzerResult: analyzerResult ? JSON.parse(JSON.stringify(analyzerResult)) : null,
      aiBoards: JSON.parse(JSON.stringify(aiBoardsRef.current)),
      aiStudioPosts: JSON.parse(JSON.stringify(aiStudioPosts)),
      creatorMemory: JSON.parse(JSON.stringify(creatorMemoryRef.current)),
      createdScriptIds,
      updatedScriptPreImages,
      createdCarouselIds,
      updatedCarouselPreImages,
    });

    return {
      undoSnapshotId,
      undoLabel: 'Undo AI Edit',
    };
  };

  const handleUndoCopilotAgentEdit = async (
    undoSnapshotId: string
  ): Promise<{ ok: boolean; error?: string }> => {
    const snap = copilotUndoSnapshotsRef.current.get(undoSnapshotId);
    if (!snap) {
      return { ok: false, error: 'Undo snapshot is no longer available.' };
    }

    // Cancel any pending debounced saves for affected scripts so stale writes cannot overwrite rollback
    for (const preScript of snap.updatedScriptPreImages) {
      const t = scriptSaveTimersRef.current[preScript.id];
      if (t) {
        window.clearTimeout(t);
        delete scriptSaveTimersRef.current[preScript.id];
      }
    }
    for (const createdId of snap.createdScriptIds) {
      const t = scriptSaveTimersRef.current[createdId];
      if (t) {
        window.clearTimeout(t);
        delete scriptSaveTimersRef.current[createdId];
      }
    }

    const user = googleUserRef.current;
    if (user?.emailVerified && user.uid) {
      try {
        const persistOps: Promise<unknown>[] = [];
        const rollbackTs = new Date().toISOString();

        // 1. Persist restored pre-images via PUT /api/studio-sync/records/scripts/:id
        for (const preScript of snap.updatedScriptPreImages) {
          persistOps.push(
            saveScriptToCloud(user.uid, {
              ...preScript,
              updatedAt: rollbackTs,
            })
          );
        }
        // 2. Delete newly created scripts via DELETE /api/studio-sync/records/scripts/:id
        for (const createdId of snap.createdScriptIds) {
          persistOps.push(deleteScriptFromCloud(user.uid, createdId));
        }
        // 3. Persist restored carousel pre-images & delete newly created carousels
        for (const preDeck of snap.updatedCarouselPreImages) {
          persistOps.push(
            saveCarouselDeckToCloud(user.uid, {
              ...preDeck,
              updatedAt: rollbackTs,
            })
          );
        }
        for (const createdDeckId of snap.createdCarouselIds) {
          persistOps.push(deleteCarouselDeckFromCloud(user.uid, createdDeckId));
        }
        // 4. Persist any linked Calendar tasks or Storyboards whose pre-image differed
        const preTaskMap = new Map(snap.calendarTasks.map((t) => [t.id, t]));
        for (const currTask of calendarTasksRef.current) {
          const preTask = preTaskMap.get(currTask.id);
          if (preTask && JSON.stringify(preTask) !== JSON.stringify(currTask)) {
            persistOps.push(
              saveCalendarTaskToCloud(user.uid, { ...preTask, updatedAt: rollbackTs })
            );
          }
        }
        const preBoardMap = new Map(snap.productionBoards.map((b) => [b.id, b]));
        for (const currBoard of productionBoardsRef.current) {
          const preBoard = preBoardMap.get(currBoard.id);
          if (preBoard && JSON.stringify(preBoard) !== JSON.stringify(currBoard)) {
            persistOps.push(
              saveProductionBoardToCloud(user.uid, { ...preBoard, updatedAt: rollbackTs })
            );
          }
        }

        await Promise.all(persistOps);
      } catch (err) {
        const message =
          err instanceof Error
            ? err.message
            : 'Failed to persist Undo to cloud. Your workspace was not marked undone.';
        setCloudError(message);
        return { ok: false, error: message };
      }
    }

    // Reconcile all client stores synchronously after durable persistence succeeds
    const restoredScripts = snap.savedScripts;
    savedScriptsRef.current = restoredScripts;
    setSavedScripts(restoredScripts);
    flushScriptsToLocalStorage(restoredScripts);
    activeScriptIdRef.current = snap.activeScriptId;
    setActiveScriptId(snap.activeScriptId);
    setDocsSelectedScriptId(
      pickSafeActiveScriptId(restoredScripts, snap.activeScriptId, { preferNonArchived: true })
    );

    calendarTasksRef.current = snap.calendarTasks;
    setCalendarTasks(snap.calendarTasks);
    productionBoardsRef.current = snap.productionBoards;
    setProductionBoards(snap.productionBoards);
    carouselDecksRef.current = snap.carouselDecks;
    setCarouselDecks(snap.carouselDecks);
    setActiveCarouselDeckId(snap.activeCarouselDeckId);
    setAnalyzerResult(snap.analyzerResult);
    aiBoardsRef.current = snap.aiBoards;
    setAiBoards(snap.aiBoards);
    setAiStudioPosts(snap.aiStudioPosts);
    handleUpdateCreatorMemory(snap.creatorMemory);
    setFilmingVisualBlueprint(null);
    setFilmingScriptId(null);

    emitEcosystemEvent('scripts:updated', { source: 'ai-agent-undo' });
    emitEcosystemEvent('timeline:updated', { source: 'ai-agent-undo' });
    emitEcosystemEvent('board:updated', { source: 'ai-agent-undo' });
    showBoardImportToast('AI edit undone and synced across your workspace');
    return { ok: true };
  };

  const handleNavigateCopilotAssetLink = (
    assetLink: CopilotStructuredMutation['assetLink']
  ) => {
    if (!assetLink) return;
    if (assetLink.kind === 'script') {
      if (assetLink.id && savedScriptsRef.current.some((s) => s.id === assetLink.id)) {
        const targetScript = savedScriptsRef.current.find((s) => s.id === assetLink.id);
        openCreatedArtifactDirectly({
          ...inferCreatedScriptArtifactKind(targetScript),
          id: assetLink.id,
        });
      } else {
        setShowCreateLaunchpad(false);
        navigateTab('studio', { studioScreen: 'editor' });
      }
    } else if (assetLink.kind === 'carousel') {
      if (assetLink.id && carouselDecks.some((d) => d.id === assetLink.id)) {
        setActiveCarouselDeckId(assetLink.id);
      }
      navigateTab('carousels', { carouselMode: 'photo-designer' });
    } else if (assetLink.kind === 'stories' || (assetLink.targetView as string) === 'quick-ig-stories') {
      dismissBlockingMobileOverlays();
      if (assetLink.id) {
        setActiveQuickStoryId(assetLink.id);
      }
      setQuickIgStoriesOpen(true);
    } else if (assetLink.kind === 'board') {
      setAiBoardSection('canvas');
      navigateTab('aiboard');
    } else if (assetLink.kind === 'visual-blueprint') {
      setAnalyzerMode('video');
      navigateTab('analyzer');
    } else if (assetLink.kind === 'filming-mode') {
      dismissBlockingMobileOverlays();
      if (analyzerResult && (analyzerResult.scenes || []).length > 0 && activeTab === 'analyzer') {
        setFilmingScriptId(null);
        setFilmingBlueprintOrderMode('setup-grouped');
        setFilmingVisualBlueprint(normalizeVisualBlueprintResult(analyzerResult));
      } else {
        setFilmingVisualBlueprint(null);
        setFilmingScriptId(activeScriptId);
      }
    } else if (assetLink.kind === 'creator-memory') {
      dismissBlockingMobileOverlays();
      setSettingsModalOpen(true);
    }
  };

  const handleOpenActionReceipt = (receipt: AgentActionReceiptItem) => {
    const page = receipt?.targetView || receipt?.destination?.page;
    const tabName = receipt?.tabName || receipt?.destination?.tabName;
    const scriptId =
      receipt?.scriptBlueprint?.id ||
      receipt?.destination?.scriptId ||
      (page === 'studio' ? receipt?.itemId : undefined);
    if (!page) return;
    if (page === 'home' || page === 'timeline' || page === 'calendar') {
      if (tabName) {
        setFocusedTimelineTab(tabName);
      }
      navigateWorkspace('pipeline', 'board', { pipelineMode: 'timeline' });
      return;
    }
    if (page === 'pipeline') {
      navigateWorkspace('pipeline', 'board', { pipelineMode: 'shoot-board' });
      return;
    }
    if (page === 'visual-studio') {
      navigateWorkspace('studio', 'visual-studio');
      return;
    }
    if (page === 'sounds' || page === 'sfx' || page === 'sound-lab') {
      const soundsMode =
        page === 'sfx' || receipt.subTarget === 'sfx'
          ? 'sfx-vault'
          : page === 'sound-lab' || receipt.subTarget === 'lab'
            ? 'sound-lab'
            : 'library';
      navigateWorkspace('discover', 'sounds', { discoverSoundsMode: soundsMode });
      return;
    }
    if (page === 'aiboard') {
      setAiBoardSection('canvas');
      navigateTab('aiboard');
      return;
    }
    if (page === 'studio') {
      if (scriptId && savedScriptsRef.current.some((s) => s.id === scriptId)) {
        const targetScript = savedScriptsRef.current.find((s) => s.id === scriptId);
        openCreatedArtifactDirectly({
          ...inferCreatedScriptArtifactKind(targetScript),
          id: scriptId,
        });
      } else {
        setShowCreateLaunchpad(false);
        navigateTab('studio', { studioScreen: 'editor' });
      }
      return;
    }
    if (page === 'radar') {
      const targetShortcode = receipt.shortcode || receipt.destination?.shortcode || null;
      const targetSearchQuery = receipt.searchQuery || null;
      if (targetSearchQuery) {
        setFocusedRadarSearchQuery(targetSearchQuery);
        setFocusedRadarReelShortcode(null);
      } else if (targetShortcode) {
        setFocusedRadarReelShortcode(targetShortcode);
        setFocusedRadarSearchQuery(null);
      }
      navigateTab('videoradar');
      return;
    }
    if (page === 'vault') {
      navigateTab('vault');
    }
  };

  const handleConfirmCopilotDestructiveAction = (confirmItem: CopilotPendingConfirmation) => {
    if (confirmItem.toolName === 'delete_board_card') {
      const targetBoard = aiBoards.find((b) => b.id === activeAiBoardId) || aiBoards[0];
      if (!targetBoard) return;
      const targetId = String(confirmItem.targetId || '').trim();
      const targetTitle = String(confirmItem.targetTitle || '').toLowerCase();
      handleUpdateAiBoard(targetBoard.id, (prev) => ({
        ...prev,
        updatedAt: new Date().toISOString(),
        nodes: prev.nodes.filter((n) => {
          if (targetId && n.id === targetId) return false;
          if (targetTitle && n.title.toLowerCase().includes(targetTitle)) return false;
          return true;
        }),
      }));
    } else if (
      confirmItem.toolName === 'update_script' ||
      confirmItem.toolName === 'create_or_update_script'
    ) {
      const payload = confirmItem.payload || {};
      handleApplyCopilotAgentMutations([
        {
          id: `mut-confirmed-${Date.now()}`,
          kind: 'upsert_script',
          title: String(payload.title || confirmItem.targetTitle || 'Confirmed Script Update'),
          targetId: confirmItem.targetId,
          isUpdate: true,
          scriptPayload: {
            id: confirmItem.targetId,
            title: String(payload.title || confirmItem.targetTitle || 'Updated Script'),
            targetLength: String(payload.targetLength || '30s'),
            episodeGoal: String(payload.episodeGoal || ''),
            beats: Array.isArray(payload.beats) ? (payload.beats as any) : [],
          },
          assetLink: {
            kind: 'script',
            id: confirmItem.targetId,
            label: `Open Script: ${String(payload.title || confirmItem.targetTitle)}`,
            targetView: 'studio',
          },
        },
      ]);
    }
  };

  const handleTriggerNextMoveChip = (chip: NextMoveActionChip) => {
    if (chip.actionKind === 'open-filming-mode') {
      if (analyzerResult && (analyzerResult.scenes || []).length > 0 && activeTab === 'analyzer') {
        setFilmingScriptId(null);
        setFilmingBlueprintOrderMode('setup-grouped');
        setFilmingVisualBlueprint(normalizeVisualBlueprintResult(analyzerResult));
      } else {
        setFilmingVisualBlueprint(null);
        setFilmingScriptId(activeScriptId);
      }
      return;
    }
    const promptText =
      chip.prompt ||
      `Execute next move: ${chip.label}`;
    if (isStudioAiAgent) {
      setMrCopilotOpen(false);
      setBoardMobileTabRequest({ tab: 'chat', id: Date.now() });
    } else {
      setMrCopilotOpen(true);
    }
    setCopilotPendingMode({
      id: Date.now(),
      mode: 'general',
      autoPrompt: promptText,
    });
  };

  const handleRunDirectorNudge = (nudge: ProactiveNudgeChip) => {
    if (nudge.navigateTarget && nudge.navigateTarget.targetView) {
      dispatchAgentUiCommand({
        command: 'navigate',
        ...(nudge.navigateTarget as any),
      });
      return;
    }
    handleTriggerNextMoveChip({
      id: nudge.id,
      label: String(nudge.title || nudge.label || 'Director Move'),
      actionKind: 'copilot-prompt',
      prompt: nudge.prompt,
    });
  };

  const handleDissectGlobalReelIntoScript = ({
    reel,
    transcript,
  }: DissectReelPayload) => {
    setScriptBriefModalState({
      isOpen: true,
      mode: 'adapt_reference',
      referenceReel: mapGlobalReelToBriefInput(reel, { transcript }),
      sourceReelItem: reel,
    });
  };

  const handleSendReelToVideoAnalyzer = ({
    reel,
    videoUrl,
    transcript,
    breakdown,
  }: ReelWorkspaceTransferPayload) => {
    const resolvedBreakdown = breakdown || normalizeReelAiBreakdown(reel.ai_breakdown);
    const safeVideoUrl =
      getSafeR2MediaUrl(videoUrl || reel.video_r2_url) ||
      `/api/reels/${encodeURIComponent(reel.shortcode)}/stream`;
    const safeThumbUrl =
      getSafeR2MediaUrl(reel.thumb_r2_url) ||
      `/api/reels/${encodeURIComponent(reel.shortcode)}/thumb`;
    const safePermalink = getSafeInstagramPermalink(reel.permalink, reel.shortcode);
    const cleanTranscript = (transcript || reel.transcript || '').trim();

    setAnalyzerFile(null);
    setAnalyzerError(null);
    setAnalyzerJob(null);
    setAnalyzerPreviewUrl(safeVideoUrl);
    setAnalyzerLinkMeta({
      platform: 'instagram',
      shortcode: reel.shortcode,
      canonicalUrl: safePermalink,
      creatorHandle: reel.creator_handle,
      title: reel.title,
      caption: reel.caption || '',
      views: reel.views,
      likeCount: reel.likes,
      commentCount: reel.comments,
      thumbnailUrl: safeThumbUrl,
      videoPreviewUrl: safeVideoUrl,
    });

    const notesParts = [
      `Source Reel: "${reel.title}" by @${reel.creator_handle} (${safePermalink})`,
      `Performance: ${formatCompactMetric(reel.views)} views · ${formatOutlierMultiplier(reel.outlier_score)} outlier · ${formatEngagementPercent(reel.engagement_rate)} engagement`,
      cleanTranscript ? `Transcript:\n${cleanTranscript.slice(0, 1600)}` : '',
      resolvedBreakdown?.reusableTakeaway
        ? `Reusable Takeaway:\n${resolvedBreakdown.reusableTakeaway}`
        : '',
    ].filter(Boolean);
    setAnalyzerBrandNotes(notesParts.join('\n\n'));

    const nowIso = new Date().toISOString();
    const preloadedAnalysis: VideoAnalysisResult = {
      id: `reel-analysis-${reel.shortcode}`,
      fileName: `@${reel.creator_handle} — ${reel.title}`,
      analyzedAt: resolvedBreakdown?.generatedAt || nowIso,
      summary:
        resolvedBreakdown?.storyStructure ||
        reel.caption?.slice(0, 320) ||
        `Instagram Reel by @${reel.creator_handle} (${formatCompactMetric(reel.views)} views, ${formatOutlierMultiplier(reel.outlier_score)} outlier).`,
      estimatedDuration: '30-45s',
      overallScoreWhyItWorked:
        resolvedBreakdown?.whyItOutperformed ||
        `Outperformed channel median (${formatOutlierMultiplier(reel.outlier_score)}) with ${formatCompactMetric(reel.views)} views and ${formatEngagementPercent(reel.engagement_rate)} engagement.`,
      hookDeconstruction: {
        visualHook:
          resolvedBreakdown?.hookMechanics ||
          `High-contrast opening frame from @${reel.creator_handle}`,
        spokenHook:
          cleanTranscript.split(/(?<=[.!?])\s+/)[0] ||
          reel.title ||
          'Direct pattern-interrupt opening statement',
        onScreenTextStyle: 'Bold high-contrast kinetic captions anchored in the center safe zone',
        audioAndSfxHook: 'Immediate vocal entry paired with subtle riser/transient hit',
      },
      pacingAndEditing: {
        averageCutCadence: '1.8s – 2.5s visual state change cadence',
        bRollRatio: '60% visual proof / B-roll to 40% A-roll framing',
        cameraAndLighting:
          resolvedBreakdown?.visualLightingEditingStyle ||
          'Crisp vertical 9:16 key-lit framing with intentional depth separation',
        soundDesignAndMusic: 'Clean vocal presence over understated rhythmic bed',
        retentionTriggers:
          resolvedBreakdown?.pacingAndRetentionBeats &&
          resolvedBreakdown.pacingAndRetentionBeats.length > 0
            ? resolvedBreakdown.pacingAndRetentionBeats.map((b, idx) =>
                formatBreakdownBeatLine(b, idx)
              )
            : [
                'Immediate visual + spoken hook in first 2.5 seconds',
                'Mid-video escalation / pattern reset every 3–5 seconds',
                'Clear payoff that rewards watch-through and saves',
              ],
      },
      shotByShot: (
        resolvedBreakdown?.pacingAndRetentionBeats &&
        resolvedBreakdown.pacingAndRetentionBeats.length > 0
          ? resolvedBreakdown.pacingAndRetentionBeats.map((b, idx) =>
              formatBreakdownBeatLine(b, idx)
            )
          : [
              resolvedBreakdown?.hookMechanics || 'Opening hook & visual tension setup',
              resolvedBreakdown?.storyStructure || 'Core demonstration & escalating proof',
              resolvedBreakdown?.reusableTakeaway || 'Payoff & actionable takeaway',
            ]
      ).map((beat, idx) => ({
        timestamp: `${idx * 4}s-${(idx + 1) * 4}s`,
        shotType: idx === 0 ? 'Hook Close-Up' : idx === 1 ? 'Visual Proof B-Roll' : 'Payoff Frame',
        visualDetail: beat,
        audioAndText: idx === 0 && cleanTranscript ? cleanTranscript.slice(0, 120) : beat,
        retentionPurpose:
          idx === 0
            ? 'Stop the scroll in under 2 seconds'
            : 'Sustain curiosity through the midpoint',
      })),
      brandAdaptationChecklist: [
        {
          elementFromVideo: resolvedBreakdown?.hookMechanics || 'Opening Hook Structure',
          howToApplyToRevencoFilm:
            resolvedBreakdown?.reusableTakeaway ||
            `Adapt @${reel.creator_handle}'s opening tension into our niche and voice DNA.`,
        },
        {
          elementFromVideo:
            resolvedBreakdown?.visualLightingEditingStyle || 'Visual & Editing Style',
          howToApplyToRevencoFilm:
            resolvedBreakdown?.whyItOutperformed ||
            'Match the visual proof pacing while keeping our signature lighting and framing.',
        },
      ],
      adaptedIdeas: [
        {
          id: `reel-idea-${reel.shortcode}`,
          title: `Remix: ${reel.title.slice(0, 64)}`,
          subtitle: `Inspired by @${reel.creator_handle} (${formatOutlierMultiplier(reel.outlier_score)} outlier)`,
          contrarianAngle:
            resolvedBreakdown?.hookMechanics ||
            `Flip the core assumption behind "${reel.title}" in the first 3 seconds.`,
          visualHookConcept:
            resolvedBreakdown?.visualLightingEditingStyle ||
            'Open on immediate visual proof before explaining the setup.',
          secretSauceTwist:
            resolvedBreakdown?.reusableTakeaway ||
            'Deliver a concrete, save-worthy framework in the final 5 seconds.',
          whyOriginal:
            resolvedBreakdown?.whyItOutperformed ||
            `Adapts @${reel.creator_handle}'s outlier retention pacing into our original creator angle.`,
          nextDayBridge:
            'Tease a part-two live test of this exact setup so viewers follow for the follow-up.',
          targetLength: '35-45s',
        },
      ],
      cached: true,
      aiCalls: 0,
    };

    setAnalyzerResult(preloadedAnalysis);
    setSavedAnalyses((prev) =>
      [preloadedAnalysis, ...prev.filter((a) => a.id !== preloadedAnalysis.id)].slice(0, 30)
    );
    setAnalyzerMode('video');
    navigateTab('analyzer');
  };

  const inFlightBoardReelAddsRef = useRef<Set<string>>(new Set());

  const handleAddReelToBoard = useCallback(
    async (reel: GlobalReelItem, options?: { skipCanvasInsert?: boolean }) => {
      const dedupeKey = String(reel.shortcode || '');
      if (dedupeKey && inFlightBoardReelAddsRef.current.has(dedupeKey)) {
        return;
      }
      if (dedupeKey) {
        inFlightBoardReelAddsRef.current.add(dedupeKey);
      }
      try {
        const boardUserId = syncedUid || googleUserRef.current?.uid || 'local-user';
        const targetBoardObj =
          aiBoards.find((b) => b.id === activeAiBoardId && !b.deletedAt) ||
          aiBoards.find((b) => !b.deletedAt) ||
          aiBoards[0];
        const targetBoardId = targetBoardObj?.id || activeAiBoardId || 'default-board';
        const safePermalink = getSafeInstagramPermalink(reel.permalink, reel.shortcode);
        const safeVideoUrl =
          getSafeR2MediaUrl(reel.video_r2_url) ||
          `/api/reels/${encodeURIComponent(reel.shortcode)}/stream`;
        const safeThumbUrl =
          getSafeR2MediaUrl(reel.thumb_r2_url) ||
          `/api/reels/${encodeURIComponent(reel.shortcode)}/thumb`;
        const resolvedBreakdown = normalizeReelAiBreakdown(reel.ai_breakdown);

        if (targetBoardObj && !options?.skipCanvasInsert) {
          const summaryLines = [
            `CREATOR: @${reel.creator_handle}`,
            `PERFORMANCE: ${formatCompactMetric(reel.views)} views · ${formatOutlierMultiplier(reel.outlier_score)} outlier · ${formatEngagementPercent(reel.engagement_rate)} engagement`,
            `PERMALINK: ${safePermalink}`,
            resolvedBreakdown ? `HOOK: ${resolvedBreakdown.hookMechanics}` : '',
            resolvedBreakdown?.reusableTakeaway
              ? `TAKEAWAY: ${resolvedBreakdown.reusableTakeaway}`
              : '',
            reel.caption ? `CAPTION:\n${reel.caption.trim().slice(0, 600)}` : '',
          ]
            .filter(Boolean)
            .join('\n\n');
          let importedNodeId = '';
          handleUpdateAiBoard(targetBoardObj.id, (prev) => {
            const placed = placeImportedNodeIntoExistingBoard(prev, {
              kind: 'link',
              title: `@${reel.creator_handle}: ${reel.title || 'Viral Reel'}`,
              content: summaryLines,
              platform: 'instagram',
              sourceUrl: safePermalink,
              highlights: [
                `@${reel.creator_handle} · ${formatCompactMetric(reel.views)} views`,
                resolvedBreakdown?.hookMechanics || '',
              ].filter(Boolean),
              width: 350,
              height: 260,
              accentColor: '#38bdf8',
              edgeLabel: 'VideoRadar Reel',
            });
            importedNodeId = placed.importedNodeId;
            return placed.board;
          });
          if (importedNodeId) {
            setBoardFocusNodeRequest({ nodeId: importedNodeId, id: Date.now() });
          }
        }

        const { items: existing } = await fetchStrategyBoardItems(boardUserId, targetBoardId);
        const pos = computeNextCardDropPosition(existing);

        await createStrategyBoardItem(boardUserId, {
          board_id: targetBoardId,
          item_type: 'reel',
          ref_id: reel.shortcode,
          title: reel.title || `@${reel.creator_handle} Reel`,
          body: (reel.caption || resolvedBreakdown?.whyItOutperformed || '').trim().slice(0, 400),
          payload: {
            creator_handle: reel.creator_handle,
            shortcode: reel.shortcode,
            permalink: safePermalink,
            thumb_url: safeThumbUrl,
            video_url: safeVideoUrl,
            views: reel.views,
            likes: reel.likes,
            comments: reel.comments,
            engagement_rate: reel.engagement_rate,
            outlier_score: reel.outlier_score,
            ...(resolvedBreakdown
              ? {
                  breakdown: {
                    hook_formula: resolvedBreakdown.hookMechanics,
                    why_it_outperformed: resolvedBreakdown.whyItOutperformed,
                    beats: resolvedBreakdown.pacingAndRetentionBeats.slice(0, 4).map((b, idx) => ({
                      timecode: `BEAT ${idx + 1}`,
                      cue: formatBreakdownBeatLine(b, idx),
                    })),
                    contrast_mechanism: resolvedBreakdown.visualLightingEditingStyle,
                  },
                }
              : {}),
          },
          pos_x: pos.pos_x,
          pos_y: pos.pos_y,
          is_selected: true,
        });

        showBoardImportToast(`Added @${reel.creator_handle} Reel to AI Agent Board`);
      } finally {
        if (dedupeKey) {
          inFlightBoardReelAddsRef.current.delete(dedupeKey);
        }
      }
    },
    [syncedUid, activeAiBoardId, aiBoards, showBoardImportToast]
  );

  const handleOpenReelByShortcode = useCallback(
    async (shortcode: string) => {
      const clean = shortcode.trim();
      if (!clean) return;
      const cached = quickJumpReels.find((r) => r.shortcode === clean);
      if (cached) {
        setPlayingJumpReel(cached);
        return;
      }
      try {
        const res = await aiFetch(`/api/reels/feed?limit=30`, { method: 'GET' });
        if (res.ok) {
          const data = (await res.json()) as { reels?: GlobalReelItem[] };
          if (Array.isArray(data.reels)) {
            setQuickJumpReels(data.reels);
            const found = data.reels.find((r) => r.shortcode === clean);
            if (found) {
              setPlayingJumpReel(found);
              return;
            }
          }
        }
      } catch {
        // fallback to VideoRadar
      }
      navigateTab('videoradar');
    },
    [quickJumpReels]
  );

  const handleCreateBlankStrategyBoard = useCallback(() => {
    const activeBrand =
      aiBoardBrands.find((b) => b.id === activeAiBrandId) ||
      aiBoardBrands[0] ||
      createDefaultOtterCrewBrand();
    const created = createDefaultGuidedBoard({
      brand: activeBrand,
      boardCount: aiBoards.filter((b) => !b.deletedAt).length + 1,
    });
    handleCreateAiBoard(created);
    showBoardImportToast(`Created board "${created.title}"`);
  }, [aiBoardBrands, activeAiBrandId, aiBoards, showBoardImportToast]);

  const handleToggleFullscreen = useCallback(() => {
    if (typeof document === 'undefined') return;
    try {
      if (document.fullscreenElement) {
        void document.exitFullscreen();
      } else {
        void document.documentElement.requestFullscreen();
      }
    } catch {
      // ignore iframe fullscreen restriction
    }
  }, []);

  const handleSendReelToBoardAgent = ({
    reel,
    videoUrl,
    transcript,
    breakdown,
  }: ReelWorkspaceTransferPayload) => {
    const resolvedBreakdown = breakdown || normalizeReelAiBreakdown(reel.ai_breakdown);
    const safeVideoUrl =
      getSafeR2MediaUrl(videoUrl || reel.video_r2_url) ||
      `/api/reels/${encodeURIComponent(reel.shortcode)}/stream`;
    const safePermalink = getSafeInstagramPermalink(reel.permalink, reel.shortcode);
    const cleanTranscript = (transcript || reel.transcript || '').trim();

    const contentBlocks = [
      `CREATOR: @${reel.creator_handle}`,
      `PERFORMANCE: ${formatCompactMetric(reel.views)} views · ${formatOutlierMultiplier(reel.outlier_score)} outlier · ${formatEngagementPercent(reel.engagement_rate)} engagement (${formatCompactMetric(reel.likes)} likes, ${formatCompactMetric(reel.comments)} comments)`,
      `PERMALINK: ${safePermalink}`,
      `VIDEO STREAM: ${safeVideoUrl}`,
      resolvedBreakdown
        ? [
            `AI VIDEO BREAKDOWN:`,
            `• Hook Mechanics: ${resolvedBreakdown.hookMechanics}`,
            `• Pacing & Retention Beats:\n  - ${resolvedBreakdown.pacingAndRetentionBeats
              .map((b, idx) => formatBreakdownBeatLine(b, idx))
              .join('\n  - ')}`,
            `• Visual / Lighting / Editing Style: ${resolvedBreakdown.visualLightingEditingStyle}`,
            `• Story Structure: ${resolvedBreakdown.storyStructure}`,
            `• Why It Outperformed: ${resolvedBreakdown.whyItOutperformed}`,
            ...(resolvedBreakdown.reusableTakeaway
              ? [`• Reusable Takeaway: ${resolvedBreakdown.reusableTakeaway}`]
              : []),
          ].join('\n')
        : '',
      cleanTranscript ? `SPOKEN TRANSCRIPT:\n${cleanTranscript.slice(0, 1800)}` : '',
      reel.caption ? `CAPTION:\n${reel.caption.trim().slice(0, 1000)}` : '',
    ]
      .filter(Boolean)
      .join('\n\n');

    const highlights = [
      `@${reel.creator_handle} · ${formatCompactMetric(reel.views)} views (${formatOutlierMultiplier(reel.outlier_score)})`,
      resolvedBreakdown?.hookMechanics || '',
      resolvedBreakdown?.reusableTakeaway || '',
    ]
      .filter(Boolean)
      .slice(0, 4);

    const targetBoard =
      aiBoards.find((b) => b.id === activeAiBoardId && !b.deletedAt) ||
      aiBoards.find((b) => !b.deletedAt) ||
      aiBoards[0];

    if (targetBoard) {
      let importedNodeId = '';
      handleUpdateAiBoard(targetBoard.id, (prev) => {
        const placed = placeImportedNodeIntoExistingBoard(prev, {
          kind: 'link',
          title: `@${reel.creator_handle}: ${reel.title}`,
          content: contentBlocks,
          platform: 'instagram',
          sourceUrl: safePermalink,
          highlights,
          width: 360,
          height: 300,
          accentColor: '#38bdf8',
          edgeLabel: 'VideoRadar Reel',
        });
        importedNodeId = placed.importedNodeId;
        return placed.board;
      });
      setActiveAiBoardId(targetBoard.id);
      if (importedNodeId) {
        setBoardFocusNodeRequest({ nodeId: importedNodeId, id: Date.now() });
      }
    }

    void handleAddReelToBoard(reel, { skipCanvasInsert: true });

    const promptText = `Using the VideoRadar Reel "${reel.title}" by @${reel.creator_handle} (${formatCompactMetric(reel.views)} views, ${formatOutlierMultiplier(reel.outlier_score)} outlier) now pinned on this AI Agent Board, propose 3 high-conviction adaptation angles in my brand voice and draft a complete beat-by-beat script.`;

    linkAssetToAgent(
      {
        id: reel.shortcode,
        type: 'reel',
        title: (reel.title || `@${reel.creator_handle} Reel`).trim(),
        subtitle: `@${reel.creator_handle} · ${formatCompactMetric(reel.views)} views`,
        shortcode: reel.shortcode,
        thumbnail_url: `/api/reels/${encodeURIComponent(reel.shortcode)}/thumb`,
        payload: {
          creator_handle: reel.creator_handle,
          caption: reel.caption,
          views: reel.views,
          outlier_score: reel.outlier_score,
          transcript: cleanTranscript,
          ai_breakdown: resolvedBreakdown,
        },
      },
      { silent: true }
    );

    handleSelectCopilotContext({
      kind: 'video',
      title: `@${reel.creator_handle}: ${reel.title}`,
      subtitle: `${formatCompactMetric(reel.views)} views · ${formatOutlierMultiplier(reel.outlier_score)} outlier`,
      snippet: contentBlocks.slice(0, 2600),
    });

    setAiBoardExternalPrompt({
      id: Date.now(),
      toolMode: 'short-script',
      text: promptText,
    });
    clearMinimizedVideoDetails();
    setPlayingJumpReel(null);
    setMrCopilotOpen(false);
    setCopilotPendingMode({
      id: Date.now(),
      mode: 'strategy',
      autoPrompt: promptText,
    });
    setAiBoardSection('canvas');
    setBoardMobileTabRequest({ tab: 'chat', id: Date.now() });
    handleSelectWorkspaceSubTab('studio', 'ai-agent');
  };

  const handleAttachReelContextAndDissect = async (
    insight: PulseOutlierInsight,
    result: ReelContextAttachResult
  ) => {
    const { record, savedAnalysis } = result;
    const normalizedShortcode = record.shortcode.trim();

    // 1. Update local ref & Pulse state immediately so the banner display title & context badge update permanently
    if (normalizedShortcode) {
      cloudReelContextsRef.current = [
        record,
        ...cloudReelContextsRef.current.filter((r) => r.shortcode !== normalizedShortcode),
      ];
    }
    setIgPulseState((prev) => applyReelContextToPulseState(prev, record));

    // 2. Persist attached Reel context to cloud sync
    const signedInUid = googleUserRef.current?.emailVerified ? googleUserRef.current.uid : null;
    if (signedInUid) {
      saveInstagramReelContextToCloud(signedInUid, record).catch((err) => {
        console.warn(
          '[Cloud] Failed to persist attached Reel context:',
          err instanceof Error ? err.message : err
        );
      });
    }

    // 3. If a Reel video was uploaded and analyzed via Gemini, persist it in Video Analyses history too
    let nextAnalyses = savedAnalyses;
    if (savedAnalysis) {
      nextAnalyses = [
        savedAnalysis,
        ...savedAnalyses.filter((a) => a.id !== savedAnalysis.id),
      ].slice(0, 30);
      setSavedAnalyses(nextAnalyses);
      if (signedInUid) {
        saveVideoAnalysisToCloud(signedInUid, savedAnalysis).catch((err) => {
          console.warn(
            '[Cloud] Failed to persist attached Reel video analysis:',
            err instanceof Error ? err.message : err
          );
        });
      }
    }

    // 4. Rebuild grounded dissection prompt using the newly attached context and launch immediately
    const updatedPost: InstagramPulsePost = {
      ...insight.post,
      id: record.reelId || insight.post.id,
      permalink: record.permalink || insight.post.permalink,
      caption: record.caption || insight.post.caption,
      thumbnail_url: record.thumbnailUrl || insight.post.thumbnail_url,
      media_url: record.mediaUrl || insight.post.media_url,
      timestamp: record.timestamp || insight.post.timestamp,
      customTitle: record.customTitle || insight.post.customTitle,
      aiTopicTitle: record.aiTopicTitle || insight.post.aiTopicTitle,
      linkedScriptId: record.linkedScriptId || insight.post.linkedScriptId,
      attachedAnalysisId: record.attachedAnalysisId || insight.post.attachedAnalysisId,
      attachedTranscript: record.attachedTranscript || insight.post.attachedTranscript,
      attachedHookSummary: record.attachedHookSummary || insight.post.attachedHookSummary,
      contextSource: record.contextSource || insight.post.contextSource,
      contextUpdatedAt: record.updatedAt || new Date().toISOString(),
    };

    const updatedContext = evaluateReelContextStatus(updatedPost, savedScripts, nextAnalyses);
    const updatedTitle = getReelDisplayTitle(updatedPost, savedScripts);
    const updatedPermalink = getReelPermalink(updatedPost);
    const updatedPostedDate = getReelFormattedPostedDate(updatedPost) || insight.postedDate;
    const groundedPrompt = buildContextAwareDissectionPrompt({
      kind: insight.kind,
      reel: updatedPost,
      displayTitle: updatedTitle,
      permalink: updatedPermalink,
      views: insight.views,
      medianMultiplier: insight.multiplier,
      metricLabel: insight.metricLabel,
      postedDate: updatedPostedDate,
      context: updatedContext,
    });

    handleTriggerNextMoveChip({
      ...insight.chip,
      prompt: groundedPrompt,
    });
  };

  const handleDeleteProductionBoard = (boardId: string) => {
    unsyncedLocalIdsRef.current.productionBoards.delete(boardId);
    syncPendingQueueToStorage();
    const pendingTimer = boardSaveTimersRef.current[boardId];
    if (pendingTimer) {
      window.clearTimeout(pendingTimer);
      delete boardSaveTimersRef.current[boardId];
    }
    setProductionBoards((prev) => {
      const next = prev.filter((b) => b.id !== boardId);
      if (next.length === 0) {
        const blank = createBlankProductionBoard(undefined, undefined, activePersonalization.gearFormat);
        setActiveBoardId(blank.id);
        return [blank];
      }
      if (activeBoardId === boardId) {
        setActiveBoardId(next[0].id);
      }
      return next;
    });
    if (googleUserRef.current?.emailVerified) {
      deleteProductionBoardFromCloud(googleUserRef.current.uid, boardId).catch((err) => {
        setCloudError(err instanceof Error ? err.message : 'Failed to delete production board from cloud.');
      });
    }
  };

  const handleCreateBlankBoard = () => {
    const blank = createBlankProductionBoard(undefined, undefined, activePersonalization.gearFormat);
    handleSaveProductionBoard(blank);
    openCreatedArtifactDirectly({ kind: 'storyboard', id: blank.id });
  };

  const handleGenerateBoardFromScript = (script: ScriptBlueprint) => {
    const created = createStoryboardFromScript(script, undefined, activePersonalization.gearFormat);
    handleSaveProductionBoard(created);
    openCreatedArtifactDirectly({ kind: 'storyboard', id: created.id });
  };

  const handleOpenStoryboardForScript = (script: ScriptBlueprint) => {
    setStoryboardPickerScriptId(script.id);
    const existing = productionBoardsRef.current.find((b) => b.linkedScriptId === script.id);
    if (existing) {
      openCreatedArtifactDirectly({ kind: 'storyboard', id: existing.id });
      return;
    }
    const created = createStoryboardFromScript(script, undefined, activePersonalization.gearFormat);
    handleSaveProductionBoard(created);
    openCreatedArtifactDirectly({ kind: 'storyboard', id: created.id });
  };

  const persistScenePlanDebounced = (plan: ScenePlan, immediate = false) => {
    const user = googleUserRef.current;
    if (!user?.emailVerified) return;
    const existingTimer = scenePlanSaveTimersRef.current[plan.id];
    if (existingTimer) window.clearTimeout(existingTimer);
    const write = () => {
      const current = googleUserRef.current;
      if (!current?.emailVerified) return;
      trackCloudWrite(
        'scenePlans',
        plan.id,
        saveScenePlanToCloud(current.uid, plan),
        'Failed to save scene plan to cloud.'
      );
    };
    if (immediate) {
      write();
    } else {
      scenePlanSaveTimersRef.current[plan.id] = window.setTimeout(write, 450);
    }
  };

  const handleSaveSceneLocation = (location: SceneLocation) => {
    setSceneLocations((prev) => {
      const exists = prev.some((l) => l.id === location.id);
      if (exists) return prev.map((l) => (l.id === location.id ? location : l));
      return [location, ...prev].slice(0, 20);
    });
    setActiveSceneLocationId(location.id);
    if (googleUserRef.current?.emailVerified) {
      trackCloudWrite(
        'sceneLocations',
        location.id,
        saveSceneLocationToCloud(googleUserRef.current.uid, location),
        'Failed to save mapped location to cloud.'
      );
    }
  };

  const handleDeleteSceneLocation = (locationId: string) => {
    if (locationId === BUILT_IN_STUDIO_ROOM_PRESETS[0].id) return;
    unsyncedLocalIdsRef.current.sceneLocations.delete(locationId);
    syncPendingQueueToStorage();
    setSceneLocations((prev) => {
      const next = prev.filter((l) => l.id !== locationId);
      const fallback = next[0] || BUILT_IN_STUDIO_ROOM_PRESETS[0];
      if (activeSceneLocationId === locationId) {
        setActiveSceneLocationId(fallback.id);
      }
      return next.length > 0 ? next : [BUILT_IN_STUDIO_ROOM_PRESETS[0]];
    });
    if (googleUserRef.current?.emailVerified) {
      deleteSceneLocationFromCloud(googleUserRef.current.uid, locationId).catch((err) => {
        setCloudError(err instanceof Error ? err.message : 'Failed to delete location from cloud.');
      });
    }
  };

  const handleSaveScenePlan = (plan: ScenePlan) => {
    const isNew = !scenePlansRef.current.some((p) => p.id === plan.id);
    setScenePlans((prev) => {
      const exists = prev.some((p) => p.id === plan.id);
      if (exists) return prev.map((p) => (p.id === plan.id ? plan : p));
      return [plan, ...prev].slice(0, 30);
    });
    setActiveScenePlanId(plan.id);
    recordResumeActivity('scenes', plan.title || 'Scene Plan', 'Continue Scene Map', plan.id);
    persistScenePlanDebounced(plan, isNew);
  };

  const handleDeleteScenePlan = (planId: string) => {
    unsyncedLocalIdsRef.current.scenePlans.delete(planId);
    syncPendingQueueToStorage();
    const timer = scenePlanSaveTimersRef.current[planId];
    if (timer) {
      window.clearTimeout(timer);
      delete scenePlanSaveTimersRef.current[planId];
    }
    setScenePlans((prev) => {
      const next = prev.filter((p) => p.id !== planId);
      if (next.length === 0) {
        setActiveScenePlanId('');
        return [];
      }
      if (activeScenePlanId === planId) {
        setActiveScenePlanId(next[0].id);
      }
      return next;
    });
    if (googleUserRef.current?.emailVerified) {
      deleteScenePlanFromCloud(googleUserRef.current.uid, planId).catch((err) => {
        setCloudError(err instanceof Error ? err.message : 'Failed to delete scene plan from cloud.');
      });
    }
  };

  const handleSendSceneToStoryboard = (plan: ScenePlan, location: SceneLocation) => {
    const board = scenePlanToStoryboard(plan, location);
    handleSaveProductionBoard(board);
    openCreatedArtifactDirectly({ kind: 'storyboard', id: board.id });
  };

  const handleSendSceneToScript = (plan: ScenePlan, location: SceneLocation) => {
    const nextDay = Math.max(31, savedScriptsRef.current.length + 1);
    const script = scenePlanToScriptBlueprint(
      plan,
      location,
      nextDay,
      productionSettingsRef.current.seriesTotal || 30
    );
    const nextScripts = [script, ...savedScriptsRef.current];
    savedScriptsRef.current = nextScripts;
    setSavedScripts(nextScripts);
    if (googleUserRef.current?.emailVerified) {
      trackCloudWrite(
        'scripts',
        script.id,
        saveScriptToCloud(googleUserRef.current.uid, script),
        'Failed to save scene script to cloud.'
      );
    }
    openCreatedArtifactDirectly({
      ...inferCreatedScriptArtifactKind(script),
      id: script.id,
    });
  };

  const handleResumeActivity = (activity: ResumeActivityRecord) => {
    if (activity.tab === 'studio' && activity.itemId) {
      const matched = savedScriptsRef.current.find((s) => s.id === activity.itemId);
      if (matched) {
        openCreatedArtifactDirectly({
          ...inferCreatedScriptArtifactKind(matched),
          id: matched.id,
        });
        return;
      }
      setShowCreateLaunchpad(false);
      navigateTab('studio', { studioScreen: 'editor' });
      return;
    } else if (activity.tab === 'carousels' && activity.itemId) {
      if (carouselDecks.some((d) => d.id === activity.itemId)) {
        setActiveCarouselDeckId(activity.itemId);
      }
    } else if (activity.tab === 'storyboard' && activity.itemId) {
      if (productionBoardsRef.current.some((b) => b.id === activity.itemId)) {
        openCreatedArtifactDirectly({ kind: 'storyboard', id: activity.itemId });
        return;
      }
    } else if (activity.tab === 'scenes' && activity.itemId) {
      if (scenePlans.some((p) => p.id === activity.itemId)) {
        setActiveScenePlanId(activity.itemId);
      }
    }
    navigateTab(activity.tab);
  };

  const handleRepurposeScriptToCarousel = async (script: ScriptBlueprint) => {
    setRepurposeError(null);
    setIsRepurposingToCarousel(true);
    try {
      const payload = buildScriptToCarouselPayload(script, {
        slideCount: activePersonalization.visualKit.defaultSlideCount,
      });
      const res = await aiFetch('/api/carousels/generate', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          ...payload,
          styleDNA: activeStyle,
          ecoMode: ultraEcoMode,
          profileId: activeCreatorProfileRecord?.id || undefined,
        }),
      });
      const data = await parseJsonResponse<{
        title?: string;
        subtitle?: string;
        caption?: string;
        slides?: unknown;
        error?: string;
      }>(res);
      if (!res.ok) {
        throw new Error(data.error || 'Could not repurpose this script into a carousel.');
      }
      const now = new Date().toISOString();
      const rawNewDeck: CarouselDeck = {
        id: `cdeck-${Date.now()}`,
        title: data.title || payload.title,
        subtitle: data.subtitle || script.subtitle || 'Repurposed from Reel Script',
        formatLabel: payload.formatLabel,
        aspectRatio: activePersonalization.visualKit.defaultAspectRatio,
        slides: sanitizeCarouselSlides(data.slides, payload.slideCount),
        caption: data.caption || script.caption || '',
        productionStage: 'scripted',
        createdAt: now,
        updatedAt: now,
      };
      const newDeck = applyVisualKitToCarouselDeck(
        rawNewDeck,
        activePersonalization.visualKit,
        { defaultCta: getDefaultCtaItem(activePersonalization)?.text || '' }
      );
      handleSaveCarouselDeck(newDeck);
      navigateTab('carousels', { carouselMode: 'photo-designer' });
    } catch (err) {
      setRepurposeError(
        err instanceof Error ? err.message : 'Unable to repurpose script into a carousel right now.'
      );
    } finally {
      setIsRepurposingToCarousel(false);
    }
  };

  const handleLoadMultipliedCarousel = (payload: {
    title: string;
    subtitle: string;
    slides: Array<{
      slideNumber: number;
      role: string;
      headline: string;
      body: string;
      visualCue: string;
    }>;
  }) => {
    const now = new Date().toISOString();
    const mappedSlides = payload.slides.map((s, idx) => ({
      id: `cmult-${Date.now()}-${idx + 1}`,
      slideNumber: s.slideNumber || idx + 1,
      role: s.role || `Slide ${idx + 1}`,
      headline: s.headline || '',
      bodyCopy: s.body || '',
      visualDirection: s.visualCue || '',
      layoutCue: `${activePersonalization.visualKit.defaultAspectRatio} editorial monochrome · bold safe-zone framing`,
    }));
    const rawDeck: CarouselDeck = {
      id: `cdeck-${Date.now()}`,
      title: payload.title || 'Multiplied Carousel',
      subtitle: payload.subtitle || 'Campaign Companion Deck',
      formatLabel: `${mappedSlides.length}-Slide Companion Deck`,
      aspectRatio: activePersonalization.visualKit.defaultAspectRatio,
      slides: sanitizeCarouselSlides(mappedSlides, mappedSlides.length || 7),
      caption: `${payload.title}\n\nSave this post to revisit later.`,
      productionStage: 'scripted',
      createdAt: now,
      updatedAt: now,
    };
    const populatedDeck = populateDeckSlideDesignsFromCopy(rawDeck, {
      overwriteExistingText: true,
    });
    const styledDeck = applyVisualKitToCarouselDeck(
      populatedDeck,
      activePersonalization.visualKit,
      { defaultCta: getDefaultCtaItem(activePersonalization)?.text || '' }
    );
    handleSaveCarouselDeck(styledDeck);
    navigateTab('carousels', { carouselMode: 'photo-designer' });
  };

  const handleClonePacingToStoryboard = (
    analysis: VideoAnalysisResult,
    customTopic?: string
  ) => {
    const board = clonePacingToStoryboardBoard(analysis, customTopic || '');
    handleSaveProductionBoard(board);
    openCreatedArtifactDirectly({ kind: 'storyboard', id: board.id });
  };

  const handleClonePacingToScript = (
    analysis: VideoAnalysisResult,
    customTopic?: string
  ) => {
    const nextDay = Math.max(31, savedScriptsRef.current.length + 1);
    const script = clonePacingToScriptBlueprint(analysis, customTopic || '', nextDay);
    const nextScripts = [script, ...savedScriptsRef.current];
    savedScriptsRef.current = nextScripts;
    setSavedScripts(nextScripts);
    if (googleUserRef.current?.emailVerified) {
      trackCloudWrite(
        'scripts',
        script.id,
        saveScriptToCloud(googleUserRef.current.uid, script),
        'Failed to save cloned pacing script to cloud.'
      );
    }
    openCreatedArtifactDirectly({
      ...inferCreatedScriptArtifactKind(script),
      id: script.id,
    });
  };

  const handleRepurposeCarouselToScript = async (deck: CarouselDeck) => {
    setRepurposeError(null);
    setIsRepurposingToScript(true);
    try {
      const payload = buildCarouselToScriptPayload(deck);
      const nextDayNumber = savedScripts.reduce((m, s) => Math.max(m, s.dayNumber), 30) + 1;
      const res = await aiFetch('/api/scripts/generate', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          topic: payload.topic,
          subtitle: payload.subtitle,
          contrarianAngle: payload.contrarianAngle,
          visualHookConcept: payload.visualHookConcept,
          secretSauceTwist: payload.secretSauceTwist,
          personalNotes: payload.personalNotes,
          category: payload.category,
          dayNumber: nextDayNumber,
          seriesTotal: productionSettings.seriesTotal,
          seriesModeEnabled: productionSettings.seriesModeEnabled,
          targetDurationSeconds: payload.targetDurationSeconds,
          styleDNA: activeStyle,
          referenceSummary: buildReferenceSummary(),
          performanceContext: performanceInsights.promptDigest || undefined,
          ecoMode: ultraEcoMode,
          speakingPaceWpm: activePersonalization.gearFormat.speakingPaceWpm,
          contentOutputLanguage: activePersonalization.identityVoice.contentOutputLanguage,
          tabooWords: activePersonalization.identityVoice.tabooWords,
          gearSummary: [
            activePersonalization.gearFormat.cameraBody,
            activePersonalization.gearFormat.primaryLens,
            activePersonalization.gearFormat.microphone,
          ]
            .filter(Boolean)
            .join(' · '),
          editingSoftware: activePersonalization.gearFormat.editingSoftware,
          defaultCta: getDefaultCtaItem(activePersonalization)?.text || undefined,
        }),
      });
      const data = await parseJsonResponse<{
        dayNumber?: number;
        seriesTotal?: number;
        title?: string;
        subtitle?: string;
        category?: string;
        targetLength?: string;
        goal?: string;
        studioSetup?: ScriptBlueprint['studioSetup'];
        timeline?: Array<Omit<ScriptBlueprint['timeline'][number], 'id'>>;
        textHooks?: Array<{ id?: string; style?: string; label?: string; text?: string }>;
        caption?: string;
        error?: string;
      }>(res);
      if (!res.ok) {
        throw new Error(data.error || 'Could not repurpose this carousel into a Reel script.');
      }
      const now = new Date().toISOString();
      const newScript: ScriptBlueprint = {
        id: `rep-${Date.now()}`,
        dayNumber: data.dayNumber ?? nextDayNumber,
        seriesTotal: data.seriesTotal ?? productionSettings.seriesTotal,
        title: data.title || payload.topic,
        subtitle: data.subtitle || payload.subtitle,
        category: data.category || payload.category,
        targetLength: data.targetLength || `~${payload.targetDurationSeconds} seconds`,
        goal: data.goal || payload.contrarianAngle,
        studioSetup: data.studioSetup || {
          framingAndLighting: activeStyle.defaultFraming,
          bRollNeeded: payload.visualHookConcept,
        },
        timeline: (data.timeline || []).map((b, i) => ({
          ...b,
          id: `rb-${Date.now()}-${i}`,
        })),
        textHooks: Array.isArray(data.textHooks)
          ? data.textHooks.map((h, i) => ({
              id: h.id || `rhook-${Date.now()}-${i}`,
              style: (h.style || 'simple') as NonNullable<ScriptBlueprint['textHooks']>[number]['style'],
              label: h.label || 'Hook',
              text: String(h.text || '').trim(),
            }))
          : undefined,
        caption: data.caption || deck.caption || '',
        source: 'generated',
        productionStage: 'scripted',
        createdAt: now,
        updatedAt: now,
      };
      const nextScripts = [newScript, ...savedScriptsRef.current];
      savedScriptsRef.current = nextScripts;
      setSavedScripts(nextScripts);
      openCreatedArtifactDirectly({
        ...inferCreatedScriptArtifactKind(newScript),
        id: newScript.id,
      });
      if (googleUser?.emailVerified) {
        trackCloudWrite(
          'scripts',
          newScript.id,
          saveScriptToCloud(googleUser.uid, newScript),
          'Failed to save repurposed script to cloud.'
        );
      }
    } catch (err) {
      setRepurposeError(
        err instanceof Error ? err.message : 'Unable to repurpose carousel into a script right now.'
      );
    } finally {
      setIsRepurposingToScript(false);
    }
  };

  const handleReviseScript = async (params: {
    script: ScriptBlueprint;
    adjustmentInstructions: string;
    targetDurationSeconds: number;
    mode: 'replace' | 'copy';
    styleId?: string;
    videoFormat?: string;
    editingStyle?: string;
    contentArchetype?: string;
  }) => {
    setIsRevisingScript(true);
    try {
      const selectedStyle =
        (params.styleId && styleProfiles.find((p) => p.id === params.styleId)) || activeStyle;
      const payload = buildScriptRevisionPayload({
        script: params.script,
        adjustmentInstructions: params.adjustmentInstructions,
        targetDurationSeconds: params.targetDurationSeconds,
        seriesModeEnabled: productionSettings.seriesModeEnabled,
      });

      const res = await aiFetch('/api/scripts/revise', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          ...payload,
          styleDNA: selectedStyle,
          performanceContext: performanceInsights.promptDigest || undefined,
          ecoMode: ultraEcoMode,
          ...(params.videoFormat && params.videoFormat !== 'auto'
            ? { videoFormat: params.videoFormat }
            : {}),
          ...(params.editingStyle && params.editingStyle !== 'auto'
            ? { editingStyle: params.editingStyle }
            : {}),
          ...(params.contentArchetype && params.contentArchetype !== 'auto'
            ? { contentArchetype: params.contentArchetype }
            : {}),
        }),
      });
      const data = await parseJsonResponse<{
        dayNumber?: number;
        seriesTotal?: number;
        title?: string;
        subtitle?: string;
        category?: string;
        targetLength?: string;
        goal?: string;
        studioSetup?: ScriptBlueprint['studioSetup'];
        timeline?: Array<Omit<ScriptBlueprint['timeline'][number], 'id'>>;
        textHooks?: Array<{ id?: string; style?: string; label?: string; text?: string }>;
        caption?: string;
        error?: string;
      }>(res);
      if (!res.ok) {
        throw new Error(data.error || 'Could not redo this script right now.');
      }

      const now = new Date().toISOString();
      const revisedTimeline = (data.timeline || []).map((b, i) => ({
        ...b,
        id: `rev-${Date.now()}-${i}`,
      }));
      const revisedHooks = Array.isArray(data.textHooks)
        ? data.textHooks.map((h, i) => ({
            id: h.id || `revhook-${Date.now()}-${i}`,
            style: (h.style || 'simple') as NonNullable<ScriptBlueprint['textHooks']>[number]['style'],
            label: h.label || 'Hook',
            text: String(h.text || '').trim(),
          }))
        : params.script.textHooks;

      const updatedScript: ScriptBlueprint = {
        ...params.script,
        id: params.mode === 'copy' ? `rev-${Date.now()}` : params.script.id,
        dayNumber: data.dayNumber ?? params.script.dayNumber,
        seriesTotal: data.seriesTotal ?? params.script.seriesTotal,
        title: data.title || params.script.title,
        subtitle: data.subtitle ?? params.script.subtitle,
        category: data.category || params.script.category,
        targetLength: data.targetLength || `~${params.targetDurationSeconds} seconds`,
        goal: data.goal || params.script.goal,
        studioSetup: data.studioSetup || params.script.studioSetup,
        timeline: revisedTimeline.length > 0 ? revisedTimeline : params.script.timeline,
        textHooks: revisedHooks,
        caption: data.caption ?? params.script.caption,
        source: params.mode === 'copy' ? 'generated' : params.script.source,
        createdAt: params.mode === 'copy' ? now : params.script.createdAt,
        updatedAt: now,
      };

      if (params.mode === 'copy') {
        const nextScripts = [updatedScript, ...savedScriptsRef.current];
        savedScriptsRef.current = nextScripts;
        setSavedScripts(nextScripts);
        openCreatedArtifactDirectly({
          ...inferCreatedScriptArtifactKind(updatedScript),
          id: updatedScript.id,
        });
        if (googleUser?.emailVerified) {
          trackCloudWrite(
            'scripts',
            updatedScript.id,
            saveScriptToCloud(googleUser.uid, updatedScript),
            'Failed to save revised script copy to cloud.'
          );
        }
      } else {
        handleUpdateScript(updatedScript);
        recordResumeActivity('studio', updatedScript.title, 'Continue Revised Script', updatedScript.id);
      }
    } finally {
      setIsRevisingScript(false);
    }
  };

  const handleDeleteCarouselDeck = (id: string) => {
    unsyncedLocalIdsRef.current.carousels.delete(id);
    syncPendingQueueToStorage();
    const pendingTimer = carouselSaveTimersRef.current[id];
    if (pendingTimer) {
      window.clearTimeout(pendingTimer);
      delete carouselSaveTimersRef.current[id];
    }
    setCarouselDecks((prev) => {
      const next = prev.filter((d) => d.id !== id);
      if (next.length === 0) {
        const blank = createBlankCarouselDeck(7, 'Personal Story → Practical Lesson', {
          aspectRatio: activePersonalization.visualKit.defaultAspectRatio,
          watermarkHandle:
            activePersonalization.visualKit.watermarkHandle ||
            creatorProfile?.instagramHandle ||
            undefined,
          defaultCta: getDefaultCtaItem(activePersonalization)?.text || undefined,
        });
        setActiveCarouselDeckId(blank.id);
        return [blank];
      }
      if (activeCarouselDeckId === id) {
        setActiveCarouselDeckId(next[0].id);
      }
      return next;
    });
    if (googleUserRef.current?.emailVerified) {
      deleteCarouselDeckFromCloud(googleUserRef.current.uid, id).catch((err) => {
        setCloudError(err instanceof Error ? err.message : 'Failed to delete carousel deck from cloud.');
      });
    }
  };

  const handleAddCarouselBlueprint = (bp: CarouselReferenceBlueprint) => {
    setCarouselBlueprints((prev) => [bp, ...prev].slice(0, 12));
    if (googleUserRef.current?.emailVerified) {
      trackCloudWrite(
        'carouselBlueprints',
        bp.id,
        saveCarouselBlueprintToCloud(googleUserRef.current.uid, bp),
        'Failed to save carousel blueprint to cloud.'
      );
    }
  };

  const handleSaveCarouselStyleRef = (refItem: CarouselStyleReference) => {
    setCarouselStyleRefs((prev) => {
      const exists = prev.some((r) => r.id === refItem.id);
      const next = exists
        ? prev.map((r) => (r.id === refItem.id ? refItem : r))
        : [refItem, ...prev];
      return next.slice(0, 24);
    });
    if (googleUserRef.current?.emailVerified) {
      trackCloudWrite(
        'carouselStyleRefs',
        refItem.id,
        saveCarouselStyleRefToCloud(googleUserRef.current.uid, refItem),
        'Failed to save carousel style reference to cloud.'
      );
    }
  };

  const handleDeleteCarouselStyleRef = (refId: string) => {
    unsyncedLocalIdsRef.current.carouselStyleRefs.delete(refId);
    syncPendingQueueToStorage();
    setCarouselStyleRefs((prev) => prev.filter((r) => r.id !== refId));
    if (googleUserRef.current?.emailVerified) {
      deleteCarouselStyleRefFromCloud(googleUserRef.current.uid, refId).catch((err) => {
        setCloudError(
          err instanceof Error ? err.message : 'Failed to delete carousel style reference from cloud.'
        );
      });
    }
  };

  const handleToggleBrowserAlerts = async () => {
    if (typeof window === 'undefined' || !('Notification' in window)) return;
    if (browserAlertsEnabled && Notification.permission === 'granted') {
      setBrowserAlertsEnabled(false);
      persistWorkspaceDebounced({ browserAlertsEnabled: false });
      return;
    }
    try {
      const permission =
        Notification.permission === 'granted'
          ? 'granted'
          : await Notification.requestPermission();
      setNotificationPermission(permission);
      if (permission === 'granted') {
        setBrowserAlertsEnabled(true);
        persistWorkspaceDebounced({ browserAlertsEnabled: true });
      }
    } catch {
      setBrowserAlertsEnabled(false);
      persistWorkspaceDebounced({ browserAlertsEnabled: false });
    }
  };

  const buildSanitizedIdeaNote = (payload: {
    title?: string;
    content: string;
    category: IdeaNoteCategory;
    priority?: IdeaNotePriority;
    remindAt: string | null;
    pinned?: boolean;
    hashtags?: string[];
    imageUrl?: string;
    images?: IdeaNoteImageAttachment[];
  }): IdeaNote => {
    const nowIso = new Date().toISOString();
    const { imageUrl, images } = sanitizeNoteImages(payload.images, payload.imageUrl);
    const hasImages = Boolean(images && images.length > 0);
    const cleanTags = sanitizeNoteHashtags(payload.hashtags);
    return sanitizeIdeaNoteForStorage({
      id: `note-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      title: deriveNoteTitle(payload.content, payload.title, { hasImages }),
      content: payload.content.trim(),
      category: payload.category,
      status: 'inbox',
      priority: normalizeNotePriority(payload.priority),
      ...(cleanTags.length > 0 ? { hashtags: cleanTags } : {}),
      ...(imageUrl ? { imageUrl } : {}),
      ...(images && images.length > 0 ? { images } : {}),
      pinned: Boolean(payload.pinned),
      remindAt: payload.remindAt,
      snoozeCount: 0,
      createdDevice: activeCaptureDevice,
      createdAt: nowIso,
      updatedAt: nowIso,
    });
  };

  const handleCreateIdeaNote = (payload: {
    title?: string;
    content: string;
    category: IdeaNoteCategory;
    priority?: IdeaNotePriority;
    remindAt: string | null;
    pinned?: boolean;
    hashtags?: string[];
    imageUrl?: string;
    images?: IdeaNoteImageAttachment[];
  }): IdeaNote => {
    const newNote = buildSanitizedIdeaNote(payload);
    const nextNotes = [newNote, ...ideaNotesRef.current];
    ideaNotesRef.current = nextNotes;
    setIdeaNotes(nextNotes);
    setReminderNowMs(Date.now());
    if (canPersistWorkspaceLocallyRef.current) {
      try {
        window.localStorage.setItem(
          STORAGE_KEYS.notes,
          JSON.stringify(nextNotes.map(sanitizeIdeaNoteForStorage))
        );
      } catch {
        // ignore storage quota errors
      }
    }
    if (typeof window !== 'undefined') {
      window.dispatchEvent(new CustomEvent('youtumax:note-created', { detail: { note: newNote } }));
    }
    if (googleUser?.emailVerified) {
      trackCloudWrite(
        'notes',
        newNote.id,
        saveNoteToCloud(googleUser.uid, newNote),
        'Failed to save idea note to cloud.'
      );
    }
    return newNote;
  };

  const handleRouteQuickNoteToBoard = (
    note: IdeaNote,
    route: QuickNoteBoardRouteOptions
  ) => {
    const targetBoard =
      aiBoards.find((b) => b.id === route.boardId) ||
      aiBoards.find((b) => b.id === activeAiBoardId) ||
      aiBoards[0];
    if (!targetBoard) return;

    const noteImages = getNoteImages(note);
    const primaryImageUrl = noteImages[0]?.url;
    const cleanTags = sanitizeNoteHashtags(note.hashtags);
    const nowIso = new Date().toISOString();
    let createdNodeId = '';

    handleUpdateAiBoard(targetBoard.id, (prev) => {
      const targetGroup = route.groupId
        ? (prev.groups || []).find((g) => g.id === route.groupId)
        : null;
      const chatNode = (prev.nodes || []).find((n) => n.kind === 'chat');

      if (targetGroup) {
        const stamp = Date.now();
        const rand = Math.random().toString(36).slice(2, 6);
        const nodeId = `node-note-${stamp}-${rand}`;
        createdNodeId = nodeId;
        const memberIds = getGroupMemberNodeIds(targetGroup, prev.nodes || []);
        const memberNodes = (prev.nodes || []).filter((n) => memberIds.includes(n.id));
        const cardWidth = Math.max(
          280,
          Math.min(340, (targetGroup.width || 360) - BOARD_GROUP_PAD_X * 2)
        );
        const cardHeight = primaryImageUrl ? 268 : 196;
        const lowestBottom = memberNodes.reduce(
          (maxY, n) => Math.max(maxY, n.y + (n.height || 180)),
          targetGroup.y + BOARD_GROUP_PAD_TOP - BOARD_GROUP_CARD_GAP
        );
        const nextY = Math.round(lowestBottom + BOARD_GROUP_CARD_GAP);
        const nextX = Math.round(targetGroup.x + BOARD_GROUP_PAD_X);
        const maxZ = (prev.nodes || []).reduce((acc, n) => Math.max(acc, n.zIndex || 1), 1);

        const newNode: AiBoardNode = {
          id: nodeId,
          kind: primaryImageUrl ? 'image' : 'note',
          title: note.title.slice(0, 120) || 'Quick Note',
          x: nextX,
          y: nextY,
          width: cardWidth,
          height: cardHeight,
          zIndex: maxZ + 1,
          accentColor: '#38bdf8',
          content: note.content,
          ...(primaryImageUrl ? { thumbnailUrl: primaryImageUrl } : {}),
          ...(cleanTags.length > 0 ? { highlights: cleanTags.slice(0, 6) } : {}),
          createdAt: nowIso,
          updatedAt: nowIso,
        };

        const requiredGroupHeight = nextY + cardHeight + BOARD_GROUP_PAD_BOTTOM - targetGroup.y;
        const requiredGroupWidth = cardWidth + BOARD_GROUP_PAD_X * 2;
        const nextGroups = (prev.groups || []).map((g) =>
          g.id === targetGroup.id
            ? {
                ...g,
                width: Math.max(g.width, requiredGroupWidth),
                height: Math.max(g.height, requiredGroupHeight),
                collapsed: false,
              }
            : g
        );

        const groupAlreadyWired = Boolean(
          chatNode &&
            (prev.edges || []).some(
              (e) =>
                e.sourceType === 'group' &&
                e.sourceId === targetGroup.id &&
                e.targetId === chatNode.id &&
                !e.isPaused
            )
        );

        const nextEdges =
          route.wireToAgent && chatNode && !groupAlreadyWired
            ? [
                ...(prev.edges || []),
                {
                  id: `edge-note-${stamp}-${rand}`,
                  sourceId: nodeId,
                  sourceType: 'node' as const,
                  targetId: chatNode.id,
                  label: 'Quick Note',
                },
              ]
            : [...(prev.edges || [])];

        return {
          ...prev,
          groups: nextGroups,
          nodes: [...(prev.nodes || []), newNode],
          edges: nextEdges,
          updatedAt: nowIso,
        };
      }

      const placed = placeImportedNodeIntoExistingBoard(prev, {
        kind: primaryImageUrl ? 'image' : 'note',
        title: note.title,
        content: note.content,
        ...(primaryImageUrl ? { thumbnailUrl: primaryImageUrl } : {}),
        ...(cleanTags.length > 0 ? { highlights: cleanTags.slice(0, 6) } : {}),
        width: 320,
        height: primaryImageUrl ? 268 : 200,
        accentColor: '#38bdf8',
        edgeLabel: 'Quick Note',
      });
      createdNodeId = placed.importedNodeId;

      if (!route.wireToAgent) {
        return {
          ...placed.board,
          edges: (placed.board.edges || []).filter(
            (e) => !(e.sourceType === 'node' && e.sourceId === placed.importedNodeId)
          ),
        };
      }
      return placed.board;
    });

    setActiveAiBoardId(targetBoard.id);
    if (createdNodeId) {
      setBoardFocusNodeRequest({ nodeId: createdNodeId, id: Date.now() });
    }
  };

  const handleSaveQuickNoteFromModal = (payload: QuickNoteSavePayload) => {
    let savedNote: IdeaNote;
    if (payload.destination === 'board' && payload.boardRoute) {
      savedNote = buildSanitizedIdeaNote(payload);
      handleRouteQuickNoteToBoard(savedNote, payload.boardRoute);
    } else {
      savedNote = handleCreateIdeaNote(payload);
    }

    if (payload.sendToAiAgent) {
      handleBuildNoteInStudio(savedNote);
    }
  };

  const handleCreateCalendarTask = (payload: {
    dateKey: string;
    title: string;
    notes?: string;
    category: CalendarPlanCategory;
    priority: IdeaNotePriority;
    linkedScriptId?: string;
    linkedNoteId?: string;
  }) => {
    const nowIso = new Date().toISOString();
    const newTask: CalendarPlanItem = {
      id: `plan-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      dateKey: payload.dateKey,
      title: payload.title.trim().slice(0, 180),
      ...(payload.notes?.trim() ? { notes: payload.notes.trim().slice(0, 1000) } : {}),
      category: payload.category,
      priority: normalizeNotePriority(payload.priority),
      completed: false,
      ...(payload.linkedScriptId ? { linkedScriptId: payload.linkedScriptId } : {}),
      ...(payload.linkedNoteId ? { linkedNoteId: payload.linkedNoteId } : {}),
      createdAt: nowIso,
      updatedAt: nowIso,
    };
    const nextTasks = [newTask, ...calendarTasksRef.current];
    calendarTasksRef.current = nextTasks;
    setCalendarTasks(nextTasks);
    if (canPersistWorkspaceLocallyRef.current) {
      saveJsonScoped(STORAGE_KEYS.calendarTasks, nextTasks);
    }
    if (googleUser?.emailVerified) {
      trackCloudWrite(
        'calendarTasks',
        newTask.id,
        saveCalendarTaskToCloud(googleUser.uid, newTask),
        'Failed to save calendar task to cloud.'
      );
    }
  };

  const handleAttachNoteToCalendar = (
    note: IdeaNote,
    dateKey: string,
    category?: CalendarPlanCategory
  ) => {
    handleCreateCalendarTask(
      buildCalendarTaskFromNote(note, dateKey, category ? { category } : undefined)
    );
  };

  const handleOpenCalendarDate = (dateKey: string) => {
    setHomeFocusedDateKey(dateKey);
    setPipelineMode('timeline');
    setPlanSubView('timeline');
    navigateTab('home');
  };

  const handleUpdateCalendarTask = (taskId: string, patch: Partial<CalendarPlanItem>) => {
    const existing = calendarTasksRef.current.find((t) => t.id === taskId);
    if (!existing) return;
    const updatedTask: CalendarPlanItem = {
      ...existing,
      ...patch,
      updatedAt: new Date().toISOString(),
    };
    const nextTasks = calendarTasksRef.current.map((t) => (t.id === taskId ? updatedTask : t));
    calendarTasksRef.current = nextTasks;
    setCalendarTasks(nextTasks);
    if (canPersistWorkspaceLocallyRef.current) {
      saveJsonScoped(STORAGE_KEYS.calendarTasks, nextTasks);
    }
    if (googleUser?.emailVerified) {
      trackCloudWrite(
        'calendarTasks',
        updatedTask.id,
        saveCalendarTaskToCloud(googleUser.uid, updatedTask),
        'Failed to update calendar task in cloud.'
      );
    }
  };

  const handleDeleteCalendarTask = (taskId: string) => {
    unsyncedLocalIdsRef.current.calendarTasks.delete(taskId);
    syncPendingQueueToStorage();
    const nextTasks = calendarTasksRef.current.filter((t) => t.id !== taskId);
    calendarTasksRef.current = nextTasks;
    setCalendarTasks(nextTasks);
    if (canPersistWorkspaceLocallyRef.current) {
      saveJsonScoped(STORAGE_KEYS.calendarTasks, nextTasks);
    }
    if (googleUser?.emailVerified) {
      deleteCalendarTaskFromCloud(googleUser.uid, taskId).catch((err) => {
        setCloudError(
          err instanceof Error ? err.message : 'Failed to delete calendar task from cloud.'
        );
      });
    }
  };

  // Executes real-time hands-free voice commands triggered by Gemini 3.8 Live function calling
  const handleExecuteVoiceTool = (call: LiveToolCallPayload): VoiceToolExecutionResult => {
    const args = call.args || {};

    if (call.name === 'create_idea_note') {
      const title = typeof args.title === 'string' ? args.title.trim() : '';
      const content = typeof args.content === 'string' ? args.content.trim() : title;
      if (!title && !content) {
        return { ok: false, summary: 'Note skipped: missing title or content.' };
      }
      const category = sanitizeVoiceNoteCategory(args.category);
      const preset = sanitizeVoiceReminderPreset(args.reminderPreset);
      const remindAt = preset === 'none' ? null : computeReminderPreset(preset);
      handleCreateIdeaNote({
        title: title || deriveNoteTitle(content),
        content: content || title,
        category,
        remindAt,
      });
      return {
        ok: true,
        summary: `Saved note "${title || deriveNoteTitle(content)}"${
          preset !== 'none' ? ` (reminder: ${preset})` : ''
        } to Idea Notes.`,
        details: { category, reminderPreset: preset, device: activeCaptureDevice },
      };
    }

    if (call.name === 'update_active_script') {
      const target =
        savedScriptsRef.current.find((s) => s.id === activeScriptId) ?? savedScriptsRef.current[0];
      if (!target) {
        return { ok: false, summary: 'No active script found in Script Studio.' };
      }
      const changes: string[] = [];
      let nextTimeline = target.timeline;
      if (
        (typeof args.openingOnScreenHook === 'string' && args.openingOnScreenHook.trim()) ||
        (typeof args.openingSpokenHook === 'string' && args.openingSpokenHook.trim())
      ) {
        nextTimeline = target.timeline.map((beat, idx) => {
          if (idx !== 0) return beat;
          return {
            ...beat,
            ...(typeof args.openingOnScreenHook === 'string' && args.openingOnScreenHook.trim()
              ? { onScreenText: args.openingOnScreenHook.trim() }
              : {}),
            ...(typeof args.openingSpokenHook === 'string' && args.openingSpokenHook.trim()
              ? { spokenScript: args.openingSpokenHook.trim() }
              : {}),
          };
        });
        if (typeof args.openingOnScreenHook === 'string' && args.openingOnScreenHook.trim()) {
          changes.push(`Beat 1 text hook -> "${args.openingOnScreenHook.trim()}"`);
        }
        if (typeof args.openingSpokenHook === 'string' && args.openingSpokenHook.trim()) {
          changes.push('Beat 1 spoken hook');
        }
      }

      const nextTitle =
        typeof args.title === 'string' && args.title.trim() ? args.title.trim() : target.title;
      if (nextTitle !== target.title) changes.push(`Title -> "${nextTitle}"`);

      const nextGoal =
        typeof args.goal === 'string' && args.goal.trim() ? args.goal.trim() : target.goal;
      if (nextGoal !== target.goal) changes.push('Goal');

      const nextCaption =
        typeof args.caption === 'string' && args.caption.trim()
          ? args.caption.trim()
          : target.caption;
      if (nextCaption !== target.caption) changes.push('Instagram Caption');

      if (changes.length === 0) {
        return { ok: false, summary: 'No valid script fields were provided to update.' };
      }

      const updated: ScriptBlueprint = {
        ...target,
        title: nextTitle,
        goal: nextGoal,
        timeline: nextTimeline,
        caption: nextCaption,
        updatedAt: new Date().toISOString(),
      };
      handleUpdateScript(updated);
      return {
        ok: true,
        summary: `Updated "${updated.title}": ${changes.join(', ')}.`,
        details: { scriptId: updated.id, changes },
      };
    }

    if (call.name === 'navigate_studio_tab') {
      const targetTab = sanitizeStudioTab(args.tab);
      if (!targetTab) {
        return { ok: false, summary: `Unknown studio section "${String(args.tab || '')}".` };
      }
      navigateTab(targetTab as ActiveTab);
      return {
        ok: true,
        summary: `Switched website to ${targetTab.toUpperCase()} (Live Voice stayed connected).`,
        details: { tab: targetTab },
      };
    }

    if (call.name === 'send_to_brainstorm') {
      const thought = typeof args.rawThought === 'string' ? args.rawThought.trim() : '';
      if (!thought) {
        return { ok: false, summary: 'Could not send empty idea to Brainstorm.' };
      }
      const duration =
        typeof args.targetDurationSeconds === 'number' && Number.isFinite(args.targetDurationSeconds)
          ? Math.max(15, Math.min(180, Math.round(args.targetDurationSeconds)))
          : 40;
      handleSendTextToBrainstorm(thought, duration);
      return {
        ok: true,
        summary: `Loaded idea into Brainstorm (${duration}s target).`,
        details: { targetDurationSeconds: duration },
      };
    }

    if (call.name === 'toggle_ultra_eco_mode') {
      const enabled = Boolean(args.enabled);
      const nextLevel: ReasoningLevel = enabled ? 'LOW' : 'MEDIUM';
      handleChangeReasoningLevel(nextLevel);
      return {
        ok: true,
        summary: `Gemini 4 Hydrogen reasoning set to ${nextLevel}.`,
        details: { reasoningLevel: nextLevel },
      };
    }

    return { ok: false, summary: `Unrecognized command "${call.name}".` };
  };

  const handleUpdateIdeaNote = (noteId: string, patch: Partial<IdeaNote>) => {
    const existing = ideaNotesRef.current.find((note) => note.id === noteId);
    if (!existing) return;
    const updatedNote = mergeIdeaNotePatch(existing, patch);
    const nextNotes = ideaNotesRef.current.map((note) => (note.id === noteId ? updatedNote : note));
    ideaNotesRef.current = nextNotes;
    setIdeaNotes(nextNotes);
    setReminderNowMs(Date.now());
    if (googleUser?.emailVerified) {
      trackCloudWrite(
        'notes',
        updatedNote.id,
        saveNoteToCloud(googleUser.uid, updatedNote),
        'Failed to update idea note in cloud.'
      );
    }
  };

  const handleSnoozeIdeaNote = (
    noteId: string,
    preset: ReminderPreset,
    customIso?: string | null
  ) => {
    const existing = ideaNotesRef.current.find((note) => note.id === noteId);
    if (!existing) return;
    const nextRemindAt =
      customIso !== undefined ? customIso : computeReminderPreset(preset, Date.now());
    const updatedNote = mergeIdeaNotePatch(existing, {
      remindAt: nextRemindAt,
      snoozeCount: nextRemindAt ? existing.snoozeCount + 1 : existing.snoozeCount,
    });
    const nextNotes = ideaNotesRef.current.map((note) => (note.id === noteId ? updatedNote : note));
    ideaNotesRef.current = nextNotes;
    setIdeaNotes(nextNotes);
    setReminderNowMs(Date.now());
    if (googleUser?.emailVerified) {
      trackCloudWrite(
        'notes',
        updatedNote.id,
        saveNoteToCloud(googleUser.uid, updatedNote),
        'Failed to update note reminder in cloud.'
      );
    }
  };

  const handleDeleteIdeaNote = (noteId: string) => {
    unsyncedLocalIdsRef.current.notes.delete(noteId);
    syncPendingQueueToStorage();
    const nextNotes = ideaNotesRef.current.filter((n) => n.id !== noteId);
    ideaNotesRef.current = nextNotes;
    setIdeaNotes(nextNotes);
    if (copilotContext?.kind === 'note' && copilotContext.id === noteId) {
      setCopilotContext(null);
    }
    unlinkAssetFromAgent('board_item', noteId);
    const noteCascade = reconcileNoteDeleteCascade(noteId, calendarTasksRef.current);
    if (noteCascade.changedCalendarTasks.length > 0) {
      calendarTasksRef.current = noteCascade.calendarTasks;
      setCalendarTasks(noteCascade.calendarTasks);
      if (googleUserRef.current?.emailVerified) {
        for (const task of noteCascade.changedCalendarTasks) {
          trackCloudWrite(
            'calendarTasks',
            task.id,
            saveCalendarTaskToCloud(googleUserRef.current.uid, task),
            'Failed to detach deleted note from calendar task.'
          );
        }
      }
      emitEcosystemEvent('timeline:updated', {
        source: 'note-delete',
        itemId: noteId,
      });
    }
    if (googleUser?.emailVerified) {
      deleteNoteFromCloud(googleUser.uid, noteId).catch((err) => {
        setCloudError(err instanceof Error ? err.message : 'Failed to delete note from cloud.');
      });
    }
    emitEcosystemEvent('board:updated', {
      source: 'note-delete',
      itemId: noteId,
    });
  };

  const handleSendNoteToBrainstorm = (note: IdeaNote) => {
    handleUpdateIdeaNote(note.id, {
      status: 'in_progress',
      remindAt: null,
    });
    handleSendTextToBrainstorm(noteToBrainstormPrompt(note), 40);
  };

  const handleSendNoteToCarousel = (note: IdeaNote) => {
    handleUpdateIdeaNote(note.id, {
      status: 'in_progress',
      remindAt: null,
    });
    setPendingCarouselSeed(noteToCarouselSeed(note));
    navigateTab('carousels', { carouselMode: 'script-planner' });
  };

  const handleAddStyleProfile = (profile: StyleDNA) => {
    setStyleProfiles((prev) => ensureBuiltInStyleProfiles([profile, ...prev]));
    if (googleUser?.emailVerified) {
      trackCloudWrite(
        'styles',
        profile.id,
        saveStyleToCloud(googleUser.uid, profile),
        'Failed to save style profile to cloud.'
      );
    }
  };

  const handleUpdateStyleProfile = (profile: StyleDNA) => {
    if (isBuiltInStyleId(profile.id)) return;
    setStyleProfiles((prev) =>
      prev.map((item) => (item.id === profile.id ? profile : item))
    );
    if (googleUser?.emailVerified) {
      trackCloudWrite(
        'styles',
        profile.id,
        saveStyleToCloud(googleUser.uid, profile),
        'Failed to update style profile in cloud.'
      );
    }
  };

  const handleDeleteStyleProfile = (styleId: string) => {
    if (isBuiltInStyleId(styleId)) return;
    setStyleProfiles((prev) => prev.filter((item) => item.id !== styleId));
    if (activeStyleId === styleId) {
      setActiveStyleId(DEFAULT_STYLE_DNA.id);
      persistWorkspaceDebounced({ activeStyleId: DEFAULT_STYLE_DNA.id });
    }
    if (googleUser?.emailVerified) {
      trackCloudWrite(
        'styles',
        styleId,
        deleteStyleFromCloud(googleUser.uid, styleId),
        'Failed to delete style profile from cloud.'
      );
    }
  };

  const handleRecordExport = (result: GoogleDocExportResult) => {
    const next = [result, ...exportHistoryRef.current.filter((e) => e.documentId !== result.documentId)].slice(0, 15);
    setExportHistory(next);
    persistWorkspaceDebounced({ exportHistory: next });
  };

  const handleLinkScriptDoc = (
    scriptId: string,
    result: GoogleDocExportResult,
    syncMode: 'dedicated' | 'appended'
  ) => {
    const nowIso = new Date().toISOString();
    const target = savedScriptsRef.current.find((s) => s.id === scriptId);
    if (!target) return;
    const updated: ScriptBlueprint = {
      ...target,
      googleDocId: result.documentId,
      googleDocUrl: result.documentUrl,
      googleDocSyncMode: syncMode,
      googleDocSyncedAt: nowIso,
      autoDocSync: syncMode === 'dedicated' ? (target.autoDocSync ?? true) : false,
    };
    setSavedScripts((prev) => prev.map((s) => (s.id === scriptId ? updated : s)));
    setDocSyncErrorMap((prev) => {
      if (!prev[scriptId]) return prev;
      const copy = { ...prev };
      delete copy[scriptId];
      return copy;
    });
    if (googleUserRef.current?.emailVerified) {
      trackCloudWrite(
        'scripts',
        updated.id,
        saveScriptToCloud(googleUserRef.current.uid, updated),
        'Failed to save Google Doc link to cloud.'
      );
    }
  };

  const handleToggleScriptAutoDocSync = (scriptId: string, enabled: boolean) => {
    const target = savedScriptsRef.current.find((s) => s.id === scriptId);
    if (!target) return;
    const updated: ScriptBlueprint = {
      ...target,
      autoDocSync: enabled,
    };
    setSavedScripts((prev) => prev.map((s) => (s.id === scriptId ? updated : s)));
    if (googleUserRef.current?.emailVerified) {
      trackCloudWrite(
        'scripts',
        updated.id,
        saveScriptToCloud(googleUserRef.current.uid, updated),
        'Failed to update script auto-sync preference in cloud.'
      );
    }
  };

  const executeSingleDocSync = async (script: ScriptBlueprint) => {
    if (!script.googleDocId || !accessToken) return;
    if (docSyncInFlightRef.current.has(script.id)) return;
    docSyncInFlightRef.current.add(script.id);
    setDocSyncingIds((prev) => new Set([...prev, script.id]));
    setDocSyncErrorMap((prev) => {
      if (!prev[script.id]) return prev;
      const copy = { ...prev };
      delete copy[script.id];
      return copy;
    });
    try {
      const { replaceGoogleDocWithScript } = await import('./lib/googleDocs');
      const result = await replaceGoogleDocWithScript(script.googleDocId, script, accessToken);
      const syncedIso = new Date().toISOString();
      const latest = savedScriptsRef.current.find((s) => s.id === script.id) ?? script;
      // Preserve updatedAt so syncing does NOT falsely re-trigger isScriptDocOutOfSync
      const stamped: ScriptBlueprint = {
        ...latest,
        googleDocId: result.documentId,
        googleDocUrl: result.documentUrl,
        googleDocSyncMode: 'dedicated',
        googleDocSyncedAt: syncedIso,
      };
      setSavedScripts((prev) => prev.map((s) => (s.id === script.id ? stamped : s)));
      handleRecordExport(result);
      if (googleUserRef.current?.emailVerified) {
        trackCloudWrite(
          'scripts',
          stamped.id,
          saveScriptToCloud(googleUserRef.current.uid, stamped),
          'Failed to save Doc sync timestamp to cloud.'
        );
      }
    } catch (err) {
      setDocSyncErrorMap((prev) => ({
        ...prev,
        [script.id]: err instanceof Error ? err.message : 'Failed to sync Google Doc.',
      }));
    } finally {
      docSyncInFlightRef.current.delete(script.id);
      setDocSyncingIds((prev) => {
        const next = new Set(prev);
        next.delete(script.id);
        return next;
      });
    }
  };

  const handleSyncPendingDocsNow = async () => {
    if (!accessToken || isAutoSyncingDocs) return;
    const queue = planAutoDocSyncQueue(savedScriptsRef.current, {
      globalEnabled: true,
      hasAccessToken: true,
      inFlightIds: docSyncInFlightRef.current,
    });
    if (queue.length === 0) return;
    setIsAutoSyncingDocs(true);
    try {
      for (const script of queue) {
        await executeSingleDocSync(script);
      }
    } finally {
      setIsAutoSyncingDocs(false);
    }
  };

  const handleRequestToggleAutoDocSync = (nextEnabled: boolean) => {
    if (!nextEnabled) {
      setAutoDocSyncEnabled(false);
      persistWorkspaceDebounced({ autoDocSyncEnabled: false });
      return;
    }
    setPendingDocSyncConfirm({ kind: 'enable-global' });
  };

  const handleRequestManualSyncScriptDoc = (scriptId: string) => {
    const target = savedScriptsRef.current.find((s) => s.id === scriptId);
    if (!target || !target.googleDocId || target.googleDocSyncMode !== 'dedicated') return;
    if (!accessToken) {
      navigateTab('library', { libraryTab: 'docs' });
      return;
    }
    if (autoDocSyncEnabled) {
      void executeSingleDocSync(target);
      return;
    }
    setPendingDocSyncConfirm({ kind: 'sync-single', scriptId });
  };

  const handleToggleAutoImageSync = (nextEnabled: boolean) => {
    setAutoImageSyncEnabled(nextEnabled);
    persistWorkspaceDebounced({ autoImageSyncEnabled: nextEnabled });
  };

  const pendingAutoDocQueue = useMemo(
    () =>
      savedScripts.filter(
        (s) =>
          Boolean(s.googleDocId) &&
          s.googleDocSyncMode === 'dedicated' &&
          s.autoDocSync !== false &&
          (!s.googleDocSyncedAt || Date.parse(s.updatedAt || '') - Date.parse(s.googleDocSyncedAt || '') > 1500)
      ),
    [savedScripts]
  );

  const linkedDedicatedDocsCount = useMemo(
    () =>
      savedScripts.filter((s) => Boolean(s.googleDocId) && s.googleDocSyncMode === 'dedicated')
        .length,
    [savedScripts]
  );

  // Debounced background Auto Google Doc Sync loop when enabled & OAuth token is present
  useEffect(() => {
    if (!autoDocSyncEnabled || !accessToken) return;
    const queue = planAutoDocSyncQueue(savedScripts, {
      globalEnabled: autoDocSyncEnabled,
      hasAccessToken: Boolean(accessToken),
      inFlightIds: docSyncInFlightRef.current,
    });
    if (queue.length === 0) return;

    const timer = window.setTimeout(() => {
      void (async () => {
        setIsAutoSyncingDocs(true);
        try {
          for (const script of queue) {
            await executeSingleDocSync(script);
          }
        } finally {
          setIsAutoSyncingDocs(false);
        }
      })();
    }, 1500);

    return () => window.clearTimeout(timer);
  }, [savedScripts, autoDocSyncEnabled, accessToken]);

  const handleCreateChatThread = (model: ChatModelId, rolePreset: DirectorRolePreset) => {
    const thread = createInitialChatThread(model, rolePreset);
    setChatThreads((prev) => [thread, ...prev]);
    setActiveChatId(thread.id);
    if (googleUser?.emailVerified) {
      trackCloudWrite(
        'chats',
        thread.id,
        saveChatThreadToCloud(googleUser.uid, thread),
        'Failed to save AI Director chat to cloud.'
      );
    }
  };

  const handleUpdateChatThread = (updated: ChatThread) => {
    setChatThreads((prev) => prev.map((t) => (t.id === updated.id ? updated : t)));
    if (googleUser?.emailVerified) {
      trackCloudWrite(
        'chats',
        updated.id,
        saveChatThreadToCloud(googleUser.uid, updated),
        'Failed to sync AI Director chat to cloud.'
      );
    }
  };

  const handleDeleteChatThread = (id: string) => {
    unsyncedLocalIdsRef.current.chats.delete(id);
    syncPendingQueueToStorage();
    setChatThreads((prev) => {
      const next = prev.filter((t) => t.id !== id);
      if (activeChatId === id) {
        setActiveChatId(next[0]?.id ?? '');
      }
      return next;
    });
    if (googleUser?.emailVerified) {
      deleteChatThreadFromCloud(googleUser.uid, id).catch((err) => {
        setCloudError(err instanceof Error ? err.message : 'Failed to delete chat from cloud.');
      });
    }
  };

  const handleTrackGenerated = (track: MusicTrackRecord) => {
    setMusicTracks((prev) => [track, ...prev].slice(0, 20));
    if (googleUser?.emailVerified) {
      trackCloudWrite(
        'tracks',
        track.id,
        saveMusicTrackToCloud(googleUser.uid, track),
        'Failed to save Sound Lab track to cloud.'
      );
    }
  };

  const handleAnalyzerFilePicked = (file: File | null) => {
    setAnalyzerError(null);
    if (!file) return;
    const inferredMime = inferVideoMimeType(file.name, file.type);
    if (!inferredMime) {
      setAnalyzerError('Please upload a valid video file (MP4, MOV, M4V, or WebM).');
      return;
    }
    if (file.size > MAX_VIDEO_UPLOAD_BYTES) {
      setAnalyzerError(
        `Video must be ${formatFileSizeLabel(MAX_VIDEO_UPLOAD_BYTES)} or smaller.`
      );
      return;
    }
    if (analyzerPreviewUrl && analyzerPreviewUrl.startsWith('blob:')) {
      URL.revokeObjectURL(analyzerPreviewUrl);
    }
    // Immediately clear any previous blueprint, job state, and metadata so older scenes NEVER render under a new video
    setAnalyzerResult(null);
    setAnalyzerJob(null);
    setAnalyzerLinkMeta(null);
    setAnalyzerVideoMeta(null);
    setAnalyzerFile(file);
    setAnalyzerPreviewUrl(URL.createObjectURL(file));
    void inspectBrowserVideoFile(file)
      .then((meta) => {
        setAnalyzerVideoMeta(meta);
      })
      .catch(() => {
        // ignore if metadata probe fails
      });
  };

  const handleAnalyzerClearFile = () => {
    if (analyzerPreviewUrl && analyzerPreviewUrl.startsWith('blob:')) {
      URL.revokeObjectURL(analyzerPreviewUrl);
    }
    setAnalyzerFile(null);
    setAnalyzerPreviewUrl(null);
    setAnalyzerResult(null);
    setAnalyzerJob(null);
    setAnalyzerLinkMeta(null);
    setAnalyzerVideoMeta(null);
    setAnalyzerError(null);
  };

  const handleDeleteSavedAnalysis = (analysisId: string) => {
    setSavedAnalyses((prev) => prev.filter((item) => item.id !== analysisId));
    setAnalyzerResult((curr) => (curr?.id === analysisId ? null : curr));
    const uid = googleUserRef.current?.uid || syncedUid;
    if (uid) {
      deleteVideoAnalysisFromCloud(uid, analysisId).catch((err) => {
        console.warn('[VideoAnalyzer] Cloud delete failed:', err);
      });
    }
  };

  const handleLoadAnalyzerDemoSample = () => {
    const sample = normalizeVisualBlueprintResult({
      id: 'demo-sample-visual-blueprint',
      fileName: 'Demo Sample — 3-Second Visual Hook Breakdown.mp4',
      analyzedAt: new Date().toISOString(),
      summary:
        'A fast-paced 24-second vertical Reel that opens with a bold mid-action visual contrast, resets visual rhythm every 2.2 seconds, and closes with a crisp before/after payoff.',
      estimatedDuration: '24s',
      videoDurationSec: 24,
      overallScoreWhyItWorked:
        'Immediate physical action in frame 1 stops the thumb before audio registers, while tight cut cadence and concrete visual proof hold viewers through the final payoff.',
      hookDeconstruction: {
        visualHook:
          'Tight 50mm close-up starting mid-motion with tungsten practical backlight separating the subject from a dark studio backdrop.',
        spokenHook: 'Most creators lose 70% of viewers before their first sentence even finishes.',
        onScreenTextStyle:
          'High-contrast clean sans-serif caption centered in the upper-middle safe zone with 2-word amber emphasis.',
        audioAndSfxHook:
          'Subtle camera shutter transient on frame 1 transitioning directly into crisp close-mic voiceover.',
      },
      pacingAndEditing: {
        averageCutCadence: '2.2s average cut cadence',
        bRollRatio: '65% visual proof B-roll / 35% A-roll delivery',
        cameraAndLighting:
          '9:16 vertical framing, soft key light at 45°, warm tungsten rim accent, controlled shadows.',
        soundDesignAndMusic:
          'Dry vocal presence over a restrained rhythmic pulse with subtle risers on visual transitions.',
        retentionTriggers: [
          'Mid-action frame-1 pattern interrupt within 0.6s',
          'Side-by-side visual contrast at 0:06 proving the claim',
          'Rapid 3-shot execution sequence between 0:11 and 0:18',
          'Clean loopable ending frame linking back to the opening hook',
        ],
      },
      shotByShot: [
        {
          timestamp: '0:00–0:03',
          shotType: 'Hook Close-Up (A-Roll)',
          visualDetail: 'Creator steps into frame mid-action adjusting key light, sharp eye contact.',
          audioAndText:
            'VO: "Most creators lose 70% of viewers before sentence one." + bold 4-word caption.',
          retentionPurpose: 'Pattern interrupt that stops the scroll in under 2 seconds.',
        },
        {
          timestamp: '0:03–0:09',
          shotType: 'Visual Proof Comparison (B-Roll)',
          visualDetail: 'Split-screen comparison showing flat static opener vs. dynamic motion cut.',
          audioAndText: 'VO explains the 3-second visual state change rule with subtle whoosh SFX.',
          retentionPurpose: 'Delivers immediate concrete proof to earn trust.',
        },
        {
          timestamp: '0:09–0:17',
          shotType: '3-Beat Execution Montage',
          visualDetail: 'Overhead desk shot, tight lens twist, and timeline cut synced to beat hits.',
          audioAndText: 'Crisp step-by-step cadence with synchronized kinetic keywords.',
          retentionPurpose: 'Maintains momentum across the mid-video retention dip.',
        },
        {
          timestamp: '0:17–0:24',
          shotType: 'Payoff & Loop Close',
          visualDetail: 'Final graded clip plays cleanly followed by a quick return to the opening frame.',
          audioAndText: 'VO delivers crisp takeaway CTA encouraging saves for the next shoot.',
          retentionPurpose: 'Drives saves, replays, and high completion rate.',
        },
      ],
      brandAdaptationChecklist: [
        {
          elementFromVideo: 'Mid-action frame-1 opener (0:00–0:03)',
          howToApplyToRevencoFilm:
            'Open directly on a physical camera or lighting adjustment instead of standing still before speaking.',
        },
        {
          elementFromVideo: 'Immediate side-by-side proof (0:03–0:09)',
          howToApplyToRevencoFilm:
            'Show the raw vs. upgraded shot within the first 6 seconds so viewers feel the difference instantly.',
        },
        {
          elementFromVideo: 'Tight 2.2s visual reset rhythm',
          howToApplyToRevencoFilm:
            'Alternate focal length or angle every 2–3 seconds during explanation beats.',
        },
      ],
      adaptedIdeas: [
        {
          id: 'demo-adapted-idea-1',
          title: 'The 0.6-Second Frame-One Fix',
          subtitle: 'Show how one physical motion before your first word doubles 3-second hold rate.',
          contrarianAngle: 'Your hook script rarely fails — your static first 15 frames do.',
          visualHookConcept: 'Start mid-swing placing a lens cap down as the key light clicks on.',
          secretSauceTwist: 'Compare the exact same spoken line over a frozen frame vs. mid-action entry.',
          whyOriginal: 'Demonstrates visual retention mechanics live instead of listing generic hook templates.',
          nextDayBridge: 'Part 2: The 6-second proof cut that keeps viewers past the swipe zone.',
          targetLength: '25s',
        },
      ],
    });
    setAnalyzerError(null);
    setAnalyzerJob(null);
    setAnalyzerResult(sample);
  };

  const handleAnalyzeVideoFromLink = async (rawUrl: string, options?: { forceRefresh?: boolean }) => {
    const cleaned = rawUrl.trim();
    if (!cleaned) return;
    if (analyzerPreviewUrl && analyzerPreviewUrl.startsWith('blob:')) {
      URL.revokeObjectURL(analyzerPreviewUrl);
    }
    setAnalyzerError(null);
    setAnalyzerFile(null);
    setAnalyzerPreviewUrl(null);
    setAnalyzerResult(null);
    setAnalyzerLinkMeta(null);
    setAnalyzerVideoMeta(null);
    setAnalyzerJob({
      jobId: 'link-initializing',
      fileName: cleaned,
      status: 'uploading_to_ai',
      stageLabel: getLinkAnalysisStageLabel(cleaned),
      progressPercent: 22,
    });

    try {
      const resp = await aiFetch('/api/video/analyze-url', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          url: cleaned,
          targetDurationSeconds: analyzerTargetSeconds,
          brandNotes: analyzerBrandNotes.trim(),
          ecoMode: ultraEcoMode,
          highDetail: analyzerHighDetail,
          forceRefresh: Boolean(options?.forceRefresh),
          profileId: getActiveRoutingProfileId() || undefined,
        }),
      });
      const data = await parseJsonResponse<{
        mode?: 'job' | 'completed';
        jobId?: string;
        analysis?: VideoAnalysisResult;
        metadata?: AnalyzedLinkMetadata;
        videoPreviewUrl?: string;
        error?: string;
      }>(resp);

      if (!resp.ok) {
        throw new Error(data.error || 'Could not analyze this video link.');
      }

      if (data.metadata) {
        setAnalyzerLinkMeta(data.metadata);
      }
      if (data.videoPreviewUrl) {
        setAnalyzerPreviewUrl(data.videoPreviewUrl);
      }

      if (data.mode === 'job' && data.jobId) {
        setAnalyzerJob({
          jobId: data.jobId,
          fileName: data.metadata?.title || cleaned,
          status: 'uploading_to_ai',
          stageLabel: 'Downloaded Reel directly — running Gemini multimodal breakdown...',
          progressPercent: 42,
        });
        return;
      }

      if (data.analysis) {
        const normalizedLinkAnalysis = normalizeVisualBlueprintResult(data.analysis);
        setAnalyzerResult(normalizedLinkAnalysis);
        setSavedAnalyses((prev) => [
          normalizedLinkAnalysis,
          ...prev.filter((item) => item.id !== normalizedLinkAnalysis.id),
        ].slice(0, 20));
        setAnalyzerJob({
          jobId: `link-done-${Date.now()}`,
          fileName: normalizedLinkAnalysis.fileName,
          status: 'completed',
          stageLabel: 'Analysis complete',
          progressPercent: 100,
        });
      }
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Unable to analyze this video link right now.';
      setAnalyzerError(msg);
      setAnalyzerJob((prev) =>
        prev ? { ...prev, status: 'failed', stageLabel: 'Analysis failed', error: msg } : null
      );
    }
  };

  const handleStartVideoAnalysis = async (options?: { forceRefresh?: boolean }) => {
    setAnalyzerError(null);
    if (!analyzerFile) {
      setAnalyzerError('Upload a successful reference video first.');
      return;
    }

    const initialMime = inferVideoMimeType(analyzerFile.name, analyzerFile.type);
    if (!initialMime) {
      setAnalyzerError('Unsupported video format. Please upload an MP4, MOV, M4V, or WebM video.');
      return;
    }

    // Clear previous blueprint immediately so stale scenes never remain visible while analyzing
    setAnalyzerResult(null);

    try {
      // 0a. Always inspect fresh HTML5 <video> metadata (never rely on stale React state)
      const meta = await inspectBrowserVideoFile(analyzerFile);
      setAnalyzerVideoMeta(meta);

      // 0b. Run $0 client-side Visual Cut Scanner for precision cut anchors + exact duration lock
      setAnalyzerJob({
        jobId: 'scanning-cuts',
        fileName: analyzerFile.name,
        status: 'uploading',
        stageLabel: 'Scanning visual cuts & transitions...',
        progressPercent: 5,
      });
      const cutScan = await scanVideoVisualCutsInBrowser(analyzerFile, (pct) => {
        setAnalyzerJob({
          jobId: 'scanning-cuts',
          fileName: analyzerFile.name,
          status: 'uploading',
          stageLabel: `Scanning visual cuts & transitions (${pct}%)...`,
          progressPercent: Math.max(5, Math.min(16, 5 + Math.round((pct / 100) * 11))),
        });
      });
      const actualDurationSec =
        cutScan.actualDurationSec > 0
          ? Number(cutScan.actualDurationSec.toFixed(1))
          : meta.durationSec > 0
            ? Number(meta.durationSec.toFixed(1))
            : 0;

      // 0c. Optionally compress video client-side to stay <=12 MB (1.0x real-time) for Vertex AI / fast upload
      let fileToUpload: File = analyzerFile;
      if (meta.needsCompression) {
        setAnalyzerJob({
          jobId: 'compressing',
          fileName: analyzerFile.name,
          status: 'uploading',
          stageLabel: 'Compressing video for fast AI analysis...',
          progressPercent: 18,
        });
        const compressedResult = await compressVideoFileClientSide(
          analyzerFile,
          meta,
          (pct, stage) => {
            setAnalyzerJob({
              jobId: 'compressing',
              fileName: analyzerFile.name,
              status: 'uploading',
              stageLabel: stage,
              progressPercent: Math.max(18, Math.min(30, 18 + Math.round((pct / 100) * 12))),
            });
          }
        );
        fileToUpload = compressedResult.file;
      }

      const resolvedMime =
        inferVideoMimeType(fileToUpload.name, fileToUpload.type) || initialMime;
      const videoHash = await computeVideoFileSha256(analyzerFile);

      const totalChunks = calculateVideoChunkCount(fileToUpload.size, VIDEO_UPLOAD_CHUNK_BYTES);
      setAnalyzerJob({
        jobId: 'initializing',
        fileName: analyzerFile.name,
        status: 'uploading',
        stageLabel: `Preparing upload (${totalChunks} ${totalChunks === 1 ? 'chunk' : 'chunks'})...`,
        progressPercent: 20,
      });

      // 1. Initialize chunked job session (checks persistent ai_cache by SHA-256 bytes + size + exact duration + routingProfile)
      const initRes = await aiFetch('/api/video/jobs/init', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          fileName: analyzerFile.name,
          mimeType: resolvedMime,
          fileSize: fileToUpload.size,
          originalFileSize: analyzerFile.size,
          totalChunks,
          targetDurationSeconds: analyzerTargetSeconds,
          brandNotes: analyzerBrandNotes.trim(),
          ecoMode: ultraEcoMode,
          videoHash,
          highDetail: analyzerHighDetail,
          videoDurationSeconds: actualDurationSec > 0 ? actualDurationSec : undefined,
          detectedCutTimestamps: cutScan.detectedCutTimestamps,
          forceRefresh: Boolean(options?.forceRefresh),
          profileId: getActiveRoutingProfileId() || undefined,
        }),
      });
      const initData = await parseJsonResponse<{
        jobId?: string;
        status?: VideoAnalysisJobState['status'];
        stageLabel?: string;
        progressPercent?: number;
        result?: VideoAnalysisResult;
        cached?: boolean;
        error?: string;
      }>(initRes);
      if (!initRes.ok || !initData.jobId) {
        throw new Error(initData.error || 'Could not initialize video upload session.');
      }

      // Instant persistent cache hit — zero upload or AI quota needed!
      if (initData.status === 'completed' && initData.result) {
        const normalizedHit = normalizeVisualBlueprintResult(
          initData.result,
          actualDurationSec > 0 ? actualDurationSec : undefined
        );
        setAnalyzerResult(normalizedHit);
        setSavedAnalyses((prev) =>
          [normalizedHit, ...prev.filter((item) => item.id !== normalizedHit.id)].slice(0, 20)
        );
        setAnalyzerJob({
          jobId: initData.jobId,
          fileName: normalizedHit.fileName || analyzerFile.name,
          status: 'completed',
          stageLabel: initData.stageLabel || 'Loaded from persistent AI cache',
          progressPercent: 100,
        });
        return;
      }

      const jobId = initData.jobId;

      // 2. Upload 4 MB chunks sequentially with automatic retry (safely handles >250 MB up to 2 GB)
      const totalSizeLabel = formatFileSizeLabel(fileToUpload.size);
      for (let i = 0; i < totalChunks; i++) {
        const start = i * VIDEO_UPLOAD_CHUNK_BYTES;
        const end = Math.min(fileToUpload.size, start + VIDEO_UPLOAD_CHUNK_BYTES);
        const chunkBlob = fileToUpload.slice(start, end);
        const uploadedLabel = formatFileSizeLabel(end);

        setAnalyzerJob({
          jobId,
          fileName: analyzerFile.name,
          status: 'uploading',
          stageLabel: `Uploading chunk ${i + 1} of ${totalChunks} (${uploadedLabel} / ${totalSizeLabel})...`,
          progressPercent: Math.min(36, Math.max(12, Math.round((i / totalChunks) * 36))),
        });

        let chunkOk = false;
        let lastChunkErr: unknown = null;
        for (let attempt = 0; attempt < 3; attempt++) {
          try {
            const chunkRes = await aiFetch(`/api/video/jobs/${jobId}/chunk`, {
              method: 'POST',
              headers: {
                'Content-Type': 'application/octet-stream',
                'x-chunk-index': String(i),
                'x-chunk-end': String(end),
              },
              body: chunkBlob,
            });
            const chunkData = await parseJsonResponse<{ ok?: boolean; progressPercent?: number; error?: string }>(
              chunkRes
            );
            if (chunkRes.ok) {
              chunkOk = true;
              break;
            }
            const retryable = chunkRes.status === 408 || chunkRes.status === 429 || chunkRes.status >= 500;
            lastChunkErr = new Error(chunkData.error || `Failed uploading chunk ${i + 1} of ${totalChunks}.`);
            if (!retryable) break;
          } catch (err) {
            lastChunkErr = err;
          }
          if (attempt < 2) {
            await new Promise((r) => setTimeout(r, 500 * (attempt + 1)));
          }
        }
        if (!chunkOk) {
          throw lastChunkErr instanceof Error
            ? lastChunkErr
            : new Error(`Failed uploading chunk ${i + 1} of ${totalChunks}.`);
        }
      }

      // 3. Kick off asynchronous background Gemini multimodal analysis
      const startRes = await aiFetch(`/api/video/jobs/${jobId}/start`, {
        method: 'POST',
      });
      const startData = await parseJsonResponse<{
        jobId?: string;
        fileName?: string;
        status?: VideoAnalysisJobState['status'];
        stageLabel?: string;
        progressPercent?: number;
        error?: string;
      }>(startRes);
      if (!startRes.ok) {
        throw new Error(startData.error || 'Could not start background AI video analysis.');
      }

      setAnalyzerJob({
        jobId,
        fileName: startData.fileName || analyzerFile.name,
        status: startData.status || 'uploading_to_ai',
        stageLabel: startData.stageLabel || 'Uploading video to Gemini multimodal engine...',
        progressPercent: startData.progressPercent ?? 40,
      });
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Unable to analyze this video right now.';
      setAnalyzerError(msg);
      setAnalyzerJob((prev) => (prev ? { ...prev, status: 'failed', stageLabel: 'Analysis failed', error: msg } : null));
    }
  };

  const localWorkspaceItemCount = useMemo(
    () =>
      countTotalWorkspaceBackupItems({
        scripts: savedScripts,
        styles: styleProfiles,
        brainstorms: brainstormHistory,
        chats: chatThreads,
        tracks: musicTracks,
        analyses: savedAnalyses,
        notes: ideaNotes,
        calendarTasks,
        carouselDecks,
        carouselBlueprints,
        carouselStyleRefs,
        carouselFavorites,
        focusSprints,
        scriptLearnings,
        productionBoards,
        sceneLocations,
        scenePlans,
        aiBoardBrands,
        aiBoards,
        aiBoardFolders,
        aiBoardVault,
        productionSettings,
        exportHistory,
        lastActivity,
      }),
    [
      savedScripts,
      styleProfiles,
      brainstormHistory,
      chatThreads,
      musicTracks,
      savedAnalyses,
      ideaNotes,
      calendarTasks,
      carouselDecks,
      carouselBlueprints,
      carouselStyleRefs,
      carouselFavorites,
      focusSprints,
      scriptLearnings,
      productionBoards,
      sceneLocations,
      scenePlans,
      aiBoardBrands,
      aiBoards,
      aiBoardFolders,
      aiBoardVault,
      productionSettings,
      exportHistory,
      lastActivity,
    ]
  );

  const handleRetryCloudSync = () => {
    setCloudQuotaPaused(false);
    setCloudError(null);
    setCloudSyncRetryTick((t) => t + 1);
  };

  const handleDownloadWorkspaceBackup = (): string => {
    const envelope = createWorkspaceBackupEnvelope({
      scripts: savedScriptsRef.current,
      styles: styleProfilesRef.current,
      brainstorms: brainstormHistoryRef.current,
      chats: chatThreadsRef.current,
      tracks: musicTracksRef.current,
      analyses: savedAnalysesRef.current,
      notes: ideaNotesRef.current,
      calendarTasks: calendarTasksRef.current,
      carouselDecks: carouselDecksRef.current,
      carouselBlueprints: carouselBlueprintsRef.current,
      carouselStyleRefs: carouselStyleRefsRef.current,
      carouselFavorites: carouselFavoritesRef.current,
      focusSprints: focusSprintsRef.current,
      scriptLearnings: scriptLearningsRef.current,
      productionBoards: productionBoardsRef.current,
      sceneLocations: sceneLocationsRef.current,
      scenePlans: scenePlansRef.current,
      aiBoardBrands: aiBoardBrandsRef.current,
      aiBoards: aiBoardsRef.current,
      aiBoardFolders: aiBoardFoldersRef.current,
      aiBoardVault: aiBoardVaultRef.current,
      productionSettings: productionSettingsRef.current,
      exportHistory: exportHistoryRef.current,
      lastActivity: lastActivityRef.current,
    });
    return triggerWorkspaceBackupDownload(envelope);
  };

  const handleRestoreWorkspaceBackupFile = async (
    file: File
  ): Promise<{ itemCount: number }> => {
    const raw = await file.text();
    const envelope = parseWorkspaceBackupEnvelope(raw);
    const d = envelope.data;

    if (d.scripts.length > 0) {
      setSavedScripts(d.scripts);
      d.scripts.forEach((s) => unsyncedLocalIdsRef.current.scripts.add(s.id));
    }
    if (d.styles.length > 0) {
      const custom = filterCustomStyleProfiles(d.styles);
      setStyleProfiles([...BUILT_IN_STYLE_PROFILES, ...custom]);
      custom.forEach((st) => unsyncedLocalIdsRef.current.styles.add(st.id));
    }
    if (d.brainstorms.length > 0) {
      setBrainstormHistory(d.brainstorms.slice(0, 12));
      d.brainstorms.forEach((b) => unsyncedLocalIdsRef.current.brainstorms.add(b.id));
    }
    if (d.chats.length > 0) {
      setChatThreads(d.chats);
      d.chats.forEach((c) => unsyncedLocalIdsRef.current.chats.add(c.id));
    }
    if (d.tracks.length > 0) {
      setMusicTracks(d.tracks);
      d.tracks.forEach((t) => unsyncedLocalIdsRef.current.tracks.add(t.id));
    }
    if (d.analyses.length > 0) {
      setSavedAnalyses(d.analyses);
      d.analyses.forEach((a) => unsyncedLocalIdsRef.current.analyses.add(a.id));
    }
    if (d.notes.length > 0) {
      setIdeaNotes(d.notes);
      d.notes.forEach((n) => unsyncedLocalIdsRef.current.notes.add(n.id));
    }
    if (d.calendarTasks.length > 0) {
      setCalendarTasks(d.calendarTasks);
      d.calendarTasks.forEach((t) => unsyncedLocalIdsRef.current.calendarTasks.add(t.id));
    }
    if (d.carouselDecks.length > 0) {
      setCarouselDecks(d.carouselDecks);
      d.carouselDecks.forEach((c) => unsyncedLocalIdsRef.current.carousels.add(c.id));
    }
    if (d.carouselBlueprints.length > 0) {
      setCarouselBlueprints(d.carouselBlueprints);
      d.carouselBlueprints.forEach((b) =>
        unsyncedLocalIdsRef.current.carouselBlueprints.add(b.id)
      );
    }
    if (d.carouselStyleRefs.length > 0) {
      setCarouselStyleRefs(d.carouselStyleRefs);
      d.carouselStyleRefs.forEach((r) =>
        unsyncedLocalIdsRef.current.carouselStyleRefs.add(r.id)
      );
    }
    if (d.carouselFavorites) {
      const cleanFavs = sanitizeCarouselFavorites(d.carouselFavorites);
      carouselFavoritesRef.current = cleanFavs;
      setCarouselFavorites(cleanFavs);
    }
    if (d.focusSprints.length > 0) {
      setFocusSprints(d.focusSprints);
      d.focusSprints.forEach((s) => unsyncedLocalIdsRef.current.sprints.add(s.id));
    }
    if (d.scriptLearnings.length > 0) {
      setScriptLearnings(d.scriptLearnings);
      d.scriptLearnings.forEach((l) => unsyncedLocalIdsRef.current.scriptLearnings.add(l.id));
    }
    if (d.productionBoards.length > 0) {
      setProductionBoards(d.productionBoards);
      d.productionBoards.forEach((b) =>
        unsyncedLocalIdsRef.current.productionBoards.add(b.id)
      );
    }
    if (d.sceneLocations.length > 0) {
      setSceneLocations(d.sceneLocations);
      d.sceneLocations.forEach((loc) => unsyncedLocalIdsRef.current.sceneLocations.add(loc.id));
    }
    if (d.scenePlans.length > 0) {
      setScenePlans(d.scenePlans);
      d.scenePlans.forEach((p) => unsyncedLocalIdsRef.current.scenePlans.add(p.id));
    }
    if (d.aiBoardBrands.length > 0) {
      const migratedBrands = d.aiBoardBrands.map(migrateLegacyBrandProfile);
      setAiBoardBrands(migratedBrands);
      migratedBrands.forEach((b) => unsyncedLocalIdsRef.current.brandProfiles.add(b.id));
    }
    if (d.aiBoards.length > 0) {
      const migratedBoards = d.aiBoards.map(migrateLegacyAiBoard);
      setAiBoards(migratedBoards);
      migratedBoards.forEach((b) => unsyncedLocalIdsRef.current.aiBoards.add(b.id));
    }
    if (d.aiBoardFolders.length > 0) {
      setAiBoardFolders(d.aiBoardFolders);
    }
    if (d.aiBoardVault.length > 0) {
      const migratedVault = d.aiBoardVault.map(migrateLegacyVaultItem);
      setAiBoardVault(migratedVault);
      migratedVault.forEach((v) => unsyncedLocalIdsRef.current.vaultItems.add(v.id));
    }
    if (d.productionSettings) {
      setProductionSettings(sanitizeProductionSettings(d.productionSettings));
      unsyncedLocalIdsRef.current.settings.add('workspace');
    }
    if (d.exportHistory.length > 0) {
      setExportHistory(d.exportHistory);
    }
    if (d.lastActivity) {
      setLastActivity(d.lastActivity);
    }

    syncPendingQueueToStorage();
    return { itemCount: countTotalWorkspaceBackupItems(d) };
  };

  const activeStudioBrand = useMemo(
    () => aiBoardBrands.find((b) => b.id === activeAiBrandId) || aiBoardBrands[0] || null,
    [aiBoardBrands, activeAiBrandId]
  );

  const creatorNervousSystemCtx = useMemo(
    () =>
      buildCreatorNervousSystemContext(
        creatorProfile,
        activeStudioBrand,
        igPulseState,
        personalHelperName,
        activePersonalization
      ),
    [creatorProfile, activeStudioBrand, igPulseState, personalHelperName, activePersonalization]
  );

  const pulseWinnerSummary = useMemo<PulseWinnerSummary | null>(() => {
    const snap = igPulseState.latestSnapshot;
    const rawPosts = snap?.recentPosts;
    if (!rawPosts || rawPosts.length === 0) return null;
    const deduped = dedupePulseReels(rawPosts);
    if (deduped.length === 0) return null;
    const computed = computePulseSignals(deduped, snap?.followersCount ?? 0);
    if (!computed.winnerReel) return null;
    return {
      reel: computed.winnerReel,
      outlierRatio: computed.winnerOutlierRatio,
      username: snap?.username || creatorProfile?.instagramHandle || undefined,
    };
  }, [igPulseState.latestSnapshot, creatorProfile?.instagramHandle]);

  const personalHelperBrief = useMemo<PersonalHelperBrief>(() => {
    const hasBrandDna = Boolean(
      creatorNervousSystemCtx.businessSummary ||
        creatorNervousSystemCtx.niche ||
        creatorNervousSystemCtx.offer
    );
    return buildPersonalHelperBrief({
      helperName: personalHelperName,
      dueReminders: dueReminderNotes,
      scripts: savedScripts,
      carousels: carouselDecks,
      calendarItems: calendarTasks,
      pulseWinner: pulseWinnerSummary,
      hasBrandDna,
      weeklyPostingGoal: activePersonalization.channelsRhythm.weeklyPostingGoal,
      preferredFilmingDays: activePersonalization.channelsRhythm.preferredFilmingDays,
    });
  }, [
    personalHelperName,
    dueReminderNotes,
    savedScripts,
    carouselDecks,
    calendarTasks,
    pulseWinnerSummary,
    creatorNervousSystemCtx.businessSummary,
    creatorNervousSystemCtx.niche,
    creatorNervousSystemCtx.offer,
    activePersonalization.channelsRhythm.weeklyPostingGoal,
    activePersonalization.channelsRhythm.preferredFilmingDays,
  ]);

  // Phase 3: Proactive Director Guidance & Notification Engine (0 extra API calls)
  const directorProfileScopeKey = activeCreatorProfileRecord?.id || 'default';
  const [directorNudgeHistory, setDirectorNudgeHistory] = useState<DirectorNudgeHistoryMap>(() =>
    loadDirectorGuidanceState(directorProfileScopeKey)
  );
  const [cachedTrackedOutliers, setCachedTrackedOutliers] = useState<DirectorTrackedOutlierSummary[]>(
    () => loadCachedTrackedOutliers()
  );

  useEffect(() => {
    setDirectorNudgeHistory(loadDirectorGuidanceState(directorProfileScopeKey));
  }, [directorProfileScopeKey]);

  useEffect(() => {
    if (typeof window === 'undefined') return;
    const onTrackedOutliersUpdate = () => {
      setCachedTrackedOutliers(loadCachedTrackedOutliers());
    };
    window.addEventListener(DIRECTOR_TRACKED_OUTLIERS_EVENT, onTrackedOutliersUpdate);
    return () =>
      window.removeEventListener(DIRECTOR_TRACKED_OUTLIERS_EVENT, onTrackedOutliersUpdate);
  }, []);

  const directorGuidancePlan = useMemo<DirectorGuidancePlan>(() => {
    const hasCompletedDna = Boolean(
      creatorNervousSystemCtx.businessSummary ||
        creatorNervousSystemCtx.niche ||
        creatorNervousSystemCtx.offer ||
        (creatorProfile?.niche && creatorProfile.niche.trim().length > 0)
    );

    const loggedPosts: DirectorLoggedPostSnapshotItem[] = [];
    const seenLoggedIds = new Set<string>();

    for (const insight of scriptLearnings) {
      if (!insight?.id) continue;
      seenLoggedIds.add(insight.id);
      const matchedScript = insight.sourceScriptId
        ? savedScripts.find((s) => s.id === insight.sourceScriptId)
        : undefined;
      loggedPosts.push({
        id: insight.id,
        title: insight.title || matchedScript?.title || 'Logged Post',
        sourceScriptId: insight.sourceScriptId,
        formatKey:
          matchedScript?.productionFormat ||
          matchedScript?.format ||
          insight.hookFormulaLearned ||
          undefined,
        views: insight.views,
        likes: insight.likes,
        saves: insight.saves,
        shares: insight.shares,
        followersGained: insight.followersGained,
        retentionRatePercent: insight.retentionRatePercent,
        loggedAtMs: Date.parse(insight.analyzedAt || insight.updatedAt || '') || Date.now(),
      });
    }

    for (const s of savedScripts) {
      if (s.archived || !s.performanceLog) continue;
      const logId = `script-log-${s.id}`;
      if (seenLoggedIds.has(logId)) continue;
      if (
        loggedPosts.some(
          (p) => p.sourceScriptId === s.id && typeof p.views === 'number' && p.views > 0
        )
      ) {
        continue;
      }
      const pl = s.performanceLog;
      if (
        typeof pl.views === 'number' ||
        typeof pl.saves === 'number' ||
        typeof pl.shares === 'number'
      ) {
        loggedPosts.push({
          id: logId,
          title: s.title,
          sourceScriptId: s.id,
          formatKey: s.productionFormat || s.format || undefined,
          views: pl.views,
          likes: pl.likes,
          saves: pl.saves,
          shares: pl.shares,
          followersGained: pl.followersGained,
          loggedAtMs: Date.parse(pl.loggedAt || s.updatedAt || '') || Date.now(),
        });
      }
    }

    const pulsePosts = igPulseState.latestSnapshot?.recentPosts || [];
    for (const post of pulsePosts) {
      const pid = `pulse-${post.shortcode || post.id || ''}`;
      if (!pid || seenLoggedIds.has(pid)) continue;
      seenLoggedIds.add(pid);
      loggedPosts.push({
        id: pid,
        title: (post.title || post.caption || '').slice(0, 60) || 'Instagram Reel',
        views: post.viewCount ?? undefined,
        likes: post.likeCount ?? undefined,
        loggedAtMs: Date.parse(post.timestamp || '') || Date.now(),
      });
    }

    const scriptItems = savedScripts.map((s) => {
      const spokenJoined =
        s.full_spoken_script ||
        (s.timeline || []).map((b) => b.spokenScript || '').join(' ');
      const wordCount = spokenJoined.trim() ? spokenJoined.trim().split(/\s+/).length : 0;
      const hasPerf = Boolean(
        s.performanceLog &&
          ((s.performanceLog.views ?? 0) > 0 ||
            (s.performanceLog.likes ?? 0) > 0 ||
            (s.performanceLog.saves ?? 0) > 0 ||
            (s.performanceLog.shares ?? 0) > 0)
      );
      return {
        id: s.id,
        title: s.title,
        productionStage: s.productionStage,
        targetDurationSeconds: s.targetDurationSeconds,
        targetLength: s.targetLength,
        wordCount,
        formatKey: s.productionFormat || s.format || undefined,
        archived: s.archived,
        createdAt: s.createdAt,
        updatedAt: s.updatedAt,
        lastPreFlightScore: s.lastPreFlightScore,
        qualityAuditScore100: s.qualityAudit?.finalScore,
        editRevisionCount: s.editRevisionCount,
        hasPerformanceLog: hasPerf,
        postedAtMs: s.productionStage === 'posted' ? Date.parse(s.updatedAt || s.createdAt || '') || null : null,
      };
    });

    return computeDirectorGuidancePlan({
      todayDateKey: personalHelperBrief.todayKey,
      hasCompletedDna,
      scripts: scriptItems,
      calendarTasks: calendarTasks.map((t) => ({
        id: t.id,
        dateKey: t.dateKey,
        title: t.title,
        category: t.category,
        completed: t.completed,
        linkedScriptId: t.linkedScriptId,
      })),
      loggedPosts,
      trackedOutliers: cachedTrackedOutliers,
      creatorDna: { personalization: activePersonalization },
      lastUserActivityAtMs: lastActivity?.updatedAt ? Date.parse(lastActivity.updatedAt) || null : null,
      history: directorNudgeHistory,
      uiLanguage: activeUiLanguage,
      t: appT,
    });
  }, [
    creatorNervousSystemCtx.businessSummary,
    creatorNervousSystemCtx.niche,
    creatorNervousSystemCtx.offer,
    creatorProfile?.niche,
    scriptLearnings,
    savedScripts,
    igPulseState.latestSnapshot?.recentPosts,
    personalHelperBrief.todayKey,
    calendarTasks,
    cachedTrackedOutliers,
    activePersonalization,
    lastActivity?.updatedAt,
    directorNudgeHistory,
    activeUiLanguage,
    appT,
  ]);

  // Auto-resolve snoozes/dismissals once their underlying workflow trigger resolves
  const rawActiveTriggerSignature = directorGuidancePlan.rawActiveTriggerIds.join(',');
  useEffect(() => {
    setDirectorNudgeHistory((prev) => {
      const { nextState, changed } = clearResolvedTriggers(
        prev,
        directorGuidancePlan.rawActiveTriggerIds
      );
      if (changed) {
        saveDirectorGuidanceState(directorProfileScopeKey, nextState);
      }
      return nextState;
    });
  }, [rawActiveTriggerSignature, directorProfileScopeKey]);

  const openStrategistWithSeedPrompt = (seedPrompt: string, contextTitle: string) => {
    dismissBlockingMobileOverlays();
    handleSelectCopilotContext({
      kind: 'section',
      title: contextTitle,
      subtitle: 'Director Guidance Center',
      snippet: seedPrompt,
    });
    const isMobile = typeof window !== 'undefined' && window.innerWidth < 768;
    const action = resolveAskPersonalHelperAction({
      isMobileViewport: isMobile,
      isStudioAiAgent,
    });
    if (action === 'board-desktop-agent') {
      setMrCopilotOpen(false);
      allowNextStudioAgentOpenRef.current = true;
      setStudioDesktopAgentOpen(true);
    } else if (action === 'board-mobile-chat') {
      setMrCopilotOpen(false);
      setAiBoardSection('canvas');
      setBoardMobileTabRequest({ tab: 'chat', id: Date.now() });
    } else {
      setMrCopilotOpen(true);
    }
    setCopilotPendingMode({
      id: Date.now(),
      mode: 'strategy',
      draftPrefill: seedPrompt,
    });
  };

  const handleExecuteDirectorMove = (move: DirectorGuidanceMove) => {
    const dest = move.destination;
    dismissBlockingMobileOverlays();
    if (dest.type === 'open_teleprompter') {
      handleSelectScript(dest.scriptId);
      setFilmingScriptId(dest.scriptId);
      return;
    }
    if (dest.type === 'open_script') {
      handleSelectScript(dest.scriptId, true);
      navigateTab('studio', { studioScreen: 'editor' });
      return;
    }
    if (dest.type === 'open_results') {
      setPlanSubView('results');
      navigateWorkspace('pipeline', 'board');
      return;
    }
    if (dest.type === 'remix_tracked_outlier') {
      navigateWorkspace('discover', 'tracked', { discoverTrackedMode: 'creators' });
      return;
    }
    if (dest.type === 'open_calendar') {
      if (dest.dateKey) {
        handleOpenCalendarDate(dest.dateKey);
      }
      setPlanSubView('weekly');
      navigateWorkspace('pipeline', 'board', { pipelineMode: 'timeline' });
      return;
    }
    if (dest.type === 'open_dna') {
      navigateWorkspace('dna', 'profile');
      return;
    }
    if (dest.type === 'open_explore') {
      navigateWorkspace('discover', 'videoradar');
      return;
    }
    if (dest.type === 'open_create') {
      handleOpenFullBriefForReel(null);
    }
  };

  const handleDiscussDirectorMove = (move: DirectorGuidanceMove) => {
    openStrategistWithSeedPrompt(move.strategistSeedPrompt, move.title);
  };

  const handleDiscussMetricMismatch = (insight: DirectorMetricMismatchInsight) => {
    openStrategistWithSeedPrompt(insight.strategistSeedPrompt, insight.categoryLabel);
  };

  const handleSnoozeDirectorMove = (triggerId: DirectorTriggerId) => {
    setDirectorNudgeHistory((prev) => {
      const next = snoozeDirectorMove(prev, triggerId);
      saveDirectorGuidanceState(directorProfileScopeKey, next);
      return next;
    });
  };

  const handleDismissDirectorMove = (triggerId: DirectorTriggerId) => {
    setDirectorNudgeHistory((prev) => {
      const next = dismissDirectorMove(prev, triggerId);
      saveDirectorGuidanceState(directorProfileScopeKey, next);
      return next;
    });
  };

  const handleDirectorMovesViewed = (triggerIds: DirectorTriggerId[]) => {
    if (!triggerIds.length) return;
    const nowMs = Date.now();
    setDirectorNudgeHistory((prev) => {
      let next = prev;
      for (const id of triggerIds) {
        next = recordDirectorMoveShown(next, id, nowMs);
      }
      saveDirectorGuidanceState(directorProfileScopeKey, next);
      return next;
    });
  };

  const handleAskPersonalHelper = (brief: PersonalHelperBrief) => {
    handleSelectCopilotContext({
      kind: 'section',
      title: `${brief.helperName} Daily Brief`,
      subtitle: brief.dateLabel,
      snippet: brief.chatBriefContext,
    });
    const isMobile = typeof window !== 'undefined' && window.innerWidth < 768;
    const action = resolveAskPersonalHelperAction({
      isMobileViewport: isMobile,
      isStudioAiAgent,
    });
    if (action === 'board-desktop-agent') {
      setMrCopilotOpen(false);
      allowNextStudioAgentOpenRef.current = true;
      setStudioDesktopAgentOpen(true);
      window.requestAnimationFrame(() => {
        const el = document.querySelector<HTMLTextAreaElement>('[data-testid="aiboard-chat-input"]');
        el?.focus();
      });
    } else if (action === 'board-mobile-chat') {
      setMrCopilotOpen(false);
      setAiBoardSection('canvas');
      setBoardMobileTabRequest({ tab: 'chat', id: Date.now() });
    } else {
      setMrCopilotOpen(true);
    }
  };

  const handlePersonalHelperMove = (move: PersonalHelperMove) => {
    if (move.action === 'open-teleprompter' && move.scriptId) {
      dismissBlockingMobileOverlays();
      setActiveScriptId(move.scriptId);
      setFilmingScriptId(move.scriptId);
      return;
    }
    if (move.action === 'open-pipeline') {
      navigateWorkspace('pipeline', 'board', { pipelineMode: 'shoot-board' });
      return;
    }
    if (move.action === 'replicate-winner' && pulseWinnerSummary) {
      dismissBlockingMobileOverlays();
      const globalReel = buildPulseReelGlobalItem(
        pulseWinnerSummary.reel,
        pulseWinnerSummary.username ||
          igPulseState.latestSnapshot?.username ||
          creatorProfile?.instagramHandle ||
          'creator',
        pulseWinnerSummary.outlierRatio
      );
      handleAdaptReelInStudio(globalReel);
      return;
    }
    if (move.action === 'build-note') {
      const note = dueReminderNotes.find((n) => n.id === move.noteId) || dueReminderNotes[0];
      if (note) {
        handleSendNoteToBrainstorm(note);
      } else {
        navigateWorkspace('vault', 'quick-notes');
      }
      return;
    }
    if (move.action === 'plan-today') {
      handleOpenCalendarDate(personalHelperBrief.todayKey);
      navigateWorkspace('pipeline', 'board', { pipelineMode: 'timeline' });
      return;
    }
    if (move.action === 'complete-dna') {
      navigateWorkspace('dna', 'profile');
    }
  };

  const creatorNervousSystemPrompt = useMemo(
    () => formatNervousSystemPrompt(creatorNervousSystemCtx),
    [creatorNervousSystemCtx]
  );

  const activeReferenceFormatFidelityPrompt = useMemo(() => {
    if (studioInspirationStatus?.analysis) {
      return buildFormatFidelitySystemPrompt(studioInspirationStatus.analysis);
    }
    const currentBoard = aiBoards.find((b) => b.id === activeAiBoardId) || aiBoards[0];
    const analyzedCard = currentBoard?.nodes.find(
      (n) => n.kind !== 'chat' && Boolean(n.referenceAnalysis)
    );
    if (analyzedCard?.referenceAnalysis) {
      return buildFormatFidelitySystemPrompt(analyzedCard.referenceAnalysis);
    }
    return '';
  }, [studioInspirationStatus, aiBoards, activeAiBoardId]);

  // Always-Synced Group 2 (Step 2 · My Business & Creator DNA) when Studio AI Agent is open
  useEffect(() => {
    if (activeSection !== 'studio' || activeSubTabs.studio !== 'ai-agent') return;
    const currentBoard = aiBoards.find((b) => b.id === activeAiBoardId) || aiBoards[0];
    if (!currentBoard) return;
    const synced = upsertBusinessDnaCardOnBoard(
      currentBoard,
      creatorNervousSystemCtx,
      activeStudioBrand
    );
    if (synced.changed) {
      handleUpdateAiBoard(currentBoard.id, (prev) =>
        upsertBusinessDnaCardOnBoard(prev, creatorNervousSystemCtx, activeStudioBrand).board
      );
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [activeSection, activeSubTabs.studio, activeAiBoardId, creatorNervousSystemCtx, activeStudioBrand]);

  const clearAdaptPhaseTimers = () => {
    for (const id of adaptPhaseTimersRef.current) {
      window.clearTimeout(id);
    }
    adaptPhaseTimersRef.current = [];
  };

  useEffect(() => {
    return () => clearAdaptPhaseTimers();
  }, []);

  const toInspirationReelInput = (reel: GlobalReelItem): InspirationReelInput => {
    const beatSheet =
      typeof reel.ai_breakdown === 'string'
        ? reel.ai_breakdown
        : reel.ai_breakdown && typeof reel.ai_breakdown === 'object'
          ? JSON.stringify(reel.ai_breakdown).slice(0, 1800)
          : undefined;
    return {
      id: reel.shortcode,
      shortcode: reel.shortcode,
      title: (reel.title || `@${reel.creator_handle} Reel`).trim(),
      caption: reel.caption || undefined,
      transcript: reel.transcript || undefined,
      creatorHandle: reel.creator_handle,
      views: typeof reel.views === 'number' ? reel.views : undefined,
      likes: typeof reel.likes === 'number' ? reel.likes : undefined,
      outlierScore: typeof reel.outlier_score === 'number' ? reel.outlier_score : undefined,
      thumbnailUrl: `/api/reels/${encodeURIComponent(reel.shortcode)}/thumb`,
      remoteThumbnailUrl:
        (reel.thumb_r2_url && /^https:\/\//i.test(reel.thumb_r2_url) ? reel.thumb_r2_url : undefined) ||
        undefined,
      videoUrl: reel.video_r2_url || `/api/reels/${encodeURIComponent(reel.shortcode)}/stream`,
      url: reel.permalink || `https://www.instagram.com/reel/${encodeURIComponent(reel.shortcode)}/`,
      beatSheet,
    };
  };

  const runInspirationAdaptFlow = async (requestId: string, reel: GlobalReelItem) => {
    activeAdaptRequestIdRef.current = requestId;
    clearAdaptPhaseTimers();
    setLastAdaptedReel(reel);

    const reelInput = toInspirationReelInput(reel);
    const cleanTitle = reelInput.title || `@${reel.creator_handle} Reel`;

    // Guarantee an active board exists so Adapt in Studio NEVER lands in an empty Studio screen
    let targetBoardId = activeAiBoardId;
    const existingBoard = aiBoards.find((b) => b.id === targetBoardId) || aiBoards[0];
    let createdFreshBoard: AiBoard | null = null;
    if (!existingBoard && activeStudioBrand) {
      createdFreshBoard = createDefaultGuidedBoard({
        brand: activeStudioBrand,
        boardCount: aiBoards.length + 1,
      });
      targetBoardId = createdFreshBoard.id;
    } else if (existingBoard) {
      targetBoardId = existingBoard.id;
    }

    const applyPlaceholderToBoard = (base: AiBoard): AiBoard => {
      const withDna = upsertBusinessDnaCardOnBoard(
        base,
        creatorNervousSystemCtx,
        activeStudioBrand
      ).board;
      return upsertInspirationReferenceCardOnBoard(withDna, reelInput, {
        status: 'analyzing',
      }).board;
    };

    if (createdFreshBoard) {
      const readyBoard = applyPlaceholderToBoard(createdFreshBoard);
      handleCreateAiBoard(readyBoard);
      setActiveAiBoardId(readyBoard.id);
    } else if (targetBoardId) {
      setActiveAiBoardId(targetBoardId);
      handleUpdateAiBoard(targetBoardId, applyPlaceholderToBoard);
    }

    setStudioInspirationStatus({
      requestId,
      phase: 'analyzing',
      stepIndex: 0,
      reelTitle: cleanTitle,
      creatorHandle: reel.creator_handle,
      thumbnailUrl: reelInput.thumbnailUrl,
    });

    adaptPhaseTimersRef.current = [
      window.setTimeout(() => {
        if (activeAdaptRequestIdRef.current !== requestId) return;
        setStudioInspirationStatus((prev) =>
          prev && prev.requestId === requestId && prev.phase === 'analyzing'
            ? { ...prev, stepIndex: 1 }
            : prev
        );
      }, 1300),
      window.setTimeout(() => {
        if (activeAdaptRequestIdRef.current !== requestId) return;
        setStudioInspirationStatus((prev) =>
          prev && prev.requestId === requestId && prev.phase === 'analyzing'
            ? { ...prev, stepIndex: 2 }
            : prev
        );
      }, 2800),
    ];

    try {
      const resp = await aiFetch('/api/studio/analyze-inspiration', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          reel: reelInput,
          creatorDna: creatorNervousSystemCtx,
        }),
      });
      const data = (await resp.json()) as {
        ok?: boolean;
        analysis?: InspirationAnalysisResult;
        error?: string;
      };
      if (!resp.ok || !data.analysis) {
        throw new Error(data.error || 'Could not analyze reference format right now.');
      }

      if (activeAdaptRequestIdRef.current !== requestId) return;
      clearAdaptPhaseTimers();

      const analysis = data.analysis;
      setStudioInspirationStatus({
        requestId,
        phase: 'ready',
        stepIndex: 2,
        reelTitle: cleanTitle,
        creatorHandle: reel.creator_handle,
        thumbnailUrl: reelInput.thumbnailUrl,
        analysis,
      });

      // Hydrate Step 1 Reference Card + append AI Agent interview prompt to board chat node
      if (targetBoardId) {
        handleUpdateAiBoard(targetBoardId, (prev) => {
          const withDna = upsertBusinessDnaCardOnBoard(
            prev,
            creatorNervousSystemCtx,
            activeStudioBrand
          ).board;
          const withRef = upsertInspirationReferenceCardOnBoard(withDna, reelInput, {
            status: 'ready',
            analysis,
          }).board;
          const nowIso = new Date().toISOString();
          const starterBoardMsg = {
            id: `a-adapt-${requestId}`,
            role: 'assistant' as const,
            text: analysis.interviewPrompt,
            createdAt: nowIso,
          };
          return {
            ...withRef,
            nodes: withRef.nodes.map((n) => {
              if (n.kind !== 'chat') return n;
              const existingMsgs = n.chatMessages || [];
              if (existingMsgs.some((m) => m.id === starterBoardMsg.id)) return n;
              return {
                ...n,
                chatMessages: [...existingMsgs, starterBoardMsg],
                updatedAt: nowIso,
              };
            }),
            updatedAt: nowIso,
          };
        });
      }

      // Upgrade pinned Reel context with full detected format & scene breakdown
      linkAssetToAgent(
        {
          id: reel.shortcode,
          type: 'reel',
          title: cleanTitle,
          subtitle: `@${reel.creator_handle} · ${analysis.formatLabel}`,
          shortcode: reel.shortcode,
          thumbnail_url: reelInput.thumbnailUrl,
          payload: {
            creator_handle: reel.creator_handle,
            caption: reel.caption,
            views: reel.views,
            outlier_score: reel.outlier_score,
            transcript: reel.transcript,
            detectedFormat: analysis.detectedFormat,
            formatLabel: analysis.formatLabel,
            hasSpokenDialogue: analysis.hasSpokenDialogue,
            whyItWorked: analysis.whyItWorked,
            visualAndSceneStructure: analysis.visualAndSceneStructure,
          },
        },
        { silent: true }
      );

      setPendingAgentStarter({
        requestId,
        text: analysis.interviewPrompt,
        reelTitle: cleanTitle,
        creatorHandle: reel.creator_handle,
        analysis,
      });
    } catch (err) {
      if (activeAdaptRequestIdRef.current !== requestId) return;
      clearAdaptPhaseTimers();
      const message = err instanceof Error ? err.message : 'Analysis unavailable right now.';
      setStudioInspirationStatus({
        requestId,
        phase: 'error',
        stepIndex: 0,
        reelTitle: cleanTitle,
        creatorHandle: reel.creator_handle,
        thumbnailUrl: reelInput.thumbnailUrl,
        errorMessage: message,
      });
      if (targetBoardId) {
        handleUpdateAiBoard(targetBoardId, (prev) =>
          upsertInspirationReferenceCardOnBoard(prev, reelInput, {
            status: 'error',
          }).board
        );
      }
    }
  };

  useEffect(() => {
    if (!pendingAdaptRequest) return;
    if (activeAdaptRequestIdRef.current === pendingAdaptRequest.requestId) return;
    const req = pendingAdaptRequest;
    setPendingAdaptRequest(null);
    void runInspirationAdaptFlow(req.requestId, req.reel);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [pendingAdaptRequest]);

  const handleRetryInspirationAnalysis = () => {
    if (!lastAdaptedReel) return;
    const retryId = `adapt-retry-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
    void runInspirationAdaptFlow(retryId, lastAdaptedReel);
  };

  const handleSaveChatDetailsToCreatorDna = (detailsText: string) => {
    const cleanSnippet = detailsText.trim().slice(0, 320);
    if (!cleanSnippet) return;
    const nowIso = new Date().toISOString();
    setCreatorProfile((prev) => {
      if (!prev) return prev;
      const existingBi = prev.brandIdentity || {
        brandName: activeStudioBrand?.name || prev.instagramHandle || 'Creator Studio',
        positioning: '',
        visualVibe: '',
        targetAudience: prev.brandVoiceStyle?.targetAudience || '',
        coreOffers: prev.brandVoiceStyle?.coreOffer || '',
        toneOfVoice: prev.aiContext?.voiceDnaSummary || '',
      };
      const nextPositioning = existingBi.positioning?.trim()
        ? `${existingBi.positioning.trim()} · ${cleanSnippet}`.slice(0, 280)
        : cleanSnippet.slice(0, 280);
      const nextCoreOffers = existingBi.coreOffers?.trim() || cleanSnippet.slice(0, 280);
      const nextBi = {
        ...existingBi,
        positioning: nextPositioning,
        coreOffers: nextCoreOffers,
      };
      return {
        ...prev,
        brandIdentity: nextBi,
        brandVoiceStyle: {
          ...prev.brandVoiceStyle,
          coreOffer: prev.brandVoiceStyle?.coreOffer?.trim() || nextCoreOffers,
        },
        aiContext: {
          ...prev.aiContext,
          positioningStatement: prev.aiContext?.positioningStatement?.trim() || nextPositioning,
          brandIdentity: nextBi,
        },
        updatedAt: nowIso,
      };
    });
    showBoardImportToast('Saved your business details to Creator DNA & synced Step 2!');
  };

  // Keep private workspace localStorage keys purged while signed out on the landing page,
  // without wiping in-flight or newly saved Supabase auth tokens / PKCE verifiers.
  useEffect(() => {
    if (!authReady || !guestChecked) return;
    if (googleUser || guestSession || isAutostartPreview) return;
    if (typeof window !== 'undefined' && hasOAuthCallbackParams(window.location.href)) return;
    clearAllUserLocalStorageKeys({ preserveSupabaseAuth: true });
  }, [authReady, guestChecked, googleUser, guestSession, isAutostartPreview]);

  if (standaloneClientReviewSnapshot) {
    return (
      <Suspense fallback={<LazyBootFallback />}>
        <ClientReviewModeView snapshot={standaloneClientReviewSnapshot} />
      </Suspense>
    );
  }

  if ((!authReady || !guestChecked) && !isAutostartPreview) {
    return (
      <div className="min-h-[100dvh] bg-[#070B0E] text-[#F1F5F6] flex flex-col items-center justify-center gap-4 px-6">
        <div className="font-display text-3xl font-bold tracking-[0.03em]">
          YouTu<span className="text-[#38bdf8]">Max</span>
        </div>
        <div className="inline-flex items-center gap-2 text-xs font-mono text-[#7D939E]">
          <Loader2 className="w-4 h-4 text-[#2BB3C0] animate-spin" />{appT('workspace:appShell.loadingYourStudioAccount')}</div>
      </div>
    );
  }

  const navigateFromAppToPublicPath = (path: string) => {
    if (typeof window === 'undefined') return;
    try {
      window.history.pushState({}, '', path);
      window.dispatchEvent(new PopStateEvent('popstate'));
      window.scrollTo({ top: 0, behavior: 'auto' });
    } catch {
      window.location.assign(path);
    }
  };

  if (pendingCheckoutRedirectLabel && googleUser) {
    return (
      <div
        role="status"
        aria-live="polite"
        className="min-h-[100dvh] bg-[#08090a] text-[#f7f8f8] flex flex-col items-center justify-center gap-4 px-6"
      >
        <div className="font-display text-2xl font-bold tracking-tight">YouTuMax</div>
        <div className="inline-flex items-center gap-2.5 rounded-full border border-white/10 bg-[#111215] px-4 py-2 text-xs font-mono text-[#d0d6e0]">
          <Loader2 className="w-4 h-4 text-[#7c3aed] animate-spin" />
          <span>{pendingCheckoutRedirectLabel}</span>
        </div>
      </div>
    );
  }

  if (landingPreviewActive && (googleUser || guestSession || isAutostartPreview)) {
    return (
      <Suspense fallback={<LazyBootFallback />}>
        <LandingPage
          isAuthenticated
          onEnterWorkspace={exitLandingPreviewToWorkspace}
          onStartPaidCheckout={handleDirectPaidCheckout}
          onNavigatePath={navigateFromAppToPublicPath}
        />
      </Suspense>
    );
  }

  if (!googleUser && !guestSession && !isAutostartPreview) {
    if (
      !authReady &&
      !authError &&
      typeof window !== 'undefined' &&
      hasOAuthCallbackParams(window.location.href)
    ) {
      return (
        <div className="min-h-[100dvh] bg-[#070B0E] text-[#F1F5F6] flex flex-col items-center justify-center gap-4 px-6">
          <div className="font-display text-3xl font-bold tracking-[0.03em]">
            YouTu<span className="text-[#38bdf8]">Max</span>
          </div>
          <div className="inline-flex items-center gap-2 text-xs font-mono text-[#7D939E]">
            <Loader2 className="w-4 h-4 text-[#2BB3C0] animate-spin" />{appT('workspace:appShell.completingGoogleSignIn')}</div>
        </div>
      );
    }
    const standaloneSignInUrl =
      authErrorMeta?.oauthUrl ||
      (typeof window !== 'undefined'
        ? buildStandaloneGoogleSignInUrl(window.location.href, false)
        : '?ytm_google_auth=signin');
    return (
      <Suspense fallback={<LazyBootFallback />}>
        <LandingPage
          isSigningIn={isSigningIn}
          authError={authError}
          inIframePopupBlocked={Boolean(authErrorMeta?.inIframeBlocked)}
          standaloneSignInUrl={standaloneSignInUrl}
          guestNotice={guestNotice}
          initialAuthOpen={initialAuthOpen}
          initialSelectedPlan={initialSelectedPlan}
          onClearAuthError={() => {
            setAuthError(null);
            setAuthErrorMeta(null);
            setGuestNotice(null);
          }}
          onGoogleSignIn={() => handleGoogleSignIn(false)}
          onGoogleSignInRedirect={() => handleGoogleSignInRedirect(false)}
          onEmailSignIn={handleEmailSignIn}
          onEmailRegister={handleEmailRegister}
          onResetPassword={handleResetPassword}
          onEnterGuestMode={handleEnterGuestMode}
          onAuthSuccess={exitLandingPreviewToWorkspace}
          onNavigatePath={navigateFromAppToPublicPath}
        />
      </Suspense>
    );
  }

  const isGuestActive = Boolean(!googleUser && guestSession);
  const activeCalibrationIdentity: CalibrationUserIdentity = googleUser
    ? {
        uid: googleUser.uid,
        email: googleUser.email,
        displayName: googleUser.displayName,
        isGuest: false,
      }
    : { isGuest: true };

  // Prevent flashing the uncalibrated dashboard while cloud creator profile hydration is still in flight
  if (
    googleUser &&
    !isGuestActive &&
    !isAutostartPreview &&
    !hasResolvedOnboarding(creatorProfile) &&
    !cloudProfileHydrated
  ) {
    return (
      <div className="min-h-[100dvh] bg-[#070B0E] text-[#F1F5F6] flex flex-col items-center justify-center gap-4 px-6">
        <div className="font-display text-3xl font-bold tracking-[0.03em]">
          YouTu<span className="text-[#38bdf8]">Max</span>
        </div>
        <div className="inline-flex items-center gap-2 text-xs font-mono text-[#7D939E]">
          <Loader2 className="w-4 h-4 text-[#2BB3C0] animate-spin" />{appT('workspace:appShell.syncingYourCalibratedCreatorProfile')}</div>
      </div>
    );
  }

  // Pre-Dashboard Onboarding Gate (remembers users who completed OR skipped calibration)
  const showOnboardingGate = shouldShowOnboardingGate(creatorProfile, {
    isAutostartPreview,
    forceOpen: onboardingForceOpen,
    cloudHydrated: isGuestActive ? true : cloudProfileHydrated,
    isGuest: isGuestActive,
  });

  if (showOnboardingGate) {
    return (
      <Suspense fallback={<LazyBootFallback />}>
        <OnboardingExperience
          initialProfile={creatorProfile}
          activeProfileRecord={getActiveCreatorProfile(creatorProfiles)}
          isRecalibrating={onboardingForceOpen && hasResolvedOnboarding(creatorProfile)}
          startInBrandAutoDetect={onboardingAutoDetectMode}
          isGuest={isGuestActive}
          onComplete={handleCompleteOnboarding}
          onSkip={handleSkipOnboarding}
          onCancelRecalibrate={handleCancelRecalibrate}
        />
      </Suspense>
    );
  }

  const isStudioAiAgent =
    activeSection === 'studio' && activeSubTabs.studio === 'ai-agent';

  const isFullBleedDesktopCanvas = isStudioAiAgent && aiBoardSection === 'canvas';

  const isFullViewportStudio =
    isStudioAiAgent ||
    (activeSection === 'studio' &&
      activeSubTabs.studio === 'scripts' &&
      studioScriptsMode === 'storyboard') ||
    (activeSection === 'studio' &&
      activeSubTabs.studio === 'carousels' &&
      carouselWorkspaceMode === 'photo-designer') ||
    (activeSection === 'video-analyzer' && analyzerMode === 'video') ||
    (activeSection === 'vault' &&
      activeSubTabs.vault === 'blueprints' &&
      vaultBlueprintsMode === 'analyzer' &&
      analyzerMode === 'video');

  const vaultQuickPickSubjects = ((): QuickPickSubjectChip[] => {
    const chips: QuickPickSubjectChip[] = [];
    for (const s of savedScripts.slice(0, 2)) {
      chips.push({
        id: `script-${s.id}`,
        label: `Script: ${s.title.slice(0, 32)}`,
        subject: `${s.title} — ${s.goal || s.timeline?.[0]?.spokenScript || ''}`.trim(),
        sourceType: 'script',
        productionFormat: s.productionFormat,
      });
    }
    const currentBoard = aiBoards.find((b) => b.id === activeAiBoardId) || aiBoards[0];
    if (currentBoard) {
      for (const n of currentBoard.nodes) {
        if (n.kind === 'visual-blueprint' && n.visualBlueprintData) {
          chips.push({
            id: `bp-${n.id}`,
            label: `Blueprint: ${n.visualBlueprintData.videoTitle.slice(0, 28)}`,
            subject:
              n.visualBlueprintData.remixedConcept || n.visualBlueprintData.videoTitle,
            sourceType: 'blueprint',
            productionFormat: 'cinematic_visual',
          });
        } else if (n.kind === 'note' && n.title) {
          chips.push({
            id: `note-${n.id}`,
            label: `Note: ${n.title.slice(0, 28)}`,
            subject: `${n.title}: ${(n.content || '').slice(0, 100)}`.trim(),
            sourceType: 'note',
          });
        }
        if (chips.length >= 5) break;
      }
    }
    return chips;
  })();

  const defaultNicheLabel =
    activeCreatorProfileRecord?.niche?.trim() ||
    activeCreatorProfileRecord?.radarProfile?.nicheLabel ||
    creatorProfile?.niche?.trim() ||
    creatorProfile?.radarProfile?.nicheLabel ||
    creatorProfile?.aiContext?.nicheLabel ||
    '';

  const activeRadarSecondaryNiches = activeCreatorProfileRecord?.secondaryNiches || [];
  const activeRadarTargetAudience =
    activeCreatorProfileRecord?.brandIdentity?.targetAudience ||
    creatorProfile?.brandVoiceStyle?.targetAudience ||
    '';
  const activeRadarLanguage =
    activePersonalization.identityVoice.contentOutputLanguage || 'English';
  const activeRadarCreatorPersona = normalizeCreatorOnCameraPersona(
    activePersonalization.identityVoice.creatorPersona ?? creatorProfile?.creatorPersona
  );
  const activeRadarGearFormat = [
    activePersonalization.gearFormat.cameraBody,
    activePersonalization.gearFormat.editingSoftware,
    activePersonalization.gearFormat.primaryFormat,
  ]
    .map((v) => String(v || '').trim())
    .filter(Boolean)
    .join(', ');
  const activeRadarTunedEnabled = activePersonalization.aiWorkspace.radarTunedEnabled !== false;
  const activeRadarCreatorDna = {
    primaryNiche: defaultNicheLabel || undefined,
    secondaryNiches: activeRadarSecondaryNiches,
    coreOffers: activeCreatorProfileRecord?.brandIdentity?.coreOffers
      ? activeCreatorProfileRecord.brandIdentity.coreOffers
          .split(/[,;/\n]+/)
          .map((s) => s.trim())
          .filter(Boolean)
      : [],
    toneOfVoice: activeCreatorProfileRecord?.brandIdentity?.toneOfVoice || undefined,
    visualVibe: activeCreatorProfileRecord?.brandIdentity?.visualVibe || undefined,
    gearFormat: activeRadarGearFormat || undefined,
    creatorPersona: activeRadarCreatorPersona,
    targetAudience: activeRadarTargetAudience || undefined,
    interestTags: activeCreatorProfileRecord?.radarProfile?.interestTags || [],
    contentPillars: activeRadarSecondaryNiches,
  };
  const handleToggleRadarTuned = (enabled: boolean) => {
    const activeRec = activeCreatorProfileRecord;
    if (!activeRec) return;
    const updatedRecord: CreatorProfileRecord = {
      ...activeRec,
      personalization: {
        ...activePersonalization,
        aiWorkspace: {
          ...activePersonalization.aiWorkspace,
          radarTunedEnabled: enabled,
        },
      },
      updatedAt: new Date().toISOString(),
    };
    const nextCollection = updateProfileInCollection(
      creatorProfilesRef.current,
      updatedRecord.id,
      () => updatedRecord
    );
    const saved =
      nextCollection.profiles.find((p) => p.id === updatedRecord.id) || updatedRecord;
    void applyCreatorProfileRecordToWorkspace(saved, nextCollection, {
      syncCloud: true,
    });
  };
  const handleUpdateSkillMastery = (
    nextMastery: import('./utils/creatorMasteryProfile').SkillMasteryProfile
  ) => {
    const activeRec = activeCreatorProfileRecord;
    if (!activeRec) return;
    const updatedRecord: CreatorProfileRecord = {
      ...activeRec,
      personalization: {
        ...activePersonalization,
        aiWorkspace: {
          ...activePersonalization.aiWorkspace,
          skillMastery: nextMastery,
        },
      },
      updatedAt: new Date().toISOString(),
    };
    const nextCollection = updateProfileInCollection(
      creatorProfilesRef.current,
      updatedRecord.id,
      () => updatedRecord
    );
    const saved =
      nextCollection.profiles.find((p) => p.id === updatedRecord.id) || updatedRecord;
    void applyCreatorProfileRecordToWorkspace(saved, nextCollection, {
      syncCloud: true,
    });
  };
  const handleChangeRadarCreatorPersona = (persona: CreatorOnCameraPersona) => {
    const activeRec = activeCreatorProfileRecord;
    if (!activeRec) return;
    const updatedRecord: CreatorProfileRecord = {
      ...activeRec,
      personalization: {
        ...activePersonalization,
        identityVoice: {
          ...activePersonalization.identityVoice,
          creatorPersona: persona,
        },
      },
      updatedAt: new Date().toISOString(),
    };
    const nextCollection = updateProfileInCollection(
      creatorProfilesRef.current,
      updatedRecord.id,
      () => updatedRecord
    );
    const saved =
      nextCollection.profiles.find((p) => p.id === updatedRecord.id) || updatedRecord;
    void applyCreatorProfileRecordToWorkspace(saved, nextCollection, {
      syncCloud: true,
    });
  };
  const activeRadarNicheSignature = computeRadarNicheSignature({
    primaryNiche: defaultNicheLabel,
    secondaryNiches: activeRadarSecondaryNiches,
    targetAudience: activeRadarTargetAudience,
    language: activeRadarLanguage,
    creatorPersona: activeRadarCreatorPersona,
  });

  const workspaceBanners = (
    <>
      {rateLimitNotice && (
        <div
          role="alert"
          data-testid="rate-limit-banner"
          className="bg-[#191a1f] border-b border-[#38bdf8]/45 px-4 py-2.5 text-xs text-[#7dd3fc]"
        >
          <div className="max-w-[1440px] mx-auto flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-2 min-w-0">
              <Clock className="w-4 h-4 text-[#38bdf8] shrink-0" aria-hidden="true" />
              <span className="font-mono text-[#38bdf8] tabular-nums shrink-0">{appT('workspace:appShell.cooldown')}{rateLimitCountdownSec}s
              </span>
              <span className="truncate">{rateLimitNotice.message}</span>
            </div>
            <div className="flex items-center gap-2 shrink-0">
              <button
                type="button"
                onClick={() => clearRateLimitNotice()}
                className="px-2 py-1 text-[11px] font-medium text-[#7dd3fc] hover:text-[#F1F5F6] border border-[#38bdf8]/40 rounded cursor-pointer"
              >{appT('workspace:appShell.dismiss')}</button>
            </div>
          </div>
        </div>
      )}

      {repurposeError && (
        <div
          role="alert"
          className="bg-[#EF4444]/10 border-b border-[#EF4444]/30 px-4 py-2.5 text-xs text-[#FCA5A5]"
        >
          <div className="max-w-[1440px] mx-auto flex items-center justify-between gap-3">
            <span>{appT('workspace:appShell.repurposeError')}{' '}{repurposeError}</span>
            <button
              type="button"
              onClick={() => setRepurposeError(null)}
              className="px-2 py-1 text-[11px] font-medium text-[#FCA5A5] hover:text-[#F1F5F6] border border-[#EF4444]/35 rounded cursor-pointer shrink-0"
            >{appT('workspace:appShell.dismiss')}</button>
          </div>
        </div>
      )}

      {((googleUser && !googleUser.emailVerified) || Boolean(emailVerificationGateMessage)) && (
        <div
          role="status"
          data-testid="email-verification-credits-banner"
          className="bg-[#191a1f] border-b border-[#38bdf8]/35 px-4 py-2.5 text-xs text-[#F8FAFC]"
        >
          <div className="max-w-[1440px] mx-auto flex flex-col sm:flex-row sm:items-center justify-between gap-2.5">
            <div className="flex items-start sm:items-center gap-2 min-w-0">
              <MailCheck className="w-4 h-4 text-[#38bdf8] shrink-0 mt-0.5 sm:mt-0" aria-hidden="true" />
              <span className="leading-snug">
                {verificationStatusMessage ||
                  emailVerificationGateMessage ||
                  appT('workspace:auto.verifyYourEmailToSpend', { v1: googleUser?.email ? ` (${googleUser.email})` : '' })}
              </span>
            </div>
            <div className="flex flex-wrap items-center gap-2 shrink-0">
              <button
                type="button"
                data-testid="resend-verification-email-btn"
                disabled={resendVerificationCooldownSec > 0}
                onClick={handleResendVerification}
                className="inline-flex items-center justify-center min-h-[44px] sm:min-h-[36px] px-3.5 py-2 font-semibold text-[#0B0D10] bg-[#38bdf8] hover:bg-[#7dd3fc] rounded-lg cursor-pointer disabled:opacity-60 disabled:cursor-not-allowed whitespace-nowrap"
              >
                {resendVerificationCooldownSec > 0
                  ? appT('workspace:auto.resendInS', { v1: resendVerificationCooldownSec })
                  : appT('workspace:auto.resendVerificationEmail')}
              </button>
              <button
                type="button"
                data-testid="refresh-verification-status-btn"
                disabled={isRefreshingVerification}
                onClick={handleRefreshVerification}
                className="inline-flex items-center justify-center gap-1.5 min-h-[44px] sm:min-h-[36px] px-3 py-2 font-medium text-[#E2EBEE] bg-[#111419] border border-white/[0.14] hover:border-[#38bdf8]/60 rounded-lg cursor-pointer disabled:opacity-50 whitespace-nowrap"
              >
                <RefreshCw
                  className={`w-3.5 h-3.5 ${isRefreshingVerification ? 'animate-spin' : ''}`}
                  aria-hidden="true"
                />
                <span>{appT('workspace:appShell.refresh')}</span>
              </button>
            </div>
          </div>
        </div>
      )}

      {cloudError &&
        (() => {
          let readable = cloudError;
          try {
            const parsed = JSON.parse(readable) as { error?: string };
            if (parsed?.error) {
              readable = parsed.error;
            }
          } catch {
            // cloudError is already plain text
          }
          return (
            <div
              role="alert"
              className="bg-[#EF4444]/10 border-b border-[#EF4444]/30 px-4 py-2.5 text-xs text-[#FCA5A5]"
            >
              <div className="max-w-[1440px] mx-auto flex flex-wrap items-center justify-between gap-3">
                <span className="leading-snug">{appT('workspace:appShell.cloudSyncNotice')}{readable}{appT('workspace:appShell.yourEditsRemainSavedLocally')}{pendingCloudSyncCount > 0 ? ` (${pendingCloudSyncCount} queued)` : ''}.
                </span>
                <div className="flex items-center gap-2 shrink-0">
                  <button
                    type="button"
                    data-testid="banner-download-backup-btn"
                    onClick={() => handleDownloadWorkspaceBackup()}
                    className="px-2.5 py-1 text-[11px] font-semibold text-[#070B0E] bg-[#2BB3C0] hover:bg-[#4AD1DF] rounded cursor-pointer"
                  >{appT('workspace:appShell.backupJson')}</button>
                  <button
                    type="button"
                    onClick={handleRetryCloudSync}
                    className="px-2.5 py-1 text-[11px] font-medium text-[#FCA5A5] hover:text-[#F1F5F6] border border-[#EF4444]/35 rounded cursor-pointer"
                  >{appT('workspace:appShell.retrySync')}</button>
                  <button
                    type="button"
                    onClick={() => setCloudError(null)}
                    className="px-2 py-1 text-[11px] font-medium text-[#FCA5A5] hover:text-[#F1F5F6] border border-[#EF4444]/35 rounded cursor-pointer"
                  >{appT('workspace:appShell.dismiss')}</button>
                </div>
              </div>
            </div>
          );
        })()}
    </>
  );

  // Direct Connective Tissue: VideoRadar / Vault / Tracked Channels -> Full Brief -> 3 Script Ideas Picker -> Full Script
  const handleOpenFullBriefForReel = (
    reel: GlobalReelItem | null,
    initialBrief?: {
      answers?: Record<string, string | string[]>;
      mustIncludeLine?: string;
    } | null
  ) => {
    setScriptBriefModalState({
      isOpen: true,
      mode: reel ? 'adapt_reference' : 'from_scratch',
      referenceReel: reel ? mapGlobalReelToBriefInput(reel) : null,
      sourceReelItem: reel,
      initialBrief: initialBrief ?? null,
    });
  };

  const handleAdaptReelInStudio = (reel: GlobalReelItem) => {
    handleOpenFullBriefForReel(reel);
  };

  const handleBriefModalScriptGenerated = async (
    rawScript: unknown,
    sourceReelOverride?: GlobalReelItem | null,
    options?: { openInVideoEditor?: boolean }
  ): Promise<void> => {
    const sourceReel =
      sourceReelOverride !== undefined
        ? sourceReelOverride
        : (scriptBriefModalState?.sourceReelItem ?? null);
    const finalScript = normalizeGeneratedScriptForStudio(rawScript, {
      existingCount: savedScriptsRef.current.filter((s) => !s.archived).length,
      seriesTotal: productionSettingsRef.current.seriesTotal || 30,
    });

    if (!finalScript?.title?.trim() || !Array.isArray(finalScript.sections) || finalScript.sections.length === 0) {
      throw new Error('Generated script was incomplete. Please try again.');
    }

    if (googleUserRef.current?.emailVerified) {
      const savePromise = saveScriptToCloud(googleUserRef.current.uid, finalScript);
      trackCloudWrite(
        'scripts',
        finalScript.id,
        savePromise,
        'Failed to save adapted script to cloud.'
      );
      await savePromise;
    }

    if (sourceReel) {
      const subtitle = `@${sourceReel.creator_handle} · ${formatCompactMetric(sourceReel.views)} views`;
      linkAssetToAgent(
        {
          id: sourceReel.shortcode,
          type: 'reel',
          title: finalScript.title,
          subtitle,
          shortcode: sourceReel.shortcode,
          thumbnail_url: `/api/reels/${encodeURIComponent(sourceReel.shortcode)}/thumb`,
          payload: {
            creator_handle: sourceReel.creator_handle,
            caption: sourceReel.caption,
            views: sourceReel.views,
            outlier_score: sourceReel.outlier_score,
            transcript: sourceReel.transcript,
            ai_breakdown: sourceReel.ai_breakdown,
          },
        },
        { silent: true }
      );
    }

    const wasFirstGeneratedOutput = savedScriptsRef.current.length === 0;
    const nextList = [finalScript, ...savedScriptsRef.current];
    savedScriptsRef.current = nextList;
    setSavedScripts(nextList);
    if (!firstWinBannerDismissed) {
      dismissFirstWinActivationBanner();
      setFirstWinBannerDismissed(true);
    }
    updateFirstVideoChecklist({
      pinnedReel: Boolean(sourceReel),
      draftedScript: true,
    });
    const inferredTarget = inferCreatedScriptArtifactKind(finalScript);
    if (!options?.openInVideoEditor) {
      const routing = resolvePostAdaptShelfRouting(finalScript);
      setPostAdaptStudioToast({
        id: finalScript.id,
        message: wasFirstGeneratedOutput ? FIRST_OUTPUT_READY_TOAST_MESSAGE : routing.toastMessage,
        shelfId: routing.shelfId,
      });
    }
    openCreatedArtifactDirectly({
      ...inferredTarget,
      id: finalScript.id,
      openInVideoEditor: options?.openInVideoEditor,
    });
    showPipelineToast(finalScript.title, 'script');
  };

  const handleSaveGuidedStudioScript = (
    rawScript: unknown,
    replaceExisting?: ScriptBlueprint | null
  ) => {
    if (replaceExisting) {
      const updatedScript = normalizeGeneratedScriptForStudio(rawScript, {
        editingExistingScript: replaceExisting,
      });
      handleUpdateScript(updatedScript);
      openCreatedArtifactDirectly({
        ...inferCreatedScriptArtifactKind(updatedScript),
        id: updatedScript.id,
      });
      showPipelineToast(updatedScript.title, 'script');
      return;
    }

    const createdScript = normalizeGeneratedScriptForStudio(rawScript, {
      existingCount: savedScriptsRef.current.filter((s) => !s.archived).length,
      seriesTotal: productionSettingsRef.current.seriesTotal || 30,
    });
    const nextList = [createdScript, ...savedScriptsRef.current];
    savedScriptsRef.current = nextList;
    setSavedScripts(nextList);
    updateFirstVideoChecklist({ draftedScript: true });
    openCreatedArtifactDirectly({
      ...inferCreatedScriptArtifactKind(createdScript),
      id: createdScript.id,
    });
    showPipelineToast(createdScript.title, 'script');

    if (googleUserRef.current?.emailVerified) {
      trackCloudWrite(
        'scripts',
        createdScript.id,
        saveScriptToCloud(googleUserRef.current.uid, createdScript),
        'Failed to save guided script to cloud.'
      );
    }
  };

  const handleAdaptSoundInStudio = (track: GlobalAudioTrackRow) => {
    const cleanTitle = (track.title || 'Trending Sound').trim();
    const subtitle = `${track.artist || 'Original Audio'} · ${track.usage_count.toLocaleString()} uses`;
    linkAssetToAgent(
      {
        id: `sound-${track.audio_id}`,
        type: 'template',
        title: cleanTitle,
        subtitle,
        payload: {
          kind: 'sound',
          audio_id: track.audio_id,
          title: cleanTitle,
          artist: track.artist || 'Original Audio',
          usage_count: track.usage_count,
          avg_reel_views: track.avg_reel_views,
          stream_url: `/api/audio/${encodeURIComponent(track.audio_id)}/stream`,
        },
      },
      { silent: true }
    );
    handleSelectCopilotContext({
      kind: 'script',
      title: `Sound: ${cleanTitle}`,
      subtitle,
      snippet: `Trending audio track "${cleanTitle}" by ${track.artist || 'Original Audio'} (${track.usage_count.toLocaleString()} uses, avg ${Math.round(track.avg_reel_views || 0).toLocaleString()} views). Help adapt a reel concept and pacing cues around this sound.`,
    });
    updateFirstVideoChecklist({ pinnedReel: true });
    clearMinimizedVideoDetails();
    setPlayingJumpReel(null);
    setMrCopilotOpen(false);
    setAiBoardSection('canvas');
    setBoardMobileTabRequest({ tab: 'chat', id: Date.now() });
    handleSelectWorkspaceSubTab('studio', 'ai-agent');
  };

  const handleBuildBlueprintInStudio = (script: ScriptBlueprint) => {
    const cleanTitle = (script.title || 'Reference Blueprint').trim();
    const subtitle = `${script.category || 'Blueprint'} · Reference Blueprint`;
    const firstBeat = script.timeline?.[0]?.spokenScript || script.timeline?.[0]?.visualCue || '';
    linkAssetToAgent(
      {
        id: `blueprint-${script.id}`,
        type: 'template',
        title: cleanTitle,
        subtitle,
        payload: {
          kind: 'blueprint',
          scriptId: script.id,
          title: cleanTitle,
          goal: script.goal,
          category: script.category,
        },
      },
      { silent: true }
    );
    handleSelectCopilotContext({
      kind: 'script',
      title: cleanTitle,
      subtitle,
      snippet: [script.goal, firstBeat].filter(Boolean).join('\n').slice(0, 1200),
    });
    clearMinimizedVideoDetails();
    setPlayingJumpReel(null);
    setMrCopilotOpen(false);
    setAiBoardSection('canvas');
    setBoardMobileTabRequest({ tab: 'chat', id: Date.now() });
    handleSelectWorkspaceSubTab('studio', 'ai-agent');
  };

  const handleBuildNoteInStudio = (note: IdeaNote) => {
    const noteImages = getNoteImages(note);
    const primaryImageUrl = noteImages[0]?.url;
    const cleanTitle = (note.title || note.content.slice(0, 64) || 'Quick Note').trim();
    const subtitle = primaryImageUrl
      ? `Photo Note · ${note.category}`
      : `Quick Note · ${note.category}`;
    linkAssetToAgent(
      {
        id: `note-${note.id}`,
        type: 'board_item',
        title: cleanTitle,
        subtitle,
        ...(primaryImageUrl ? { thumbnail_url: primaryImageUrl } : {}),
        payload: {
          kind: 'note',
          noteId: note.id,
          title: cleanTitle,
          content: note.content,
          category: note.category,
          ...(primaryImageUrl ? { imageUrl: primaryImageUrl } : {}),
          ...(noteImages.length > 0 ? { images: noteImages } : {}),
          ...(note.hashtags && note.hashtags.length > 0 ? { hashtags: note.hashtags } : {}),
        },
      },
      { silent: true }
    );
    const snippetParts = [
      note.content ? note.content.slice(0, 1200) : '',
      primaryImageUrl ? `Attached image URL: ${primaryImageUrl}` : '',
      noteImages.length > 1
        ? `Additional image URLs: ${noteImages
            .slice(1)
            .map((img) => img.url)
            .join(', ')}`
        : '',
    ].filter(Boolean);
    handleSelectCopilotContext({
      kind: 'note',
      title: cleanTitle,
      subtitle,
      ...(primaryImageUrl ? { sourceUrl: primaryImageUrl } : {}),
      snippet: snippetParts.join('\n').slice(0, 1800),
    });
    clearMinimizedVideoDetails();
    setPlayingJumpReel(null);
    setMrCopilotOpen(false);
    setAiBoardSection('canvas');
    setBoardMobileTabRequest({ tab: 'chat', id: Date.now() });
    handleSelectWorkspaceSubTab('studio', 'ai-agent');
  };

  // 1-Click Connective Tissue: 03 Studio (Scripts & Carousels) -> 04 Pipeline ("Ready to Film")
  const handleAddScriptToPipeline = (script: ScriptBlueprint) => {
    const linked = getLinkedAssets();
    const refAsset =
      linked.find((a) => a.type === 'reel') ||
      linked.find((a) => (a.payload as { kind?: string } | undefined)?.kind === 'sound');
    const refNote = refAsset ? `Ref: ${refAsset.title}` : '';
    const updatedScript: ScriptBlueprint = {
      ...script,
      productionStage: 'scripted',
      ...(refNote && !script.audioDirection?.trim() ? { audioDirection: refNote } : {}),
      updatedAt: new Date().toISOString(),
    };
    handleUpdateScript(updatedScript);
    updateFirstVideoChecklist({ draftedScript: true });
    showPipelineToast(script.title || 'Untitled Script', 'script');
  };

  const handleAddCarouselToPipeline = (deck: CarouselDeck) => {
    handleSaveCarouselDeck({
      ...deck,
      productionStage: 'scripted',
      updatedAt: new Date().toISOString(),
    });
    updateFirstVideoChecklist({ draftedScript: true });
    showPipelineToast(deck.title || 'Untitled Carousel', 'carousel');
  };

  // Returning-user minimal 1-line resume target (prioritizes Ready to Film, then latest active draft)
  const workspaceResumeTarget: WorkspaceResumeTarget | null = (() => {
    const visibleScripts = savedScripts
      .filter((s) => !s.archived)
      .slice()
      .sort((a, b) => new Date(b.updatedAt || 0).getTime() - new Date(a.updatedAt || 0).getTime());
    const sortedCarousels = carouselDecks
      .slice()
      .sort((a, b) => new Date(b.updatedAt || 0).getTime() - new Date(a.updatedAt || 0).getTime());

    const readyScript = visibleScripts.find((s) => s.productionStage === 'scripted');
    if (readyScript) {
      return {
        id: readyScript.id,
        kind: 'script',
        title: readyScript.title || 'Untitled Script',
        stageLabel: 'Ready to Film',
      };
    }
    const readyCarousel = sortedCarousels.find((d) => d.productionStage === 'scripted');
    if (readyCarousel) {
      return {
        id: readyCarousel.id,
        kind: 'carousel',
        title: readyCarousel.title || 'Untitled Carousel',
        stageLabel: 'Ready to Film',
      };
    }
    const latestScript = visibleScripts.find((s) => s.productionStage !== 'posted');
    if (latestScript) {
      return {
        id: latestScript.id,
        kind: 'script',
        title: latestScript.title || 'Untitled Script',
        stageLabel:
          latestScript.productionStage === 'edited'
            ? 'In Edit'
            : latestScript.productionStage === 'shot'
              ? 'Filmed'
              : 'Draft',
      };
    }
    const latestCarousel = sortedCarousels.find((d) => d.productionStage !== 'posted');
    if (latestCarousel) {
      return {
        id: latestCarousel.id,
        kind: 'carousel',
        title: latestCarousel.title || 'Untitled Carousel',
        stageLabel: 'Carousel Draft',
      };
    }
    return null;
  })();

  const discoverTopStrip = (
    <WorkspaceTopStrip
      checklist={firstVideoChecklist}
      resumeTarget={workspaceResumeTarget}
      onDismissChecklist={() => updateFirstVideoChecklist({ dismissed: true })}
      onTriggerStepDna={() => handleSelectWorkspaceSection('dna')}
      onTriggerStepPinReel={() => {
        handleSelectWorkspaceSubTab('discover', 'videoradar');
        requestAnimationFrame(() => {
          const firstCard = document.querySelector<HTMLElement>(
            '[data-testid="videoradar-reels-grid"] article'
          );
          firstCard?.scrollIntoView({ behavior: 'smooth', block: 'start' });
        });
      }}
      onTriggerStepDraftScript={() => handleSelectWorkspaceSubTab('studio', 'scripts')}
      onResumeTarget={(target) => {
        if (target.kind === 'script') {
          const matched = savedScriptsRef.current.find((s) => s.id === target.id);
          openCreatedArtifactDirectly({
            ...inferCreatedScriptArtifactKind(matched),
            id: target.id,
          });
        } else {
          setActiveCarouselDeckId(target.id);
          persistWorkspaceDebounced({ activeCarouselDeckId: target.id });
          handleSelectWorkspaceSubTab('studio', 'carousels');
        }
      }}
      onStartTour={() => setProductTourOpen(true)}
      onLaunchExpressReelToScript={() => handleOpenFullBriefForReel(null)}
    />
  );

  const vaultCategoryOptions = getVaultSubnavCategoryOptions({
    mode: vaultBlueprintsMode,
    referenceScripts: effectiveVaultScripts,
    savedScripts,
    hookCategories: VAULT_HOOK_CATEGORIES,
  });

  const handleSelectVaultBlueprintsMode = (nextMode: 'blueprints' | 'hooks' | 'docs') => {
    const nextOptions = getVaultSubnavCategoryOptions({
      mode: nextMode,
      referenceScripts: effectiveVaultScripts,
      savedScripts,
      hookCategories: VAULT_HOOK_CATEGORIES,
    });
    setVaultCategoryFilter((prev) => resolveVaultCategoryOnModeChange(prev, nextOptions));
    setVaultBlueprintsMode(nextMode);
  };

  const renderSavedVaultView = (
    controlledTab: 'reels' | 'hooks' | 'blueprints' | 'dm-inbox' | 'docs'
  ) => (
    <SavedVaultHooksView
      controlledTab={controlledTab}
      hideInternalTabs
      categoryFilter={vaultCategoryFilter}
      onCategoryFilterChange={setVaultCategoryFilter}
      isAiDrawerOpen={mrCopilotOpen}
      user={googleUser}
      accessToken={accessToken}
      isSigningIn={isSigningIn}
      authError={authError}
      onSignIn={() => handleGoogleSignIn(true)}
      onSignOut={handleGoogleSignOut}
      defaultNicheLabel={defaultNicheLabel}
      activeProfileId={activeCreatorProfileRecord?.id || 'default'}
      savedScripts={savedScripts}
      referenceScripts={effectiveVaultScripts}
      styleProfiles={styleProfiles}
      activeStyleId={activeStyleId}
      activeStyle={activeStyle}
      carouselDecks={carouselDecks}
      aiBoards={aiBoards}
      activeAiBoardId={activeAiBoardId}
      docsSelectedScriptId={docsSelectedScriptId}
      onSelectDocsScriptId={setDocsSelectedScriptId}
      exportHistory={exportHistory}
      onRecordExport={handleRecordExport}
      onSelectStyle={handleSelectStyleProfile}
      onAddStyleProfile={handleAddStyleProfile}
      onUpdateStyleProfile={handleUpdateStyleProfile}
      onDeleteStyleProfile={handleDeleteStyleProfile}
      onCloneToStudio={handleCloneReferenceToStudio}
      onBrainstormFromReference={handleBrainstormFromReference}
      examplePackLoaded={examplePackLoaded}
      onLoadExamplePack={handleLoadExamplePack}
      ultraEcoMode={ultraEcoMode}
      seriesModeEnabled={productionSettings.seriesModeEnabled}
      cameraGear={productionSettings.cameraGear || ''}
      gearFormat={activePersonalization.gearFormat}
      nicheSummary={creatorProfile?.aiContext?.nicheLabel || ''}
      defaultProductionFormat={mapGearFormatToProductionFormat(
        activePersonalization.gearFormat.primaryFormat
      )}
      contentOutputLanguage={activePersonalization.identityVoice.contentOutputLanguage}
      tabooWords={activePersonalization.identityVoice.tabooWords}
      quickPickSubjects={vaultQuickPickSubjects}
      onDissectReelIntoScript={handleDissectGlobalReelIntoScript}
      onSendReelToVideoAnalyzer={handleSendReelToVideoAnalyzer}
      onSendReelToBoardAgent={handleSendReelToBoardAgent}
      onAddReelToBoard={handleAddReelToBoard}
      onAdaptReelInStudio={handleAdaptReelInStudio}
      onBuildBlueprintInStudio={handleBuildBlueprintInStudio}
      onSendHookToBoard={(payload) => {
        setPendingBoardImport({
          sourceLabel: 'Hook Bank (210+)',
          defaultBoardTitle: payload.title,
          nodeSpec: {
            kind: 'note',
            title: payload.title,
            content: payload.content,
            highlights: [payload.categoryTag],
            width: 320,
            height: 220,
            accentColor: '#38bdf8',
            edgeLabel: 'Adapted Hook',
          },
        });
      }}
      onOpenHookInStudio={({
        subject,
        variation,
        category,
        productionFormat,
      }) => {
        const isSilent = productionFormat === 'cinematic_visual';
        const formattedMeta = formatHookBankScriptMeta({
          subject,
          hookText: variation.hookText,
          styleLabel: variation.style,
          category,
        });
        const readyPayload: ReadyProjectPayload = {
          hasValidDeliverable: true,
          title: formattedMeta.title,
          productionFormat,
          platforms: ['instagram', 'tiktok', 'youtube'],
          summaryLine: formattedMeta.goal,
          audioDirection: variation.audioCue,
          totalDurationSec: 20,
          cameraGearUsed:
            productionSettings.cameraGear ||
            activePersonalization.gearFormat.cameraBody ||
            'Standard creator camera / phone setup',
          captionOrNotes: variation.hookText,
          items: [
            {
              id: 'hook-beat-1',
              timecode: '0:00–0:03',
              label: 'Beat 1 · Hook (0–3s)',
              cameraFraming: 'Close-up opening frame focused on the subject',
              actionLighting:
                activePersonalization.gearFormat.lightingStyle ||
                'Clean natural or balanced lighting',
              visual: variation.visualDirection,
              spokenOrVoiceover: isSilent ? '' : variation.hookText,
              onScreenText: variation.onScreenText,
              audioCue: variation.audioCue,
              notes: variation.whyItWorks,
            },
            {
              id: 'hook-beat-2',
              timecode: '0:03–0:12',
              label: 'Beat 2 · Visual Proof & Execution (3–12s)',
              cameraFraming: 'Medium locked tripod or handheld angle',
              actionLighting: 'Keep lighting and framing consistent with beat 1',
              visual: `Clear medium angle demonstrating ${subject} step by step.`,
              spokenOrVoiceover: isSilent
                ? ''
                : `Here is how ${subject} works step by step.`,
              onScreenText: subject.slice(0, 36).toUpperCase(),
              audioCue: 'Clean room audio synced to cuts',
              notes: 'Core proof sequence',
            },
            {
              id: 'hook-beat-3',
              timecode: '0:12–0:20',
              label: 'Beat 3 · Payoff & Resolution (12–20s)',
              cameraFraming: 'Clear finished result framing',
              actionLighting: 'Balanced final reveal lighting',
              visual: `Side-by-side or final payoff shot of ${subject}.`,
              spokenOrVoiceover: isSilent
                ? ''
                : 'Compare the starting point with the final result.',
              onScreenText: 'BEFORE → AFTER',
              audioCue: 'Clean closing beat',
              notes: 'Final payoff & save trigger',
            },
          ],
        };

        void handleCreateScriptFromAiBoard(readyPayload.title, variation.hookText, {
          readyProject: readyPayload,
          productionFormat,
          cameraGear: productionSettings.cameraGear,
        });
      }}
      onOpenSettingsIntegrations={() => setSettingsModalOpen(true)}
      onNotify={showBoardImportToast}
      onSendDmConceptToBoard={({ concept, sourceUrl, senderNote, whyItWorked }) => {
        const beatsLines = concept.beats
          .map(
            (b: {
              timing: string;
              label: string;
              visualDirection: string;
              audioOrDialogue: string;
              onScreenText?: string;
            }) =>
              `- [${b.timing}] ${b.label}: ${b.visualDirection} | Audio: ${b.audioOrDialogue}${
                b.onScreenText ? ` | Text: "${b.onScreenText}"` : ''
              }`
          )
          .join('\n');

        const noteBody = [
          `FORMAT: ${concept.productionFormat}`,
          `HOOK: ${concept.hook}`,
          `ANGLE: ${concept.angleSummary}`,
          senderNote ? `DM NOTE: ${senderNote}` : '',
          whyItWorked ? `WHY SOURCE WORKED: ${whyItWorked}` : '',
          sourceUrl ? `SOURCE REEL: ${sourceUrl}` : '',
          '',
          'SHOOT-READY BEATS:',
          beatsLines,
        ]
          .filter(Boolean)
          .join('\n');

        setPendingBoardImport({
          sourceLabel: 'Instagram DM Inbox',
          defaultBoardTitle: concept.title,
          nodeSpec: {
            kind: 'note',
            title: concept.title,
            content: noteBody,
            highlights: ['DM Inbox', concept.productionFormat],
            width: 320,
            height: 260,
            accentColor: '#38bdf8',
            edgeLabel: 'DM Concept',
          },
        });
      }}
      onOpenDmConceptInStudio={({ concept, senderNote, whyItWorked }) => {
        const isSilent = concept.productionFormat === 'cinematic_visual';
        const readyPayload: ReadyProjectPayload = {
          hasValidDeliverable: true,
          title: concept.title,
          productionFormat: concept.productionFormat,
          platforms: ['instagram', 'tiktok', 'youtube'],
          summaryLine: concept.angleSummary,
          audioDirection:
            concept.beats[0]?.audioOrDialogue ||
            (isSilent
              ? 'Foley + tactile sound design (zero spoken dialogue)'
              : 'Crisp spoken delivery'),
          totalDurationSec: Math.max(12, concept.beats.length * 5),
          cameraGearUsed:
            productionSettings.cameraGear ||
            activePersonalization.gearFormat.cameraBody ||
            'Standard creator camera / phone setup',
          captionOrNotes: [
            concept.hook,
            senderNote ? `Sender Note: ${senderNote}` : '',
            whyItWorked ? `Reference Mechanic: ${whyItWorked}` : '',
          ]
            .filter(Boolean)
            .join('\n\n'),
          items: concept.beats.map(
            (
              b: {
                id?: string;
                timing?: string;
                label?: string;
                visualDirection: string;
                audioOrDialogue: string;
                onScreenText?: string;
              },
              idx: number
            ) => ({
              id: b.id || `dm-beat-${idx + 1}`,
              timecode: b.timing || `0:0${idx * 4}–0:0${(idx + 1) * 4}`,
              label: b.label || `Beat ${idx + 1}`,
              cameraFraming:
                idx === 0
                  ? 'Tight opening hook frame'
                  : 'Clear medium or wide angle',
              actionLighting:
                activePersonalization.gearFormat.lightingStyle ||
                'Clean natural or balanced lighting',
              visual: b.visualDirection,
              spokenOrVoiceover: isSilent ? '' : b.audioOrDialogue,
              onScreenText: b.onScreenText || '',
              audioCue: isSilent
                ? b.audioOrDialogue
                : 'Clean vocal pocket + subtle transition foley',
              notes: idx === 0 ? concept.hook : concept.angleSummary,
            })
          ),
        };

        void handleCreateScriptFromAiBoard(concept.title, concept.hook, {
          readyProject: readyPayload,
          productionFormat: concept.productionFormat,
          cameraGear: productionSettings.cameraGear,
        });
      }}
      onUpdateCreatorMemory={handleUpdateCreatorMemory}
      onOpenAutoCreatedBoard={(autoBoard) => {
        const exists = aiBoards.some((b) => b.id === autoBoard.id);
        if (!exists) {
          handleCreateAiBoard(autoBoard);
        } else {
          setActiveAiBoardId(autoBoard.id);
        }
        setAiBoardSection('canvas');
        navigateTab('aiboard');
        showBoardImportToast(
          `Opened Auto-Created 3-Zone Strategy Board: "${autoBoard.title}"`
        );
      }}
      onOpenScript={(scriptId) => {
        handleSelectScript(scriptId, true);
        navigateTab('studio', { studioScreen: 'editor' });
      }}
      onStartFilmingScript={(scriptId) => {
        handleSelectScript(scriptId);
        setFilmingScriptId(scriptId);
      }}
      onAdvanceScriptStage={(script, nextStage) =>
        handleUpdateScript({
          ...script,
          productionStage: nextStage,
          updatedAt: new Date().toISOString(),
        })
      }
      onOpenCarousel={(deckId) => {
        setActiveCarouselDeckId(deckId);
        persistWorkspaceDebounced({ activeCarouselDeckId: deckId });
        navigateTab('carousels', { carouselMode: 'photo-designer' });
      }}
      onAdvanceCarouselStage={handleAdvanceCarouselStage}
      onLinkScriptDoc={handleLinkScriptDoc}
      autoDocSyncEnabled={autoDocSyncEnabled}
      onRequestToggleAutoDocSync={handleRequestToggleAutoDocSync}
      pendingAutoDocQueueCount={pendingAutoDocQueue.length}
      onSyncPendingDocsNow={handleSyncPendingDocsNow}
      isAutoSyncingDocs={isAutoSyncingDocs}
      onManualSyncSingleScript={async (scriptId) =>
        handleRequestManualSyncScriptDoc(scriptId)
      }
      docSyncingScriptIds={docSyncingIds}
      docSyncErrorMap={docSyncErrorMap}
    />
  );

  const renderUnifiedAiAgent = (variant: 'sheet' | 'embedded') => {
    const activeViewLabel =
      activeSection === 'content-studio'
        ? 'Repurpose'
        : activeSection === 'dm-inbox'
          ? 'DM Inbox'
          : activeSection === 'video-analyzer'
            ? analyzerMode === 'script-learning'
              ? 'Script Analyzer · Learnings'
              : 'Video Analyzer · Breakdown'
            : activeTab === 'aiboard'
          ? !aiBoardSectionLabel ||
            aiBoardSectionLabel === 'AI Agent Board' ||
            aiBoardSectionLabel === 'Active Board'
            ? 'AI Agent Board'
            : `AI Agent Board · ${aiBoardSectionLabel}`
        : activeTab === 'videoradar'
          ? appT('workspace:activeViews.videoRadarFeed')
          : activeTab === 'tracked'
            ? 'Tracked Creators'
            : activeTab === 'schedule' || activeTab === 'home'
              ? 'Schedule & Focus · Planner'
              : activeTab === 'notes'
                ? 'Schedule & Focus · Priority Notes'
                : activeTab === 'performance'
                  ? 'My Channel Performance'
                  : activeTab === 'vault' || activeTab === 'library'
                    ? 'Saved Vault & Hooks'
                    : activeTab === 'profile'
                      ? 'Profile & Brand DNA'
                      : activeTab === 'system-status'
                        ? 'System Status'
                        : activeTab === 'studio'
                          ? studioViewMode === 'pipeline'
                            ? 'Script Studio · Pipeline'
                            : studioMobileScreen === 'editor'
                              ? 'Script Studio · Editor'
                              : 'Script Studio · Overview'
                          : activeTab === 'carousels'
                            ? carouselWorkspaceMode === 'photo-designer'
                              ? 'Carousel Studio · Photo Designer'
                              : 'Carousel Studio · Deck Builder'
                            : activeTab === 'brainstorm'
                              ? 'Brainstorm · Idea Engine'
                              : activeTab === 'analyzer'
                                ? analyzerMode === 'script-learning'
                                  ? 'Script Analyzer · Learnings'
                                  : 'Video Analyzer · Breakdown'
                                : activeTab === 'storyboard'
                                  ? 'Storyboard · Shot Planner'
                                  : activeTab === 'sound'
                                    ? 'Sound Lab · Audio & SFX'
                                    : String(activeTab).toUpperCase();
    const activeViewKey = resolveCanonicalActiveViewKey({
      activeSection,
      activeSubTabs,
      activeTab,
      discoverTrackedMode,
      pipelineMode,
      isTeleprompterActive: Boolean(filmingScriptId),
    });
    const resolvedAgentUid = syncedUid || googleUser?.uid || 'guest';
    const resolvedAgentProfileId = activeCreatorProfileRecord?.id || 'default';
    const canonicalWorkspaceSnapshot = buildCanonicalWorkspaceSnapshot({
      userId: resolvedAgentUid,
      profileId: resolvedAgentProfileId,
      ideaNotes,
      savedScripts,
      activeScriptId,
      calendarTasks,
      personalization: activePersonalization,
      creatorMemory,
    });
    const copilotWorkspaceSnapshotData = {
      savedScripts,
      carouselDecks,
      boards: aiBoards,
      igPulseSnapshot: igPulseState?.latestSnapshot || null,
      canonicalWorkspaceSnapshot,
    };
    return (
      <AiBoardCopilotDrawer
        key={`agent-${variant}-${resolvedAgentUid}-${resolvedAgentProfileId}-${workspaceSessionEpoch}`}
        variant={variant}
        isOpen={variant === 'embedded' ? true : mrCopilotOpen}
        onOpen={() => setMrCopilotOpen(true)}
        hideFloatingTrigger
        activeBrand={resolvedActiveBrand}
        activeProfileId={resolvedAgentProfileId}
        activeProfileName={
          activeCreatorProfileRecord?.name ||
          creatorProfile?.brandIdentity?.brandName ||
          resolvedActiveBrand?.name ||
          'Creator Studio'
        }
        onApplyBrainPreferencesUpdate={handleApplyBrainPreferencesUpdate}
        creatorProfile={creatorProfile}
        creatorMemory={creatorMemory}
        onUpdateCreatorMemory={handleUpdateCreatorMemory}
        cameraGear={productionSettings.cameraGear}
        userId={resolvedAgentUid}
        activeViewContext={copilotActiveViewContext}
        canonicalWorkspaceSnapshot={canonicalWorkspaceSnapshot}
        workspaceSnapshotData={copilotWorkspaceSnapshotData}
        activePersonalization={activePersonalization}
        brands={aiBoardBrands}
        onSelectBrand={setActiveAiBrandId}
        reasoningLevel={reasoningLevel}
        onChangeReasoningLevel={handleChangeReasoningLevel}
        advancedMode={advancedMode}
        activeProjectContext={buildActiveProjectCopilotContext({
          activeTab,
          activeScript,
          activeCarousel:
            carouselDecks.find((d) => d.id === activeCarouselDeckId) || carouselDecks[0] || null,
          activeNote: ideaNotes.find((n) => n.status !== 'implemented') || ideaNotes[0] || null,
        })}
        pendingModeRequest={copilotPendingMode}
        onConsumePendingModeRequest={() => setCopilotPendingMode(null)}
        activeViewLabel={activeViewLabel}
        activeViewKey={activeViewKey}
        selectedContext={copilotContext}
        onClearSelectedContext={() => setCopilotContext(null)}
        selectedBoardCards={selectedBoardCards}
        allBoardCards={allBoardCards}
        recentActions={copilotRecentActions}
        workspaceSummary={fullWorkspaceSummary}
        workspaceMentionCatalog={copilotMentionCatalog}
        localSearchAssets={localWorkspaceSearchAssets}
        customSkills={aiCustomSkills}
        activeSkillId={activeAiSkillId}
        onSelectSkill={setActiveAiSkillId}
        onOpenSkillTrainer={() => setSkillTrainerOpen(true)}
        onClose={() => {
          if (variant === 'embedded') {
            setStudioDesktopAgentOpen(false);
          } else {
            setMrCopilotOpen(false);
          }
        }}
        onSendVideoToInspiration={handleSendCopilotVideoToInspiration}
        onSaveToVault={handleAddAiVaultItem}
        onDropReplyToBoard={handleDropCopilotReplyToBoard}
        onCreateIdeaNoteFromCopilot={(title, content) =>
          handleCreateIdeaNote({
            title,
            content,
            category: 'film-idea',
            priority: 'important',
            remindAt: null,
            pinned: true,
          })
        }
        onCreateScriptFromCopilot={handleCreateScriptFromAiBoard}
        onCreateCarouselFromCopilot={handleCreateCarouselFromAiBoard}
        onCreateStudioPostFromCopilot={(title, content) =>
          handleSaveStudioPost({
            id: `studio-cpbtn-${Date.now()}`,
            brandId: activeAiBrandId || DEFAULT_OTTERCREW_BRAND_ID,
            boardId: activeAiBoardId,
            title,
            postText: content,
            status: 'draft',
            targetChannels: ['instagram'],
            createdAt: new Date().toISOString(),
            updatedAt: new Date().toISOString(),
          })
        }
        onExecuteWorkspaceActions={handleExecuteCopilotActions}
        onApplyAgentMutations={handleApplyCopilotAgentMutations}
        onUndoAgentEdit={handleUndoCopilotAgentEdit}
        onNavigateAssetLink={handleNavigateCopilotAssetLink}
        onOpenActionReceipt={handleOpenActionReceipt}
        onConfirmPendingDestructiveAction={handleConfirmCopilotDestructiveAction}
        onTriggerNextMoveChip={handleTriggerNextMoveChip}
        customPrompts={sharedCustomPrompts}
        onSaveCustomPrompt={handleSaveSharedCustomPrompt}
        onDeleteCustomPrompt={handleDeleteSharedCustomPrompt}
        inspirationStatus={studioInspirationStatus}
        onRetryInspirationAnalysis={handleRetryInspirationAnalysis}
        pendingAssistantStarter={pendingAgentStarter}
        onConsumePendingAssistantStarter={() => setPendingAgentStarter(null)}
        creatorNervousSystemPrompt={creatorNervousSystemPrompt}
        referenceFormatFidelityPrompt={activeReferenceFormatFidelityPrompt}
        missingBusinessFields={creatorNervousSystemCtx.missingBusinessFields}
        onSaveChatDetailsToCreatorDna={handleSaveChatDetailsToCreatorDna}
      />
    );
  };

  return (
    <MotionConfig reducedMotion="user">
    <BillingWalletProvider userId={googleUser?.uid ?? null}>
    <OverlayProvider
      activeRouteKey={`${activeSection}:${activeSubTabs[activeSection]}:${aiBoardSection}:${studioViewMode}:${studioMobileScreen}:${carouselWorkspaceMode}:${analyzerMode}`}
    >
      <>
      <WorkspaceShell
        key={googleUser?.uid ?? (isGuestActive ? 'guest' : 'preview')}
        activeSection={activeSection}
        activeSubTabs={activeSubTabs}
        onSelectSection={handleSelectWorkspaceSection}
        onSelectSubTab={handleSelectWorkspaceSubTab}
        onOpenPlanUsage={() => navigateWorkspace('dna', 'usage')}
        onSelectDockItem={handleSelectFloatingDockItem}
        onSelectHubTool={handleSelectHubTool}
        onBrandLogoClick={handleBrandLogoClick}
        onRequestFreshRadarReset={triggerFreshRadarReset}
        discoverTrackedMode={discoverTrackedMode}
        discoverSoundsMode={discoverSoundsMode}
        studioScriptsMode={studioScriptsMode}
        pipelineMode={pipelineMode}
        isAdmin={isAdmin}
        advancedMode={advancedMode}
        onToggleAdvancedMode={handleToggleAdvancedMode}
        onOpenQuickNote={() => setQuickNoteOpen(true)}
        onOpenQuickIgStories={() => setQuickIgStoriesOpen(true)}
        onOpenImageNoteCapture={() => {
          setImageNoteInitialTarget(null);
          setImageNoteModalOpen(true);
        }}
        onOpenGuidedScript={() =>
          setScriptBriefModalState({
            isOpen: true,
            mode: 'from_scratch',
            referenceReel: null,
            sourceReelItem: null,
          })
        }
        onOpenVideoEditor={() => handleOpenVideoEditor(null)}
        onCreateNewBoard={() => {
          handleCreateBlankStrategyBoard();
          navigateWorkspace('studio', 'ai-agent');
        }}
        onToggleAiAgent={() => {
          if (isStudioAiAgent) {
            const isDesktop = typeof window === 'undefined' ? true : window.innerWidth >= 768;
            setMrCopilotOpen(false);
            if (isDesktop) {
              setStudioDesktopAgentOpen((open) => {
                const nextOpen = !open;
                if (nextOpen && typeof window !== 'undefined') {
                  window.requestAnimationFrame(() => {
                    const el = document.querySelector<HTMLTextAreaElement>(
                      '[data-testid="studio-embedded-ai-agent-pane"] textarea'
                    );
                    el?.focus();
                  });
                }
                return nextOpen;
              });
            } else {
              setAiBoardSection('canvas');
              setBoardMobileTabRequest({ tab: 'chat', id: Date.now() });
            }
          } else {
            setMrCopilotOpen((o) => !o);
          }
        }}
        onOpenQuickJump={() => setQuickJumpOpen(true)}
        aiAgentOpen={isStudioAiAgent ? studioDesktopAgentOpen : mrCopilotOpen}
        hideAiAgentTrigger={isStudioAiAgent}
        hideMobileBottomNav={
          activeSection === 'studio' &&
          activeSubTabs.studio === 'scripts' &&
          studioScriptsMode === 'storyboard'
        }
        fullViewportContent={isFullViewportStudio}
        fullBleedDesktopCanvas={isFullBleedDesktopCanvas}
        resetHeaderKey={`${aiBoardSection}:${studioViewMode}:${studioMobileScreen}:${carouselWorkspaceMode}:${analyzerMode}:${discoverSoundsMode}:${discoverTrackedMode}:${pipelineMode}`}
        creatorHandle={creatorProfile?.instagramHandle || igPulseState.instagramUrlOrHandle || null}
        creatorDisplayName={googleUser?.displayName || googleUser?.email || null}
        userEmail={googleUser?.email || null}
        isGuestSession={isGuestActive}
        scriptsCount={savedScripts.filter((s) => !s.archived).length}
        guestRemainingMs={guestRemainingMs}
        cloudSynced={Boolean(syncedUid)}
        pendingCloudSyncCount={pendingCloudSyncCount}
        onRetryCloudSync={handleRetryCloudSync}
        onSignIn={() => handleGoogleSignIn(false)}
        onSignOut={handleGoogleSignOut}
        onExitGuest={() => handleExitGuestMode('manual')}
        onOpenSettings={() => setSettingsModalOpen(true)}
        dueReminderCount={dueReminderNotes.length}
        mobileSheetDismissNonce={mobileSheetDismissNonce}
        onActiveMobileSheetChange={setActiveMobileShellSheet}
        reminderSlot={
          dueReminderNotes.length > 0 ? (
            <ReminderBanner
              dueNotes={dueReminderNotes}
              onSendToBrainstorm={handleSendNoteToBrainstorm}
              onSendToCarousel={handleSendNoteToCarousel}
              onSnooze={(noteId, preset) => handleSnoozeIdeaNote(noteId, preset)}
              onMarkImplemented={(noteId) =>
                handleUpdateIdeaNote(noteId, { status: 'implemented', remindAt: null })
              }
              onOpenNotes={() => navigateWorkspace('vault', 'quick-notes')}
            />
          ) : null
        }
        {...(() => {
          const sharedHelperProps: PersonalHelperPillProps = {
            brief: personalHelperBrief,
            dueNotes: dueReminderNotes,
            directorGuidance: directorGuidancePlan,
            onExecuteDirectorMove: handleExecuteDirectorMove,
            onDiscussDirectorMove: handleDiscussDirectorMove,
            onSnoozeDirectorMove: handleSnoozeDirectorMove,
            onDismissDirectorMove: handleDismissDirectorMove,
            onDiscussMetricMismatch: handleDiscussMetricMismatch,
            onDirectorMovesViewed: handleDirectorMovesViewed,
            onOpenExplore: () => navigateWorkspace('discover', 'videoradar'),
            onOpenCreate: () => handleOpenFullBriefForReel(null),
            onRenameHelper: handleUpdatePersonalHelperName,
            onAskHelper: handleAskPersonalHelper,
            onTriggerMove: handlePersonalHelperMove,
            onToggleCalendarTask: (taskId, completed) =>
              handleUpdateCalendarTask(taskId, { completed }),
            onMoveTaskToToday: (taskId, todayKey) =>
              handleUpdateCalendarTask(taskId, { dateKey: todayKey }),
            onMarkReminderDone: (noteId) =>
              handleUpdateIdeaNote(noteId, { status: 'implemented', remindAt: null }),
            onSnoozeReminder: (noteId, preset) => handleSnoozeIdeaNote(noteId, preset),
            onSendReminderToBrainstorm: handleSendNoteToBrainstorm,
            onSendReminderToCarousel: handleSendNoteToCarousel,
            onOpenNotes: () => navigateWorkspace('vault', 'quick-notes'),
            onOpenQuickNote: () => setQuickNoteOpen(true),
            onOpenCalendarDate: (dateKey) => {
              handleOpenCalendarDate(dateKey);
              navigateWorkspace('pipeline', 'board', { pipelineMode: 'timeline' });
            },
          };
          return {
            desktopHelperSlot: <PersonalHelperPill {...sharedHelperProps} />,
            mobileHelperProps: sharedHelperProps,
          };
        })()}
        banners={workspaceBanners}
        onStartProductTour={() => setProductTourOpen(true)}
        videoRadarSlot={
          <>
            {!shouldShowFirstWinActivationBanner({
              totalGeneratedScriptsCount: savedScripts.length,
              dismissed: firstWinBannerDismissed,
            }) && discoverTopStrip}
            <div className="max-w-[1440px] w-full mx-auto px-3 sm:px-6 lg:px-8 py-1.5 md:py-3">
              <Suspense fallback={<LazyViewFallback />}>
                <ReelsResearchFeedView
                  initialMode="feed"
                  enableMobileCardSnap
                  isActiveTab={isVideoRadarActive}
                  freshResetNonce={radarFreshResetNonce}
                  isAiDrawerOpen={mrCopilotOpen}
                  defaultNicheLabel={defaultNicheLabel}
                  userId={syncedUid || googleUser?.uid || 'local-user'}
                  activeProfileId={activeCreatorProfileRecord?.id || 'default'}
                  activeProfileHandle={activeCreatorProfileRecord?.instagramHandle}
                  activeProfileRadar={activeCreatorProfileRecord?.radarProfile}
                  secondaryNiches={activeRadarSecondaryNiches}
                  targetAudience={activeRadarTargetAudience}
                  nicheSignature={activeRadarNicheSignature}
                  contentOutputLanguage={activeRadarLanguage}
                  creatorPersona={activeRadarCreatorPersona}
                  gearFormat={activeRadarGearFormat}
                  activeCreatorDna={activeRadarCreatorDna}
                  initialTunedEnabled={activeRadarTunedEnabled}
                  onToggleRadarTuned={handleToggleRadarTuned}
                  onChangeCreatorPersona={handleChangeRadarCreatorPersona}
                  initialReelShortcode={focusedRadarReelShortcode}
                  onConsumeInitialReelShortcode={() => setFocusedRadarReelShortcode(null)}
                  initialSearchQuery={focusedRadarSearchQuery}
                  onConsumeInitialSearchQuery={() => setFocusedRadarSearchQuery(null)}
                  initialFormatFilter={focusedRadarFormatFilter}
                  onConsumeInitialFormatFilter={() => setFocusedRadarFormatFilter(null)}
                  showFirstWinActivationBanner={shouldShowFirstWinActivationBanner({
                    totalGeneratedScriptsCount: savedScripts.length,
                    dismissed: firstWinBannerDismissed,
                  })}
                  onDismissFirstWinActivationBanner={() => {
                    dismissFirstWinActivationBanner();
                    setFirstWinBannerDismissed(true);
                  }}
                  onStartBlankInStudio={() => {
                    setStudioNewProjectNonce((n) => n + 1);
                    navigateTab('studio');
                  }}
                  onDissectReelIntoScript={handleDissectGlobalReelIntoScript}
                  onSendReelToVideoAnalyzer={handleSendReelToVideoAnalyzer}
                  onSendReelToBoardAgent={handleSendReelToBoardAgent}
                  onAddReelToBoard={handleAddReelToBoard}
                  onAdaptInStudio={handleAdaptReelInStudio}
                />
              </Suspense>
            </div>
          </>
        }
      >
        <Suspense fallback={<LazyViewFallback />}>
        {/* ============================================================
            01 DISCOVER · SOUNDS LIBRARY & SOUND LAB
            ============================================================ */}
        {activeSection === 'discover' && activeSubTabs.discover === 'sounds' && (
          <div key={`discover-sounds-${discoverSoundsMode}`} className="animate-view-enter">
            {discoverTopStrip}
            <div
              data-testid="sounds-subnav-bar"
              className="max-w-[1440px] w-full mx-auto px-4 sm:px-6 lg:px-8 pt-3"
            >
              <div
                role="tablist"
                aria-label={appT('workspace:appShell.soundsTools')}
                className="inline-flex items-center p-1 rounded-xl bg-[#111419] border border-white/[0.08] gap-1 max-w-full overflow-x-auto scrollbar-none"
              >
                {(
                  [
                    { id: 'library', label: appT('explore:soundsSubnav.library') },
                    { id: 'sfx-vault', label: appT('explore:soundsSubnav.sfxVault') },
                    { id: 'sound-lab', label: appT('explore:soundsSubnav.soundLab') },
                  ] as const
                ).map((tab) => {
                  const isActive = discoverSoundsMode === tab.id;
                  return (
                    <button
                      key={tab.id}
                      type="button"
                      role="tab"
                      aria-selected={isActive}
                      data-testid={`sounds-subnav-${tab.id}`}
                      onClick={() => setDiscoverSoundsMode(tab.id)}
                      className={`min-h-[34px] px-3.5 py-1.5 rounded-lg text-xs font-semibold transition-colors cursor-pointer whitespace-nowrap ${
                        isActive
                          ? 'bg-[#38bdf8] text-[#0B0D10]'
                          : 'text-[#A1A1AA] hover:text-[#F8FAFC]'
                      }`}
                    >
                      {tab.label}
                    </button>
                  );
                })}
              </div>
            </div>
            {discoverSoundsMode === 'library' ? (
              <SoundsLibraryView
                mode="library"
                creatorProfile={creatorProfile}
                onSelectReel={(reel) => setPlayingJumpReel(reel)}
                onAdaptSoundInStudio={handleAdaptSoundInStudio}
                preferredAudioFormat={activePersonalization.gearFormat.defaultAudioFormat}
              />
            ) : discoverSoundsMode === 'sfx-vault' ? (
              <SfxVaultView
                onBackToSoundsLibrary={() => setDiscoverSoundsMode('library')}
              />
            ) : (
              <SoundLabView
                savedScripts={savedScripts}
                tracks={musicTracks}
                onTrackGenerated={handleTrackGenerated}
                preferredAudioFormat={activePersonalization.gearFormat.defaultAudioFormat}
              />
            )}
          </div>
        )}

        {/* ============================================================
            01 DISCOVER · SAVED REELS (Explore -> Saved)
            ============================================================ */}
        {activeSection === 'discover' && activeSubTabs.discover === 'saved' && (
          <div key="discover-saved-reels" data-tour="reference-vault" className="animate-view-enter">
            {discoverTopStrip}
            {renderSavedVaultView('reels')}
          </div>
        )}

        {/* ============================================================
            01 DISCOVER · TRACKED CHANNELS (+ MY CHANNEL PULSE)
            ============================================================ */}
        {activeSection === 'discover' && activeSubTabs.discover === 'tracked' && (
          <div key={`discover-tracked-${discoverTrackedMode}`} className="animate-view-enter">
            {discoverTopStrip}
            <div
              className={`${
                discoverTrackedMode === 'my-channel'
                  ? 'max-w-6xl w-full mx-auto px-4 sm:px-6 pt-4 md:hidden'
                  : 'max-w-[1440px] w-full mx-auto px-4 sm:px-6 lg:px-8 pt-4'
              } flex items-center gap-1.5 overflow-x-auto scrollbar-none`}
            >
              <button
                type="button"
                onClick={() => setDiscoverTrackedMode('creators')}
                className={`min-h-[44px] sm:min-h-[36px] px-3 py-1.5 rounded-lg border text-xs font-medium whitespace-nowrap shrink-0 cursor-pointer transition-colors ${
                  discoverTrackedMode === 'creators'
                    ? 'bg-[#38bdf8]/12 border-[#38bdf8]/45 text-[#38bdf8] font-semibold'
                    : 'bg-[#111215] border-white/[0.09] text-[#8a8f98] hover:text-[#f7f8f8]'
                }`}
              >{appT('workspace:appShell.trackedChannels')}</button>
              <button
                type="button"
                onClick={() => setDiscoverTrackedMode('my-channel')}
                className={`min-h-[44px] sm:min-h-[36px] px-3 py-1.5 rounded-lg border text-xs font-medium whitespace-nowrap shrink-0 cursor-pointer transition-colors ${
                  discoverTrackedMode === 'my-channel'
                    ? 'bg-[#38bdf8]/12 border-[#38bdf8]/45 text-[#38bdf8] font-semibold'
                    : 'bg-[#111215] border-white/[0.09] text-[#8a8f98] hover:text-[#f7f8f8]'
                }`}
              >{appT('workspace:appShell.myChannelPulse')}</button>
            </div>

            {discoverTrackedMode === 'creators' ? (
              <TrackedChannelsIntelligenceView
                onAdaptInStudio={handleAdaptReelInStudio}
                userPulseReels={(igPulseState.latestSnapshot?.recentPosts || []).map((p) => ({
                  caption: p.caption,
                  title: p.customTitle || p.aiTopicTitle || p.caption,
                  hook: p.attachedHookSummary,
                  views: p.viewCount,
                }))}
              />
            ) : (
              <ChannelPerformanceView
                igPulseState={igPulseState}
                isSyncingIgPulse={isSyncingIgPulse}
                igPulseError={igPulseError}
                isAiDrawerOpen={mrCopilotOpen}
                connectedIgHandle={
                  creatorProfile?.instagramHandle || igPulseState.instagramUrlOrHandle || null
                }
                vaultScripts={savedScripts}
                savedAnalyses={savedAnalyses}
                ultraEcoMode={ultraEcoMode}
                onChangeIgPulseUrl={handleChangeIgPulseUrl}
                onToggleIgPulseAutoSync={handleToggleIgPulseAutoSync}
                onChangeIgPulseTimelineWindow={handleChangeIgPulseTimelineWindow}
                onSyncIgPulseNow={handleSyncInstagramPulse}
                onScheduleIgPulseReminder={handleScheduleIgPulseReminder}
                onScheduleAllIgPulseReminders={handleScheduleAllIgPulseReminders}
                onDropIgPulseSuggestion={handleDropIgPulseSuggestion}
                onDropAllIgPulseSuggestions={handleDropAllIgPulseSuggestions}
                onUpdateIgPostVerifiedViews={handleUpdateIgPostVerifiedViews}
                onApplyBulkVerifiedViews={handleApplyBulkVerifiedIgViews}
                onOpenStrategyBoard={() => navigateTab('aiboard')}
                onOpenProfileSettings={() => navigateTab('profile')}
                onTriggerPulseOutlierAction={handleTriggerNextMoveChip}
                onAttachReelContextAndDissect={handleAttachReelContextAndDissect}
                onDissectReelIntoScript={handleDissectGlobalReelIntoScript}
                onSendReelToVideoAnalyzer={handleSendReelToVideoAnalyzer}
                onSendReelToBoardAgent={handleSendReelToBoardAgent}
                onAdaptInStudio={handleAdaptReelInStudio}
              />
            )}
          </div>
        )}

        {/* ============================================================
            02 VAULT / LIBRARY · PROJECTS HISTORY (FIRST SUB-TAB)
            ============================================================ */}
        {activeSection === 'vault' && activeSubTabs.vault === 'projects' && (
          <div key="vault-projects-history" className="animate-view-enter">
            <LibraryProjectsHistoryView
              scripts={savedScripts}
              onOpenProject={(scriptId) => {
                handleSelectScript(scriptId, true);
                setShowCreateLaunchpad(false);
                setStudioScriptsMode('scripts');
                navigateWorkspace('studio', 'scripts', {
                  studioScriptsMode: 'scripts',
                  studioViewMode: 'editor',
                  studioMobileScreen: 'editor',
                });
              }}
              onCreateNewProject={() => {
                setShowCreateLaunchpad(true);
                navigateWorkspace('studio', 'scripts', { studioScriptsMode: 'scripts' });
              }}
              onToggleArchiveProject={handleToggleArchiveScript}
              onDeleteProject={handleDeleteScript}
            />
          </div>
        )}

        {/* ============================================================
            02 VAULT · SAVED REELS (legacy deep-link preserved)
            ============================================================ */}
        {activeSection === 'vault' && activeSubTabs.vault === 'saved-reels' && (
          <div key="vault-saved-reels" data-tour="reference-vault" className="animate-view-enter">
            {renderSavedVaultView('reels')}
          </div>
        )}

        {/* ============================================================
            02 VAULT · BLUEPRINTS (+ HOOK BANK, VIDEO ANALYZER, DM INBOX, DOCS)
            ============================================================ */}
        {activeSection === 'vault' && activeSubTabs.vault === 'blueprints' && (
          <div
            key="vault-blueprints"
            data-tour="reference-vault"
            className={
              vaultBlueprintsMode === 'analyzer' && analyzerMode === 'video'
                ? 'flex-1 min-h-0 flex flex-col overflow-hidden'
                : ''
            }
          >
            <VaultSubnavBar
              activeMode={vaultBlueprintsMode}
              tabs={[
                { id: 'blueprints', label: appT('explore:vaultSubnav.referenceBlueprintsCount', { count: effectiveVaultScripts.length }) },
                { id: 'hooks', label: appT('explore:vaultSubnav.hookBankCount') },
                { id: 'docs', label: 'Google Docs' },
              ]}
              onSelectMode={handleSelectVaultBlueprintsMode}
              categoryFilter={vaultCategoryFilter}
              categoryOptions={vaultCategoryOptions}
              onChangeCategoryFilter={setVaultCategoryFilter}
            />

            {vaultBlueprintsMode === 'analyzer' ? (
              <div
                key="vault-blueprints-content-analyzer"
                className={
                  analyzerMode === 'video'
                    ? 'flex-1 min-h-0 flex flex-col overflow-hidden animate-view-enter'
                    : 'animate-view-enter'
                }
              >
                <VideoAnalyzerView
                  selectedFile={analyzerFile}
                  previewUrl={analyzerPreviewUrl}
                  linkMetadata={analyzerLinkMeta}
                  videoMetadata={analyzerVideoMeta}
                  highDetail={analyzerHighDetail}
                  onHighDetailChange={setAnalyzerHighDetail}
                  brandNotes={analyzerBrandNotes}
                  targetSeconds={analyzerTargetSeconds}
                  jobState={analyzerJob}
                  analysis={analyzerResult}
                  savedAnalyses={savedAnalyses}
                  onSelectSavedAnalysis={(item) => setAnalyzerResult(item)}
                  onDeleteSavedAnalysis={handleDeleteSavedAnalysis}
                  onLoadDemoSample={handleLoadAnalyzerDemoSample}
                  error={analyzerError}
                  onFilePicked={(file) => {
                    setAnalyzerLinkMeta(null);
                    handleAnalyzerFilePicked(file);
                  }}
                  onClearFile={handleAnalyzerClearFile}
                  onBrandNotesChange={setAnalyzerBrandNotes}
                  onTargetSecondsChange={setAnalyzerTargetSeconds}
                  onStartAnalysis={handleStartVideoAnalysis}
                  onAnalyzeFromLink={handleAnalyzeVideoFromLink}
                  onDraftFromIdea={handleDraftScriptFromAnalyzer}
                  onSendIdeaToBrainstorm={(idea, targetSec) =>
                    handleSendTextToBrainstorm(
                      `${idea.title} — ${idea.subtitle}\nOpening Hook: ${idea.contrarianAngle}\nVisual Proof: ${idea.visualHookConcept}\nCore Insight: ${idea.secretSauceTwist}`,
                      targetSec
                    )
                  }
                  draftingIdeaId={draftingIdeaId}
                  scripts={savedScripts}
                  scriptLearnings={scriptLearnings}
                  isAnalyzingScriptPerformance={isAnalyzingScriptPerformance}
                  scriptAnalysisError={scriptAnalysisError}
                  ultraEcoMode={ultraEcoMode}
                  onAnalyzeScriptPerformance={handleAnalyzeScriptPerformance}
                  onToggleScriptLearningActive={handleToggleScriptLearningActive}
                  onDeleteScriptLearning={handleDeleteScriptLearning}
                  analyzerMode={analyzerMode}
                  onChangeAnalyzerMode={setAnalyzerMode}
                  onClonePacingToStoryboard={handleClonePacingToStoryboard}
                  onClonePacingToScript={handleClonePacingToScript}
                  aiBoards={aiBoards
                    .filter((b) => !b.deletedAt && !b.archived)
                    .map((b) => ({
                      id: b.id,
                      title: b.title,
                      groups: b.groups.map((g) => ({ id: g.id, title: g.title })),
                    }))}
                  activeAiBoardId={activeAiBoardId}
                  onTransferToBoard={handleTransferAnalyzerToBoard}
                  onTransferToNotes={handleTransferAnalyzerToNotes}
                  onTransferToCopilot={handleTransferAnalyzerToCopilot}
                  onUpdateAnalysis={handleUpdateAnalyzerResult}
                  onImportBlueprintToBoard={handleImportBlueprintToBoard}
                  onSendBlueprintToFilmingMode={(analysis, orderMode) => {
                    setFilmingScriptId(null);
                    setFilmingBlueprintOrderMode(orderMode);
                    setFilmingVisualBlueprint(normalizeVisualBlueprintResult(analysis));
                  }}
                  creatorCameraGear={productionSettings.cameraGear}
                  editingSoftware={activePersonalization.gearFormat.editingSoftware}
                  onTriggerBlueprintNextMoveChip={handleTriggerNextMoveChip}
                />
              </div>
            ) : (
              <div
                key={`vault-blueprints-content-${vaultBlueprintsMode}`}
                className="animate-view-enter"
              >
                {renderSavedVaultView(vaultBlueprintsMode)}
              </div>
            )}
          </div>
        )}

        {/* ============================================================
            STANDALONE DESKTOP · DM INBOX
            ============================================================ */}
        {activeSection === 'dm-inbox' && (
          <main
            key="standalone-dm-inbox"
            aria-label={appT('workspace:appShell.instagramDmInbox')}
            className="animate-view-enter"
          >
            {renderSavedVaultView('dm-inbox')}
          </main>
        )}

        {/* ============================================================
            STANDALONE DESKTOP · VIDEO ANALYZER
            ============================================================ */}
        {activeSection === 'video-analyzer' && (
          <div
            key="standalone-video-analyzer"
            className={`animate-view-enter ${
              analyzerMode === 'video'
                ? 'flex-1 min-h-0 flex flex-col overflow-hidden'
                : ''
            }`}
          >
            <VideoAnalyzerView
              selectedFile={analyzerFile}
              previewUrl={analyzerPreviewUrl}
              linkMetadata={analyzerLinkMeta}
              videoMetadata={analyzerVideoMeta}
              highDetail={analyzerHighDetail}
              onHighDetailChange={setAnalyzerHighDetail}
              brandNotes={analyzerBrandNotes}
              targetSeconds={analyzerTargetSeconds}
              jobState={analyzerJob}
              analysis={analyzerResult}
              savedAnalyses={savedAnalyses}
              onSelectSavedAnalysis={(item) => setAnalyzerResult(item)}
              onDeleteSavedAnalysis={handleDeleteSavedAnalysis}
              onLoadDemoSample={handleLoadAnalyzerDemoSample}
              error={analyzerError}
              onFilePicked={(file) => {
                setAnalyzerLinkMeta(null);
                handleAnalyzerFilePicked(file);
              }}
              onClearFile={handleAnalyzerClearFile}
              onBrandNotesChange={setAnalyzerBrandNotes}
              onTargetSecondsChange={setAnalyzerTargetSeconds}
              onStartAnalysis={handleStartVideoAnalysis}
              onAnalyzeFromLink={handleAnalyzeVideoFromLink}
              onDraftFromIdea={handleDraftScriptFromAnalyzer}
              onSendIdeaToBrainstorm={(idea, targetSec) =>
                handleSendTextToBrainstorm(
                  `${idea.title} — ${idea.subtitle}\nOpening Hook: ${idea.contrarianAngle}\nVisual Proof: ${idea.visualHookConcept}\nCore Insight: ${idea.secretSauceTwist}`,
                  targetSec
                )
              }
              draftingIdeaId={draftingIdeaId}
              scripts={savedScripts}
              scriptLearnings={scriptLearnings}
              isAnalyzingScriptPerformance={isAnalyzingScriptPerformance}
              scriptAnalysisError={scriptAnalysisError}
              ultraEcoMode={ultraEcoMode}
              onAnalyzeScriptPerformance={handleAnalyzeScriptPerformance}
              onToggleScriptLearningActive={handleToggleScriptLearningActive}
              onDeleteScriptLearning={handleDeleteScriptLearning}
              analyzerMode={analyzerMode}
              onChangeAnalyzerMode={setAnalyzerMode}
              onClonePacingToStoryboard={handleClonePacingToStoryboard}
              onClonePacingToScript={handleClonePacingToScript}
              aiBoards={aiBoards
                .filter((b) => !b.deletedAt && !b.archived)
                .map((b) => ({
                  id: b.id,
                  title: b.title,
                  groups: b.groups.map((g) => ({ id: g.id, title: g.title })),
                }))}
              activeAiBoardId={activeAiBoardId}
              onTransferToBoard={handleTransferAnalyzerToBoard}
              onTransferToNotes={handleTransferAnalyzerToNotes}
              onTransferToCopilot={handleTransferAnalyzerToCopilot}
              onUpdateAnalysis={handleUpdateAnalyzerResult}
              onImportBlueprintToBoard={handleImportBlueprintToBoard}
              onSendBlueprintToFilmingMode={(analysis, orderMode) => {
                setFilmingScriptId(null);
                setFilmingBlueprintOrderMode(orderMode);
                setFilmingVisualBlueprint(normalizeVisualBlueprintResult(analysis));
              }}
              creatorCameraGear={productionSettings.cameraGear}
              editingSoftware={activePersonalization.gearFormat.editingSoftware}
              onTriggerBlueprintNextMoveChip={handleTriggerNextMoveChip}
            />
          </div>
        )}

        {/* ============================================================
            02 VAULT · SAVED SOUNDS
            ============================================================ */}
        {activeSection === 'vault' && activeSubTabs.vault === 'saved-sounds' && (
          <div key="vault-saved-sounds" className="animate-view-enter">
            <SoundsLibraryView
              mode="saved"
              creatorProfile={creatorProfile}
              onOpenDiscoverSounds={() => handleSelectWorkspaceSubTab('discover', 'sounds')}
              onSelectReel={(reel) => setPlayingJumpReel(reel)}
              onAdaptSoundInStudio={handleAdaptSoundInStudio}
              preferredAudioFormat={activePersonalization.gearFormat.defaultAudioFormat}
            />
          </div>
        )}

        {/* ============================================================
            02 VAULT · QUICK NOTES
            ============================================================ */}
        {activeSection === 'vault' && activeSubTabs.vault === 'quick-notes' && (
          <div key="vault-quick-notes" className="animate-view-enter">
            <IdeaNotesView
              notes={ideaNotes}
              calendarTasks={calendarTasks}
              nowMs={reminderNowMs}
              activeCaptureDevice={activeCaptureDevice}
              deviceOverride={deviceOverride}
              onChangeDeviceOverride={setDeviceOverride}
              browserAlertsEnabled={browserAlertsEnabled}
              notificationPermission={notificationPermission}
              onToggleBrowserAlerts={handleToggleBrowserAlerts}
              creatorNiche={defaultNicheLabel}
              onOpenStudioSettings={() => setSettingsModalOpen(true)}
              onCreateNote={handleCreateIdeaNote}
              onUpdateNote={handleUpdateIdeaNote}
              onSnoozeNote={handleSnoozeIdeaNote}
              onDeleteNote={handleDeleteIdeaNote}
              onSendToBrainstorm={handleSendNoteToBrainstorm}
              onSendToCarousel={handleSendNoteToCarousel}
              onBuildInStudio={handleBuildNoteInStudio}
              onOpenQuickNoteModal={() => setQuickNoteOpen(true)}
              onOpenPhotoCapture={(files) => {
                setQuickNoteInitialFiles(files);
                setQuickNoteOpen(true);
              }}
              onAttachNoteToCalendar={handleAttachNoteToCalendar}
              onScheduleNoteSprint={(sprintTasks) => {
                for (const task of sprintTasks) {
                  handleCreateCalendarTask(task);
                }
              }}
              onOpenCalendarDate={(dateKey) => {
                handleOpenCalendarDate(dateKey);
                setPipelineMode('timeline');
                setPlanSubView('timeline');
                handleSelectWorkspaceSection('pipeline');
              }}
              focusedNoteId={focusedNoteId}
              onConsumeFocusedNoteId={() => setFocusedNoteId(null)}
            />
          </div>
        )}

        {/* ============================================================
            03 STUDIO · AI AGENT BOARD
            ============================================================ */}
        {activeSection === 'studio' && activeSubTabs.studio === 'ai-agent' && (
          <div
            key="studio-ai-agent"
            data-tour="strategy-board"
            className="animate-view-enter flex-1 min-h-0 flex flex-col overflow-hidden"
          >
            <AiBoardWorkspaceView
              brands={aiBoardBrands}
              activeBrandId={activeAiBrandId}
              boards={aiBoards}
              activeBoardId={activeAiBoardId}
              folders={aiBoardFolders}
              vaultItems={aiBoardVault}
              themeMode={aiBoardTheme}
              ultraEcoMode={ultraEcoMode}
              scripts={savedScripts}
              carouselDecks={carouselDecks}
              brainstormSessions={brainstormHistory}
              ideaNotes={ideaNotes}
              calendarTasks={calendarTasks}
              activeProfileId={activeCreatorProfileRecord?.id || 'profile-primary'}
              activeProfileName={
                activeCreatorProfileRecord?.name ||
                creatorProfile?.brandIdentity?.brandName ||
                'Creator Studio'
              }
              activePersonalization={activePersonalization}
              creatorMemory={creatorMemory}
              onApplyBrainPreferencesUpdate={handleApplyBrainPreferencesUpdate}
              onChangeThemeMode={setAiBoardTheme}
              onSelectBrand={setActiveAiBrandId}
              onSaveBrand={handleSaveAiBrand}
              onDeleteBrand={handleDeleteAiBrand}
              onSelectBoard={(id) => {
                setActiveAiBoardId(id);
                const bd = aiBoards.find((b) => b.id === id);
                if (bd) recordResumeActivity('aiboard', bd.title, 'Continue AI Agent Board', bd.id);
              }}
              onCreateBoard={handleCreateAiBoard}
              onUpdateBoard={handleUpdateAiBoard}
              onDeleteBoard={handleDeleteAiBoard}
              onCreateFolder={handleCreateAiBoardFolder}
              onRenameFolder={handleRenameAiBoardFolder}
              onDeleteFolder={handleDeleteAiBoardFolder}
              onAddVaultItem={handleAddAiVaultItem}
              onDeleteVaultItem={handleDeleteAiVaultItem}
              onSendToScriptStudio={handleCreateScriptFromAiBoard}
              onSelectedBoardNodeIdsChange={setSelectedBoardNodeIds}
              onSendToCarouselStudio={handleCreateCarouselFromAiBoard}
              onScheduleCalendarPost={handleScheduleCalendarFromAiBoard}
              onRescheduleCalendarTask={handleRescheduleCalendarTask}
              copilotOpen={isStudioAiAgent ? studioDesktopAgentOpen : mrCopilotOpen}
              onToggleCopilot={() => {
                if (isStudioAiAgent) {
                  const isDesktop = typeof window === 'undefined' ? true : window.innerWidth >= 768;
                  setMrCopilotOpen(false);
                  if (isDesktop) {
                    setStudioDesktopAgentOpen((open) => !open);
                  } else {
                    setBoardMobileTabRequest({ tab: 'chat', id: Date.now() });
                  }
                } else {
                  setMrCopilotOpen((o) => !o);
                }
              }}
              onSelectCopilotContext={handleSelectCopilotContext}
              onAskCopilotAboutBlueprint={handleAskCopilotAboutBlueprint}
              onActiveSectionChange={(secLabel) => {
                setAiBoardSectionLabel(secLabel);
                setCopilotRecentActions((prev) => [...prev.slice(-7), `Opened ${secLabel}`]);
              }}
              onOpenExistingScript={(scriptId) => {
                handleSelectScript(scriptId, true);
                navigateTab('studio', { studioScreen: 'editor' });
              }}
              onOpenExistingCarousel={(deckId) => {
                setActiveCarouselDeckId(deckId);
                navigateTab('carousels', { carouselMode: 'photo-designer' });
              }}
              customSkills={aiCustomSkills}
              activeSkillId={activeAiSkillId}
              onSelectSkill={setActiveAiSkillId}
              onOpenSkillTrainer={() => setSkillTrainerOpen(true)}
              igPulseState={igPulseState}
              isSyncingIgPulse={isSyncingIgPulse}
              igPulseError={igPulseError}
              onChangeIgPulseUrl={handleChangeIgPulseUrl}
              onToggleIgPulseAutoSync={handleToggleIgPulseAutoSync}
              onChangeIgPulseTimelineWindow={handleChangeIgPulseTimelineWindow}
              onSyncIgPulseNow={handleSyncInstagramPulse}
              onScheduleIgPulseReminder={handleScheduleIgPulseReminder}
              onScheduleAllIgPulseReminders={handleScheduleAllIgPulseReminders}
              onDropIgPulseSuggestion={handleDropIgPulseSuggestion}
              onDropAllIgPulseSuggestions={handleDropAllIgPulseSuggestions}
              onUpdateIgPostVerifiedViews={handleUpdateIgPostVerifiedViews}
              onApplyBulkVerifiedViews={handleApplyBulkVerifiedIgViews}
              savedAnalyses={savedAnalyses}
              onTriggerPulseOutlierAction={handleTriggerNextMoveChip}
              onDissectOutlierInsight={(insight) => {
                if (!insight.context.hasRichContext) {
                  setBoardPendingAttachInsight(insight);
                  return;
                }
                handleTriggerNextMoveChip(insight.chip);
              }}
              customPrompts={sharedCustomPrompts}
              onSaveCustomPrompt={handleSaveSharedCustomPrompt}
              onDeleteCustomPrompt={handleDeleteSharedCustomPrompt}
              externalPendingPrompt={aiBoardExternalPrompt}
              onConsumeExternalPendingPrompt={() => setAiBoardExternalPrompt(null)}
              activeSection={aiBoardSection}
              onChangeSection={setAiBoardSection}
              customTemplates={aiCustomTemplates}
              onSaveCustomTemplate={handleSaveCustomBoardTemplate}
              onDeleteCustomTemplate={handleDeleteCustomBoardTemplate}
              studioPosts={aiStudioPosts}
              onSaveStudioPost={handleSaveStudioPost}
              onUpdateStudioPostStatus={handleUpdateStudioPostStatus}
              onDeleteStudioPost={handleDeleteStudioPost}
              scoutedVideos={aiScoutedVideos}
              onChangeScoutedVideos={setAiScoutedVideos}
              onRequestBoardImport={setPendingBoardImport}
              externalFocusNodeRequest={boardFocusNodeRequest}
              cameraGear={productionSettings.cameraGear}
              onStartFilmingFromReadyPost={handleStartFilmingFromReadyPost}
              onDissectReelIntoScript={handleDissectGlobalReelIntoScript}
              onSendReelToVideoAnalyzer={handleSendReelToVideoAnalyzer}
              onSendReelToBoardAgent={handleSendReelToBoardAgent}
              externalMobileTabRequest={boardMobileTabRequest}
              onConsumeExternalMobileTabRequest={() => setBoardMobileTabRequest(null)}
              renderEmbeddedAgentChat={() => renderUnifiedAiAgent('embedded')}
              desktopAgentOpen={studioDesktopAgentOpen}
              onChangeDesktopAgentOpen={(next) => {
                setMrCopilotOpen(false);
                setStudioDesktopAgentOpen(next);
              }}
              userDisplayName={googleUser?.displayName || null}
              onOpenContentStudio={(seed) => {
                if (seed) setContentStudioRepurposeSeed(seed);
                setActiveSection('content-studio');
                setActiveTab('aiboard');
              }}
              onRetryInspirationAnalysis={handleRetryInspirationAnalysis}
            />
          </div>
        )}

        {/* ============================================================
            03 STUDIO · SCRIPT STUDIO (+ BRAINSTORM & STORYBOARD)
            ============================================================ */}
        {activeSection === 'studio' && activeSubTabs.studio === 'scripts' && (
          <div
            key={`studio-scripts-${studioScriptsMode}`}
            data-tour="script-studio"
            className={`animate-view-enter ${
              studioScriptsMode === 'storyboard'
                ? 'flex-1 min-h-0 flex flex-col overflow-hidden'
                : ''
            }`}
          >
            {studioScriptsMode === 'brainstorm' ? (
              <BrainstormView
                key={`brainstorm-${activeCreatorProfileRecord?.id || 'default'}-${workspaceSessionEpoch}`}
                userId={syncedUid || googleUser?.uid || 'local-user'}
                activeProfileId={activeCreatorProfileRecord?.id || 'default'}
                creatorProfile={creatorProfile}
                activeStyle={activeStyle}
                styleProfiles={styleProfiles}
                onSelectStyle={handleSelectStyleProfile}
                savedScripts={savedScripts}
                referenceScripts={effectiveVaultScripts}
                ideaNotes={ideaNotes}
                sceneLocations={sceneLocations}
                session={currentSession}
                onUpdateSession={handleUpdateSession}
                pastSessions={brainstormHistory}
                onLoadPastSession={(s) => setCurrentSession(s)}
                onResetSession={() =>
                  setCurrentSession(createInitialSession(activeCreatorProfileRecord?.niche || ''))
                }
                onDraftScriptFromIdea={handleDraftScriptFromIdea}
                onSaveNote={(payload) => handleCreateIdeaNote({ ...payload, remindAt: null })}
                onOpenScenesTab={() => navigateTab('aiboard')}
                draftingIdeaId={draftingIdeaId}
                ultraEcoMode={ultraEcoMode}
                seriesModeEnabled={productionSettings.seriesModeEnabled}
                performanceContext={performanceInsights.promptDigest}
                performanceWinsCount={performanceInsights.totalLogged}
                requestedToolTab={brainstormToolRequest}
                onOpenVisualStudio={handleOpenVisualStudio}
              />
            ) : studioScriptsMode === 'storyboard' ? (
              <div className="flex-1 min-h-0 flex flex-col overflow-hidden">
                {(() => {
                  const nonArchivedScripts = [...savedScripts]
                    .filter((s) => !s.archived)
                    .sort((a, b) =>
                      String(b.updatedAt || '').localeCompare(String(a.updatedAt || ''))
                    );
                  const activeBoard =
                    productionBoards.find((b) => b.id === activeBoardId) ||
                    productionBoards[0] ||
                    null;
                  const activeBoardLinkedId =
                    activeBoard?.linkedScriptId &&
                    nonArchivedScripts.some((s) => s.id === activeBoard.linkedScriptId)
                      ? activeBoard.linkedScriptId
                      : '';
                  const defaultPickerId =
                    activeBoardLinkedId ||
                    (activeScriptId &&
                      nonArchivedScripts.some((s) => s.id === activeScriptId) &&
                      activeScriptId) ||
                    nonArchivedScripts[0]?.id ||
                    '';
                  const effectivePickerId =
                    activeBoardLinkedId ||
                    (storyboardPickerScriptId &&
                      nonArchivedScripts.some((s) => s.id === storyboardPickerScriptId) &&
                      storyboardPickerScriptId) ||
                    defaultPickerId;
                  const pickedScript =
                    nonArchivedScripts.find((s) => s.id === effectivePickerId) || null;

                  return (
                    <>
                      {/* Mobile (< md) Sticky Storyboard Header: Back to Script + Script Source Picker */}
                      <div
                        data-testid="mobile-storyboard-script-bar"
                        className="md:hidden sticky top-0 z-20 flex items-center justify-between gap-2 px-3 py-2 bg-[#0B0D10]/96 border-b border-white/[0.08] shrink-0"
                      >
                        <button
                          type="button"
                          data-testid="mobile-storyboard-back-to-script-btn"
                          onClick={() => {
                            setStudioScriptsMode('scripts');
                            navigateWorkspace('studio', 'scripts', {
                              studioScriptsMode: 'scripts',
                            });
                          }}
                          className="min-h-[44px] px-3 rounded-xl bg-[#111419] border border-white/[0.1] hover:border-[#38bdf8]/45 text-xs font-semibold text-[#F8FAFC] inline-flex items-center gap-1.5 shrink-0 whitespace-nowrap cursor-pointer"
                        >
                          <ArrowLeft className="w-4 h-4 text-[#38bdf8] shrink-0" aria-hidden="true" />
                          <span>{appT('workspace:appShell.backToScript')}</span>
                        </button>
                        <button
                          type="button"
                          data-testid="mobile-storyboard-script-picker-btn"
                          aria-label={appT('workspace:appShell.chooseStoryboardScriptSource')}
                          aria-expanded={mobileStoryboardPickerOpen}
                          aria-haspopup="dialog"
                          onClick={() => setMobileStoryboardPickerOpen(true)}
                          className="flex-1 min-w-0 min-h-[44px] inline-flex items-center justify-between gap-2 px-3 rounded-xl bg-[#111419] border border-white/[0.1] text-left cursor-pointer"
                        >
                          <span className="inline-flex items-center gap-2 min-w-0">
                            <Clapperboard className="w-4 h-4 text-[#38bdf8] shrink-0" />
                            <span className="text-xs font-medium text-[#F8FAFC] truncate">{appT('workspace:appShell.storyboard')}{pickedScript?.title || appT('workspace:auto.selectScript')}
                            </span>
                          </span>
                          <ChevronDown className="w-4 h-4 text-[#94A3B8] shrink-0" />
                        </button>
                      </div>

                      <MobileSheet
                        open={mobileStoryboardPickerOpen}
                        onClose={() => setMobileStoryboardPickerOpen(false)}
                        overlayId="mobile-storyboard-script-sheet"
                        title={appT('workspace:appShell.storyboardScriptSource')}
                        subtitle={appT('workspace:auto.pickAScriptToGenerate')}
                        testId="mobile-storyboard-script-sheet"
                      >
                        <div className="space-y-3 pb-2">
                          {nonArchivedScripts.length > 0 ? (
                            <>
                              <div className="space-y-1.5 max-h-[44dvh] overflow-y-auto pr-0.5">
                                {nonArchivedScripts.map((scriptItem) => {
                                  const isSelected = scriptItem.id === effectivePickerId;
                                  return (
                                    <button
                                      key={scriptItem.id}
                                      type="button"
                                      data-testid={`mobile-storyboard-script-opt-${scriptItem.id}`}
                                      onClick={() => {
                                        setStoryboardPickerScriptId(scriptItem.id);
                                        handleOpenStoryboardForScript(scriptItem);
                                        setMobileStoryboardPickerOpen(false);
                                      }}
                                      className={`w-full min-h-[48px] px-3.5 py-2.5 rounded-xl border text-left flex items-center justify-between gap-3 cursor-pointer transition-colors ${
                                        isSelected
                                          ? 'bg-[#38bdf8]/15 border-[#38bdf8]/60 text-[#F8FAFC]'
                                          : 'bg-[#10141A] border-white/[0.08] text-[#D4D4D8]'
                                      }`}
                                    >
                                      <span className="min-w-0">
                                        <span className="block text-sm font-semibold truncate">
                                          {scriptItem.title || appT('workspace:director.untitledScript')}
                                        </span>
                                        <span className="block text-[11px] font-mono text-[#94A3B8] truncate">
                                          {scriptItem.category || appT('workspace:agent.mention.types.script')} · {scriptItem.targetLength || '30-45s'}
                                        </span>
                                      </span>
                                      {isSelected && (
                                        <span className="text-[10px] font-mono uppercase tracking-wider px-2 py-0.5 rounded bg-[#38bdf8]/20 text-[#7dd3fc] shrink-0">{appT('workspace:appShell.active')}</span>
                                      )}
                                    </button>
                                  );
                                })}
                              </div>

                              <div className="grid grid-cols-1 gap-2 pt-2 border-t border-white/[0.08]">
                                {pickedScript && (
                                  <button
                                    type="button"
                                    data-testid="mobile-storyboard-open-board-btn"
                                    onClick={() => {
                                      handleOpenStoryboardForScript(pickedScript);
                                      setMobileStoryboardPickerOpen(false);
                                    }}
                                    className="w-full min-h-[48px] px-4 rounded-xl bg-[#38bdf8] text-[#0B0E11] text-sm font-bold inline-flex items-center justify-center gap-2 cursor-pointer"
                                  >
                                    <Clapperboard className="w-4 h-4" />
                                    <span>{appT('workspace:appShell.openScriptBoard')}</span>
                                  </button>
                                )}
                                <button
                                  type="button"
                                  data-testid="mobile-storyboard-create-script-btn"
                                  onClick={() => {
                                    setMobileStoryboardPickerOpen(false);
                                    setStudioScriptsMode('scripts');
                                    handleSelectWorkspaceSubTab('studio', 'scripts');
                                  }}
                                  className="w-full min-h-[48px] px-4 rounded-xl bg-[#13181E] border border-white/[0.12] text-[#F3F5F7] text-sm font-semibold inline-flex items-center justify-center gap-2 cursor-pointer"
                                >
                                  <Plus className="w-4 h-4 text-[#38bdf8]" />
                                  <span>{appT('workspace:appShell.createScriptInStudio')}</span>
                                </button>
                              </div>
                            </>
                          ) : (
                            <div className="space-y-3 text-center py-4">
                              <p className="text-xs text-[#A1A1AA]">{appT('workspace:appShell.noScriptsDraftedYetCreate')}</p>
                              <button
                                type="button"
                                data-testid="mobile-storyboard-create-script-btn"
                                onClick={() => {
                                  setMobileStoryboardPickerOpen(false);
                                  setStudioScriptsMode('scripts');
                                  handleSelectWorkspaceSubTab('studio', 'scripts');
                                }}
                                className="w-full min-h-[48px] px-4 rounded-xl bg-[#38bdf8] text-[#0B0E11] text-sm font-bold inline-flex items-center justify-center gap-2 cursor-pointer"
                              >
                                <Plus className="w-4 h-4" />
                                <span>{appT('workspace:appShell.createScriptInStudio')}</span>
                              </button>
                            </div>
                          )}
                        </div>
                      </MobileSheet>

                      {/* Desktop (>= md) Storyboard Script Source Bar */}
                      <div
                        data-testid="desktop-storyboard-script-bar"
                        className="hidden md:flex items-center justify-between gap-3 max-w-6xl w-full mx-auto px-4 sm:px-6 py-2.5 shrink-0"
                      >
                        <div className="flex items-center gap-2.5 min-w-0 flex-1">
                          <span className="inline-flex items-center gap-1.5 text-xs font-mono uppercase tracking-[0.1em] text-sky-400 whitespace-nowrap shrink-0">
                            <Clapperboard className="w-3.5 h-3.5 shrink-0" />
                            <span>{appT('workspace:appShell.scriptSource')}</span>
                          </span>
                          {nonArchivedScripts.length > 0 ? (
                            <>
                              <div
                                className="min-w-[200px] flex-1 max-w-[340px] xl:max-w-[460px]"
                                title={pickedScript?.title || appT('workspace:auto.selectScriptForStoryboard')}
                              >
                                <ObsidianSelect
                                  size="sm"
                                  ariaLabel={appT('workspace:ariaLabels.selectScriptForStoryboard')}
                                  data-testid="storyboard-script-picker"
                                  title={pickedScript?.title || appT('workspace:auto.selectScriptForStoryboard')}
                                  value={effectivePickerId}
                                  onChange={(nextId) => {
                                    setStoryboardPickerScriptId(nextId);
                                    const nextScript = nonArchivedScripts.find((s) => s.id === nextId);
                                    if (nextScript) {
                                      handleOpenStoryboardForScript(nextScript);
                                    }
                                  }}
                                  options={nonArchivedScripts.map((s) => ({
                                    value: s.id,
                                    label: s.title || 'Untitled Script',
                                  }))}
                                />
                              </div>
                              {pickedScript && (
                                <button
                                  type="button"
                                  data-testid="storyboard-load-script-btn"
                                  onClick={() => handleOpenStoryboardForScript(pickedScript)}
                                  className="inline-flex items-center gap-1.5 h-8 px-3 rounded-lg bg-[#38bdf8] hover:bg-sky-400 text-[#0B0D10] text-xs font-semibold whitespace-nowrap shrink-0 cursor-pointer transition-colors"
                                >
                                  <span>{appT('workspace:appShell.openScriptBoard')}</span>
                                </button>
                              )}
                            </>
                          ) : (
                            <span className="text-xs text-[#A1A1AA]">{appT('workspace:appShell.noScriptsDraftedYetStart')}</span>
                          )}
                        </div>

                        {nonArchivedScripts.length === 0 && (
                          <button
                            type="button"
                            data-testid="storyboard-topbar-create-script-btn"
                            onClick={() => {
                              setStudioScriptsMode('scripts');
                              handleSelectWorkspaceSubTab('studio', 'scripts');
                            }}
                            className="inline-flex items-center gap-1.5 h-8 px-3 rounded-lg bg-[#38bdf8] hover:bg-sky-400 text-[#0B0D10] text-xs font-semibold whitespace-nowrap cursor-pointer transition-colors shrink-0"
                          >
                            <span>{appT('workspace:appShell.createScriptInStudioRarr')}</span>
                          </button>
                        )}
                      </div>
                    </>
                  );
                })()}

                <div className="flex-1 min-h-0 flex flex-col overflow-hidden md:max-w-6xl md:w-full md:mx-auto md:px-4 md:pb-4">
                  <div className="flex-1 min-h-0 flex flex-col overflow-hidden md:rounded-xl md:border md:border-white/[0.08]">
                    <StoryboardStudioView
                      boards={productionBoards}
                      activeBoardId={activeBoardId}
                      scripts={savedScripts}
                      ultraEcoMode={ultraEcoMode}
                      editingSoftware={activePersonalization.gearFormat.editingSoftware}
                      gearFormat={activePersonalization.gearFormat}
                      onSelectBoard={(id) => {
                        setActiveBoardId(id);
                        const bd = productionBoards.find((b) => b.id === id);
                        setStoryboardPickerScriptId(bd?.linkedScriptId || '');
                        if (bd) {
                          recordResumeActivity(
                            'storyboard',
                            bd.title || 'Production Board',
                            'Continue Storyboard',
                            bd.id
                          );
                        }
                      }}
                      onSaveBoard={handleSaveProductionBoard}
                      onDeleteBoard={handleDeleteProductionBoard}
                      onCreateBlankBoard={handleCreateBlankBoard}
                      onGenerateBoardFromScript={handleGenerateBoardFromScript}
                      onOpenLinkedScript={(scriptId) => {
                        if (savedScripts.some((s) => s.id === scriptId)) {
                          handleSelectScript(scriptId, true);
                        }
                        setStudioScriptsMode('scripts');
                        navigateTab('studio', { studioScreen: 'editor' });
                      }}
                      onOpenSceneDirector={() => navigateTab('aiboard')}
                      onCreateScriptInStudio={() => {
                        setStudioScriptsMode('scripts');
                        handleSelectWorkspaceSubTab('studio', 'scripts');
                      }}
                      onOpenSfxVault={handleOpenSfxVault}
                      activeProfileId={activeCreatorProfileRecord?.id || 'default'}
                      imageNotesRefreshKey={imageNotesRefreshKey}
                      onOpenImageNoteForStoryboard={(boardId, boardTitle) => {
                        setImageNoteInitialTarget({
                          targetType: 'storyboard',
                          targetId: boardId,
                          targetLabel: boardTitle,
                          initialTab: 'capture',
                        });
                        setImageNoteModalOpen(true);
                      }}
                    />
                  </div>
                </div>
              </div>
            ) : (
              <ScriptStudioView
                scripts={savedScripts}
                activeScriptId={activeScriptId}
                onSelectScript={(id) => handleSelectScript(id, true)}
                onUpdateScript={handleUpdateScript}
                onCreateBlankScript={handleCreateBlankScript}
                onOpenVideoRadar={() => navigateTab('videoradar')}
                onCreateProjectForFormat={handleCreateProjectForFormat}
                postAdaptToast={postAdaptStudioToast}
                onDismissPostAdaptToast={() => setPostAdaptStudioToast(null)}
                autoSelectShelfForScriptId={autoSelectShelfScriptId}
                openNewProjectNonce={studioNewProjectNonce}
                showCreateLaunchpad={showCreateLaunchpad}
                onDismissCreateLaunchpad={() => setShowCreateLaunchpad(false)}
                onOpenLibraryProjects={() => navigateWorkspace('vault', 'projects')}
                onDeleteScript={handleDeleteScript}
                onDuplicateScript={handleDuplicateScript}
                aiAgentOpen={mrCopilotOpen}
                onQuickGenerateScript={handleQuickGenerateScript}
                onOpenGoogleDocsExport={(scriptId) => {
                  setDocsSelectedScriptId(scriptId);
                  navigateTab('library', { libraryTab: 'docs' });
                }}
                activeStyle={activeStyle}
                styleProfiles={styleProfiles}
                onSelectStyle={handleSelectStyleProfile}
                visualKit={activePersonalization.visualKit}
                isGeneratingQuick={isGeneratingQuick}
                ultraEcoMode={ultraEcoMode}
                carouselDecks={carouselDecks}
                onOpenCarousel={(deckId) => {
                  setActiveCarouselDeckId(deckId);
                  persistWorkspaceDebounced({ activeCarouselDeckId: deckId });
                  navigateTab('carousels', { carouselMode: 'photo-designer' });
                }}
                onAdvanceCarouselStage={handleAdvanceCarouselStage}
                onStartFilmingMode={(scriptId) => setFilmingScriptId(scriptId)}
                onRepurposeToCarousel={handleRepurposeScriptToCarousel}
                isRepurposingToCarousel={isRepurposingToCarousel}
                onReviseScript={handleReviseScript}
                isRevisingScript={isRevisingScript}
                performanceContext={performanceInsights.promptDigest}
                consistencyStats={consistencyStats}
                productionSettings={productionSettings}
                onUpdateProductionSettings={handleUpdateProductionSettings}
                onOpenSettings={() => setSettingsModalOpen(true)}
                scriptLearnings={scriptLearnings}
                onAnalyzeScriptPerformance={handleAnalyzeScriptPerformance}
                isAnalyzingScriptPerformance={isAnalyzingScriptPerformance}
                scriptAnalysisError={scriptAnalysisError}
                onToggleArchiveScript={handleToggleArchiveScript}
                onOpenStoryboardForScript={handleOpenStoryboardForScript}
                mobileScreen={studioMobileScreen}
                onChangeMobileScreen={(nextScreen) => {
                  if (nextScreen === 'editor') {
                    navigateToLocation({ tab: 'studio', subView: 'editor' });
                  } else {
                    navigateToLocation({ tab: 'studio', subView: 'overview' });
                  }
                }}
                viewMode={studioViewMode}
                onChangeViewMode={(nextMode) => {
                  navigateToLocation({
                    tab: 'studio',
                    subView: nextMode === 'pipeline' ? 'pipeline' : studioMobileScreen,
                  });
                }}
                autoDocSyncEnabled={autoDocSyncEnabled}
                hasGoogleDocsToken={Boolean(accessToken)}
                docSyncingScriptIds={docSyncingIds}
                docSyncErrorMap={docSyncErrorMap}
                onManualSyncScriptDoc={handleRequestManualSyncScriptDoc}
                onToggleScriptAutoDocSync={handleToggleScriptAutoDocSync}
                viralFormulaBias={viralFormula.promptBiasText}
                onLoadMultipliedCarousel={handleLoadMultipliedCarousel}
                onTriggerScriptNextMoveChip={handleTriggerNextMoveChip}
                onAddToPipeline={handleAddScriptToPipeline}
                speakingPaceWpm={activePersonalization.gearFormat.speakingPaceWpm}
                editingSoftware={activePersonalization.gearFormat.editingSoftware}
                defaultCaptionListStyle={mapIgListFormatToCaptionStyle(
                  activePersonalization.channelsRhythm.igListFormat
                )}
                savedCtas={activePersonalization.identityVoice.savedCtas}
                defaultTargetDurationSeconds={activePersonalization.gearFormat.defaultRuntimeSec}
                creatorHandle={resolveCreatorHandleForPreview({
                  watermarkHandle: activePersonalization.visualKit.watermarkHandle,
                  instagramHandle:
                    creatorProfile?.instagramHandle || creatorProfile?.aiContext?.creatorHandle,
                  brandName:
                    creatorProfile?.brandIdentity?.brandName || activeStudioBrand?.name || '',
                })}
                defaultCarouselSlideCount={activePersonalization.visualKit.defaultSlideCount}
                onOpenSfxVault={handleOpenSfxVault}
                activeProfileId={activeCreatorProfileRecord?.id || 'default'}
                imageNotesRefreshKey={imageNotesRefreshKey}
                onSaveBriefScript={handleSaveGuidedStudioScript}
                onOpenVisualStudio={handleOpenVisualStudio}
                onOpenVideoEditor={(scriptId) => handleOpenVideoEditor(scriptId)}
                onOpenPipelineTab={() =>
                  navigateWorkspace('pipeline', 'board', { pipelineMode: 'shoot-board' })
                }
                userId={syncedUid || googleUser?.uid || 'guest'}
                nicheHint={
                  creatorProfile?.radarProfile?.nicheLabel ||
                  creatorProfile?.aiContext?.nicheLabel ||
                  creatorProfile?.niche ||
                  ''
                }
                onRunDirectorNudge={handleRunDirectorNudge}
                creatorMasteryDna={activePersonalization.aiWorkspace}
                onUpdateSkillMastery={handleUpdateSkillMastery}
                readyToFilmUnshotCount={
                  savedScripts.filter((s) => !s.archived && s.productionStage === 'scripted').length
                }
                externalInspectorRequest={pendingInspectorTabRequest}
                onConsumeExternalInspectorRequest={() => setPendingInspectorTabRequest(null)}
                onOpenImageNoteForScript={(scriptId, scriptTitle) => {
                  setImageNoteInitialTarget({
                    targetType: 'script',
                    targetId: scriptId,
                    targetLabel: scriptTitle,
                    initialTab: 'capture',
                  });
                  setImageNoteModalOpen(true);
                }}
              />
            )}
          </div>
        )}

        {/* ============================================================
            STANDALONE VIDEO EDITOR WORKSPACE (STRICTLY LAZY-LOADED)
            ============================================================ */}
        {activeSection === 'video-editor' && (
          <div key="standalone-video-editor" className="animate-view-enter w-full">
            <Suspense
              fallback={
                <div className="min-h-[320px] flex items-center justify-center gap-2.5 text-xs font-mono text-[#94A3B8]">
                  <Loader2 className="w-4 h-4 animate-spin text-[#38bdf8]" />
                  <span>{appT('workspace:appShell.loadingVideoEditorStudio')}</span>
                </div>
              }
            >
              <VideoEditorWorkspaceView
                scripts={savedScripts}
                linkedScriptId={videoEditorScriptId}
                onSelectLinkedScriptId={setVideoEditorScriptId}
                visualKit={activePersonalization.visualKit}
                onUpdateScript={handleUpdateScript}
                onOpenScriptInStudio={(scriptId) => {
                  if (savedScripts.some((s) => s.id === scriptId)) {
                    handleSelectScript(scriptId, true);
                  }
                  setStudioScriptsMode('scripts');
                  navigateWorkspace('studio', 'scripts', { studioScriptsMode: 'scripts' });
                }}
              />
            </Suspense>
          </div>
        )}

        {/* ============================================================
            03 STUDIO · VISUAL STORY & POST STUDIO (LAZY-LOADED)
            ============================================================ */}
        {activeSection === 'studio' && activeSubTabs.studio === 'visual-studio' && (
          <div key="studio-visual-studio" className="animate-view-enter w-full">
            <VisualStoryStudioView
              userId={syncedUid || googleUser?.uid || 'local-user'}
              profileId={activeCreatorProfileRecord?.id || 'default'}
              activeBoardId={activeAiBoardId || 'default'}
              creatorNiche={activeCreatorProfileRecord?.niche || creatorProfile?.niche || ''}
              visualKit={activePersonalization.visualKit}
              incomingSeed={pendingVisualStudioSeed}
              onConsumeIncomingSeed={() => setPendingVisualStudioSeed(null)}
              incomingProject={pendingAgentVisualProject}
              onConsumeIncomingProject={() => setPendingAgentVisualProject(null)}
              onOpenCarouselStudio={() => navigateWorkspace('studio', 'carousels')}
            />
          </div>
        )}

        {/* ============================================================
            03 STUDIO · CAROUSELS
            ============================================================ */}
        {activeSection === 'studio' && activeSubTabs.studio === 'carousels' && (
          <div
            key="studio-carousels"
            className={`animate-view-enter ${
              carouselWorkspaceMode === 'photo-designer'
                ? 'flex-1 min-h-0 flex flex-col overflow-hidden'
                : ''
            }`}
          >
            <CarouselStudioView
              creatorProfile={creatorProfile}
              decks={carouselDecks}
              activeDeckId={activeCarouselDeckId}
              onSelectDeck={(id) => {
                setActiveCarouselDeckId(id);
                persistWorkspaceDebounced({ activeCarouselDeckId: id });
                const dk = carouselDecks.find((d) => d.id === id);
                if (dk) recordResumeActivity('carousels', dk.title, 'Continue Carousel', dk.id);
              }}
              onSaveDeck={handleSaveCarouselDeck}
              onDeleteDeck={handleDeleteCarouselDeck}
              referenceBlueprints={carouselBlueprints}
              onAddReferenceBlueprint={handleAddCarouselBlueprint}
              styleReferences={carouselStyleRefs}
              onSaveStyleReference={handleSaveCarouselStyleRef}
              onDeleteStyleReference={handleDeleteCarouselStyleRef}
              activeStyle={activeStyle}
              ultraEcoMode={ultraEcoMode}
              incomingSeed={pendingCarouselSeed}
              onConsumeIncomingSeed={() => setPendingCarouselSeed(null)}
              onRepurposeToScript={handleRepurposeCarouselToScript}
              isRepurposingToScript={isRepurposingToScript}
              workspaceMode={carouselWorkspaceMode}
              onChangeWorkspaceMode={(nextMode) =>
                navigateToLocation({ tab: 'carousels', subView: nextMode })
              }
              onPhotoUploaded={handleCarouselPhotoUploaded}
              photoSyncVersion={photoSyncVersion}
              imageSyncSummary={imageSyncSummary}
              onSyncImagesNow={() => handleSyncImagesNow(true)}
              isSyncingImages={isSyncingImages}
              autoImageSyncEnabled={autoImageSyncEnabled}
              carouselFavorites={carouselFavorites}
              onToggleCarouselFavorite={handleToggleCarouselFavorite}
              onAddToPipeline={handleAddCarouselToPipeline}
              visualKit={activePersonalization.visualKit}
              defaultCta={getDefaultCtaItem(activePersonalization)?.text || ''}
              defaultCaptionListStyle={mapIgListFormatToCaptionStyle(
                activePersonalization.channelsRhythm.igListFormat
              )}
              savedCtas={activePersonalization.identityVoice.savedCtas}
              onOpenVisualStudio={handleOpenVisualStudio}
            />
          </div>
        )}

        {/* ============================================================
            CONTENT STUDIO · STANDALONE DESKTOP DOCK DESTINATION
            ============================================================ */}
        {activeSection === 'content-studio' && (
          <div key="standalone-content-studio" className="animate-view-enter w-full">
            <AiBoardContentStudioView
              activeBrand={resolvedActiveBrand}
              personalization={activePersonalization}
              isHydrating={studioSyncHydrating}
              boards={aiBoards.filter((b) => !b.deletedAt)}
              activeBoardId={activeAiBoardId}
              scripts={savedScripts}
              carouselDecks={carouselDecks}
              calendarTasks={calendarTasks}
              ultraEcoMode={ultraEcoMode}
              studioPosts={aiStudioPosts}
              ideaNotes={ideaNotes}
              styleProfiles={styleProfiles}
              referenceBlueprints={effectiveVaultScripts}
              onSaveStudioPost={handleSaveStudioPost}
              onUpdateStudioPostStatus={handleUpdateStudioPostStatus}
              onDeleteStudioPost={handleDeleteStudioPost}
              onOpenBoardById={(bid) => {
                setActiveAiBoardId(bid);
                setAiBoardSection('canvas');
                handleSelectWorkspaceSubTab('studio', 'ai-agent');
              }}
              initialRepurposeSeed={contentStudioRepurposeSeed}
              onConsumeRepurposeSeed={() => setContentStudioRepurposeSeed(null)}
              onSendToScriptStudio={handleCreateScriptFromAiBoard}
              onSendToCarouselStudio={handleCreateCarouselFromAiBoard}
              onScheduleCalendarPost={handleScheduleCalendarFromAiBoard}
              onSaveHooksToVault={({ title, hooks }) => {
                const activeBrandObj =
                  aiBoardBrands.find((b) => b.id === activeAiBrandId) || aiBoardBrands[0];
                const formattedHooks = hooks.map((h, i) => `${i + 1}. ${h}`).join('\n');
                handleCreateIdeaNote({
                  title: title.slice(0, 120),
                  content: formattedHooks,
                  category: 'hook',
                  priority: 'important',
                  remindAt: null,
                  hashtags: ['#hooks', '#repurpose'],
                });
                if (activeBrandObj) {
                  const nowIso = new Date().toISOString();
                  handleAddAiVaultItem({
                    id: `vault-hooks-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
                    brandId: activeBrandObj.id,
                    kind: 'hook',
                    title: title.slice(0, 120),
                    platform: 'instagram',
                    content: formattedHooks,
                    whyItWorks: 'Generated via Multi-Format Repurpose Engine',
                    tags: ['hooks', 'repurpose'],
                    createdAt: nowIso,
                    updatedAt: nowIso,
                  });
                }
              }}
              onOpenTimelineCalendar={() => {
                setPipelineMode('timeline');
                setActiveSection('pipeline');
                setActiveTab('schedule');
              }}
              onRescheduleCalendarTask={handleRescheduleCalendarTask}
              onDropItemToBoard={(payload) => {
                setPendingBoardImport({
                  sourceLabel: 'Repurpose',
                  nodeSpec: {
                    kind: payload.kind === 'output' ? 'output' : 'note',
                    title: payload.title,
                    content: payload.content,
                    width: 340,
                    height: 220,
                    accentColor: '#38bdf8',
                  },
                });
              }}
              onSelectCopilotContext={handleSelectCopilotContext}
              onOpenExistingScript={(scriptId) => {
                handleSelectScript(scriptId, true);
                navigateTab('studio', { studioScreen: 'editor' });
              }}
              onOpenExistingCarousel={(deckId) => {
                setActiveCarouselDeckId(deckId);
                navigateTab('carousels', { carouselMode: 'photo-designer' });
              }}
            />
          </div>
        )}

        {/* ============================================================
            04 PIPELINE · SHOOT BOARD & TIMELINE / CALENDAR
            ============================================================ */}
        {activeSection === 'pipeline' && (
          <div key={`pipeline-${planSubView}-${pipelineMode}`} className="animate-view-enter">
            {/* Unified Plan view switcher (Desktop & Mobile): Weekly Schedule | Production Board | Results & Hooks | Month & Pulse */}
            <div className="max-w-7xl w-full mx-auto px-3 sm:px-6 lg:px-8 pt-3 pb-1 flex items-center gap-1.5 overflow-x-auto scrollbar-none">
              <button
                type="button"
                data-testid="pipeline-mode-weekly"
                onClick={() => {
                  setPlanSubView('weekly');
                  navigateWorkspace('pipeline', 'board', { pipelineMode: 'shoot-board' });
                }}
                className={`min-h-[36px] px-2.5 sm:px-3.5 py-1.5 rounded-lg border text-xs font-medium whitespace-nowrap shrink-0 cursor-pointer transition-colors ${
                  planSubView === 'weekly'
                    ? 'bg-[#38bdf8]/16 border-[#38bdf8]/45 text-[#7dd3fc] font-semibold'
                    : 'bg-[#111419] border-white/[0.08] text-[#A1A1AA] hover:text-[#F8FAFC]'
                }`}
              >
                <span className="sm:hidden">{appT('workspace:appShell.weekly')}</span>
                <span className="hidden sm:inline">{appT('workspace:appShell.weeklySchedule')}</span>
              </button>
              <button
                type="button"
                data-testid="pipeline-mode-board"
                onClick={() => {
                  setPlanSubView('shoot-board');
                  navigateWorkspace('pipeline', 'board', { pipelineMode: 'shoot-board' });
                }}
                className={`min-h-[36px] px-2.5 sm:px-3.5 py-1.5 rounded-lg border text-xs font-medium whitespace-nowrap shrink-0 cursor-pointer transition-colors ${
                  planSubView === 'shoot-board'
                    ? 'bg-[#38bdf8]/16 border-[#38bdf8]/45 text-[#7dd3fc] font-semibold'
                    : 'bg-[#111419] border-white/[0.08] text-[#A1A1AA] hover:text-[#F8FAFC]'
                }`}
              >
                <span className="sm:hidden">{appT('workspace:appShell.board')}</span>
                <span className="hidden sm:inline">{appT('workspace:appShell.productionBoard')}</span>
              </button>
              <button
                type="button"
                data-testid="pipeline-mode-results"
                onClick={() => {
                  setPlanSubView('results');
                  navigateWorkspace('pipeline', 'board', { pipelineMode: 'shoot-board' });
                }}
                className={`min-h-[36px] px-2.5 sm:px-3.5 py-1.5 rounded-lg border text-xs font-medium whitespace-nowrap shrink-0 cursor-pointer transition-colors ${
                  planSubView === 'results'
                    ? 'bg-[#38bdf8]/16 border-[#38bdf8]/45 text-[#7dd3fc] font-semibold'
                    : 'bg-[#111419] border-white/[0.08] text-[#A1A1AA] hover:text-[#F8FAFC]'
                }`}
              >
                <span className="sm:hidden">{appT('workspace:appShell.results')}</span>
                <span className="hidden sm:inline">{appT('workspace:appShell.resultsAmpHooks')}</span>
              </button>
              <button
                type="button"
                data-testid="pipeline-mode-timeline"
                onClick={() => {
                  setPlanSubView('timeline');
                  navigateWorkspace('pipeline', 'board', { pipelineMode: 'timeline' });
                }}
                className={`min-h-[36px] px-2.5 sm:px-3.5 py-1.5 rounded-lg border text-xs font-medium whitespace-nowrap shrink-0 cursor-pointer transition-colors ${
                  planSubView === 'timeline'
                    ? 'bg-[#38bdf8]/16 border-[#38bdf8]/45 text-[#7dd3fc] font-semibold'
                    : 'bg-[#111419] border-white/[0.08] text-[#A1A1AA] hover:text-[#F8FAFC]'
                }`}
              >
                <span className="sm:hidden">{appT('workspace:appShell.month')}</span>
                <span className="hidden sm:inline">{appT('workspace:appShell.monthAmpPulse')}</span>
              </button>
            </div>

            {planSubView === 'weekly' ? (
              <WeeklyContentPlannerView
                calendarTasks={calendarTasks}
                scripts={savedScripts}
                notes={ideaNotes}
                userId={syncedUid || googleUser?.uid || 'guest'}
                activeProfileId={activeCreatorProfileRecord?.id || 'profile-primary'}
                creatorNiche={
                  creatorProfile?.radarProfile?.nicheLabel ||
                  creatorProfile?.aiContext?.nicheLabel ||
                  creatorProfile?.niche ||
                  null
                }
                weekStreak={consistencyStats.weekStreak}
                onCreateCalendarTask={handleCreateCalendarTask}
                onUpdateCalendarTask={handleUpdateCalendarTask}
                onDeleteCalendarTask={handleDeleteCalendarTask}
                onOpenScript={(scriptId) => {
                  handleSelectScript(scriptId, true);
                  navigateTab('studio', { studioScreen: 'editor' });
                }}
                onStartFilmingScript={(scriptId) => {
                  handleSelectScript(scriptId);
                  setFilmingScriptId(scriptId);
                }}
                onOpenVideoEditor={(scriptId) => handleOpenVideoEditor(scriptId ?? null)}
                welcomeSevenDayBanner={onboardingSevenDayBanner}
                onDismissWelcomeBanner={() => setOnboardingSevenDayBanner(null)}
                onOpenQuickCreateScript={() => handleOpenFullBriefForReel(null)}
                onCommitProductionPack={({ script, calendarTasks: packTasks }) => {
                  const nextScripts = [
                    script,
                    ...savedScriptsRef.current.filter((s) => s.id !== script.id),
                  ];
                  savedScriptsRef.current = nextScripts;
                  setSavedScripts(nextScripts);
                  persistScriptDebounced(script);
                  updateFirstVideoChecklist({ draftedScript: true });
                  for (const task of packTasks) {
                    handleCreateCalendarTask(task);
                  }
                  openCreatedArtifactDirectly({
                    ...inferCreatedScriptArtifactKind(script),
                    id: script.id,
                  });
                }}
                onOpenResultsTab={() => setPlanSubView('results')}
                directorGuidance={directorGuidancePlan}
                onExecuteDirectorMove={handleExecuteDirectorMove}
                onDiscussDirectorMove={handleDiscussDirectorMove}
                onSnoozeDirectorMove={handleSnoozeDirectorMove}
                onDismissDirectorMove={handleDismissDirectorMove}
                onDiscussMetricMismatch={handleDiscussMetricMismatch}
              />
            ) : planSubView === 'shoot-board' ? (
              <div className="max-w-6xl w-full mx-auto px-4 sm:px-6 lg:px-8 py-4">
                <PipelineBoardSection
                  scripts={savedScripts.filter((s) => !s.archived)}
                  carouselDecks={carouselDecks}
                  seriesModeEnabled={productionSettings.seriesModeEnabled}
                  activeProfileId={activeCreatorProfileRecord?.id}
                  onOpenScript={(scriptId) => {
                    handleSelectScript(scriptId, true);
                    navigateTab('studio', { studioScreen: 'editor' });
                  }}
                  onStartFilmingScript={(scriptId) => {
                    handleSelectScript(scriptId);
                    setFilmingScriptId(scriptId);
                  }}
                  onAdvanceScriptStage={(script, nextStage) =>
                    handleUpdateScript({
                      ...script,
                      productionStage: nextStage,
                      updatedAt: new Date().toISOString(),
                    })
                  }
                  onSaveScriptPerformanceLog={(script, log) =>
                    handleUpdateScript({
                      ...script,
                      performanceLog: log,
                      updatedAt: new Date().toISOString(),
                    })
                  }
                  onOpenCarousel={(deckId) => {
                    setActiveCarouselDeckId(deckId);
                    persistWorkspaceDebounced({ activeCarouselDeckId: deckId });
                    navigateTab('carousels', { carouselMode: 'photo-designer' });
                  }}
                  onAdvanceCarouselStage={handleAdvanceCarouselStage}
                />
              </div>
            ) : planSubView === 'results' ? (
              <PerformancePlaybookHubView
                scripts={savedScripts}
                userId={syncedUid || googleUser?.uid || 'guest'}
                activeProfileId={activeCreatorProfileRecord?.id || 'profile-primary'}
                igPulseHandle={connectedPulseHandle || igPulseState.instagramUrlOrHandle || null}
                isSyncingIgPulse={isSyncingIgPulse}
                onSyncIgPulseNow={() => {
                  void handleSyncInstagramPulse(undefined, { forceRefresh: true });
                }}
                lastAutoSyncSummary={lastHeartAutoSyncSummary}
                onSaveScriptPerformanceLog={(script, log) =>
                  handleUpdateScript({
                    ...script,
                    performanceLog: log,
                    updatedAt: new Date().toISOString(),
                  })
                }
                onOpenScript={(scriptId) => {
                  handleSelectScript(scriptId, true);
                  navigateTab('studio', { studioScreen: 'editor' });
                }}
                onOpenQuickCreateScript={() => handleOpenFullBriefForReel(null)}
                onDraftNextScriptFromWinner={({ hookPattern, topicHint, winningRule }) =>
                  handleOpenFullBriefForReel(null, {
                    answers: topicHint ? { subject: topicHint } : undefined,
                    mustIncludeLine: `${hookPattern}: ${winningRule}`,
                  })
                }
              />
            ) : (
              <HomeDashboardView
                notes={ideaNotes}
                scripts={savedScripts}
                learnings={scriptLearnings}
                calendarTasks={calendarTasks}
                lastActivity={lastActivity}
                nowMs={reminderNowMs}
                weekStreak={consistencyStats.weekStreak}
                sprintsThisWeek={consistencyStats.sprintsThisWeek}
                productionSettings={productionSettings}
                focusedDateKey={homeFocusedDateKey}
                onConsumeFocusedDateKey={() => setHomeFocusedDateKey(null)}
                onUpdateProductionSettings={handleUpdateProductionSettings}
                onOpenSettings={() => setSettingsModalOpen(true)}
                onCreateCalendarTask={handleCreateCalendarTask}
                onUpdateCalendarTask={handleUpdateCalendarTask}
                onDeleteCalendarTask={handleDeleteCalendarTask}
                onCreateNote={handleCreateIdeaNote}
                onUpdateNote={handleUpdateIdeaNote}
                onDeleteNote={handleDeleteIdeaNote}
                onSendNoteToBrainstorm={handleSendNoteToBrainstorm}
                onSendNoteToCarousel={handleSendNoteToCarousel}
                onOpenNotesTab={() => handleSelectWorkspaceSubTab('vault', 'quick-notes')}
                onOpenBrainstorm={() => navigateTab('brainstorm')}
                onOpenScript={(scriptId) => {
                  handleSelectScript(scriptId, true);
                  navigateTab('studio', { studioScreen: 'editor' });
                }}
                onStartFilmingScript={(scriptId) => {
                  handleSelectScript(scriptId);
                  setFilmingScriptId(scriptId);
                }}
                onResumeActivity={handleResumeActivity}
                onCompleteSprint={handleCompleteFocusSprint}
                onOpenViralFormulaLab={() => {
                  setAnalyzerMode('script-learning');
                  navigateTab('analyzer');
                }}
                igPulseState={igPulseState}
                isSyncingIgPulse={isSyncingIgPulse}
                igPulseError={igPulseError}
                onChangeIgPulseUrl={handleChangeIgPulseUrl}
                onToggleIgPulseAutoSync={handleToggleIgPulseAutoSync}
                onChangeIgPulseTimelineWindow={handleChangeIgPulseTimelineWindow}
                onSyncIgPulseNow={handleSyncInstagramPulse}
                onScheduleIgPulseReminder={handleScheduleIgPulseReminder}
                onScheduleAllIgPulseReminders={handleScheduleAllIgPulseReminders}
                onDropIgPulseSuggestion={handleDropIgPulseSuggestion}
                onDropAllIgPulseSuggestions={handleDropAllIgPulseSuggestions}
                onUpdateIgPostVerifiedViews={handleUpdateIgPostVerifiedViews}
                onApplyBulkVerifiedViews={handleApplyBulkVerifiedIgViews}
                onOpenAiBoardTab={() => navigateTab('aiboard')}
                creatorProfile={creatorProfile}
                onStartQuickAction={handleStartQuickAction}
                onNavigatePipelineStage={handleNavigatePipelineStage}
                onStartProductTour={() => {
                  navigateTab('videoradar');
                  setProductTourOpen(true);
                }}
                onRecalibrateProfile={() => setOnboardingForceOpen(true)}
                onTriggerPulseOutlierAction={handleTriggerNextMoveChip}
                savedAnalyses={savedAnalyses}
                ultraEcoMode={ultraEcoMode}
                onAttachReelContextAndDissect={handleAttachReelContextAndDissect}
                onDissectReelIntoScript={handleDissectGlobalReelIntoScript}
                onSendReelToVideoAnalyzer={handleSendReelToVideoAnalyzer}
                onSendReelToBoardAgent={handleSendReelToBoardAgent}
                focusedTimelineTab={focusedTimelineTab}
                onConsumeFocusedTimelineTab={() => setFocusedTimelineTab(null)}
                onOpenReelByShortcode={() => navigateTab('videoradar')}
                userId={syncedUid || googleUser?.uid || 'guest'}
                activeProfileId={activeCreatorProfileRecord?.id || 'default'}
                onRunDirectorNudge={handleRunDirectorNudge}
              />
            )}
          </div>
        )}

        {/* ============================================================
            CREATOR DNA · PROFILE, PLAN & USAGE, SYSTEM STATUS
            ============================================================ */}
        {activeSection === 'dna' && activeSubTabs.dna === 'profile' && (
          <div key="dna-profile" className="animate-view-enter">
            <ProfileVoiceDnaView
              user={googleUser}
              isGuestSession={isGuestActive}
              isSigningIn={isSigningIn}
              scriptsCount={savedScripts.filter((s) => !s.archived).length}
              guestRemainingMs={guestRemainingMs}
              onSignIn={() => handleGoogleSignIn(false)}
              onSignOut={handleGoogleSignOut}
              onExitGuest={() => handleExitGuestMode('manual')}
              creatorProfile={creatorProfile}
              activeBrand={
                aiBoardBrands.find((b) => b.id === activeAiBrandId) || aiBoardBrands[0]
              }
              onSaveBrandIdentity={handleSaveBrandIdentity}
              personalHelperName={personalHelperName}
              onChangePersonalHelperName={handleUpdatePersonalHelperName}
              voiceDna={voiceDna}
              onUpdateVoiceDna={handleUpdateVoiceDna}
              creatorMemory={creatorMemory}
              onUpdateCreatorMemory={handleUpdateCreatorMemory}
              onReanalyzeRadarProfile={
                creatorProfile
                  ? () => runRadarProfileAnalysisAndBootstrap(creatorProfile)
                  : undefined
              }
              onRecalibrateProfile={() => {
                setOnboardingAutoDetectMode(false);
                setOnboardingForceOpen(true);
              }}
              onRerunBrandAutoDetect={() => {
                setOnboardingAutoDetectMode(true);
                setOnboardingForceOpen(true);
              }}
              onOpenFullSettings={() => setSettingsModalOpen(true)}
              onOpenDmInbox={() => navigateTab('library', { libraryTab: 'dm-inbox' })}
              onOpenChannelPulse={() => {
                handleSelectWorkspaceSubTab('discover', 'tracked');
                setDiscoverTrackedMode('my-channel');
              }}
              onOpenScriptStudio={() => navigateTab('studio')}
              profileCollection={creatorProfiles}
              activeProfileRecord={activeCreatorProfileRecord}
              onSaveProfileRecord={handleSaveActiveProfileRecord}
              onApplyBrainPreferencesUpdate={handleApplyBrainPreferencesUpdate}
              onSwitchProfile={handleSwitchCreatorProfile}
              onCreateProfile={handleCreateCreatorProfile}
              onDuplicateProfile={handleDuplicateCreatorProfile}
              onRenameProfile={handleRenameCreatorProfile}
              onDeleteProfile={handleDeleteCreatorProfile}
              canViewSystemStatus={isAdmin}
              advancedMode={advancedMode}
              onToggleAdvancedMode={handleToggleAdvancedMode}
              onOpenSystemStatus={
                isAdmin ? () => handleSelectWorkspaceSubTab('dna', 'system-status') : undefined
              }
            />
          </div>
        )}

        {activeSection === 'dna' && activeSubTabs.dna === 'usage' && (
          <div key="dna-usage" className="animate-view-enter">
            <WorkspacePlanUsageView
              user={googleUser}
              isGuestSession={isGuestActive}
              isSigningIn={isSigningIn}
              selectedPlan={initialSelectedPlan}
              scriptsCount={savedScripts.filter((s) => !s.archived).length}
              carouselsCount={carouselDecks.length}
              notesCount={ideaNotes.length}
              boardsCount={aiBoards.filter((b) => !b.deletedAt && !b.archived).length}
              blueprintsCount={effectiveVaultScripts.length}
              cloudSynced={Boolean(syncedUid)}
              pendingCloudSyncCount={pendingCloudSyncCount}
              onSignIn={() => handleGoogleSignIn(false)}
              onSignOut={handleGoogleSignOut}
              onExitGuest={() => handleExitGuestMode('manual')}
              onOpenSettings={() => setSettingsModalOpen(true)}
              onDownloadBackup={() => handleDownloadWorkspaceBackup()}
              canViewSystemStatus={isAdmin}
              onOpenSystemStatus={
                isAdmin ? () => handleSelectWorkspaceSubTab('dna', 'system-status') : undefined
              }
            />
          </div>
        )}

        {isAdmin && activeSection === 'dna' && activeSubTabs.dna === 'system-status' && (
          <div key="dna-system-status" className="animate-view-enter">
            <SystemStatusView
              health={systemHealth}
              loading={systemHealthLoading}
              syncingKeys={systemHealthSyncingKeys}
              checkingKeys={systemHealthCheckingKeys}
              pruningKeys={systemHealthPruningKeys}
              error={systemHealthError}
              status={systemStatus}
              onRefresh={() => void refreshSystemHealth()}
              onSyncScrapeCreatorsKeys={syncScrapeCreatorsKeys}
              onCheckScrapeCreatorsKeys={checkScrapeCreatorsKeys}
              onPruneDeadScrapeCreatorsKeys={pruneDeadScrapeCreatorsKeys}
              activeProfileId={activeCreatorProfileRecord?.id || 'profile-primary'}
              defaultNiche={activeCreatorProfileRecord?.niche || defaultNicheLabel}
            />
          </div>
        )}
        </Suspense>
      </WorkspaceShell>
      {/* Isolated Active Reminder Clock (zero root 30s re-renders when 0 reminders exist) */}
      <ActiveReminderClock
        ideaNotes={ideaNotes}
        onDueRemindersChanged={setReminderNowMs}
      />

      {/* Conditionally Mounted Lazy Modals — NEVER downloaded on cold boot until opened */}
      {quickNoteOpen && (
        <Suspense fallback={null}>
          <QuickNoteCaptureModal
            open={quickNoteOpen}
            activeCaptureDevice={activeCaptureDevice}
            creatorNiche={defaultNicheLabel}
            boards={aiBoards}
            activeBoardId={activeAiBoardId}
            initialFiles={quickNoteInitialFiles}
            onConsumeInitialFiles={() => setQuickNoteInitialFiles([])}
            onClose={() => setQuickNoteOpen(false)}
            onSaveNote={handleSaveQuickNoteFromModal}
          />
        </Suspense>
      )}

      {quickIgStoriesOpen && (
        <Suspense fallback={null}>
          <QuickIgStoriesModal
            open={quickIgStoriesOpen}
            onClose={() => setQuickIgStoriesOpen(false)}
            onOpenInBrainstorm={() => {
              setActiveSection('studio');
              setActiveSubTabs((prev) => ({ ...prev, studio: 'scripts' }));
              setStudioScriptsMode('brainstorm');
              setActiveTab('brainstorm');
              setBrainstormToolRequest({ tool: 'ig-stories', id: Date.now() });
            }}
            creatorDna={creatorNervousSystemCtx}
            primaryNiche={activeCreatorProfileRecord?.niche || creatorNervousSystemCtx.niche || ''}
            secondaryNiches={activeCreatorProfileRecord?.secondaryNiches || []}
            activeStyle={activeStyle}
            ultraEcoMode={ultraEcoMode}
            scripts={savedScripts}
            carouselDecks={carouselDecks}
            ideaNotes={ideaNotes}
            userId={syncedUid || googleUser?.uid || 'local-user'}
            activeSection={activeSection}
            studioSubTab={activeSubTabs.studio}
            studioScriptsMode={studioScriptsMode}
            activeScriptId={activeScriptId}
            activeCarouselDeckId={activeCarouselDeckId}
            onSaveToNotes={(payload) => {
              handleCreateIdeaNote(payload);
            }}
            onScheduleToday={(payload) => {
              handleCreateCalendarTask(payload);
            }}
            savedStories={savedQuickStories}
            initialSelectedStoryId={activeQuickStoryId}
            onSaveGeneratedStory={(story) => {
              const resolvedUid = syncedUid || googleUser?.uid || 'guest';
              const resolvedProfileId = activeCreatorProfileRecord?.id || 'default';
              const next = upsertScopedSavedStory(resolvedUid, resolvedProfileId, story);
              setSavedQuickStories(next);
              setActiveQuickStoryId(story.id);
            }}
          />
        </Suspense>
      )}

      {Boolean(filmingScript || filmingVisualBlueprint) && (
        <Suspense fallback={null}>
          <FilmingModeModal
            script={filmingScript}
            visualBlueprint={filmingVisualBlueprint}
            initialOrderMode={filmingBlueprintOrderMode}
            seriesModeEnabled={productionSettings.seriesModeEnabled}
            onClose={() => {
              setFilmingScriptId(null);
              setFilmingVisualBlueprint(null);
            }}
            onMarkShot={(script) =>
              handleUpdateScript({
                ...script,
                productionStage: 'shot',
                updatedAt: new Date().toISOString(),
              })
            }
          />
        </Suspense>
      )}

      {settingsModalOpen && (
        <Suspense fallback={null}>
          <StudioSettingsModal
            open={settingsModalOpen}
            onClose={() => setSettingsModalOpen(false)}
            settings={productionSettings}
            onUpdateSettings={handleUpdateProductionSettings}
            postedScriptsCount={consistencyStats.postedScriptsCount}
            reasoningLevel={reasoningLevel}
            onChangeReasoningLevel={handleChangeReasoningLevel}
            advancedMode={advancedMode}
            onToggleAdvancedMode={handleToggleAdvancedMode}
            autoDocSyncEnabled={autoDocSyncEnabled}
            onRequestToggleAutoDocSync={handleRequestToggleAutoDocSync}
            hasGoogleDocsToken={Boolean(accessToken)}
            linkedDocsCount={linkedDedicatedDocsCount}
            pendingDocsCount={pendingAutoDocQueue.length}
            onSyncDocsNow={() => void handleSyncPendingDocsNow()}
            isSyncingDocs={isAutoSyncingDocs}
            autoImageSyncEnabled={autoImageSyncEnabled}
            onToggleAutoImageSync={handleToggleAutoImageSync}
            imageSyncSummary={imageSyncSummary}
            onSyncImagesNow={() => void handleSyncImagesNow(true)}
            isSyncingImages={isSyncingImages}
            isCloudSignedIn={Boolean(syncedUid)}
            isGuestSession={isGuestActive}
            cloudQuotaPaused={cloudQuotaPaused}
            pendingCloudSyncCount={pendingCloudSyncCount}
            localWorkspaceItemCount={localWorkspaceItemCount}
            onRetryCloudSync={handleRetryCloudSync}
            onDownloadWorkspaceBackup={handleDownloadWorkspaceBackup}
            onRestoreWorkspaceBackupFile={handleRestoreWorkspaceBackupFile}
            creatorProfile={creatorProfile}
            activeUserIdentity={activeCalibrationIdentity}
            voiceDna={voiceDna}
            onUpdateVoiceDna={handleUpdateVoiceDna}
            creatorMemory={creatorMemory}
            onUpdateCreatorMemory={handleUpdateCreatorMemory}
            onReplayProductTour={() => {
              setSettingsModalOpen(false);
              navigateTab('home');
              setProductTourOpen(true);
            }}
            onRecalibrateProfile={() => {
              setSettingsModalOpen(false);
              setOnboardingForceOpen(true);
            }}
            onReanalyzeRadarProfile={
              creatorProfile
                ? () => runRadarProfileAnalysisAndBootstrap(creatorProfile)
                : undefined
            }
            onOpenDmInbox={() => {
              setSettingsModalOpen(false);
              navigateTab('library', { libraryTab: 'dm-inbox' });
            }}
            onOpenProfileDna={() => {
              setSettingsModalOpen(false);
              navigateWorkspace('dna', 'profile');
            }}
          />
        </Suspense>
      )}

      {productTourOpen && (
        <Suspense fallback={null}>
          <InteractiveStudioTour
            open={productTourOpen}
            creatorProfile={creatorProfile}
            activeTab={activeTab}
            onNavigateTab={(tab) => {
              if (tab === 'library') {
                navigateTab('library', { libraryTab: 'vault' });
              } else {
                navigateTab(tab);
              }
            }}
            onNavigateSection={(section) => {
              if (section === 'discover') {
                navigateWorkspace('discover', 'videoradar');
              } else if (section === 'vault') {
                navigateWorkspace('vault', 'saved-reels');
              } else if (section === 'studio') {
                navigateWorkspace('studio', 'scripts');
              } else if (section === 'video-editor') {
                navigateWorkspace('video-editor', 'editor');
              } else if (section === 'pipeline') {
                navigateWorkspace('pipeline', 'board', { pipelineMode: 'shoot-board' });
              } else {
                handleSelectWorkspaceSection(section);
              }
            }}
            onSkipTour={handleSkipProductTour}
            onFinishTour={handleFinishProductTour}
          />
        </Suspense>
      )}

      {/* Explicit Confirmation Before Enabling Auto Google Doc Sync or Overwriting a Linked Doc */}
      <ConfirmDialog
        open={pendingDocSyncConfirm !== null}
        title={
          pendingDocSyncConfirm?.kind === 'enable-global'
            ? appT('workspace:auto.enableAutomaticGoogleDocSync')
            : appT('workspace:auto.updateLinkedGoogleDoc')
        }
        description={
          pendingDocSyncConfirm?.kind === 'enable-global'
            ? appT('workspace:auto.whenTurnedOnEditsMade')
            : appT('workspace:auto.thisWillReplaceTheContents')
        }
        details={
          pendingDocSyncConfirm?.kind === 'enable-global'
            ? [
                `${linkedDedicatedDocsCount} linked single-script Doc${linkedDedicatedDocsCount === 1 ? '' : 's'} currently connected`,
                `${pendingAutoDocQueue.length} pending Doc update${pendingAutoDocQueue.length === 1 ? '' : 's'} queued`,
                'You can pause or disable auto-sync anytime in Settings or Vault → Docs.',
              ]
            : (() => {
                const target = pendingDocSyncConfirm?.scriptId
                  ? savedScripts.find((s) => s.id === pendingDocSyncConfirm.scriptId)
                  : null;
                return target
                  ? [
                      `Script: ${target.title}`,
                      `Doc ID: ${target.googleDocId || ''}`,
                    ]
                  : [];
              })()
        }
        confirmLabel={
          pendingDocSyncConfirm?.kind === 'enable-global'
            ? 'Enable Auto Doc Sync'
            : 'Update Google Doc'
        }
        isBusy={isAutoSyncingDocs}
        onCancel={() => setPendingDocSyncConfirm(null)}
        onConfirm={() => {
          if (!pendingDocSyncConfirm) return;
          if (pendingDocSyncConfirm.kind === 'enable-global') {
            setAutoDocSyncEnabled(true);
            persistWorkspaceDebounced({ autoDocSyncEnabled: true });
            setPendingDocSyncConfirm(null);
            return;
          }
          const target = savedScriptsRef.current.find(
            (s) => s.id === pendingDocSyncConfirm.scriptId
          );
          setPendingDocSyncConfirm(null);
          if (target) {
            void executeSingleDocSync(target);
          }
        }}
      />

      {/* Global Unified AI Agent Quick Sheet (conditionally mounted only when opened so the 5,420-line drawer chunk never loads on cold boot) */}
      {!isStudioAiAgent && mrCopilotOpen && (
        <Suspense fallback={null}>
          {renderUnifiedAiAgent('sheet')}
        </Suspense>
      )}

      {/* Non-intrusive 0ms Link to Agent Toast ("Linked to AI Agent · [Open ->]") */}
      <LinkedAssetToast
        copilotOpen={mrCopilotOpen || isStudioAiAgent}
        onOpenAgent={() => {
          if (isStudioAiAgent) {
            setMrCopilotOpen(false);
            setBoardMobileTabRequest({ tab: 'chat', id: Date.now() });
          } else {
            setMrCopilotOpen(true);
          }
        }}
      />

      {quickJumpOpen && (
        <Suspense fallback={null}>
          <QuickJumpModal
            isOpen={quickJumpOpen}
            onClose={() => setQuickJumpOpen(false)}
            onNavigateWorkspaceTool={handleSelectHubTool}
            onNavigateTab={(tab, subView) => {
              if (tab === 'library' && isLibrarySubTab(subView)) {
                navigateTab('library', { libraryTab: subView });
              } else {
                navigateTab(tab);
              }
            }}
            onOpenScript={(scriptId) => {
              handleSelectScript(scriptId, true);
              navigateTab('studio', { studioScreen: 'editor' });
            }}
            onOpenNote={(noteId) => {
              setFocusedNoteId(noteId);
              navigateTab('notes');
            }}
            onOpenQuickNote={() => setQuickNoteOpen(true)}
            onOpenQuickIgStories={() => setQuickIgStoriesOpen(true)}
            onOpenReel={(reel) => setPlayingJumpReel(reel)}
            scripts={savedScripts.filter((s) => !s.archived)}
            notes={ideaNotes}
            cachedReels={quickJumpReels}
            trackedCreators={quickJumpCreators}
            canViewSystemStatus={isAdmin}
          />
        </Suspense>
      )}

      {imageNoteModalOpen && (
        <Suspense fallback={null}>
          <ImageNoteCaptureModal
            open={imageNoteModalOpen}
            onClose={() => {
              setImageNoteModalOpen(false);
              setImageNoteInitialTarget(null);
            }}
            profileId={activeCreatorProfileRecord?.id || 'default'}
            scripts={savedScripts
              .filter((s) => !s.archived)
              .map((s) => ({ id: s.id, title: s.title || 'Untitled Script' }))}
            storyboards={productionBoards.map((b) => ({
              id: b.id,
              title: b.title || 'Untitled Storyboard',
            }))}
            initialTarget={imageNoteInitialTarget}
            onNotesChanged={() => setImageNotesRefreshKey((k) => k + 1)}
            onDesignInVisualStudio={(note) => {
              handleOpenVisualStudio({
                id: `seed-image-note-${note.id}-${Date.now()}`,
                source: 'image-note',
                title: (note.note_text || 'Image Note Frame').slice(0, 60),
                aspectRatio: '9:16',
                slides: [
                  {
                    title: 'Image Note Frame',
                    headline: note.note_text?.trim().slice(0, 90) || 'Turn raw frames into signature stories.',
                    subhead: '',
                    imageNoteId: note.id,
                    imageLabel: (note.note_text || 'Image Note').slice(0, 28),
                  },
                ],
              });
            }}
          />
        </Suspense>
      )}

      {Boolean(scriptBriefModalState?.isOpen) && (
        <Suspense fallback={null}>
          <ScriptBriefInterviewModal
            isOpen={Boolean(scriptBriefModalState?.isOpen)}
            mode={scriptBriefModalState?.mode || 'adapt_reference'}
            profileId={activeCreatorProfileRecord?.id || 'default'}
            userId={syncedUid || googleUser?.uid || 'local-user'}
            creatorDna={{
              brandName:
                activeCreatorProfileRecord?.brandIdentity?.brandName ||
                activeCreatorProfileRecord?.name ||
                creatorNervousSystemCtx.brandName ||
                '',
              handle:
                activeCreatorProfileRecord?.instagramHandle ||
                creatorNervousSystemCtx.creatorHandle ||
                creatorProfile?.instagramHandle ||
                '',
              primaryNiche:
                activeCreatorProfileRecord?.niche ||
                creatorNervousSystemCtx.niche ||
                '',
              secondaryNiches: activeCreatorProfileRecord?.secondaryNiches || [],
              targetAudience:
                activeCreatorProfileRecord?.brandIdentity?.targetAudience ||
                creatorNervousSystemCtx.targetAudience ||
                '',
              coreOffers:
                activeCreatorProfileRecord?.brandIdentity?.coreOffers ||
                creatorNervousSystemCtx.offer ||
                '',
              toneOfVoice:
                activeCreatorProfileRecord?.brandIdentity?.toneOfVoice ||
                creatorNervousSystemCtx.voiceAndTone ||
                '',
              visualVibe:
                activeCreatorProfileRecord?.brandIdentity?.visualVibe ||
                activeCreatorProfileRecord?.brandIdentity?.positioning ||
                '',
              gearFormat:
                creatorNervousSystemCtx.gearSummary ||
                [
                  activePersonalization?.gearFormat?.cameraBody,
                  activePersonalization?.gearFormat?.primaryLens,
                  activePersonalization?.gearFormat?.lightingStyle,
                  activePersonalization?.gearFormat?.primaryFormat,
                ]
                  .filter(Boolean)
                  .join(' · '),
              contentOutputLanguage:
                activePersonalization?.identityVoice?.contentOutputLanguage ||
                creatorNervousSystemCtx.contentOutputLanguage ||
                'English',
              tabooWords:
                activePersonalization?.identityVoice?.tabooWords ||
                creatorNervousSystemCtx.tabooWords ||
                [],
              dislikedFormats: activeCreatorProfileRecord?.dislikedFormats || [],
              dislikedStyles: activeCreatorProfileRecord?.dislikedStyles || [],
              dislikedArchetypes: activeCreatorProfileRecord?.dislikedArchetypes || [],
            }}
            referenceReel={scriptBriefModalState?.referenceReel || null}
            initialBrief={scriptBriefModalState?.initialBrief || null}
            onClose={() => setScriptBriefModalState(null)}
            onScriptGenerated={handleBriefModalScriptGenerated}
          />
        </Suspense>
      )}

      {Boolean(expressReelModalState?.isOpen) && (
        <Suspense fallback={null}>
          <ReelToScriptExpressModal
            isOpen={Boolean(expressReelModalState?.isOpen)}
            sourceReel={expressReelModalState?.sourceReel ?? null}
            profileId={activeCreatorProfileRecord?.id || 'default'}
            hasActiveApiSession={Boolean(googleUser || guestSession)}
            creatorDna={{
              brandName:
                activeCreatorProfileRecord?.brandIdentity?.brandName ||
                activeCreatorProfileRecord?.name ||
                creatorNervousSystemCtx.brandName ||
                '',
              handle:
                activeCreatorProfileRecord?.instagramHandle ||
                creatorNervousSystemCtx.creatorHandle ||
                creatorProfile?.instagramHandle ||
                '',
              primaryNiche:
                activeCreatorProfileRecord?.niche ||
                creatorNervousSystemCtx.niche ||
                '',
              secondaryNiches: activeCreatorProfileRecord?.secondaryNiches || [],
              targetAudience:
                activeCreatorProfileRecord?.brandIdentity?.targetAudience ||
                creatorNervousSystemCtx.targetAudience ||
                '',
              coreOffers:
                activeCreatorProfileRecord?.brandIdentity?.coreOffers ||
                creatorNervousSystemCtx.offer ||
                '',
              toneOfVoice:
                activeCreatorProfileRecord?.brandIdentity?.toneOfVoice ||
                creatorNervousSystemCtx.voiceAndTone ||
                '',
              visualVibe:
                activeCreatorProfileRecord?.brandIdentity?.visualVibe ||
                activeCreatorProfileRecord?.brandIdentity?.positioning ||
                '',
              gearFormat:
                creatorNervousSystemCtx.gearSummary ||
                [
                  activePersonalization?.gearFormat?.cameraBody,
                  activePersonalization?.gearFormat?.primaryLens,
                  activePersonalization?.gearFormat?.lightingStyle,
                  activePersonalization?.gearFormat?.primaryFormat,
                ]
                  .filter(Boolean)
                  .join(' · '),
              contentOutputLanguage:
                activePersonalization?.identityVoice?.contentOutputLanguage ||
                creatorNervousSystemCtx.contentOutputLanguage ||
                'English',
              tabooWords:
                activePersonalization?.identityVoice?.tabooWords ||
                creatorNervousSystemCtx.tabooWords ||
                [],
              dislikedFormats: activeCreatorProfileRecord?.dislikedFormats || [],
              dislikedStyles: activeCreatorProfileRecord?.dislikedStyles || [],
              dislikedArchetypes: activeCreatorProfileRecord?.dislikedArchetypes || [],
            }}
            initialTopicHint={expressReelModalState?.initialTopicHint}
            winningPerformanceHints={winningPerformanceHints}
            onClose={() => setExpressReelModalState(null)}
            onScriptGenerated={(rawScript, usedReel, options) =>
              handleBriefModalScriptGenerated(rawScript, usedReel, options)
            }
            onCustomizeFullBrief={(reel) => handleOpenFullBriefForReel(reel)}
          />
        </Suspense>
      )}

      {playingJumpReel && (
        <Suspense fallback={null}>
          <ReelNativePlayerModal
            reel={playingJumpReel}
            userId={syncedUid || googleUser?.uid || 'local-user'}
            onClose={() => setPlayingJumpReel(null)}
            onReelUpdated={(updated) => {
              setPlayingJumpReel(updated);
              setQuickJumpReels((prev) =>
                prev.map((r) => (r.shortcode === updated.shortcode ? updated : r))
              );
            }}
            onDissectIntoScript={(payload) => {
              setPlayingJumpReel(null);
              handleDissectGlobalReelIntoScript(payload);
            }}
            onSendToVideoAnalyzer={(payload) => {
              setPlayingJumpReel(null);
              handleSendReelToVideoAnalyzer(payload);
            }}
            onSendToBoardAgent={(payload) => {
              setPlayingJumpReel(null);
              handleSendReelToBoardAgent(payload);
            }}
            onAddReelToBoard={handleAddReelToBoard}
          />
        </Suspense>
      )}

      <MinimizedVideoDetailsHost />

      {shortcutsModalOpen && (
        <OverlayPortal
          tier="MODAL_DIALOG"
          overlayId="stitch-keyboard-shortcuts-modal"
          onForceClose={() => setShortcutsModalOpen(false)}
          lockScroll
        >
          <div
            className={`fixed inset-0 ${LAYER_CLASS.MODAL_DIALOG} flex items-center justify-center p-4 bg-[#0B0E11]/80 md:backdrop-blur-xs`}
            onClick={() => setShortcutsModalOpen(false)}
          >
            <div
              role="dialog"
              aria-label={appT('workspace:appShell.keyboardShortcuts')}
              data-testid="keyboard-shortcuts-modal"
              onClick={(e) => e.stopPropagation()}
              className="w-full max-w-md bg-[#13181E] border border-[#222B35] rounded-[12px] overflow-hidden shadow-2xl"
            >
              <div className="px-4 py-3 border-b border-[#222B35] flex items-center justify-between">
                <span className="inline-flex items-center gap-2 font-label text-[12px] font-bold uppercase tracking-[0.06em] text-[#F3F5F7]">
                  <Keyboard className="w-4 h-4 text-[#38bdf8]" />{appT('workspace:appShell.keyboardShortcuts2')}</span>
                <button
                  type="button"
                  onClick={() => setShortcutsModalOpen(false)}
                  aria-label={appT('workspace:appShell.closeKeyboardShortcuts')}
                  className="inline-flex items-center justify-center min-w-[44px] min-h-[44px] md:min-w-0 md:min-h-0 p-1 text-[#8D99A6] hover:text-[#F3F5F7] rounded cursor-pointer"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>
              <div className="p-4 space-y-2.5 text-[12px] text-[#D6DEE6]">
                {[
                  ['⌘K / Ctrl+K', 'Open Quick Jump palette'],
                  ['?', 'Toggle Keyboard Shortcuts'],
                  ['Esc', 'Close active drawer or modal'],
                  ['← / →', 'Previous / Next Reel in Video Player'],
                  ['A', 'Analyze Reel in Video Player'],
                  ['B', 'Pin Reel to Strategy Board'],
                  ['H', 'Save Hook to Hook Vault'],
                  ['T', 'Track / Untrack Creator'],
                  ['E', 'Copy Script Prompt'],
                ].map(([key, label]) => (
                  <div key={key} className="flex items-center justify-between gap-3">
                    <span className="text-[#8D99A6]">{label}</span>
                    <kbd className="font-mono text-[11px] px-2 py-0.5 rounded-[4px] bg-[#0B0E11] border border-[#222B35] text-[#F3F5F7]">
                      {key}
                    </kbd>
                  </div>
                ))}
              </div>
            </div>
          </div>
        </OverlayPortal>
      )}

      {skillTrainerOpen && (
        <Suspense fallback={null}>
          <AiSkillTrainerModal
            isOpen={skillTrainerOpen}
            activeBrand={resolvedActiveBrand}
            skills={aiCustomSkills}
            activeSkillId={activeAiSkillId}
            onSelectSkill={setActiveAiSkillId}
            onSaveAndActivateSkill={(skill) => handleSaveTrainedSkill(skill, true)}
            onDeleteSkill={handleDeleteTrainedSkill}
            onClose={() => setSkillTrainerOpen(false)}
          />
        </Suspense>
      )}

      {Boolean(pendingBoardImport) && (
        <Suspense fallback={null}>
          <BoardImportModal
            isOpen={Boolean(pendingBoardImport)}
            request={pendingBoardImport}
            boards={aiBoards}
            activeBoardId={activeAiBoardId}
            onConfirmNewBoard={handleConfirmBoardImportNew}
            onConfirmExistingBoard={handleConfirmBoardImportExisting}
            onClose={() => setPendingBoardImport(null)}
          />
        </Suspense>
      )}

      {Boolean(boardPendingAttachInsight) && (
        <Suspense fallback={null}>
          <ReelContextAttachModal
            open={Boolean(boardPendingAttachInsight)}
            insight={boardPendingAttachInsight}
            vaultScripts={savedScripts}
            ultraEcoMode={ultraEcoMode}
            onClose={() => setBoardPendingAttachInsight(null)}
            onAttachAndDissect={async (result) => {
              const target = boardPendingAttachInsight;
              setBoardPendingAttachInsight(null);
              if (target) {
                await handleAttachReelContextAndDissect(target, result);
              }
            }}
          />
        </Suspense>
      )}

      {boardImportToast && (
        <div
          data-testid="board-import-toast"
          role="status"
          aria-live="polite"
          className={`fixed bottom-[calc(80px+env(safe-area-inset-bottom))] md:bottom-5 right-5 ${LAYER_CLASS.TOAST_TOOLTIP} max-w-sm flex items-center gap-2 px-3.5 py-2.5 rounded-xl border border-[#222B35] bg-[#13181E]/95 text-[#F3F5F7] text-xs font-medium shadow-[0_16px_48px_rgba(0,0,0,0.72)] backdrop-blur-md`}
        >
          <span className="w-1.5 h-1.5 rounded-full bg-[#38bdf8] shrink-0" />
          <span>{boardImportToast}</span>
        </div>
      )}

      {structuringScriptNotice && (
        <div
          data-testid="chat-to-script-loading-banner"
          role="status"
          aria-live="polite"
          className={`fixed bottom-[calc(80px+env(safe-area-inset-bottom))] md:bottom-6 left-1/2 -translate-x-1/2 ${LAYER_CLASS.TOAST_TOOLTIP} flex items-center gap-2.5 px-4 py-2.5 rounded-xl border border-[#2BB3C0]/50 bg-[#0A1419]/95 text-[#E8F4F6] text-xs font-medium shadow-2xl backdrop-blur-md`}
        >
          <Loader2 className="w-4 h-4 text-[#2BB3C0] animate-spin shrink-0" />
          <span>{structuringScriptNotice}</span>
        </div>
      )}

      {pipelineToast && (
        <div
          data-testid="pipeline-added-toast"
          role="status"
          aria-live="polite"
          className={`fixed bottom-[calc(80px+env(safe-area-inset-bottom))] md:bottom-6 left-4 right-4 sm:left-auto sm:right-6 ${LAYER_CLASS.TOAST_TOOLTIP} sm:max-w-sm rounded-xl border border-sky-500/35 bg-[#111419]/96 text-[#F8FAFC] px-3.5 py-3 shadow-[0_16px_48px_rgba(0,0,0,0.7)] backdrop-blur-md flex items-center justify-between gap-3`}
        >
          <div className="flex items-center gap-2.5 min-w-0">
            <CheckCircle2 className="w-4 h-4 text-sky-400 shrink-0" />
            <div className="min-w-0">
              <p className="text-xs font-semibold text-[#F8FAFC] truncate">
                {pipelineToast.title}
              </p>
              <p className="text-[11px] text-[#A1A1AA] truncate">{appT('workspace:appShell.addedToPipelineReadyTo')}</p>
            </div>
          </div>

          <div className="flex items-center gap-1.5 shrink-0">
            <button
              type="button"
              data-testid="pipeline-toast-view-btn"
              onClick={() => {
                setPipelineToast(null);
                setPipelineMode('shoot-board');
                handleSelectWorkspaceSection('pipeline');
              }}
              className="inline-flex items-center gap-1 min-h-[34px] px-2.5 rounded-lg bg-[#38bdf8] hover:bg-sky-400 text-[11px] font-semibold text-[#0B0D10] whitespace-nowrap cursor-pointer transition-colors"
            >
              <span>{appT('workspace:appShell.viewInPipeline')}</span>
              <ArrowRight className="w-3 h-3" />
            </button>
            <button
              type="button"
              onClick={() => setPipelineToast(null)}
              aria-label={appT('workspace:appShell.dismissNotification')}
              className="flex items-center justify-center w-7 h-7 rounded-md text-[#71717A] hover:text-[#F8FAFC] cursor-pointer"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          </div>
        </div>
      )}

      {dnaBridgeNiche && (
        <DnaTransitionBridge
          nicheLabel={dnaBridgeNiche}
          onComplete={handleCompleteDnaBridge}
        />
      )}

      <UpgradeOrTopUpSheet
        isSignedIn={Boolean(googleUser)}
        onSignIn={() => handleGoogleSignIn(false)}
      />
      </>
    </OverlayProvider>
    </BillingWalletProvider>
    </MotionConfig>
  );
}
